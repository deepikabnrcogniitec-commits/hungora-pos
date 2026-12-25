const { Inventory, StockMovement, StockBatch, Supplier, PurchaseOrder, Purchase, Recipe } = require('../models');
const { moveStock, q3 } = require('../services/inventory');
const { priceLines, findSupplier, createPurchaseOrder, receiveGoods } = require('../services/purchases');
const { getSettings } = require('../services/settings');
const { emitBranch } = require('../services/realtime');
const audit = require('../services/audit');
const h = require('../utils/asyncHandler');
const tx = require('../utils/tx');
const { paginate, like } = require('../utils/http');
const { toPaise, toRupees } = require('../utils/money');
const { badRequest, conflict, notFound } = require('../utils/errors');

const live = (branch) => ({ branch, isArchived: { $ne: true } });
const low = { $expr: { $lte: ['$currentStock', '$threshold'] } };
const load = async (req) => {
  const i = await Inventory.findOne({ _id: req.params.id, ...live(req.scope.branch) });
  if (!i) throw notFound('Ingredient');
  return i;
};
const changed = (req) => emitBranch(req.scope.branch, 'inventory:updated', {});

exports.list = h(async (req, res) => {
  const { q, category, lowStock } = req.query;
  const filter = { ...live(req.scope.branch), ...(category && { category }), ...(lowStock && low), ...(q && { $or: [{ name: like(q) }, { sku: like(q) }] }) };
  res.json((await Inventory.find(filter).populate('supplierRef', 'name phone').sort({ name: 1 })).map((i) => i.toJSON()));
});
exports.low = h(async (req, res) => res.json(await Inventory.find({ ...live(req.scope.branch), ...low }).sort({ currentStock: 1 })));
exports.stats = h(async (req, res) => {
  const { branch } = req.scope;
  const [items, settings] = await Promise.all([Inventory.find(live(branch)).lean(), getSettings(req.scope)]);
  const soon = new Date(Date.now() + settings.inventory.expiryAlertDays * 864e5);
  const expiring = await StockBatch.countDocuments({ branch, remaining: { $gt: 0 }, expiryDate: { $ne: null, $lte: soon } });
  res.json({
    totalItems: items.length, lowStock: items.filter((i) => i.currentStock <= i.threshold).length, outOfStock: items.filter((i) => i.currentStock <= 0).length, expiring,
    stockValue: toRupees(items.reduce((s, i) => s + Math.round(Math.max(0, i.currentStock) * toPaise(i.price)), 0)),
  });
});
exports.get = h(async (req, res) => {
  const item = await load(req);
  const [batches, usedIn] = await Promise.all([
    StockBatch.find({ inventory: item._id, remaining: { $gt: 0 } }).sort({ expiryDate: 1 }).lean(), Recipe.find({ branch: req.scope.branch, 'ingredients.inventory': item._id }).populate('menuItem', 'name').lean(),
  ]);
  res.json({ ...item.toJSON(), batches, usedIn: usedIn.map((r) => ({ name: r.menuItem?.name, quantity: r.ingredients.find((x) => String(x.inventory) === String(item._id)).quantity })) });
});
exports.create = h(async (req, res) => {
  const { currentStock = 0, ...data } = req.body;
  const item = await tx(async (after) => {
    const i = await new Inventory({ ...data, ...req.scope, currentStock: 0 }).save();
    if (currentStock > 0) await moveStock(req.actor, { inventory: i._id, quantity: currentStock, type: 'opening', reason: 'Opening stock' }, after);
    return Inventory.findById(i._id);
  });
  await audit(req.actor, 'inventory.created', { entity: 'Inventory', id: item._id, summary: `${item.name} added` });
  changed(req);
  res.status(201).json(item);
});
/** Stock itself is not editable here: it only changes through a recorded movement. */
exports.update = h(async (req, res) => {
  const item = await load(req);
  if (req.body.unit && req.body.unit !== item.unit && (await StockMovement.exists({ inventory: item._id }))) throw conflict('The unit cannot change once stock has moved. Add a new ingredient instead.');
  item.set(req.body);
  await item.save();
  changed(req);
  res.json(item);
});
exports.archive = h(async (req, res) => {
  const item = await load(req);
  if (await Recipe.exists({ branch: req.scope.branch, 'ingredients.inventory': item._id })) throw conflict(`${item.name} is used in recipes. Remove it from them first.`);
  item.isArchived = true;
  item.name = `${item.name} (removed ${Date.now().toString(36)})`.slice(0, 80); // frees the name for reuse
  await item.save();
  await audit(req.actor, 'inventory.removed', { entity: 'Inventory', id: item._id, summary: `${item.name} removed` });
  changed(req);
  res.json({ message: 'Ingredient removed' });
});

