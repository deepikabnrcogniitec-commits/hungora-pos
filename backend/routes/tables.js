const router = require('express').Router();
const c = require('../controllers/tableController');
const { protect } = require('../middleware/auth');
const { requirePermission: can, PERMISSIONS: P } = require('../middleware/roleCheck');
const validate = require('../middleware/validate');
const { z, id, text, required, optionalPhone, optionalId, params, ymd } = require('../validators/common');

const int = (min, max) => z.coerce.number().int().min(min).max(max);
const table = z.object({ number: int(1, 9999), label: text(20), capacity: int(1, 50), floor: optionalId, section: text(40), shape: z.enum(['square', 'round', 'rect']), x: int(0, 200), y: int(0, 200) });
const booking = z.object({ table: optionalId, name: required(80), phone: optionalPhone, partySize: int(1, 200), startAt: z.coerce.date(), durationMinutes: int(15, 720).default(90), notes: text(300).optional() });
const floor = z.object({ name: required(60), sort: z.coerce.number().int().optional() });

router.use(protect);
const view = can(P.VIEW_TABLES);
const manage = can(P.MANAGE_TABLES);
const plan = can(P.MANAGE_FLOORS);
router.get('/floors', view, c.floors);
router.post('/floors', plan, validate({ body: floor }), c.createFloor);
router.put('/floors/:id', plan, validate({ ...params, body: floor.partial() }), c.updateFloor);
router.delete('/floors/:id', plan, validate(params), c.deleteFloor);
router.get('/reservations', view, validate({ query: z.object({ date: ymd.optional(), status: text(20).optional() }) }), c.reservations);
router.post('/reservations', manage, validate({ body: booking }), c.createReservation);
router.put('/reservations/:id', manage, validate({ ...params, body: z.object({ table: optionalId, name: required(80).optional(), phone: optionalPhone, partySize: int(1, 200).optional(), startAt: z.coerce.date().optional(), durationMinutes: int(15, 720).optional(), notes: text(300).optional(), status: z.enum(['booked', 'seated', 'completed', 'cancelled', 'no_show']).optional() }) }), c.updateReservation);
router.get('/stats', view, c.stats);
router.put('/layout', plan, validate({ body: z.object({ tables: z.array(z.object({ id, x: int(0, 200), y: int(0, 200), floor: id.optional(), shape: z.enum(['square', 'round', 'rect']).optional() })).min(1).max(500) }) }), c.layout);
router.get('/', view, validate({ query: z.object({ status: text(20).optional(), section: text(40).optional(), floor: id.optional() }) }), c.list);
router.post('/', plan, validate({ body: table.partial().required({ number: true, capacity: true }) }), c.create);
router.get('/:id', view, validate(params), c.get);
router.put('/:id', plan, validate({ ...params, body: table.partial() }), c.update);
router.delete('/:id', plan, validate(params), c.remove);
router.patch('/:id/status', manage, validate({ ...params, body: z.object({ status: z.enum(['available', 'occupied', 'reserved', 'cleaning']), reservationName: text(80).optional(), reservationTime: text(40).optional() }) }), c.setStatus);
router.post('/:id/reserve', manage, validate({ ...params, body: z.object({ reservationName: required(80), reservationTime: text(40).optional() }) }), c.reserve);
router.post('/:id/release', manage, validate(params), c.release);
router.post('/:id/join', manage, validate({ ...params, body: z.object({ tableIds: z.array(id).min(1).max(20) }) }), c.join);
router.post('/:id/separate', manage, validate(params), c.separate);
router.post('/:id/refresh', manage, validate(params), c.refreshStatus);

module.exports = router;
