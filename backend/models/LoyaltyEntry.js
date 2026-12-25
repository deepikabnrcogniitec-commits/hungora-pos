const { schema, tenant, ref, text, model } = require('./_base');

const s = schema({
  ...tenant,
  customer: ref('Customer', { required: true, index: true }),
  order: ref('Order'),
  type: { type: String, enum: ['earn', 'redeem', 'reverse', 'adjust'], required: true },
  points: { type: Number, required: true },
  balanceAfter: Number,
  note: text(200),
  byName: String,
});
module.exports = model('LoyaltyEntry', s);
