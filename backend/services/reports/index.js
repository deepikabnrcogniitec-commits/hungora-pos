const { Order, Payment, Refund, StockMovement, Inventory, MenuItem, MenuCategory, Table, IntegrationLog, Purchase } = require('../../models');
const { dayRange } = require('../../utils/dates');
const { currencyOf } = require('../../utils/currency');

/**
 * Every report returns { columns, rows, totals, note }, so the screen, CSV, Excel
 * and PDF all show the same numbers.
 *
 * Sales are counted on the business day a bill was paid. Cancelled orders are never sales.
 */
const r2 = (n) => Math.round((n || 0) * 100) / 100;
const PAID = ['paid', 'partially_refunded', 'refunded'];
const paidMatch = (c) => ({ branch: c.branch, paidAt: c.range, paymentStatus: { $in: PAID }, status: { $ne: 'cancelled' }, ...(c.type && { type: c.type }) });

const shifted = (c, field) => ({ $subtract: [field, (c.opts.dayStartHour || 0) * 3600e3] });
const period = (c, field) => ({ $dateToString: { format: { day: '%Y-%m-%d', week: '%G-W%V', month: '%Y-%m' }[c.group || 'day'], date: shifted(c, field), timezone: c.opts.timezone } });
const live = { $match: { 'items.kitchenStatus': { $ne: 'cancelled' } } };

const col = (key, label, type = 'text') => ({ key, label, type });
const total = (rows, keys) => Object.fromEntries(keys.map((k) => [k, r2(rows.reduce((s, r) => s + (r[k] || 0), 0))]));

const refundsBy = async (c) => new Map((await Refund.aggregate([{ $match: { branch: c.branch, createdAt: c.range } }, { $group: { _id: period(c, '$createdAt'), amount: { $sum: '$amount' }, count: { $sum: 1 } } }])).map((r) => [r._id, r]));

const itemRows = (c, group) => Order.aggregate([
  { $match: paidMatch(c) }, { $unwind: '$items' }, live,
  { $group: { _id: group, name: { $first: '$items.name' }, variant: { $first: '$items.variantName' }, category: { $first: '$items.category' }, quantity: { $sum: '$items.quantity' }, gross: { $sum: '$items.gross' }, discount: { $sum: '$items.discountAmount' }, net: { $sum: '$items.net' }, orders: { $addToSet: '$_id' } } },
]);

