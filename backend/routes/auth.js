const router = require('express').Router();
const c = require('../controllers/authController');
const { protect } = require('../middleware/auth');
const { loginLimiter, resetLimiter, setupLimiter } = require('../middleware/rateLimit');
const validate = require('../middleware/validate');
const { z, text, required, password, optionalPhone, gstin, page, params } = require('../validators/common');

const username = z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/, 'Use 3-40 letters, numbers, dots or dashes');
const email = z.string().trim().toLowerCase().email('Enter a valid email address').max(120);

router.get('/setup', c.setupState);
router.post('/setup', setupLimiter, validate({ body: z.object({
  setupToken: required(100), restaurantName: required(120), branchName: text(120).optional(), phone: optionalPhone, gstin: gstin.optional(),
  taxRate: z.coerce.number().min(0).max(100), pricesIncludeTax: z.boolean().default(false), name: required(80), username, email, password,
}) }), c.setup);
router.post('/setup/check', setupLimiter, validate({ body: z.object({ setupToken: required(100) }) }), c.checkSetup);
router.post('/setup/sample', setupLimiter, validate({ body: z.object({ setupToken: required(100), name: required(80), username, email: email.optional(), password }) }), c.setupSample);
router.post('/login', loginLimiter, validate({ body: z.object({ username: required(120), password: z.string().min(1, 'Enter your password').max(128) }) }), c.login);
router.post('/refresh', c.refresh);
router.post('/logout', c.logout);
router.post('/forgot-password', resetLimiter, validate({ body: z.object({ login: required(120) }) }), c.forgotPassword);
router.post('/reset-password', resetLimiter, validate({ body: z.object({ token: required(100), password }) }), c.resetPassword);

router.use(protect);
router.get('/me', c.me);
router.put('/me', validate({ body: z.object({ name: required(80), email, phone: optionalPhone }).partial() }), c.updateProfile);
router.put('/password', validate({ body: z.object({ currentPassword: z.string().min(1).max(128), newPassword: password }) }), c.changePassword);
router.get('/sessions', c.sessions);
router.delete('/sessions/:id', validate(params), c.revokeSession);
router.get('/activity', validate({ query: z.object(page) }), c.activity);

module.exports = router;
