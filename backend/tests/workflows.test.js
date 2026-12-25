const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const http = require('http');
const net = require('net');
const { io: connect } = require('socket.io-client');
const { ctx, start, stop, client, staff, key, eventually } = require('./helpers/app');

const s = {}; // people, tables, menu and stock shared by the workflows
const ok = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.body).slice(0, 400)); return r.body; };
const cash = (amount, received) => ({ idempotencyKey: key(), payments: [{ method: 'cash', amount, ...(received && { received }) }] });
const order = async (api, body) => ok(await api.post('/orders', body), 201);
const stockOf = async (id) => ok(await ctx.owner.get(`/inventory/${id}`)).currentStock;
const table = async (id) => ok(await ctx.owner.get('/tables')).find((t) => t._id === id);

before(async () => {
  await start();
  const o = ctx.owner;
  for (const r of ['manager', 'cashier', 'waiter', 'kitchen_staff', 'inventory_manager']) s[r] = await staff(r);
  s.tables = [];
  for (const number of [1, 2, 3, 4]) s.tables.push(ok(await o.post('/tables', { number, capacity: 4 }), 201));
  s.rice = ok(await s.inventory_manager.post('/inventory', { name: 'Rice', unit: 'kg', threshold: 2, currentStock: 10, price: 60 }), 201);
  s.paneer = ok(await s.inventory_manager.post('/inventory', { name: 'Paneer', unit: 'kg', threshold: 1, currentStock: 5, price: 300 }), 201);
  s.extras = ok(await o.post('/menu/modifier-groups', { name: 'Extras', kind: 'addon', minSelect: 0, maxSelect: 2, options: [{ name: 'Extra cheese', price: 40 }, { name: 'No onion', price: 0 }] }), 201);
  s.tikka = ok(await o.post('/menu', { name: 'Paneer Tikka', category: 'starters', price: 250, modifierGroups: [s.extras._id] }), 201);
  s.biryani = ok(await o.post('/menu', { name: 'Veg Biryani', category: 'rice', price: 220, variants: [{ name: 'Half', price: 140 }, { name: 'Full', price: 220 }] }), 201);
  s.lassi = ok(await o.post('/menu', { name: 'Lassi', category: 'beverages', price: 80 }), 201);
  ok(await o.put('/menu/recipes', { menuItem: s.tikka._id, ingredients: [{ inventory: s.paneer._id, quantity: 0.2 }] }));
  ok(await o.put('/menu/recipes', { menuItem: s.biryani._id, variantId: s.biryani.variants[1]._id, ingredients: [{ inventory: s.rice._id, quantity: 0.25 }] }));
});
after(stop);

describe('A. Dine-in', () => {
  test('table to kitchen to bill to report', async () => {
    const events = [];
    const socket = connect(ctx.base, { auth: { token: s.kitchen_staff.token }, transports: ['websocket'] });
    await new Promise((res, rej) => { socket.on('connect', res); socket.on('connect_error', rej); });
    socket.onAny((e) => events.push(e));

    let o = await order(s.waiter, { type: 'dine_in', tableId: s.tables[0]._id, guests: 2, items: [{ menuItem: s.tikka._id, quantity: 2, modifiers: [s.extras.options[0]._id], notes: 'Less spicy' }, { menuItem: s.biryani._id, variantId: s.biryani.variants[1]._id, quantity: 1 }] });
    // 2 x (250 + 40) + 220 = 800; 5% GST = 40
    assert.deepEqual([o.subtotal, o.cgst, o.sgst, o.total], [800, 20, 20, 840]);
    assert.equal(o.kots.length, 1);
    assert.equal((await table(s.tables[0]._id)).status, 'occupied');
    await eventually(() => events.includes('kot:new') && events.includes('order:new'));

    const board = ok(await s.kitchen_staff.get('/kots/board'));
    const kot = board.kots.find((k) => k.order === o._id);
    assert.equal(kot.items[0].notes, 'Less spicy');
    ok(await s.kitchen_staff.patch(`/kots/${kot._id}/status`, { status: 'preparing' }));
    ok(await s.kitchen_staff.patch(`/kots/${kot._id}/status`, { status: 'ready' }));
    o = ok(await s.waiter.get(`/orders/${o._id}`));
    assert.equal(o.status, 'ready');
    assert.ok((await ok(await s.waiter.get('/notifications'))).items.some((n) => n.type === 'kitchen_ready' || /ready/i.test(n.title)));

    o = ok(await s.waiter.post(`/orders/${o._id}/serve`));
    assert.equal(o.status, 'served');
    assert.equal(o.paymentStatus, 'pending');
    o = ok(await s.cashier.post(`/orders/${o._id}/payment`, cash(840, 1000)), 201);
    assert.deepEqual([o.status, o.paymentStatus, o.payments[0].change], ['completed', 'paid', 160]);
    assert.match(o.invoiceNumber, /^INV\/MAIN\/\d\d-\d\d\/00001$/);
    assert.equal((await table(s.tables[0]._id)).status, 'available');
    socket.close();

    const report = ok(await s.manager.get('/reports/sales'));
    assert.equal(report.totals.total, 840);
    assert.equal(ok(await s.manager.get('/dashboard')).money.sales, 840);
  });

  test('add items, a second order on the table, split, merge and transfer', async () => {
    const t = s.tables[1]._id;
    let a = await order(s.waiter, { type: 'dine_in', tableId: t, items: [{ menuItem: s.lassi._id, quantity: 4 }] });
    a = ok(await s.waiter.post(`/orders/${a._id}/items`, { items: [{ menuItem: s.tikka._id, quantity: 1 }] }));
    assert.equal(a.kots.length, 2);
    assert.equal(a.subtotal, 570);
    const split = ok(await s.waiter.post(`/orders/${a._id}/split`, { items: [{ itemId: a.items[0]._id, quantity: 2 }] }), 201);
    assert.deepEqual([split.order.subtotal, split.newOrder.subtotal], [410, 160]);
    assert.equal((await table(t)).orders.length, 2);
    const merged = ok(await s.waiter.post(`/orders/${a._id}/merge`, { orderIds: [split.newOrder._id] }));
    assert.equal(merged.subtotal, 570);
    ok(await s.waiter.post(`/orders/${a._id}/transfer`, { tableId: s.tables[2]._id }));
    assert.equal((await table(t)).status, 'available');
    assert.equal((await table(s.tables[2]._id)).status, 'occupied');
    assert.equal((await s.waiter.post(`/tables/${s.tables[2]._id}/release`)).status, 409);
    ok(await s.manager.post(`/orders/${a._id}/cancel`, { reason: 'Guests left' }));
    assert.equal((await table(s.tables[2]._id)).status, 'available');
  });
});

