const { test, expect, api, order, money, choose } = require('./helpers');

test('A. dine-in: waiter, kitchen and cashier work together without refreshing', async ({ as, request }) => {
  const [waiter, kitchen, cashier] = await Promise.all([as('waiter'), as('kitchen'), as('cashier')]);
  await kitchen.goto('/kds');
  await expect(kitchen.getByRole('heading', { name: /^New/ })).toBeVisible();

  await waiter.goto('/tables');
  await waiter.getByRole('button', { name: /^Table 3,/ }).click();
  await waiter.getByRole('button', { name: 'Take an order' }).click();
  await waiter.getByRole('button', { name: /^.*Paneer Butter Masala/ }).click();
  await waiter.getByRole('dialog').getByRole('button', { name: 'Medium' }).click();
  await waiter.getByRole('dialog').getByRole('button', { name: /Extra butter/ }).click();
  await waiter.getByLabel('Note for the kitchen').fill('No onion');
  await waiter.getByRole('dialog').getByRole('button', { name: /^Add/ }).click();
  await waiter.getByRole('button', { name: /Butter Naan/ }).click();
  await waiter.getByRole('button', { name: 'One more Butter Naan' }).click();
  await expect(waiter.locator('.ticket-sum strong')).toHaveText(money(483)); // (320 + 20 + 120) + 5% GST
  await waiter.getByRole('button', { name: 'Send to kitchen' }).click();
  await expect(waiter).toHaveURL(/\/tables/);
  await expect(waiter.getByRole('button', { name: /^Table 3,.*Occupied/ })).toBeVisible();

  // Two stations, so two tickets, and both appear on their own.
  const curry = kitchen.locator('.kot', { hasText: 'Paneer Butter Masala' }).filter({ hasText: 'T3' });
  const bread = kitchen.locator('.kot', { hasText: 'Butter Naan' }).filter({ hasText: 'T3' });
  await expect(curry).toContainText('No onion');
  await expect(curry).toContainText('Medium');
  await curry.getByRole('button', { name: 'Start cooking' }).click();
  await curry.getByRole('button', { name: 'Ready' }).click();
  await bread.getByRole('button', { name: 'Start cooking' }).click();
  await bread.getByRole('button', { name: /2.*Butter Naan/ }).click(); // completing the only item finishes the ticket
  await expect(kitchen.getByRole('region', { name: 'Ready to serve' }).locator('.kot', { hasText: 'T3' })).toHaveCount(2);
  await expect(waiter.getByRole('button', { name: /^Table 3,.*Food ready/ })).toBeVisible();

  // The guests want more: a second kitchen ticket on the same bill.
  await waiter.getByRole('button', { name: /^Table 3,/ }).click();
  await waiter.getByRole('button', { name: 'Add items' }).click();
  await waiter.getByRole('button', { name: /Masala Chai/ }).click();
  await waiter.getByRole('button', { name: 'Send to kitchen' }).click();
  await expect(kitchen.locator('.kot', { hasText: 'Masala Chai' }).filter({ hasText: 'T3' })).toContainText('add-on');

  await cashier.goto('/billing');
  await cashier.locator('.bill-list li button', { hasText: 'Table 3' }).click();
  // 25% is above the cashier's limit, so a manager signs it off.
  await cashier.getByRole('button', { name: 'Discount', exact: true }).click();
  await cashier.getByLabel('Percent off').fill('25');
  await cashier.getByLabel('Reason').fill('Long wait');
  await cashier.getByRole('button', { name: 'Apply discount' }).click();
  await cashier.getByLabel(/username/i).fill('manager');
  await cashier.locator('input[type=password]').fill('Demo12345');
  await cashier.getByRole('button', { name: /approve/i }).click();
  await expect(cashier.locator('.pay-due strong')).toHaveText(money(394)); // 500 - 125 = 375, GST 18.75, rounded

  await cashier.getByText('Split the payment').click();
  await cashier.getByLabel('Amount by Cash').fill('200');
  await cashier.getByRole('button', { name: 'Add part' }).click();
  await cashier.getByRole('radio', { name: 'UPI' }).click();
  await cashier.getByLabel(/UPI reference/).fill('UTR123');
  await cashier.getByRole('button', { name: /^Confirm/ }).click();
  await expect(cashier.locator('.paid')).toContainText(/INV\/MAIN\/\d\d-\d\d\/\d{5}/);
  // The tea is still on its way, so the table stays in use until it is served.
  await expect(waiter.getByRole('button', { name: /^Table 3,.*Occupied/ })).toBeVisible();
  const tea = kitchen.locator('.kot', { hasText: 'Masala Chai' }).filter({ hasText: 'T3' });
  for (const b of ['Start cooking', 'Ready']) await tea.getByRole('button', { name: b, exact: true }).click();
  for (const t of [tea, curry, bread]) await t.getByRole('button', { name: 'Served', exact: true }).click();
  await expect(waiter.getByRole('button', { name: /^Table 3,.*Free/ })).toBeVisible();

  const owner = await api(request, 'owner');
  const id = cashier.url().split('/').pop();
  const o = await owner.get(`/orders/${id}`);
  expect(o.paymentStatus).toBe('paid');
  expect(o.payments.map((p) => [p.method, p.amount])).toEqual([['cash', 200], ['upi', 194]]);
});

