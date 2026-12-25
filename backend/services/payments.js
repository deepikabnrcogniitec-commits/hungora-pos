const { Order, Payment, Refund, Invoice, Counter, Customer, Coupon, LoyaltyEntry, CashSession, Restaurant, Branch } = require('../models');
const orders = require('./orders');
const { serveOrder } = require('./kot');
const { getSettings, dayOpts } = require('./settings');
const { syncTable } = require('./tables');
const { emitBranch } = require('./realtime');
const { requireOrApprove } = require('./approval');
const notify = require('./notify');
const audit = require('./audit');
const tx = require('../utils/tx');
const { toPaise, toRupees, sumPaise } = require('../utils/money');
const { businessDate, financialYear } = require('../utils/dates');
const { PERMISSIONS: P } = require('../utils/permissions');
const { badRequest, conflict, notFound } = require('../utils/errors');

const METHOD_LABEL = { cash: 'Cash', card: 'Card', upi: 'UPI', online: 'Online' };
const formatAddress = (a = {}) => [a.line1, a.line2, a.city, a.state, a.pincode].filter(Boolean).join(', ');

const sellerFor = async (scope) => {
  const r = await Restaurant.findById(scope.restaurant).lean();
  const b = await Branch.findById(scope.branch).lean();
  return {
    name: r?.name || 'Restaurant', legalName: r?.legalName, branch: b?.name, logoUrl: r?.logoUrl, phone: b?.phone || r?.phone, email: r?.email,
    address: formatAddress(b?.address) || formatAddress(r?.address), gstin: b?.gstin || r?.gstin, fssai: r?.fssai, stateCode: b?.address?.stateCode || r?.address?.stateCode,
  };
};

const lineDetail = (i) => [i.variantName, ...(i.modifiers || []).map((m) => m.name)].filter(Boolean).join(', ');

/** Issue the next invoice in the financial year's series and freeze the bill into it. */
const issueInvoice = async (actor, order, settings) => {
  const fy = financialYear(businessDate(new Date(), dayOpts(settings)));
  const sequence = await Counter.next(`invoice:${actor.scope.branch}:${fy}`);
  const branch = await Branch.findById(actor.scope.branch).select('code').lean();
  const number = [settings.numbering?.invoicePrefix, branch?.code, fy, String(sequence).padStart(5, '0')].filter(Boolean).join('/');
  const totals = {};
  for (const k of ['subtotal', 'itemDiscount', 'billDiscountAmount', 'couponDiscount', 'loyaltyDiscount', 'discount', 'serviceCharge', 'serviceChargePercent', 'packagingCharge', 'deliveryCharge', 'taxableAmount', 'cgst', 'sgst', 'igst', 'tax', 'roundOff', 'total', 'pricesIncludeTax']) totals[k] = order[k];
  const invoice = new Invoice({
    ...actor.scope, number, financialYear: fy, sequence, order: order._id, orderNumber: order.orderNumber,
    seller: await sellerFor(actor.scope), buyer: { name: order.customerName, phone: order.customerPhone, address: order.deliveryAddress },
    lines: order.items.filter((i) => i.kitchenStatus !== 'cancelled').map((i) => ({
      name: i.name, detail: lineDetail(i), hsn: i.hsn, quantity: i.quantity, price: i.price, gross: i.gross, discount: i.discountAmount, net: i.net, taxRate: i.taxRate, tax: i.taxAmount,
    })),
    totals, taxBreakup: order.taxBreakup.map((t) => t.toObject?.() || t),
  });
  await invoice.save();
  order.invoice = invoice._id;
  order.invoiceNumber = number;
  return invoice;
};

