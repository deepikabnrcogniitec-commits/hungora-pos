const { schema, tenant, ref, text, Mixed, ObjectId, model } = require('./_base');

const s = schema({
  ...tenant,
  user: ref('User'), userName: String, role: String,
  action: { type: String, required: true },
  entity: String, entityId: ObjectId,
  summary: text(300),
  meta: Mixed,
  ip: String,
}, { timestamps: { createdAt: true, updatedAt: false } });
s.index({ restaurant: 1, createdAt: -1 });
s.index({ branch: 1, createdAt: -1 });
s.index({ user: 1, createdAt: -1 });
s.index({ restaurant: 1, action: 1, createdAt: -1 });

// Audit entries are append-only.
const block = async () => { throw new Error('Audit logs cannot be changed'); };
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete']) s.pre(op, block);
module.exports = model('AuditLog', s);
