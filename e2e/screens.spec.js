const AxeBuilder = require('@axe-core/playwright').default;
const { test, expect } = require('./helpers');

const PAGES = ['/dashboard', '/pos', '/tables', '/reservations', '/orders', '/billing', '/online-orders', '/cash', '/kds', '/kitchen', '/admin/menu', '/admin/inventory', '/customers', '/admin/staff', '/admin/reports', '/admin/aggregators', '/admin/audit', ...['restaurant', 'tax', 'payments', 'service', 'stations', 'printing', 'hours', 'branches', 'restaurants'].map((s) => `/admin/settings?section=${s}`), '/profile', '/notifications'];

for (const [name, viewport] of [['desktop', { width: 1440, height: 900 }], ['tablet', { width: 820, height: 1180 }], ['phone', { width: 360, height: 760 }]]) {
  test(`every page fits and loads cleanly on a ${name}`, async ({ as }) => {
    test.setTimeout(90_000);
    const page = await as('owner', { viewport });
    const bad = [];
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) bad.push(`${page.url()} ${m.text().slice(0, 200)}`); });
    for (const url of PAGES) {
      await page.goto(url);
      await page.waitForLoadState('networkidle');
      await expect(page.getByText(/could not be loaded|stopped working/)).toHaveCount(0);
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (extra > 0) bad.push(`${url} is ${extra}px too wide`);
      if (name === 'desktop') {
        const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
        violations.forEach((v) => bad.push(`${url} ${v.id}: ${v.nodes.slice(0, 2).map((n) => `${n.target} ${n.any[0]?.message || ''}`).join(' | ')}`));
      }
    }
    expect(bad).toEqual([]);
  });
}

test('each role sees only its own pages, and the server refuses the rest', async ({ as }) => {
  const see = { waiter: ['Tables', 'New order'], kitchen: ['Kitchen tickets'], stock: ['Inventory'], cashier: ['Billing', 'Cash drawer'] };
  const hidden = { waiter: ['Reports', 'Settings', 'Staff', 'Cash drawer'], kitchen: ['Billing', 'Reports', 'Settings'], stock: ['Billing', 'Staff', 'Settings'], cashier: ['Settings', 'Staff', 'Integrations'] };
  for (const role of Object.keys(see)) {
    const page = await as(role);
    await page.goto('/profile');
    for (const l of see[role]) await expect(page.getByRole('link', { name: l, exact: true })).toBeVisible();
    for (const l of hidden[role]) await expect(page.getByRole('link', { name: l, exact: true })).toHaveCount(0);
    await page.goto('/admin/settings');
    await expect(page.getByText('Your role does not include this page')).toBeVisible();
  }
});

test('first run: the setup code creates the owner, and setup then closes', async ({ page, request }) => {
  await page.goto('http://localhost:5101/');
  await expect(page).toHaveURL(/setup/);
  await page.getByLabel(/^Setup code/).fill('wrong-code');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('alert')).toContainText('not correct');
  await page.goto('http://localhost:5101/setup#code=e2e-setup-code'); // the link the server prints
  await page.reload();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel(/^Restaurant name/).fill('Chaat Corner');
  await page.getByLabel(/^GSTIN/).fill('29ABCDE1234F1Z');
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await page.getByLabel(/^GSTIN/).fill('');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel(/^Your name/).fill('Asha Rao');
  await page.getByLabel(/^Username/).fill('asha');
  await page.getByLabel(/^Email/).fill('asha@demo.invalid');
  for (const box of await page.locator('input[type=password]').all()) await box.fill('Chaat2026ok');
  await page.getByRole('button', { name: 'Create my restaurant' }).click();
  await expect(page.locator('.shell')).toBeVisible();
  await expect(page.getByText('Chaat Corner')).toBeVisible();
  const again = await request.post('http://localhost:5101/api/auth/setup', { data: { setupToken: 'e2e-setup-code', restaurantName: 'X', name: 'X', username: 'xxx', email: 'x@x.com', password: 'Xxxxxxx1', taxRate: 5 } });
  expect(again.status()).toBeGreaterThanOrEqual(400);
  await page.reload();
  await expect(page.locator('.shell')).toBeVisible(); // the session survives a refresh
});

test('first run: a sample restaurant opens with a week of bills, labelled as sample data', async ({ page }) => {
  await page.goto('http://localhost:5102/setup');
  await page.getByRole('radio', { name: 'Try a sample restaurant' }).check();
  await page.getByLabel(/^Setup code/).fill('e2e-setup-code');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel(/^Your name/).fill('Asha Rao');
  await page.getByLabel(/^Username/).fill('asha');
  for (const box of await page.locator('input[type=password]').all()) await box.fill('Chaat2026ok');
  await page.getByRole('button', { name: 'Create the sample restaurant' }).click();
  await expect(page.getByRole('heading', { name: 'Your sample restaurant is ready' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Open the dashboard' }).click();
  await expect(page.getByRole('button', { name: 'Sample data' })).toBeVisible();
  await expect(page.locator('.figure').first()).not.toContainText('₹0');
});
