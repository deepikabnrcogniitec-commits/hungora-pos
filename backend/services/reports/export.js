const path = require('path');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const { toCsv, safe } = require('../../utils/csv');

const label = (s) => String(s ?? '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const show = (v, type, tz) => {
  if (v === null || v === undefined || v === '') return '';
  if (type === 'datetime') return new Date(v).toLocaleString('en-IN', { timeZone: tz, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  if (type === 'money') return Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (type === 'number') return Number(v).toLocaleString('en-IN');
  return type === 'label' ? label(v) : String(v);
};
const plain = (v, type, tz) => (['money', 'number'].includes(type) ? v ?? '' : show(v, type, tz));
const totalsRow = (r) => r.columns.map((c, i) => (i === 0 ? 'Total' : r.totals?.[c.key] ?? ''));
const hasTotals = (r) => r.totals && Object.keys(r.totals).length > 0;

const csv = (r, tz) => Buffer.from(toCsv([r.columns.map((c) => c.label), ...r.rows.map((x) => r.columns.map((c) => plain(x[c.key], c.type, tz))), ...(hasTotals(r) ? [totalsRow(r)] : [])]));

const xlsx = async (r, { tz, restaurant }) => {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'H-smart Serve by Hungora';
  const ws = wb.addWorksheet(r.title.slice(0, 31), { views: [{ state: 'frozen', ySplit: 4 }] });
  ws.addRow([restaurant]).font = { bold: true, size: 14, color: { argb: 'FF0C2F4E' } };
  ws.addRow([`${r.title}, ${r.from} to ${r.to}`]);
  ws.addRow([]);
  const head = ws.addRow(r.columns.map((c) => c.label));
  head.eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0C2F4E' } }; });
  r.rows.forEach((x) => ws.addRow(r.columns.map((c) => { const v = plain(x[c.key], c.type, tz); return typeof v === 'string' ? safe(v) : v; })));
  if (hasTotals(r)) ws.addRow(totalsRow(r)).font = { bold: true };
  r.columns.forEach((c, i) => {
    const column = ws.getColumn(i + 1);
    column.width = Math.min(40, Math.max(c.label.length + 3, ...r.rows.slice(0, 200).map((x) => show(x[c.key], c.type, tz).length + 2)));
    if (c.type === 'money') column.numFmt = '#,##0.00';
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
};

const pdf = (r, { tz, restaurant }) => new Promise((resolve, reject) => {
  const doc = new PDFDocument({ size: 'A4', layout: r.columns.length > 7 ? 'landscape' : 'portrait', margin: 36, bufferPages: true, info: { Title: r.title, Author: 'H-smart Serve by Hungora' } });
  const parts = [];
  doc.on('data', (d) => parts.push(d)).on('end', () => resolve(Buffer.concat(parts))).on('error', reject);
  const W = doc.page.width - 72;
  const num = (c) => ['money', 'number'].includes(c.type);
  // The built-in PDF fonts have no rupee sign or Indian scripts, so unsupported characters are replaced.
  const clean = (s) => String(s).replace(/₹/g, 'Rs ').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
  doc.font('Helvetica').fontSize(8);
  const want = r.columns.map((c) => Math.min(170, Math.max(doc.widthOfString(c.label), ...[...r.rows.slice(0, 150), r.totals || {}].map((x) => doc.widthOfString(clean(show(x[c.key], c.type, tz))))) + 12));
  const scale = W / want.reduce((a, b) => a + b, 0);
  const widths = want.map((w) => w * scale);
  const header = () => {
    let x = 36;
    const y = doc.y;
    doc.rect(36, y, W, 18).fill('#0c2f4e');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8);
    r.columns.forEach((c, i) => { doc.text(c.label, x + 5, y + 5, { width: widths[i] - 10, align: num(c) ? 'right' : 'left', lineBreak: false, ellipsis: true, height: 10 }); x += widths[i]; });
    doc.y = y + 18;
  };
  const row = (values, bold, stripe) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
    const height = Math.max(...values.map((v, i) => doc.heightOfString(clean(v) || ' ', { width: widths[i] - 10 }))) + 8;
    if (doc.y + height > doc.page.height - 50) { doc.addPage(); header(); doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8); }
    const y = doc.y;
    if (stripe) doc.rect(36, y, W, height).fill('#f3f7fc');
    if (bold) doc.moveTo(36, y).lineTo(36 + W, y).strokeColor('#0c2f4e').stroke();
    let x = 36;
    doc.fillColor('#0c2f4e');
    values.forEach((v, i) => { doc.text(clean(v), x + 5, y + 4, { width: widths[i] - 10, align: num(r.columns[i]) ? 'right' : 'left' }); x += widths[i]; });
    doc.y = y + height;
  };
  try { doc.image(path.join(__dirname, '..', '..', 'assets', 'hungora-mark.png'), 36, 30, { height: 32 }); } catch { /* the report still works without the logo */ }
  doc.fillColor('#0c2f4e').font('Helvetica-Bold').fontSize(15).text(clean(restaurant), 80, 32).font('Helvetica').fontSize(10).fillColor('#42586d').text(`${r.title}  |  ${r.from} to ${r.to}`, 80, 51);
  doc.y = 78;
  header();
  r.rows.forEach((x, i) => row(r.columns.map((c) => show(x[c.key], c.type, tz)), false, i % 2));
  if (!r.rows.length) row(['Nothing in this period', ...r.columns.slice(1).map(() => '')]);
  if (hasTotals(r)) row(r.columns.map((c, i) => (i === 0 ? 'Total' : show(r.totals[c.key], c.type, tz))), true);
  if (r.note) doc.moveDown().font('Helvetica').fontSize(8).fillColor('#42586d').text(clean(r.note), 36, doc.y + 6, { width: W });
  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i += 1) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7).fillColor('#6b7f92').text(`H-smart Serve by Hungora  |  Page ${i + 1} of ${count}`, 36, doc.page.height - 26, { width: W, align: 'center', lineBreak: false });
  }
  doc.end();
});

module.exports = { csv, xlsx, pdf };
