const ExcelJS = require('exceljs');
const { MenuItem, MenuCategory, ModifierGroup, KitchenStation, Coupon, Recipe, Inventory } = require('../models');
const { getSettings } = require('../services/settings');
const { happyHourActive, taxRateFor } = require('../services/pricing');
const { syncAvailability } = require('../services/aggregator');
const { emitBranch } = require('../services/realtime');
const audit = require('../services/audit');
const h = require('../utils/asyncHandler');
const { like } = require('../utils/http');
const { parseCsv, toCsv } = require('../utils/csv');
const { toPaise, toRupees, percentOf } = require('../utils/money');
const { badRequest, conflict, notFound } = require('../utils/errors');

const changed = (req) => emitBranch(req.scope.branch, 'menu:updated', {});
const own = (Model, name) => async (req) => {
  const row = await Model.findOne({ _id: req.params.id, branch: req.scope.branch });
  if (!row) throw notFound(name);
  return row;
};
const loadItem = own(MenuItem, 'Menu item');

const checkRefs = async (req, body) => {
  const { branch } = req.scope;
  if (body.category && !(await MenuCategory.exists({ branch, key: body.category }))) throw badRequest('Choose a category that exists');
  if (body.station && !(await KitchenStation.exists({ branch, _id: body.station }))) throw badRequest('Unknown kitchen station');
  if (body.modifierGroups?.length && (await ModifierGroup.countDocuments({ branch, _id: { $in: body.modifierGroups } })) !== new Set(body.modifierGroups).size) throw badRequest('Unknown choice group');
  if (body.taxRule && !(await getSettings(req.scope)).tax.rules.some((r) => String(r._id) === body.taxRule)) throw badRequest('Unknown tax rule');
  if (body.isCombo) {
    if (!body.comboItems?.length) throw badRequest('Add at least one item to the combo');
    if (body.comboItems.some((c) => c.menuItem === req.params.id)) throw badRequest('A combo cannot contain itself');
    const parts = await MenuItem.find({ branch, _id: { $in: body.comboItems.map((c) => c.menuItem) }, isArchived: { $ne: true } }).lean();
    for (const c of body.comboItems) {
      const p = parts.find((x) => String(x._id) === c.menuItem);
      if (!p || p.isCombo) throw badRequest('Combos can only contain single menu items');
      if (p.variants?.length && !p.variants.some((v) => String(v._id) === c.variantId)) throw badRequest(`Choose a size for ${p.name}`);
    }
  }
};

/** The menu with live happy-hour prices, so the till shows what the server will charge. */
exports.list = h(async (req, res) => {
  const { category, available, veg, q, archived } = req.query;
  const filter = { branch: req.scope.branch, isArchived: archived ? true : { $ne: true } };
  if (category) filter.category = category;
  if (available !== undefined) filter.available = available;
  if (veg !== undefined) filter.isVeg = veg;
  if (q) filter.$or = [{ name: like(q) }, { shortCode: like(q) }, { description: like(q) }];
  const [items, settings] = await Promise.all([MenuItem.find(filter).sort({ category: 1, name: 1 }).lean(), getSettings(req.scope)]);
  const now = new Date();
  res.json(items.map((m) => {
    const hh = happyHourActive(m, now, settings.day?.timezone);
    const live = (p) => (hh ? toRupees(toPaise(p) - percentOf(toPaise(p), m.happyHour.percentOff)) : p);
    return { ...m, happyHourActive: hh, livePrice: live(m.price), taxRate: taxRateFor(m, settings), variants: (m.variants || []).map((v) => ({ ...v, livePrice: live(v.price) })) };
  }));
});
exports.get = h(async (req, res) => res.json(await loadItem(req)));
exports.create = h(async (req, res) => {
  await checkRefs(req, req.body);
  const item = await new MenuItem({ ...req.body, ...req.scope }).save();
  await audit(req.actor, 'menu.created', { entity: 'MenuItem', id: item._id, summary: `${item.name} added at ₹${item.price}` });
  changed(req);
  res.status(201).json(item);
});
exports.update = h(async (req, res) => {
  const item = await loadItem(req);
  await checkRefs(req, req.body);
  const before = { price: item.price, available: item.available };
  item.set(req.body);
  await item.save();
  if (before.price !== item.price) await audit(req.actor, 'menu.price_changed', { entity: 'MenuItem', id: item._id, summary: `${item.name}: ₹${before.price} to ₹${item.price}` });
  else await audit(req.actor, 'menu.updated', { entity: 'MenuItem', id: item._id, summary: `${item.name} updated` });
  if (before.available !== item.available) syncAvailability(req.scope, item).catch(() => {});
  changed(req);
  res.json(item);
});
exports.availability = h(async (req, res) => {
  const item = await loadItem(req);
  item.available = req.body.available ?? !item.available;
  await item.save();
  syncAvailability(req.scope, item).catch(() => {});
  changed(req);
  res.json(item);
});
exports.archive = h(async (req, res) => {
  const item = await loadItem(req);
  const combo = await MenuItem.findOne({ branch: req.scope.branch, isArchived: { $ne: true }, 'comboItems.menuItem': item._id }).lean();
  if (combo) throw conflict(`${item.name} is part of ${combo.name}. Remove it from the combo first.`);
  item.isArchived = true;
  item.available = false;
  await item.save();
  await audit(req.actor, 'menu.removed', { entity: 'MenuItem', id: item._id, summary: `${item.name} removed from the menu` });
  changed(req);
  res.json({ message: 'Removed from the menu' });
});
exports.restore = h(async (req, res) => {
  const item = await loadItem(req);
  item.isArchived = false;
  await item.save();
  changed(req);
  res.json(item);
});
exports.image = h(async (req, res) => {
  const item = await loadItem(req);
  item.image = req.file.url;
  await item.save();
  changed(req);
  res.json(item);
});

