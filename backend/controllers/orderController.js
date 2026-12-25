const { Order, Kot, Refund } = require('../models');
const svc = require('../services/orders');
const payments = require('../services/payments');
const { getSettings, dayOpts } = require('../services/settings');
const { receiptData } = require('../services/receipts');
const { receiptDoc } = require('../services/printing/documents');
const { queueJob, activePrinter } = require('../services/printing');
const { setKotStatus } = require('../services/kot');
const { platformStatus } = require('../services/aggregator');
const h = require('../utils/asyncHandler');
const tx = require('../utils/tx');
const { paginate, like } = require('../utils/http');
const { dayRange } = require('../utils/dates');
const { badRequest } = require('../utils/errors');

const full = async (req, order) => {
  const [paid, refunds, kots] = await Promise.all([
    svc.paymentsFor(order._id), Refund.find({ order: order._id }).sort({ createdAt: 1 }).lean(),
    Kot.find({ 'items._id': { $in: order.items.flatMap((i) => i.kotItems) } }).sort({ createdAt: 1 }).lean(),
  ]);
  const populated = await order.populate([{ path: 'customer', select: 'name phone loyaltyPoints discountPercent visits totalSpent preferences' }]);
  return { ...populated.toJSON(), payments: paid, refunds, kots };
};

exports.list = h(async (req, res) => {
  const q = req.query;
  const filter = { branch: req.scope.branch };
  if (q.type) filter.type = q.type;
  if (q.open) filter.status = { $in: Order.OPEN };
  else if (q.status) filter.status = { $in: q.status.split(',') };
  if (q.paymentStatus) filter.paymentStatus = q.paymentStatus;
  if (q.tableId) filter.table = q.tableId;
  if (q.customer) filter.customer = q.customer;
  const from = q.date || q.from;
  const to = q.date || q.to || q.from;
  if (from) filter.createdAt = dayRange(from, to, dayOpts(await getSettings(req.scope)));
  if (q.q) {
    const or = [{ customerName: like(q.q) }, { customerPhone: like(q.q) }, { invoiceNumber: like(q.q) }, { platformOrderId: like(q.q) }];
    if (/^\d+$/.test(q.q)) or.push({ orderNumber: Number(q.q) }, { tableNumber: Number(q.q) });
    filter.$or = or;
  }
  res.json(await paginate(Order, filter, { page: q.page, limit: q.limit, select: '-timeline' }));
});

exports.get = h(async (req, res) => res.json(await full(req, await svc.loadOrder(req.scope, req.params.id))));
exports.create = h(async (req, res) => res.status(201).json(await full(req, await svc.createOrder(req.actor, req.body))));

const act = (fn) => h(async (req, res) => res.json(await full(req, await fn(req))));
exports.addItems = act((r) => svc.addItems(r.actor, r.params.id, r.body));
exports.updateItem = act((r) => svc.updateItem(r.actor, r.params.id, r.params.itemId, r.body));
exports.cancelItem = act((r) => svc.cancelItem(r.actor, r.params.id, r.params.itemId, r.body));
exports.details = act((r) => svc.updateDetails(r.actor, r.params.id, r.body));
exports.hold = act((r) => svc.holdOrder(r.actor, r.params.id));
exports.resume = act((r) => svc.resumeOrder(r.actor, r.params.id, r.body));
exports.send = act((r) => svc.sendToKitchen(r.actor, r.params.id));
exports.discount = act((r) => svc.setDiscount(r.actor, r.params.id, r.body));
exports.customerDiscount = act((r) => svc.setCustomerDiscount(r.actor, r.params.id));
exports.coupon = act((r) => svc.setCoupon(r.actor, r.params.id, r.body));
exports.loyalty = act((r) => svc.setLoyalty(r.actor, r.params.id, r.body));
exports.merge = act((r) => svc.mergeOrders(r.actor, r.params.id, r.body));
exports.transfer = act((r) => svc.transferTable(r.actor, r.params.id, r.body));