test('B. takeaway: one screen from order to receipt, with change', async ({ as }) => {
  const page = await as('cashier');
  await page.goto('/pos');
  await page.getByText('Takeaway', { exact: true }).click();
  await page.getByRole('button', { name: 'Customer' }).click();
  await page.getByLabel('Mobile number').fill('9811122233');
  await page.getByLabel('Name', { exact: true }).fill('Ritu Shah');
  await page.getByRole('button', { name: 'Use this name' }).click();
  await page.getByRole('button', { name: /Veg Biryani/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Half/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Add/ }).click();
  await page.getByRole('button', { name: 'Send and bill' }).click();
  await expect(page.locator('.pay-due strong')).toHaveText(money(168));
  await page.getByLabel('Cash received').fill('500');
  await expect(page.locator('.pay-change')).toContainText(money(332));
  await page.getByRole('button', { name: /^Take ₹168/ }).click();
  await expect(page.locator('.paid')).toContainText('INV/MAIN/');
  await page.goto('/customers');
  await expect(page.getByRole('row', { name: /Ritu Shah.*1.*₹168/ })).toBeVisible();
});

test('hold, resume, transfer, split, merge and cancel', async ({ as, request }) => {
  const page = await as('manager');
  const client = await api(request, 'manager');
  await page.goto('/pos?table=');
  await choose(page, 'Table', /^Table 5/);
  await page.getByLabel('Search the menu').fill('kulfi');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press('F2');
  await expect(page).toHaveURL(/tables/);
  await page.goto('/pos');
  await page.getByRole('button', { name: /^Held/ }).click();
  await page.locator('.rule', { hasText: 'Table 5' }).getByRole('button', { name: 'Resume and send' }).click();
  const five = async () => (await client.get('/tables')).find((t) => t.number === 5);
  await expect.poll(async () => (await five()).orders.length).toBe(1);

  await page.goto(`/orders/${(await five()).orders[0]._id}`);
  const more = page.getByRole('button', { name: 'More actions' });
  await more.click();
  await page.getByRole('menuitem', { name: 'Move to another table' }).click();
  await choose(page, 'New table', /^Table 6/);
  await page.getByRole('button', { name: 'Move the order' }).click();
  await expect(page.locator('.ov-head')).toContainText('Table 6');
  await expect.poll(async () => (await five()).status).toBe('available');

  await order(client, { table: 6, items: [['Dal Makhani', 2], ['Jeera Rice', 1]] });
  await page.goto('/billing');
  const bill = page.locator('.bill-list li button', { hasText: 'Table 6' });
  await expect(bill).toHaveCount(2);
  await bill.first().click(); // newest bill
  await expect(page.locator('.ov-lines')).toContainText('Dal Makhani');
  await more.click();
  await page.getByRole('menuitem', { name: 'Split bill' }).click();
  await page.getByLabel('Move Dal Makhani').fill('1');
  await page.getByRole('button', { name: 'Move to a new bill' }).click();
  await expect(bill).toHaveCount(3);
  await expect(page.locator('.bill-foot .totals-main')).toContainText(money(441)); // 260 + 160 + 5%
  await more.click();
  await page.getByRole('menuitem', { name: 'Merge bills' }).click();
  for (const box of await page.getByRole('dialog').getByRole('checkbox', { name: /Table 6/ }).all()) await box.check();
  await page.getByRole('dialog').getByRole('button', { name: 'Merge bills' }).click();
  await expect(bill).toHaveCount(1);
  await expect(page.locator('.bill-foot .totals-main')).toContainText(money(830)); // 520 + 160 + 110 = 790, +5% = 829.50

  await more.click();
  await page.getByRole('menuitem', { name: 'Cancel order' }).click();
  await page.getByLabel('Reason').fill('Guests left');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel order' }).click();
  await expect.poll(async () => (await client.get('/tables')).find((t) => t.number === 6).status).toBe('available');
});

test('reservations, joined tables and cleaning', async ({ as }) => {
  const page = await as('manager');
  await page.goto('/reservations');
  await page.getByRole('button', { name: 'Next day' }).click();
  await page.getByRole('button', { name: 'New booking' }).click();
  await page.getByLabel(/^Guest name/).fill('Mehta family');
  await page.getByLabel('Phone').fill('9833344455');
  await page.getByRole('button', { name: 'Save booking' }).click();
  await expect(page.getByRole('row', { name: /Mehta family/ })).toContainText('Booked');
  await page.goto('/tables');
  await page.getByRole('tab', { name: 'Terrace' }).click();
  await page.getByRole('button', { name: /^Table 11,/ }).click();
  await page.getByRole('button', { name: 'Join tables' }).click();
  await page.getByRole('checkbox', { name: '12' }).check();
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(page.locator('.tbl', { hasText: 'Joined' })).toHaveCount(1);
  await page.getByRole('button', { name: /^Table 11,/ }).click();
  await page.getByRole('button', { name: 'Separate tables' }).click();
  await page.getByRole('button', { name: 'Needs cleaning' }).click();
  await expect(page.getByRole('button', { name: /^Table 11,.*Cleaning/ })).toBeVisible();
});

