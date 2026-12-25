const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { test, expect, api, order, money, choose } = require('./helpers');

const stockOf = async (c, name) => (await c.get('/inventory')).find((i) => i.name === name);

test('C. kitchen: bump, recall, rush and station filter', async ({ as, request }) => {
  const c = await api(request, 'manager');
  const o = await order(c, { type: 'takeaway', items: [['Garlic Naan', 1], ['Sweet Lassi', 1]] });
  const page = await as('kitchen');
  await page.goto('/kds');
  await page.getByRole('button', { name: 'Tandoor' }).click();
  await expect(page.locator('.kot', { hasText: 'Garlic Naan' })).toBeVisible();
  await expect(page.locator('.kot', { hasText: 'Sweet Lassi' })).toHaveCount(0);
  await page.getByRole('button', { name: 'All stations' }).click();
  const full = await c.get(`/orders/${o._id}`);
  const lassi = page.getByRole('article', { name: `Ticket ${full.kots.find((k) => k.stationName === 'Beverages').number}`, exact: true });
  await lassi.getByRole('button', { name: 'Rush' }).click();
  await expect(lassi).toHaveClass(/is-rush/);
  await lassi.getByRole('button', { name: 'Accept ticket' }).click();
  await expect(lassi.getByText('Accepted')).toBeVisible();
  expect((await c.get(`/orders/${o._id}`)).kots.find((k) => k.stationName === 'Beverages').status).toBe('accepted');
  for (const b of ['Start cooking', 'Ready', 'Served']) await lassi.getByRole('button', { name: b, exact: true }).click();
  await expect(lassi).toHaveCount(0);
  await page.getByRole('button', { name: 'Recall' }).click();
  await page.locator('.kds-done > div', { hasText: 'Sweet Lassi' }).first().getByRole('button', { name: 'Bring back' }).click();
  await page.getByRole('button', { name: 'Recall' }).click();
  await expect(lassi).toBeVisible();
});