exports.cancel = act(async (r) => {
  const order = await svc.cancelOrder(r.actor, r.params.id, r.body);
  if (order.platform) platformStatus(r.scope, order, order.platformStatus === 'rejected' ? 'reject' : 'cancel', { reason: r.body.reason });
  return order;
});
exports.serve = act(async (r) => {
  const order = await svc.serve(r.actor, r.params.id);
  if (order.platform) platformStatus(r.scope, order, 'pickedUp');
  return order;
});

exports.split = h(async (req, res) => {
  const { order, newOrder } = await svc.splitOrder(req.actor, req.params.id, req.body);
  res.status(201).json({ order: await full(req, order), newOrder: await full(req, newOrder) });
});

exports.pay = h(async (req, res) => {
  const result = await payments.pay(req.actor, req.params.id, req.body);
  res.status(result.replayed ? 200 : 201).json({ ...(await full(req, result.order)), replayed: result.replayed || false });
});
exports.refund = h(async (req, res) => {
  const result = await payments.refund(req.actor, req.params.id, req.body);
  res.status(result.replayed ? 200 : 201).json({ ...(await full(req, result.order)), refund: result.refund });
});
exports.completeRefund = h(async (req, res) => res.json(await payments.completeRefund(req.actor, req.params.id, req.body.reference)));

exports.receipt = h(async (req, res) => res.json(await receiptData(req.scope, req.params.id, { duplicate: true })));

/** Count the print, and send it to a thermal printer when one is set up. */
exports.printBill = h(async (req, res) => {
  const settings = await getSettings(req.scope);
  const data = await receiptData(req.scope, req.params.id, { duplicate: true });
  await Order.updateOne({ _id: data.orderId }, [{ $set: { billPrints: { $add: [{ $ifNull: ['$billPrints', 0] }, 1] }, billedAt: { $ifNull: ['$billedAt', '$$NOW'] } } }], { updatePipeline: true });
  const printer = activePrinter(settings, 'receipt');
  if (!printer || printer.connection === 'browser') return res.json({ mode: 'browser', data });
  const job = await queueJob(req.scope, printer, { kind: 'receipt', title: `Bill ${data.orderLabel}`, data: receiptDoc(data, printer.paperWidth), order: data.orderId });
  return res.json({ mode: printer.connection, data, job: { _id: job._id, status: job.status, error: job.error } });
});

/* ---- Routes kept from the original app ---- */
exports.legacyStatus = act(async (r) => {
  const { status, reason } = r.body;
  if (status === 'cancelled') return svc.cancelOrder(r.actor, r.params.id, { reason: reason || 'Cancelled' });
  if (status === 'served' || status === 'completed') {
    const order = await svc.serve(r.actor, r.params.id);
    if (status === 'completed' && order.status !== 'completed') throw badRequest('Take the payment to complete this order', 'UNPAID');
    return order;
  }
  if (['preparing', 'ready'].includes(status)) {
    const order = await svc.loadOrder(r.scope, r.params.id);
    const kots = await Kot.find({ order: order._id, status: { $in: Kot.ACTIVE } }).select('_id').lean();
    for (const k of kots) await tx((after) => setKotStatus(r.actor, k._id, status, null, after));
    return svc.loadOrder(r.scope, r.params.id);
  }
  throw badRequest('Unknown order status');
});
exports.kitchenItems = h(async (req, res) => {
  const kots = await Kot.find({ branch: req.scope.branch, status: { $in: Kot.ACTIVE } }).sort({ createdAt: 1 }).lean();
  res.json(kots.flatMap((k) => k.items.filter((i) => ['new', 'accepted', 'preparing'].includes(i.status)).map((i) => ({
    _id: i._id, kot: k._id, order: k.order, orderNumber: k.orderNumber, tableNumber: k.tableNumber, itemName: i.name, quantity: i.quantity - i.cancelledQty, status: i.status, notes: i.notes, platform: k.platform, createdAt: k.createdAt,
  }))));
});
exports.kitchenItemStatus = h(async (req, res) => {
  const map = { queued: 'new', cooking: 'preparing' };
  const kot = await Kot.findOne({ branch: req.scope.branch, 'items._id': req.params.id }).select('_id').lean();
  if (!kot) throw badRequest('Kitchen item not found');
  res.json(await tx((after) => setKotStatus(req.actor, kot._id, map[req.body.status] || req.body.status, [req.params.id], after)));
});
