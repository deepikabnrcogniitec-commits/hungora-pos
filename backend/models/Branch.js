const { schema, text, ref, model } = require('./_base');

const s = schema({
  restaurant: ref('Restaurant', { required: true }),
  name: text(120, { required: [true, 'Branch name is required'] }),
  code: text(8, { uppercase: true, required: true }),
  phone: text(20),
  address: { line1: text(200), line2: text(200), city: text(80), state: text(80), stateCode: text(2), pincode: text(10) },
  gstin: text(15, { uppercase: true }),
  isActive: { type: Boolean, default: true },
});
s.index({ restaurant: 1, code: 1 }, { unique: true });
module.exports = model('Branch', s);
