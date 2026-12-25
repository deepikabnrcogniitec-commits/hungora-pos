const { schema, tenant, text, model } = require('./_base');

const s = schema({
  ...tenant,
  name: text(40, { required: [true, 'Shift name is required'] }),
  start: text(5, { required: true }),
  end: text(5, { required: true }),
  isActive: { type: Boolean, default: true },
});
s.index({ branch: 1, name: 1 }, { unique: true });
module.exports = model('Shift', s);
