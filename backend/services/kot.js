const { Kot, KitchenStation, Order, Counter, MenuItem } = require('../models');
const { businessDate } = require('../utils/dates');
const { dayOpts, getSettings } = require('./settings');
const { emitBranch } = require('./realtime');
const { PERMISSIONS } = require('../utils/permissions');
const { conflict, notFound, badRequest } = require('../utils/errors');
const notify = require('./notify');
const { queueKotPrint } = require('./printing');

const RANK = { new: 0, accepted: 1, preparing: 2, ready: 3, served: 4 };

/** A group's status is that of its least advanced live member, but "preparing" as soon as any work has started. */
const rollUp = (statuses) => {
  const live = statuses.filter((s) => s !== 'cancelled');
  if (!live.length) return 'cancelled';
  const ranks = live.map((s) => RANK[s]);
  const min = Math.min(...ranks);
  const max = Math.max(...ranks);
  if (min >= RANK.ready) return min === RANK.served ? 'served' : 'ready';
  if (max >= RANK.preparing) return 'preparing';
  return min === RANK.accepted ? 'accepted' : 'new';
};

const orderStatusFrom = (order) => {
  if (['held', 'completed', 'cancelled'].includes(order.status)) return order.status;
  const sent = order.items.filter((i) => !['unsent', 'cancelled'].includes(i.kitchenStatus)).map((i) => ({ queued: 'new', cooking: 'preparing' }[i.kitchenStatus] || i.kitchenStatus));
  if (!sent.length) return 'pending';
  const s = rollUp(sent);
  return s === 'new' ? 'pending' : s === 'accepted' ? 'preparing' : s;
};

/** Create one ticket per kitchen station for the given order lines. */
const createKots = async (actor, order, items, settings, after) => {
  const opts = dayOpts(settings);
  const date = businessDate(new Date(), opts);
  const groups = new Map();
  const add = (station, line) => {
    const k = String(station || '');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(line);
  };
  const prep = new Map((await MenuItem.find({ _id: { $in: items.flatMap((i) => [i.menuItem, ...(i.comboItems || []).map((c) => c.menuItem)]).filter(Boolean) } }).select('preparationTime').lean()).map((m) => [String(m._id), m.preparationTime]));
  for (const i of items) {
    const common = { notes: i.notes, isVeg: i.isVeg, orderItem: i._id, modifiers: i.modifiers.map((m) => m.name) };
    if (i.comboItems?.length) {
      i.comboItems.forEach((c) => add(c.station || i.station, { ...common, name: c.name, comboOf: i.name, quantity: c.quantity * i.quantity, prepMinutes: prep.get(String(c.menuItem)) }));
    } else {
      add(i.station, { ...common, name: i.name, variantName: i.variantName, quantity: i.quantity, prepMinutes: prep.get(String(i.menuItem)) });
    }
  }
  const names = new Map((await KitchenStation.find({ branch: actor.scope.branch }).lean()).map((s) => [String(s._id), s.name]));
  const isAddition = Boolean(await Kot.exists({ order: order._id }));
  const kots = [];
  for (const [station, lines] of groups) {
    const kot = new Kot({
      ...actor.scope, number: await Counter.next(`kot:${actor.scope.branch}:${date}`), businessDate: date,
      order: order._id, orderNumber: order.orderNumber, orderType: order.type, table: order.table, tableNumber: order.tableNumber, platform: order.platform,
      station: station || null, stationName: names.get(station) || 'Kitchen', items: lines, notes: order.notes, isAddition, priority: order.priority,
      createdByName: actor.user?.name || 'System',
    });
    await kot.save();
    kots.push(kot);
    for (const line of kot.items) {
      const item = items.find((i) => String(i._id) === String(line.orderItem));
      item.kot = kot._id;
      item.kotItems.push(line._id);
      item.kitchenStatus = 'new';
    }
  }
  after(async () => {
    for (const kot of kots) {
      emitBranch(actor.scope.branch, 'kot:new', kot.toObject());
      await queueKotPrint(actor, kot, settings);
    }
    await notify(actor.scope, {
      type: 'new_order', permission: PERMISSIONS.VIEW_KITCHEN, title: `KOT ${kots.map((k) => `#${k.number}`).join(', ')}`,
      body: `${order.tableNumber ? `Table ${order.tableNumber}` : `Order ${order.orderNumber}`} · ${items.reduce((s, i) => s + i.quantity, 0)} items`, link: '/kds',
    });
  });
  return kots;
};

