const { schema, tenant, ref, text, ObjectId, model } = require('./_base');

const TYPES = ['opening', 'purchase', 'stock_in', 'stock_out', 'adjustment', 'sale', 'sale_return', 'wastage'];
const s = schema({
  ...tenant,
  inventory: ref('Inventory', { required: true }),
  name: String,
  unit: String,
  type: { type: String, enum: TYPES, required: true },
  quantity: { type: Number, required: true }, // signed
  balanceAfter: { type: Number, required: true },
  unitCost: { type: Number, default: 0 },
  reason: text(200),
  refKind: String,
  refId: ObjectId,
  refLabel: String,
  by: ref('User'),
  byName: String,
});
s.index({ branch: 1, createdAt: -1 });
s.index({ inventory: 1, createdAt: -1 });
s.index({ refId: 1 });
module.exports = model('StockMovement', s);
