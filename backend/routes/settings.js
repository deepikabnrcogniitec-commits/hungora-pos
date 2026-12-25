const router = require('express').Router();
const c = require('../controllers/settingsController');
const { protect } = require('../middleware/auth');
const { requirePermission: can, PERMISSIONS: P } = require('../middleware/roleCheck');
const { image } = require('../middleware/upload');
const { CURRENCIES } = require('../utils/currency');
const validate = require('../middleware/validate');
const { z, id, money, text, required, optionalPhone, hhmm, gstin, password, params } = require('../validators/common');

const pct = z.coerce.number().min(0).max(100);
const b = z.boolean();
const settings = z.object({
  tax: z.object({ enabled: b, pricesIncludeTax: b, rules: z.array(z.object({ _id: id.optional(), name: required(60), rate: pct, isDefault: b.default(false) })).min(1).max(20) }).partial(),
  serviceCharge: z.object({ enabled: b, percent: pct, taxable: b, appliesTo: z.array(z.enum(['dine_in', 'takeaway', 'delivery'])) }).partial(),
  charges: z.object({ packaging: money, delivery: money }).partial(),
  rounding: z.enum(['none', 'nearest_rupee']),
  discounts: z.object({ maxPercentWithoutApproval: pct }),
  numbering: z.object({ orderPrefix: z.string().trim().max(8).regex(/^[A-Za-z0-9-]*$/), invoicePrefix: z.string().trim().max(8).regex(/^[A-Za-z0-9-]*$/) }).partial(),
  day: z.object({ timezone: z.string().refine((t) => { try { Intl.DateTimeFormat('en', { timeZone: t }); return true; } catch { return false; } }, 'Unknown time zone'), startHour: z.coerce.number().int().min(0).max(12) }).partial(),
  receipt: z.object({ header: text(300), footer: text(300), showLogo: b, showGstin: b, showUpiQr: b, autoPrint: b }).partial(),
  kot: z.object({ autoPrint: b }),
  printers: z.array(z.object({ _id: id.optional(), name: required(60), connection: z.enum(['browser', 'network', 'bridge']), host: text(60).default(''), port: z.coerce.number().int().min(1).max(65535).default(9100), paperWidth: z.union([z.literal(58), z.literal(80)]).default(80), purpose: z.enum(['receipt', 'kot']), stations: z.array(id).default([]), isActive: b.default(true) })).max(30),
  payments: z.object({ cash: b, card: b, upi: b, upiId: z.union([z.literal(''), z.string().trim().regex(/^[\w.-]{2,}@[\w.-]{2,}$/, 'Enter a UPI ID such as name@bank')]), upiName: text(80) }).partial(),
  loyalty: z.object({ enabled: b, pointsPer100: z.coerce.number().min(0).max(1000), pointValue: money, minRedeem: z.coerce.number().int().min(0) }).partial(),
  kitchen: z.object({ trackStatus: b, warnMinutes: z.coerce.number().int().min(1).max(240), lateMinutes: z.coerce.number().int().min(1).max(480) }).partial(),
  inventory: z.object({ allowNegativeStock: b, expiryAlertDays: z.coerce.number().int().min(0).max(90) }).partial(),
  tables: z.object({ cleaningAfterPayment: b }),
  notifications: z.object({ newOrder: b, kitchenReady: b, payment: b, lowStock: b, sound: b }).partial(),
  businessHours: z.array(z.object({ day: z.number().int().min(0).max(6), open: hhmm, close: hhmm, closed: b })).length(7),
}).partial().strict();
const address = z.object({ line1: text(200), line2: text(200), city: text(80), state: text(80), stateCode: text(2), pincode: text(10) }).partial();
const emailOpt = z.union([z.literal(''), z.string().trim().email('Enter a valid email address')]);
const restaurant = z.object({ name: required(120), legalName: text(160), phone: optionalPhone, email: emailOpt, website: text(200), address, gstin, fssai: text(20), currency: z.enum(Object.keys(CURRENCIES)) }).partial();
const branch = z.object({ name: required(120), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,8}$/, 'Use 2-8 letters or numbers'), phone: optionalPhone, address: address.optional(), gstin: gstin.optional() });

router.get('/print/bridge/jobs', c.bridgeJobs);
router.post('/print/bridge/jobs/:id', validate({ ...params, body: z.object({ ok: b, error: text(300).optional() }) }), c.bridgeResult);

router.use(protect);
router.get('/settings', c.get); // every till needs tax names, printers and table rules; it holds no secrets
router.put('/settings', can(P.MANAGE_SETTINGS), validate({ body: settings }), c.update);
router.put('/settings/restaurant', can(P.MANAGE_SETTINGS), validate({ body: restaurant }), c.updateRestaurant);
router.post('/settings/logo', can(P.MANAGE_SETTINGS), image, c.updateLogo);
router.post('/settings/printers/:id/test', can(P.MANAGE_SETTINGS), validate(params), c.testPrinter);
router.post('/settings/sample-records', can(P.MANAGE_USERS, P.MANAGE_SETTINGS), c.fillSample); // refused unless the restaurant is marked as a sample
router.get('/print/jobs', can(P.MANAGE_SETTINGS), c.printJobs);
router.post('/print/jobs/:id/retry', can(P.MANAGE_SETTINGS, P.PROCESS_PAYMENT), validate(params), c.retryJob);
router.post('/print/bridge/token', can(P.MANAGE_SETTINGS), c.bridgeToken);

router.get('/branches', can(P.MANAGE_BRANCHES, P.MANAGE_USERS), c.branches);
router.post('/branches', can(P.MANAGE_BRANCHES), validate({ body: branch.extend({ copyMenu: b.default(false) }) }), c.createBranch);
router.put('/branches/:id', can(P.MANAGE_BRANCHES), validate({ ...params, body: branch.partial().extend({ isActive: b.optional() }) }), c.updateBranch);

router.get('/restaurants', can(P.MANAGE_RESTAURANTS), c.restaurants);
router.post('/restaurants', can(P.MANAGE_RESTAURANTS), validate({ body: z.object({
  name: required(120), phone: optionalPhone, gstin: gstin.optional(), branchName: text(120).optional(), taxRate: pct,
  admin: z.object({ name: required(80), username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/), email: z.string().trim().toLowerCase().email(), password }),
}) }), c.createRestaurant);

module.exports = router;
