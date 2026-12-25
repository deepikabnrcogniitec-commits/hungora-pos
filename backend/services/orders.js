const { Order, Table, Counter, Customer, Coupon, Payment } = require('../models');
const { getSettings } = require('./settings');
const { calculateBill, manualDiscountPercent } = require('./billing');
const { buildItems } = require('./pricing');
const { createKots, cancelOnKots, serveOrder, orderStatusFrom } = require('./kot');
const { deductForItems, returnForItem } = require('./inventory');
const { syncTable } = require('./tables');
const { emitBranch } = require('./realtime');
const { requireOrApprove } = require('./approval');
const audit = require('./audit');
const tx = require('../utils/tx');
const { toPaise } = require('../utils/money');
const { PERMISSIONS: P } = require('../utils/permissions');
const { badRequest, conflict, notFound } = require('../utils/errors');

const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));

/** Find an order by id or by order number, always inside the caller's branch. */
const loadOrder = async (scope, id) => {
  const filter = { branch: scope.branch };
  if (isId(id)) filter._id = id;
  else if (/^\d{1,9}$/.test(String(id))) filter.orderNumber = Number(id);
  else throw notFound('Order');
  const order = await Order.findOne(filter);
  if (!order) throw notFound('Order');
  return order;
};

const mark = (order, actor, event, detail) => order.timeline.push({ by: actor.user?._id, byName: actor.user?.name || 'System', event, detail });

const assertEditable = (order) => {
  if (order.status === 'cancelled') throw conflict('This order was cancelled');
  if (order.status === 'completed' || order.invoice) throw conflict('This order is already billed and closed');
  if (order.taxOverride) throw conflict('Items on a platform order cannot be changed here');
};

/** Recalculate every total from the lines. Nothing sent by the client ever reaches these fields. */
const recalculate = async (order, settings) => {
  if (order.taxOverride) return order;
  const coupon = order.coupon?.id ? await Coupon.findById(order.coupon.id).lean() : null;
  const bill = calculateBill({
    type: order.type, items: order.items, billDiscount: order.billDiscount, coupon,
    loyaltyRupees: (order.loyalty?.points || 0) * (settings.loyalty?.pointValue || 0),
    serviceChargeWaived: order.serviceChargeWaived, packagingCharge: order.packagingCharge, deliveryCharge: order.deliveryCharge, interState: order.interState,
  }, settings);
  const { lines, ...totals } = bill;
  lines.forEach((l, i) => order.items[i].set(l));
  order.set(totals);
  if (toPaise(order.amountPaid) > toPaise(order.total)) {
    throw conflict('This change would bring the bill below the amount already paid. Refund the payment first.', 'BELOW_PAID');
  }
  if (order.amountPaid > 0 && !order.invoice) order.paymentStatus = 'partial';
  return bill;
};

const announce = (after, order, event = 'order:updated') => after(() => emitBranch(order.branch, event, { _id: order._id, orderNumber: order.orderNumber, status: order.status, type: order.type }));

const resolveCustomer = async (scope, input) => {
  if (!input) return {};
  if (input.customerId) {
    const c = await Customer.findOne({ _id: input.customerId, restaurant: scope.restaurant });
    if (!c) throw notFound('Customer');
    return { customer: c._id, customerName: c.name, customerPhone: c.phone, deliveryAddress: input.deliveryAddress || c.address || undefined };
  }
  const out = { customerName: input.customerName || undefined, customerPhone: input.customerPhone || undefined, deliveryAddress: input.deliveryAddress || undefined };
  if (input.customerPhone && input.customerName) {
    const c = await Customer.findOneAndUpdate(
      { restaurant: scope.restaurant, phone: input.customerPhone },
      { $setOnInsert: { name: input.customerName, address: input.deliveryAddress || '' } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, runValidators: true },
    );
    out.customer = c._id;
  }
  return out;
};

/** Send every unsent line to the kitchen: tickets, stock deduction and status in one step. */
const sendUnsent = async (actor, order, settings, after) => {
  const unsent = order.items.filter((i) => i.kitchenStatus === 'unsent');
  if (!unsent.length) return [];
  await deductForItems(actor, order, unsent, settings, after);
  const kots = await createKots(actor, order, unsent, settings, after);
  if (order.status === 'held') order.status = 'pending';
  order.status = orderStatusFrom(order);
  mark(order, actor, 'kot', { numbers: kots.map((k) => k.number) });
  return kots;
};

