const { schema, tenant, text, model } = require('./_base');

const s = schema({ ...tenant, name: text(60, { required: [true, 'Floor name is required'] }), sort: { type: Number, default: 0 } });
s.index({ branch: 1, name: 1 }, { unique: true });
module.exports = model('Floor', s);
