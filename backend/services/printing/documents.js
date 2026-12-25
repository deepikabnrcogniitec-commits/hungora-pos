const { Doc } = require('./escpos');

const amt = (n) => Number(n || 0).toFixed(2);
const when = (d, tz) => new Date(d).toLocaleString('en-IN', { timeZone: tz, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
const TYPE = { dine_in: 'DINE IN', takeaway: 'TAKEAWAY', delivery: 'DELIVERY', online: 'ONLINE' };

/** data comes from services/receipts.js, so thermal, browser and PDF receipts all show the same figures. */
const receiptDoc = (data, paperWidth) => {
  const d = new Doc(paperWidth);
  const { seller, bill } = data;
  const tz = data.timezone;
  d.align('center').bold(true).size(1, 2).text(seller.name).size(1, 1).bold(false);
  if (seller.branch) d.text(seller.branch);
  if (seller.address) d.text(seller.address);
  if (seller.phone) d.line(`Ph: ${seller.phone}`);
  if (seller.gstin) d.line(`GSTIN: ${seller.gstin}`);
  if (seller.fssai) d.line(`FSSAI: ${seller.fssai}`);
  if (data.header) d.text(data.header);
  d.bold(true).line(data.title).bold(false);
  if (data.duplicate) d.line('** DUPLICATE COPY **');
  d.align('left').rule();
  if (data.invoiceNumber) d.pair(`Invoice: ${data.invoiceNumber}`, '');
  d.pair(`Order: ${data.orderLabel}`, data.table ? `Table ${data.table}` : TYPE[data.type] || '');
  d.line(when(data.at, tz));
  if (data.server) d.line(`Server: ${data.server}`);
  if (data.customer?.name) d.text(`Customer: ${data.customer.name} ${data.customer.phone || ''}`);
  d.rule();
  const w = d.width === 48 ? [24, 5, 9, 10] : [14, 4, 6, 8];
  d.bold(true).row([{ text: 'Item', width: w[0] }, { text: 'Qty', width: w[1], align: 'right' }, { text: 'Rate', width: w[2], align: 'right' }, { text: 'Amount', width: w[3], align: 'right' }]).bold(false);
  for (const l of data.lines) {
    const rate = d.width === 48 ? amt(l.price) : String(Math.round(l.price));
    d.row([{ text: l.name, width: w[0] }, { text: l.quantity, width: w[1], align: 'right' }, { text: rate, width: w[2], align: 'right' }, { text: amt(l.gross), width: w[3], align: 'right' }]);
    if (l.detail) d.text(`  ${l.detail}`);
  }
  d.rule();
  bill.rows.forEach((r) => d.pair(r.label, amt(r.amount)));
  d.rule('=').bold(true).size(1, 2).pair('TOTAL', `${data.currency?.print || 'Rs '}${amt(bill.total)}`).size(1, 1).bold(false).rule('=');
  data.payments.forEach((p) => d.pair(p.label, amt(p.amount)));
  if (data.balance > 0) d.bold(true).pair('Balance due', amt(data.balance)).bold(false);
  d.align('center');
  if (data.upiLink) d.feed(1).line('Scan to pay by UPI').qr(data.upiLink).feed(1);
  if (data.footer) d.text(data.footer);
  d.line('H-smart Serve by Hungora').align('left');
  return d.cut().build();
};

const kotDoc = (kot, { paperWidth, timezone, reprint } = {}) => {
  const d = new Doc(paperWidth);
  d.align('center').bold(true).line(kot.stationName || 'Kitchen').size(2, 2).line(`KOT ${kot.number}`).size(1, 1);
  if (kot.priority) d.line('*** RUSH ***');
  if (kot.status === 'cancelled') d.line('*** CANCELLED ***');
  if (reprint) d.line('(REPRINT)');
  d.size(1, 2).line(kot.tableNumber ? `TABLE ${kot.tableNumber}` : TYPE[kot.orderType] || '').size(1, 1).bold(false).align('left').rule();
  d.pair(`Order ${kot.orderNumber}${kot.isAddition ? ' (added items)' : ''}`, kot.createdByName || '');
  d.line(when(kot.createdAt, timezone)).rule();
  for (const i of kot.items) {
    const qty = i.quantity - (i.cancelledQty || 0);
    d.bold(true).size(1, 2).text(`${qty || i.quantity} x ${i.name}${i.variantName ? ` (${i.variantName})` : ''}`).size(1, 1).bold(false);
    if (i.cancelledQty) d.line(`   CANCELLED: ${i.cancelledQty}`);
    if (i.comboOf) d.text(`   from ${i.comboOf}`);
    if (i.modifiers?.length) d.text(`   + ${i.modifiers.join(', ')}`);
    if (i.notes) d.text(`   Note: ${i.notes}`);
  }
  if (kot.notes) d.rule().text(`Order note: ${kot.notes}`);
  return d.cut().build();
};

const testDoc = (printer, paperWidth) => new Doc(paperWidth).align('center').bold(true).size(1, 2).line('H-smart Serve').size(1, 1).bold(false)
  .line('Printer test').line(printer.name).rule().line('If you can read this, the printer works.').cut().build();

module.exports = { receiptDoc, kotDoc, testDoc };
