const { test: base, expect } = require('@playwright/test');

const PASSWORD = 'Demo12345';
const signIn = async (page, user) => {
  await page.goto('/login');
  await page.getByLabel('Username').fill(user);
  await page.locator('input[type=password]').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.shell, .kds')).toBeVisible();
};
/** A signed-in API client, for setting a scene quickly and for checking what was stored. */
const api = async (request, user) => {
  const r = await request.post('/api/auth/login', { data: { username: user, password: PASSWORD } });
  const { token } = await r.json();
  const call = (method) => async (url, data, raw) => {
    const res = await request.fetch(`/api${url}`, { method, data, headers: { Authorization: `Bearer ${token}` } });
    if (raw) return res;
    const body = await res.json();
    if (!res.ok()) throw new Error(`${method} ${url} ${res.status()} ${JSON.stringify(body)}`);
    return body;
  };
  return { get: call('GET'), post: call('POST'), put: call('PUT'), patch: call('PATCH') };
};
const test = base.extend({
  /** as('waiter') opens a separate browser session signed in as that person. Any script error fails the test. */
  as: async ({ browser }, use) => {
    const open = [];
    const errors = [];
    await use(async (user, options = {}) => {
      const context = await browser.newContext({ baseURL: 'http://localhost:5100', timezoneId: 'Asia/Kolkata', locale: 'en-IN', viewport: { width: 1366, height: 820 }, ...options });
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push(`${user}: ${e.message}`));
      open.push(context);
      await signIn(page, user);
      return page;
    });
    await Promise.all(open.map((c) => c.close()));
    expect(errors).toEqual([]);
  },
});
const money = (n) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Pick an option in a dropdown by its label. */
const choose = async (page, field, option) => { await page.getByRole('textbox', { name: field, exact: true }).last().click(); await page.getByRole('option', { name: option }).first().click(); };
/** Place an order through the API and return it. */
const order = async (client, { table, items, type = 'dine_in', ...rest }) => {
  const [menu, tables] = await Promise.all([client.get('/menu'), client.get('/tables')]);
  return client.post('/orders', { type, tableId: table ? tables.find((t) => t.number === table)._id : undefined, items: items.map(([name, quantity, size]) => { const m = menu.find((x) => x.name === name); return { menuItem: m._id, quantity, variantId: size ? m.variants.find((v) => v.name === size)._id : undefined }; }), ...rest });
};
module.exports = { test, expect, signIn, api, money, choose, order, PASSWORD };
