const { schema, tenant, text, ObjectId, model } = require('./_base');

const DAYS = [0, 1, 2, 3, 4, 5, 6];
const pct = { type: Number, min: 0, max: 100 };

const s = schema({
  ...tenant,
  tax: {
    enabled: { type: Boolean, default: true },
    pricesIncludeTax: { type: Boolean, default: false },
    // `rate` is the full GST percentage. It is split equally into CGST and SGST, or charged as IGST.
    rules: [{ name: text(60, { required: true }), rate: { ...pct, required: true }, isDefault: { type: Boolean, default: false } }],
  },
  serviceCharge: {
    enabled: { type: Boolean, default: false },
    percent: { ...pct, default: 0 },
    taxable: { type: Boolean, default: true },
    appliesTo: { type: [String], default: ['dine_in'] },
  },
  charges: { packaging: { type: Number, min: 0, default: 0 }, delivery: { type: Number, min: 0, default: 0 } },
  rounding: { type: String, enum: ['none', 'nearest_rupee'], default: 'nearest_rupee' },
  discounts: { maxPercentWithoutApproval: { ...pct, default: 10 } },
  numbering: { orderPrefix: text(8), invoicePrefix: text(8, { default: 'INV' }) },
  day: { timezone: { type: String, default: 'Asia/Kolkata' }, startHour: { type: Number, min: 0, max: 12, default: 0 } },
  receipt: {
    header: text(300),
    footer: text(300, { default: 'Thank you! Please visit again.' }),
    showLogo: { type: Boolean, default: true },
    showGstin: { type: Boolean, default: true },
    showUpiQr: { type: Boolean, default: true },
    autoPrint: { type: Boolean, default: true },
  },
  kot: { autoPrint: { type: Boolean, default: false } },
  printers: [{
    name: text(60, { required: true }),
    connection: { type: String, enum: ['browser', 'network', 'bridge'], default: 'browser' },
    host: text(60),
    port: { type: Number, default: 9100 },
    paperWidth: { type: Number, enum: [58, 80], default: 80 },
    purpose: { type: String, enum: ['receipt', 'kot'], default: 'receipt' },
    stations: [{ type: ObjectId, ref: 'KitchenStation' }],
    isActive: { type: Boolean, default: true },
  }],
  bridgeTokenHash: { type: String, select: false },
  bridgeLastSeenAt: Date,
  payments: {
    cash: { type: Boolean, default: true },
    card: { type: Boolean, default: true },
    upi: { type: Boolean, default: true },
    upiId: text(80),
    upiName: text(80),
  },
  loyalty: {
    enabled: { type: Boolean, default: false },
    pointsPer100: { type: Number, min: 0, default: 1 },
    pointValue: { type: Number, min: 0, default: 1 },
    minRedeem: { type: Number, min: 0, default: 50 },
  },
  // trackStatus off: the kitchen works from paper tickets, so orders complete on payment.
  kitchen: { trackStatus: { type: Boolean, default: true }, warnMinutes: { type: Number, default: 10 }, lateMinutes: { type: Number, default: 20 } },
  inventory: { allowNegativeStock: { type: Boolean, default: true }, expiryAlertDays: { type: Number, default: 3 } },
  tables: { cleaningAfterPayment: { type: Boolean, default: false } },
  notifications: {
    newOrder: { type: Boolean, default: true },
    kitchenReady: { type: Boolean, default: true },
    payment: { type: Boolean, default: true },
    lowStock: { type: Boolean, default: true },
    sound: { type: Boolean, default: true },
  },
  businessHours: {
    type: [{ _id: false, day: { type: Number, enum: DAYS }, open: text(5), close: text(5), closed: { type: Boolean, default: false } }],
    default: () => DAYS.map((day) => ({ day, open: '11:00', close: '23:00', closed: false })),
  },
});
s.index({ branch: 1 }, { unique: true });
module.exports = model('Settings', s);
