const { schema, tenant, ref, text, model } = require('./_base');

const s = schema({
  ...tenant,
  name: { type: String, required: [true, 'Name is required'], trim: true, maxlength: 80 },
  // Can go below zero when "allow negative stock" is on, so a stock count mistake never blocks a sale.
  currentStock: { type: Number, required: true, default: 0 },
  unit: { type: String, enum: ['kg', 'g', 'L', 'ml', 'pcs', 'pack', 'dozen', 'bottle'], required: true },
  threshold: { type: Number, required: true, min: 0, default: 0 },
  reorderQuantity: { type: Number, min: 0, default: 0 },
  price: { type: Number, required: true, min: 0, default: 0 }, // moving average cost per unit
  category: { type: String, enum: ['vegetables', 'meat', 'dairy', 'grains', 'spices', 'beverages', 'packaging', 'other'], default: 'other' },
  supplier: { type: String, default: '' }, // free text kept from the original app
  supplierRef: ref('Supplier'),
  sku: text(30),
  isArchived: { type: Boolean, default: false },
});
s.index({ branch: 1, name: 1 }, { unique: true });
s.virtual('isLowStock').get(function low() { return this.currentStock <= this.threshold; });
s.virtual('isOutOfStock').get(function out() { return this.currentStock <= 0; });
s.set('toJSON', { virtuals: true });
s.set('toObject', { virtuals: true });
module.exports = model('Inventory', s);
