const { mongoose, schema, tenant, text, ObjectId, model } = require('./_base');

const menuOverrideSchema = new mongoose.Schema({
  menuItem: { type: ObjectId, ref: 'MenuItem', required: true },
  platformPrice: { type: Number, default: null, min: 0 },
  isAvailable: { type: Boolean, default: true },
  platformItemId: text(60),
});

const s = schema({
  ...tenant,
  platform: { type: String, required: true, lowercase: true, trim: true },
  displayName: text(40),
  isEnabled: { type: Boolean, default: false },
  // Encrypted with ENCRYPTION_KEY and never returned by the API.
  apiKey: { type: String, default: '' },
  apiSecret: { type: String, default: '' },
  webhookSecret: { type: String, default: '' },
  storeId: { type: String, default: '' },
  platformBaseUrl: { type: String, default: '' },
  // Paths come from each platform's partner documents; blank means the call is not supported.
  endpoints: { health: text(200), accept: text(200), reject: text(200), ready: text(200), pickedUp: text(200), menuSync: text(200), availability: text(200) },
  signatureHeader: text(60),
  autoAccept: { type: Boolean, default: false },
  defaultPrepTime: { type: Number, default: 20 },
  menuOverrides: [menuOverrideSchema],
  connectionStatus: { type: String, enum: ['disconnected', 'connected', 'error'], default: 'disconnected' },
  connectionMessage: text(300),
  lastVerifiedAt: Date,
  lastWebhookAt: Date,
  lastSyncAt: { type: Date, default: null },
});
s.index({ branch: 1, platform: 1 }, { unique: true });
module.exports = model('AggregatorConfig', s);
