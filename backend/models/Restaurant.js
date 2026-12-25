const { schema, text, model } = require('./_base');
const { CURRENCIES } = require('../utils/currency');

const address = { line1: text(200), line2: text(200), city: text(80), state: text(80), stateCode: text(2), pincode: text(10) };

module.exports = model('Restaurant', schema({
  name: text(120, { required: [true, 'Restaurant name is required'] }),
  legalName: text(160),
  logoUrl: text(300),
  phone: text(20),
  email: text(120),
  website: text(200),
  address,
  gstin: text(15, { uppercase: true }),
  fssai: text(20),
  currency: { type: String, enum: Object.keys(CURRENCIES), default: 'INR' },
  isSample: { type: Boolean, default: false }, // practice data, labelled on every screen
  isActive: { type: Boolean, default: true },
}));
