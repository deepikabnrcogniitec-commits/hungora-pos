const { schema, tenant, ref, text, ObjectId, model } = require('./_base');

const s = schema({
  ...tenant,
  printerId: ObjectId, printerName: String,
  connection: { type: String, enum: ['network', 'bridge'] },
  kind: { type: String, enum: ['receipt', 'kot', 'test'] },
  title: text(120),
  payload: { type: String, select: false }, // base64 ESC/POS
  status: { type: String, enum: ['queued', 'sent', 'printed', 'failed'], default: 'queued' },
  attempts: { type: Number, default: 0 },
  error: text(300),
  order: ref('Order'),
});
s.index({ branch: 1, status: 1, createdAt: 1 });
s.index({ createdAt: 1 }, { expireAfterSeconds: 14 * 86400 });
module.exports = model('PrintJob', s);
