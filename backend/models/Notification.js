const { schema, tenant, ref, text, ObjectId, model } = require('./_base');

const s = schema({
  ...tenant,
  type: { type: String, required: true },
  title: text(120), body: text(300), link: text(200),
  permission: String, // who may see it
  user: ref('User'), // or one person only
  readBy: [ObjectId],
  dedupeKey: String,
});
s.index({ branch: 1, createdAt: -1 });
s.index({ branch: 1, dedupeKey: 1 });
s.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 86400 });
module.exports = model('Notification', s);
