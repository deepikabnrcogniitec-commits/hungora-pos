const express = require('express');
const c = require('../controllers/aggregatorController');
const { protect } = require('../middleware/auth');
const { requirePermission: can, PERMISSIONS: P } = require('../middleware/roleCheck');
const { webhookLimiter } = require('../middleware/rateLimit');
const validate = require('../middleware/validate');
const { z, id, text, bool, page, range, params, money } = require('../validators/common');

const router = express.Router();

// Public, but every call must carry a valid HMAC of the exact raw body.
const raw = express.raw({ type: '*/*', limit: '512kb' });
router.post('/webhook/:platform', webhookLimiter, raw, c.webhook);
router.post('/webhook/:platform/:configId', webhookLimiter, raw, c.webhook);

router.use(express.json({ limit: '1mb' }));
router.use(protect);

const platform = { params: z.object({ platform: z.string().regex(/^[a-z][a-z0-9_-]{1,29}$/, 'Invalid platform') }) };
const path = z.union([z.literal(''), z.string().max(200).regex(/^\//, 'Paths start with /')]);
const config = z.object({
  displayName: text(40), isEnabled: z.boolean(), apiKey: text(500), apiSecret: text(500), webhookSecret: text(500), storeId: text(80), signatureHeader: text(60).toLowerCase(),
  platformBaseUrl: z.union([z.literal(''), z.string().trim().url('Enter a full web address').max(200)]), autoAccept: z.boolean(), defaultPrepTime: z.coerce.number().int().min(1).max(180),
  endpoints: z.object({ health: path, accept: path, reject: path, ready: path, pickedUp: path, menuSync: path, availability: path }).partial(),
}).partial();

const manage = can(P.MANAGE_AGGREGATORS);
router.get('/config', manage, c.getAllConfigs);
router.get('/config/:platform', manage, validate(platform), c.getConfig);
router.put('/config/:platform', manage, validate({ ...platform, body: config }), c.upsertConfig);
router.post('/config/:platform/test', manage, validate(platform), c.testConnection);
router.get('/menu/:platform', manage, validate(platform), c.getMenu);
router.put('/menu/:platform/overrides', manage, validate({ ...platform, body: z.object({ overrides: z.array(z.object({ menuItemId: id, platformPrice: money.nullish(), isAvailable: z.boolean().optional(), platformItemId: text(60).optional() })).max(2000) }) }), c.saveOverrides);
router.post('/menu/:platform/sync', manage, validate(platform), c.syncMenu);
router.get('/logs', manage, validate({ query: z.object({ ...page, platform: text(30).optional(), status: text(20).optional(), live: bool.optional() }) }), c.logs);
router.post('/logs/:id/retry', manage, validate(params), c.retry);
router.get('/analytics', can(P.VIEW_AGGREGATOR_STATS), validate({ query: z.object(range) }), c.analytics);
router.post('/orders/:id/ready', can(P.ACCEPT_ONLINE_ORDERS), validate(params), c.markReady);

module.exports = router;
