const { z, id, money, text, required, ymd, optionalPhone, bool, page } = require('./common');

const TYPES = ['dine_in', 'takeaway', 'delivery'];
const qty = z.coerce.number().int().min(1).max(999);
const approval = z.object({ username: required(60), password: z.string().min(1).max(128) }).optional();
// Price and name may be present (the original client sent them) but are dropped here: the server prices from the menu.
const item = z.object({ menuItem: id, variantId: id.nullish(), modifiers: z.array(id).max(30).optional(), quantity: qty, notes: text(200).optional() });
const items = z.array(item).min(1, 'Add at least one item').max(100);
const customer = { customerId: id.nullish(), customerName: text(80).optional(), customerPhone: optionalPhone, deliveryAddress: text(300).optional() };
const orderRef = z.object({ id: z.string().regex(/^([0-9a-fA-F]{24}|\d{1,9})$/, 'Invalid order') });
const reason = required(200);
const key = z.string().min(8).max(80);
const payment = z.object({ method: z.enum(['cash', 'card', 'upi', 'online']), amount: money.refine((n) => n > 0, 'Enter an amount'), received: money.optional(), reference: text(80).optional() });

module.exports = {
  ref: { params: orderRef },
  itemRef: orderRef.extend({ itemId: id }),
  create: { body: z.object({ type: z.enum(TYPES), tableId: id.nullish(), items, guests: z.coerce.number().int().min(1).max(200).optional(), notes: text(300).optional(), hold: z.boolean().optional(), sendToKitchen: z.boolean().optional(), priority: z.boolean().optional(), packagingCharge: money.optional(), deliveryCharge: money.optional(), ...customer }) },
  list: { query: z.object({ ...page, type: z.enum([...TYPES, 'online']).optional(), status: text(80).optional(), paymentStatus: z.enum(['pending', 'partial', 'paid', 'partially_refunded', 'refunded']).optional(), date: ymd.optional(), from: ymd.optional(), to: ymd.optional(), tableId: id.optional(), customer: id.optional(), open: bool.optional() }) },
  addItems: { params: orderRef, body: z.object({ items, sendToKitchen: z.boolean().optional() }) },
  updateItem: { body: z.object({ quantity: z.coerce.number().int().min(0).max(999).optional(), notes: text(200).optional() }) },
  cancelItem: { body: z.object({ quantity: qty.optional(), reason, approval }) },
  cancel: { params: orderRef, body: z.object({ reason, approval }) },
  details: { params: orderRef, body: z.object({ guests: z.coerce.number().int().min(1).max(200).optional(), notes: text(300).optional(), priority: z.boolean().optional(), packagingCharge: money.optional(), deliveryCharge: money.optional(), interState: z.boolean().optional(), serviceChargeWaived: z.boolean().optional(), removeCustomer: z.boolean().optional(), ...customer }) },
  discount: { params: orderRef, body: z.object({ itemId: id.optional(), type: z.enum(['percent', 'flat']), value: money, reason: text(120).default(''), approval }).refine((b) => b.value === 0 || b.reason, { message: 'Give a reason for the discount', path: ['reason'] }) },
  coupon: { params: orderRef, body: z.object({ code: text(20) }) },
  loyalty: { params: orderRef, body: z.object({ points: z.coerce.number().int().min(0).max(1_000_000) }) },
  split: { params: orderRef, body: z.object({ items: z.array(z.object({ itemId: id, quantity: qty })).min(1) }) },
  merge: { params: orderRef, body: z.object({ orderIds: z.array(id).min(1).max(20) }) },
  transfer: { params: orderRef, body: z.object({ tableId: id }) },
  send: { params: orderRef, body: z.object({ sendToKitchen: z.boolean().optional() }) },
  pay: { params: orderRef, body: z.object({ idempotencyKey: key, payments: z.array(payment).max(10) }) },
  refund: { params: orderRef, body: z.object({ paymentId: id, amount: money.refine((n) => n > 0, 'Enter an amount'), reason, reference: text(80).optional(), idempotencyKey: key, approval }) },
  approval,
};
