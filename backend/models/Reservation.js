const { schema, tenant, ref, text, model } = require('./_base');

const s = schema({
  ...tenant,
  table: ref('Table'),
  customer: ref('Customer'),
  name: text(80, { required: [true, 'Guest name is required'] }),
  phone: text(20),
  partySize: { type: Number, min: 1, max: 200, required: true },
  startAt: { type: Date, required: true },
  durationMinutes: { type: Number, default: 90, min: 15 },
  status: { type: String, enum: ['booked', 'seated', 'completed', 'cancelled', 'no_show'], default: 'booked' },
  notes: text(300),
  createdBy: ref('User'),
});
s.index({ branch: 1, startAt: 1 });
s.index({ table: 1, status: 1, startAt: 1 });
module.exports = model('Reservation', s);
