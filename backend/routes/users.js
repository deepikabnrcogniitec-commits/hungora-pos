const router = require('express').Router();
const c = require('../controllers/userController');
const { protect } = require('../middleware/auth');
const { requirePermission: can, PERMISSIONS: P } = require('../middleware/roleCheck');
const validate = require('../middleware/validate');
const { ROLES } = require('../utils/permissions');
const { z, id, text, required, password, optionalPhone, bool, page, range, params, ymd, hhmm } = require('../validators/common');

const perms = z.array(z.enum(Object.values(P))).max(60);
const role = z.enum(Object.values(ROLES));
const fields = {
  name: required(80), username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/, 'Use 3-40 letters, numbers, dots or dashes'), email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  phone: optionalPhone, role, branches: z.array(id).max(100).optional(), department: text(60).optional(), employeeCode: text(30).optional(), joinedOn: z.union([ymd, z.null()]).optional(), extraPermissions: perms.optional(), deniedPermissions: perms.optional(),
};
const shift = z.object({ name: required(40), start: hhmm, end: hhmm, isActive: z.boolean().optional() });

router.use(protect);
router.get('/roles', can(P.MANAGE_USERS, P.MANAGE_ROLES), c.roles);
router.put('/roles/:role', can(P.MANAGE_ROLES), validate({ params: z.object({ role }), body: z.object({ permissions: perms }) }), c.saveRole);
router.get('/audit', can(P.VIEW_AUDIT), validate({ query: z.object({ ...page, ...range, action: text(40).optional(), user: id.optional() }) }), c.auditLogs);

router.use(can(P.MANAGE_USERS));
router.get('/shifts', c.shifts);
router.post('/shifts', validate({ body: shift }), c.createShift);
router.put('/shifts/:id', validate({ ...params, body: shift.partial() }), c.updateShift);
router.get('/shift-assignments', validate({ query: z.object({ from: ymd, to: ymd }) }), c.assignments);
router.post('/shift-assignments', validate({ body: z.object({ user: id, shift: id, dates: z.array(ymd).min(1).max(62), notes: text(120).optional() }) }), c.assign);
router.delete('/shift-assignments/:id', validate(params), c.unassign);

router.get('/', validate({ query: z.object({ ...page, role: role.optional(), active: bool.optional() }) }), c.list);
router.post('/', validate({ body: z.object({ ...fields, password }) }), c.create);
router.get('/:id', validate(params), c.get);
router.put('/:id', validate({ ...params, body: z.object(fields).partial() }), c.update);
router.patch('/:id/status', validate({ ...params, body: z.object({ isActive: z.boolean().optional() }) }), c.setStatus);
router.patch('/:id/password', validate({ ...params, body: z.object({ password }) }), c.resetPassword);
router.post('/:id/reset-link', validate(params), c.resetLink);
router.get('/:id/activity', validate({ ...params, query: z.object(page) }), c.activity);
// Staff are deactivated, never deleted, so their orders and audit entries keep a name.
router.delete('/:id', validate(params), (req, _res, next) => { req.body = { isActive: false }; next(); }, c.setStatus);

module.exports = router;
