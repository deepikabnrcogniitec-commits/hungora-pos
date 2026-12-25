const { Table, Floor, Order, Reservation, Customer } = require('../models');
const { emitBranch } = require('../services/realtime');
const { syncTable } = require('../services/tables');
const { getSettings, dayOpts } = require('../services/settings');
const audit = require('../services/audit');
const h = require('../utils/asyncHandler');
const tx = require('../utils/tx');
const { dayRange } = require('../utils/dates');
const { toPaise, toRupees } = require('../utils/money');
const { badRequest, conflict, notFound } = require('../utils/errors');

const changed = (req) => emitBranch(req.scope.branch, 'table:updated', {});
const load = async (req, id = req.params.id) => {
  const t = await Table.findOne({ _id: id, branch: req.scope.branch });
  if (!t) throw notFound('Table');
  return t;
};

/** Tables with their live orders, bill totals and next booking. */
exports.list = h(async (req, res) => {
  const { branch } = req.scope;
  const filter = { branch };
  for (const k of ['status', 'section', 'floor']) if (req.query[k]) filter[k] = req.query[k];
  const [tables, orders, bookings] = await Promise.all([
    Table.find(filter).sort({ number: 1 }).lean(),
    Order.find({ branch, type: 'dine_in', status: { $in: Order.OPEN } }).select('orderNumber table status total amountPaid guests waiterName createdAt customerName billPrints').sort({ createdAt: 1 }).lean(),
    Reservation.find({ branch, status: 'booked', table: { $ne: null }, startAt: { $gt: new Date(Date.now() - 3600e3), $lt: new Date(Date.now() + 12 * 3600e3) } }).sort({ startAt: 1 }).lean(),
  ]);
  res.json(tables.map((t) => {
    const mine = orders.filter((o) => String(o.table) === String(t._id));
    return {
      ...t, orders: mine, openTotal: toRupees(mine.reduce((s, o) => s + toPaise(o.total) - toPaise(o.amountPaid), 0)),
      nextReservation: bookings.find((b) => String(b.table) === String(t._id)) || null, joined: tables.filter((x) => String(x.mergedInto) === String(t._id)).map((x) => x.number),
    };
  }));
});
exports.get = h(async (req, res) => {
  const t = await load(req);
  const orders = await Order.find({ branch: req.scope.branch, table: t._id, status: { $in: Order.OPEN } }).sort({ createdAt: 1 });
  res.json({ ...t.toObject(), orders });
});
exports.stats = h(async (req, res) => {
  const rows = await Table.find({ branch: req.scope.branch }).select('status section').lean();
  const count = (list) => ({ total: list.length, ...Object.fromEntries(['available', 'occupied', 'reserved', 'cleaning'].map((s) => [s, list.filter((t) => t.status === s).length])) });
  res.json({ ...count(rows), bySection: Object.fromEntries([...new Set(rows.map((r) => r.section))].map((s) => [s, count(rows.filter((r) => r.section === s))])) });
});
const checkFloor = async (req) => {
  if (req.body.floor && !(await Floor.exists({ _id: req.body.floor, branch: req.scope.branch }))) throw badRequest('Unknown floor');
};
exports.create = h(async (req, res) => {
  await checkFloor(req);
  const floor = req.body.floor || (await Floor.findOne({ branch: req.scope.branch }).sort({ sort: 1 }))?._id;
  const t = await new Table({ ...req.body, floor, ...req.scope }).save();
  await audit(req.actor, 'table.created', { entity: 'Table', id: t._id, summary: `Table ${t.number} added` });
  changed(req);
  res.status(201).json(t);
});
exports.update = h(async (req, res) => {
  const t = await load(req);
  await checkFloor(req);
  t.set(req.body);
  await t.save();
  changed(req);
  res.json(t);
});
exports.layout = h(async (req, res) => {
  await Table.bulkWrite(req.body.tables.map(({ id, x, y, floor, shape }) => ({ updateOne: { filter: { _id: id, branch: req.scope.branch }, update: { $set: { x, y, ...(floor && { floor }), ...(shape && { shape }) } } } })));
  changed(req);
  res.json({ message: 'Layout saved' });
});
exports.setStatus = h(async (req, res) => {
  const t = await load(req);
  const { status, reservationName, reservationTime } = req.body;
  const open = await Order.exists({ branch: req.scope.branch, table: t._id, status: { $in: Order.OPEN } });
  if (open && status !== 'occupied') throw conflict('This table has an open order. Bill or cancel it first.', 'TABLE_IN_USE');
  if (!open && status === 'occupied') throw badRequest('A table becomes occupied when an order starts');
  t.status = status;
  t.reservationName = status === 'reserved' ? reservationName || t.reservationName : null;
  t.reservationTime = status === 'reserved' ? reservationTime || t.reservationTime : null;
  await t.save();
  changed(req);
  res.json(t);
});
exports.release = h(async (req, res) => {
  const t = await load(req);
  if (await Order.exists({ branch: req.scope.branch, table: t._id, status: { $in: Order.OPEN } })) throw conflict('This table has an open order. Bill or cancel it first.', 'TABLE_IN_USE');
  Object.assign(t, { status: 'available', currentOrderId: null, reservationName: null, reservationTime: null, occupiedAt: undefined, mergedInto: null });
  await t.save();
  await Table.updateMany({ branch: req.scope.branch, mergedInto: t._id }, { $set: { mergedInto: null, status: 'available' } });
  changed(req);
  res.json(t);
});
exports.remove = h(async (req, res) => {
  const t = await load(req);
  if (await Order.exists({ branch: req.scope.branch, table: t._id, status: { $in: Order.OPEN } })) throw conflict('A table with an open order cannot be deleted');
  if (await Reservation.exists({ table: t._id, status: 'booked' })) throw conflict('Move or cancel the bookings for this table first');
  await t.deleteOne();
  await audit(req.actor, 'table.deleted', { entity: 'Table', id: t._id, summary: `Table ${t.number} deleted` });
  changed(req);
  res.json({ message: 'Table deleted' });
});