/** Everything that happens once, at the moment a bill is fully paid. */
const settle = async (actor, order, settings, after) => {
  await orders.sendUnsent(actor, order, settings, after);
  order.paymentStatus = 'paid';
  order.paidAt = new Date();
  await issueInvoice(actor, order, settings);

  if (order.coupon?.id) {
    const used = await Coupon.updateOne(
      { _id: order.coupon.id, $expr: { $or: [{ $eq: ['$usageLimit', 0] }, { $lt: ['$usedCount', '$usageLimit'] }] } }, { $inc: { usedCount: 1 } },
    );
    if (!used.modifiedCount) throw conflict('This coupon was fully used while the bill was open. Remove it and try again.', 'COUPON_INVALID');
  }

  if (order.customer) {
    const { loyalty } = settings;
    const redeem = order.loyalty?.points || 0;
    const earn = loyalty?.enabled ? Math.floor((toPaise(order.total) / 10000) * loyalty.pointsPer100) : 0;
    const now = new Date();
    const customer = await Customer.findOneAndUpdate(
      { _id: order.customer, loyaltyPoints: { $gte: redeem } },
      [{ $set: {
        loyaltyPoints: { $add: ['$loyaltyPoints', earn - redeem] }, totalSpent: { $round: [{ $add: ['$totalSpent', order.total] }, 2] }, visits: { $add: ['$visits', 1] },
        firstVisitAt: { $ifNull: ['$firstVisitAt', now] }, lastVisitAt: now,
      } }], { returnDocument: 'after', updatePipeline: true },
    );
    if (!customer) throw conflict('The customer no longer has enough points. Remove the points and try again.', 'POINTS');
    const base = { ...actor.scope, customer: customer._id, order: order._id, byName: actor.user?.name };
    if (redeem) await new LoyaltyEntry({ ...base, type: 'redeem', points: -redeem, balanceAfter: customer.loyaltyPoints - earn }).save();
    if (earn) await new LoyaltyEntry({ ...base, type: 'earn', points: earn, balanceAfter: customer.loyaltyPoints }).save();
  }
  // Guests at a table pay after eating, so food marked ready has reached them. Anything still cooking keeps the table in use.
  if (order.type === 'dine_in' && order.items.every((i) => ['ready', 'served', 'cancelled'].includes(i.kitchenStatus))) await serveOrder(actor, order, after);
  const done = await orders.completeIfDone(actor, order, settings, after);
  return done;
};

const fetchResult = async (orderId) => ({ order: await Order.findById(orderId), payments: await orders.paymentsFor(orderId) });

/**
 * Take one or more payments. `idempotencyKey` identifies the attempt: sending the
 * same request again (double tap, lost connection) returns the first result
 * instead of charging twice.
 */