describe('B. Takeaway', () => {
  test('hold, resume, send, pay first, finish when the kitchen is done', async () => {
    let o = await order(s.cashier, { type: 'takeaway', hold: true, customerName: 'Asha', customerPhone: '9876500001', packagingCharge: 10, items: [{ menuItem: s.lassi._id, quantity: 2 }] });
    assert.equal(o.status, 'held');
    assert.equal(o.kots.length, 0);
    o = ok(await s.cashier.post(`/orders/${o._id}/resume`, {}));
    assert.equal(o.kots.length, 1);
    o = ok(await s.cashier.post(`/orders/${o._id}/payment`, { idempotencyKey: key(), payments: [{ method: 'upi', amount: o.total, reference: 'UTR123' }] }), 201);
    assert.equal(o.paymentStatus, 'paid');
    assert.notEqual(o.status, 'completed');
    o = ok(await s.cashier.post(`/orders/${o._id}/serve`));
    assert.equal(o.status, 'completed');
    const found = ok(await s.cashier.get('/customers?q=9876500001')).items[0];
    assert.deepEqual([found.visits, found.totalSpent], [1, o.total]);
  });
  test('a paid order finishes, and frees its table, when the kitchen bumps the last ticket; a served ticket can be recalled before that', async () => {
    const free = ok(await s.waiter.get('/tables')).filter((t) => t.status === 'available');
    const table = free[free.length - 1];
    let o = ok(await s.waiter.post('/orders', { type: 'dine_in', tableId: table._id, items: [{ menuItem: s.lassi._id, quantity: 1 }] }), 201);
    o = ok(await s.waiter.get(`/orders/${o._id}`));
    const kot = o.kots[0]._id;
    const bump = (status) => s.kitchen_staff.patch(`/kots/${kot}/status`, { status });
    ok(await bump('served'));
    assert.equal(ok(await bump('preparing')).status, 'preparing');
    ok(await s.cashier.post(`/orders/${o._id}/payment`, { idempotencyKey: `late-${o._id}`, payments: [{ method: 'cash', amount: o.total }] }), 201);
    assert.notEqual(ok(await s.waiter.get(`/orders/${o._id}`)).status, 'completed');
    ok(await bump('ready'));
    ok(await bump('served'));
    assert.equal(ok(await s.waiter.get(`/orders/${o._id}`)).status, 'completed');
    assert.equal(ok(await s.waiter.get('/tables')).find((t) => t._id === table._id).status, 'available');
    assert.equal((await bump('preparing')).status, 409);
  });
  test('delivery needs an address', async () => assert.equal((await s.cashier.post('/orders', { type: 'delivery', items: [{ menuItem: s.lassi._id, quantity: 1 }] })).status, 400));
});

