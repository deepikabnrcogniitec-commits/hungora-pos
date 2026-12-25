const { schema, tenant, ref, ObjectId, model } = require('./_base');

// Ingredient use for ONE sold unit of a menu item (optionally of one variant).
const s = schema({
  ...tenant,
  menuItem: ref('MenuItem', { required: true }),
  variantId: { type: ObjectId, default: null },
  ingredients: [{
    _id: false,
    inventory: ref('Inventory', { required: true }),
    quantity: { type: Number, required: true, min: 0 }, // in the ingredient's own stock unit
  }],
});
s.index({ branch: 1, menuItem: 1, variantId: 1 }, { unique: true });
module.exports = model('Recipe', s);