const pay = async (actor, id, { payments, idempotencyKey }) => {
  const keys = payments.map((_, i) => `${idempotencyKey}:${i}`);
  const replay = async () => {
    const earlier = await Payment.findOne({ branch: actor.scope.branch, idempotencyKey: keys[0] || `${idempotencyKey}:0`, status: 'succeeded' }).lean();
    if (!earlier) return null;
    const order = await orders.loadOrder(actor.scope, id);
    if (String(earlier.order) !== String(order._id)) throw conflict('This payment reference was already used on another order');
    return { ...(await fetchResult(earlier.order)), replayed: true };
  };
  const seen = await replay();
  if (seen) return seen;

  try {
    const orderId = await tx(async (after) => {
      const settings = await getSettings(actor.scope);
      const order = await orders.loadOrder(actor.scope, id);
      if (order.status === 'cancelled') throw conflict('This order was cancelled');
      if (order.invoice) throw conflict('This order is already paid', 'ALREADY_PAID');
      if (!order.items.some((i) => i.kitchenStatus !== 'cancelled')) throw badRequest('There is nothing to bill on this order');
      await orders.recalculate(order, settings);

      const due = toPaise(order.total) - toPaise(order.amountPaid);
      const paying = sumPaise(payments, (p) => p.amount);
      if (paying > due) throw badRequest(`Only ₹${toRupees(due).toFixed(2)} is due on this bill`, 'OVERPAID');
      if (!payments.length && due > 0) throw badRequest('Add a payment');

      const session = await CashSession.findOne({ branch: actor.scope.branch, status: 'open' }).select('_id').lean();
      const saved = [];
      for (const [i, p] of payments.entries()) {
        if (settings.payments?.[p.method] === false) throw badRequest(`${METHOD_LABEL[p.method]} payments are switched off in settings`);
        const received = p.method === 'cash' ? p.received ?? p.amount : p.amount;
        if (toPaise(received) < toPaise(p.amount)) throw badRequest('Cash received is less than the amount due', 'SHORT_CASH');
        const doc = new Payment({
          ...actor.scope, order: order._id, orderNumber: order.orderNumber, method: p.method, amount: toRupees(toPaise(p.amount)), received,
          change: toRupees(toPaise(received) - toPaise(p.amount)), reference: p.reference, idempotencyKey: keys[i], status: 'pending',
          cashSession: session?._id, by: actor.user?._id, byName: actor.user?.name,
        });
        await doc.save(); // the unique key stops a parallel duplicate right here
        saved.push(doc);
      }
      try {
        order.amountPaid = toRupees(toPaise(order.amountPaid) + paying);
        const methods = new Set([...(await orders.paymentsFor(order._id)).map((p) => p.method), ...payments.map((p) => p.method)]);
        order.paymentMethod = methods.size > 1 ? 'split' : [...methods][0] || null;
        order.paymentStatus = 'partial';
        let completed = false;
        if (toPaise(order.amountPaid) === toPaise(order.total)) completed = await settle(actor, order, settings, after);
        orders.mark(order, actor, 'payment', { amount: toRupees(paying), methods: payments.map((p) => p.method) });
        await order.save();
        for (const doc of saved) { doc.status = 'succeeded'; await doc.save(); }
        await audit(actor, 'payment.taken', { entity: 'Order', id: order._id, summary: `₹${toRupees(paying)} taken on order ${order.orderNumber}`, meta: { payments: payments.map((p) => ({ method: p.method, amount: p.amount })), invoice: order.invoiceNumber } });
        if (completed) await syncTable(actor, order.table, after, { settled: true });
      } catch (err) {
        // Without transactions the pending rows would remain, so mark them. Inside one they roll back anyway.
        if (!saved[0]?.$session()) await Payment.updateMany({ _id: { $in: saved.map((s) => s._id) } }, { $set: { status: 'failed' } }).catch(() => {});
        throw err;
      }
      orders.announce(after, order);
      after(() => emitBranch(actor.scope.branch, 'payment:new', { order: order._id, amount: toRupees(paying) }));
      if (order.invoice) {
        after(() => notify(actor.scope, { type: 'payment', permission: P.VIEW_BILLING, title: `₹${order.total.toFixed(2)} received`, body: `Order ${order.orderNumber} · ${order.invoiceNumber}`, link: `/billing/${order._id}` }));
      }
      return order._id;
    });
    return fetchResult(orderId);
  } catch (err) {
    if (err.code === 11000 && err.keyPattern?.idempotencyKey) {
      const again = await replay();
      if (again) return again;
      throw conflict('This payment is already being processed', 'IN_PROGRESS');
    }
    throw err;
  }
};