const reports = {
  sales: {
    title: 'Sales summary', group: true,
    run: async (c) => {
      const rows = await Order.aggregate([{ $match: paidMatch(c) }, { $group: {
        _id: period(c, '$paidAt'), orders: { $sum: 1 }, subtotal: { $sum: '$subtotal' }, discount: { $sum: '$discount' }, charges: { $sum: { $add: ['$serviceCharge', '$packagingCharge', '$deliveryCharge'] } }, tax: { $sum: '$tax' }, roundOff: { $sum: '$roundOff' }, total: { $sum: '$total' },
      } }]);
      const refunds = await refundsBy(c);
      const all = [...new Set([...rows.map((r) => r._id), ...refunds.keys()])].sort();
      const out = all.map((p) => {
        const s = rows.find((r) => r._id === p) || {};
        const refund = r2(refunds.get(p)?.amount);
        return { period: p, orders: s.orders || 0, subtotal: r2(s.subtotal), discount: r2(s.discount), charges: r2(s.charges), tax: r2(s.tax), roundOff: r2(s.roundOff), total: r2(s.total), refunds: refund, net: r2(r2(s.total) - refund), average: s.orders ? r2(s.total / s.orders) : 0 };
      });
      const t = total(out, ['orders', 'subtotal', 'discount', 'charges', 'tax', 'roundOff', 'total', 'refunds', 'net']);
      return { columns: [col('period', 'Period'), col('orders', 'Bills', 'number'), col('subtotal', 'Items', 'money'), col('discount', 'Discounts', 'money'), col('charges', 'Charges', 'money'), col('tax', 'GST', 'money'), col('roundOff', 'Round off', 'money'), col('total', 'Sales', 'money'), col('refunds', 'Refunds', 'money'), col('net', 'Net sales', 'money'), col('average', 'Avg bill', 'money')], rows: out, totals: { ...t, average: t.orders ? r2(t.total / t.orders) : 0 } };
    },
  },
  orders: {
    title: 'Order report', paged: true,
    run: async (c) => {
      const filter = { branch: c.branch, createdAt: c.range, ...(c.type && { type: c.type }), ...(c.status && { status: c.status }) };
      const q = Order.find(filter).select('orderNumber invoiceNumber createdAt type tableNumber status paymentStatus waiterName customerName subtotal discount tax total').sort({ createdAt: -1 });
      if (c.limit) q.skip((c.page - 1) * c.limit).limit(c.limit);
      const [rows, count, sums] = await Promise.all([q.lean(), Order.countDocuments(filter), Order.aggregate([{ $match: { ...filter, status: c.status || { $ne: 'cancelled' } } }, { $group: { _id: null, subtotal: { $sum: '$subtotal' }, discount: { $sum: '$discount' }, tax: { $sum: '$tax' }, total: { $sum: '$total' } } }])]);
      const s = sums[0] || {};
      return { columns: [col('orderNumber', 'Order'), col('invoiceNumber', 'Invoice'), col('createdAt', 'Opened', 'datetime'), col('type', 'Type', 'label'), col('tableNumber', 'Table'), col('status', 'Status', 'label'), col('paymentStatus', 'Payment', 'label'), col('waiterName', 'Staff'), col('discount', 'Discount', 'money'), col('tax', 'GST', 'money'), col('total', 'Total', 'money')], rows, count, totals: { discount: r2(s.discount), tax: r2(s.tax), total: r2(s.total) }, note: 'The total leaves out cancelled orders.', link: 'orders' };
    },
  },
  payments: {
    title: 'Payment report',
    run: async (c) => {
      const [paid, refunded] = await Promise.all([
        Payment.aggregate([{ $match: { branch: c.branch, createdAt: c.range, status: 'succeeded' } }, { $group: { _id: '$method', count: { $sum: 1 }, amount: { $sum: '$amount' } } }]),
        Refund.aggregate([{ $match: { branch: c.branch, createdAt: c.range } }, { $group: { _id: '$method', refunds: { $sum: '$amount' } } }]),
      ]);
      const platform = await Order.aggregate([{ $match: { branch: c.branch, paidAt: c.range, type: 'online', status: { $ne: 'cancelled' } } }, { $group: { _id: '$platform', count: { $sum: 1 }, amount: { $sum: '$total' } } }]);
      const rows = [...new Set([...paid.map((p) => p._id), ...refunded.map((p) => p._id)])].sort().map((m) => {
        const p = paid.find((x) => x._id === m) || { count: 0, amount: 0 };
        const refunds = r2(refunded.find((x) => x._id === m)?.refunds);
        return { method: { upi: 'UPI' }[m] || m, count: p.count, amount: r2(p.amount), refunds, net: r2(p.amount - refunds) };
      });
      platform.forEach((p) => rows.push({ method: `Collected by ${p._id}`, count: p.count, amount: r2(p.amount), refunds: 0, net: r2(p.amount) }));
      return { columns: [col('method', 'Method', 'label'), col('count', 'Payments', 'number'), col('amount', 'Received', 'money'), col('refunds', 'Refunded', 'money'), col('net', 'Net', 'money')], rows, totals: total(rows, ['count', 'amount', 'refunds', 'net']) };
    },
  },
  gst: {
    title: 'GST report',
    run: async (c) => {
      const mine = await Order.aggregate([{ $match: { ...paidMatch(c), taxOverride: { $ne: true } } }, { $unwind: '$taxBreakup' }, { $group: { _id: '$taxBreakup.rate', bills: { $sum: 1 }, taxable: { $sum: '$taxBreakup.taxable' }, cgst: { $sum: '$taxBreakup.cgst' }, sgst: { $sum: '$taxBreakup.sgst' }, igst: { $sum: '$taxBreakup.igst' } } }, { $sort: { _id: 1 } }]);
      const old = await Order.aggregate([{ $match: { ...paidMatch(c), taxOverride: { $ne: true }, 'taxBreakup.0': { $exists: false }, tax: { $gt: 0 } } }, { $group: { _id: null, bills: { $sum: 1 }, taxable: { $sum: '$subtotal' }, tax: { $sum: '$tax' } } }]);
      const platform = await Order.aggregate([{ $match: { ...paidMatch(c), taxOverride: true } }, { $group: { _id: '$platform', bills: { $sum: 1 }, taxable: { $sum: '$taxableAmount' }, tax: { $sum: '$tax' } } }]);
      const rows = mine.map((r) => ({ rate: `GST ${r._id}%`, bills: r.bills, taxable: r2(r.taxable), cgst: r2(r.cgst), sgst: r2(r.sgst), igst: r2(r.igst), tax: r2(r.cgst + r.sgst + r.igst) }));
      old.forEach((r) => rows.push({ rate: 'Bills from the earlier app', bills: r.bills, taxable: r2(r.taxable), cgst: r2(r.tax / 2), sgst: r2(r.tax / 2), igst: 0, tax: r2(r.tax) }));
      const totals = total(rows, ['taxable', 'cgst', 'sgst', 'igst', 'tax']);
      platform.forEach((r) => rows.push({ rate: `Via ${r._id} (GST paid by platform)`, bills: r.bills, taxable: r2(r.taxable), cgst: 0, sgst: 0, igst: 0, tax: r2(r.tax), info: true }));
      const [ref] = await Refund.aggregate([{ $match: { branch: c.branch, createdAt: c.range } }, { $group: { _id: null, amount: { $sum: '$amount' } } }]);
      return { columns: [col('rate', 'Rate'), col('bills', 'Bills', 'number'), col('taxable', 'Taxable value', 'money'), col('cgst', 'CGST', 'money'), col('sgst', 'SGST', 'money'), col('igst', 'IGST', 'money'), col('tax', 'Total GST', 'money')], rows, totals, note: `Totals cover GST you collected yourself; platform rows are for information. Refunds of ${c.symbol}${r2(ref?.amount).toFixed(2)} were made in this period and may need credit notes. Check the return with your accountant.` };
    },
  },
  discounts: {
    title: 'Discount report', paged: true,
    run: async (c) => {
      const filter = { ...paidMatch(c), discount: { $gt: 0 } };
      const rows = (await Order.find(filter).sort({ paidAt: -1 }).lean()).map((o) => ({
        _id: o._id, orderNumber: o.orderNumber, paidAt: o.paidAt, item: o.itemDiscount, bill: o.billDiscountAmount, coupon: o.couponDiscount, couponCode: o.coupon?.code, loyalty: o.loyaltyDiscount, discount: o.discount,
        percent: r2((o.discount / o.subtotal) * 100), by: o.billDiscount?.byName || o.timeline?.find((t) => t.event === 'discount')?.byName, reason: o.billDiscount?.reason || o.items.find((i) => i.discount?.reason)?.discount.reason || '',
      }));
      return { columns: [col('orderNumber', 'Order'), col('paidAt', 'Paid', 'datetime'), col('item', 'Items', 'money'), col('bill', 'Bill', 'money'), col('coupon', 'Coupon', 'money'), col('loyalty', 'Points', 'money'), col('discount', 'Total', 'money'), col('percent', '% of bill', 'number'), col('by', 'Given by'), col('reason', 'Reason')], rows, totals: total(rows, ['item', 'bill', 'coupon', 'loyalty', 'discount']), link: 'orders' };
    },
  },
  refunds: {
    title: 'Refund report', paged: true,
    run: async (c) => {
      const rows = await Refund.find({ branch: c.branch, createdAt: c.range }).sort({ createdAt: -1 }).lean();
      return { columns: [col('orderNumber', 'Order'), col('invoiceNumber', 'Invoice'), col('createdAt', 'Refunded', 'datetime'), col('method', 'Method', 'label'), col('status', 'Status', 'label'), col('byName', 'By'), col('reason', 'Reason'), col('reference', 'Reference'), col('amount', 'Amount', 'money')], rows: rows.map((r) => ({ ...r, _id: r.order })), totals: total(rows, ['amount']), link: 'orders' };
    },
  },
  items: {
    title: 'Item-wise sales', paged: true,
    run: async (c) => {
      const cats = new Map((await MenuCategory.find({ branch: c.branch }).lean()).map((x) => [x.key, x.name]));
      const raw = await itemRows(c, { m: { $ifNull: ['$items.menuItem', '$items.name'] }, v: '$items.variantId' });
      const sum = raw.reduce((s, r) => s + r.net, 0);
      const rows = raw.map((r) => ({ name: r.variant ? `${r.name} (${r.variant})` : r.name, category: cats.get(r.category) || r.category || 'Other', quantity: r.quantity, orders: r.orders.length, gross: r2(r.gross), discount: r2(r.discount), net: r2(r.net), share: sum ? r2((r.net / sum) * 100) : 0 })).sort((a, b) => b.net - a.net || a.name.localeCompare(b.name));
      return { columns: [col('name', 'Item'), col('category', 'Category'), col('quantity', 'Sold', 'number'), col('orders', 'Bills', 'number'), col('gross', 'Gross', 'money'), col('discount', 'Discount', 'money'), col('net', 'Net before GST', 'money'), col('share', '% of sales', 'number')], rows, totals: total(rows, ['quantity', 'gross', 'discount', 'net']) };
    },
  },
  categories: {
    title: 'Category-wise sales',
    run: async (c) => {
      const cats = new Map((await MenuCategory.find({ branch: c.branch }).lean()).map((x) => [x.key, x.name]));
      const raw = await itemRows(c, '$items.category');
      const sum = raw.reduce((s, r) => s + r.net, 0);
      const rows = raw.map((r) => ({ category: cats.get(r._id) || r._id || 'Other', quantity: r.quantity, orders: r.orders.length, gross: r2(r.gross), discount: r2(r.discount), net: r2(r.net), share: sum ? r2((r.net / sum) * 100) : 0 })).sort((a, b) => b.net - a.net);
      return { columns: [col('category', 'Category'), col('quantity', 'Items sold', 'number'), col('orders', 'Bills', 'number'), col('gross', 'Gross', 'money'), col('discount', 'Discount', 'money'), col('net', 'Net before GST', 'money'), col('share', '% of sales', 'number')], rows, totals: total(rows, ['quantity', 'gross', 'discount', 'net']) };
    },
  },
  slow_items: {
    title: 'Slow-moving items', paged: true,
    run: async (c) => {
      const [menu, sold] = await Promise.all([MenuItem.find({ branch: c.branch, isArchived: { $ne: true } }).lean(), itemRows(c, '$items.menuItem')]);
      const map = new Map(sold.map((s) => [String(s._id), s]));
      const last = new Map((await Order.aggregate([{ $match: { branch: c.branch, paidAt: { $ne: null } } }, { $unwind: '$items' }, { $group: { _id: '$items.menuItem', at: { $max: '$paidAt' } } }])).map((x) => [String(x._id), x.at]));
      const rows = menu.map((m) => ({ name: m.name, category: m.category.replace(/_/g, ' '), price: m.price, quantity: map.get(String(m._id))?.quantity || 0, net: r2(map.get(String(m._id))?.net), lastSold: last.get(String(m._id)) || null, available: m.available ? 'Yes' : 'No' })).sort((a, b) => a.quantity - b.quantity || a.name.localeCompare(b.name));
      return { columns: [col('name', 'Item'), col('category', 'Category', 'label'), col('price', 'Price', 'money'), col('quantity', 'Sold', 'number'), col('net', 'Net sales', 'money'), col('lastSold', 'Last sold', 'datetime'), col('available', 'On menu')], rows, totals: {} };
    },
  },
  staff: {
    title: 'Staff performance',
    run: async (c) => {
      const [sales, all, collected] = await Promise.all([
        Order.aggregate([{ $match: { ...paidMatch(c), waiter: { $ne: null } } }, { $group: { _id: '$waiter', name: { $last: '$waiterName' }, bills: { $sum: 1 }, sales: { $sum: '$total' }, discount: { $sum: '$discount' }, guests: { $sum: '$guests' } } }]),
        Order.aggregate([{ $match: { branch: c.branch, createdAt: c.range, waiter: { $ne: null } } }, { $group: { _id: '$waiter', name: { $last: '$waiterName' }, cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } } } }]),
        Payment.aggregate([{ $match: { branch: c.branch, createdAt: c.range, status: 'succeeded' } }, { $group: { _id: '$by', name: { $last: '$byName' }, collected: { $sum: '$amount' } } }]),
      ]);
      const ids = new Map([...sales, ...all, ...collected].map((x) => [String(x._id), x.name]));
      const rows = [...ids].map(([id, name]) => {
        const s = sales.find((x) => String(x._id) === id) || {};
        return { name: name || 'Unknown', bills: s.bills || 0, guests: s.guests || 0, sales: r2(s.sales), average: s.bills ? r2(s.sales / s.bills) : 0, discount: r2(s.discount), cancelled: all.find((x) => String(x._id) === id)?.cancelled || 0, collected: r2(collected.find((x) => String(x._id) === id)?.collected) };
      }).sort((a, b) => b.sales - a.sales);
      return { columns: [col('name', 'Staff'), col('bills', 'Bills', 'number'), col('guests', 'Guests', 'number'), col('sales', 'Sales', 'money'), col('average', 'Avg bill', 'money'), col('discount', 'Discounts', 'money'), col('cancelled', 'Cancelled orders', 'number'), col('collected', 'Payments taken', 'money')], rows, totals: total(rows, ['bills', 'guests', 'sales', 'discount', 'cancelled', 'collected']) };
    },
  },
  inventory: {
    title: 'Stock and usage', paged: true,
    run: async (c) => {
      const [items, moves] = await Promise.all([
        Inventory.find({ branch: c.branch, isArchived: { $ne: true } }).sort({ name: 1 }).lean(),
        StockMovement.aggregate([{ $match: { branch: c.branch, createdAt: c.range } }, { $group: { _id: { i: '$inventory', t: '$type' }, q: { $sum: '$quantity' } } }]),
      ]);
      const get = (id, ...types) => Math.round(moves.filter((m) => String(m._id.i) === String(id) && types.includes(m._id.t)).reduce((s, m) => s + m.q, 0) * 1000) / 1000;
      const rows = items.map((i) => ({ name: i.name, unit: i.unit, received: get(i._id, 'purchase', 'stock_in', 'opening'), used: Math.abs(get(i._id, 'sale', 'sale_return')), wasted: Math.abs(get(i._id, 'wastage')), other: get(i._id, 'adjustment', 'stock_out'), stock: i.currentStock, reorder: i.threshold, cost: i.price, value: r2(Math.max(0, i.currentStock) * i.price), state: i.currentStock <= 0 ? 'Out of stock' : i.currentStock <= i.threshold ? 'Low' : 'OK' }));
      return { columns: [col('name', 'Ingredient'), col('unit', 'Unit'), col('received', 'Received', 'number'), col('used', 'Used in orders', 'number'), col('wasted', 'Wasted', 'number'), col('other', 'Adjusted', 'number'), col('stock', 'In stock now', 'number'), col('reorder', 'Reorder at', 'number'), col('cost', 'Avg cost', 'money'), col('value', 'Stock value', 'money'), col('state', 'State')], rows, totals: total(rows, ['value']) };
    },
  },
  wastage: {
    title: 'Wastage report', paged: true,
    run: async (c) => {
      const raw = await StockMovement.find({ branch: c.branch, createdAt: c.range, type: 'wastage' }).sort({ createdAt: -1 }).lean();
      const rows = raw.map((m) => ({ createdAt: m.createdAt, name: m.name, quantity: Math.abs(m.quantity), unit: m.unit, reason: m.reason, by: m.byName, value: r2(Math.abs(m.quantity) * m.unitCost) }));
      return { columns: [col('createdAt', 'When', 'datetime'), col('name', 'Ingredient'), col('quantity', 'Quantity', 'number'), col('unit', 'Unit'), col('reason', 'Reason'), col('by', 'By'), col('value', 'Cost', 'money')], rows, totals: total(rows, ['value']) };
    },
  },
  purchases: {
    title: 'Purchase report', paged: true,
    run: async (c) => {
      const raw = await Purchase.find({ branch: c.branch, receivedAt: c.range }).sort({ receivedAt: -1 }).lean();
      const rows = raw.map((p) => ({ number: p.number, receivedAt: p.receivedAt, supplier: p.supplierName, invoice: p.supplierInvoice, items: p.items.length, subtotal: p.subtotal, tax: p.tax, total: p.total }));
      return { columns: [col('number', 'GRN'), col('receivedAt', 'Received', 'datetime'), col('supplier', 'Supplier'), col('invoice', 'Supplier invoice'), col('items', 'Lines', 'number'), col('subtotal', 'Subtotal', 'money'), col('tax', 'GST', 'money'), col('total', 'Total', 'money')], rows, totals: total(rows, ['subtotal', 'tax', 'total']) };
    },
  },
  tables: {
    title: 'Table use',
    run: async (c) => {
      const [tables, raw] = await Promise.all([
        Table.find({ branch: c.branch }).sort({ number: 1 }).lean(),
        Order.aggregate([{ $match: { ...paidMatch(c), type: 'dine_in' } }, { $group: { _id: '$table', bills: { $sum: 1 }, guests: { $sum: '$guests' }, sales: { $sum: '$total' }, minutes: { $avg: { $divide: [{ $subtract: ['$paidAt', '$createdAt'] }, 60000] } } } }]),
      ]);
      const rows = tables.map((t) => { const s = raw.find((x) => String(x._id) === String(t._id)) || {}; return { table: `Table ${t.number}`, seats: t.capacity, bills: s.bills || 0, guests: s.guests || 0, minutes: Math.round(s.minutes || 0), sales: r2(s.sales), perSeat: r2((s.sales || 0) / t.capacity) }; });
      return { columns: [col('table', 'Table'), col('seats', 'Seats', 'number'), col('bills', 'Bills', 'number'), col('guests', 'Guests', 'number'), col('minutes', 'Avg minutes', 'number'), col('sales', 'Sales', 'money'), col('perSeat', 'Sales per seat', 'money')], rows, totals: total(rows, ['seats', 'bills', 'guests', 'sales']) };
    },
  },
  platforms: {
    title: 'Delivery platforms',
    run: async (c) => {
      const [raw, failed] = await Promise.all([
        Order.aggregate([{ $match: { branch: c.branch, type: 'online', createdAt: c.range } }, { $group: { _id: '$platform', orders: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } }, cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } }, sales: { $sum: { $cond: [{ $ne: ['$status', 'cancelled'] }, '$total', 0] } } } }]),
        IntegrationLog.aggregate([{ $match: { branch: c.branch, createdAt: c.range, status: 'failed' } }, { $group: { _id: '$platform', n: { $sum: 1 } } }]),
      ]);
      const rows = raw.map((r) => ({ platform: r._id, orders: r.orders, completed: r.completed, cancelled: r.cancelled, rejectRate: r2((r.cancelled / r.orders) * 100), sales: r2(r.sales), average: r.orders - r.cancelled ? r2(r.sales / (r.orders - r.cancelled)) : 0, failed: failed.find((f) => f._id === r._id)?.n || 0 }));
      return { columns: [col('platform', 'Platform', 'label'), col('orders', 'Orders', 'number'), col('completed', 'Completed', 'number'), col('cancelled', 'Cancelled', 'number'), col('rejectRate', 'Cancelled %', 'number'), col('sales', 'Sales', 'money'), col('average', 'Avg order', 'money'), col('failed', 'Failed updates', 'number')], rows, totals: total(rows, ['orders', 'completed', 'cancelled', 'sales', 'failed']), note: 'Sales are before the platform\'s commission, which is not sent to H-smart Serve.' };
    },
  },
};

const runReport = async (name, { scope, settings, from, to, group, type, status, page, limit }) => {
  const def = reports[name];
  const opts = { timezone: settings.day?.timezone || 'Asia/Kolkata', dayStartHour: settings.day?.startHour || 0 };
  const c = { branch: scope.branch, range: dayRange(from, to, opts), opts, symbol: currencyOf(settings.currency).symbol, group, type, status, page, limit };
  const out = await def.run(c);
  const count = out.count ?? out.rows.length;
  if (limit && out.count === undefined && def.paged) out.rows = out.rows.slice((page - 1) * limit, page * limit);
  return { report: name, title: def.title, from, to, ...out, count, page: page || 1, pages: limit && def.paged ? Math.max(1, Math.ceil(count / limit)) : 1 };
};

module.exports = { reports, runReport, paidMatch, r2 };
