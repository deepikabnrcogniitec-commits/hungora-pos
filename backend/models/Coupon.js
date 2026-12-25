const { schema, tenant, text, model } = require('./_base');

const s = schema({
  ...tenant,
  code: text(20, { uppercase: true, required: [true, 'Coupon code is required'] }),
  description: text(200),
  type: { type: String, enum: ['percent', 'flat'], required: true },
  value: { type: Number, min: 0.01, required: true },
  minOrder: { type: Number, min: 0, default: 0 },
  maxDiscount: { type: Number, min: 0, default: 0 }, // 0 means no cap
  validFrom: Date,
  validTo: Date,
  usageLimit: { type: Number, min: 0, default: 0 }, // 0 means unlimited
  usedCount: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
});
s.index({ branch: 1, code: 1 }, { unique: true });
module.exports = model('Coupon', s);
