const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const env = require('../config/env');

const make = (windowMs, limit, message, keyGenerator) => rateLimit({
  windowMs, limit, standardHeaders: 'draft-7', legacyHeaders: false, skip: () => !env.rateLimit,
  message: { message, code: 'RATE_LIMITED' }, ...(keyGenerator && { keyGenerator }),
});

module.exports = {
  // A whole restaurant often shares one IP address, so the general limit is generous.
  apiLimiter: make(60_000, 1500, 'Too many requests. Please slow down.'),
  loginLimiter: make(15 * 60_000, 20, 'Too many sign-in attempts. Try again in 15 minutes.', (req) => `${ipKeyGenerator(req.ip)}:${String(req.body?.username || '').toLowerCase()}`),
  resetLimiter: make(60 * 60_000, 10, 'Too many reset requests. Try again later.'),
  setupLimiter: make(15 * 60_000, 20, 'Too many attempts. Try again later.'),
  webhookLimiter: make(60_000, 600, 'Too many webhook calls.'),
};
