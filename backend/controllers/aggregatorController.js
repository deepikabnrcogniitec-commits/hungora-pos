const { AggregatorConfig, IntegrationLog, Order, MenuItem } = require('../models');
const svc = require('../services/aggregator');
const orders = require('../services/orders');
const audit = require('../services/audit');
const h = require('../utils/asyncHandler');
const { encrypt, decrypt } = require('../utils/crypto');
const { paginate } = require('../utils/http');
const { badRequest, notFound } = require('../utils/errors');
const { getSettings, dayOpts } = require('../services/settings');
const { dayRange } = require('../utils/dates');

const SECRETS = ['apiKey', 'apiSecret', 'webhookSecret'];
const present = (config) => {
  const o = config.toObject ? config.toObject() : { ...config };
  const known = svc.BUILT_IN[o.platform];
  const mask = (v) => { const p = decrypt(v); return p ? `••••${p.slice(-4)}` : ''; };
  return {
    ...o, displayName: o.displayName || known?.displayName || o.platform, signatureHeader: o.signatureHeader || known?.signatureHeader || 'x-webhook-signature',
    apiKey: mask(o.apiKey), apiSecret: undefined, webhookSecret: undefined, hasApiSecret: Boolean(o.apiSecret), hasWebhookSecret: Boolean(o.webhookSecret),
    webhookPath: o._id ? `/api/aggregator/webhook/${o.platform}/${o._id}` : null,
  };
};
const blank = (platform) => ({ platform, isEnabled: false, autoAccept: false, defaultPrepTime: 20, connectionStatus: 'disconnected', connectionMessage: '', menuOverrides: [], endpoints: {}, storeId: '', platformBaseUrl: '' });
const find = async (req) => {
  const c = await AggregatorConfig.findOne({ branch: req.scope.branch, platform: req.params.platform });
  if (!c) throw notFound('Platform settings');
  return c;
};

/** Signed order webhook. A missing or wrong signature is always refused. */
exports.webhook = h(async (req, res) => {
  const platform = String(req.params.platform).toLowerCase();
  let config = null;
  if (req.params.configId) {
    if (/^[0-9a-f]{24}$/i.test(req.params.configId)) config = await AggregatorConfig.findOne({ _id: req.params.configId, platform });
  } else {
    // Address used by the original app: only safe to resolve when exactly one branch uses the platform.
    const all = await AggregatorConfig.find({ platform, isEnabled: true }).limit(2);
    if (all.length === 1) [config] = all;
  }
  if (!config || !config.isEnabled) return res.status(403).json({ message: 'This integration is not enabled', code: 'DISABLED' });
  const scope = { restaurant: config.restaurant, branch: config.branch };
  if (!svc.signatureValid(config, req.headers, req.body)) {
    await svc.writeLog(scope, { platform, direction: 'in', event: 'order', status: 'rejected', error: 'Signature missing or incorrect', httpStatus: 401 });
    return res.status(401).json({ message: 'Invalid signature', code: 'BAD_SIGNATURE' });
  }
  await AggregatorConfig.updateOne({ _id: config._id }, { $set: { lastWebhookAt: new Date() } });
  let payload;
  try {
    payload = JSON.parse(req.body.toString('utf8'));
    const { order, duplicate } = await svc.receiveOrder(config, payload);
    await svc.writeLog(scope, { platform, direction: 'in', event: 'order', order: order._id, platformOrderId: order.platformOrderId, status: duplicate ? 'duplicate' : 'success', httpStatus: 200, attempts: 1 });
    return res.json({ message: duplicate ? 'Order already received' : 'Order received', orderId: order._id, orderNumber: order.orderNumber, duplicate });
  } catch (err) {
    const status = err.status || (err instanceof SyntaxError ? 400 : 500);
    await svc.writeLog(scope, { platform, direction: 'in', event: 'order', platformOrderId: payload?.order_id && String(payload.order_id).slice(0, 80), status: 'failed', httpStatus: status, error: String(err.message).slice(0, 500) });
    if (status === 500) throw err;
    return res.status(status).json({ message: err instanceof SyntaxError ? 'The body is not valid JSON' : err.message, code: err.code });
  }
});

exports.getAllConfigs = h(async (req, res) => {
  const rows = await AggregatorConfig.find({ branch: req.scope.branch });
  const missing = Object.keys(svc.BUILT_IN).filter((p) => !rows.some((r) => r.platform === p)).map(blank);
  res.json([...rows, ...missing].map(present));
});
exports.getConfig = h(async (req, res) => {
  const row = await AggregatorConfig.findOne({ branch: req.scope.branch, platform: req.params.platform });
  res.json(present(row || blank(req.params.platform)));
});
exports.upsertConfig = h(async (req, res) => {
  const { platform } = req.params;
  const config = (await AggregatorConfig.findOne({ branch: req.scope.branch, platform })) || new AggregatorConfig({ ...req.scope, platform });
  const { endpoints, ...body } = req.body;
  for (const [k, v] of Object.entries(body)) {
    if (SECRETS.includes(k)) {
      if (v && !v.startsWith('••••')) config[k] = encrypt(v); // an empty or masked value keeps the saved one
    } else config[k] = v;
  }
  if (endpoints) config.set('endpoints', { ...config.toObject().endpoints, ...endpoints });
  if (config.isEnabled && !config.webhookSecret) throw badRequest('Add the webhook secret before switching this on, so fake orders are refused', 'SECRET_REQUIRED');
  if ([...SECRETS, 'storeId', 'platformBaseUrl', 'endpoints'].some((k) => config.isModified(k))) {
    config.connectionStatus = 'disconnected';
    config.connectionMessage = 'Details changed. Test the connection again.';
  }
  await config.save();
  await audit(req.actor, 'integration.updated', { entity: 'AggregatorConfig', id: config._id, summary: `${platform} settings updated`, meta: { fields: Object.keys(req.body) } });
  res.json(present(config));
});
exports.testConnection = h(async (req, res) => res.json(await svc.testConnection(await find(req))));

