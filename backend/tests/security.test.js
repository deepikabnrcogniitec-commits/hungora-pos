const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { io: connect } = require('socket.io-client');
const { ctx, start, stop, client, login, staff, key, PASSWORD } = require('./helpers/app');

const s = {};
const ok = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.body).slice(0, 400)); return r.body; };
before(async () => {
  await start();
  for (const r of ['manager', 'cashier', 'waiter', 'kitchen_staff']) s[r] = await staff(r);
  s.item = ok(await ctx.owner.post('/menu', { name: 'Tea', category: 'beverages', price: 20 }), 201);
  ok(await ctx.owner.post('/restaurants', { name: 'Other Place', taxRate: 5, admin: { name: 'Other', username: 'other', email: 'other@example.com', password: 'Serve1234' } }), 201);
  const other = await login('other', 'Serve1234');
  ok(await other.put('/auth/password', { currentPassword: 'Serve1234', newPassword: 'Serve12345' }));
  s.other = await login('other', 'Serve12345');
  s.otherItem = ok(await s.other.post('/menu', { name: 'Secret Dish', category: 'starters', price: 999 }), 201);
  s.otherOrder = ok(await s.other.post('/orders', { type: 'takeaway', items: [{ menuItem: s.otherItem._id, quantity: 1 }] }), 201);
});
after(stop);

