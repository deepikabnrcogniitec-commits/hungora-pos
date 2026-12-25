const { schema, tenant, text, model } = require('./_base');

const s = schema({
  ...tenant,
  name: text(60, { required: [true, 'Station name is required'] }),
  code: text(6, { uppercase: true, required: true }),
  isDefault: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
  sort: { type: Number, default: 0 },
});
s.index({ branch: 1, code: 1 }, { unique: true });
module.exports = model('KitchenStation', s);
