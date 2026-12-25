const router = require('express').Router();
const c = require('../controllers/kotController');
const { protect } = require('../middleware/auth');
const { requirePermission: can, PERMISSIONS: P } = require('../middleware/roleCheck');
const validate = require('../middleware/validate');
const { z, id, required, page, range, params } = require('../validators/common');

const station = z.object({ name: required(60), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,6}$/, 'Use 2-6 letters or numbers'), isDefault: z.boolean().optional(), isActive: z.boolean().optional(), sort: z.coerce.number().int().optional() });
const status = z.enum(['new', 'accepted', 'preparing', 'ready', 'served']);

router.use(protect);
router.get('/stations', c.stations);
router.post('/stations', can(P.MANAGE_KITCHEN), validate({ body: station }), c.createStation);
router.put('/stations/:id', can(P.MANAGE_KITCHEN), validate({ ...params, body: station.partial() }), c.updateStation);
router.delete('/stations/:id', can(P.MANAGE_KITCHEN), validate(params), c.deleteStation);
router.get('/board', can(P.VIEW_KITCHEN), validate({ query: z.object({ station: id.optional() }) }), c.board);
router.get('/', can(P.VIEW_KITCHEN), validate({ query: z.object({ ...page, ...range, status: z.enum([...status.options, 'cancelled']).optional(), station: id.optional() }) }), c.list);
router.patch('/:id/status', can(P.UPDATE_KITCHEN_STATUS), validate({ ...params, body: z.object({ status, itemIds: z.array(id).max(100).optional() }) }), c.setStatus);
router.patch('/:id/priority', can(P.UPDATE_KITCHEN_STATUS, P.EDIT_ORDER), validate({ ...params, body: z.object({ priority: z.boolean() }) }), c.priority);
router.post('/:id/print', can(P.VIEW_KITCHEN), validate(params), c.reprint);

module.exports = router;