/* Categories */
const slug = (s) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'category';
exports.categories = h(async (req, res) => res.json(await MenuCategory.find({ branch: req.scope.branch }).sort({ sort: 1, name: 1 }).lean()));
exports.createCategory = h(async (req, res) => {
  if (req.body.station && !(await KitchenStation.exists({ branch: req.scope.branch, _id: req.body.station }))) throw badRequest('Unknown kitchen station');
  const row = await new MenuCategory({ ...req.body, key: slug(req.body.name), ...req.scope }).save();
  changed(req);
  res.status(201).json(row);
});
exports.updateCategory = h(async (req, res) => {
  const row = await own(MenuCategory, 'Category')(req);
  if (req.body.station && !(await KitchenStation.exists({ branch: req.scope.branch, _id: req.body.station }))) throw badRequest('Unknown kitchen station');
  row.set(req.body);
  await row.save();
  changed(req);
  res.json(row);
});
exports.deleteCategory = h(async (req, res) => {
  const row = await own(MenuCategory, 'Category')(req);
  if (await MenuItem.exists({ branch: req.scope.branch, category: row.key, isArchived: { $ne: true } })) throw conflict('Move or remove the items in this category first');
  await row.deleteOne();
  changed(req);
  res.json({ message: 'Category deleted' });
});

/* Add-ons and choices */
exports.groups = h(async (req, res) => res.json(await ModifierGroup.find({ branch: req.scope.branch }).sort({ name: 1 }).lean()));
exports.createGroup = h(async (req, res) => { const g = await new ModifierGroup({ ...req.body, ...req.scope }).save(); changed(req); res.status(201).json(g); });
exports.updateGroup = h(async (req, res) => {
  const g = await own(ModifierGroup, 'Choice group')(req);
  g.set(req.body);
  await g.save();
  changed(req);
  res.json(g);
});
exports.deleteGroup = h(async (req, res) => {
  const g = await own(ModifierGroup, 'Choice group')(req);
  await MenuItem.updateMany({ branch: req.scope.branch }, { $pull: { modifierGroups: g._id } });
  await g.deleteOne();
  changed(req);
  res.json({ message: 'Deleted' });
});

