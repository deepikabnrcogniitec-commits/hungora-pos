const { Settings, Restaurant, Payment, Branch, User, MenuItem, MenuCategory, ModifierGroup, KitchenStation, PrintJob } = require('../models');
const { getSettings, clearSettings } = require('../services/settings');
const { prepareBranch } = require('../services/setup');
const { sellerFor } = require('../services/payments');
const { queueJob, deliver, isPrivateHost } = require('../services/printing');
const { testDoc } = require('../services/printing/documents');
const { emitBranch } = require('../services/realtime');
const { fillSample } = require('../services/sampleRecords');
const audit = require('../services/audit');
const h = require('../utils/asyncHandler');
const tx = require('../utils/tx');
const { randomToken, sha256 } = require('../utils/crypto');
const { badRequest, conflict, notFound, unauthorized } = require('../utils/errors');

exports.get = h(async (req, res) => {
  const [settings, restaurant, branch, seller] = await Promise.all([getSettings(req.scope), Restaurant.findById(req.scope.restaurant).lean(), Branch.findById(req.scope.branch).lean(), sellerFor(req.scope)]);
  res.json({ ...settings, bridgeTokenHash: undefined, restaurantProfile: restaurant, branchProfile: branch, seller });
});

exports.fillSample = h(async (req, res) => {
  const { bills } = await fillSample(req.scope);
  await audit(req.actor, 'sample.filled', { entity: 'Restaurant', id: req.scope.restaurant, summary: `Sample records added, ${bills} bills` });
  res.status(201).json({ bills });
});

exports.update = h(async (req, res) => {
  await getSettings(req.scope); // make sure the row exists
  const doc = await Settings.findOne({ branch: req.scope.branch });
  const body = req.body;
  if (body.tax?.rules) {
    if (body.tax.rules.filter((r) => r.isDefault).length !== 1) throw badRequest('Mark exactly one tax rule as the default');
    const keep = body.tax.rules.map((r) => String(r._id || ''));
    const removed = doc.tax.rules.filter((r) => !keep.includes(String(r._id)));
    if (removed.length && (await MenuItem.exists({ branch: req.scope.branch, isArchived: { $ne: true }, taxRule: { $in: removed.map((r) => r._id) } }))) throw conflict('A tax rule you removed is still used by menu items');
  }
  for (const p of body.printers || []) if (p.connection === 'network' && !isPrivateHost(p.host || '')) throw badRequest(`${p.name}: enter the printer's local network address, such as 192.168.1.50`);
  for (const [k, v] of Object.entries(body)) doc.set(k, v && typeof v === 'object' && !Array.isArray(v) ? { ...doc.toObject()[k], ...v } : v);
  await doc.save();
  clearSettings(req.scope.branch);
  await audit(req.actor, 'settings.updated', { entity: 'Settings', id: doc._id, summary: `Settings changed: ${Object.keys(body).join(', ')}`, meta: body });
  emitBranch(req.scope.branch, 'settings:updated', {});
  res.json({ ...doc.toObject(), bridgeTokenHash: undefined });
});

exports.updateRestaurant = h(async (req, res) => {
  if (req.body.currency) {
    const now = (await Restaurant.findById(req.scope.restaurant).select('currency').lean()).currency || 'INR';
    // Saved amounts are not converted, so old bills would silently change their meaning.
    if (req.body.currency !== now && (await Payment.exists({ restaurant: req.scope.restaurant }))) throw conflict('The currency cannot change after the first payment');
  }
  const r = await Restaurant.findByIdAndUpdate(req.scope.restaurant, { $set: req.body }, { returnDocument: 'after', runValidators: true });
  clearSettings();
  await audit(req.actor, 'restaurant.updated', { entity: 'Restaurant', id: r._id, summary: 'Restaurant profile updated', meta: { fields: Object.keys(req.body) } });
  emitBranch(req.scope.branch, 'settings:updated', {});
  res.json(r);
});
exports.updateLogo = h(async (req, res) => {
  if (!req.file) throw badRequest('Choose an image');
  res.json(await Restaurant.findByIdAndUpdate(req.scope.restaurant, { $set: { logoUrl: req.file.url } }, { returnDocument: 'after' }));
});

