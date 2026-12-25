/**
 * Fills a sample restaurant with records for every screen: a week of bills, open tables,
 * kitchen tickets, bookings, purchases, shifts and more.
 *
 * It works only on a restaurant marked `isSample`, it only adds what is missing, and it never
 * changes or removes a record it did not make. Bills go through the same code as real ones,
 * then are dated back, so every screen and report agrees.
 */
const crypto = require('crypto');
const tx = require('../utils/tx');
const { businessDate, dayRange, addDays } = require('../utils/dates');
const { toPaise, toRupees } = require('../utils/money');
const { conflict, forbidden } = require('../utils/errors');
const { DEFAULT_ROLE_PERMISSIONS } = require('../utils/permissions');
const { getSettings, dayOpts, clearSettings } = require('./settings');
const { setKotStatus } = require('./kot');
const { moveStock } = require('./inventory');
const { createPurchaseOrder, receiveGoods } = require('./purchases');
const { receiveOrder } = require('./aggregator');
const { reconcile } = require('./cash');
const { emitBranch, quietly } = require('./realtime');
const orders = require('./orders');
const payments = require('./payments');
const {
  User, Restaurant, Table, MenuItem, Inventory, Customer, Reservation, CashSession, Order, Payment, Invoice, Refund, Kot, StockMovement, StockBatch, AuditLog, Counter,
  Supplier, PurchaseOrder, Purchase, Coupon, Shift, ShiftAssignment, LoyaltyEntry, Settings,
} = require('../models');

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const GUESTS = [
  { name: 'Asha Rao', phone: '9820011221', address: '14 Lake View Road', preferences: 'Less spicy', discountPercent: 10 }, { name: 'Imran Shaikh', phone: '9820011222', address: '3 Church Street' },
  { name: 'Meera Nair', phone: '9820011223', address: '27 Residency Road', preferences: 'No onion or garlic' }, { name: 'Kabir Das', phone: '9820011224', address: '8 Indiranagar' },
  { name: 'Farah Khan', phone: '9820011225', address: '51 Richmond Town' }, { name: 'Rohan Pinto', phone: '9820011226', address: '19 Koramangala', preferences: 'Window table' },
];
const SUPPLIERS = [
  { name: 'Nandi Dairy', contactPerson: 'Suresh Gowda', phone: '9845012301', paymentTermsDays: 7 }, { name: 'City Market Vegetables', contactPerson: 'Lakshmi N', phone: '9845012302' },
  { name: 'Fresh Farm Poultry', contactPerson: 'Anthony D', phone: '9845012303', paymentTermsDays: 15 },
];
const DEPARTMENTS = { manager: 'Front of house', cashier: 'Front of house', waiter: 'Front of house', kitchen_staff: 'Kitchen', inventory_manager: 'Store' };
const LATE = ['payment', 'completed', 'served', 'refunded', 'cancelled'];

/** The next free ticket number for a day, not counting this order's own tickets. */
const nextTicket = async (scope, date, order) => ((await Kot.findOne({ branch: scope.branch, businessDate: date, order: { $ne: order } }).sort({ number: -1 }).select('number').lean())?.number || 0) + 1;