const SIGN = { stock_in: 1, stock_out: -1, wastage: -1 };
exports.move = h(async (req, res) => {
  const { type, quantity, reason, countedStock } = req.body;
  const item = await load(req);
  let delta;
  if (type === 'adjustment') {
    if (countedStock === undefined) throw badRequest('Enter the counted stock');
    delta = q3(countedStock - item.currentStock);
    if (!delta) return res.json(item);
  } else {
    if (!quantity) throw badRequest('Enter a quantity');
    delta = SIGN[type] * quantity;
  }
  const out = await tx((after) => moveStock(req.actor, { inventory: item._id, quantity: delta, type, reason, allowNegative: false }, after));
  await audit(req.actor, `stock.${type}`, { entity: 'Inventory', id: item._id, summary: `${item.name}: ${delta > 0 ? '+' : ''}${delta} ${item.unit} (${reason || type})` });
  changed(req);
  return res.json(out.item);
});
/** Original route: { quantity, operation: add | subtract | set }. */
exports.legacyStock = (req, res, next) => {
  const { quantity, operation = 'set' } = req.body;
  const n = Number(quantity);
  if (!Number.isFinite(n) || n < 0) return next(badRequest('Enter a quantity'));
  req.body = operation === 'add' ? { type: 'stock_in', quantity: n, reason: 'Stock added' } : operation === 'subtract' ? { type: 'stock_out', quantity: n, reason: 'Stock removed' } : { type: 'adjustment', countedStock: n, reason: 'Stock set' };
  return exports.move(req, res, next);
};
exports.movements = h(async (req, res) => {
  const { inventory, type, page, limit, from, to, q } = req.query;
  const filter = { branch: req.scope.branch, ...(inventory && { inventory }), ...(type && { type }), ...(q && { name: like(q) }) };
  if (from) filter.createdAt = { $gte: new Date(`${from}T00:00:00+05:30`), $lt: new Date(Date.parse(`${to || from}T00:00:00+05:30`) + 864e5) };
  res.json(await paginate(StockMovement, filter, { page, limit }));
});
exports.expiring = h(async (req, res) => {
  const days = req.query.days ?? (await getSettings(req.scope)).inventory.expiryAlertDays;
  const rows = await StockBatch.find({ branch: req.scope.branch, remaining: { $gt: 0 }, expiryDate: { $ne: null, $lte: new Date(Date.now() + days * 864e5) } }).populate('inventory', 'name unit').sort({ expiryDate: 1 }).lean();
  res.json(rows.map((r) => ({ ...r, expired: r.expiryDate < new Date(), value: toRupees(Math.round(r.remaining * toPaise(r.unitCost))) })));
});
/** Write off what is left of an expired batch. */
exports.writeOff = h(async (req, res) => {
  await tx(async (after) => {
    const b = await StockBatch.findOne({ _id: req.params.id, branch: req.scope.branch, remaining: { $gt: 0 } });
    if (!b) throw notFound('Batch');
    const qty = b.remaining;
    // Bring this batch to the front so the write-off consumes it and not another one.
    b.expiryDate = new Date(0);
    const original = (await StockBatch.findById(b._id).lean()).expiryDate;
    await b.save();
    await moveStock(req.actor, { inventory: b.inventory, quantity: -qty, type: 'wastage', reason: 'Expired', unitCost: b.unitCost, refKind: 'StockBatch', refId: b._id }, after);
    await StockBatch.updateOne({ _id: b._id }, { $set: { expiryDate: original } });
  });
  changed(req);
  res.json({ message: 'Written off as wastage' });
});

/* Suppliers */
exports.suppliers = h(async (req, res) => res.json(await Supplier.find({ branch: req.scope.branch, ...(!req.query.all && { isActive: true }) }).sort({ name: 1 }).lean()));
exports.createSupplier = h(async (req, res) => res.status(201).json(await new Supplier({ ...req.body, ...req.scope }).save()));
exports.updateSupplier = h(async (req, res) => {
  const s = await Supplier.findOneAndUpdate({ _id: req.params.id, branch: req.scope.branch }, { $set: req.body }, { returnDocument: 'after', runValidators: true });
  if (!s) throw notFound('Supplier');
  res.json(s);
});

/* Purchase orders and goods received */
exports.purchaseOrders = h(async (req, res) => res.json(await paginate(PurchaseOrder, { branch: req.scope.branch, ...(req.query.status && { status: { $in: req.query.status.split(',') } }) }, { page: req.query.page, limit: req.query.limit })));
exports.createPurchaseOrder = h(async (req, res) => res.status(201).json(await createPurchaseOrder(req.actor, req.body)));
const loadPo = async (req) => {
  const po = await PurchaseOrder.findOne({ _id: req.params.id, branch: req.scope.branch });
  if (!po) throw notFound('Purchase order');
  return po;
};
exports.updatePurchaseOrder = h(async (req, res) => {
  const po = await loadPo(req);
  if (po.status !== 'draft') throw conflict('Only a draft can be changed');
  if (req.body.supplier) { const s = await findSupplier(req.scope, req.body.supplier); po.supplier = s._id; po.supplierName = s.name; }
  if (req.body.items) po.set(await priceLines(req.scope, req.body.items));
  for (const k of ['expectedOn', 'notes']) if (req.body[k] !== undefined) po[k] = req.body[k];
  if (req.body.placeOrder) { po.status = 'ordered'; po.orderedAt = new Date(); }
  await po.save();
  res.json(po);
});
exports.cancelPurchaseOrder = h(async (req, res) => {
  const po = await loadPo(req);
  if (!['draft', 'ordered'].includes(po.status)) throw conflict('Goods have already been received on this order');
  po.status = 'cancelled';
  await po.save();
  await audit(req.actor, 'purchase_order.cancelled', { entity: 'PurchaseOrder', id: po._id, summary: `Purchase order ${po.number} cancelled` });
  res.json(po);
});

exports.receive = h(async (req, res) => {
  const purchase = await receiveGoods(req.actor, req.body);
  changed(req);
  res.status(201).json(purchase);
});
exports.purchases = h(async (req, res) => res.json(await paginate(Purchase, { branch: req.scope.branch, ...(req.query.supplier && { supplier: req.query.supplier }) }, { page: req.query.page, limit: req.query.limit, sort: { receivedAt: -1 } })));
