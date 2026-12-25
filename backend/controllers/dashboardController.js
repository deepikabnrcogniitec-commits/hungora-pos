const { Order, Table, Kot, Inventory, Payment, Refund } = require('../models');
const { paidMatch, runReport, r2 } = require('../services/reports');
const { getSettings, dayOpts } = require('../services/settings');
const h = require('../utils/asyncHandler');
const { businessDate, dayRange, addDays } = require('../utils/dates');
const { PERMISSIONS: P } = require('../utils/permissions');

const salesFor = async (scope, from, to, opts) => {
  const c = { branch: scope.branch, range: dayRange(from, to, opts) };
  const [[s], [r]] = await Promise.all([
    Order.aggregate([{ $match: paidMatch(c) }, { $group: { _id: null, sales: { $sum: '$total' }, bills: { $sum: 1 }, tax: { $sum: '$tax' }, discount: { $sum: '$discount' } } }]),
    Refund.aggregate([{ $match: { branch: scope.branch, createdAt: c.range } }, { $group: { _id: null, amount: { $sum: '$amount' } } }]),
  ]);
  const sales = r2(s?.sales);
  return { sales, bills: s?.bills || 0, tax: r2(s?.tax), discount: r2(s?.discount), refunds: r2(r?.amount), net: r2(sales - (r?.amount || 0)), average: s?.bills ? r2(s.sales / s.bills) : 0 };
};