test('setup works once and needs the code', async () => {
  assert.equal(ok(await client().get('/auth/setup')).needed, false);
  assert.equal((await client().post('/auth/setup', { setupToken: 'test-setup-code', restaurantName: 'X', taxRate: 5, name: 'X', username: 'xxx', email: 'x@example.com', password: 'Serve1234' })).status, 409);
});
test('every API address needs a sign-in', async () => {
  for (const p of ['/orders', '/menu', '/tables', '/users', '/inventory', '/customers', '/dashboard', '/reports', '/settings', '/kots/board', '/notifications', '/cash', '/aggregator/config', '/branches']) assert.equal((await client().get(p)).status, 401, p);
  assert.equal((await client('not.a.token').get('/orders')).status, 401);
});
test('roles only reach what they are allowed to', async () => {
  const deny = async (api, method, path, body) => assert.equal((await api[method](path, body)).status, 403, `${method} ${path}`);
  for (const p of ['/orders', '/customers', '/reports/sales', '/users', '/inventory', '/users/audit', '/aggregator/config']) await deny(s.kitchen_staff, 'get', p);
  for (const p of ['/reports/sales', '/users', '/inventory', '/users/roles']) await deny(s.waiter, 'get', p);
  await deny(s.cashier, 'post', '/menu', { name: 'x', category: 'rice', price: 1 });
  await deny(s.manager, 'put', '/settings', { rounding: 'none' });
  await deny(s.manager, 'put', '/users/roles/cashier', { permissions: [] });
  await deny(s.other, 'get', '/restaurants');
});
test('nobody can raise their own role or edit someone above them', async () => {
  assert.equal((await s.manager.post('/users', { name: 'Fake', username: 'fake', email: 'fake@example.com', role: 'restaurant_admin', password: PASSWORD })).status, 403);
  assert.equal((await s.manager.put(`/users/${s.cashier.id}`, { role: 'super_admin' })).status, 403);
  const me = ok(await ctx.owner.get('/auth/me'));
  assert.ok([403, 404].includes((await s.manager.patch(`/users/${me.id}/password`, { password: 'Hacked1234' })).status));
  const r = ok(await s.waiter.put('/auth/me', { name: 'W', role: 'super_admin', permissions: ['x'] }));
  assert.equal(r.role, 'waiter');
});
test('one restaurant cannot see or touch another', async () => {
  const mine = (path) => s.manager.get(path);
  assert.equal((await mine(`/orders/${s.otherOrder._id}`)).status, 404);
  assert.equal((await mine(`/menu/${s.otherItem._id}`)).status, 404);
  assert.ok(!JSON.stringify(ok(await mine('/menu'))).includes('Secret Dish'));
  assert.equal((await s.manager.post('/orders', { type: 'takeaway', items: [{ menuItem: s.otherItem._id, quantity: 1 }] })).status >= 400, true);
  assert.equal((await s.manager.post(`/orders/${s.otherOrder._id}/payment`, { idempotencyKey: key(), payments: [{ method: 'cash', amount: 1 }] })).status, 404);
  const branch = s.otherOrder.branch;
  assert.equal((await s.manager.get('/orders', { 'X-Branch-Id': branch })).status, 403);
  assert.equal((await s.other.get('/orders', { 'X-Branch-Id': ctx.branch })).status, 403);
  assert.equal(ok(await ctx.owner.get('/orders', { 'X-Branch-Id': branch })).total ?? 1, 1); // the platform owner can
  assert.ok(!JSON.stringify(ok(await s.other.get('/users'))).includes('cashier'));
});
test('prices, totals and paid status sent by a client are ignored', async () => {
  const o = ok(await s.cashier.post('/orders', { type: 'takeaway', total: 1, tax: 0, paymentStatus: 'paid', items: [{ menuItem: s.item._id, quantity: 1, price: -500, name: 'Free' }] }), 201);
  assert.deepEqual([o.items[0].name, o.items[0].price, o.total, o.paymentStatus], ['Tea', 20, 21, 'pending']);
  for (const quantity of [0, -1, 1.5, 1e9, 'x']) assert.equal((await s.cashier.post('/orders', { type: 'takeaway', items: [{ menuItem: s.item._id, quantity }] })).status, 400);
  assert.equal((await s.cashier.put(`/orders/${o._id}/discount`, { type: 'flat', value: -99, reason: 'x' })).status, 400);
  assert.equal((await s.manager.put(`/orders/${o._id}/discount`, { type: 'percent', value: 500, reason: 'x' })).status, 400);
});
test('query operators and bad input do not reach the database', async () => {
  assert.equal((await client().post('/auth/login', { username: { $gt: '' }, password: { $gt: '' } })).status, 400);
  assert.equal((await ctx.owner.get('/orders?status[$ne]=x')).status, 200);
  assert.equal((await ctx.owner.get('/orders?q=.*(((')).status, 200);
  assert.equal((await ctx.owner.get('/orders/not-an-id')).status, 400);
  assert.equal((await ctx.owner.post('/orders', '{bad json', { 'Content-Type': 'application/json' })).status, 400);
});
test('uploads must really be images', async () => {
  const send = (buf, type, name) => { const f = new FormData(); f.append('file', new Blob([buf], { type }), name); return ctx.owner.post(`/menu/${s.item._id}/image`, f); };
  assert.equal((await send('<script>alert(1)</script>', 'image/png', 'x.png')).status, 400);
  assert.equal((await send('<svg/>', 'image/svg+xml', 'x.svg')).status, 400);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const r = ok(await send(png, 'image/png', '../../evil.png'));
  assert.match(r.image, /^\/uploads\/[\w-]+\.png$/);
  assert.equal((await fetch(ctx.base + r.image)).status, 200);
});
test('refresh tokens rotate, and logout or deactivation ends access', async () => {
  const raw = await fetch(`${ctx.base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'waiter', password: s.waiter.password }) });
  const setCookie = raw.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Strict/i);
  const cookie = setCookie.split(';')[0];
  const { token } = await raw.json();
  const r = await client().post('/auth/refresh', undefined, { cookie });
  ok(r);
  const cookie2 = r.headers.get('set-cookie').split(';')[0];
  assert.notEqual(cookie, cookie2);
  ok(await client().post('/auth/logout', undefined, { cookie: cookie2 }));
  assert.equal((await client(token).get('/auth/me')).status, 401);
  assert.equal((await client().post('/auth/refresh', undefined, { cookie: cookie2 })).status, 401);
  ok(await ctx.owner.patch(`/users/${s.waiter.id}/status`, { isActive: false }));
  assert.equal((await s.waiter.get('/orders')).status, 401);
  assert.equal((await client().post('/auth/login', { username: 'waiter', password: s.waiter.password })).status, 401);
});
test('an old refresh token used again ends the whole session', async () => {
  const { Session } = require('../models');
  const raw = await client().post('/auth/login', { username: 'cashier', password: s.cashier.password });
  const c1 = raw.headers.get('set-cookie').split(';')[0];
  const r = await client().post('/auth/refresh', undefined, { cookie: c1 });
  const c2 = r.headers.get('set-cookie').split(';')[0];
  await Session.updateMany({}, { $set: { rotatedAt: new Date(Date.now() - 60e3) } });
  assert.equal((await client().post('/auth/refresh', undefined, { cookie: c1 })).status, 401);
  assert.equal((await client().post('/auth/refresh', undefined, { cookie: c2 })).status, 401);
  s.cashier = Object.assign(await login('cashier', s.cashier.password), s.cashier.id);
});
test('wrong passwords lock the account, and a manager link resets it', async () => {
  const u = await staff('waiter', { username: 'locky' });
  for (let i = 0; i < 8; i += 1) await client().post('/auth/login', { username: 'locky', password: 'nope12345' });
  assert.equal((await client().post('/auth/login', { username: 'locky', password: u.password })).body.code, 'LOCKED');
  const link = ok(await s.manager.post(`/users/${u.id}/reset-link`));
  const token = JSON.stringify(link).match(/#([\w-]+)/)[1];
  ok(await client().post('/auth/reset-password', { token, password: 'Fresh1234' }));
  assert.equal((await client().post('/auth/reset-password', { token, password: 'Fresh12345' })).status, 400);
  await login('locky', 'Fresh1234');
  const a = await client().post('/auth/forgot-password', { login: 'locky' });
  const b = await client().post('/auth/forgot-password', { login: 'nobody' });
  assert.deepEqual(a.body, b.body);
});
test('sockets need a sign-in, stay in their branch and cannot publish', async () => {
  const refused = connect(ctx.base, { transports: ['websocket'], reconnection: false });
  await new Promise((r) => { refused.on('connect_error', r); });
  const got = [];
  const other = connect(ctx.base, { auth: { token: s.other.token }, transports: ['websocket'] });
  await new Promise((r) => { other.on('connect', r); });
  other.onAny((e) => got.push(e));
  const mine = connect(ctx.base, { auth: { token: ctx.owner.token }, transports: ['websocket'] });
  await new Promise((r) => { mine.on('connect', r); });
  const mineGot = [];
  mine.onAny((e) => mineGot.push(e));
  other.emit('order:new', { fake: true });
  ok(await ctx.owner.post('/orders', { type: 'takeaway', items: [{ menuItem: s.item._id, quantity: 1 }] }), 201);
  await new Promise((r) => { setTimeout(r, 300); });
  assert.deepEqual(got, []);
  assert.equal(mineGot.filter((e) => e === 'order:new').length, 1);
  other.close(); mine.close(); refused.close();
});
test('security headers, CORS and no secrets in answers', async () => {
  const r = await fetch(`${ctx.base}/api/health`, { headers: { Origin: 'https://evil.example' } });
  assert.equal(r.headers.get('access-control-allow-origin'), null);
  assert.equal(r.headers.get('x-powered-by'), null);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(r.headers.get('content-security-policy'));
  const text = JSON.stringify([ok(await ctx.owner.get('/users')), ok(await ctx.owner.get('/auth/me')), ok(await ctx.owner.get('/settings')), ok(await ctx.owner.get('/users/audit'))]);
  assert.ok(!/"password"|\$2[aby]\$|bridgeTokenHash|tokenHash/.test(text));
});
test('important actions are in the audit log, which cannot be changed', async () => {
  const { AuditLog } = require('../models');
  const actions = new Set((await AuditLog.find().lean()).map((a) => a.action));
  for (const a of ['setup.completed', 'auth.login', 'auth.login_failed']) assert.ok(actions.has(a), `${a} in ${[...actions]}`);
  await assert.rejects(AuditLog.deleteMany({}));
  await assert.rejects(AuditLog.updateMany({}, { $set: { summary: 'x' } }));
});
