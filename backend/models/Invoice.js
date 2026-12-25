const { schema, tenant, ref, Mixed, model } = require('./_base');

// A frozen copy of the bill at settlement, so later menu or tax changes never alter it.
const s = schema({
  ...tenant,
  number: { type: String, required: true },
  financialYear: { type: String, required: true },
  sequence: { type: Number, required: true },
  order: ref('Order', { required: true }),
  orderNumber: Number,
  issuedAt: { type: Date, default: Date.now },
  seller: Mixed,
  buyer: Mixed,
  lines: [Mixed],
  totals: Mixed,
  taxBreakup: [Mixed],
});
s.index({ branch: 1, number: 1 }, { unique: true });
s.index({ order: 1 }, { unique: true });
s.index({ branch: 1, issuedAt: -1 });
module.exports = model('Invoice', s);
