const router = require('express').Router();
const c = require('../controllers/miscController');
const { protect } = require('../middleware/auth');
const { requirePermission: can, PERMISSIONS: P } = require('../middleware/roleCheck');
const validate = require('../middleware/validate');
const { z, id, money, text, required, bool, page } = require('../validators/common');

router.use(protect);
router.get('/cash/current', can(P.MANAGE_CASH, P.PROCESS_PAYMENT), c.currentSession);
router.get('/cash', can(P.MANAGE_CASH), validate({ query: z.object(page) }), c.sessions);
router.post('/cash/open', can(P.MANAGE_CASH), validate({ body: z.object({ openingFloat: money }) }), c.openSession);
router.post('/cash/entry', can(P.MANAGE_CASH), validate({ body: z.object({ type: z.enum(['in', 'out']), amount: money.refine((n) => n > 0, 'Enter an amount'), reason: required(120) }) }), c.cashEntry);
router.post('/cash/close', can(P.MANAGE_CASH), validate({ body: z.object({ countedCash: money, notes: text(300).optional() }) }), c.closeSession);
router.get('/notifications', validate({ query: z.object({ ...page, unread: bool.optional() }) }), c.notifications);
router.post('/notifications/read', validate({ body: z.object({ ids: z.array(id).max(200).optional() }) }), c.markRead);
module.exports = router;
