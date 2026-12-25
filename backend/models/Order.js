const { mongoose, schema, tenant, ref, text, money, Mixed, ObjectId, model } = require('./_base');

const KITCHEN_STATUS = ['unsent', 'new', 'accepted', 'preparing', 'ready', 'served', 'cancelled', 'queued', 'cooking'];

const orderItemSchema = new mongoose.Schema({
  menuItem: { type: ObjectId, ref: 'MenuItem' },
  name: { type: String, required: true },
  category: String,
  variantId: { type: ObjectId, default: null },
  variantName: text(40),
  modifiers: [{ _id: false, groupId: ObjectId, optionId: ObjectId, name: String, price: Number }],
  comboItems: [{ _id: false, menuItem: ObjectId, variantId: ObjectId, name: String, quantity: Number, station: ObjectId }],
  quantity: { type: Number, required: true, min: 0 },
  price: { type: Number, required: true, min: 0 }, // unit price including modifiers
  basePrice: money(), // before modifiers and happy hour
  happyHour: { type: Boolean, default: false },
  isVeg: Boolean,
  notes: { type: String, default: '', maxlength: 200 },
  taxRate: money(),
  hsn: text(10),
  discount: {
    type: { type: String, enum: ['percent', 'flat', null], default: null },
    value: money(),
    reason: text(120),
  },
  // Calculated by services/billing.js
  gross: money(),
  discountAmount: money(), // item discount + this line's share of bill discounts
  net: money(),
  taxAmount: money(),
  station: ref('KitchenStation'),
  kot: ref('Kot'),
  kotItems: [ObjectId],
  kitchenStatus: { type: String, enum: KITCHEN_STATUS, default: 'unsent' },
  cancelledQty: { type: Number, default: 0 },
  cancelReason: text(200),
  addedBy: ref('User'),
  // Ingredients used per unit sold, kept so a cancellation returns exactly what was taken.
  stockUsed: [{ _id: false, inventory: ObjectId, perUnit: Number }],
}, { _id: true });

const s = schema({
  ...tenant,
  orderNumber: { type: Number, required: true },
  type: { type: String, enum: ['dine_in', 'takeaway', 'delivery', 'online'], required: true },
  status: { type: String, enum: ['held', 'pending', 'preparing', 'ready', 'served', 'completed', 'cancelled'], default: 'pending' },
  table: { type: ObjectId, ref: 'Table' },
  tableNumber: Number,
  guests: { type: Number, min: 1, max: 200 },
  items: [orderItemSchema],
  notes: text(300),
  priority: { type: Boolean, default: false },

  // Bill inputs
  billDiscount: { type: { type: String, enum: ['percent', 'flat', null], default: null }, value: money(), reason: text(120), by: ref('User'), byName: String, fromCustomer: Boolean },
  coupon: { id: ref('Coupon'), code: String },
  loyalty: { points: { type: Number, default: 0 } },
  serviceChargeWaived: { type: Boolean, default: false },
  packagingCharge: money({ min: 0 }),
  deliveryCharge: money({ min: 0 }),
  interState: { type: Boolean, default: false },
  taxOverride: { type: Boolean, default: false }, // platform orders keep the platform's own totals

  // Bill outputs, always calculated on the server
  subtotal: money(),
  itemDiscount: money(),
  billDiscountAmount: money(),
  couponDiscount: money(),
  loyaltyDiscount: money(),
  discount: money(),
  serviceCharge: money(),
  serviceChargePercent: money(),
  taxableAmount: money(),
  taxBreakup: [{ _id: false, rate: Number, taxable: Number, cgst: Number, sgst: Number, igst: Number }],
  cgst: money(),
  sgst: money(),
  igst: money(),
  tax: money(),
  pricesIncludeTax: { type: Boolean, default: false },
  roundOff: money(),
  total: { type: Number, required: true, default: 0 },

  amountPaid: money(),
  amountRefunded: money(),
  paymentMethod: { type: String, enum: ['cash', 'card', 'upi', 'online', 'split', null], default: null },
  paymentStatus: { type: String, enum: ['pending', 'partial', 'paid', 'partially_refunded', 'refunded'], default: 'pending' },
  invoice: ref('Invoice'),
  invoiceNumber: String,
  billedAt: Date,
  billPrints: { type: Number, default: 0 },
  paidAt: Date,
  completedAt: Date,
  cancelledAt: Date,
  cancelReason: text(200),

  waiter: { type: ObjectId, ref: 'User' },
  waiterName: String,
  customer: ref('Customer'),
  customerName: String,
  customerPhone: String,
  deliveryAddress: String,

  platform: { type: String, default: null },
  platformOrderId: String,
  platformStatus: { type: String, enum: ['new', 'accepted', 'rejected', 'ready', 'picked_up', 'cancelled', null], default: null },

  splitFrom: ref('Order'),
  mergedInto: ref('Order'),
  timeline: [{ _id: false, at: { type: Date, default: Date.now }, by: ref('User'), byName: String, event: String, detail: Mixed }],
}, { optimisticConcurrency: true });

s.index({ branch: 1, orderNumber: 1 }, { unique: true });
s.index({ branch: 1, status: 1, createdAt: -1 });
s.index({ branch: 1, createdAt: -1 });
s.index({ branch: 1, paidAt: -1 });
s.index({ branch: 1, table: 1, status: 1 });
s.index({ customer: 1, createdAt: -1 });
s.index({ 'items.kotItems': 1 });
// Stops a repeated webhook from creating the same platform order twice.
s.index({ branch: 1, platform: 1, platformOrderId: 1 }, { unique: true, partialFilterExpression: { platformOrderId: { $type: 'string' } } });

s.virtual('balance').get(function balance() {
  return Math.round(((this.total || 0) - (this.amountPaid || 0)) * 100) / 100;
});
s.set('toJSON', { virtuals: true });

const Order = model('Order', s);
Order.OPEN = ['held', 'pending', 'preparing', 'ready', 'served'];
module.exports = Order;
