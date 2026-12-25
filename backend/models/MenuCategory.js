const { schema, tenant, ref, text, model } = require('./_base');

// `key` is what MenuItem.category stores, so the original category values keep working.
const s = schema({
  ...tenant,
  key: { type: String, required: true, lowercase: true, trim: true },
  name: text(60, { required: [true, 'Category name is required'] }),
  station: ref('KitchenStation'),
  sort: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
});
s.index({ branch: 1, key: 1 }, { unique: true });
module.exports = model('MenuCategory', s);
