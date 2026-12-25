const { schema, ref, text, model } = require('./_base');

// One row per signed-in device. The refresh token rotates on each use and only its hash is stored.
const s = schema({
  user: ref('User', { required: true, index: true }),
  tokenHash: { type: String, required: true, index: true },
  previousHash: { type: String, index: true },
  rotatedAt: Date,
  userAgent: text(300),
  ip: text(60),
  lastUsedAt: { type: Date, default: Date.now },
  revokedAt: Date,
  expiresAt: { type: Date, required: true },
});
s.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = model('Session', s);
