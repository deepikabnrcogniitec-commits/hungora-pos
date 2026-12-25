/**
 * Database migrations. Each step only adds or converts; none deletes records.
 * They run at server start and with "npm run migrate". Finished steps are
 * remembered in the "migrations" collection, and every step is safe to repeat.
 */
const mongoose = require('mongoose');
const log = require('../config/logger');
const models = require('../models');
const { prepareBranch } = require('../services/setup');

const col = (n) => mongoose.connection.db.collection(n);

const isPlain = (v) => v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
/** Keep every stored value and add only what is missing. */
const merge = (stored, defaults) => {
  if (stored === undefined) return defaults;
  if (Array.isArray(stored) && Array.isArray(defaults)) return stored.map((v, i) => merge(v, defaults[i]));
  if (!isPlain(stored) || !isPlain(defaults)) return stored;
  return Object.fromEntries([...new Set([...Object.keys(stored), ...Object.keys(defaults)])].map((k) => [k, merge(stored[k], defaults[k])]));
};
/** Records from the original app lack newer fields, and fast reads do not apply schema defaults. */
const fillDefaults = async (Model) => {
  for await (const doc of col(Model.collection.name).find()) {
    const next = merge(doc, new Model(doc).toObject({ virtuals: false, getters: false }));
    const set = Object.fromEntries(Object.entries(next).filter(([k, v]) => k !== '_id' && v !== undefined && (doc[k] === undefined || typeof v === 'object')));
    if (Object.keys(set).length) await col(Model.collection.name).updateOne({ _id: doc._id }, { $set: set });
  }
};

const steps = {
  /** Put data from the original Kotbilling app into one restaurant and branch. */
  '001-kotbilling-to-tenants': async () => {
    const { Restaurant, Branch, User, Table, MenuItem, Inventory, Order, AggregatorConfig, Counter, Floor } = models;
    const legacy = (await User.exists({ restaurant: null })) || (await Order.exists({ branch: null })) || (await MenuItem.exists({ branch: null })) || (await Table.exists({ branch: null })) || (await Inventory.exists({ branch: null }));
    if (!legacy) return 'nothing to convert';
    const restaurant = (await Restaurant.findOne()) || (await Restaurant.create({ name: 'My Restaurant' }));
    const branch = (await Branch.findOne({ restaurant: restaurant._id })) || (await Branch.create({ restaurant: restaurant._id, name: 'Main branch', code: 'MAIN' }));
    const scope = { restaurant: restaurant._id, branch: branch._id };
    // The original app always charged 5%, so that becomes the starting (editable) rule.
    await prepareBranch(scope, { taxRate: 5 });
    const floor = await Floor.findOne({ branch: branch._id });

    for (const M of [MenuItem, Inventory, Order, AggregatorConfig]) await col(M.collection.name).updateMany({ branch: { $exists: false } }, { $set: scope });
    // Lay existing tables out in rows on the floor plan.
    let i = 0;
    for await (const t of col('tables').find({ branch: { $exists: false } }).sort({ number: 1 })) {
      await col('tables').updateOne({ _id: t._id }, { $set: { ...scope, floor: floor._id, shape: 'square', x: (i % 6) * 3, y: Math.floor(i / 6) * 3 } });
      i += 1;
    }
    await col('users').updateMany({ restaurant: { $exists: false } }, { $set: { restaurant: restaurant._id, branches: [branch._id] } });
    await col('users').updateMany({ role: 'admin' }, { $set: { role: 'restaurant_admin' } });

    // Kitchen words changed; and bills already settled need the fields reports read.
    for (const [from, to] of [['queued', 'new'], ['cooking', 'preparing']]) {
      await col('orders').updateMany({ 'items.kitchenStatus': from }, { $set: { 'items.$[e].kitchenStatus': to } }, { arrayFilters: [{ 'e.kitchenStatus': from }] });
    }
    await col('orders').updateMany({ paymentStatus: 'paid', paidAt: { $exists: false } }, [{ $set: { paidAt: '$updatedAt', completedAt: '$updatedAt', amountPaid: '$total', legacy: true } }]);
    await col('orders').updateMany({ 'items.0': { $exists: true }, 'items.gross': { $exists: false } }, [{ $set: { items: { $map: { input: '$items', as: 'i', in: { $mergeObjects: ['$$i', { gross: { $multiply: ['$$i.price', '$$i.quantity'] }, net: { $multiply: ['$$i.price', '$$i.quantity'] } }] } } } } }]);

    // The original app charged 5% on every bill, so its open orders keep that rate when they are recalculated.
    await col('orders').updateMany({ tax: { $gt: 0 }, 'items.0': { $exists: true } }, { $set: { 'items.$[e].taxRate': 5 } }, { arrayFilters: [{ 'e.taxRate': { $exists: false } }] });
    for (const M of [User, Table, MenuItem, Inventory, Order]) await fillDefaults(M);

    const last = await Order.findOne({ branch: branch._id }).sort({ orderNumber: -1 }).select('orderNumber').lean();
    if (last) await Counter.updateOne({ _id: `order:${branch._id}` }, { $max: { seq: last.orderNumber } }, { upsert: true });
    return `converted into "${restaurant.name}"`;
  },
  /** The original unique indexes were global; they are now per branch. Only indexes are dropped, never data. */
  '002-branch-indexes': async () => {
    const old = { tables: ['number_1'], orders: ['orderNumber_1'], inventories: ['name_1'], aggregatorconfigs: ['platform_1'] };
    const dropped = [];
    for (const [c, names] of Object.entries(old)) {
      const have = await col(c).indexes().catch(() => []);
      for (const n of names) if (have.some((x) => x.name === n)) { await col(c).dropIndex(n); dropped.push(n); }
    }
    return dropped.length ? `replaced ${dropped.join(', ')}` : 'nothing to replace';
  },
  /** Restaurants made by the earlier "npm run seed" had no label. Only one that still has the seed's own address and owner is marked. */
  '003-label-sample': async () => {
    const owner = await col('users').findOne({ email: 'owner@demo.invalid', role: 'super_admin' });
    if (!owner?.restaurant) return 'no sample restaurant';
    const r = await col('restaurants').updateOne({ _id: owner.restaurant, 'address.line1': '1 Demo Street', phone: '9000000000', gstin: { $in: [null, ''] } }, { $set: { isSample: true } });
    return r.modifiedCount ? 'labelled the sample restaurant' : 'no sample restaurant';
  },
};

const runMigrations = async () => {
  const done = new Set((await col('migrations').find().toArray()).map((m) => m._id));
  for (const [id, run] of Object.entries(steps)) {
    if (done.has(id)) continue;
    const result = await run();
    await col('migrations').updateOne({ _id: id }, { $set: { at: new Date(), result } }, { upsert: true });
    log.info({ migration: id, result }, 'Migration finished');
  }
  for (const m of Object.values(models)) {
    await m.createCollection().catch(() => {});
    await m.createIndexes();
  }
};

module.exports = { runMigrations };

if (require.main === module) {
  const env = require('../config/env');
  const { connectDB } = require('../config/db');
  (async () => {
    env.assertValid();
    await connectDB();
    await runMigrations();
    console.log('Migrations are up to date.');
    await mongoose.disconnect();
  })().catch((e) => { console.error(e); process.exit(1); });
}
