/** Starts the real app on a random port against a separate database whose name must end in "_test". */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env'), quiet: true });
process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT ||= 'off';
process.env.LOG_LEVEL ||= 'silent';
process.env.SETUP_TOKEN = 'test-setup-code';
process.env.JWT_SECRET ||= 'test-only-secret-that-is-long-enough-123456';
process.env.ENCRYPTION_KEY ||= 'test-only-key-that-is-long-enough-1234567890';
process.env.SMTP_HOST = '';
const uri = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/hsmartserve_test?replicaSet=rs0&directConnection=true';
if (!/_test$/.test(new URL(uri).pathname)) throw new Error('Tests refuse to run: the database name must end in _test');
// Each test file gets its own database, so files can run side by side.
const dbUrl = new URL(uri);
dbUrl.pathname = dbUrl.pathname.replace(/_test$/, `_${require('path').basename(process.argv[1], '.test.js').replace(/\W/g, '')}_test`);
process.env.MONGODB_URI = dbUrl.href;

const http = require('http');
const crypto = require('crypto');
const mongoose = require('mongoose');

const PASSWORD = 'Serve1234';
const ctx = { PASSWORD };

/** A small client: api.get('/orders'), api.post('/orders', body), always returns { status, body, headers }. */
const client = (token, branch) => {
  const call = (method) => async (path, body, headers = {}) => {
    const raw = typeof body === 'string' || body instanceof FormData;
    const res = await fetch(`${ctx.base}/api${path}`, {
      method, headers: { ...(body && !raw && { 'Content-Type': 'application/json' }), ...(token && { Authorization: `Bearer ${token}` }), ...(branch && { 'X-Branch-Id': branch }), ...headers }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
    const buf = Buffer.from(await res.arrayBuffer());
    const json = (res.headers.get('content-type') || '').includes('json');
    return { status: res.status, headers: res.headers, buf, body: json ? JSON.parse(buf.toString()) : buf.toString() };
  };
  return { token, get: (p, h) => call('GET')(p, undefined, h), post: call('POST'), put: call('PUT'), patch: call('PATCH'), del: call('DELETE') };
};
const login = async (username, password = PASSWORD) => {
  const r = await client().post('/auth/login', { username, password });
  if (r.status !== 200) throw new Error(`Sign-in failed for ${username}: ${r.body.message}`);
  return client(r.body.token);
};

const start = async ({ before, setup = true } = {}) => {
  const { connectDB } = require('../../config/db');
  await connectDB();
  await mongoose.connection.dropDatabase();
  if (before) await before(mongoose.connection.db);
  await require('../../scripts/migrate').runMigrations();
  const server = http.createServer(require('../../app'));
  ctx.io = require('../../sockets')(server);
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  ctx.server = server;
  ctx.base = `http://127.0.0.1:${server.address().port}`;
  await require('../../services/setup').prepareSetup();
  if (setup) {
    const r = await client().post('/auth/setup', { setupToken: 'test-setup-code', restaurantName: 'Test Kitchen', branchName: 'Main', taxRate: 5, name: 'Owner', username: 'owner', email: 'owner@example.com', password: PASSWORD });
    if (r.status !== 201) throw new Error(JSON.stringify(r.body));
    ctx.owner = client(r.body.token);
    ctx.branch = r.body.user.activeBranch;
  }
  return ctx;
};
const stop = async () => {
  await new Promise((r) => { ctx.io.close(r); });
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
};
const staff = async (role, extra = {}) => {
  const username = extra.username || role;
  const r = await ctx.owner.post('/users', { name: role.replace('_', ' '), username, email: `${username}@example.com`, role, password: PASSWORD, ...extra });
  if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  const api = await login(username);
  // New staff choose their own password on first sign-in.
  const c = await api.put('/auth/password', { currentPassword: PASSWORD, newPassword: `${PASSWORD}x` });
  if (c.status !== 200) throw new Error(JSON.stringify(c.body));
  return Object.assign(await login(username, `${PASSWORD}x`), { id: r.body._id, username, password: `${PASSWORD}x` });
};
const key = () => crypto.randomUUID();
/** Background work (socket events, notifications, platform calls) finishes shortly after the response. */
const eventually = async (fn, ms = 3000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${fn}`);
    await new Promise((r) => { setTimeout(r, 40); });
  }
};
module.exports = { PASSWORD, ctx, start, stop, client, login, staff, key, eventually };
