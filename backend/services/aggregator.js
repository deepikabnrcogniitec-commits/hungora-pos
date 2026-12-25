const crypto = require('crypto');
const { AggregatorConfig, IntegrationLog, Order, MenuItem, Counter } = require('../models');
const { decrypt, safeEqual } = require('../utils/crypto');
const { toPaise, toRupees, sumPaise } = require('../utils/money');
const { escapeRegex } = require('../utils/http');
const { getSettings } = require('./settings');
const { PERMISSIONS: P } = require('../utils/permissions');
const { badRequest, conflict } = require('../utils/errors');
const orders = require('./orders');
const { taxRateFor } = require('./pricing');
const notify = require('./notify');
const { emitBranch } = require('./realtime');
const tx = require('../utils/tx');
const log = require('../config/logger');

/**
 * Delivery platform adapter.
 *
 * Swiggy and Zomato give their API documents, base URLs and credentials only to
 * approved partners. Nothing about their private APIs is guessed here: the base
 * URL and paths are settings the restaurant enters from its own partner pack, and
 * a platform only shows as "connected" after a signed-in request to it succeeds.
 */
const BUILT_IN = {
  swiggy: { displayName: 'Swiggy', signatureHeader: 'x-swiggy-signature' },
  zomato: { displayName: 'Zomato', signatureHeader: 'x-zomato-signature' },
};
const RETRY_MINUTES = [1, 5, 15, 60, 240];

const signatureValid = (config, headers, raw) => {
  const secret = decrypt(config.webhookSecret);
  if (!secret || !raw?.length) return false;
  const header = config.signatureHeader || BUILT_IN[config.platform]?.signatureHeader || 'x-webhook-signature';
  const given = String(headers[header.toLowerCase()] || headers['x-webhook-signature'] || '').replace(/^sha256=/, '');
  return safeEqual(given.toLowerCase(), crypto.createHmac('sha256', secret).update(raw).digest('hex'));
};

const formatAddress = (a) => {
  if (!a) return '';
  if (typeof a === 'string') return a.slice(0, 300);
  return [a.line1 || a.address_line_1, a.line2 || a.address_line_2, a.landmark, a.area || a.locality, a.city, a.pincode || a.zip].filter(Boolean).join(', ').slice(0, 300);
};

const num = (v, name) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1e6) throw badRequest(`Webhook has an invalid ${name}`, 'BAD_PAYLOAD');
  return n;
};

/** Normalise the payload shapes the original mapper supported. */
const mapPayload = (p) => {
  const platformOrderId = String(p.order_id ?? p.id ?? '').trim();
  if (!platformOrderId) throw badRequest('Webhook has no order id', 'BAD_PAYLOAD');
  const items = p.items || p.order_items;
  if (!Array.isArray(items) || !items.length || items.length > 200) throw badRequest('Webhook has no items', 'BAD_PAYLOAD');
  return {
    platformOrderId: platformOrderId.slice(0, 80),
    storeId: p.store_id ?? p.restaurant_id ?? p.outlet_id,
    customerName: String(p.customer?.name || p.customer_name || '').slice(0, 80) || undefined,
    customerPhone: String(p.customer?.phone || p.customer_phone || '').slice(0, 20) || undefined,
    deliveryAddress: formatAddress(p.delivery_address || p.address),
    notes: String(p.instructions || p.special_instructions || '').slice(0, 300),
    items: items.map((i) => {
      const quantity = Math.max(1, Math.round(num(i.quantity ?? i.qty ?? 1, 'quantity')));
      const unit = i.unit_price ?? i.price ?? (i.total_price !== undefined ? num(i.total_price, 'price') / quantity : 0);
      return { platformItemId: i.item_id ?? i.id, name: String(i.name || i.item_name || 'Unnamed item').slice(0, 120), quantity, price: toRupees(toPaise(num(unit, 'price'))), notes: String(i.notes || i.special_instructions || '').slice(0, 200) };
    }),
    tax: p.tax !== undefined ? num(p.tax, 'tax') : 0,
    discount: p.discount !== undefined ? num(p.discount, 'discount') : 0,
    packaging: p.packaging_charge !== undefined ? num(p.packaging_charge, 'packaging charge') : 0,
    total: p.total !== undefined ? num(p.total, 'total') : undefined,
  };
};