/* Bulk upload */
const HEAD = ['name', 'category', 'price', 'type', 'short_code', 'description', 'prep_minutes', 'hsn'];
exports.template = (_req, res) => {
  res.type('text/csv').attachment('menu-template.csv').send(toCsv([HEAD, ['Paneer Tikka', 'Starters', '280', 'veg', 'PT', 'Char-grilled cottage cheese', '15', '996331']]));
};
exports.bulk = h(async (req, res) => {
  if (!req.file) throw badRequest('Choose a CSV or Excel file');
  let rows;
  if (req.file.buffer.subarray(0, 2).toString() === 'PK') {
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(req.file.buffer); } catch { throw badRequest('This Excel file could not be read'); }
    rows = [];
    wb.worksheets[0]?.eachRow((r) => rows.push(Array.from({ length: r.cellCount }, (_, i) => String(r.getCell(i + 1).text ?? '').trim())));
  } else rows = parseCsv(req.file.buffer.toString('utf8'));
  const head = (rows.shift() || []).map((x) => slug(x));
  for (const k of ['name', 'category', 'price']) if (!head.includes(k)) throw badRequest(`The file needs a "${k}" column. Download the template to see the format.`);
  if (rows.length > 2000) throw badRequest('Upload up to 2,000 items at a time');

  const { branch } = req.scope;
  const cats = new Map((await MenuCategory.find({ branch }).lean()).map((c) => [c.key, c]));
  const items = new Map((await MenuItem.find({ branch, isArchived: { $ne: true } }).lean()).map((m) => [m.name.toLowerCase(), m]));
  const seen = new Set();
  const errors = [];
  const good = [];
  rows.forEach((r, i) => {
    const g = Object.fromEntries(head.map((k, j) => [k, (r[j] || '').trim()]));
    if (!Object.values(g).some(Boolean)) return;
    const line = i + 2;
    const price = Number(g.price?.replace(/[₹,\s]/g, ''));
    const problem = !g.name ? 'name is missing' : !g.category ? 'category is missing' : !Number.isFinite(price) || price < 0 || g.price === '' ? 'price is not a number' : seen.has(g.name.toLowerCase()) ? 'this name appears twice in the file' : g.name.length > 120 ? 'name is too long' : null;
    if (problem) { errors.push({ line, name: g.name, problem }); return; }
    seen.add(g.name.toLowerCase());
    good.push({ ...g, price: toRupees(toPaise(price)) });
  });
  const summary = { created: 0, updated: 0, categoriesAdded: 0, errors, dryRun: Boolean(req.query.dryRun) };
  for (const g of good) {
    const key = slug(g.category);
    if (!cats.has(key)) {
      summary.categoriesAdded += 1;
      cats.set(key, req.query.dryRun ? {} : await new MenuCategory({ ...req.scope, key, name: g.category, sort: cats.size }).save());
    }
    const type = (g.type || '').toLowerCase().replace(/[^a-z]/g, '');
    const doc = { category: key, price: g.price };
    if (type) { doc.isVeg = !['nonveg', 'nv', 'egg'].includes(type); doc.containsEgg = type === 'egg'; }
    if (g.short_code) doc.shortCode = g.short_code.slice(0, 12);
    if (g.description) doc.description = g.description.slice(0, 500);
    if (g.hsn) doc.hsn = g.hsn.slice(0, 10);
    if (Number(g.prep_minutes) > 0) doc.preparationTime = Number(g.prep_minutes);
    const existing = items.get(g.name.toLowerCase());
    summary[existing ? 'updated' : 'created'] += 1;
    if (req.query.dryRun) continue;
    if (existing) await MenuItem.updateOne({ _id: existing._id }, { $set: doc }, { runValidators: true });
    else await new MenuItem({ ...req.scope, name: g.name, ...doc }).save();
  }
  if (!req.query.dryRun && good.length) {
    await audit(req.actor, 'menu.bulk_upload', { summary: `Bulk upload: ${summary.created} added, ${summary.updated} updated` });
    changed(req);
  }
  res.json(summary);
});

/* Recipes */
exports.recipes = h(async (req, res) => res.json(await Recipe.find({ branch: req.scope.branch, ...(req.query.menuItem && { menuItem: req.query.menuItem }) }).populate('ingredients.inventory', 'name unit price currentStock').lean()));
exports.saveRecipe = h(async (req, res) => {
  const { menuItem, variantId = null, ingredients } = req.body;
  const { branch } = req.scope;
  const item = await MenuItem.findOne({ _id: menuItem, branch }).lean();
  if (!item) throw notFound('Menu item');
  if (item.isCombo) throw badRequest('A combo uses the recipes of the items inside it');
  if (variantId && !item.variants?.some((v) => String(v._id) === variantId)) throw badRequest('Unknown size');
  const ids = ingredients.map((i) => i.inventory);
  if (new Set(ids).size !== ids.length) throw badRequest('Each ingredient can appear once');
  if ((await Inventory.countDocuments({ branch, _id: { $in: ids } })) !== ids.length) throw badRequest('Unknown ingredient');
  if (!ingredients.length) {
    await Recipe.deleteOne({ branch, menuItem, variantId });
    return res.json(null);
  }
  const r = await Recipe.findOneAndUpdate({ branch, menuItem, variantId }, { $set: { ingredients, restaurant: req.scope.restaurant } }, { upsert: true, returnDocument: 'after', runValidators: true });
  await audit(req.actor, 'recipe.saved', { entity: 'Recipe', id: r._id, summary: `Recipe saved for ${item.name}` });
  return res.json(r);
});

/* Coupons */
exports.coupons = h(async (req, res) => res.json(await Coupon.find({ branch: req.scope.branch }).sort({ createdAt: -1 }).lean()));
exports.createCoupon = h(async (req, res) => {
  const c = await new Coupon({ ...req.body, ...req.scope }).save();
  await audit(req.actor, 'coupon.created', { entity: 'Coupon', id: c._id, summary: `Coupon ${c.code} created` });
  res.status(201).json(c);
});
exports.updateCoupon = h(async (req, res) => {
  const c = await own(Coupon, 'Coupon')(req);
  c.set(req.body);
  await c.save();
  await audit(req.actor, 'coupon.updated', { entity: 'Coupon', id: c._id, summary: `Coupon ${c.code} updated` });
  res.json(c);
});