describe('C. Kitchen', () => {
  test('stations, item-level progress and cancelled items', async () => {
    const bar = ok(await ctx.owner.post('/kots/stations', { name: 'Bar', code: 'BAR' }), 201);
    const cat = ok(await ctx.owner.get('/menu/categories')).find((c) => c.key === 'beverages');
    ok(await ctx.owner.put(`/menu/categories/${cat._id}`, { station: bar._id }));
    const o = await order(s.waiter, { type: 'dine_in', tableId: s.tables[0]._id, items: [{ menuItem: s.lassi._id, quantity: 1 }, { menuItem: s.tikka._id, quantity: 1 }, { menuItem: s.biryani._id, variantId: s.biryani.variants[0]._id, quantity: 1 }] });
    assert.equal(o.kots.length, 2);
    const kitchen = o.kots.find((k) => k.items.length === 2);
    let k = ok(await s.kitchen_staff.patch(`/kots/${kitchen._id}/status`, { status: 'ready', itemIds: [kitchen.items[0]._id] }));
    assert.equal(k.items[0].status, 'ready');
    assert.notEqual(k.status, 'ready');
    // A waiter cannot cancel alone, but a manager can approve it on the spot.
    const line = o.items.find((i) => i.name === 'Veg Biryani');
    const path = `/orders/${o._id}/items/${line._id}/cancel`;
    assert.equal((await s.waiter.post(path, { reason: 'Wrong item' })).status, 403);
    assert.equal((await s.waiter.post(path, { reason: 'Wrong item', approval: { username: 'manager', password: 'wrong' } })).status, 403);
    ok(await s.waiter.post(path, { reason: 'Wrong item', approval: { username: 'manager', password: s.manager.password } }));
    k = ok(await s.kitchen_staff.get('/kots/board')).kots.find((x) => x._id === kitchen._id);
    assert.equal(k.items[1].status, 'cancelled');
    assert.equal(k.status, 'ready');
    ok(await s.manager.post(`/orders/${o._id}/cancel`, { reason: 'Test over' }));
  });
});

describe('D. Inventory', () => {
  test('sales use stock, cancelling returns it, and cooked food becomes wastage', async () => {
    const start = await stockOf(s.paneer._id);
    const o = await order(s.waiter, { type: 'dine_in', tableId: s.tables[0]._id, items: [{ menuItem: s.tikka._id, quantity: 3 }] });
    assert.equal(await stockOf(s.paneer._id), Math.round((start - 0.6) * 1000) / 1000);
    ok(await s.manager.post(`/orders/${o._id}/items/${o.items[0]._id}/cancel`, { quantity: 1, reason: 'Changed mind' }));
    assert.equal(await stockOf(s.paneer._id), Math.round((start - 0.4) * 1000) / 1000);
    ok(await s.kitchen_staff.patch(`/kots/${o.kots[0]._id}/status`, { status: 'preparing' }));
    ok(await s.manager.post(`/orders/${o._id}/cancel`, { reason: 'Guest left' }));
    assert.equal(await stockOf(s.paneer._id), Math.round((start - 0.4) * 1000) / 1000);
    const waste = ok(await s.manager.get('/reports/wastage'));
    assert.equal(waste.rows[0].quantity, 0.4);
    assert.equal(waste.rows[0].value, 120);

  });

  test('purchase order, part delivery, average cost, expiry and low-stock alert', async () => {
    const im = s.inventory_manager;
    const sup = ok(await im.post('/inventory/suppliers', { name: 'Fresh Farms', phone: '9876543210' }), 201);
    const flour = ok(await im.post('/inventory', { name: 'Flour', unit: 'kg', threshold: 5, currentStock: 10, price: 40 }), 201);
    const po = ok(await im.post('/inventory/purchase-orders', { supplier: sup._id, placeOrder: true, items: [{ inventory: flour._id, quantity: 30, unitCost: 60, taxPercent: 5 }] }), 201);
    assert.deepEqual([po.subtotal, po.tax, po.total], [1800, 90, 1890]);
    const receive = (quantity) => im.post('/inventory/purchases', { purchaseOrder: po._id, items: [{ inventory: flour._id, quantity, unitCost: 60, expiryDate: '2020-01-01', batchNo: 'B1' }] });
    ok(await receive(10), 201);
    let i = ok(await im.get(`/inventory/${flour._id}`));
    assert.deepEqual([i.currentStock, i.price], [20, 50]);
    assert.equal((await receive(25)).status, 400);
    assert.equal(await stockOf(flour._id), 20); // the refused receipt left nothing behind
    ok(await receive(20), 201);
    assert.equal(ok(await im.get('/inventory/purchase-orders')).items[0].status, 'received');
    const exp = ok(await im.get('/inventory/expiring'));
    assert.equal(exp.length, 2);
    ok(await im.post(`/inventory/batches/${exp[0]._id}/write-off`));
    assert.equal(await stockOf(flour._id), 40 - exp[0].remaining);
    ok(await im.post(`/inventory/${flour._id}/move`, { type: 'adjustment', countedStock: 4, reason: 'Stock count' }));
    assert.ok(ok(await im.get('/inventory/low-stock')).some((x) => x.name === 'Flour'));
    await eventually(async () => ok(await im.get('/notifications')).items.some((n) => /Flour/.test(n.title + n.body)));
    i = ok(await im.get(`/inventory/movements?inventory=${flour._id}`));
    assert.equal(Math.round(i.items.reduce((t, m) => t + m.quantity, 0) * 1000) / 1000, 4); // the ledger adds up to the stock
  });
  test('stock cannot be taken below zero by hand', async () => assert.equal((await s.inventory_manager.post(`/inventory/${s.rice._id}/move`, { type: 'stock_out', quantity: 9999, reason: 'x' })).status, 409));
});

