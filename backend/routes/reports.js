const router = require('express').Router();
const c = require('../controllers/reportController');
const { protect } = require('../middleware/auth');
const { requirePermission: can, PERMISSIONS: P } = require('../middleware/roleCheck');
const validate = require('../middleware/validate');
const { reports } = require('../services/reports');
const { z, range } = require('../validators/common');

const name = z.enum(Object.keys(reports));
const query = z.object({ ...range, group: z.enum(['day', 'week', 'month']).optional(), type: z.enum(['dine_in', 'takeaway', 'delivery', 'online']).optional(), status: z.enum(['pending', 'preparing', 'ready', 'served', 'completed', 'cancelled', 'held']).optional(), page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(200).default(50) });

router.use(protect);
router.get('/', can(P.VIEW_REPORTS), c.list);
router.get('/:name', can(P.VIEW_REPORTS), validate({ params: z.object({ name }), query }), c.run);
router.get('/:name/export/:format', can(P.EXPORT_REPORTS), validate({ params: z.object({ name, format: z.enum(['csv', 'xlsx', 'pdf']) }), query }), c.export);
module.exports = router;
