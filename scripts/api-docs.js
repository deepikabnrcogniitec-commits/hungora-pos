/** Writes the route tables in docs/API.md from the route files: node scripts/api-docs.js */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, 'backend', f), 'utf8');
const app = read('app.js');
const mounts = [...app.matchAll(/app\.use\('(\/api[^']*)', require\('\.\/(routes\/\w+)'\)\)/g)];
const NAMES = { auth: 'Sign-in and account', dashboard: 'Dashboard', orders: 'Orders, bills, payments and refunds', kots: 'Kitchen tickets and stations', tables: 'Tables, floors and reservations', menu: 'Menu, recipes and coupons', inventory: 'Inventory and purchases', customers: 'Customers', users: 'Staff, roles, shifts and activity log', reports: 'Reports', settings: 'Settings, printing, branches and restaurants', misc: 'Cash drawer and notifications', aggregator: 'Delivery platforms' };
let total = 0;
const sections = mounts.map(([, base, file]) => {
  const src = read(`${file}.js`);
  const aliases = Object.fromEntries([...src.matchAll(/const (\w+) = [^\n]*?(can\([^)]*\))[^\n]*;/g)].map((m) => [m[1], m[2]]));
  for (const m of src.matchAll(/const (\w+) = \[(\w+),/g)) aliases[m[1]] ??= aliases[m[2]];
  let open = true;
  let blanket = '';
  const rows = [];
  for (const line of src.split('\n')) {
    if (/^router\.use\(protect\)/.test(line)) open = false;
    const all = line.match(/^router\.use\((can\([^)]*\))\)/);
    if (all) blanket = all[1];
    const m = line.match(/^router\.(get|post|put|patch|delete)\('([^']*)',?(.*)/);
    if (!m) continue;
    const words = m[3].split(/validate\(/)[0];
    const direct = words.match(/can\(([^)]*)\)/)?.[0] || Object.entries(aliases).find(([k]) => new RegExp(`(^|[\\s,.])${k}\\b`).test(words))?.[1] || blanket;
    const perms = [...(direct || '').matchAll(/P\.(\w+)/g)].map((x) => `\`${x[1].toLowerCase()}\``).join(' or ');
    rows.push(`| ${m[1].toUpperCase()} | \`${base}${m[2] === '/' ? '' : m[2]}\` | ${open ? 'No sign-in (see notes)' : perms || 'Any signed-in user'} |`);
  }
  total += rows.length;
  return `### ${NAMES[path.basename(file)]}\n\n| Method | Address | Who can call it |\n|---|---|---|\n${rows.join('\n')}`;
});
const doc = path.join(root, 'docs', 'API.md');
const text = fs.readFileSync(doc, 'utf8');
const out = text.replace(/<!-- routes -->[\s\S]*<!-- \/routes -->/, `<!-- routes -->\n${total} addresses, plus \`GET /api/health\`.\n\n${sections.join('\n\n')}\n<!-- /routes -->`);
fs.writeFileSync(doc, out);
console.log(`${total} routes written`);
