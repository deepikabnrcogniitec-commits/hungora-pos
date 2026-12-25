/** A practice restaurant. It only goes into an EMPTY database and is marked as sample data on every screen. */
const env = require('../config/env');
const log = require('../config/logger');
const tx = require('../utils/tx');
const { conflict, forbidden } = require('../utils/errors');
const { prepareBranch, withSetupCode } = require('./setup');
const { fillSample } = require('./sampleRecords');
const { User, Restaurant, Branch, Floor, Table, KitchenStation, MenuCategory, MenuItem, ModifierGroup, Inventory, Recipe } = require('../models');

const STOCK = [
  ['Paneer', 'kg', 'dairy', 12, 3, 340], ['Chicken', 'kg', 'meat', 15, 6, 240], ['Basmati rice', 'kg', 'grains', 40, 10, 95], ['Wheat flour', 'kg', 'grains', 35, 10, 42], ['Tomato', 'kg', 'vegetables', 18, 5, 40],
  ['Onion', 'kg', 'vegetables', 25, 8, 35], ['Curd', 'kg', 'dairy', 10, 3, 80], ['Milk', 'L', 'dairy', 20, 5, 60], ['Butter', 'kg', 'dairy', 5, 1, 520], ['Black lentils', 'kg', 'grains', 10, 3, 130], ['Tea leaves', 'g', 'beverages', 2000, 500, 0.6], ['Sugar', 'kg', 'other', 15, 4, 45],
];
// name, category, price, veg, recipe, [variants]
const MENU = [
  ['Paneer Tikka', 'starters', 280, true, { Paneer: 0.2, Curd: 0.05 }], ['Chicken Tikka', 'starters', 340, false, { Chicken: 0.25, Curd: 0.05 }], ['Hara Bhara Kebab', 'starters', 220, true, {}], ['Chilli Paneer', 'starters', 290, true, { Paneer: 0.2, Onion: 0.05 }],
  ['Paneer Butter Masala', 'main_course', 320, true, { Paneer: 0.2, Tomato: 0.15, Butter: 0.03 }], ['Butter Chicken', 'main_course', 390, false, { Chicken: 0.25, Tomato: 0.15, Butter: 0.04 }], ['Dal Makhani', 'main_course', 260, true, { 'Black lentils': 0.1, Butter: 0.03 }], ['Kadai Vegetable', 'main_course', 250, true, { Onion: 0.1, Tomato: 0.1 }],
  ['Butter Naan', 'breads', 60, true, { 'Wheat flour': 0.1, Butter: 0.01 }], ['Tandoori Roti', 'breads', 35, true, { 'Wheat flour': 0.08 }], ['Garlic Naan', 'breads', 80, true, { 'Wheat flour': 0.1, Butter: 0.01 }],
  ['Veg Biryani', 'rice', 260, true, { 'Basmati rice': 0.2, Onion: 0.05 }, [['Half', 160], ['Full', 260]]], ['Chicken Biryani', 'rice', 340, false, { 'Basmati rice': 0.2, Chicken: 0.2 }, [['Half', 210], ['Full', 340]]], ['Jeera Rice', 'rice', 160, true, { 'Basmati rice': 0.18 }],
  ['Masala Chai', 'beverages', 40, true, { Milk: 0.1, 'Tea leaves': 4, Sugar: 0.01 }], ['Sweet Lassi', 'beverages', 90, true, { Curd: 0.15, Sugar: 0.02 }], ['Fresh Lime Soda', 'beverages', 70, true, { Sugar: 0.015 }],
  ['Gulab Jamun', 'desserts', 90, true, { Milk: 0.05, Sugar: 0.03 }], ['Kulfi', 'desserts', 110, true, { Milk: 0.15, Sugar: 0.02 }],
];
const STAFF = [['manager', 'Meera Manager', 'manager'], ['cashier', 'Karan Cashier', 'cashier'], ['waiter', 'Wasim Waiter', 'waiter'], ['kitchen', 'Kavya Kitchen', 'kitchen_staff'], ['stock', 'Imran Inventory', 'inventory_manager']];

