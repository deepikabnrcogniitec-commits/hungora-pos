import { fileUrl, http } from './api';
import { METHODS, ORDER_TYPES } from './format';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const amt = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const at = (d, tz) => new Date(d).toLocaleString('en-IN', { timeZone: tz, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const CSS = `@page{size:80mm auto;margin:0}*{box-sizing:border-box}body{margin:0;width:80mm;padding:4mm 4mm 8mm;font:12px/1.4 Arial,sans-serif;color:#000}
h1{font-size:17px;margin:4px 0 2px;text-align:center}.c{text-align:center}.b{font-weight:700}.r{text-align:right}hr{border:0;border-top:1px dashed #000;margin:6px 0}
table{width:100%;border-collapse:collapse}td,th{padding:2px 0;vertical-align:top;text-align:left;font-weight:400}th{font-weight:700;border-bottom:1px solid #000}td.r,th.r{text-align:right;white-space:nowrap;padding-left:6px}
small{font-size:10.5px}.t td{font-size:16px;font-weight:700;border-top:1px solid #000;border-bottom:1px solid #000;padding:4px 0}img.logo{max-width:36mm;max-height:20mm;display:block;margin:0 auto}img.qr{width:34mm;display:block;margin:4px auto}
.big{font-size:22px;font-weight:700;text-align:center;margin:2px 0}.k td{font-size:16px;padding:4px 0;border-bottom:1px dashed #999}.k small{font-size:13px;display:block}`;

const pageHtml = (title, body) => `<!doctype html><title>${esc(title)}</title><style>${CSS}</style><body>${body}</body>`;

/** Print through a hidden frame, so the page underneath stays as it is. */
const printHtml = (title, body) => new Promise((resolve) => {
  const f = document.createElement('iframe');
  f.title = title;
  f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
  f.srcdoc = pageHtml(title, body);
  f.onload = async () => {
    await Promise.all([...f.contentDocument.images].map((i) => i.decode().catch(() => {})));
    f.contentWindow.focus();
    f.contentWindow.print();
    setTimeout(() => f.remove(), 60000);
    resolve();
  };
  document.body.append(f);
});

export const receiptHtml = (d) => {
  const s = d.seller;
  const line = (...x) => x.filter(Boolean).map((v) => `<div class="c">${v}</div>`).join('');
  return `
  ${d.showLogo && s.logoUrl ? `<img class="logo" src="${esc(fileUrl(s.logoUrl))}" alt="">` : ''}
  <h1>${esc(s.name)}</h1>
  ${line(s.branch && esc(s.branch), esc(s.address), s.phone && `Ph: ${esc(s.phone)}`, s.gstin && `GSTIN: ${esc(s.gstin)}`, s.fssai && `FSSAI: ${esc(s.fssai)}`, esc(d.header))}
  <hr><div class="c b">${esc(d.title)}${d.duplicate ? ' (DUPLICATE)' : ''}</div>
  <table><tr><td>${d.invoiceNumber ? `Invoice ${esc(d.invoiceNumber)}` : `Order ${esc(d.orderLabel)}`}</td><td class="r">${esc(ORDER_TYPES[d.type] || d.type)}${d.table ? `, T${esc(d.table)}` : ''}</td></tr>
  <tr><td>${esc(at(d.at, d.timezone))}</td><td class="r">${d.invoiceNumber ? `Order ${esc(d.orderLabel)}` : ''}</td></tr>
  ${d.server ? `<tr><td colspan="2">Served by ${esc(d.server)}</td></tr>` : ''}${d.customer?.name ? `<tr><td colspan="2">${esc([d.customer.name, d.customer.phone].filter(Boolean).join(', '))}${d.customer.address ? `<br>${esc(d.customer.address)}` : ''}</td></tr>` : ''}</table><hr>
  <table><tr><th>Item</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr>
  ${d.lines.map((l) => `<tr><td>${esc(l.name)}${l.detail ? `<br><small>${esc(l.detail)}</small>` : ''}</td><td class="r">${l.quantity}</td><td class="r">${amt(l.price)}</td><td class="r">${amt(l.gross)}</td></tr>`).join('')}</table><hr>
  <table>${d.bill.rows.map((r) => `<tr><td>${esc(r.label)}</td><td class="r">${r.info ? `(${amt(r.amount)})` : amt(r.amount)}</td></tr>`).join('')}
  <tr class="t"><td>TOTAL</td><td class="r">${esc(d.currency?.symbol || '₹')}${amt(d.bill.total)}</td></tr>
  ${d.payments.map((p) => `<tr><td>${esc(p.label)}</td><td class="r">${amt(p.amount)}</td></tr>`).join('')}${d.balance > 0 ? `<tr class="b"><td class="b">Balance due</td><td class="r b">${amt(d.balance)}</td></tr>` : ''}</table>
  ${d.upiQr ? `<hr><div class="c b">Scan to pay by UPI</div><img class="qr" src="${d.upiQr}" alt="">` : ''}
  ${d.footer ? `<hr><div class="c">${esc(d.footer)}</div>` : ''}<div class="c"><small>H-smart Serve by Hungora</small></div>`;
};
/** The bill as it will print, for showing on screen. Nothing is printed or counted. */
export const previewBill = async (id) => {
  const { data } = await http.get(`/orders/${id}/receipt`);
  return pageHtml(`Bill ${data.orderLabel}`, receiptHtml(data));
};
export const printReceipt = (d) => printHtml(`Bill ${d.orderLabel}`, receiptHtml(d));

export const printKot = (k, reprint) => printHtml(`KOT ${k.number}`, `
  <div class="c b">${esc((k.stationName || 'KITCHEN').toUpperCase())}${k.isAddition ? ' (ADD-ON)' : ''}${reprint ? ' (REPRINT)' : ''}</div>
  <div class="big">${k.tableNumber ? `TABLE ${esc(k.tableNumber)}` : esc((k.platform || ORDER_TYPES[k.orderType] || 'ORDER').toUpperCase())}</div>
  <table><tr><td>KOT ${esc(k.number)}</td><td class="r">Order ${esc(k.orderNumber)}</td></tr><tr><td>${esc(at(k.createdAt, k.timezone))}</td><td class="r">${esc(k.createdByName)}</td></tr></table>${k.priority ? '<div class="c b">*** PRIORITY ***</div>' : ''}<hr>
  <table class="k">${k.items.filter((i) => i.status !== 'cancelled').map((i) => `<tr><td class="b" style="width:12mm">${i.quantity - i.cancelledQty} x</td><td><b>${esc(i.name)}${i.variantName ? ` (${esc(i.variantName)})` : ''}</b>${i.modifiers?.length ? `<small>${esc(i.modifiers.join(', '))}</small>` : ''}${i.notes ? `<small><b>** ${esc(i.notes)}</b></small>` : ''}</td></tr>`).join('')}</table>${k.notes ? `<div class="b">Note: ${esc(k.notes)}</div>` : ''}`);

/** Print a bill on the configured printer, or through the browser when there is none. Returns a message to show. */
export const printBill = async (id) => {
  const { data } = await http.post(`/orders/${id}/print`);
  if (data.mode === 'browser') { await printReceipt(data.data); return null; }
  if (data.job?.status === 'failed') throw new Error(`The printer did not answer: ${data.job.error}`);
  return data.mode === 'bridge' ? 'Sent to the print bridge' : 'Printed';
};
export const reprintKot = async (id) => {
  const { data } = await http.post(`/kots/${id}/print`);
  if (data.mode === 'browser') { await printKot(data.kot, data.reprint); return null; }
  if (data.job?.status === 'failed') throw new Error(`The printer did not answer: ${data.job.error}`);
  return 'Kitchen ticket sent to the printer';
};
export const methodName = (m) => METHODS[m] || m;
