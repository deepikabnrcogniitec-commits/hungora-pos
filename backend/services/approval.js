const { User } = require('../models');
const { effectivePermissions } = require('./access');
const { forbidden, unauthorized } = require('../utils/errors');

const LOCK_AFTER = 8;
const LOCK_MS = 15 * 60_000;

/** Check a username and password, counting failures and locking the account after too many. */
const verifyCredentials = async (username, password) => {
  const user = await User.findOne({ username: String(username).toLowerCase().trim() }).select('+password');
  // Same work and same message whether or not the account exists.
  if (!user) {
    await require('bcryptjs').compare(String(password), '$2a$12$C6UzMDM.H6dfI/f/IKcEeO7ZTgkQm8k8f8v3j4N3bKXz4b2eGqkVy');
    return { user: null };
  }
  if (user.lockedUntil > new Date()) return { user, locked: true };
  if (await user.matchPassword(String(password))) {
    if (user.failedLogins) await User.updateOne({ _id: user._id }, { $set: { failedLogins: 0 }, $unset: { lockedUntil: 1 } });
    return { user, ok: true };
  }
  const failed = (user.failedLogins || 0) + 1;
  await User.updateOne({ _id: user._id }, { $set: failed >= LOCK_AFTER ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MS) } : { failedLogins: failed } });
  return { user };
};

/**
 * The signed-in user either holds `permission`, or a manager who does enters
 * their own credentials at the till. Returns who approved it.
 */
const requireOrApprove = async (actor, permission, approval) => {
  if (actor.permissions.has(permission)) return actor.user;
  if (!approval?.username) throw forbidden('A manager needs to approve this', 'APPROVAL_REQUIRED');
  const { user, ok, locked } = await verifyCredentials(approval.username, approval.password);
  if (locked) throw unauthorized('That account is locked for 15 minutes', 'APPROVAL_FAILED');
  const sameRestaurant = user && (user.role === 'super_admin' || String(user.restaurant) === String(actor.scope.restaurant));
  const branchOk = user && (['super_admin', 'restaurant_admin'].includes(user.role) || user.branches.some((b) => String(b) === String(actor.scope.branch)));
  if (!ok || !user.isActive || !sameRestaurant || !branchOk) throw forbidden('The approver details are not correct', 'APPROVAL_FAILED');
  if (!(await effectivePermissions(user)).has(permission)) throw forbidden(`${user.name} is not allowed to approve this`, 'APPROVAL_FAILED');
  return user;
};

module.exports = { verifyCredentials, requireOrApprove };