/** Copy ticket progress back to every order that references these ticket lines (an order may have been split). */
const syncOrders = async (actor, kotItemIds, after) => {
  const orders = await Order.find({ branch: actor.scope.branch, 'items.kotItems': { $in: kotItemIds } });
  for (const order of orders) {
    const ids = order.items.flatMap((i) => i.kotItems);
    const kots = await Kot.find({ 'items._id': { $in: ids } }).lean();
    const status = new Map(kots.flatMap((k) => k.items.map((i) => [String(i._id), i.status])));
    for (const item of order.items) {
      if (!item.kotItems.length || item.kitchenStatus === 'cancelled') continue;
      const s = rollUp(item.kotItems.map((id) => status.get(String(id)) || 'new'));
      // A line cancelled in the kitchen still needs a decision at the till, so it is not dropped from the bill here.
      if (s !== 'cancelled') item.kitchenStatus = s;
    }
    const before = order.status;
    order.status = orderStatusFrom(order);
    if (order.status === 'ready' && before !== 'ready') {
      order.timeline.push({ by: actor.user?._id, byName: actor.user?.name, event: 'ready' });
      after(() => notify(actor.scope, {
        type: 'kitchen_ready', permission: PERMISSIONS.VIEW_ORDERS, title: `Order ${order.orderNumber} is ready`,
        body: order.tableNumber ? `Table ${order.tableNumber}` : order.customerName || order.type, link: `/orders/${order._id}`,
      }));
      if (order.platform && order.platformStatus === 'accepted') {
        order.platformStatus = 'ready';
        after(() => require('./aggregator').platformStatus(actor.scope, order, 'ready')); // loaded late: the two services use each other
      }
    }
    // Loaded late: these services use each other.
    const done = order.status === 'served' && (await require('./orders').completeIfDone(actor, order, await getSettings(actor.scope), after));
    await order.save();
    if (done) await require('./tables').syncTable(actor, order.table, after, { settled: true });
    after(() => emitBranch(actor.scope.branch, 'order:updated', { _id: order._id, status: order.status }));
  }
  return orders;
};

const stamp = (item, status, now) => {
  item.status = status;
  if (status === 'preparing') item.startedAt ||= now;
  if (status === 'ready') { item.startedAt ||= now; item.readyAt ||= now; }
  if (status === 'served') { item.readyAt ||= now; item.servedAt ||= now; }
};

const refreshKot = (kot, now) => {
  kot.status = rollUp(kot.items.map((i) => i.status));
  const s = kot.status;
  if (s !== 'new' && s !== 'cancelled') kot.acceptedAt ||= now;
  if (['preparing', 'ready', 'served'].includes(s)) kot.startedAt ||= now;
  if (['ready', 'served'].includes(s)) kot.readyAt ||= now;
  else if (s !== 'cancelled') kot.readyAt = undefined;
  if (s === 'served') kot.servedAt ||= now;
  if (s === 'cancelled') kot.cancelledAt ||= now;
};

/** Move a ticket, or chosen lines of it, to a new status. Steps back (recall) are allowed until the order is finished. */
const setKotStatus = async (actor, kotId, status, itemIds, after) => {
  if (RANK[status] === undefined) throw badRequest('Unknown kitchen status');
  const kot = await Kot.findOne({ _id: kotId, branch: actor.scope.branch });
  if (!kot) throw notFound('Kitchen ticket');
  if (kot.status === 'cancelled') throw conflict('This ticket was cancelled');
  const now = new Date();
  const targets = kot.items.filter((i) => i.status !== 'cancelled' && (!itemIds?.length || itemIds.includes(String(i._id))));
  if (!targets.length) throw badRequest('Nothing to update on this ticket');
  if (targets.some((i) => i.status === 'served') && status !== 'served') {
    if (await Order.exists({ 'items.kotItems': { $in: targets.map((i) => i._id) }, status: { $in: ['completed', 'cancelled'] } })) throw conflict('This order is finished, so its ticket cannot come back. Add the dish again instead.');
    targets.forEach((i) => { i.servedAt = undefined; });
    kot.servedAt = undefined;
  }
  targets.forEach((i) => {
    if (RANK[status] < RANK.ready) i.readyAt = undefined;
    stamp(i, status, now);
  });
  refreshKot(kot, now);
  await kot.save();
  await syncOrders(actor, targets.map((i) => i._id), after);
  after(() => emitBranch(actor.scope.branch, 'kot:updated', kot.toObject()));
  return kot;
};

/** Take `qty` of an order line off its tickets. Returns whether cooking had already begun. */
const cancelOnKots = async (actor, item, qty, reason, after) => {
  let cooked = false;
  const kots = await Kot.find({ 'items._id': { $in: item.kotItems } });
  const now = new Date();
  for (const kot of kots) {
    for (const line of kot.items) {
      if (!item.kotItems.some((id) => String(id) === String(line._id))) continue;
      if (RANK[line.status] >= RANK.preparing) cooked = true;
      const combo = item.comboItems?.find((c) => c.name === line.name);
      line.cancelledQty = Math.min(line.quantity, line.cancelledQty + qty * (combo?.quantity || 1));
      if (line.cancelledQty >= line.quantity) line.status = 'cancelled';
    }
    refreshKot(kot, now);
    if (kot.status === 'cancelled') kot.cancelReason = reason;
    await kot.save();
    after(() => emitBranch(actor.scope.branch, 'kot:updated', { ...kot.toObject(), cancelledNow: item.name }));
  }
  return cooked;
};

/** Close every open ticket line for an order, e.g. when food is handed over. */
const serveOrder = async (actor, order, after) => {
  const ids = order.items.filter((i) => i.kitchenStatus !== 'cancelled').flatMap((i) => i.kotItems);
  const now = new Date();
  for (const kot of await Kot.find({ 'items._id': { $in: ids }, status: { $in: Kot.ACTIVE } })) {
    kot.items.forEach((i) => { if (i.status !== 'cancelled' && ids.some((id) => String(id) === String(i._id))) stamp(i, 'served', now); });
    refreshKot(kot, now);
    await kot.save();
    after(() => emitBranch(actor.scope.branch, 'kot:updated', kot.toObject()));
  }
  order.items.forEach((i) => { if (!['unsent', 'cancelled'].includes(i.kitchenStatus)) i.kitchenStatus = 'served'; });
};

module.exports = { createKots, setKotStatus, cancelOnKots, serveOrder, orderStatusFrom, rollUp };