describe('E. Payments and refunds', () => {
  test('double taps and parallel requests never charge twice', async () => {
    const o = await order(s.cashier, { type: 'takeaway', items: [{ menuItem: s.lassi._id, quantity: 1 }] });
    const body = cash(84);
    const all = await Promise.all(Array.from({ length: 6 }, () => s.cashier.post(`/orders/${o._id}/payment`, body)));
    assert.ok(all.some((r) => r.status === 201));
    assert.ok(all.every((r) => [200, 201, 409].includes(r.status)), all.map((r) => r.status).join());
    const other = await Promise.all([1, 2, 3].map(() => s.cashier.post(`/orders/${o._id}/payment`, cash(84))));
    assert.ok(other.every((r) => r.status === 409));
    assert.equal(ok(await s.cashier.get(`/orders/${o._id}`)).payments.length, 1);
  });
  test('parallel bills get different, gap-free invoice numbers', async () => {
    const os = await Promise.all(Array.from({ length: 8 }, () => order(s.cashier, { type: 'takeaway', items: [{ menuItem: s.lassi._id, quantity: 1 }] })));
    assert.equal(new Set(os.map((o) => o.orderNumber)).size, 8);
    const paid = await Promise.all(os.map(async (o) => ok(await s.cashier.post(`/orders/${o._id}/payment`, cash(84)), 201)));
    const n = paid.map((o) => Number(o.invoiceNumber.split('/').pop())).sort((a, b) => a - b);
    assert.equal(n.at(-1) - n[0], 7);
    assert.equal(new Set(n).size, 8);
  });
  test('split payment, overpaying, short cash', async () => {
    const o = await order(s.cashier, { type: 'takeaway', items: [{ menuItem: s.tikka._id, quantity: 1 }] }); // 262.50, rounded to 263
    assert.equal(o.total, 263);
    assert.equal((await s.cashier.post(`/orders/${o._id}/payment`, cash(300))).body.code, 'OVERPAID');
    assert.equal((await s.cashier.post(`/orders/${o._id}/payment`, cash(263, 200))).body.code, 'SHORT_CASH');
    let p = ok(await s.cashier.post(`/orders/${o._id}/payment`, { idempotencyKey: key(), payments: [{ method: 'card', amount: 100 }] }), 201);
    assert.deepEqual([p.paymentStatus, p.invoiceNumber], ['partial', undefined]);
    p = ok(await s.cashier.post(`/orders/${o._id}/payment`, cash(163)), 201);
    assert.deepEqual([p.paymentStatus, p.paymentMethod], ['paid', 'split']);
    s.refundable = p;
  });
  test('refund with approval, limits, and the original payment kept', async () => {
    const o = s.refundable;
    const pay = o.payments.find((p) => p.method === 'cash');
    const card = o.payments.find((p) => p.method === 'card');
    const body = { paymentId: pay._id, amount: 63, reason: 'Cold food', idempotencyKey: key() };
    assert.equal((await s.cashier.post(`/orders/${o._id}/refund`, body)).status, 403);
    let r = ok(await s.manager.post(`/orders/${o._id}/refund`, body), 201);
    assert.deepEqual([r.paymentStatus, r.amountRefunded, r.refund.status], ['partially_refunded', 63, 'completed']);
    assert.equal(ok(await s.manager.post(`/orders/${o._id}/refund`, body)).amountRefunded, 63);
    assert.equal((await s.manager.post(`/orders/${o._id}/refund`, { ...body, amount: 101, idempotencyKey: key() })).status, 400);
    r = ok(await s.manager.post(`/orders/${o._id}/refund`, { paymentId: card._id, amount: 100, reason: 'Cold food', idempotencyKey: key() }), 201);
    assert.equal(r.refund.status, 'awaiting_transfer'); // no gateway, so a person must confirm it
    ok(await s.manager.post(`/orders/refunds/${r.refund._id}/complete`, { reference: 'CARD-REV-1' }));
    r = ok(await s.manager.get(`/orders/${o._id}`));
    assert.equal(r.payments.length, 2);
    assert.equal(r.payments.reduce((t, p) => t + p.amount, 0), 263);
    assert.equal(ok(await s.manager.get('/reports/refunds')).totals.amount, 163);
  });
  test('discount limits, coupons and loyalty', async () => {
    ok(await ctx.owner.put('/settings', { loyalty: { enabled: true, pointsPer100: 10, pointValue: 1, minRedeem: 10 } }));
    ok(await ctx.owner.post('/menu/coupons', { code: 'SAVE20', type: 'percent', value: 20, maxDiscount: 50, usageLimit: 1 }), 201);
    const c = { customerName: 'Ravi', customerPhone: '9876500002' };
    let o = await order(s.cashier, { type: 'takeaway', ...c, items: [{ menuItem: s.tikka._id, quantity: 4 }] });
    assert.equal((await s.cashier.put(`/orders/${o._id}/discount`, { type: 'percent', value: 50, reason: 'Friend' })).status, 403);
    ok(await s.cashier.put(`/orders/${o._id}/discount`, { type: 'percent', value: 10, reason: 'Regular' }));
    o = ok(await s.cashier.put(`/orders/${o._id}/coupon`, { code: 'save20' }));
    assert.deepEqual([o.billDiscountAmount, o.couponDiscount, o.total], [100, 50, 893]); // 850 + 5% = 892.50, rounded
    o = ok(await s.cashier.post(`/orders/${o._id}/payment`, cash(o.total)), 201);
    assert.equal(o.customer.loyaltyPoints, 89);
    const next = await order(s.cashier, { type: 'takeaway', ...c, items: [{ menuItem: s.tikka._id, quantity: 1 }] });
    assert.equal((await s.cashier.put(`/orders/${next._id}/coupon`, { code: 'SAVE20' })).status, 400);
    assert.equal((await s.cashier.put(`/orders/${next._id}/loyalty`, { points: 500 })).status, 400);
    let p = ok(await s.cashier.put(`/orders/${next._id}/loyalty`, { points: 50 }));
    assert.equal(p.loyaltyDiscount, 50);
    p = ok(await s.cashier.post(`/orders/${next._id}/payment`, cash(p.total)), 201);
    assert.equal(p.customer.loyaltyPoints, 89 - 50 + 21);
  });
  test('cash drawer adds up', async () => {
    ok(await s.cashier.post('/cash/open', { openingFloat: 500 }), 201);
    assert.equal((await s.cashier.post('/cash/open', { openingFloat: 1 })).status, 409);
    const o = await order(s.cashier, { type: 'takeaway', items: [{ menuItem: s.lassi._id, quantity: 1 }] });
    ok(await s.cashier.post(`/orders/${o._id}/payment`, cash(84, 100)), 201);
    ok(await s.cashier.post('/cash/entry', { type: 'out', amount: 34, reason: 'Milk' }));
    const c = ok(await s.cashier.post('/cash/close', { countedCash: 545 }));
    assert.deepEqual([c.expectedCash, c.difference], [550, -5]);
  });
});