const createOrder = (actor, input) => tx(async (after) => {
  const settings = await getSettings(actor.scope);
  const items = await buildItems(actor, input.items, settings);
  let table = null;
  if (input.type === 'dine_in' && input.tableId) {
    table = await Table.findOne({ _id: input.tableId, branch: actor.scope.branch });
    if (!table) throw notFound('Table');
    if (table.mergedInto) throw conflict(`Table ${table.number} is joined to another table`);
  }
  if (input.type === 'dine_in' && !table) throw badRequest('Choose a table for a dine-in order', 'TABLE_REQUIRED');
  const order = new Order({
    ...actor.scope, type: input.type, table: table?._id, tableNumber: table?.number, guests: input.guests, notes: input.notes, priority: input.priority,
    orderNumber: await Counter.next(`order:${actor.scope.branch}`, 1001),
    items, status: input.hold ? 'held' : 'pending', total: 0,
    waiter: actor.user?._id, waiterName: actor.user?.name,
    ...(await resolveCustomer(actor.scope, input)),
    packagingCharge: ['takeaway', 'delivery'].includes(input.type) ? input.packagingCharge ?? settings.charges?.packaging ?? 0 : 0,
    deliveryCharge: input.type === 'delivery' ? input.deliveryCharge ?? settings.charges?.delivery ?? 0 : 0,
  });
  if (order.type === 'delivery' && !order.deliveryAddress) throw badRequest('Add a delivery address', 'ADDRESS_REQUIRED');
  mark(order, actor, input.hold ? 'held' : 'created');
  await recalculate(order, settings);
  if (!input.hold && input.sendToKitchen !== false) await sendUnsent(actor, order, settings, after);
  await order.save();
  await syncTable(actor, table?._id, after);
  announce(after, order, 'order:new');
  return order;
});

/** Shared shape for changes to one order: load, change, recalculate, save, broadcast. */
const change = (actor, id, fn, { editable = true } = {}) => tx(async (after) => {
  const settings = await getSettings(actor.scope);
  const order = await loadOrder(actor.scope, id);
  if (editable) assertEditable(order);
  await fn(order, settings, after);
  await recalculate(order, settings);
  await order.save();
  announce(after, order);
  return order;
});

const addItems = (actor, id, { items, sendToKitchen = true }) => change(actor, id, async (order, settings, after) => {
  order.items.push(...(await buildItems(actor, items, settings)));
  mark(order, actor, 'items_added', { count: items.length });
  if (order.status !== 'held' && sendToKitchen) await sendUnsent(actor, order, settings, after);
});

/** Change a line that has not gone to the kitchen yet. */
const updateItem = (actor, id, itemId, { quantity, notes }) => change(actor, id, async (order) => {
  const item = order.items.id(itemId);
  if (!item) throw notFound('Item');
  if (item.kitchenStatus !== 'unsent') throw conflict('This item is already with the kitchen. Cancel it instead.', 'ALREADY_SENT');
  if (quantity === 0) item.deleteOne();
  else if (quantity) item.quantity = quantity;
  if (notes !== undefined) item.notes = notes;
  if (!order.items.length) throw badRequest('An order needs at least one item. Cancel the order instead.');
});

const cancelLine = async (actor, order, item, qty, reason, after) => {
  if (item.kitchenStatus !== 'unsent') {
    const cooked = await cancelOnKots(actor, item, qty, reason, after);
    await returnForItem(actor, order, item, qty, cooked, after);
  }
  if (qty >= item.quantity) {
    item.kitchenStatus = 'cancelled';
    item.cancelledQty += item.quantity;
  } else {
    item.quantity -= qty;
    item.cancelledQty += qty;
  }
  item.cancelReason = reason;
};

