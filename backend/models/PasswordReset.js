const { schema, ref, model } = require('./_base');

const s = schema({
  user: ref('User', { required: true }),
  tokenHash: { type: String, required: true, unique: true },
  createdBy: ref('User'),
  usedAt: Date,
  expiresAt: { type: Date, required: true },
});
s.index({ expiresAt: 1 }, { expireAfterSeconds: 86400 });
module.exports = model('PasswordReset', s);
