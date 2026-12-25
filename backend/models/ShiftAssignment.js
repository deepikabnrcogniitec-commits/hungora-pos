const { schema, tenant, ref, text, model } = require('./_base');

const s = schema({ ...tenant, user: ref('User', { required: true }), shift: ref('Shift', { required: true }), date: { type: String, required: true }, notes: text(120) });
s.index({ branch: 1, date: 1, user: 1, shift: 1 }, { unique: true });
module.exports = model('ShiftAssignment', s);