const cancelItem = async (actor, id, itemId, { quantity, reason, approval }) => {
  const approver = await requireOrApprove(actor, P.CANCEL_ORDER, approval);
  return change(actor, id, async (order, _s, after) => {
    const item = order.items.id(itemId);
    if (!item || item.kitchenStatus === 'cancelled') throw notFound('Item');
    const qty = quantity || item.quantity;
    if (qty > item.quantity) throw badRequest(`Only ${item.quantity} left to cancel`);
    if (order.items.filter((i) => i.kitchenStatus !== 'cancelled').length === 1 && qty === item.quantity) throw badRequest('This is the last item. Cancel the whole order instead.', 'LAST_ITEM');
    await cancelLine(actor, order, item, qty, reason, after);
    order.status = orderStatusFrom(order);
    mark(order, actor, 'item_cancelled', { name: item.name, quantity: qty, reason, approvedBy: approver.name });
    await audit(actor, 'order.item_cancelled', { entity: 'Order', id: order._id, summary: `${qty} x ${item.name} cancelled on order ${order.orderNumber}: ${reason}`, meta: { approvedBy: approver.name } });
  });
};

const cancelOrder = async (actor, id, { reason, approval }) => {
  const approver = await requireOrApprove(actor, P.CANCEL_ORDER, approval);
  return tx(async (after) => {
    const order = await loadOrder(actor.scope, id);
    if (['cancelled', 'completed'].includes(order.status) || order.invoice) throw conflict('This order is already closed');
    if (toPaise(order.amountPaid) - toPaise(order.amountRefunded) > 0 && !order.taxOverride) throw conflict('Refund the payment before cancelling this order', 'PAID');
    for (const item of order.items) if (item.kitchenStatus !== 'cancelled') await cancelLine(actor, order, item, item.quantity, reason, after);
    order.status = 'cancelled';
    order.cancelledAt = new Date();
    order.cancelReason = reason;
    if (order.platform) order.platformStatus = order.platformStatus === 'new' ? 'rejected' : 'cancelled';
    mark(order, actor, 'cancelled', { reason, approvedBy: approver.name });
    await order.save();
    await syncTable(actor, order.table, after);
    await audit(actor, 'order.cancelled', { entity: 'Order', id: order._id, summary: `Order ${order.orderNumber} (₹${order.total}) cancelled: ${reason}`, meta: { approvedBy: approver.name, total: order.total } });
    announce(after, order);
    return order;
  });
};

const holdOrder = (actor, id) => change(actor, id, async (order) => {
  if (order.items.some((i) => !['unsent', 'cancelled'].includes(i.kitchenStatus))) throw conflict('Items are already with the kitchen, so this order cannot be held');
  order.status = 'held';
  mark(order, actor, 'held');
});

const resumeOrder = (actor, id, { sendToKitchen = true } = {}) => change(actor, id, async (order, settings, after) => {
  if (order.status !== 'held') throw conflict('This order is not on hold');
  order.status = 'pending';
  mark(order, actor, 'resumed');
  if (sendToKitchen) await sendUnsent(actor, order, settings, after);
});

const sendToKitchen = (actor, id) => change(actor, id, async (order, settings, after) => {
  if (!(await sendUnsent(actor, order, settings, after)).length) throw badRequest('Everything on this order is already with the kitchen');
});

/** Points and a standing discount belong to one guest, so they leave the bill with them. */
const dropCustomerOffers = (order) => {
  order.loyalty = { points: 0 };
  if (order.billDiscount?.fromCustomer) order.billDiscount = { type: null, value: 0 };
};

const updateDetails = (actor, id, input) => change(actor, id, async (order) => {
  for (const k of ['guests', 'notes', 'priority', 'packagingCharge', 'deliveryCharge', 'interState', 'serviceChargeWaived']) if (input[k] !== undefined) order[k] = input[k];
  if (input.customerId || input.customerPhone || input.customerName) {
    const next = await resolveCustomer(actor.scope, input);
    if (String(next.customer || '') !== String(order.customer || '')) dropCustomerOffers(order);
    order.set(next);
  }
  if (input.removeCustomer) order.set({ customer: null, customerName: undefined, customerPhone: undefined });
  if (input.removeCustomer) dropCustomerOffers(order);
  if (input.deliveryAddress !== undefined) order.deliveryAddress = input.deliveryAddress;
});