exports.overview = h(async (req, res) => {
  const { branch } = req.scope;
  const settings = await getSettings(req.scope);
  const opts = dayOpts(settings);
  const today = businessDate(new Date(), opts);
  const from = req.query.from || today;
  const to = req.query.to || from;
  const range = dayRange(from, to, opts);
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
  const canSeeMoney = req.permissions.has(P.VIEW_REPORTS) || req.permissions.has(P.VIEW_BILLING);
  const c = { branch, range };

  const [now, before, byType, statuses, payments, best, hourly, tables, kitchen, lowStock, recent] = await Promise.all([
    salesFor(req.scope, from, to, opts),
    salesFor(req.scope, addDays(from, -days), addDays(from, -1), opts),
    Order.aggregate([{ $match: paidMatch(c) }, { $group: { _id: '$type', sales: { $sum: '$total' }, bills: { $sum: 1 } } }]),
    Order.aggregate([{ $match: { branch, createdAt: range, mergedInto: null } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Payment.aggregate([{ $match: { branch, createdAt: range, status: 'succeeded' } }, { $group: { _id: '$method', amount: { $sum: '$amount' }, count: { $sum: 1 } } }, { $sort: { amount: -1 } }]),
    Order.aggregate([{ $match: paidMatch(c) }, { $unwind: '$items' }, { $match: { 'items.kitchenStatus': { $ne: 'cancelled' } } }, { $group: { _id: { $ifNull: ['$items.menuItem', '$items.name'] }, name: { $first: '$items.name' }, quantity: { $sum: '$items.quantity' }, sales: { $sum: '$items.net' } } }, { $sort: { quantity: -1, sales: -1 } }, { $limit: 6 }]),
    Order.aggregate([{ $match: paidMatch(c) }, { $group: { _id: { $hour: { date: '$paidAt', timezone: opts.timezone } }, sales: { $sum: '$total' }, bills: { $sum: 1 } } }]),
    Table.aggregate([{ $match: { branch } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Kot.find({ branch, status: { $in: ['new', 'accepted', 'preparing', 'ready'] } }).select('status createdAt').lean(),
    Inventory.find({ branch, isArchived: { $ne: true }, $expr: { $lte: ['$currentStock', '$threshold'] } }).select('name currentStock unit threshold').sort({ currentStock: 1 }).limit(8).lean(),
    Order.find({ branch }).select('orderNumber type status total tableNumber customerName createdAt platform paymentStatus').sort({ createdAt: -1 }).limit(8).lean(),
  ]);
  const st = Object.fromEntries(statuses.map((s) => [s._id, s.n]));
  const count = (...k) => k.reduce((s, x) => s + (st[x] || 0), 0);
  const tb = Object.fromEntries(tables.map((t) => [t._id, t.n]));
  const late = Date.now() - settings.kitchen.lateMinutes * 60e3;
  const hours = Array.from({ length: 24 }, (_, i) => (i + opts.dayStartHour) % 24).map((x) => { const f = hourly.find((y) => y._id === x); return { hour: x, sales: r2(f?.sales), bills: f?.bills || 0 }; });

  const body = {
    from, to, today,
    orders: { total: count(...Object.keys(st)), completed: count('completed'), pending: count('pending', 'preparing', 'ready', 'served', 'held'), cancelled: count('cancelled') },
    tables: { total: tables.reduce((s, t) => s + t.n, 0), occupied: tb.occupied || 0, available: tb.available || 0, reserved: tb.reserved || 0, cleaning: tb.cleaning || 0 },
    kitchen: { new: kitchen.filter((k) => ['new', 'accepted'].includes(k.status)).length, preparing: kitchen.filter((k) => k.status === 'preparing').length, ready: kitchen.filter((k) => k.status === 'ready').length, late: kitchen.filter((k) => k.status !== 'ready' && k.createdAt < late).length },
    bestSellers: best.map((b) => ({ name: b.name, quantity: b.quantity, ...(canSeeMoney && { sales: r2(b.sales) }) })),
    lowStock: req.permissions.has(P.VIEW_INVENTORY) ? lowStock : [],
    recentOrders: recent.map((o) => (canSeeMoney ? o : { ...o, total: undefined })),
    money: null,
  };
  if (canSeeMoney) {
    const type = (t) => { const x = byType.find((y) => y._id === t); return { sales: r2(x?.sales), bills: x?.bills || 0 }; };
    body.money = { ...now, previous: before, byType: { dine_in: type('dine_in'), takeaway: type('takeaway'), delivery: type('delivery'), online: type('online') }, payments: payments.map((p) => ({ method: p._id, amount: r2(p.amount), count: p.count })), hourly: hours };
  }
  res.json(body);
});

/** Daily, weekly or monthly sales, with quiet periods filled in as zero. */
exports.trend = h(async (req, res) => {
  const settings = await getSettings(req.scope);
  const opts = dayOpts(settings);
  const today = businessDate(new Date(), opts);
  const { group } = req.query;
  const from = { day: addDays(today, -13), week: addDays(today, -7 * 11), month: `${addDays(`${today.slice(0, 7)}-01`, -330).slice(0, 7)}-01` }[group];
  const { rows } = await runReport('sales', { scope: req.scope, settings, from, to: today, group });
  const keys = [];
  for (let d = from; d <= today; d = addDays(d, 1)) {
    const k = group === 'day' ? d : group === 'month' ? d.slice(0, 7) : isoWeek(d);
    if (keys.at(-1) !== k) keys.push(k);
  }
  const map = new Map(rows.map((r) => [r.period, r]));
  res.json(keys.map((k) => ({ period: k, sales: map.get(k)?.total || 0, net: map.get(k)?.net || 0, bills: map.get(k)?.orders || 0 })));
});
const isoWeek = (ymd) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const y = d.getUTCFullYear();
  return `${y}-W${String(Math.ceil(((d - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7)).padStart(2, '0')}`;
};

/* Addresses kept from the original app */
exports.runningOrders = h(async (req, res) => res.json(await Order.find({ branch: req.scope.branch, type: 'dine_in', status: { $in: Order.OPEN } }).populate('table').sort({ createdAt: -1 })));
exports.onlineOrders = h(async (req, res) => res.json(await Order.find({ branch: req.scope.branch, type: 'online', status: { $in: Order.OPEN } }).sort({ createdAt: -1 })));
const legacySales = (group) => h(async (req, res) => {
  const settings = await getSettings(req.scope);
  const to = req.query.date || businessDate(new Date(), dayOpts(settings));
  const from = { day: to, week: addDays(to, -6), month: `${to.slice(0, 7)}-01` }[group];
  res.json(await runReport('sales', { scope: req.scope, settings, from, to, group: 'day' }));
});
exports.daily = legacySales('day');
exports.weekly = legacySales('week');
exports.monthly = legacySales('month');
