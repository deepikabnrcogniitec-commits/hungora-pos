const router = require('express').Router();
const c = require('../controllers/menuController');
const { protect } = require('../middleware/auth');
const { requirePermission: can, PERMISSIONS: P } = require('../middleware/roleCheck');
const { image, sheet } = require('../middleware/upload');
const validate = require('../middleware/validate');
const { z, id, money, text, required, optionalId, bool, hhmm, params, ymd } = require('../validators/common');

const b = z.boolean();
const item = z.object({
  name: required(120), category: required(60), price: money, shortCode: text(12), isVeg: b, containsEgg: b, available: b, description: text(500), preparationTime: z.coerce.number().int().min(0).max(600),
  variants: z.array(z.object({ _id: id.optional(), name: required(40), price: money, isAvailable: b.default(true) })).max(20), modifierGroups: z.array(id).max(20), taxRule: optionalId, hsn: text(10), station: optionalId,
  isCombo: b, comboItems: z.array(z.object({ menuItem: id, variantId: id.nullish().transform((v) => v || null), quantity: z.coerce.number().int().min(1).max(50) })).max(30),
  happyHour: z.object({ enabled: b, percentOff: z.coerce.number().min(0).max(100), days: z.array(z.number().int().min(0).max(6)), start: hhmm, end: hhmm }),
});
const group = z.object({ name: required(60), kind: z.enum(['addon', 'modifier']), minSelect: z.coerce.number().int().min(0).max(30), maxSelect: z.coerce.number().int().min(0).max(30), options: z.array(z.object({ _id: id.optional(), name: required(60), price: money, isAvailable: b.default(true) })).min(1).max(50) })
  .refine((g) => !g.maxSelect || g.maxSelect >= g.minSelect, { message: 'The maximum is lower than the minimum', path: ['maxSelect'] })
  .refine((g) => g.options.length >= g.minSelect, { message: 'There are fewer options than the minimum', path: ['minSelect'] });
const day = z.union([ymd.transform((d) => new Date(`${d}T00:00:00+05:30`)), z.null()]).optional();
const endDay = z.union([ymd.transform((d) => new Date(`${d}T23:59:59+05:30`)), z.null()]).optional();
const coupon = z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,20}$/, 'Use 3-20 letters or numbers'), description: text(200).optional(), type: z.enum(['percent', 'flat']), value: money.refine((n) => n > 0, 'Enter a value'), minOrder: money.optional(), maxDiscount: money.optional(), validFrom: day, validTo: endDay, usageLimit: z.coerce.number().int().min(0).optional(), isActive: b.optional() });
const pctOk = [(x) => x.type !== 'percent' || !x.value || x.value <= 100, { message: 'A percentage cannot be more than 100', path: ['value'] }];
const category = z.object({ name: required(60), station: optionalId, sort: z.coerce.number().int().optional(), isActive: b.optional() });

router.use(protect);
const manage = can(P.MANAGE_MENU);
router.get('/categories', c.categories);
router.post('/categories', manage, validate({ body: category }), c.createCategory);
router.put('/categories/:id', manage, validate({ ...params, body: category.partial() }), c.updateCategory);
router.delete('/categories/:id', manage, validate(params), c.deleteCategory);
router.get('/modifier-groups', c.groups);
router.post('/modifier-groups', manage, validate({ body: group }), c.createGroup);
router.put('/modifier-groups/:id', manage, validate({ ...params, body: group }), c.updateGroup);
router.delete('/modifier-groups/:id', manage, validate(params), c.deleteGroup);
router.get('/bulk/template', manage, c.template);
router.post('/bulk', manage, sheet, validate({ query: z.object({ dryRun: bool.optional() }) }), c.bulk);
router.get('/recipes', can(P.MANAGE_MENU, P.VIEW_INVENTORY), validate({ query: z.object({ menuItem: id.optional() }) }), c.recipes);
router.put('/recipes', can(P.MANAGE_MENU, P.MANAGE_INVENTORY), validate({ body: z.object({ menuItem: id, variantId: id.nullish().transform((v) => v || null), ingredients: z.array(z.object({ inventory: id, quantity: z.coerce.number().positive('Enter a quantity').max(100000) })).max(60) }) }), c.saveRecipe);
router.get('/coupons', can(P.MANAGE_COUPONS), c.coupons);
router.post('/coupons', can(P.MANAGE_COUPONS), validate({ body: coupon.refine(...pctOk) }), c.createCoupon);
router.put('/coupons/:id', can(P.MANAGE_COUPONS), validate({ ...params, body: coupon.partial().refine(...pctOk) }), c.updateCoupon);

const list = validate({ query: z.object({ category: text(60).optional(), available: bool.optional(), veg: bool.optional(), q: text(80).optional(), archived: bool.optional() }) });
router.get('/category/:category', (req, _res, next) => { req.query = { ...req.query, category: req.params.category }; next(); }, list, c.list);
router.get('/', list, c.list);
router.post('/', manage, validate({ body: item.partial().required({ name: true, category: true, price: true }) }), c.create);
router.get('/:id', validate(params), c.get);
router.put('/:id', manage, validate({ ...params, body: item.partial() }), c.update);
router.patch('/:id/availability', can(P.MANAGE_MENU, P.MANAGE_KITCHEN), validate({ ...params, body: z.object({ available: b.optional() }) }), c.availability);
router.post('/:id/image', manage, validate(params), image, c.image);
router.post('/:id/restore', manage, validate(params), c.restore);
router.delete('/:id', manage, validate(params), c.archive);

module.exports = router;
