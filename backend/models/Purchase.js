const { schema, tenant, ref, text, model } = require('./_base');

// Goods received, with or without a purchase order. Saving one is what adds stock.
const s = schema({
  ...tenant,
  number: { type: Number, required: true },
  purchaseOrder: ref('PurchaseOrder'),
  supplier: ref('Supplier'),
  supplierName: String,
  supplierInvoice: text(60),
  items: [{
    _id: false,
    inventory: ref('Inventory', { required: true }), name: String, unit: String,
    quantity: { type: Number, required: true, min: 0.001 },
    unitCost: { type: Number, required: true, min: 0 },
    taxPercent: { type: Number, default: 0 },
    batchNo: String,
    expiryDate: Date,
  }],
  subtotal: Number,
  tax: Number,
  total: Number,
  notes: text(300),
  receivedAt: { type: Date, default: Date.now },
  by: ref('User'),
  byName: String,
});
s.index({ branch: 1, number: 1 }, { unique: true });
s.index({ branch: 1, receivedAt: -1 });
module.exports = model('Purchase', s);