describe('F. Reports', () => {
  test('every report runs, and exports open', async () => {
    const list = ok(await s.manager.get('/reports'));
    assert.ok(list.length >= 15);
    for (const { id } of list) {
      const r = ok(await s.manager.get(`/reports/${id}`));
      assert.ok(r.columns.length && Array.isArray(r.rows), id);
      for (const row of r.rows) for (const c of r.columns) if (['money', 'number'].includes(c.type)) assert.ok(Number.isFinite(row[c.key]), `${id}.${c.key} = ${row[c.key]}`);
      for (const [f, magic] of [['csv', '\ufeff'], ['xlsx', 'PK'], ['pdf', '%PDF']]) {
        const e = await s.manager.get(`/reports/${id}/export/${f}`);
        assert.equal(e.status, 200, `${id}.${f}`);
        assert.ok(e.buf.toString('utf8').startsWith(magic), `${id}.${f}`);
      }
    }
  });
  test('reports agree with each other and with the raw records', async () => {
    const { Order, Payment, Refund } = require('../models');
    const paid = await Order.find({ paidAt: { $ne: null }, status: { $ne: 'cancelled' } }).lean();
    const sum = (a, f) => Math.round(a.reduce((t, x) => t + f(x), 0) * 100) / 100;
    const sales = ok(await s.manager.get('/reports/sales')).totals;
    assert.equal(sales.total, sum(paid, (o) => o.total));
    assert.equal(sales.refunds, sum(await Refund.find().lean(), (r) => r.amount));
    assert.equal(ok(await s.manager.get('/reports/payments')).totals.amount, sum(await Payment.find({ status: 'succeeded' }).lean(), (p) => p.amount));
    assert.equal(ok(await s.manager.get('/reports/gst')).totals.tax, sales.tax);
    assert.equal(ok(await s.manager.get('/reports/items')).totals.net, ok(await s.manager.get('/reports/categories')).totals.net);
    const d = ok(await s.manager.get('/dashboard'));
    assert.equal(d.money.sales, sales.total);
    assert.equal(sum(d.money.hourly, (h) => h.sales), sales.total);
    const trend = ok(await s.manager.get('/dashboard/trend?group=month'));
    assert.equal(trend.at(-1).sales, sales.total);
    assert.equal(ok(await s.manager.get('/dashboard/trend?group=week')).at(-1).sales, sales.total);
    assert.equal(ok(await s.manager.get('/dashboard/trend?group=day')).length, 14);
  });
  test('pages of the order report', async () => {
    const r = ok(await s.manager.get('/reports/orders?limit=2&page=2'));
    assert.equal(r.rows.length, 2);
    assert.ok(r.pages > 2);
  });
});