/** Move a finished order and everything it produced to an earlier time. */
const moveBack = async (scope, order, at, opts, { drawer = null } = {}) => {
  const after = (min) => new Date(Math.min(+at + min * MINUTE, Math.max(+at, Date.now())));
  const paid = after(35);
  const { status } = await Order.findById(order._id).select('status').lean();
  const ended = status === 'cancelled' ? { cancelledAt: paid } : { paidAt: paid, completedAt: paid, billedAt: after(30) };
  // Straight to the collections, because Mongoose keeps createdAt fixed.
  await Order.collection.updateOne({ _id: order._id }, { $set: { ...ended, createdAt: at, updatedAt: paid, 'timeline.$[early].at': at, 'timeline.$[late].at': paid } }, { arrayFilters: [{ 'early.event': { $nin: LATE } }, { 'late.event': { $in: LATE } }] });
  const stamp = { createdAt: paid, updatedAt: paid };
  await Payment.collection.updateMany({ order: order._id }, { $set: { ...stamp, cashSession: drawer } });
  await Refund.collection.updateMany({ order: order._id }, { $set: { ...stamp, cashSession: drawer } });
  await Refund.collection.updateMany({ order: order._id, status: 'completed' }, { $set: { completedAt: paid } });
  await Invoice.collection.updateMany({ order: order._id }, { $set: { ...stamp, issuedAt: paid } });
  await LoyaltyEntry.collection.updateMany({ order: order._id }, { $set: stamp });
  await StockMovement.collection.updateMany({ refId: order._id }, { $set: { createdAt: at, updatedAt: at } });
  await AuditLog.collection.updateMany({ entityId: order._id }, { $set: stamp });
  const date = businessDate(at, opts);
  let number = await nextTicket(scope, date, order._id);
  for (const kot of await Kot.find({ order: order._id }).select('_id').sort({ number: 1 }).lean()) {
    const t = status === 'cancelled' ? {} : { acceptedAt: after(1), startedAt: after(3), readyAt: after(14), servedAt: after(16) };
    const lines = status === 'cancelled' ? {} : { 'items.$[].startedAt': t.startedAt, 'items.$[].readyAt': t.readyAt, 'items.$[].servedAt': t.servedAt };
    await Kot.collection.updateOne({ _id: kot._id }, { $set: { ...t, ...lines, createdAt: at, updatedAt: paid, businessDate: date, number } });
    number += 1;
  }
};