const writeLog = (scope, row) => IntegrationLog.create({ ...scope, ...row }).catch((err) => log.error({ err }, 'Integration log failed'));

/** Receive a platform order. Returns { order, duplicate }. */
const receiveOrder = async (config, payload) => {
  const scope = { restaurant: config.restaurant, branch: config.branch };
  const actor = { scope, user: null, permissions: new Set() };
  const data = mapPayload(payload);
  const key = { branch: scope.branch, platform: config.platform, platformOrderId: data.platformOrderId };
  const existing = await Order.findOne(key);
  if (existing) return { order: existing, duplicate: true };
  try {
    const order = await tx(async (after) => {
      const settings = await getSettings(scope);
      const items = [];
      for (const i of data.items) {
        const override = i.platformItemId && config.menuOverrides.find((o) => o.platformItemId === String(i.platformItemId));
        const m = await MenuItem.findOne(override ? { _id: override.menuItem, branch: scope.branch } : { branch: scope.branch, isArchived: { $ne: true }, name: { $regex: `^${escapeRegex(i.name)}$`, $options: 'i' } }).lean();
        items.push({
          menuItem: m?._id, name: i.name, category: m?.category, quantity: i.quantity, price: i.price, basePrice: i.price, notes: i.notes, isVeg: m?.isVeg, taxRate: m ? taxRateFor(m, settings) : 0, station: m?.station || null,
          gross: toRupees(toPaise(i.price) * i.quantity), net: toRupees(toPaise(i.price) * i.quantity), kitchenStatus: 'unsent',
        });
      }
      const { MenuCategory, KitchenStation } = require('../models');
      const cats = new Map((await MenuCategory.find({ branch: scope.branch }).lean()).map((c) => [c.key, c.station]));
      const fallback = await KitchenStation.findOne({ branch: scope.branch, isActive: true }).sort({ isDefault: -1, sort: 1 }).lean();
      items.forEach((i) => { i.station ||= cats.get(i.category) || fallback?._id || null; });

      const subtotal = sumPaise(items, (i) => i.gross);
      const exact = subtotal - toPaise(data.discount) + toPaise(data.packaging) + toPaise(data.tax);
      const total = data.total !== undefined ? toPaise(data.total) : exact;
      if (total < 0) throw badRequest('Webhook total is negative', 'BAD_PAYLOAD');
      const o = new Order({
        ...scope, type: 'online', status: 'pending', platform: config.platform, platformOrderId: data.platformOrderId, platformStatus: 'new',
        orderNumber: await Counter.next(`order:${scope.branch}`, 1001), items,
        customerName: data.customerName || `${config.displayName || config.platform} customer`, customerPhone: data.customerPhone, deliveryAddress: data.deliveryAddress, notes: data.notes,
        // The customer pays the platform, and the platform pays the GST on restaurant orders
        // (section 9(5) of the CGST Act), so its totals are kept as sent.
        taxOverride: true, subtotal: toRupees(subtotal), billDiscountAmount: data.discount, discount: data.discount, packagingCharge: data.packaging, tax: data.tax,
        taxableAmount: toRupees(total - toPaise(data.tax)), roundOff: toRupees(total - exact), total: toRupees(total),
        amountPaid: toRupees(total), paymentStatus: 'paid', paymentMethod: 'online', paidAt: new Date(),
      });
      orders.mark(o, actor, 'received', { platform: config.platform });
      await o.save();
      orders.announce(after, o, 'order:new');
      after(() => emitBranch(scope.branch, 'online:new', { _id: o._id, orderNumber: o.orderNumber, platform: o.platform, total: o.total }));
      after(() => notify(scope, { type: 'online_order', permission: P.VIEW_ONLINE_ORDERS, title: `New ${config.displayName || config.platform} order`, body: `${o.items.length} items · ₹${o.total.toFixed(2)}`, link: '/online-orders' }));
      return o;
    });
    if (config.autoAccept) return { order: await acceptOrder(actor, order._id), duplicate: false };
    return { order, duplicate: false };
  } catch (err) {
    if (err.code === 11000) return { order: await Order.findOne(key), duplicate: true };
    throw err;
  }
};