test('the tables page waits when the floor list arrives last', async ({ as }) => {
  const page = await as('waiter');
  await page.route('**/api/tables/floors', async (route) => { await new Promise((done) => { setTimeout(done, 1200); }); await route.continue(); });
  const tables = page.waitForResponse((r) => r.url().endsWith('/api/tables'));
  await page.goto('/tables');
  await tables;
  await expect(page.getByRole('tab', { name: 'Terrace' })).toBeVisible();
  await expect(page.getByText('This page stopped working')).toHaveCount(0);
});

test('after midnight, the till still shows the evening until the business day ends', async ({ as }) => {
  const page = await as('cashier');
  await page.route('**/api/settings', async (route) => { const r = await route.fetch(); const s = await r.json(); await route.fulfill({ response: r, json: { ...s, day: { ...s.day, startHour: 5 } } }); });
  const paidOn = async (clock) => {
    await page.clock.setFixedTime(new Date(clock));
    await page.goto('/billing');
    const asked = page.waitForRequest((r) => r.url().includes('/api/orders?') && r.url().includes('from='));
    await page.getByText('Paid', { exact: true }).click();
    return new URL((await asked).url()).searchParams.get('from');
  };
  expect(await paidOn('2026-12-25T01:30:00+05:30')).toBe('2026-12-24');
  expect(await paidOn('2026-12-25T05:30:00+05:30')).toBe('2026-12-25');
});

test('a bill can be previewed without printing, and a table keeps its section', async ({ as, request }) => {
  const c = await api(request, 'manager');
  const dish = (await c.get('/menu')).find((m) => m.name === 'Kulfi');
  const o = await c.post('/orders', { type: 'takeaway', items: [{ menuItem: dish._id, quantity: 2 }] });
  const page = await as('manager');
  await page.goto(`/billing/${o._id}`);
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Preview bill' }).click();
  const bill = page.frameLocator('iframe[title^="Preview of the bill"]');
  await expect(bill.getByText('Kulfi')).toBeVisible();
  await expect(bill.getByText('CGST 2.5%')).toBeVisible();
  expect((await c.get(`/orders/${o._id}`)).billPrints || 0).toBe(0);
  await page.keyboard.press('Escape');

  await page.goto('/tables');
  await page.getByRole('tab', { name: 'Terrace' }).click();
  await page.getByRole('button', { name: /^Table 9,/ }).click();
  await page.getByRole('button', { name: 'Edit table' }).click();
  await page.getByLabel('Section').fill('Garden side');
  await page.getByRole('button', { name: 'Save table' }).click();
  await page.getByRole('button', { name: /^Table 9,/ }).click();
  await expect(page.getByText('section Garden side')).toBeVisible();
});

test('a manager gives a guest a standing discount, and the cashier applies it in one tap', async ({ as, request }) => {
  const c = await api(request, 'manager');
  const dish = (await c.get('/menu')).find((m) => m.name === 'Kulfi');
  const manager = await as('manager');
  await manager.goto('/customers');
  await manager.getByRole('button', { name: 'Add customer' }).click();
  const form = manager.getByRole('dialog');
  await form.getByLabel('Name').fill('Farah Khan');
  await form.getByLabel('Mobile number').fill('9833344455');
  await form.getByLabel('Discount on every bill').fill('10');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(manager.getByRole('row', { name: /Farah Khan/ })).toBeVisible();

  const o = await c.post('/orders', { type: 'takeaway', customerPhone: '9833344455', customerName: 'Farah Khan', items: [{ menuItem: dish._id, quantity: 10 }] });
  const cashier = await as('cashier');
  await cashier.goto(`/billing/${o._id}`);
  await cashier.getByRole('button', { name: 'Give 10% customer discount' }).click();
  await expect(cashier.locator('.pay-due strong')).toHaveText(money(Math.round(dish.price * 10 * 0.9 * 1.05)));
  await cashier.goto('/customers');
  await cashier.getByRole('button', { name: 'Add customer' }).click();
  await expect(cashier.getByLabel('Discount on every bill')).toHaveCount(0);

  await manager.goto('/dashboard');
  await manager.getByRole('link', { name: 'Cancelled', exact: true }).click();
  await expect(manager).toHaveURL(/orders\?.*status=cancelled/);
  await expect(manager.getByRole('textbox', { name: 'Status' })).toHaveValue('Cancelled');
});
