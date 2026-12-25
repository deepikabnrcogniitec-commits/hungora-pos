const { schema, tenant, ref, text, model } = require('./_base');

const s = schema({
  ...tenant,
  number: { type: Number, required: [true, 'Table number is required'], min: 1 },
  label: text(20),
  capacity: { type: Number, required: [true, 'Capacity is required'], min: 1, max: 50 },
  status: { type: String, enum: ['available', 'occupied', 'reserved', 'cleaning'], default: 'available' },
  floor: ref('Floor'),
  section: text(40, { default: 'A' }),
  shape: { type: String, enum: ['square', 'round', 'rect'], default: 'square' },
  // Position on the floor plan, in grid units.
  x: { type: Number, default: 0, min: 0 },
  y: { type: Number, default: 0, min: 0 },
  // Most recent open order. A table can have several open orders; those are found on Order.
  currentOrderId: ref('Order'),
  occupiedAt: Date,
  // Set while this table is joined to another one for a large party.
  mergedInto: ref('Table'),
  reservationName: { type: String, default: null },
  reservationTime: { type: String, default: null },
});
s.index({ branch: 1, number: 1 }, { unique: true });
s.index({ branch: 1, floor: 1 });
module.exports = model('Table', s);
