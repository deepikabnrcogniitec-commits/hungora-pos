const { schema, tenant, ref, text, model } = require('./_base');

// A cash drawer from opening float to closing count.
const s = schema({
  ...tenant,
  status: { type: String, enum: ['open', 'closed'], default: 'open' },
  openedBy: ref('User'), openedByName: String,
  openingFloat: { type: Number, min: 0, required: true },
  entries: [{ _id: false, type: { type: String, enum: ['in', 'out'] }, amount: Number, reason: text(120), byName: String, at: { type: Date, default: Date.now } }],
  closedBy: ref('User'), closedByName: String, closedAt: Date,
  expectedCash: Number, countedCash: Number, difference: Number,
  totals: { cash: Number, card: Number, upi: Number, online: Number, cashRefunds: Number },
  notes: text(300),
});
// Only one open drawer per branch.
s.index({ branch: 1, status: 1 }, { unique: true, partialFilterExpression: { status: 'open' } });
s.index({ branch: 1, createdAt: -1 });
module.exports = model('CashSession', s);