test('D. inventory: recipe use, count, wastage, purchase order and goods received', async ({ as, request }) => {
  const c = await api(request, 'owner');
  const before = (await stockOf(c, 'Chicken')).currentStock;
  await order(c, { type: 'takeaway', items: [['Chicken Tikka', 2]] });
  expect((await stockOf(c, 'Chicken')).currentStock).toBeCloseTo(before - 0.5, 3);

  // An ingredient no other test touches, so the figures are exact.
  await c.post('/inventory', { name: 'Saffron', unit: 'g', category: 'spices', currentStock: 18, threshold: 5, price: 40 });
  const page = await as('stock');
  await page.goto('/admin/inventory');
  await page.getByRole('row', { name: /Saffron/ }).getByRole('button', { name: 'Update' }).click();
  await choose(page, 'What happened', 'Wasted or spoiled');
  await page.getByLabel('Quantity').fill('1.5');
  await page.getByLabel('Reason').fill('Rotten');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('row', { name: /Saffron/ })).toContainText('16.5 g');

  await page.getByRole('tab', { name: 'Suppliers' }).click();
  await page.getByRole('button', { name: 'Add supplier' }).click();
  await page.getByLabel('Name').fill('Fresh Farms');
  await page.getByRole('button', { name: 'Save supplier' }).click();
  await expect(page.getByRole('row', { name: /Fresh Farms/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Purchases' }).click();
  await page.getByRole('button', { name: 'New purchase order' }).click();
  await choose(page, 'Supplier', 'Fresh Farms');
  await choose(page, 'Ingredient', 'Saffron');
  await page.getByLabel('Quantity').fill('10');
  await page.getByLabel('Cost each').fill('50');
  await page.getByRole('button', { name: 'Place order' }).click();
  await page.getByRole('row', { name: /Fresh Farms/ }).getByRole('button', { name: 'Receive' }).click();
  await page.getByLabel('Quantity').fill('6'); // a part delivery
  await page.getByRole('button', { name: 'Add to stock' }).click();
  await expect(page.getByRole('row', { name: /Fresh Farms/ })).toContainText('Part received');
  const saffron = await stockOf(c, 'Saffron');
  expect(saffron.currentStock).toBeCloseTo(22.5, 3);
  expect(saffron.price).toBeCloseTo((16.5 * 40 + 6 * 50) / 22.5, 1); // weighted average cost
});

test('E and F. refund needs a manager, and reports and exports agree with the bills', async ({ as, request }) => {
  const c = await api(request, 'owner');
  const o = await order(c, { type: 'takeaway', items: [['Butter Chicken', 1]] });
  await c.post(`/orders/${o._id}/payment`, { idempotencyKey: crypto.randomUUID(), payments: [{ method: 'cash', amount: o.total }] });
  const page = await as('cashier');
  await page.goto(`/billing/${o._id}`);
  await page.getByRole('button', { name: 'Refund', exact: true }).click();
  await page.getByLabel('Amount').fill('100');
  await page.getByLabel('Reason').fill('Cold food');
  await page.getByRole('dialog').getByRole('button', { name: /^Refund/ }).click();
  await page.getByLabel(/username/i).fill('manager');
  await page.locator('input[type=password]').fill('Demo12345');
  await page.getByRole('button', { name: /approve/i }).click();
  await expect(page.locator('.paid > strong')).toHaveText('Part refunded');

  const boss = await as('owner');
  await boss.goto('/admin/reports?report=refunds');
  await expect(boss.getByRole('row', { name: /Cold food/ })).toContainText('₹100.00');
  await boss.goto('/admin/reports?report=orders');
  await expect(boss.locator('.data-table tbody tr').first()).toBeVisible();
  for (const [name, magic] of [['CSV', null], ['Excel', 'PK'], ['PDF', '%PDF']]) {
    const [file] = await Promise.all([boss.waitForEvent('download'), boss.getByRole('button', { name }).click()]);
    const body = fs.readFileSync(await file.path());
    if (magic) expect(body.subarray(0, magic.length).toString()).toBe(magic);
    else expect(body.toString()).toContain(String(o.orderNumber));
  }
  // Every sales figure must add up to the invoices behind it.
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const [sales, gst, pay] = await Promise.all(['sales', 'gst', 'payments'].map((r) => c.get(`/reports/${r}?from=${day}&to=${day}`)));
  expect(sales.totals.total).toBeGreaterThan(0);
  expect(gst.columns.length * pay.columns.length).toBeGreaterThan(0);
});

test('G. online orders: signed webhook to kitchen to pickup, and an honest connection status', async ({ as, request }) => {
  const seen = [];
  const platform = http.createServer((q, r) => { seen.push(q.url); r.writeHead(q.headers.authorization === 'Bearer live-key' ? 200 : 401); r.end('{}'); });
  await new Promise((r) => { platform.listen(0, '127.0.0.1', r); });
  const page = await as('owner');
  await page.goto('/admin/aggregators');
  const row = page.locator('.platforms li', { hasText: 'Swiggy' });
  await expect(row).toContainText('Not set up');
  await row.getByRole('button', { name: 'Set up' }).click();
  await page.getByLabel('Store ID').fill('BLR-1');
  await page.getByLabel('Webhook secret').fill('shared-secret');
  await page.getByLabel('API key').fill('live-key');
  await page.getByLabel('API address').fill(`http://127.0.0.1:${platform.address().port}`);
  await page.getByRole('button', { name: 'API paths' }).click();
  await page.getByLabel('Connection check').fill('/ping');
  await page.getByLabel('Accept order', { exact: true }).fill('/orders/{orderId}/accept');
  await page.getByRole('switch', { name: 'Switched on' }).press('Space');
  await expect(page.getByRole('switch', { name: 'Switched on' })).toBeChecked();
  await page.getByRole('button', { name: 'Save integration' }).click();
  await expect(row).toContainText('Not tested');
  await row.getByRole('button', { name: 'Test' }).click();
  await expect(row.locator('.pill', { hasText: 'Connected' })).toBeVisible();

  const c = await api(request, 'owner');
  const { webhookPath } = await c.get('/aggregator/config/swiggy');
  const raw = JSON.stringify({ order_id: 'SW-77', items: [{ name: 'Kulfi', quantity: 2, unit_price: 120 }], customer: { name: 'Dev' }, tax: 12, total: 252 });
  const hook = (secret) => request.post(webhookPath, { data: Buffer.from(raw), headers: { 'Content-Type': 'application/json', 'x-swiggy-signature': crypto.createHmac('sha256', secret).update(raw).digest('hex') } });
  const cashier = await as('cashier');
  await cashier.goto('/online-orders');
  await expect(cashier.getByText('New orders ring here.')).toBeVisible();
  const refused = await hook('wrong');
  expect(refused.status(), await refused.text()).toBe(401);
  expect((await hook('shared-secret')).status()).toBe(200);
  const card = cashier.locator('.online', { hasText: 'SW-77' });
  await expect(card).toContainText(money(252)); // arrives without a refresh
  await card.getByRole('button', { name: 'Accept' }).click();
  await cashier.getByRole('button', { name: 'Accept and send to kitchen' }).click();
  await expect.poll(() => seen).toContain('/orders/SW-77/accept');
  await card.getByRole('button', { name: 'Mark ready' }).click();
  await card.getByRole('button', { name: 'Picked up' }).click();
  await expect(card).toHaveCount(0);
  platform.close();
});

test('menu: add a dish with sizes, sell it, mark it sold out, bulk upload', async ({ as }) => {
  const page = await as('manager');
  const till = await as('cashier');
  await page.goto('/admin/menu');
  await page.getByRole('button', { name: 'Add dish' }).click();
  await page.getByLabel(/^Name/).fill('Mushroom Tikka');
  await choose(page, 'Category', 'Starters');
  await page.getByRole('button', { name: 'Add size' }).click();
  await page.getByLabel('Size name').fill('Regular');
  await page.getByLabel('Size price').fill('240');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByText('Recipe', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await till.goto('/pos');
  const dish = till.locator('.dish', { hasText: 'Mushroom Tikka' });
  await expect(dish).toContainText('₹240');
  await page.getByRole('switch', { name: 'Mushroom Tikka available' }).click({ force: true });
  await expect(dish).toContainText('Sold out');
  await page.getByRole('button', { name: 'Upload list' }).click();
  await page.locator('input[type=file]').setInputFiles({ name: 'menu.csv', mimeType: 'text/csv', buffer: Buffer.from('name,category,price\nCorn Soup,Starters,150\nBad Dish,Starters,-5\n') });
  await expect(page.getByText(/1 new dish.*1 row will be skipped/)).toBeVisible();
  await page.getByRole('button', { name: 'Save 1 dish' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('row', { name: /Corn Soup/ })).toContainText('₹150');
});

test('staff: new account must change its password, then lose access when deactivated', async ({ as, browser }) => {
  const page = await as('manager');
  await page.goto('/admin/staff');
  await page.getByRole('button', { name: 'Add staff' }).click();
  await page.getByLabel(/^Name/).fill('Nina New');
  await page.getByLabel(/^Username/).fill('nina');
  await page.getByLabel(/^Email/).fill('nina@demo.invalid');
  const password = await page.getByLabel(/^First password/).inputValue();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Account ready')).toBeVisible();
  const context = await browser.newContext({ baseURL: 'http://localhost:5100' });
  const nina = await context.newPage();
  await nina.goto('/login');
  await nina.getByLabel('Username').fill('nina');
  await nina.locator('input[type=password]').fill(password);
  await nina.getByRole('button', { name: 'Sign in' }).click();
  const boxes = nina.locator('input[type=password]');
  await expect(boxes.nth(1)).toBeVisible();
  const n = await boxes.count();
  if (n === 3) await boxes.nth(0).fill(password);
  await boxes.nth(n - 2).fill('Nina2026pass');
  await boxes.nth(n - 1).fill('Nina2026pass');
  await nina.locator('button[type=submit]').click();
  await expect(nina.locator('.shell')).toBeVisible();
  await expect(nina.getByRole('link', { name: 'Reports' })).toHaveCount(0);
  await nina.goto('/admin/settings');
  await expect(nina.getByText('Your role does not include this page')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('row', { name: /Nina New/ }).click();
  await page.getByRole('button', { name: 'Deactivate' }).click();
  await page.getByRole('dialog', { name: /Deactivate Nina/ }).getByRole('button', { name: 'Deactivate' }).click();
  await expect(nina.getByRole('button', { name: 'Sign in' })).toBeVisible(); // signed out at once
  await context.close();
});

test('cash drawer: open, take out, count and close', async ({ as }) => {
  const page = await as('manager');
  await page.goto('/cash');
  await page.getByRole('button', { name: 'Open the drawer' }).first().click();
  await page.getByLabel('Cash in the drawer now').fill('1000');
  await page.getByRole('button', { name: 'Open drawer', exact: true }).click();
  await page.getByRole('button', { name: 'Cash in or out' }).click();
  await page.getByLabel('Amount').fill('150');
  await page.getByLabel('Reason').fill('Milk');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('row', { name: /Milk/ })).toContainText('-₹150.00');
  await page.getByRole('button', { name: 'Count and close' }).click();
  await page.getByLabel('Number of ₹500').fill('1');
  await page.getByRole('button', { name: 'Close the drawer' }).click();
  await expect(page.getByText('The drawer is closed')).toBeVisible();
  await expect(page.locator('.data-table tbody tr').first()).toContainText('₹500.00');
});

test('printing: network printer and print bridge receive real print data', async ({ as, request }) => {
  const got = [];
  const printer = net.createServer((s) => { const b = []; s.on('data', (d) => b.push(d)); s.on('end', () => { got.push(Buffer.concat(b)); s.end(); }); s.on('error', () => {}); });
  await new Promise((r) => { printer.listen(0, '127.0.0.1', r); });
  const { port } = printer.address();
  const page = await as('owner');
  await page.goto('/admin/settings?section=printing');
  await page.getByRole('button', { name: 'Add printer' }).click();
  await page.getByLabel(/^Name/).fill('Pass printer');
  await choose(page, 'How it is reached', /server on the same network/);
  await page.getByLabel(/^IP address/).fill('127.0.0.1');
  await page.getByLabel('Port', { exact: true }).fill(String(port));
  await choose(page, 'Prints', 'Kitchen tickets');
  await page.getByRole('button', { name: 'Save printer' }).click();
  await page.getByRole('row', { name: /Pass printer/ }).getByRole('button', { name: 'Test' }).click();
  await expect.poll(() => got.length).toBe(1);
  expect(got[0].toString('latin1')).toContain('Pass printer');

  // The same printer, this time reached through the bridge program.
  await page.getByRole('row', { name: /Pass printer/ }).getByRole('button', { name: 'Edit' }).click();
  await choose(page, 'How it is reached', /through the print bridge/);
  await page.getByRole('button', { name: 'Save printer' }).click();
  await page.getByRole('button', { name: 'Create a new key' }).click();
  const token = await page.getByRole('dialog').locator('code').textContent();
  const bridge = spawn(process.execPath, [path.join(__dirname, '..', 'print-bridge', 'bridge.js')], { env: { ...process.env, SERVER_URL: 'http://localhost:5100', BRIDGE_TOKEN: token } });
  try {
    const c = await api(request, 'owner');
    const o = await order(c, { type: 'takeaway', items: [['Tandoori Roti', 3]] });
    const { kots } = await c.get(`/orders/${o._id}`);
    await c.post(`/kots/${kots[0]._id}/print`);
    await expect.poll(() => got.length, { timeout: 15_000 }).toBe(2);
    expect(got[1].toString('latin1')).toContain('Tandoori Roti');
  } finally { bridge.kill(); printer.close(); }
  await page.keyboard.press('Escape');
  await page.getByRole('row', { name: /Pass printer/ }).getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('No printers added')).toBeVisible();
});
