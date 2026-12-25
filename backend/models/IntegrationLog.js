const { schema, tenant, ref, text, Mixed, model } = require('./_base');

const s = schema({
  ...tenant,
  platform: String,
  direction: { type: String, enum: ['in', 'out'] },
  event: String,
  order: ref('Order'),
  platformOrderId: String,
  status: { type: String, enum: ['success', 'failed', 'pending', 'rejected', 'duplicate'], default: 'pending' },
  httpStatus: Number,
  error: text(500),
  request: Mixed,
  attempts: { type: Number, default: 0 },
  nextAttemptAt: Date,
});
s.index({ branch: 1, createdAt: -1 });
s.index({ status: 1, nextAttemptAt: 1 });
s.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 86400 });
module.exports = model('IntegrationLog', s);