describe('G. Online orders', () => {
  const sign = (secret, raw) => crypto.createHmac('sha256', secret).update(raw).digest('hex');
  let platform;
  const seen = [];
  let answer = 200;
  before(async () => {
    platform = http.createServer((q, r) => {
      let b = '';
      q.on('data', (d) => { b += d; }).on('end', () => { seen.push({ url: q.url, auth: q.headers.authorization, body: b && JSON.parse(b) }); r.writeHead(q.headers.authorization === 'Bearer good-key' ? answer : 401); r.end('{}'); });
    });
    await new Promise((r) => { platform.listen(0, '127.0.0.1', r); });
  });
  after(() => platform.close());

  const payload = { order_id: 'ZX-1', items: [{ name: 'Lassi', quantity: 2, unit_price: 90 }, { name: 'Paneer Tikka', quantity: 1, unit_price: 280 }], customer: { name: 'Neha', phone: '9000000000' }, tax: 23, total: 483 };
  const send = (body, secret = 'hook-secret') => { const raw = JSON.stringify(body); return client().post(`/aggregator/webhook/zomato/${s.config}`, raw, { 'Content-Type': 'application/json', 'x-zomato-signature': sign(secret, raw) }); };

  test('stays disconnected until a real call succeeds', async () => {
    ok(await ctx.owner.put('/aggregator/config/zomato', { isEnabled: true, webhookSecret: 'hook-secret', storeId: 'S1' }));
    assert.equal(ok(await ctx.owner.post('/aggregator/config/zomato/test')).connected, false);
    const base = { platformBaseUrl: `http://127.0.0.1:${platform.address().port}`, endpoints: { health: '/ping', accept: '/orders/{orderId}/accept', reject: '/orders/{orderId}/reject', ready: '/orders/{orderId}/ready', menuSync: '/menu' } };
    ok(await ctx.owner.put('/aggregator/config/zomato', { ...base, apiKey: 'bad-key' }));
    assert.equal(ok(await ctx.owner.post('/aggregator/config/zomato/test')).connected, false);
    ok(await ctx.owner.put('/aggregator/config/zomato', { apiKey: 'good-key' }));
    assert.equal(ok(await ctx.owner.post('/aggregator/config/zomato/test')).connected, true);
    const c = ok(await ctx.owner.get('/aggregator/config/zomato'));
    s.config = c._id;
    assert.ok(!JSON.stringify(c).includes('good-key') && !JSON.stringify(c).includes('hook-secret'));
  });
  test('signed webhook in, duplicate ignored, accept, ready, report', async () => {
    assert.equal((await send(payload, 'wrong')).status, 401);
    assert.equal((await client().post(`/aggregator/webhook/zomato/${s.config}`, payload)).status, 401);
    ok(await send(payload));
    ok(await send(payload));
    const list = ok(await s.cashier.get('/orders/online'));
    const mine = (Array.isArray(list) ? list : list.items).filter((o) => o.platformOrderId === 'ZX-1');
    assert.equal(mine.length, 1);
    assert.equal(mine[0].total, 483);
    let o = ok(await s.cashier.post(`/orders/${mine[0]._id}/accept`, { prepTime: 20 }));
    await eventually(() => seen.some((x) => x.url === '/orders/ZX-1/accept'));
    o = ok(await s.cashier.get(`/orders/${o._id}`));
    assert.equal(o.kots.length, 2);
    for (const k of o.kots) ok(await s.kitchen_staff.patch(`/kots/${k._id}/status`, { status: 'ready' }));
    await eventually(() => seen.some((x) => x.url === '/orders/ZX-1/ready'));
    o = ok(await s.cashier.post(`/orders/${o._id}/serve`));
    assert.equal(o.status, 'completed');
    const r = ok(await s.manager.get('/reports/platforms'));
    assert.deepEqual([r.rows[0].platform, r.rows[0].sales], ['zomato', 483]);
  });
  test('reject, and a failed update that is retried', async () => {
    answer = 500;
    ok(await send({ ...payload, order_id: 'ZX-2' }));
    const { Order } = require('../models');
    const o = await Order.findOne({ platformOrderId: 'ZX-2' }).lean();
    ok(await s.cashier.post(`/orders/${o._id}/reject`, { reason: 'Kitchen closed' }));
    const failed = await eventually(async () => ok(await ctx.owner.get('/aggregator/logs?status=failed')).items.find((l) => l.event === 'reject'));
    assert.ok(failed.nextAttemptAt);
    answer = 200;
    ok(await ctx.owner.post(`/aggregator/logs/${failed._id}/retry`));
    assert.equal(ok(await ctx.owner.get('/aggregator/logs?status=failed')).items.some((l) => l._id === failed._id), false);
  });
  test('menu sync sends the live menu', async () => {
    ok(await ctx.owner.post('/aggregator/menu/zomato/sync'));
    assert.ok(seen.find((x) => x.url === '/menu').body.items.some((i) => i.name === 'Lassi'));
  });
});