/** Return money against one payment. Payments themselves are never changed or removed. */
const refund = async (actor, id, { paymentId, amount, reason, reference, idempotencyKey, approval }) => {
  const approver = await requireOrApprove(actor, P.PROCESS_REFUND, approval);
  const earlier = await Refund.findOne({ branch: actor.scope.branch, idempotencyKey }).lean();
  if (earlier) return { refund: earlier, order: await Order.findById(earlier.order), replayed: true };
  return tx(async (after) => {
    const order = await orders.loadOrder(actor.scope, id);
    const payment = await Payment.findOne({ _id: paymentId, order: order._id, status: 'succeeded' });
    if (!payment) throw notFound('Payment');
    const value = toPaise(amount);
    const left = toPaise(payment.amount) - toPaise(payment.refunded);
    if (value > left) throw badRequest(`Only ₹${toRupees(left).toFixed(2)} of this payment can be refunded`, 'REFUND_LIMIT');
    const session = await CashSession.findOne({ branch: actor.scope.branch, status: 'open' }).select('_id').lean();
    const instant = payment.method === 'cash' || Boolean(reference);
    const doc = new Refund({
      ...actor.scope, order: order._id, orderNumber: order.orderNumber, invoiceNumber: order.invoiceNumber, payment: payment._id, method: payment.method,
      amount: toRupees(value), reason, reference, idempotencyKey, status: instant ? 'completed' : 'awaiting_transfer', completedAt: instant ? new Date() : undefined,
      cashSession: session?._id, by: actor.user._id, byName: actor.user.name,
    });
    await doc.save();
    payment.refunded = toRupees(toPaise(payment.refunded) + value);
    await payment.save();
    if (order.invoice) {
      order.amountRefunded = toRupees(toPaise(order.amountRefunded) + value);
      order.paymentStatus = toPaise(order.amountRefunded) >= toPaise(order.amountPaid) ? 'refunded' : 'partially_refunded';
      await reverseCustomerValue(actor, order, value);
    } else {
      // The bill is still open: the money goes back and the balance reopens.
      order.amountPaid = toRupees(toPaise(order.amountPaid) - value);
      order.paymentStatus = order.amountPaid > 0 ? 'partial' : 'pending';
    }
    orders.mark(order, actor, 'refund', { amount: toRupees(value), reason, approvedBy: approver.name });
    await order.save();
    await audit(actor, 'payment.refunded', { entity: 'Order', id: order._id, summary: `₹${toRupees(value)} refunded on order ${order.orderNumber}: ${reason}`, meta: { method: payment.method, approvedBy: approver.name, refund: doc._id } });
    orders.announce(after, order);
    after(() => notify(actor.scope, { type: 'refund', permission: P.VIEW_REPORTS, title: `Refund of ₹${toRupees(value).toFixed(2)}`, body: `Order ${order.orderNumber}: ${reason}`, link: `/billing/${order._id}` }));
    return { refund: doc, order };
  });
};

const reverseCustomerValue = async (actor, order, value) => {
  if (!order.customer) return;
  const entries = await LoyaltyEntry.find({ order: order._id }).lean();
  const earned = entries.filter((e) => e.type === 'earn').reduce((s, e) => s + e.points, 0);
  const already = -entries.filter((e) => e.type === 'reverse').reduce((s, e) => s + e.points, 0);
  const share = Math.min(earned - already, Math.round((earned * toPaise(order.amountRefunded)) / toPaise(order.amountPaid)) - already);
  const customer = await Customer.findById(order.customer);
  if (!customer) return;
  const points = Math.max(0, Math.min(share, customer.loyaltyPoints));
  customer.loyaltyPoints -= points;
  customer.totalSpent = Math.max(0, toRupees(toPaise(customer.totalSpent) - value));
  await customer.save();
  if (points) await new LoyaltyEntry({ ...actor.scope, customer: customer._id, order: order._id, type: 'reverse', points: -points, balanceAfter: customer.loyaltyPoints, note: 'Refund', byName: actor.user.name }).save();
};

/** Staff confirm that a card or UPI refund has actually been sent. */
const completeRefund = async (actor, refundId, reference) => {
  const doc = await Refund.findOneAndUpdate(
    { _id: refundId, branch: actor.scope.branch, status: 'awaiting_transfer' }, { $set: { status: 'completed', reference, completedAt: new Date() } }, { returnDocument: 'after' },
  );
  if (!doc) throw notFound('Refund awaiting transfer');
  await audit(actor, 'refund.completed', { entity: 'Refund', id: doc._id, summary: `Refund of ₹${doc.amount} on order ${doc.orderNumber} confirmed (${reference})` });
  return doc;
};

module.exports = { pay, refund, completeRefund, sellerFor, lineDetail, METHOD_LABEL };