const acceptOrder = async (actor, id, prepTime) => {
  const order = await tx(async (after) => {
    const o = await orders.loadOrder(actor.scope, id);
    if (o.type !== 'online') throw badRequest('This is not an online order');
    if (o.platformStatus !== 'new') throw conflict('This order has already been answered');
    const settings = await getSettings(actor.scope);
    await orders.sendUnsent(actor, o, settings, after);
    o.status = 'preparing';
    o.platformStatus = 'accepted';
    orders.mark(o, actor, 'accepted');
    await o.save();
    orders.announce(after, o);
    return o;
  });
  platformStatus(actor.scope, order, 'accept', { preparation_time: prepTime });
  return order;
};

/** Call a platform endpoint and record the outcome. Never throws. */
const callPlatform = async (config, logRow) => {
  const path = config.endpoints?.[logRow.event];
  if (!config.platformBaseUrl || !path) {
    logRow.status = 'failed';
    logRow.error = `No ${logRow.event} address is set for ${config.platform}. Add it from your partner documents.`;
    logRow.nextAttemptAt = undefined;
    await logRow.save();
    return logRow;
  }
  logRow.attempts += 1;
  try {
    const base = new URL(config.platformBaseUrl);
    if (base.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(base.hostname)) throw new Error('The platform address must use https');
    const url = config.platformBaseUrl.replace(/\/$/, '') + path.replace('{orderId}', encodeURIComponent(logRow.platformOrderId || '')).replace('{storeId}', encodeURIComponent(config.storeId));
    const isGet = logRow.event === 'health';
    const body = isGet ? undefined : JSON.stringify(logRow.request || {});
    const headers = { Accept: 'application/json', Authorization: `Bearer ${decrypt(config.apiKey)}`, 'X-Store-Id': config.storeId };
    if (body) {
      headers['Content-Type'] = 'application/json';
      const secret = decrypt(config.apiSecret);
      if (secret) headers['X-Signature'] = crypto.createHmac('sha256', secret).update(body).digest('hex');
    }
    const res = await fetch(url, { method: isGet ? 'GET' : 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(10_000) });
    logRow.httpStatus = res.status;
    if (!res.ok) throw new Error(`${config.platform} answered with HTTP ${res.status}`);
    logRow.status = 'success';
    logRow.error = '';
    logRow.nextAttemptAt = undefined;
  } catch (err) {
    logRow.status = 'failed';
    logRow.error = (err.cause?.code ? `Could not reach ${config.platform} (${err.cause.code})` : err.message).slice(0, 500);
    const wait = RETRY_MINUTES[logRow.attempts - 1];
    // Client errors will not fix themselves, so only network and server errors are retried.
    const retryable = !logRow.httpStatus || logRow.httpStatus >= 500 || logRow.httpStatus === 429;
    logRow.nextAttemptAt = retryable && wait && logRow.event !== 'health' ? new Date(Date.now() + wait * 60e3) : undefined;
  }
  await logRow.save();
  emitBranch(config.branch, 'integration:log', { platform: config.platform, status: logRow.status });
  return logRow;
};

/** Tell the platform about a status change. Runs in the background; failures are logged and retried. */
const platformStatus = async (scope, order, event, extra = {}) => {
  try {
    const config = await AggregatorConfig.findOne({ branch: scope.branch, platform: order.platform });
    if (!config?.isEnabled) return;
    const ev = event === 'cancel' ? 'reject' : event;
    const row = new IntegrationLog({
      ...scope, platform: order.platform, direction: 'out', event: ev, order: order._id, platformOrderId: order.platformOrderId,
      request: { order_id: order.platformOrderId, status: event, timestamp: new Date().toISOString(), ...(event === 'accept' && { preparation_time: extra.preparation_time || config.defaultPrepTime }), ...(extra.reason && { reason: extra.reason }) },
    });
    await callPlatform(config, row);
  } catch (err) {
    log.error({ err }, 'Platform status update failed');
  }
};