const fill = async (scope) => {
  const settings = await getSettings(scope);
  const opts = dayOpts(settings);
  const now = Date.now();
  const today = businessDate(new Date(now), opts);
  const start = +dayRange(today, today, opts).$gte;
  const midnight = start - opts.dayStartHour * 60 * MINUTE;
  const { branch, restaurant } = scope;
  const inBranch = { branch };

  const staff = await User.find({ restaurant, isActive: true }).sort({ createdAt: 1 });
  const owner = staff.find((u) => u.role === 'super_admin') || staff[0];
  const actor = (role) => ({ user: staff.find((u) => u.role === role) || owner, permissions: new Set(DEFAULT_ROLE_PERMISSIONS.super_admin), scope });
  const [waiter, cashier, manager, store] = ['waiter', 'cashier', 'manager', 'inventory_manager'].map(actor);

  /* Guests, offers and staff */
  if (!(await LoyaltyEntry.exists({ ...inBranch })) && !settings.loyalty?.enabled) {
    await Settings.updateOne(inBranch, { $set: { 'loyalty.enabled': true } });
    clearSettings(branch);
  }
  const guests = [];
  for (const g of GUESTS) guests.push(await Customer.findOneAndUpdate({ restaurant, phone: g.phone }, { $setOnInsert: g }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }));
  if (!(await Coupon.exists(inBranch))) {
    await Coupon.create({ ...scope, code: 'WELCOME10', description: '10% off, up to ₹100', type: 'percent', value: 10, maxDiscount: 100, minOrder: 300 });
    await Coupon.create({ ...scope, code: 'FLAT50', description: '₹50 off bills above ₹500', type: 'flat', value: 50, minOrder: 500 });
  }
  if (!(await Shift.exists(inBranch))) {
    await Shift.create({ ...scope, name: 'Morning', start: '10:00', end: '17:00' });
    await Shift.create({ ...scope, name: 'Evening', start: '16:00', end: '23:30' });
  }
  if (!(await ShiftAssignment.exists({ ...inBranch, date: { $gte: today } }))) {
    const shifts = await Shift.find({ ...inBranch, isActive: true }).sort({ start: 1 }).lean();
    const team = staff.filter((u) => DEPARTMENTS[u.role]);
    for (const [i, u] of team.entries()) {
      if (!u.department) await User.updateOne({ _id: u._id }, { $set: { department: DEPARTMENTS[u.role] } });
      for (let d = -1; d < 6 && shifts.length; d += 1) if ((d + i + 7) % 7 !== 3) await ShiftAssignment.updateOne({ branch, user: u._id, shift: shifts[(i + d + 1) % shifts.length]._id, date: addDays(today, d) }, { $setOnInsert: { restaurant } }, { upsert: true });
    }
  }
  const dish = (name) => MenuItem.findOne({ ...inBranch, name, isArchived: { $ne: true } }).lean();
  const parts = [await dish('Dal Makhani'), await dish('Tandoori Roti'), await dish('Sweet Lassi')];
  if (parts.every(Boolean) && !(await MenuItem.exists({ ...inBranch, isCombo: true }))) {
    await MenuItem.create({ ...scope, name: 'Veg Lunch Combo', category: 'main_course', price: 349, isVeg: true, isCombo: true, description: 'Dal Makhani, two Tandoori Roti and a Sweet Lassi', comboItems: [[0, 1], [1, 2], [2, 1]].map(([i, quantity]) => ({ menuItem: parts[i]._id, quantity })) });
  }

  /* Bills */
  const menu = await MenuItem.find({ ...inBranch, isArchived: { $ne: true }, available: { $ne: false } }).lean();
  if (!menu.length) throw conflict('Add at least one dish to the menu first');
  let step = await Order.countDocuments(inBranch);
  const open = async (type, extra = {}) => {
    step += 1;
    const lines = new Map();
    for (let k = 0; k < 2 + (step % 3); k += 1) {
      const m = menu[(step * 7 + k * 5) % menu.length];
      lines.set(String(m._id), { menuItem: String(m._id), variantId: m.variants[0] && String(m.variants[step % m.variants.length]._id), quantity: 1 + ((step + k) % 2) });
    }
    const guest = type === 'delivery' || step % 3 === 0 ? guests[Math.floor(step / 3) % guests.length] : null;
    // Only tables nobody is sitting at, so a real practice order is never disturbed.
    const free = type === 'dine_in' ? await Table.find({ ...inBranch, status: 'available', mergedInto: null }).sort({ number: 1 }).lean() : [];
    const table = free[step % (free.length || 1)];
    return orders.createOrder(waiter, { type: type === 'dine_in' && !table ? 'takeaway' : type, items: [...lines.values()], tableId: table?._id, guests: table ? 2 + (step % 3) : undefined, customerId: guest?._id, ...extra });
  };
  const sell = async () => {
    const order = await open(['dine_in', 'takeaway', 'dine_in', 'delivery', 'dine_in'][step % 5]);
    if (step % 9 === 0) await orders.setDiscount(manager, order._id, { type: 'percent', value: 10, reason: 'Regular guest' });
    if (step % 11 === 0 && order.subtotal >= 300) await orders.setCoupon(cashier, order._id, { code: 'WELCOME10' }).catch(() => {}); // the coupon may have been changed or removed
    await orders.serve(waiter, order._id);
    const { total } = await orders.loadOrder(scope, order._id);
    const method = ['upi', 'cash', 'card', 'upi'][step % 4];
    await payments.pay(cashier, order._id, { idempotencyKey: crypto.randomUUID(), payments: [{ method, amount: total, reference: method === 'cash' ? undefined : `SAMPLE${step}` }] });
    return order;
  };
  const paidOn = (date) => Order.countDocuments({ ...inBranch, paidAt: dayRange(date, date, opts), paymentStatus: { $in: ['paid', 'partially_refunded', 'refunded'] } });

  let bills = 0;
  await quietly(async () => {
    for (let ago = 6; ago >= 1; ago -= 1) {
      const date = addDays(today, -ago);
      if (await paidOn(date)) continue;
      const at = (hour) => new Date(midnight - ago * DAY + hour * 60 * MINUTE);
      // A day's cash goes in its own closed drawer.
      const drawer = await CashSession.create({ ...scope, status: 'closed', openingFloat: 2000, openedBy: cashier.user._id, openedByName: cashier.user.name, closedBy: manager.user._id, closedByName: manager.user.name, closedAt: at(23.2) });
      for (const hour of [12.4, 13.1, 13.8, 19.2, 20, 20.6, 21.3, ...(ago % 3 === 0 ? [21.9, 22.3] : [])]) {
        const order = await sell();
        bills += 1;
        if (hour === 20 && ago % 3 === 2) {
          const [p] = await orders.paymentsFor(order._id);
          await payments.refund(manager, order._id, { paymentId: p._id, amount: Math.min(60, p.amount), reason: 'Dish was cold', idempotencyKey: crypto.randomUUID() });
        }
        await moveBack(scope, order, at(hour), opts, { drawer: drawer._id });
      }
      if (ago % 2 === 0) {
        const order = await open('takeaway');
        await orders.cancelOrder(manager, order._id, { reason: 'Guest changed their mind' });
        await moveBack(scope, order, at(18.5), opts);
      }
      const { totals, expectedCash } = await reconcile(drawer);
      const short = ago === 4 ? 20 : 0;
      await CashSession.collection.updateOne({ _id: drawer._id }, { $set: { totals, expectedCash, countedCash: toRupees(toPaise(expectedCash) - toPaise(short)), difference: -short, createdAt: at(11.5), notes: short ? 'Small change given in excess' : '' } });
    }

    /* Stock, delivered yesterday */
    if (!(await Supplier.exists(inBranch))) {
      const suppliers = [];
      for (const s of SUPPLIERS) suppliers.push(await Supplier.create({ ...scope, ...s }));
      const stock = new Map((await Inventory.find({ ...inBranch, isArchived: { $ne: true } }).lean()).map((i) => [i.name, i]));
      const lines = (rows) => rows.filter(([name]) => stock.has(name)).map(([name, quantity, days]) => ({ inventory: String(stock.get(name)._id), quantity, unitCost: stock.get(name).price, taxPercent: 0, ...(days && { expiryDate: new Date(now + days * DAY), batchNo: `${name.slice(0, 3).toUpperCase()}-${today.slice(5).replace('-', '')}` }) }));
      const order = async (supplier, rows, placeOrder = true) => {
        const items = lines(rows);
        return items.length ? createPurchaseOrder(store, { supplier: String(supplier._id), items: items.map(({ inventory, quantity, unitCost, taxPercent }) => ({ inventory, quantity, unitCost, taxPercent })), placeOrder, expectedOn: new Date(now + DAY) }) : null;
      };
      const yesterday = new Date(midnight - DAY + 10 * 60 * MINUTE);
      for (const [supplier, rows] of [[suppliers[0], [['Paneer', 5, 4], ['Curd', 4, 2], ['Milk', 10, 2], ['Butter', 2, 40]]], [suppliers[1], [['Tomato', 8, 5], ['Onion', 10]]]]) {
        const po = await order(supplier, rows);
        if (!po) continue;
        const p = await receiveGoods(store, { purchaseOrder: String(po._id), items: lines(rows), supplierInvoice: `INV-${po.number}42` });
        await Purchase.collection.updateOne({ _id: p._id }, { $set: { receivedAt: yesterday, createdAt: yesterday } });
        await PurchaseOrder.collection.updateOne({ _id: po._id }, { $set: { createdAt: new Date(+yesterday - DAY), orderedAt: new Date(+yesterday - DAY), expectedOn: yesterday } });
        await StockMovement.collection.updateMany({ refId: p._id }, { $set: { createdAt: yesterday } });
        await StockBatch.collection.updateMany({ purchase: p._id }, { $set: { createdAt: yesterday } });
      }
      await order(suppliers[2], [['Chicken', 12]]);
      await order(suppliers[1], [['Basmati rice', 20], ['Black lentils', 5]], false);
      for (const [name, quantity, reason] of [['Tomato', 0.6, 'Spoiled'], ['Milk', 0.5, 'Spilled']]) if (stock.has(name)) await tx((after) => moveStock(store, { inventory: stock.get(name)._id, quantity: -quantity, type: 'wastage', reason, unitCost: stock.get(name).price }, after));
    }

    /* Today, so far */
    const from = new Date(Math.max(start, now - 300 * MINUTE));
    let drawer = await CashSession.findOne({ ...inBranch, status: 'open' });
    if (!drawer) {
      drawer = await CashSession.create({ ...scope, openingFloat: 2000, openedBy: cashier.user._id, openedByName: cashier.user.name, entries: [{ type: 'out', amount: 150, reason: 'Ice and lemons', byName: cashier.user.name, at: new Date((+from + now) / 2) }] });
      await CashSession.collection.updateOne({ _id: drawer._id }, { $set: { createdAt: from } });
    }
    if ((await paidOn(today)) < 3) {
      for (let i = 0; i < 6; i += 1) {
        await moveBack(scope, await sell(), new Date(+from + ((now - from) * i) / 9), opts, { drawer: drawer._id });
        bills += 1;
      }
    }
  });

  /* What is happening right now. Not quiet, so the bell and the kitchen screen show it. */
  const started = (minutes) => new Date(Math.max(start, now - minutes * MINUTE));
  if ((await Order.countDocuments({ ...inBranch, status: { $in: ['pending', 'preparing', 'ready', 'served'] }, type: { $ne: 'online' } })) < 3) {
    // Tickets for the past bills moved to their own days, so today's numbering carries on from today's last one.
    await Counter.updateOne({ _id: `kot:${branch}:${today}` }, { $set: { seq: (await nextTicket(scope, today, null)) - 1 } });
    for (const [type, status, minutes] of [['dine_in', null, 2], ['dine_in', 'preparing', 8], ['takeaway', 'ready', 15], ['dine_in', 'served', 38], ['dine_in', 'preparing', 12]]) {
      const order = await open(type);
      for (const kot of await Kot.find({ order: order._id }).select('_id').lean()) {
        if (status) await tx((after) => setKotStatus(manager, kot._id, status, undefined, after));
        await Kot.collection.updateOne({ _id: kot._id }, { $set: { createdAt: started(minutes) } });
      }
      await Order.collection.updateOne({ _id: order._id }, { $set: { createdAt: started(minutes), ...(status === 'served' && { billedAt: started(3), billPrints: 1 }) } });
      if (order.table) await Table.updateOne({ _id: order.table }, { $set: { occupiedAt: started(minutes) } });
    }
    await open('takeaway', { hold: true });
  }
  if (!(await Reservation.exists({ ...inBranch, status: 'booked', startAt: { $gt: new Date(now) } }))) {
    const tonight = midnight + 19.5 * 60 * MINUTE;
    const tables = await Table.find(inBranch).sort({ number: -1 }).limit(3).lean();
    for (const [i, t] of tables.entries()) await Reservation.create({ ...scope, table: t._id, name: guests[i].name, phone: guests[i].phone, customer: guests[i]._id, partySize: Math.min(2 + i, t.capacity), startAt: new Date((tonight > now ? tonight : tonight + DAY) + i * 30 * MINUTE), notes: i ? '' : 'Birthday, please keep a candle', createdBy: manager.user._id });
  }
  // Practice orders in the platforms' format. No account is connected, and Integrations keeps saying so.
  if (!(await Order.exists({ ...inBranch, type: 'online', platformStatus: 'new' }))) {
    const plain = menu.filter((m) => !m.variants.length && !m.isCombo);
    for (const [i, [platform, displayName]] of [['swiggy', 'Swiggy'], ['zomato', 'Zomato']].entries()) {
      const items = plain.slice(i * 2, i * 2 + 2).map((m, k) => ({ name: m.name, quantity: 1 + k, price: m.price }));
      if (items.length) await receiveOrder({ ...scope, platform, displayName, menuOverrides: [] }, { order_id: `SAMPLE-${today.replace(/-/g, '')}-${step + i}`, customer_name: guests[i + 3].name, delivery_address: guests[i + 3].address, items });
    }
  }
  for (const event of ['order:new', 'payment:new', 'menu:updated', 'inventory:updated', 'settings:updated', 'reservation:updated', 'table:updated']) emitBranch(branch, event, {});
  return { bills };
};

const running = new Set();
const fillSample = async (scope) => {
  if (!(await Restaurant.exists({ _id: scope.restaurant, isSample: true }))) throw forbidden('Sample records can only be added to the sample restaurant', 'NOT_SAMPLE');
  const key = String(scope.branch);
  if (running.has(key)) throw conflict('Sample records are already being added. Give it a moment.', 'SAMPLE_BUSY');
  running.add(key);
  try { return await fill(scope); } finally { running.delete(key); }
};

module.exports = { fillSample };
