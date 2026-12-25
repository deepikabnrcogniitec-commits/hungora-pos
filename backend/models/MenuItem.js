const { schema, tenant, ref, text, ObjectId, model } = require('./_base');

const s = schema({
  ...tenant,
  name: { type: String, required: [true, 'Name is required'], trim: true, maxlength: 120 },
  shortCode: text(12, { uppercase: true }),
  category: { type: String, required: [true, 'Category is required'] },
  price: { type: Number, required: [true, 'Price is required'], min: 0 },
  isVeg: { type: Boolean, default: true },
  containsEgg: { type: Boolean, default: false },
  available: { type: Boolean, default: true },
  description: { type: String, default: '', maxlength: 500 },
  image: text(300),
  preparationTime: { type: Number, default: 15, min: 0 },
  // Variants double as portion sizes (Half / Full, 250 ml / 500 ml).
  variants: [{ name: text(40, { required: true }), price: { type: Number, min: 0, required: true }, isAvailable: { type: Boolean, default: true } }],
  modifierGroups: [{ type: ObjectId, ref: 'ModifierGroup' }],
  taxRule: { type: ObjectId, default: null }, // Settings.tax.rules._id; null uses the default rule
  hsn: text(10),
  station: ref('KitchenStation'), // null uses the category's station
  isCombo: { type: Boolean, default: false },
  comboItems: [{ _id: false, menuItem: ref('MenuItem'), variantId: { type: ObjectId, default: null }, quantity: { type: Number, min: 1, default: 1 } }],
  happyHour: {
    enabled: { type: Boolean, default: false },
    percentOff: { type: Number, min: 0, max: 100, default: 0 },
    days: { type: [Number], default: [0, 1, 2, 3, 4, 5, 6] },
    start: text(5, { default: '16:00' }),
    end: text(5, { default: '19:00' }),
  },
  isArchived: { type: Boolean, default: false },
});
s.index({ branch: 1, category: 1, name: 1 });
s.index({ branch: 1, isArchived: 1, available: 1 });
module.exports = model('MenuItem', s);
