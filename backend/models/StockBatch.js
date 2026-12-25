const { schema, tenant, ref, text, model } = require('./_base');

// Received lots, used up earliest expiry first.
const s = schema({
  ...tenant,
  inventory: ref('Inventory', { required: true }),
  batchNo: text(40),
  received: { type: Number, required: true },
  remaining: { type: Number, required: true },
  unitCost: { type: Number, default: 0 },
  expiryDate: Date,
  purchase: ref('Purchase'),
});
s.index({ inventory: 1, remaining: 1, expiryDate: 1 });
s.index({ branch: 1, expiryDate: 1 });
module.exports = model('StockBatch', s);
