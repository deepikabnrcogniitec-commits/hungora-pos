const QRCode = require('qrcode');
const { Invoice, Refund } = require('../models');
const orders = require('./orders');
const { getSettings } = require('./settings');
const { sellerFor, lineDetail, METHOD_LABEL } = require('./payments');
const { currencyOf } = require('../utils/currency');
const { toPaise, toRupees } = require('../utils/money');

const upiLink = (settings, seller, amount, orderLabel) => {
  const { upiId, upiName, upi } = settings.payments || {};
  if (settings.currency !== 'INR' || !upiId || upi === false || amount <= 0) return null;
  return `upi://pay?${new URLSearchParams({ pa: upiId, pn: upiName || seller.name, am: amount.toFixed(2), cu: 'INR', tn: `Order ${orderLabel}` })}`;
};

/** One description of the bill, used by the screen, browser print, thermal print and PDF. */
const receiptData = async (scope, id, { duplicate = false } = {}) => {
  const settings = await getSettings(scope);
  const order = await orders.loadOrder(scope, id);
  const invoice = order.invoice ? await Invoice.findById(order.invoice).lean() : null;
  const seller = invoice?.seller || (await sellerFor(scope));
  const b = invoice?.totals || order;
  const rows = [{ label: 'Subtotal', amount: b.subtotal }];
  const less = (label, v) => v > 0 && rows.push({ label, amount: -v });
  less('Item discounts', b.itemDiscount);
  less('Bill discount', b.billDiscountAmount);
  less(order.coupon?.code ? `Coupon ${order.coupon.code}` : 'Coupon', b.couponDiscount);
  less('Loyalty points', b.loyaltyDiscount);
  if (b.serviceCharge > 0) rows.push({ label: `Service charge (${b.serviceChargePercent}%)`, amount: b.serviceCharge });
  if (b.packagingCharge > 0) rows.push({ label: 'Packaging', amount: b.packagingCharge });
  if (b.deliveryCharge > 0) rows.push({ label: 'Delivery', amount: b.deliveryCharge });
  for (const t of (invoice?.taxBreakup || order.taxBreakup).filter((x) => x.rate > 0)) {
    const suffix = b.pricesIncludeTax ? ' incl.' : '';
    if (t.igst) rows.push({ label: `IGST ${t.rate}%${suffix}`, amount: t.igst, info: b.pricesIncludeTax });
    else rows.push({ label: `CGST ${t.rate / 2}%${suffix}`, amount: t.cgst, info: b.pricesIncludeTax }, { label: `SGST ${t.rate / 2}%${suffix}`, amount: t.sgst, info: b.pricesIncludeTax });
  }
  if (order.taxOverride && order.tax > 0) rows.push({ label: `GST (paid by ${order.platform})`, amount: order.tax });
  if (b.roundOff) rows.push({ label: 'Round off', amount: b.roundOff });

  const paid = await orders.paymentsFor(order._id);
  const refunds = await Refund.find({ order: order._id }).lean();
  const payments = paid.flatMap((p) => [
    { label: `${METHOD_LABEL[p.method]}${p.reference ? ` (${p.reference})` : ''}`, amount: p.amount },
    ...(p.change > 0 ? [{ label: 'Cash received', amount: p.received }, { label: 'Change', amount: p.change }] : []),
  ]);
  refunds.forEach((r) => payments.push({ label: `Refund (${METHOD_LABEL[r.method] || r.method})`, amount: -r.amount }));
  const balance = invoice ? 0 : Math.max(0, toRupees(toPaise(order.total) - toPaise(order.amountPaid)));
  const orderLabel = `${settings.numbering?.orderPrefix || ''}${order.orderNumber}`;
  const link = settings.receipt?.showUpiQr && order.status !== 'cancelled' ? upiLink(settings, seller, balance, orderLabel) : null;
  return {
    currency: currencyOf(settings.currency),
    title: invoice ? (seller.gstin ? 'TAX INVOICE' : 'INVOICE') : 'BILL', duplicate: duplicate && order.billPrints > 0,
    orderId: order._id, orderLabel, invoiceNumber: invoice?.number || null, at: invoice?.issuedAt || new Date(), type: order.type, table: order.tableNumber, server: order.waiterName,
    seller: settings.receipt?.showGstin === false ? { ...seller, gstin: '' } : seller,
    customer: { name: order.customerName, phone: order.customerPhone, address: order.deliveryAddress },
    lines: invoice?.lines || order.items.filter((i) => i.kitchenStatus !== 'cancelled').map((i) => ({ name: i.name, detail: lineDetail(i), quantity: i.quantity, price: i.price, gross: i.gross })),
    bill: { rows, total: b.total }, payments, balance, upiLink: link, upiQr: link ? await QRCode.toDataURL(link, { margin: 1, width: 220 }) : null,
    header: settings.receipt?.header, footer: settings.receipt?.footer, showLogo: settings.receipt?.showLogo, timezone: settings.day?.timezone,
  };
};

module.exports = { receiptData };