/** Join tables for one large party: the others follow the main table until it is free again. */
exports.join = h(async (req, res) => {
  const main = await load(req);
  if (main.mergedInto) throw conflict('This table is already joined to another one');
  for (const id of req.body.tableIds) {
    const t = await load(req, id);
    if (String(t._id) === String(main._id)) throw badRequest('Choose a different table');
    if (t.mergedInto || t.status !== 'available') throw conflict(`Table ${t.number} is not free`);
    if (await Table.exists({ mergedInto: t._id })) throw conflict(`Table ${t.number} already has tables joined to it`);
    t.mergedInto = main._id;
    t.status = 'occupied';
    await t.save();
  }
  changed(req);
  res.json({ message: 'Tables joined' });
});
exports.separate = h(async (req, res) => {
  const main = await load(req);
  await Table.updateMany({ branch: req.scope.branch, mergedInto: main._id }, { $set: { mergedInto: null, status: 'available' } });
  changed(req);
  res.json({ message: 'Tables separated' });
});

/* Floors */
exports.floors = h(async (req, res) => res.json(await Floor.find({ branch: req.scope.branch }).sort({ sort: 1, createdAt: 1 }).lean()));
exports.createFloor = h(async (req, res) => res.status(201).json(await new Floor({ ...req.body, ...req.scope }).save()));
exports.updateFloor = h(async (req, res) => {
  const f = await Floor.findOneAndUpdate({ _id: req.params.id, branch: req.scope.branch }, { $set: req.body }, { returnDocument: 'after', runValidators: true });
  if (!f) throw notFound('Floor');
  res.json(f);
});
exports.deleteFloor = h(async (req, res) => {
  if (await Table.exists({ branch: req.scope.branch, floor: req.params.id })) throw conflict('Move or delete the tables on this floor first');
  if ((await Floor.countDocuments({ branch: req.scope.branch })) <= 1) throw conflict('Keep at least one floor');
  await Floor.deleteOne({ _id: req.params.id, branch: req.scope.branch });
  res.json({ message: 'Floor deleted' });
});

/* Reservations */
const assertFree = async (req, { table, startAt, durationMinutes, id }) => {
  if (!table) return;
  await load(req, table);
  const start = new Date(startAt);
  const end = new Date(start.getTime() + durationMinutes * 60e3);
  const near = await Reservation.find({ table, status: { $in: ['booked', 'seated'] }, ...(id && { _id: { $ne: id } }), startAt: { $lt: end, $gt: new Date(start.getTime() - 24 * 3600e3) } }).lean();
  const clash = near.find((r) => r.startAt.getTime() + r.durationMinutes * 60e3 > start.getTime());
  if (clash) throw conflict(`This table is booked for ${clash.name} at ${clash.startAt.toLocaleTimeString('en-IN', { timeZone: (await getSettings(req.scope)).day.timezone, hour: '2-digit', minute: '2-digit' })}`, 'TABLE_BOOKED');
};
exports.reservations = h(async (req, res) => {
  const opts = dayOpts(await getSettings(req.scope));
  const filter = { branch: req.scope.branch };
  if (req.query.date) filter.startAt = dayRange(req.query.date, req.query.date, opts);
  else filter.startAt = { $gt: new Date(Date.now() - 6 * 3600e3) };
  if (req.query.status) filter.status = req.query.status;
  res.json(await Reservation.find(filter).populate('table', 'number capacity floor').sort({ startAt: 1 }).limit(300).lean());
});
exports.createReservation = h(async (req, res) => {
  await assertFree(req, req.body);
  const known = req.body.phone && (await Customer.findOne({ restaurant: req.scope.restaurant, phone: req.body.phone }).select('_id').lean());
  const r = await new Reservation({ ...req.body, ...req.scope, customer: known?._id, createdBy: req.user._id }).save();
  await audit(req.actor, 'reservation.created', { entity: 'Reservation', id: r._id, summary: `Booking for ${r.name}, ${r.partySize} guests` });
  emitBranch(req.scope.branch, 'reservation:updated', {});
  res.status(201).json(r);
});
exports.updateReservation = h(async (req, res) => {
  const r = await Reservation.findOne({ _id: req.params.id, branch: req.scope.branch });
  if (!r) throw notFound('Booking');
  const next = { table: r.table, startAt: r.startAt, durationMinutes: r.durationMinutes, ...req.body };
  if (['table', 'startAt', 'durationMinutes'].some((k) => req.body[k] !== undefined)) await assertFree(req, { ...next, id: r._id });
  r.set(req.body);
  await r.save();
  if (['cancelled', 'no_show', 'completed'].includes(r.status) && r.table) await Table.updateOne({ _id: r.table, status: 'reserved' }, { $set: { status: 'available', reservationName: null, reservationTime: null } });
  emitBranch(req.scope.branch, 'reservation:updated', {});
  changed(req);
  res.json(r);
});
/** One-step reserve kept from the original app: marks a free table as reserved now. */
exports.reserve = h(async (req, res) => {
  const t = await load(req);
  if (t.status !== 'available') throw conflict('This table is not free');
  t.status = 'reserved';
  t.reservationName = req.body.reservationName;
  t.reservationTime = req.body.reservationTime;
  await t.save();
  changed(req);
  res.json(t);
});
exports.refreshStatus = h(async (req, res) => res.json(await tx((after) => syncTable(req.actor, req.params.id, after))));
