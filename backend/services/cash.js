const { Payment, Refund } = require('../models');
const { toPaise, toRupees, sumPaise } = require('../utils/money');

/** What a cash drawer should hold: the float, plus cash taken, less refunds and cash paid out. */
const reconcile = async (s) => {
  const [paid, refunds] = await Promise.all([Payment.find({ cashSession: s._id, status: 'succeeded' }).lean(), Refund.find({ cashSession: s._id }).lean()]);
  const by = (m) => toRupees(sumPaise(paid.filter((p) => p.method === m), (p) => p.amount));
  const cashRefunds = toRupees(sumPaise(refunds.filter((r) => r.method === 'cash'), (r) => r.amount));
  const inOut = s.entries.reduce((t, e) => t + (e.type === 'in' ? 1 : -1) * toPaise(e.amount), 0);
  const totals = { cash: by('cash'), card: by('card'), upi: by('upi'), online: by('online'), cashRefunds };
  return { totals, expectedCash: toRupees(toPaise(s.openingFloat) + toPaise(totals.cash) - toPaise(cashRefunds) + inOut), payments: paid.length };
};

module.exports = { reconcile };
