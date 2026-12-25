const { toPaise, toRupees, toBps, percentOf, allocate } = require('../utils/money');

const discountFor = (base, d) => {
  if (!d?.type || !d.value) return 0;
  const amount = d.type === 'percent' ? percentOf(base, d.value) : toPaise(d.value);
  return Math.min(Math.max(amount, 0), base);
};

const couponAmount = (base, coupon) => {
  if (!coupon || base < toPaise(coupon.minOrder || 0)) return 0;
  const amount = discountFor(base, coupon);
  return coupon.maxDiscount ? Math.min(amount, toPaise(coupon.maxDiscount)) : amount;
};

/**
 * Work out a bill. Pure function: no database, integer paise throughout.
 *
 * Order of steps:
 *   1. line gross = unit price x quantity, less the line's own discount
 *   2. bill discount, then coupon, then loyalty, shared across lines in proportion
 *   3. service, packaging and delivery charges
 *   4. GST per rate, on the discounted value; CGST and SGST are always equal
 *   5. rounding, shown as its own line
 *
 * @param order    { type, items, billDiscount, coupon (full record), loyaltyRupees, serviceChargeWaived, packagingCharge, deliveryCharge, interState }
 * @param settings branch settings
 */
const calculateBill = (order, settings) => {
  const taxOn = settings.tax?.enabled !== false;
  const inclusive = Boolean(settings.tax?.pricesIncludeTax);
  const defaultRate = settings.tax?.rules?.find((r) => r.isDefault)?.rate ?? 0;

  const lines = order.items.map((item) => {
    const cancelled = item.kitchenStatus === 'cancelled';
    const gross = cancelled ? 0 : toPaise(item.price) * item.quantity;
    const own = discountFor(gross, item.discount);
    return { gross, own, shared: 0, net: gross - own, rate: taxOn ? toBps(item.taxRate) : 0 };
  });

  const subtotal = lines.reduce((s, l) => s + l.gross, 0);
  const itemDiscount = lines.reduce((s, l) => s + l.own, 0);
  let base = subtotal - itemDiscount;

  const billDiscount = discountFor(base, order.billDiscount);
  base -= billDiscount;
  const couponDiscount = Math.min(couponAmount(base, order.coupon), base);
  base -= couponDiscount;
  const loyaltyDiscount = Math.min(toPaise(order.loyaltyRupees || 0), base);
  base -= loyaltyDiscount;

  const shares = allocate(billDiscount + couponDiscount + loyaltyDiscount, lines.map((l) => l.net));
  lines.forEach((l, i) => { l.shared = shares[i]; l.net -= shares[i]; });

  const sc = settings.serviceCharge || {};
  const scApplies = sc.enabled && !order.serviceChargeWaived && (sc.appliesTo || []).includes(order.type);
  const serviceCharge = scApplies ? percentOf(base, sc.percent) : 0;
  const hasItems = subtotal > 0;
  const packaging = hasItems ? toPaise(order.packagingCharge || 0) : 0;
  const delivery = hasItems ? toPaise(order.deliveryCharge || 0) : 0;

  // Group by GST rate and tax each group once, so rounding happens a single time per rate.
  const groups = new Map();
  const add = (rate, amount) => amount && groups.set(rate, (groups.get(rate) || 0) + amount);
  lines.forEach((l) => add(l.rate, l.net));
  const chargeRate = taxOn ? toBps(defaultRate) : 0;
  add(sc.taxable === false ? 0 : chargeRate, serviceCharge);
  add(chargeRate, packaging + delivery);

  const taxBreakup = [];
  let taxable = 0;
  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  for (const [rate, amount] of [...groups].sort((a, b) => a[0] - b[0])) {
    let g = { taxable: amount, cgst: 0, sgst: 0, igst: 0 };
    if (rate > 0) {
      const full = inclusive ? amount - Math.round((amount * 10000) / (10000 + rate)) : (amount * rate) / 10000;
      if (order.interState) g.igst = Math.round(full);
      else g.cgst = g.sgst = Math.round(full / 2);
      if (inclusive) g.taxable = amount - g.cgst - g.sgst - g.igst;
    }
    taxable += g.taxable;
    cgst += g.cgst;
    sgst += g.sgst;
    igst += g.igst;
    taxBreakup.push({ rate: rate / 100, taxable: toRupees(g.taxable), cgst: toRupees(g.cgst), sgst: toRupees(g.sgst), igst: toRupees(g.igst) });
  }

  const tax = cgst + sgst + igst;
  const exact = taxable + tax;
  const total = settings.rounding === 'none' ? exact : Math.round(exact / 100) * 100;

  return {
    lines: lines.map((l) => {
      const lineTax = inclusive ? l.net - Math.round((l.net * 10000) / (10000 + l.rate)) : Math.round((l.net * l.rate) / 10000);
      return { gross: toRupees(l.gross), discountAmount: toRupees(l.own + l.shared), net: toRupees(inclusive ? l.net - lineTax : l.net), taxAmount: toRupees(lineTax) };
    }),
    subtotal: toRupees(subtotal),
    itemDiscount: toRupees(itemDiscount),
    billDiscountAmount: toRupees(billDiscount),
    couponDiscount: toRupees(couponDiscount),
    loyaltyDiscount: toRupees(loyaltyDiscount),
    discount: toRupees(itemDiscount + billDiscount + couponDiscount + loyaltyDiscount),
    serviceCharge: toRupees(serviceCharge),
    serviceChargePercent: scApplies ? sc.percent : 0,
    taxableAmount: toRupees(taxable),
    taxBreakup,
    cgst: toRupees(cgst),
    sgst: toRupees(sgst),
    igst: toRupees(igst),
    tax: toRupees(tax),
    pricesIncludeTax: inclusive,
    roundOff: toRupees(total - exact),
    total: toRupees(total),
  };
};

/** Discount as a percentage of the bill before discounts; used for the approval limit. */
const manualDiscountPercent = (bill) => (bill.subtotal ? ((bill.itemDiscount + bill.billDiscountAmount) / bill.subtotal) * 100 : 0);

module.exports = { calculateBill, manualDiscountPercent };