/* Branches */
exports.branches = h(async (req, res) => res.json(await Branch.find({ restaurant: req.scope.restaurant }).sort({ createdAt: 1 }).lean()));
exports.updateBranch = h(async (req, res) => {
  const current = await Branch.findOne({ _id: req.params.id, restaurant: req.scope.restaurant });
  if (!current) throw notFound('Branch');
  if (req.body.isActive === false && (await Branch.countDocuments({ restaurant: req.scope.restaurant, isActive: true, _id: { $ne: current._id } })) === 0) throw conflict('Keep at least one branch active');
  current.set(req.body);
  await current.save();
  await audit(req.actor, 'branch.updated', { entity: 'Branch', id: current._id, summary: `Branch ${current.name} updated` });
  res.json(current);
});

/** Create a branch, optionally with a copy of this branch's stations, categories, choices and menu. */
exports.createBranch = h(async (req, res) => {
  const { copyMenu, ...data } = req.body;
  const branch = await tx(async () => {
    const b = await new Branch({ ...data, restaurant: req.scope.restaurant }).save();
    const scope = { restaurant: req.scope.restaurant, branch: b._id };
    if (copyMenu) await copyMenuTo(req.scope, scope);
    await prepareBranch(scope);
    return b;
  });
  await audit(req.actor, 'branch.created', { entity: 'Branch', id: branch._id, summary: `Branch ${branch.name} created${copyMenu ? ' with a copied menu' : ''}` });
  res.status(201).json(branch);
});

const copyMenuTo = async (from, to) => {
  const source = await Settings.findOne({ branch: from.branch }).lean();
  const strip = ({ _id, createdAt, updatedAt, __v, ...rest }) => ({ ...rest, ...to }); // eslint-disable-line no-unused-vars
  const maps = {};
  // Tax rule ids are kept, so copied items keep pointing at the right rule.
  if (source) await new Settings({ ...to, tax: source.tax, serviceCharge: source.serviceCharge, charges: source.charges, rounding: source.rounding, day: source.day }).save();
  const copy = async (Model, name, change = (x) => x) => {
    maps[name] = new Map();
    for (const row of await Model.find({ branch: from.branch, isArchived: { $ne: true } }).lean()) {
      const created = await new Model(change(strip(row))).save();
      maps[name].set(String(row._id), created);
    }
  };
  const mapped = (name, id) => maps[name].get(String(id))?._id || null;
  await copy(KitchenStation, 'stations');
  await copy(MenuCategory, 'categories', (c) => ({ ...c, station: mapped('stations', c.station) }));
  await copy(ModifierGroup, 'groups');
  await copy(MenuItem, 'items', (m) => ({ ...m, station: mapped('stations', m.station), modifierGroups: (m.modifierGroups || []).map((g) => mapped('groups', g)).filter(Boolean) }));
  for (const item of maps.items.values()) {
    if (!item.isCombo) continue;
    item.comboItems.forEach((c) => { c.menuItem = mapped('items', c.menuItem); });
    await item.save();
  }
};

/* Restaurants (platform administrators only) */
exports.restaurants = h(async (_req, res) => {
  const rows = await Restaurant.find().sort({ createdAt: 1 }).lean();
  const branches = await Branch.find().lean();
  res.json(rows.map((r) => ({ ...r, branches: branches.filter((b) => String(b.restaurant) === String(r._id)) })));
});
exports.createRestaurant = h(async (req, res) => {
  const { name, phone, gstin, branchName, taxRate, admin } = req.body;
  const out = await tx(async () => {
    const restaurant = await new Restaurant({ name, phone, gstin }).save();
    const branch = await new Branch({ restaurant: restaurant._id, name: branchName || 'Main branch', code: 'MAIN' }).save();
    await prepareBranch({ restaurant: restaurant._id, branch: branch._id }, { taxRate });
    const user = await new User({ ...admin, restaurant: restaurant._id, branches: [branch._id], role: 'restaurant_admin', mustChangePassword: true }).save();
    return { restaurant, branch, admin: { _id: user._id, username: user.username } };
  });
  await audit(req.actor, 'restaurant.created', { entity: 'Restaurant', id: out.restaurant._id, summary: `Restaurant ${name} created` });
  res.status(201).json(out);
});

