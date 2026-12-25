const { schema, tenant, text, model } = require('./_base');

const s = schema({
  ...tenant,
  name: text(60, { required: [true, 'Group name is required'] }),
  kind: { type: String, enum: ['addon', 'modifier'], default: 'addon' },
  minSelect: { type: Number, default: 0, min: 0 },
  maxSelect: { type: Number, default: 0, min: 0 }, // 0 means no limit
  options: [{ name: text(60, { required: true }), price: { type: Number, min: 0, default: 0 }, isAvailable: { type: Boolean, default: true } }],
});
s.index({ branch: 1, name: 1 }, { unique: true });
module.exports = model('ModifierGroup', s);
