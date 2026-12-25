const { CashSession, Notification } = require('../models');
const { reconcile } = require('../services/cash');
const audit = require('../services/audit');
const h = require('../utils/asyncHandler');
const { paginate } = require('../utils/http');
const { toPaise, toRupees } = require('../utils/money');
const { conflict, notFound } = require('../utils/errors');

/* Cash drawer */
const openSession = async (req) => {
  const s = await CashSession.findOne({ branch: req.scope.branch, status: 'open' });
  if (!s) throw notFound('Open cash drawer');
  return s;
};
exports.currentSession = h(async (req, res) => {
  const s = await CashSession.findOne({ branch: req.scope.branch, status: 'open' }).lean();
  res.json(s ? { ...s, ...(await reconcile(s)) } : null);
});
exports.openSession = h(async (req, res) => {
  try {
    const s = await new CashSession({ ...req.scope, openingFloat: req.body.openingFloat, openedBy: req.user._id, openedByName: req.user.name }).save();
    await audit(req.actor, 'cash.opened', { entity: 'CashSession', id: s._id, summary: `Cash drawer opened with ₹${s.openingFloat}` });
    res.status(201).json(s);
  } catch (e) {
    if (e.code === 11000) throw conflict('The cash drawer is already open');
    throw e;
  }
});
exports.cashEntry = h(async (req, res) => {
  const s = await openSession(req);
  s.entries.push({ ...req.body, byName: req.user.name });
  await s.save();
  await audit(req.actor, `cash.${req.body.type}`, { entity: 'CashSession', id: s._id, summary: `₹${req.body.amount} cash ${req.body.type}: ${req.body.reason}` });
  res.json({ ...s.toObject(), ...(await reconcile(s)) });
});
exports.closeSession = h(async (req, res) => {
  const s = await openSession(req);
  const { totals, expectedCash } = await reconcile(s);
  s.set({ status: 'closed', closedBy: req.user._id, closedByName: req.user.name, closedAt: new Date(), totals, expectedCash, countedCash: req.body.countedCash, difference: toRupees(toPaise(req.body.countedCash) - toPaise(expectedCash)), notes: req.body.notes });
  await s.save();
  await audit(req.actor, 'cash.closed', { entity: 'CashSession', id: s._id, summary: `Cash drawer closed. Expected ₹${expectedCash}, counted ₹${s.countedCash}` });
  res.json(s);
});
exports.sessions = h(async (req, res) => res.json(await paginate(CashSession, { branch: req.scope.branch }, { page: req.query.page, limit: req.query.limit })));

/* Notifications: a user sees their own and those for permissions they hold. */
const mine = (req) => ({ branch: req.scope.branch, createdAt: { $gte: req.user.createdAt }, $or: [{ user: req.user._id }, { user: null, permission: { $in: [...req.permissions] } }] });
exports.notifications = h(async (req, res) => {
  const filter = { ...mine(req), ...(req.query.unread && { readBy: { $ne: req.user._id } }) };
  const [out, unread] = await Promise.all([paginate(Notification, filter, { page: req.query.page, limit: req.query.limit }), Notification.countDocuments({ ...mine(req), readBy: { $ne: req.user._id } })]);
  res.json({ ...out, unread, items: out.items.map(({ readBy, ...n }) => ({ ...n, read: readBy.some((u) => String(u) === String(req.user._id)) })) });
});
exports.markRead = h(async (req, res) => {
  await Notification.updateMany({ ...mine(req), ...(req.body.ids?.length && { _id: { $in: req.body.ids } }) }, { $addToSet: { readBy: req.user._id } });
  res.json({ message: 'Marked as read' });
});
