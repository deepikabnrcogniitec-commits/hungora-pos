const { RolePermission } = require('../models');
const { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS } = require('../utils/permissions');

const cache = new Map();
const TTL = 30_000;

const rolePermissions = async (restaurant, role) => {
  if (role === 'super_admin') return DEFAULT_ROLE_PERMISSIONS.super_admin;
  const key = `${restaurant}:${role}`;
  const hit = cache.get(key);
  if (hit && hit.at > Date.now() - TTL) return hit.list;
  const row = await RolePermission.findOne({ restaurant, role }).lean();
  const list = (row ? row.permissions : DEFAULT_ROLE_PERMISSIONS[role] || []).filter((p) => p !== PERMISSIONS.MANAGE_RESTAURANTS);
  cache.set(key, { at: Date.now(), list });
  return list;
};

/** Role permissions, plus personal grants, minus personal denials. */
const effectivePermissions = async (user) => {
  const base = new Set(await rolePermissions(user.restaurant, user.role));
  if (user.role === 'super_admin') return base;
  (user.extraPermissions || []).forEach((p) => p !== PERMISSIONS.MANAGE_RESTAURANTS && base.add(p));
  (user.deniedPermissions || []).forEach((p) => base.delete(p));
  return base;
};

module.exports = { rolePermissions, effectivePermissions, clearCache: () => cache.clear() };