describe('Printing', () => {
  test('a bill reaches a network printer as ESC/POS, and a dead printer is reported', async () => {
    const chunks = [];
    const printer = net.createServer((c) => c.on('data', (d) => chunks.push(d)));
    await new Promise((r) => { printer.listen(0, '127.0.0.1', r); });
    const conf = (port) => ctx.owner.put('/settings', { printers: [{ name: 'Counter', connection: 'network', host: '127.0.0.1', port, purpose: 'receipt' }] });
    ok(await conf(printer.address().port));
    const o = await order(s.cashier, { type: 'takeaway', items: [{ menuItem: s.lassi._id, quantity: 1 }] });
    ok(await s.cashier.post(`/orders/${o._id}/payment`, cash(84)), 201);
    const r = ok(await s.cashier.post(`/orders/${o._id}/print`));
    assert.equal(r.job.status, 'printed', r.job.error);
    const text = await eventually(() => Buffer.concat(chunks).toString('latin1').includes('84.00') && Buffer.concat(chunks).toString('latin1'));
    assert.ok(text.includes('Lassi') && text.startsWith('\x1b@'));
    printer.close();
    ok(await conf(1));
    assert.equal(ok(await s.cashier.post(`/orders/${o._id}/print`)).job.status, 'failed');
    assert.equal((await ctx.owner.put('/settings', { printers: [{ name: 'X', connection: 'network', host: '8.8.8.8', purpose: 'receipt' }] })).status, 400);
    ok(await ctx.owner.put('/settings', { printers: [] }));
  });
  test('the bridge collects jobs with its own key', async () => {
    ok(await ctx.owner.put('/settings', { printers: [{ name: 'Kitchen', connection: 'bridge', host: '192.168.1.50', purpose: 'kot' }], kot: { autoPrint: true } }));
    const { token } = ok(await ctx.owner.post('/print/bridge/token'));
    await order(s.cashier, { type: 'takeaway', items: [{ menuItem: s.tikka._id, quantity: 1 }] });
    assert.equal((await client().get('/print/bridge/jobs')).status, 401);
    const jobs = await eventually(async () => { const j = ok(await client().get('/print/bridge/jobs', { 'x-bridge-token': token })); return j.length && j; });
    assert.ok(jobs[0].payload);
    ok(await client().post(`/print/bridge/jobs/${jobs[0].id}`, { ok: true }, { 'x-bridge-token': token }));
    ok(await ctx.owner.put('/settings', { printers: [], kot: { autoPrint: false } }));
  });
});

