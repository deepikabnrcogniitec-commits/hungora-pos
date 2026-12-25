const { schema, ref, text, model } = require('./_base');

// Customers belong to the restaurant, so loyalty works across its branches.
const s = schema({
  restaurant: ref('Restaurant', { required: true }),
  name: text(80, { required: [true, 'Customer name is required'] }),
  phone: { type: String, trim: true, match: [/^\+?[0-9]{7,15}$/, 'Enter a valid mobile number'], required: true },
  email: text(120, { lowercase: true }),
  address: text(300),
  birthday: Date,
  preferences: text(300),
  tags: [String],
  marketingConsent: { type: Boolean, default: false },
  discountPercent: { type: Number, default: 0, min: 0, max: 100 }, // offered on every bill, set by a manager
  loyaltyPoints: { type: Number, default: 0, min: 0 },
  totalSpent: { type: Number, default: 0 },
  visits: { type: Number, default: 0 },
  firstVisitAt: Date,
  lastVisitAt: Date,
  isActive: { type: Boolean, default: true },
});
s.index({ restaurant: 1, phone: 1 }, { unique: true });
s.index({ restaurant: 1, name: 1 });
s.index({ restaurant: 1, lastVisitAt: -1 });
module.exports = model('Customer', s);
