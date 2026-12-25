const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateBill } = require('../services/billing');
const { toPaise, allocate, percentOf } = require('../utils/money');

const settings = (o = {}) => ({
  tax: { enabled: true, pricesIncludeTax: false, rules: [{ name: 'GST 5%', rate: 5, isDefault: true }], ...o.tax },
  serviceCharge: { enabled: false, percent: 0, taxable: true, appliesTo: ['dine_in'], ...o.sc },
  rounding: o.rounding || 'none',
});
const item = (price, quantity = 1, x = {}) => ({ price, quantity, taxRate: 5, ...x });
const order = (items, x = {}) => ({ type: 'dine_in', items, ...x });

test('converts rupees to paise without binary drift', () => {
  assert.equal(toPaise(1.005), 101);
  assert.equal(toPaise(0.1 + 0.2), 30);
  assert.equal(toPaise(19.99), 1999);
  assert.throws(() => toPaise('abc'));
});

test('percentages round once, on integers', () => {
  assert.equal(percentOf(9999, 2.5), 250);
  assert.equal(percentOf(101, 50), 51);
});

test('allocation always adds back to the total', () => {
  for (const [t, w] of [[100, [1, 1, 1]], [1, [5, 5]], [999, [3, 7, 11, 13]], [0, [1, 2]]]) {
    assert.equal(allocate(t, w).reduce((a, b) => a + b, 0), t);
  }
});

test('splits GST equally into CGST and SGST', () => {
  const b = calculateBill(order([item(280, 2), item(50, 3)]), settings());
  assert.deepEqual([b.subtotal, b.cgst, b.sgst, b.igst, b.total], [710, 17.75, 17.75, 0, 745.5]);
});

test('charges IGST instead when the supply is inter-state', () => {
  const b = calculateBill(order([item(710)], { interState: true }), settings());
  assert.deepEqual([b.cgst, b.sgst, b.igst, b.total], [0, 0, 35.5, 745.5]);
});

test('taxes each GST rate separately', () => {
  const b = calculateBill(order([item(100), item(200, 1, { taxRate: 18 }), item(50, 1, { taxRate: 0 })]), settings());
  assert.deepEqual(b.taxBreakup.map((t) => [t.rate, t.taxable, t.cgst]), [[0, 50, 0], [5, 100, 2.5], [18, 200, 18]]);
  assert.equal(b.total, 391);
});

test('extracts tax from inclusive prices and never changes the total', () => {
  const b = calculateBill(order([item(105)]), settings({ tax: { pricesIncludeTax: true } }));
  assert.deepEqual([b.taxableAmount, b.cgst, b.sgst, b.total], [100, 2.5, 2.5, 105]);
  for (let p = 1; p < 400; p += 7) {
    const x = calculateBill(order([item(p + 0.37, 3)]), settings({ tax: { pricesIncludeTax: true } }));
    assert.equal(toPaise(x.total), toPaise(p + 0.37) * 3);
    assert.equal(x.cgst, x.sgst);
  }
});

test('applies item, bill, coupon and loyalty discounts before tax', () => {
  const b = calculateBill(order([item(500, 1, { discount: { type: 'percent', value: 10 } }), item(500)], {
    billDiscount: { type: 'flat', value: 50 }, coupon: { type: 'percent', value: 10, minOrder: 500, maxDiscount: 60 }, loyaltyRupees: 40,
  }), settings());
  assert.deepEqual([b.itemDiscount, b.billDiscountAmount, b.couponDiscount, b.loyaltyDiscount, b.discount], [50, 50, 60, 40, 200]);
  assert.equal(b.taxableAmount, 800);
  assert.equal(b.total, 840);
  assert.equal(toPaise(b.lines[0].discountAmount) + toPaise(b.lines[1].discountAmount), 20000);
});

test('ignores a coupon below its minimum order', () => {
  assert.equal(calculateBill(order([item(100)], { coupon: { type: 'flat', value: 50, minOrder: 200 } }), settings()).couponDiscount, 0);
});

test('a discount can never make the bill negative', () => {
  const b = calculateBill(order([item(100)], { billDiscount: { type: 'flat', value: 99999 }, loyaltyRupees: 500 }), settings());
  assert.deepEqual([b.discount, b.total], [100, 0]);
});

test('service charge follows order type, waiver and tax setting', () => {
  const s = settings({ sc: { enabled: true, percent: 10 } });
  assert.deepEqual((({ serviceCharge, cgst, total }) => [serviceCharge, cgst, total])(calculateBill(order([item(100)]), s)), [10, 2.75, 115.5]);
  assert.equal(calculateBill(order([item(100)], { type: 'takeaway' }), s).serviceCharge, 0);
  assert.equal(calculateBill(order([item(100)], { serviceChargeWaived: true }), s).serviceCharge, 0);
  assert.equal(calculateBill(order([item(100)]), settings({ sc: { enabled: true, percent: 10, taxable: false } })).total, 115);
});

test('packaging and delivery charges are added and taxed at the default rate', () => {
  const b = calculateBill(order([item(100)], { type: 'delivery', packagingCharge: 10, deliveryCharge: 30 }), settings());
  assert.deepEqual([b.taxableAmount, b.total], [140, 147]);
});

test('round-off is recorded and the bill adds up', () => {
  const b = calculateBill(order([item(99.99), item(45.5)]), settings({ rounding: 'nearest_rupee' }));
  assert.equal(b.total % 1, 0);
  assert.equal(toPaise(b.taxableAmount) + toPaise(b.tax) + toPaise(b.roundOff), toPaise(b.total));
});

test('cancelled items are not billed', () => {
  assert.equal(calculateBill(order([item(100), item(500, 1, { kitchenStatus: 'cancelled' })]), settings()).subtotal, 100);
});

test('invariants hold for 3,000 random bills', () => {
  let seed = 42;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let i = 0; i < 3000; i += 1) {
    const inclusive = rnd(2) === 0;
    const b = calculateBill(order(
      Array.from({ length: 1 + rnd(8) }, () => item((1 + rnd(99999)) / 100, 1 + rnd(9), { taxRate: [0, 5, 12, 18][rnd(4)], discount: rnd(3) ? null : { type: 'percent', value: rnd(10001) / 100 } })),
      { billDiscount: rnd(2) ? { type: rnd(2) ? 'percent' : 'flat', value: rnd(100) } : null },
    ), settings({ tax: { pricesIncludeTax: inclusive }, sc: { enabled: rnd(2) === 1, percent: rnd(15) }, rounding: rnd(2) ? 'none' : 'nearest_rupee' }));
    assert.equal(toPaise(b.taxableAmount) + toPaise(b.tax) + toPaise(b.roundOff), toPaise(b.total));
    assert.equal(b.cgst, b.sgst);
    assert.ok(b.total >= 0 && b.discount <= b.subtotal);
    assert.ok(Math.abs(b.roundOff) <= 0.5);
  }
});
