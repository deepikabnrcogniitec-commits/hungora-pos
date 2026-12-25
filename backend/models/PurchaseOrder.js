const { schema, tenant, ref, text, model } = require('./_base');

const s = schema({
  ...tenant,
  number: { type: Number, required: true },
  supplier: ref('Supplier', { required: true }),
  supplierName: String,
  status: { type: String, enum: ['draft', 'ordered', 'partial', 'received', 'cancelled'], default: 'draft' },
  items: [{
    inventory: ref('Inventory', { required: true }), name: String, unit: String,
    quantity: { type: Number, required: true, min: 0.001 },
    received: { type: Number, default: 0 },
    unitCost: { type: Number, required: true, min: 0 },
    taxPercent: { type: Number, default: 0, min: 0, max: 100 },
  }],
  subtotal: { type: Number, default: 0 },
  tax: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  expectedOn: Date,
  orderedAt: Date,
  notes: text(300),
  by: ref('User'),
  byName: String,
}, { optimisticConcurrency: true });
s.index({ branch: 1, number: 1 }, { unique: true });
s.index({ branch: 1, status: 1, createdAt: -1 });
module.exports = model('PurchaseOrder', s);