/** Item or bill discount. Anything above the branch limit needs a manager. */
const setDiscount = async (actor, id, { itemId, type, value, reason, approval }) => {
  await requireOrApprove(actor, P.APPLY_DISCOUNT, approval);
  const result = await tx(async (after) => {
    const settings = await getSettings(actor.scope);
    const order = await loadOrder(actor.scope, id);
    assertEditable(order);
    const discount = value > 0 ? { type, value, reason } : { type: null, value: 0, reason: '' };
    if (type === 'percent' && value > 100) throw badRequest('A discount cannot be more than 100%');
    if (itemId) {
      const item = order.items.id(itemId);
      if (!item) throw notFound('Item');
      item.discount = discount;
    } else order.billDiscount = { ...discount, by: actor.user._id, byName: actor.user.name };
    const bill = await recalculate(order, settings);
    const percent = manualDiscountPercent(bill);
    let approver = actor.user;
    const limit = settings.discounts?.maxPercentWithoutApproval ?? 0;
    if (value > 0 && percent > limit) approver = await requireOrApprove(actor, P.APPROVE_DISCOUNT, approval);
    mark(order, actor, value > 0 ? 'discount' : 'discount_removed', { type, value, reason, percent: Math.round(percent * 100) / 100, approvedBy: approver.name });
    await order.save();
    await audit(actor, 'order.discount', { entity: 'Order', id: order._id, summary: value > 0 ? `Discount ${type === 'percent' ? `${value}%` : `₹${value}`} on order ${order.orderNumber}: ${reason}` : `Discount removed from order ${order.orderNumber}`, meta: { approvedBy: approver.name } });
    announce(after, order);
    return order;
  });
  return result;
};

/** The discount a manager has set for this guest. It replaces any other discount on the bill. */
const setCustomerDiscount = (actor, id) => change(actor, id, async (order) => {
  const c = order.customer && (await Customer.findOne({ _id: order.customer, restaurant: actor.scope.restaurant }).lean());
  if (!c?.discountPercent) throw badRequest('This customer has no standing discount');
  order.billDiscount = { type: 'percent', value: c.discountPercent, reason: `Customer discount for ${c.name}`, by: actor.user._id, byName: actor.user.name, fromCustomer: true };
  mark(order, actor, 'discount', { type: 'percent', value: c.discountPercent, reason: 'Customer discount' });
  await audit(actor, 'order.discount', { entity: 'Order', id: order._id, summary: `Customer discount ${c.discountPercent}% on order ${order.orderNumber} for ${c.name}` });
});

const findCoupon = async (scope, code) => {
  const c = await Coupon.findOne({ branch: scope.branch, code: String(code).toUpperCase().trim(), isActive: true }).lean();
  const now = new Date();
  if (!c) throw badRequest('This coupon code is not valid', 'COUPON_INVALID');
  if (c.validFrom && c.validFrom > now) throw badRequest('This coupon is not active yet', 'COUPON_INVALID');
  if (c.validTo && c.validTo < now) throw badRequest('This coupon has expired', 'COUPON_INVALID');
  if (c.usageLimit && c.usedCount >= c.usageLimit) throw badRequest('This coupon has been fully used', 'COUPON_INVALID');
  return c;
};

const setCoupon = (actor, id, { code }) => tx(async (after) => {
  const settings = await getSettings(actor.scope);
  const order = await loadOrder(actor.scope, id);
  assertEditable(order);
  if (code) {
    const c = await findCoupon(actor.scope, code);
    order.coupon = { id: c._id, code: c.code };
    await recalculate(order, settings);
    if (!order.couponDiscount) throw badRequest(`This coupon needs a bill of at least ₹${c.minOrder}`, 'COUPON_MINIMUM');
  } else {
    order.coupon = { id: null, code: '' };
    await recalculate(order, settings);
  }
  mark(order, actor, 'coupon', { code: code || null });
  await order.save();
  announce(after, order);
  return order;
});

