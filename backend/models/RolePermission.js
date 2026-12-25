const { schema, ref, model } = require('./_base');

// A restaurant's own permission list for a role. Without one, the defaults in utils/permissions.js apply.
const s = schema({ restaurant: ref('Restaurant', { required: true }), role: { type: String, required: true }, permissions: [String] });
s.index({ restaurant: 1, role: 1 }, { unique: true });
module.exports = model('RolePermission', s);
