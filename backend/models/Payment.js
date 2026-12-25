const { schema, tenant, ref, text, model } = require('./_base');

// Payments are never edited or deleted. Money going back is a Refund record.
const s = schema({
  ...tenant,
  order: ref('Order', { required: true, index: true }),
  orderNumber: Number,
  method: { type: String, enum: ['cash', 'card', 'upi', 'online'], required: true },
  amount: { type: Number, required: true, min: 0.01 },
  received: Number,
  change: { type: Number, default: 0 },
  reference: text(80),
  status: { type: String, enum: ['pending', 'succeeded', 'failed'], default: 'pending' },
  idempotencyKey: { type: String, required: true },
  cashSession: ref('CashSession'),
  refunded: { type: Number, default: 0 },
  by: ref('User'),
  byName: String,
}, { optimisticConcurrency: true });
s.index({ branch: 1, idempotencyKey: 1 }, { unique: true });
s.index({ branch: 1, createdAt: -1 });
module.exports = model('Payment', s);
