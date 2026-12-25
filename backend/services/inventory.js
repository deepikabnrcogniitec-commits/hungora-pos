const { Inventory, StockBatch, StockMovement, Recipe } = require('../models');
const { conflict, notFound } = require('../utils/errors');
const { PERMISSIONS } = require('../utils/permissions');
const notify = require('./notify');

const q3 = (n) => Math.round(n * 1000) / 1000;

/**
 * The single way stock changes. Updates the balance atomically, writes the
 * movement, and uses up batches earliest-expiry-first when stock goes out.
 */
const moveStock = async (actor, { inventory, quantity, type, unitCost, reason, refKind, refId, refLabel, allowNegative = true }, after) => {
  const qty = q3(quantity);
  if (!qty) return null;
  const filter = { _id: inventory, branch: actor.scope.branch };
  if (qty < 0 && !allowNegative) filter.currentStock = { $gte: -qty };
  const item = await Inventory.findOneAndUpdate(
    filter, [{ $set: { currentStock: { $round: [{ $add: ['$currentStock', qty] }, 3] }, updatedAt: '$$NOW' } }], { returnDocument: 'after', updatePipeline: true },
  );
  if (!item) {
    const existing = await Inventory.findOne({ _id: inventory, branch: actor.scope.branch }).lean();
    if (!existing) throw notFound('Ingredient');
    throw conflict(`Not enough ${existing.name}: ${existing.currentStock} ${existing.unit} left, ${-qty} needed`, 'OUT_OF_STOCK');
  }
  if (qty < 0) {
    let need = -qty;
    // Dated batches first (soonest expiry), then undated ones (oldest).
    const batches = await StockBatch.find({ inventory, remaining: { $gt: 0 } }).sort({ expiryDate: 1, createdAt: 1 });
    batches.sort((a, b) => (a.expiryDate ? 0 : 1) - (b.expiryDate ? 0 : 1));
    for (const b of batches) {
      if (need <= 0) break;
      const take = Math.min(b.remaining, need);
      need = q3(need - take);
      await StockBatch.updateOne({ _id: b._id }, { $set: { remaining: q3(b.remaining - take) } });
    }
  }
  const [movement] = await StockMovement.create([{
    ...actor.scope, inventory, name: item.name, unit: item.unit, type, quantity: qty, balanceAfter: item.currentStock,
    unitCost: unitCost ?? item.price, reason, refKind, refId, refLabel, by: actor.user?._id, byName: actor.user?.name || 'System',
  }]);
  const before = q3(item.currentStock - qty);
  if (qty < 0 && item.currentStock <= item.threshold && before > item.threshold) {
    after?.(() => notify(actor.scope, {
      type: 'low_stock', permission: PERMISSIONS.VIEW_INVENTORY, title: `${item.name} is running low`,
      body: `${item.currentStock} ${item.unit} left (reorder at ${item.threshold})`, link: '/admin/inventory?tab=low', dedupeKey: `low:${item._id}`,
    }));
  }
  return { item, movement };
};

/** Load the recipes that a set of menu items needs, keyed for lookup. */
const loadRecipes = async (scope, menuItemIds) => {
  const rows = await Recipe.find({ branch: scope.branch, menuItem: { $in: menuItemIds } }).lean();
  return new Map(rows.map((r) => [`${r.menuItem}:${r.variantId || ''}`, r.ingredients]));
};

/** Ingredients for one unit. A variant falls back to the item's main recipe. No recipe means nothing is deducted. */
const ingredientsFor = (recipes, menuItem, variantId) => recipes.get(`${menuItem}:${variantId || ''}`) || recipes.get(`${menuItem}:`) || [];

/** Deduct ingredients for order items that are going to the kitchen. */
const deductForItems = async (actor, order, items, settings, after) => {
  const ids = items.flatMap((i) => [i.menuItem, ...(i.comboItems || []).map((c) => c.menuItem)]).filter(Boolean);
  if (!ids.length) return;
  const recipes = await loadRecipes(actor.scope, ids);
  const need = new Map();
  for (const item of items) {
    const per = new Map();
    const parts = item.comboItems?.length ? item.comboItems : [{ menuItem: item.menuItem, variantId: item.variantId, quantity: 1 }];
    for (const part of parts) {
      for (const ing of ingredientsFor(recipes, part.menuItem, part.variantId)) {
        per.set(String(ing.inventory), (per.get(String(ing.inventory)) || 0) + ing.quantity * part.quantity);
      }
    }
    item.stockUsed = [...per].map(([inventory, perUnit]) => ({ inventory, perUnit }));
    for (const [id, perUnit] of per) need.set(id, (need.get(id) || 0) + perUnit * item.quantity);
  }
  for (const [inventory, qty] of [...need].sort()) {
    await moveStock(actor, {
      inventory, quantity: -qty, type: 'sale', refKind: 'Order', refId: order._id, refLabel: `Order ${order.orderNumber}`,
      allowNegative: settings.inventory?.allowNegativeStock !== false,
    }, after);
  }
};

/** Undo a deduction. Food already being cooked is recorded as wastage instead of going back on the shelf. */
const returnForItem = async (actor, order, item, qty, wasCooked, after) => {
  for (const u of item.stockUsed || []) {
    const base = { inventory: u.inventory, refKind: 'Order', refId: order._id, refLabel: `Order ${order.orderNumber}` };
    await moveStock(actor, { ...base, quantity: u.perUnit * qty, type: 'sale_return', reason: `${item.name} cancelled` }, after);
    if (wasCooked) await moveStock(actor, { ...base, quantity: -u.perUnit * qty, type: 'wastage', reason: `${item.name} cancelled after cooking started` }, after);
  }
};

module.exports = { moveStock, deductForItems, returnForItem, loadRecipes, ingredientsFor, q3 };
