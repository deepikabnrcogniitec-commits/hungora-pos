const { schema, tenant, text, model } = require('./_base');

const s = schema({
  ...tenant,
  name: text(120, { required: [true, 'Supplier name is required'] }),
  contactPerson: text(80), phone: text(20), email: text(120), gstin: text(15, { uppercase: true }), address: text(300), notes: text(300),
  paymentTermsDays: { type: Number, default: 0, min: 0 },
  isActive: { type: Boolean, default: true },
});
s.index({ branch: 1, name: 1 }, { unique: true });
module.exports = model('Supplier', s);
