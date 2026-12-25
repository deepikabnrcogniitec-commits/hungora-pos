const { Kot, KitchenStation, MenuCategory, MenuItem } = require('../models');
const { setKotStatus } = require('../services/kot');
const { getSettings, dayOpts } = require('../services/settings');
const { queueKotPrint, activePrinter } = require('../services/printing');
const { emitBranch } = require('../services/realtime');
const h = require('../utils/asyncHandler');
const tx = require('../utils/tx');
const { paginate } = require('../utils/http');
const { businessDate, dayRange } = require('../utils/dates');
const { conflict, notFound } = require('../utils/errors');

/** What the kitchen display needs: live tickets, plus ones finished in the last few minutes for recall. */
exports.board = h(async (req, res) => {
  const filter = { branch: req.scope.branch, $or: [{ status: { $in: ['new', 'accepted', 'preparing', 'ready'] } }, { status: 'served', servedAt: { $gt: new Date(Date.now() - 30 * 60e3) } }, { status: 'cancelled', cancelledAt: { $gt: new Date(Date.now() - 5 * 60e3) } }] };
  if (req.query.station) filter.station = req.query.station;
  const [kots, stations, settings] = await Promise.all([Kot.find(filter).sort({ priority: -1, createdAt: 1 }).limit(300).lean(), KitchenStation.find({ branch: req.scope.branch, isActive: true }).sort({ sort: 1 }).lean(), getSettings(req.scope)]);
  res.json({ kots, stations, warnMinutes: settings.kitchen.warnMinutes, lateMinutes: settings.kitchen.lateMinutes, serverTime: new Date() });
});
exports.list = h(async (req, res) => {
  const q = req.query;
  const opts = dayOpts(await getSettings(req.scope));
  const from = q.from || businessDate(new Date(), opts);
  const filter = { branch: req.scope.branch, createdAt: dayRange(from, q.to || from, opts) };
  if (q.status) filter.status = q.status;
  if (q.station) filter.station = q.station;
  if (/^\d+$/.test(q.q || '')) filter.$or = [{ number: Number(q.q) }, { orderNumber: Number(q.q) }, { tableNumber: Number(q.q) }];
  res.json(await paginate(Kot, filter, { page: q.page, limit: q.limit }));
});
exports.setStatus = h(async (req, res) => res.json(await tx((after) => setKotStatus(req.actor, req.params.id, req.body.status, req.body.itemIds, after))));
exports.priority = h(async (req, res) => {
  const kot = await Kot.findOneAndUpdate({ _id: req.params.id, branch: req.scope.branch }, { $set: { priority: req.body.priority } }, { returnDocument: 'after' });
  if (!kot) throw notFound('Kitchen ticket');
  emitBranch(req.scope.branch, 'kot:updated', kot.toObject());
  res.json(kot);
});
exports.reprint = h(async (req, res) => {
  const kot = await Kot.findOne({ _id: req.params.id, branch: req.scope.branch });
  if (!kot) throw notFound('Kitchen ticket');
  const settings = await getSettings(req.scope);
  const printer = activePrinter(settings, 'kot', kot.station);
  if (!printer || printer.connection === 'browser') {
    await Kot.updateOne({ _id: kot._id }, { $inc: { printCount: 1 } });
    return res.json({ mode: 'browser', kot: { ...kot.toObject(), timezone: settings.day.timezone }, reprint: kot.printCount > 0 });
  }
  const job = await queueKotPrint(req.actor, kot, settings, { reprint: kot.printCount > 0, force: true });
  return res.json({ mode: printer.connection, job: { status: job.status, error: job.error } });
});

/* Stations */
exports.stations = h(async (req, res) => res.json(await KitchenStation.find({ branch: req.scope.branch }).sort({ sort: 1, name: 1 }).lean()));
const saveStation = async (req, row) => {
  row.set(req.body);
  if (row.isDefault) await KitchenStation.updateMany({ branch: req.scope.branch, _id: { $ne: row._id } }, { $set: { isDefault: false } });
  await row.save();
  emitBranch(req.scope.branch, 'menu:updated', {});
  return row;
};
exports.createStation = h(async (req, res) => res.status(201).json(await saveStation(req, new KitchenStation(req.scope))));
exports.updateStation = h(async (req, res) => {
  const row = await KitchenStation.findOne({ _id: req.params.id, branch: req.scope.branch });
  if (!row) throw notFound('Station');
  if (row.isDefault && (req.body.isDefault === false || req.body.isActive === false)) throw conflict('Make another station the default first');
  res.json(await saveStation(req, row));
});
exports.deleteStation = h(async (req, res) => {
  const row = await KitchenStation.findOne({ _id: req.params.id, branch: req.scope.branch });
  if (!row) throw notFound('Station');
  if (row.isDefault) throw conflict('Make another station the default first');
  if (await Kot.exists({ station: row._id, status: { $in: Kot.ACTIVE } })) throw conflict('This station still has open tickets');
  await MenuCategory.updateMany({ branch: req.scope.branch, station: row._id }, { $set: { station: null } });
  await MenuItem.updateMany({ branch: req.scope.branch, station: row._id }, { $set: { station: null } });
  await row.deleteOne();
  res.json({ message: 'Station deleted' });
});
