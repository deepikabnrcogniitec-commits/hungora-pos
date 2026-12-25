const { Customer, Order, LoyaltyEntry } = require('../models');
const audit = require('../services/audit');
const h = require('../utils/asyncHandler');
const { paginate, like } = require('../utils/http');
const { PERMISSIONS: P } = require('../utils/permissions');
const { badRequest, forbidden, notFound } = require('../utils/errors');

const DAY = 864e5;
/** Segments are worked out from real visits and spending each time, never stored. */
const SEGMENTS = {
  new: () => ({ visits: { $lte: 1 }, createdAt: { $gt: new Date(Date.now() - 30 * DAY) } }),
  regular: () => ({ visits: { $gte: 3 }, lastVisitAt: { $gt: new Date(Date.now() - 45 * DAY) } }),
  vip: () => ({ totalSpent: { $gte: 10000 } }),
  lapsed: () => ({ visits: { $gte: 1 }, lastVisitAt: { $lt: new Date(Date.now() - 60 * DAY) } }),
};
const segmentsOf = (c) => {
  const now = Date.now();
  const last = c.lastVisitAt ? now - new Date(c.lastVisitAt) : Infinity;
  return [
    c.totalSpent >= 10000 && 'vip', c.visits >= 3 && last < 45 * DAY && 'regular', c.visits >= 1 && last > 60 * DAY && 'lapsed', c.visits <= 1 && now - new Date(c.createdAt) < 30 * DAY && 'new',
  ].filter(Boolean);
};
const load = async (req) => {
  const c = await Customer.findOne({ _id: req.params.id, restaurant: req.scope.restaurant });
  if (!c) throw notFound('Customer');
  return c;
};

exports.list = h(async (req, res) => {
  const { q, segment, page, limit, sort } = req.query;
  const filter = { restaurant: req.scope.restaurant, isActive: true, ...(segment && SEGMENTS[segment]()) };
  if (q) filter.$or = [{ name: like(q) }, { phone: like(q) }, { email: like(q) }];
  const out = await paginate(Customer, filter, { page, limit, sort: { recent: { lastVisitAt: -1 }, spent: { totalSpent: -1 }, visits: { visits: -1 }, name: { name: 1 } }[sort || 'recent'] });
  res.json({ ...out, items: out.items.map((c) => ({ ...c, segments: segmentsOf(c) })) });
});
exports.segments = h(async (req, res) => {
  const base = { restaurant: req.scope.restaurant, isActive: true };
  const counts = await Promise.all(Object.entries(SEGMENTS).map(async ([k, f]) => [k, await Customer.countDocuments({ ...base, ...f() })]));
  res.json({ all: await Customer.countDocuments(base), ...Object.fromEntries(counts) });
});
exports.get = h(async (req, res) => {
  const c = await load(req);
  const [orders, loyalty, favourites] = await Promise.all([
    Order.find({ customer: c._id }).select('orderNumber type status total createdAt paymentStatus invoiceNumber tableNumber').sort({ createdAt: -1 }).limit(30).lean(),
    LoyaltyEntry.find({ customer: c._id }).sort({ createdAt: -1 }).limit(30).lean(),
    Order.aggregate([{ $match: { customer: c._id, invoice: { $ne: null } } }, { $unwind: '$items' }, { $match: { 'items.kitchenStatus': { $ne: 'cancelled' } } }, { $group: { _id: '$items.name', quantity: { $sum: '$items.quantity' } } }, { $sort: { quantity: -1 } }, { $limit: 5 }]),
  ]);
  const gap = c.visits > 1 && c.firstVisitAt ? Math.round((c.lastVisitAt - c.firstVisitAt) / DAY / (c.visits - 1)) : null;
  res.json({ ...c.toObject(), segments: segmentsOf(c), orders, loyalty, favourites: favourites.map((f) => ({ name: f._id, quantity: f.quantity })), daysBetweenVisits: gap, averageSpend: c.visits ? Math.round((c.totalSpent / c.visits) * 100) / 100 : 0 });
});
/** A standing discount skips approval at the till, so only someone who may approve discounts can set it. */
const checkDiscount = async (req, now, name) => {
  const next = req.body.discountPercent;
  if (next === undefined || next === now) return;
  if (!req.actor.permissions.has(P.APPROVE_DISCOUNT)) throw forbidden('Only someone who can approve discounts may set a customer discount');
  await audit(req.actor, 'customer.discount', { entity: 'Customer', id: req.params.id, summary: `Standing discount for ${name}: ${now}% to ${next}%` });
};
exports.create = h(async (req, res) => {
  await checkDiscount(req, 0, req.body.name);
  res.status(201).json(await new Customer({ ...req.body, restaurant: req.scope.restaurant }).save());
});
exports.update = h(async (req, res) => {
  const c = await load(req);
  await checkDiscount(req, c.discountPercent || 0, c.name);
  c.set(req.body);
  await c.save();
  res.json(c);
});
exports.adjustPoints = h(async (req, res) => {
  const { points, note } = req.body;
  const c = await Customer.findOneAndUpdate({ _id: req.params.id, restaurant: req.scope.restaurant, loyaltyPoints: { $gte: points < 0 ? -points : 0 } }, { $inc: { loyaltyPoints: points } }, { returnDocument: 'after' });
  if (!c) throw badRequest('This customer does not have that many points');
  await new LoyaltyEntry({ ...req.scope, customer: c._id, type: 'adjust', points, balanceAfter: c.loyaltyPoints, note, byName: req.user.name }).save();
  await audit(req.actor, 'loyalty.adjusted', { entity: 'Customer', id: c._id, summary: `${points > 0 ? '+' : ''}${points} points for ${c.name}: ${note}` });
  res.json(c);
});
exports.remove = h(async (req, res) => {
  const c = await load(req);
  c.isActive = false;
  await c.save();
  await audit(req.actor, 'customer.hidden', { entity: 'Customer', id: c._id, summary: `${c.name} removed from the customer list` });
  res.json({ message: 'Customer removed from the list. Past bills are unchanged.' });
});