/** The restaurant itself, saved all together or not at all. */
const buildRestaurant = (owner, staffPassword) => tx(async () => {
  if ((await User.exists({})) || (await MenuItem.exists({}))) throw conflict('This database already has data, so nothing was changed. Sample data only goes into an empty database.', 'NOT_EMPTY');
  const restaurant = await Restaurant.create({ name: 'Hungora Demo Kitchen', isSample: true, phone: '9000000000', address: { line1: '1 Demo Street', city: 'Bengaluru', state: 'Karnataka', stateCode: '29', pincode: '560001' } });
  const branch = await Branch.create({ restaurant: restaurant._id, name: 'Main branch', code: 'MAIN' });
  const scope = { restaurant: restaurant._id, branch: branch._id };
  await prepareBranch(scope, { taxRate: 5 });

  const [ground] = await Floor.find({ branch: branch._id });
  const terrace = await Floor.create({ ...scope, name: 'Terrace', sort: 1 });
  let n = 0;
  for (const [floor, list] of [[ground, [[2, 'round', 0, 0], [2, 'round', 3, 0], [4, 'square', 6, 0], [4, 'square', 9, 0], [6, 'rect', 0, 3], [6, 'rect', 4, 3], [4, 'square', 9, 3], [8, 'rect', 0, 6]]], [terrace, [[4, 'square', 0, 0], [4, 'square', 3, 0], [2, 'round', 6, 0], [2, 'round', 9, 0]]]]) {
    for (const [capacity, shape, x, y] of list) await Table.create({ ...scope, floor: floor._id, number: (n += 1), capacity, shape, x, y });
  }
  const tandoor = await KitchenStation.create({ ...scope, name: 'Tandoor', code: 'TAND', sort: 1 });
  const bar = await KitchenStation.create({ ...scope, name: 'Beverages', code: 'BEV', sort: 2 });
  await MenuCategory.updateMany({ branch: branch._id, key: { $in: ['breads', 'starters'] } }, { $set: { station: tandoor._id } });
  await MenuCategory.updateOne({ branch: branch._id, key: 'beverages' }, { $set: { station: bar._id } });
  const spice = await ModifierGroup.create({ ...scope, name: 'Spice level', kind: 'modifier', minSelect: 0, maxSelect: 1, options: [{ name: 'Mild', price: 0 }, { name: 'Medium', price: 0 }, { name: 'Spicy', price: 0 }] });
  const extras = await ModifierGroup.create({ ...scope, name: 'Add-ons', kind: 'addon', minSelect: 0, maxSelect: 3, options: [{ name: 'Extra paneer', price: 60 }, { name: 'Extra gravy', price: 40 }, { name: 'Extra butter', price: 20 }] });

  const stock = {};
  for (const [name, unit, category, currentStock, threshold, price] of STOCK) stock[name] = await Inventory.create({ ...scope, name, unit, category, currentStock, threshold, price });
  for (const [i, [name, category, price, isVeg, recipe, variants]] of MENU.entries()) {
    const item = await MenuItem.create({ ...scope, name, category, price, isVeg, shortCode: String(i + 1), variants: (variants || []).map(([v, p]) => ({ name: v, price: p })), modifierGroups: ['main_course', 'starters'].includes(category) ? (category === 'main_course' ? [spice._id, extras._id] : [spice._id]) : [] });
    const lines = Object.entries(recipe).map(([k, quantity]) => ({ inventory: stock[k]._id, quantity }));
    if (!lines.length) continue;
    if (item.variants.length) for (const v of item.variants) await Recipe.create({ ...scope, menuItem: item._id, variantId: v._id, ingredients: lines.map((l) => ({ ...l, quantity: v.name === 'Half' ? l.quantity / 2 : l.quantity })) });
    else await Recipe.create({ ...scope, menuItem: item._id, ingredients: lines });
  }
  const people = {};
  const accounts = [];
  const add = async (username, name, role, password, email) => {
    people[role] = await new User({ restaurant: restaurant._id, branches: [branch._id], username, name, role, email: email || `${username}@demo.invalid`, password }).save();
    accounts.push({ username, role, password });
  };
  await add(owner.username, owner.name, 'super_admin', owner.password, owner.email);
  for (const [username, name, role] of STAFF) if (username !== owner.username) await add(username, name, role, staffPassword());
  return { scope, people, accounts };
});

/** Build the sample restaurant. A problem while adding records leaves a usable restaurant without them. */
const createSample = async (owner, { staffPassword, activity = true } = {}) => {
  const made = await buildRestaurant(owner, staffPassword);
  if (activity) await fillSample(made.scope).catch((err) => log.error({ err }, 'The sample restaurant is ready, but its sample bills are incomplete'));
  return { user: made.people.super_admin, accounts: made.accounts };
};

/** From the setup page. Practice staff share the password the person just chose. */
const startSample = (input) => {
  if (!env.sampleData) throw forbidden('Sample data is switched off on this server');
  return withSetupCode(input.setupToken, () => createSample(input, { staffPassword: () => input.password }));
};

module.exports = { createSample, startSample };