/* Printers */
exports.testPrinter = h(async (req, res) => {
  const settings = await getSettings(req.scope);
  const printer = settings.printers.find((p) => String(p._id) === req.params.id);
  if (!printer) throw notFound('Printer');
  if (printer.connection === 'browser') throw badRequest('Browser printers are tested from the print dialog');
  const job = await queueJob(req.scope, printer, { kind: 'test', title: `Test: ${printer.name}`, data: testDoc(printer, printer.paperWidth) });
  res.json({ status: job.status, error: job.error });
});
exports.printJobs = h(async (req, res) => res.json(await PrintJob.find({ branch: req.scope.branch }).sort({ createdAt: -1 }).limit(50).lean()));
exports.retryJob = h(async (req, res) => {
  const job = await PrintJob.findOneAndUpdate({ _id: req.params.id, branch: req.scope.branch, status: 'failed' }, { $set: { status: 'queued', error: '' } }, { returnDocument: 'after' });
  if (!job) throw notFound('Failed print job');
  res.json(job.connection === 'network' ? await deliver(job._id) : job);
});

/* Print bridge: a small program on a PC in the restaurant that collects jobs for local printers. */
exports.bridgeToken = h(async (req, res) => {
  await getSettings(req.scope);
  const token = `${req.scope.branch}.${randomToken(32)}`;
  await Settings.updateOne({ branch: req.scope.branch }, { $set: { bridgeTokenHash: sha256(token) } });
  await audit(req.actor, 'printer.bridge_token', { summary: 'New print bridge key created. The old key no longer works.' });
  res.json({ token });
});
const bridgeAuth = async (req) => {
  const token = String(req.headers['x-bridge-token'] || '');
  const s = /^[0-9a-f]{24}\./.test(token) && (await Settings.findOne({ branch: token.slice(0, 24), bridgeTokenHash: sha256(token) }).lean());
  if (!s) throw unauthorized('The print bridge key is not valid', 'BRIDGE_TOKEN');
  await Settings.updateOne({ _id: s._id }, { $set: { bridgeLastSeenAt: new Date() } });
  return s;
};
exports.bridgeJobs = h(async (req, res) => {
  const s = await bridgeAuth(req);
  // A job handed out but never confirmed is offered again after a minute.
  const jobs = [];
  for (let i = 0; i < 10; i += 1) {
    const job = await PrintJob.findOneAndUpdate(
      { branch: s.branch, connection: 'bridge', attempts: { $lt: 5 }, $or: [{ status: 'queued' }, { status: 'sent', updatedAt: { $lt: new Date(Date.now() - 60_000) } }] },
      { $set: { status: 'sent' }, $inc: { attempts: 1 } }, { sort: { createdAt: 1 }, returnDocument: 'after' },
    ).select('+payload').lean();
    if (!job) break;
    const p = s.printers.find((x) => String(x._id) === String(job.printerId));
    jobs.push({ id: job._id, title: job.title, payload: job.payload, printer: p && { name: p.name, host: p.host, port: p.port } });
  }
  res.json(jobs);
});
exports.bridgeResult = h(async (req, res) => {
  const s = await bridgeAuth(req);
  const job = await PrintJob.findOneAndUpdate({ _id: req.params.id, branch: s.branch }, { $set: { status: req.body.ok ? 'printed' : 'failed', error: req.body.error || '' } }, { returnDocument: 'after' });
  if (!job) throw notFound('Print job');
  emitBranch(s.branch, 'print:job', { _id: job._id, status: job.status, error: job.error, title: job.title, printerName: job.printerName });
  res.json({ ok: true });
});
