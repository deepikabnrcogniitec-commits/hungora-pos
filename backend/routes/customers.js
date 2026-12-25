const router = require('express').Router();
const c = require('../controllers/customerController');
const { protect } = require('../middleware/auth');
const { requirePermission: can, PERMISSIONS: P } = require('../middleware/roleCheck');
const validate = require('../middleware/validate');
const { z, text, required, phone, page, params, ymd } = require('../validators/common');

const customer = z.object({ name: required(80), phone, email: z.union([z.literal(''), z.string().trim().email('Enter a valid email address')]).optional(), address: text(300).optional(), birthday: z.union([ymd, z.null(), z.literal('').transform(() => null)]).optional(), preferences: text(300).optional(), tags: z.array(text(30)).max(20).optional(), marketingConsent: z.boolean().optional(), discountPercent: z.coerce.number().min(0).max(100).optional() });

router.use(protect);
const view = can(P.VIEW_CUSTOMERS);
const manage = can(P.MANAGE_CUSTOMERS);
router.get('/', view, validate({ query: z.object({ ...page, segment: z.enum(['new', 'regular', 'vip', 'lapsed']).optional(), sort: z.enum(['recent', 'spent', 'visits', 'name']).optional() }) }), c.list);
router.get('/segments', view, c.segments);
router.post('/', can(P.MANAGE_CUSTOMERS, P.CREATE_ORDER), validate({ body: customer }), c.create);
router.get('/:id', view, validate(params), c.get);
router.put('/:id', manage, validate({ ...params, body: customer.partial() }), c.update);
router.post('/:id/points', can(P.APPROVE_DISCOUNT), validate({ ...params, body: z.object({ points: z.coerce.number().int().min(-1e6).max(1e6).refine((n) => n !== 0, 'Enter points'), note: required(200) }) }), c.adjustPoints);
router.delete('/:id', manage, validate(params), c.remove);
module.exports = router;
