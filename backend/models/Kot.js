const { schema, tenant, ref, text, ObjectId, model } = require('./_base');

const STATUS = ['new', 'accepted', 'preparing', 'ready', 'served', 'cancelled'];

const s = schema({
  ...tenant,
  number: { type: Number, required: true }, // restarts each business day
  businessDate: { type: String, required: true },
  order: ref('Order', { required: true, index: true }),
  orderNumber: Number,
  orderType: String,
  table: ref('Table'),
  tableNumber: Number,
  platform: { type: String, default: null },
  station: ref('KitchenStation'),
  stationName: String,
  items: [{
    name: { type: String, required: true },
    variantName: String,
    modifiers: [String],
    comboOf: String,
    quantity: { type: Number, required: true, min: 0 },
    cancelledQty: { type: Number, default: 0 },
    notes: String,
    isVeg: Boolean,
    prepMinutes: Number,
    status: { type: String, enum: STATUS, default: 'new' },
    startedAt: Date,
    readyAt: Date,
    servedAt: Date,
    orderItem: ObjectId,
  }],
  notes: text(300),
  status: { type: String, enum: STATUS, default: 'new' },
  isAddition: { type: Boolean, default: false },
  priority: { type: Boolean, default: false },
  createdByName: String,
  acceptedAt: Date,
  startedAt: Date,
  readyAt: Date,
  servedAt: Date,
  cancelledAt: Date,
  cancelReason: text(200),
  printCount: { type: Number, default: 0 },
}, { optimisticConcurrency: true });
s.index({ branch: 1, businessDate: 1, number: 1 }, { unique: true });
s.index({ branch: 1, status: 1, createdAt: 1 });
s.index({ branch: 1, createdAt: -1 });

const Kot = model('Kot', s);
Kot.STATUS = STATUS;
Kot.ACTIVE = ['new', 'accepted', 'preparing', 'ready'];
module.exports = Kot;