const setLoyalty = (actor, id, { points }) => change(actor, id, async (order, settings) => {
  if (!settings.loyalty?.enabled) throw badRequest('Loyalty points are switched off in settings');
  if (points > 0) {
    if (!order.customer) throw badRequest('Add the customer to this order first');
    const c = await Customer.findById(order.customer).lean();
    if (points < settings.loyalty.minRedeem) throw badRequest(`At least ${settings.loyalty.minRedeem} points are needed to redeem`);
    if (!c || c.loyaltyPoints < points) throw badRequest(`Only ${c?.loyaltyPoints || 0} points available`);
    // Do not let a guest burn more points than the bill is worth.
    const worth = toPaise(order.subtotal) - toPaise(order.itemDiscount) - toPaise(order.billDiscountAmount) - toPaise(order.couponDiscount);
    points = Math.min(points, Math.ceil(worth / toPaise(settings.loyalty.pointValue || 1)));
  }
  order.loyalty = { points };
});

/** Move chosen lines (or part of their quantity) to a new order at the same table. */
const splitOrder = (actor, id, { items }) => tx(async (after) => {
  const settings = await getSettings(actor.scope);
  const order = await loadOrder(actor.scope, id);
  assertEditable(order);
  if (order.amountPaid > 0) throw conflict('An order with a payment on it cannot be split. Use split payment instead.');
  const moved = [];
  for (const { itemId, quantity } of items) {
    const item = order.items.id(itemId);
    if (!item || item.kitchenStatus === 'cancelled') throw notFound('Item');
    if (quantity > item.quantity) throw badRequest(`Only ${item.quantity} x ${item.name} on this order`);
    const copy = item.toObject();
    delete copy._id;
    moved.push({ ...copy, quantity, cancelledQty: 0 });
    if (quantity === item.quantity) item.deleteOne();
    else item.quantity -= quantity;
  }
  if (!order.items.some((i) => i.kitchenStatus !== 'cancelled')) throw badRequest('Leave at least one item on the original order');
  if (order.billDiscount?.type === 'flat') order.billDiscount = { type: null, value: 0 };
  order.coupon = { id: null, code: '' };
  order.loyalty = { points: 0 };
  const next = new Order({
    ...actor.scope, type: order.type, table: order.table, tableNumber: order.tableNumber, items: moved, total: 0, status: 'pending',
    orderNumber: await Counter.next(`order:${actor.scope.branch}`, 1001), waiter: order.waiter, waiterName: order.waiterName,
    customer: order.customer, customerName: order.customerName, customerPhone: order.customerPhone, deliveryAddress: order.deliveryAddress,
    billDiscount: order.billDiscount, interState: order.interState, serviceChargeWaived: order.serviceChargeWaived, splitFrom: order._id,
  });
  if (order.status === 'held') next.status = 'held';
  next.status = orderStatusFrom(next);
  order.status = orderStatusFrom(order);
  await recalculate(order, settings);
  await recalculate(next, settings);
  mark(order, actor, 'split', { to: next.orderNumber });
  mark(next, actor, 'split', { from: order.orderNumber });
  await order.save();
  await next.save();
  await audit(actor, 'order.split', { entity: 'Order', id: order._id, summary: `Order ${order.orderNumber} split into ${next.orderNumber}` });
  announce(after, order);
  announce(after, next, 'order:new');
  return { order, newOrder: next };
});