exports.getMenu = h(async (req, res) => {
  const [items, config] = await Promise.all([
    MenuItem.find({ branch: req.scope.branch, isArchived: { $ne: true } }).sort({ category: 1, name: 1 }).lean(), AggregatorConfig.findOne({ branch: req.scope.branch, platform: req.params.platform }).lean(),
  ]);
  const map = new Map((config?.menuOverrides || []).map((o) => [String(o.menuItem), o]));
  res.json(items.map((i) => {
    const o = map.get(String(i._id));
    return { _id: i._id, name: i.name, category: i.category, basePrice: i.price, isVeg: i.isVeg, available: i.available, platformPrice: o?.platformPrice ?? null, platformAvailable: o?.isAvailable ?? true, platformItemId: o?.platformItemId || '' };
  }));
});
exports.saveOverrides = h(async (req, res) => {
  const config = (await AggregatorConfig.findOne({ branch: req.scope.branch, platform: req.params.platform })) || new AggregatorConfig({ ...req.scope, platform: req.params.platform });
  const ids = req.body.overrides.map((o) => o.menuItemId);
  if ((await MenuItem.countDocuments({ _id: { $in: ids }, branch: req.scope.branch })) !== new Set(ids).size) throw badRequest('One of these items is not on your menu');
  config.menuOverrides = req.body.overrides.map((o) => ({ menuItem: o.menuItemId, platformPrice: o.platformPrice ?? null, isAvailable: o.isAvailable !== false, platformItemId: o.platformItemId || '' }));
  await config.save();
  res.json({ message: 'Saved', count: config.menuOverrides.length });
});
exports.syncMenu = h(async (req, res) => {
  const config = await find(req);
  if (!config.isEnabled) throw badRequest('Switch the integration on first');
  const row = await svc.syncMenu(config);
  if (row.status !== 'success') return res.status(502).json({ message: `Menu not synced. ${row.error}`, code: 'SYNC_FAILED' });
  return res.json({ message: 'Menu synced', lastSyncAt: config.lastSyncAt });
});

exports.logs = h(async (req, res) => {
  const filter = { branch: req.scope.branch };
  if (req.query.platform) filter.platform = req.query.platform;
  if (req.query.status) filter.status = req.query.status;
  res.json(await paginate(IntegrationLog, filter, { ...req.query }));
});
exports.retry = h(async (req, res) => {
  const row = await IntegrationLog.findOne({ _id: req.params.id, branch: req.scope.branch, direction: 'out', status: 'failed' });
  if (!row) throw notFound('Failed update');
  res.json(await svc.retryLog(row));
});

exports.analytics = h(async (req, res) => {
  const match = { branch: req.scope.branch, type: 'online' };
  if (req.query.from) match.createdAt = dayRange(req.query.from, req.query.to || req.query.from, dayOpts(await getSettings(req.scope)));
  const rows = await Order.aggregate([{ $match: match }, { $group: {
    _id: '$platform', totalOrders: { $sum: 1 }, totalRevenue: { $sum: { $cond: [{ $ne: ['$status', 'cancelled'] }, '$total', 0] } },
    completedOrders: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } }, cancelledOrders: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
  } }, { $sort: { totalRevenue: -1 } }]);
  res.json(rows.map((r) => ({ platform: r._id, ...r, _id: undefined, totalRevenue: Math.round(r.totalRevenue * 100) / 100 })));
});

exports.listOrders = h(async (req, res) => {
  const filter = { branch: req.scope.branch, type: 'online' };
  if (req.query.view === 'history') filter.status = { $in: ['completed', 'cancelled'] };
  else filter.status = { $in: Order.OPEN };
  res.json(await Order.find(filter).sort({ createdAt: -1 }).limit(200).lean());
});
exports.acceptOrder = h(async (req, res) => res.json(await svc.acceptOrder(req.actor, req.params.id, Number(req.body?.prepTime) || undefined)));
exports.rejectOrder = h(async (req, res) => {
  const o = await orders.loadOrder(req.scope, req.params.id);
  if (o.type !== 'online' || o.platformStatus !== 'new') throw badRequest('Only a new online order can be rejected');
  // Accepting and rejecting are the same responsibility, so no separate manager approval is asked for.
  const actor = { ...req.actor, permissions: new Set([...req.permissions, 'cancel_order']) };
  const order = await orders.cancelOrder(actor, o._id, { reason: req.body.reason });
  svc.platformStatus(req.scope, order, 'reject', { reason: req.body.reason });
  res.json(order);
});
exports.markReady = h(async (req, res) => {
  const o = await orders.loadOrder(req.scope, req.params.id);
  if (!o.platform) throw badRequest('This is not a platform order');
  o.platformStatus = 'ready';
  await o.save();
  svc.platformStatus(req.scope, o, 'ready');
  res.json(o);
});
