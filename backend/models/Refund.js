const { schema, tenant, ref, text, model } = require('./_base');

const s = schema({
  ...tenant,
  order: ref('Order', { required: true, index: true }),
  orderNumber: Number,
  invoiceNumber: String,
  payment: ref('Payment', { required: true }),
  method: { type: String, required: true },
  amount: { type: Number, required: true, min: 0.01 },
  reason: text(300, { required: [true, 'A refund reason is required'] }),
  reference: text(80),
  // Cash is handed over at the counter. Card and UPI refunds are made on the terminal or
  // bank app, so they stay 'awaiting_transfer' until staff enter the reference.
  status: { type: String, enum: ['completed', 'awaiting_transfer'], default: 'completed' },
  completedAt: Date,
  idempotencyKey: { type: String, required: true },
  cashSession: ref('CashSession'),
  by: ref('User'),
  byName: String,
});
s.index({ branch: 1, idempotencyKey: 1 }, { unique: true });
s.index({ branch: 1, createdAt: -1 });
module.exports = model('Refund', s);
