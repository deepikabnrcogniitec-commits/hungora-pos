const { User, Restaurant, Branch, Settings, Floor, KitchenStation, MenuCategory } = require('../models');
const env = require('../config/env');
const log = require('../config/logger');
const tx = require('../utils/tx');
const { randomToken, safeEqual } = require('../utils/crypto');
const { conflict, forbidden } = require('../utils/errors');

// First run is protected by a one-time code that only someone with access to the
// server can read. There are no default accounts or passwords.
let token = '';

let busy = false;

const setupState = async () => ({ needed: !(await User.exists({})), sample: env.sampleData });

const prepareSetup = async () => {
  if (!(await setupState()).needed) return null;
  token = env.setupToken || randomToken(9);
  // After the # so the code never reaches a server log or a proxy.
  if (!env.setupToken) log.warn(`First run: open ${env.appUrl}/setup#code=${token} (setup code: ${token})`);
  else log.warn(`First run: open ${env.appUrl}/setup and enter the SETUP_TOKEN from your .env`);
  return token;
};

const DEFAULT_CATEGORIES = [['starters', 'Starters'], ['main_course', 'Main Course'], ['breads', 'Breads'], ['rice', 'Rice'], ['beverages', 'Beverages'], ['desserts', 'Desserts']];

/** Settings, a floor, stations and categories for a new branch. Safe to run again: it only adds what is missing. */
const prepareBranch = async (scope, { taxRate = 5, taxName, pricesIncludeTax = false } = {}) => {
  if (!(await Settings.exists({ branch: scope.branch }))) {
    await new Settings({ ...scope, tax: { enabled: taxRate > 0, pricesIncludeTax, rules: [{ name: taxName || `GST ${taxRate}%`, rate: taxRate, isDefault: true }, ...(taxRate ? [{ name: 'No tax', rate: 0 }] : [])] } }).save();
  }
  if (!(await Floor.exists({ branch: scope.branch }))) await new Floor({ ...scope, name: 'Ground floor' }).save();
  if (!(await KitchenStation.exists({ branch: scope.branch }))) await new KitchenStation({ ...scope, name: 'Main Kitchen', code: 'MAIN', isDefault: true }).save();
  if (!(await MenuCategory.exists({ branch: scope.branch }))) {
    for (const [sort, [key, name]] of DEFAULT_CATEGORIES.entries()) await new MenuCategory({ ...scope, key, name, sort }).save();
  }
};

const checkSetupCode = async (code) => {
  if (!(await setupState()).needed) throw conflict('Setup is already done. Please sign in.', 'SETUP_DONE');
  if (!token || !safeEqual(code.trim(), token)) throw forbidden('That setup code is not correct. Copy it from the window where the server is running.', 'SETUP_TOKEN');
};
/** Runs the first setup once, even if the button is pressed twice. The code stops working afterwards. */
const withSetupCode = async (code, work) => {
  await checkSetupCode(code);
  if (busy) throw conflict('Setup is already running. Give it a moment.', 'SETUP_BUSY');
  busy = true;
  try {
    const result = await work();
    token = '';
    return result;
  } finally { busy = false; }
};

const completeSetup = (input) => withSetupCode(input.setupToken, () => (
  tx(async () => {
    const restaurant = await new Restaurant({ name: input.restaurantName, phone: input.phone, gstin: input.gstin }).save();
    const branch = await new Branch({ restaurant: restaurant._id, name: input.branchName || 'Main branch', code: 'MAIN', phone: input.phone }).save();
    await prepareBranch({ restaurant: restaurant._id, branch: branch._id }, { taxRate: input.taxRate, pricesIncludeTax: input.pricesIncludeTax });
    const u = new User({ restaurant: restaurant._id, branches: [branch._id], name: input.name, username: input.username, email: input.email, password: input.password, role: 'super_admin' });
    return u.save();
  })
));

module.exports = { setupState, prepareSetup, prepareBranch, checkSetupCode, withSetupCode, completeSetup };
