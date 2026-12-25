const { Inventory, StockBatch, Supplier, PurchaseOrder, Purchase, Counter } = require('../models');
const { moveStock, q3 } = require('./inventory');
const audit = require('./audit');
const tx = require('../utils/tx');
const { toPaise, toRupees, percentOf } = require('../utils/money');
const { badRequest, conflict, notFound } = require('../utils/errors');

const priceLines = async (scope, lines) => {
  const items = new Map((await Inventory.find({ branch: scope.branch, isArchived: { $ne: true }, _id: { $in: lines.map((l) => l.inventory) } }).lean()).map((i) => [String(i._id), i]));
  let subtotal = 0;
  let tax = 0;
  const out = lines.map((l) => {
    const i = items.get(l.inventory);
    if (!i) throw badRequest('Unknown ingredient');
    const amount = Math.round(l.quantity * toPaise(l.unitCost));
    subtotal += amount;
    tax += percentOf(amount, l.taxPercent || 0);
    return { ...l, name: i.name, unit: i.unit };
  });
  return { items: out, subtotal: toRupees(subtotal), tax: toRupees(tax), total: toRupees(subtotal + tax) };
};
const findSupplier = async (scope, id) => {
  const s = await Supplier.findOne({ _id: id, branch: scope.branch }).lean();
  if (!s) throw badRequest('Choose a supplier');
  return s;
};

const createPurchaseOrder = async (actor, input) => {
  const supplier = await findSupplier(actor.scope, input.supplier);
  const po = await tx(async () => new PurchaseOrder({
    ...actor.scope, ...input, ...(await priceLines(actor.scope, input.items)), supplierName: supplier.name, number: await Counter.next(`po:${actor.scope.branch}`), status: input.placeOrder ? 'ordered' : 'draft', orderedAt: input.placeOrder ? new Date() : undefined, by: actor.user._id, byName: actor.user.name,
  }).save());
  await audit(actor, 'purchase_order.created', { entity: 'PurchaseOrder', id: po._id, summary: `Purchase order ${po.number} for ${supplier.name}, ₹${po.total}` });
  return po;
};

/** Receive goods: adds stock and batches, and updates the moving-average cost. */
const receiveGoods = (actor, { purchaseOrder, supplier, items, ...rest }) => tx(async (after) => {
  let po = null;
  let from = supplier ? await findSupplier(actor.scope, supplier) : null;
  if (purchaseOrder) {
    po = await PurchaseOrder.findOne({ _id: purchaseOrder, branch: actor.scope.branch });
    if (!po) throw notFound('Purchase order');
    if (!['ordered', 'partial'].includes(po.status)) throw conflict('This purchase order is not waiting for goods');
    from = await findSupplier(actor.scope, po.supplier);
  }
  const priced = await priceLines(actor.scope, items);
  const p = await new Purchase({ ...actor.scope, ...rest, ...priced, purchaseOrder: po?._id, supplier: from?._id, supplierName: from?.name || rest.supplierName, number: await Counter.next(`purchase:${actor.scope.branch}`), by: actor.user._id, byName: actor.user.name }).save();
  for (const line of p.items) {
    const before = await Inventory.findById(line.inventory).lean();
    await moveStock(actor, { inventory: line.inventory, quantity: line.quantity, type: 'purchase', unitCost: line.unitCost, refKind: 'Purchase', refId: p._id, refLabel: `Goods received ${p.number}`, reason: from?.name }, after);
    const held = Math.max(0, before.currentStock);
    const cost = toRupees((held * toPaise(before.price) + line.quantity * toPaise(line.unitCost)) / (held + line.quantity));
    await Inventory.updateOne({ _id: line.inventory }, { $set: { price: cost } });
    await new StockBatch({ ...actor.scope, inventory: line.inventory, batchNo: line.batchNo, received: line.quantity, remaining: line.quantity, unitCost: line.unitCost, expiryDate: line.expiryDate, purchase: p._id }).save();
    if (po) {
      const ordered = po.items.find((i) => String(i.inventory) === String(line.inventory));
      if (!ordered) throw badRequest(`${line.name} is not on this purchase order`);
      if (q3(ordered.received + line.quantity) > ordered.quantity) throw badRequest(`${line.name}: only ${q3(ordered.quantity - ordered.received)} ${line.unit} still expected`);
      ordered.received = q3(ordered.received + line.quantity);
    }
  }
  if (po) {
    po.status = po.items.every((i) => i.received >= i.quantity) ? 'received' : 'partial';
    await po.save();
  }
  await audit(actor, 'purchase.received', { entity: 'Purchase', id: p._id, summary: `Goods received ${p.number}${from ? ` from ${from.name}` : ''}, ₹${p.total}` });
  return p;
});

module.exports = { priceLines, findSupplier, createPurchaseOrder, receiveGoods };