/** Real connection check: only a successful signed-in request marks a platform as connected. */
const testConnection = async (config) => {
  const missing = [];
  if (!decrypt(config.apiKey)) missing.push('API key');
  if (!config.storeId) missing.push('store ID');
  if (!config.platformBaseUrl) missing.push('API base URL');
  if (!config.endpoints?.health) missing.push('health-check path');
  let connected = false;
  let message;
  if (missing.length) message = `Not checked. Still needed from your partner pack: ${missing.join(', ')}.`;
  else {
    const row = await callPlatform(config, new IntegrationLog({ restaurant: config.restaurant, branch: config.branch, platform: config.platform, direction: 'out', event: 'health' }));
    connected = row.status === 'success';
    message = connected ? 'The platform accepted your credentials.' : row.error;
  }
  config.connectionStatus = connected ? 'connected' : missing.length ? 'disconnected' : 'error';
  config.connectionMessage = message;
  if (connected) config.lastVerifiedAt = new Date();
  await config.save();
  return { connected, message };
};

const menuPayload = async (config) => {
  const items = await MenuItem.find({ branch: config.branch, isArchived: { $ne: true } }).lean();
  const over = new Map(config.menuOverrides.map((o) => [String(o.menuItem), o]));
  return {
    store_id: config.storeId,
    items: items.map((m) => {
      const o = over.get(String(m._id));
      return { item_id: o?.platformItemId || String(m._id), name: m.name, description: m.description, category: m.category, price: o?.platformPrice ?? m.price, in_stock: m.available && o?.isAvailable !== false, is_veg: m.isVeg };
    }),
  };
};

const syncMenu = async (config) => {
  const row = await callPlatform(config, new IntegrationLog({ restaurant: config.restaurant, branch: config.branch, platform: config.platform, direction: 'out', event: 'menuSync', request: await menuPayload(config) }));
  if (row.status === 'success') {
    config.lastSyncAt = new Date();
    await config.save();
  }
  return row;
};

/** Push one item's availability to every enabled platform that supports it. */
const syncAvailability = async (scope, item) => {
  const configs = await AggregatorConfig.find({ branch: scope.branch, isEnabled: true, 'endpoints.availability': { $nin: ['', null] } });
  for (const config of configs) {
    const o = config.menuOverrides.find((x) => String(x.menuItem) === String(item._id));
    await callPlatform(config, new IntegrationLog({ ...scope, platform: config.platform, direction: 'out', event: 'availability', request: { store_id: config.storeId, item_id: o?.platformItemId || String(item._id), in_stock: item.available && o?.isAvailable !== false } }));
  }
};

const retryLog = async (row) => {
  const config = await AggregatorConfig.findOne({ branch: row.branch, platform: row.platform });
  if (!config) return row;
  const fresh = await callPlatform(config, row);
  if (fresh.status === 'success' && row.event === 'menuSync') await AggregatorConfig.updateOne({ _id: config._id }, { $set: { lastSyncAt: new Date() } });
  return fresh;
};

/** Background retry of failed outgoing calls. Claims each row first so two servers never both send it. */
const retryDue = async () => {
  for (let i = 0; i < 20; i += 1) {
    const row = await IntegrationLog.findOneAndUpdate(
      { direction: 'out', status: 'failed', nextAttemptAt: { $lte: new Date() } }, { $set: { status: 'pending' }, $unset: { nextAttemptAt: 1 } }, { returnDocument: 'after', sort: { nextAttemptAt: 1 } },
    );
    if (!row) return;
    await retryLog(row);
  }
};

module.exports = { BUILT_IN, signatureValid, receiveOrder, acceptOrder, platformStatus, testConnection, syncMenu, syncAvailability, retryLog, retryDue, writeLog };