/** Bring other open orders into this one. The emptied orders are kept as cancelled, pointing here. */
const mergeOrders = (actor, id, { orderIds }) => tx(async (after) => {
  const settings = await getSettings(actor.scope);
  const order = await loadOrder(actor.scope, id);
  assertEditable(order);
  for (const otherId of [...new Set(orderIds.map(String))]) {
    if (otherId === String(order._id)) continue;
    const other = await loadOrder(actor.scope, otherId);
    assertEditable(other);
    if (other.amountPaid > 0) throw conflict(`Order ${other.orderNumber} already has a payment and cannot be merged`);
    if (other.type !== order.type) throw conflict('Only orders of the same type can be merged');
    order.items.push(...other.items.map((i) => { const o = i.toObject(); delete o._id; return o; }));
    const { Kot } = require('../models');
    await Kot.updateMany({ order: other._id }, { $set: { order: order._id, orderNumber: order.orderNumber, table: order.table, tableNumber: order.tableNumber } });
    other.status = 'cancelled';
    other.mergedInto = order._id;
    other.cancelReason = `Merged into order ${order.orderNumber}`;
    other.cancelledAt = new Date();
    other.items = [];
    other.set({ billDiscount: { type: null, value: 0 }, coupon: { id: null, code: '' }, loyalty: { points: 0 }, packagingCharge: 0, deliveryCharge: 0 });
    await recalculate(other, settings);
    mark(other, actor, 'merged', { into: order.orderNumber });
    await other.save();
    await syncTable(actor, other.table, after);
    mark(order, actor, 'merged', { from: other.orderNumber });
    announce(after, other);
  }
  order.status = orderStatusFrom({ status: order.status === 'held' ? 'pending' : order.status, items: order.items });
  await recalculate(order, settings);
  await order.save();
  await audit(actor, 'order.merged', { entity: 'Order', id: order._id, summary: `Orders merged into ${order.orderNumber}` });
  announce(after, order);
  return order;
});

const transferTable = (actor, id, { tableId }) => tx(async (after) => {
  const order = await loadOrder(actor.scope, id);
  if (!Order.OPEN.includes(order.status)) throw conflict('Only open orders can move to another table');
  if (order.type !== 'dine_in') throw conflict('Only dine-in orders have a table');
  const table = await Table.findOne({ _id: tableId, branch: actor.scope.branch });
  if (!table) throw notFound('Table');
  if (table.mergedInto) throw conflict(`Table ${table.number} is joined to another table`);
  if (String(table._id) === String(order.table)) throw badRequest('The order is already at this table');
  const from = order.table;
  const fromNumber = order.tableNumber;
  order.table = table._id;
  order.tableNumber = table.number;
  mark(order, actor, 'transferred', { from: fromNumber, to: table.number });
  await order.save();
  const { Kot } = require('../models');
  await Kot.updateMany({ order: order._id, status: { $in: Kot.ACTIVE } }, { $set: { table: table._id, tableNumber: table.number } });
  await syncTable(actor, from, after);
  await syncTable(actor, table._id, after);
  announce(after, order);
  after(() => emitBranch(actor.scope.branch, 'kot:updated', { order: order._id }));
  return order;
});

/** Close the order once it is fully paid and the food has gone out. */
const completeIfDone = async (actor, order, settings, after) => {
  if (order.paymentStatus !== 'paid' || order.status === 'completed') return false;
  const cooking = settings.kitchen?.trackStatus !== false && order.items.some((i) => ['new', 'accepted', 'preparing', 'queued', 'cooking'].includes(i.kitchenStatus));
  if (cooking) return false;
  await serveOrder(actor, order, after);
  order.status = 'completed';
  order.completedAt = new Date();
  mark(order, actor, 'completed');
  return true;
};

/** Food handed over. Completes the order too when it has been paid. */
const serve = (actor, id) => tx(async (after) => {
  const settings = await getSettings(actor.scope);
  const order = await loadOrder(actor.scope, id);
  if (!Order.OPEN.includes(order.status) || order.status === 'held') throw conflict('This order is not open');
  if (order.items.some((i) => i.kitchenStatus === 'unsent')) throw conflict('Some items have not been sent to the kitchen yet');
  await serveOrder(actor, order, after);
  order.status = 'served';
  mark(order, actor, 'served');
  if (order.platform) order.platformStatus = 'picked_up';
  const done = await completeIfDone(actor, order, settings, after);
  await order.save();
  if (done) await syncTable(actor, order.table, after, { settled: true });
  announce(after, order);
  return order;
});

const paymentsFor = (orderId) => Payment.find({ order: orderId, status: 'succeeded' }).sort({ createdAt: 1 }).lean();

module.exports = {
  loadOrder, recalculate, createOrder, addItems, updateItem, cancelItem, cancelOrder, holdOrder, resumeOrder, sendToKitchen, updateDetails,
  setDiscount, setCustomerDiscount, setCoupon, setLoyalty, splitOrder, mergeOrders, transferTable, serve, completeIfDone, sendUnsent, announce, mark, paymentsFor,
};