describe('Menu, tables and staff', () => {
  test('bulk upload checks every row before saving', async () => {
    const up = (csv, q = '') => { const f = new FormData(); f.append('file', new Blob([csv], { type: 'text/csv' }), 'menu.csv'); return ctx.owner.post(`/menu/bulk${q}`, f); };
    const head = (await ctx.owner.get('/menu/bulk/template')).body;
    assert.ok(String(head).toLowerCase().includes('name'));
    const good = 'name,category,price,veg\nDal Fry,Main Course,180,yes\nJeera Rice,Rice,120,yes\n';
    const dry = ok(await up(good, '?dryRun=true'));
    assert.equal(ok(await ctx.owner.get('/menu?q=Dal')).length, 0, JSON.stringify(dry));
    ok(await up(good));
    assert.equal(ok(await ctx.owner.get('/menu?q=Dal')).length, 1);
    const bad = await up('name,category,price\n,Rice,-5\n');
    assert.ok(bad.status === 400 || bad.body.errors?.length, JSON.stringify(bad.body));
  });
  test('combo prices tax by its parts and uses their stock', async () => {
    const c = ok(await ctx.owner.post('/menu', { name: 'Lunch Combo', category: 'main_course', price: 300, isCombo: true, comboItems: [{ menuItem: s.tikka._id, quantity: 1 }, { menuItem: s.lassi._id, quantity: 1 }] }), 201);
    const before_ = await stockOf(s.paneer._id);
    const o = await order(s.cashier, { type: 'takeaway', items: [{ menuItem: c._id, quantity: 1 }] });
    assert.equal(o.total, 315);
    assert.equal(await stockOf(s.paneer._id), Math.round((before_ - 0.2) * 1000) / 1000);
  });
  test('happy hour changes the price the server charges', async () => {
    const m = ok(await ctx.owner.post('/menu', { name: 'Mojito', category: 'beverages', price: 200, happyHour: { enabled: true, percentOff: 50, days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' } }), 201);
    assert.equal((await order(s.cashier, { type: 'takeaway', items: [{ menuItem: m._id, quantity: 1 }] })).subtotal, 100);
  });
  test('an item marked unavailable cannot be ordered', async () => {
    ok(await ctx.owner.patch(`/menu/${s.lassi._id}/availability`, { available: false }));
    assert.equal((await s.cashier.post('/orders', { type: 'takeaway', items: [{ menuItem: s.lassi._id, quantity: 1 }] })).status, 409);
    ok(await ctx.owner.patch(`/menu/${s.lassi._id}/availability`, { available: true }));
  });
  test('bookings do not overlap, and seating works', async () => {
    const at = new Date(Date.now() + 3 * 3600e3).toISOString();
    const b = ok(await s.waiter.post('/tables/reservations', { table: s.tables[3]._id, name: 'Mehta', phone: '9876500003', partySize: 4, startAt: at }), 201);
    assert.equal((await s.waiter.post('/tables/reservations', { table: s.tables[3]._id, name: 'Rao', partySize: 2, startAt: at })).status, 409);
    ok(await s.waiter.put(`/tables/reservations/${b._id}`, { status: 'cancelled' }));
    ok(await s.waiter.post('/tables/reservations', { table: s.tables[3]._id, name: 'Rao', partySize: 2, startAt: at }), 201);
  });
  test('joined tables free up together', async () => {
    const [a, b] = s.tables;
    ok(await s.waiter.post(`/tables/${a._id}/join`, { tableIds: [b._id] }));
    assert.equal((await s.waiter.post('/orders', { type: 'dine_in', tableId: b._id, items: [{ menuItem: s.lassi._id, quantity: 1 }] })).status, 409);
    const o = await order(s.waiter, { type: 'dine_in', tableId: a._id, items: [{ menuItem: s.lassi._id, quantity: 1 }] });
    ok(await s.waiter.post(`/orders/${o._id}/serve`));
    ok(await s.waiter.post(`/orders/${o._id}/payment`, cash(84)), 201);
    assert.equal((await table(b._id)).status, 'available');
  });
  test('shifts', async () => {
    const sh = ok(await ctx.owner.post('/users/shifts', { name: 'Morning', start: '09:00', end: '17:00' }), 201);
    ok(await ctx.owner.post('/users/shift-assignments', { user: s.waiter.id, shift: sh._id, dates: ['2026-12-28', '2026-12-29'] }), 201);
    assert.equal(ok(await ctx.owner.get('/users/shift-assignments?from=2026-12-28&to=2026-12-31')).length, 2);
  });
});

describe('customer discount and currency', () => {
  test('only a manager sets a standing discount; staff can then give it, and it leaves with the guest', async () => {
    const guest = ok(await s.cashier.post('/customers', { name: 'Leela', phone: '9876511111' }), 201);
    assert.equal((await s.cashier.put(`/customers/${guest._id}`, { discountPercent: 50 })).status, 403);
    assert.equal((await s.cashier.post('/customers', { name: 'X', phone: '9876511112', discountPercent: 50 })).status, 403);
    ok(await s.manager.put(`/customers/${guest._id}`, { discountPercent: 20 }));
    ok(await s.cashier.put(`/customers/${guest._id}`, { name: 'Leela Rao', discountPercent: 20 })); // unchanged, so allowed
    const o = await order(s.cashier, { type: 'takeaway', customerId: guest._id, items: [{ menuItem: s.lassi._id, quantity: 5 }] });
    const given = ok(await s.cashier.put(`/orders/${o._id}/customer-discount`));
    assert.deepEqual([given.billDiscountAmount, given.total], [80, 336]); // 400 less 20%, plus 5% GST
    const without = ok(await s.cashier.patch(`/orders/${o._id}`, { removeCustomer: true }));
    assert.deepEqual([without.billDiscountAmount, without.total], [0, 420]);
    assert.equal((await s.cashier.put(`/orders/${o._id}/customer-discount`)).status, 400);
  });
  test('the currency is fixed once a payment exists', async () => {
    assert.equal((await ctx.owner.put('/settings/restaurant', { currency: 'USD' })).status, 409);
    assert.equal((await ctx.owner.put('/settings/restaurant', { currency: 'XXX' })).status, 400);
    ok(await ctx.owner.put('/settings/restaurant', { currency: 'INR' }));
    const { Restaurant, Payment } = require('../models');
    const { clearSettings } = require('../services/settings');
    const { restaurant } = await Payment.findOne().lean();
    await Restaurant.updateOne({ _id: restaurant }, { currency: 'USD' });
    clearSettings();
    const o = await order(s.cashier, { type: 'takeaway', items: [{ menuItem: s.lassi._id, quantity: 1 }] });
    const over = await s.cashier.post(`/orders/${o._id}/payment`, { idempotencyKey: key(), payments: [{ method: 'card', amount: 100 }] });
    assert.equal(over.body.message, 'Only $84.00 is due on this bill');
    const bill = ok(await s.cashier.get(`/orders/${o._id}/receipt`));
    assert.equal(bill.currency.symbol, '$');
    assert.equal(bill.upiLink, null);
    const { receiptDoc } = require('../services/printing/documents');
    assert.match(receiptDoc(bill, 80).toString('latin1'), /TOTAL +\$84\.00/);
    await Restaurant.updateOne({ _id: restaurant }, { currency: 'INR' });
    clearSettings();
  });
});
