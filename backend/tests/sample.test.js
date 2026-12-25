const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { ctx, start, stop, client, login, PASSWORD } = require('./helpers/app');
const models = require('../models');

const { Order, Payment, Invoice, Kot, Restaurant, User, CashSession } = models;
let owner;

const body = { setupToken: 'test-setup-code', name: 'Asha Rao', username: 'asha', password: PASSWORD };
before(() => start({ setup: false }));
after(stop);

test('the setup code is checked before anything is created', async () => {
  const state = await client().get('/auth/setup');
  assert.deepEqual(state.body, { needed: true, sample: true });
  assert.equal((await client().post('/auth/setup/check', { setupToken: 'nope' })).status, 403);
  assert.equal((await client().post('/auth/setup/sample', { ...body, setupToken: 'nope' })).status, 403);
  assert.equal((await client().post('/auth/setup/check', { setupToken: body.setupToken })).status, 200);
  assert.equal(await User.countDocuments(), 0);
});

test('a sample restaurant has a week of consistent bills, live tickets and working staff accounts', async () => {
  const both = await Promise.all([client().post('/auth/setup/sample', body), client().post('/auth/setup/sample', body)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409], 'pressing twice creates one restaurant');
  const made = both.find((r) => r.status === 201).body;
  assert.equal(made.user.role, 'super_admin');
  assert.equal(made.user.restaurant.isSample, true);
  assert.equal(await Restaurant.countDocuments(), 1);

  const paid = await Order.find({ invoice: { $ne: null } }).lean();
  assert.ok(paid.length > 45, `${paid.length} paid bills`);
  const days = new Set(paid.map((o) => new Date(+o.paidAt + 5.5 * 3600e3).toISOString().slice(0, 10)));
  assert.equal(days.size, 7);
  assert.ok(paid.every((o) => o.createdAt <= o.paidAt && o.paidAt < new Date(Date.now() + 40 * 60e3)));
  for (const o of paid) {
    const taken = await Payment.find({ order: o._id, status: 'succeeded' }).lean();
    assert.equal(taken.reduce((s, p) => s + p.amount, 0), o.total);
    assert.equal(+taken[0].createdAt, +o.paidAt);
    assert.equal(+(await Invoice.findOne({ order: o._id }).lean()).issuedAt, +o.paidAt);
  }
  const live = await Kot.find({ status: { $in: ['new', 'preparing', 'ready'] } }).lean();
  assert.ok(new Set(live.map((k) => k.status)).size === 3);
  assert.equal(await CashSession.countDocuments({ status: 'open' }), 1);

  owner = client(made.token);
  const waiter = await login('waiter');
  const table = (await waiter.get('/tables')).body.find((t) => t.status === 'available');
  const dish = (await waiter.get('/menu')).body.find((m) => !m.variants.length);
  const fresh = await waiter.post('/orders', { type: 'dine_in', tableId: table._id, items: [{ menuItem: dish._id, quantity: 1 }] });
  assert.equal(fresh.status, 201, JSON.stringify(fresh.body));
  assert.equal((await client().post('/auth/setup/check', { setupToken: body.setupToken })).status, 409, 'setup is closed');
});

test('every module has records, and the drawers add up', async () => {
  for (const name of ['Customer', 'Reservation', 'Supplier', 'PurchaseOrder', 'Purchase', 'StockBatch', 'Refund', 'Coupon', 'Shift', 'ShiftAssignment', 'LoyaltyEntry', 'Notification', 'AuditLog', 'StockMovement']) assert.ok(await models[name].countDocuments(), `${name} has records`);
  const statuses = new Set(await Order.distinct('status'));
  for (const s of ['held', 'pending', 'preparing', 'ready', 'served', 'completed', 'cancelled']) assert.ok(statuses.has(s), `an order that is ${s}`);
  assert.equal((await owner.get('/orders/online')).body.length, 2);
  assert.equal(await models.AggregatorConfig.countDocuments({ connectionStatus: 'connected' }), 0, 'no platform is shown as connected');
  for (const d of await CashSession.find({ status: 'closed' }).lean()) {
    const cash = (await Payment.find({ cashSession: d._id, method: 'cash', status: 'succeeded' }).lean()).reduce((t, p) => t + p.amount, 0);
    const back = (await models.Refund.find({ cashSession: d._id, method: 'cash' }).lean()).reduce((t, r) => t + r.amount, 0);
    assert.equal(Math.round(d.expectedCash * 100), Math.round((2000 + cash - back) * 100));
  }
  for (const day of await Kot.distinct('businessDate')) {
    const numbers = (await Kot.find({ businessDate: day }).lean()).map((k) => k.number).sort((a, b) => a - b);
    assert.deepEqual(numbers, numbers.map((_, i) => i + 1), `tickets on ${day} run from 1 without gaps`);
  }
});

test('topping up adds only what is missing, and never touches a real restaurant', async () => {
  const before = await Order.countDocuments();
  const again = await owner.post('/settings/sample-records');
  assert.equal(again.status, 201, JSON.stringify(again.body));
  assert.equal(again.body.bills, 0);
  assert.equal(await Order.countDocuments(), before);

  const [yesterday] = (await Kot.distinct('businessDate')).sort().slice(-2);
  const from = new Date(`${yesterday}T00:00:00+05:30`);
  const lost = await Order.find({ paidAt: { $gte: from, $lt: new Date(+from + 864e5) } }).select('_id').lean();
  await Order.updateMany({ _id: { $in: lost.map((o) => o._id) } }, { $set: { paidAt: new Date(+from - 30 * 864e5) } });
  assert.ok((await owner.post('/settings/sample-records')).body.bills >= 7, 'an empty day is filled');

  assert.equal((await (await login('waiter')).post('/settings/sample-records')).status, 403);
  await Restaurant.updateMany({}, { $set: { isSample: false } });
  const count = await Order.countDocuments();
  const real = await owner.post('/settings/sample-records');
  assert.equal(real.status, 403);
  assert.equal(real.body.code, 'NOT_SAMPLE');
  assert.equal(await Order.countDocuments(), count);
});

test('a browser nobody has signed in on gets an ordinary answer', async () => {
  const r = await fetch(`${ctx.base}/api/auth/refresh`, { method: 'POST' });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { token: null, user: null });
});
