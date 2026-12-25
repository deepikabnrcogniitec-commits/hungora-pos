const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { ctx, start, stop, login, key } = require('./helpers/app');

/** A database written by the original Kotbilling app must keep working, with every record still there. */
const oid = () => new mongoose.Types.ObjectId();
const table = oid();
const dish = oid();
let counts;
before(async () => {
  await start({
    setup: false,
    before: async (db) => {
      const at = new Date(Date.now() - 864e5);
      const t = { createdAt: at, updatedAt: at };
      await db.collection('users').insertMany([{ username: 'admin', name: 'Old Admin', email: 'a@example.com', password: await bcrypt.hash('oldpass1', 10), role: 'admin', isActive: true, ...t }, { username: 'w1', name: 'Old Waiter', email: 'w@example.com', password: await bcrypt.hash('oldpass1', 10), role: 'waiter', isActive: true, ...t }]);
      await db.collection('tables').insertMany([{ _id: table, number: 1, capacity: 4, section: 'Main', status: 'available', ...t }, { number: 2, capacity: 2, section: 'Main', status: 'available', ...t }]);
      await db.collection('tables').createIndex({ number: 1 }, { unique: true });
      await db.collection('menuitems').insertOne({ _id: dish, name: 'Butter Chicken', category: 'main_course', price: 320, isVeg: false, available: true, ...t });
      await db.collection('inventories').insertOne({ name: 'Chicken', category: 'meat', currentStock: 12, unit: 'kg', threshold: 5, price: 220, ...t });
      await db.collection('inventories').createIndex({ name: 1 }, { unique: true });
      await db.collection('orders').insertMany([
        { orderNumber: 1007, type: 'dine_in', table, tableNumber: 1, status: 'completed', paymentStatus: 'paid', paymentMethod: 'cash', items: [{ _id: oid(), menuItem: dish, name: 'Butter Chicken', price: 320, quantity: 2, kitchenStatus: 'served' }], subtotal: 640, tax: 32, discount: 0, total: 672, ...t },
        { orderNumber: 1008, type: 'dine_in', table, tableNumber: 1, status: 'preparing', paymentStatus: 'pending', items: [{ _id: oid(), menuItem: dish, name: 'Butter Chicken', price: 320, quantity: 1, kitchenStatus: 'cooking' }], subtotal: 320, tax: 16, discount: 0, total: 336, ...t },
      ]);
      await db.collection('orders').createIndex({ orderNumber: 1 }, { unique: true });
      counts = {};
      for (const c of ['users', 'tables', 'menuitems', 'inventories', 'orders']) counts[c] = await db.collection(c).countDocuments();
    },
  });
});
after(stop);
const ok = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.body).slice(0, 400)); return r.body; };

test('old data survives and is usable', async () => {
  for (const [c, n] of Object.entries(counts)) assert.equal(await mongoose.connection.db.collection(c).countDocuments(), n, c);
  const admin = await login('admin', 'oldpass1');
  assert.equal(ok(await admin.get('/auth/me')).role, 'restaurant_admin');
  assert.equal(ok(await admin.get('/menu')).length, 1);
  assert.equal(ok(await admin.get('/tables')).length, 2);
  assert.equal(ok(await admin.get('/inventory')).length, 1);
  const y = new Date(Date.now() - 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const sales = ok(await admin.get(`/reports/sales?from=${y}&to=${y}`));
  assert.equal(sales.totals.total, 672);
  assert.equal(ok(await admin.get(`/reports/gst?from=${y}&to=${y}`)).totals.tax, 32);
  const next = ok(await admin.post('/orders', { type: 'takeaway', items: [{ menuItem: String(dish), quantity: 1 }] }), 201);
  assert.equal(next.orderNumber, 1009);
  assert.equal(next.total, 336);
});
test('an old open order can be finished', async () => {
  const w = await login('w1', 'oldpass1');
  const o = ok(await w.get('/orders?q=1008')).items[0];
  ok(await w.post(`/orders/${o._id}/serve`));
  const p = ok(await w.post(`/orders/${o._id}/payment`, { idempotencyKey: key(), payments: [{ method: 'cash', amount: 336 }] }), 201);
  assert.equal(p.status, 'completed');
});
test('running it again changes nothing', async () => {
  const before_ = JSON.stringify(await mongoose.connection.db.collection('orders').find().toArray());
  await mongoose.connection.db.collection('migrations').deleteMany({});
  await require('../scripts/migrate').runMigrations();
  assert.equal(JSON.stringify(await mongoose.connection.db.collection('orders').find().toArray()), before_);
  assert.ok(ctx.base);
});
