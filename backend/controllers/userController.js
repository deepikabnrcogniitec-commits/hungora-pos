const { User, Branch, AuditLog, RolePermission, Shift, ShiftAssignment } = require('../models');
const audit = require('../services/audit');
const { revokeSessions } = require('../services/authTokens');
const { rolePermissions, effectivePermissions, clearCache } = require('../services/access');
const { createReset } = require('./authController');
const h = require('../utils/asyncHandler');
const { paginate, like } = require('../utils/http');
const { ROLES, PERMISSIONS, DEFAULT_ROLE_PERMISSIONS, canManageRole } = require('../utils/permissions');
const { badRequest, forbidden, notFound, conflict } = require('../utils/errors');

const FIELDS = 'name username email phone role branches department employeeCode joinedOn isActive extraPermissions deniedPermissions mustChangePassword lastLoginAt createdAt lockedUntil';

const load = async (req) => {
  const filter = { _id: req.params.id, restaurant: req.scope.restaurant };
  const user = await User.findOne(filter);
  if (!user) throw notFound('Staff member');
  return user;
};

/** Nobody can manage an account above their own, or hand out access they do not have themselves. */
const assertCanManage = (req, target) => {
  if (String(target._id) !== String(req.user._id) && !canManageRole(req.user.role, target.role)) throw forbidden('You cannot manage this account');
};
const assertGrant = async (req, { role, extraPermissions, branches }) => {
  if (role && !canManageRole(req.user.role, role)) throw forbidden('You cannot give someone this role');
  if (extraPermissions?.some((p) => !req.permissions.has(p))) throw forbidden('You cannot grant a permission you do not have');
  if (branches) {
    const allowed = ['super_admin', 'restaurant_admin'].includes(req.user.role) ? null : req.user.branches.map(String);
    if (allowed && branches.some((b) => !allowed.includes(b))) throw forbidden('You cannot assign a branch you do not work in');
    if ((await Branch.countDocuments({ _id: { $in: branches }, restaurant: req.scope.restaurant })) !== new Set(branches).size) throw badRequest('Unknown branch');
  }
};
const present = async (user) => ({ ...user.toObject(), password: undefined, effectivePermissions: [...(await effectivePermissions(user))] });

exports.list = h(async (req, res) => {
  const { q, role, active, page, limit } = req.query;
  const filter = { restaurant: req.scope.restaurant };
  if (role) filter.role = role;
  if (active !== undefined) filter.isActive = active;
  if (q) filter.$or = [{ name: like(q) }, { username: like(q) }, { phone: like(q) }, { employeeCode: like(q) }];
  if (!['super_admin', 'restaurant_admin'].includes(req.user.role)) filter.branches = req.scope.branch;
  res.json(await paginate(User, filter, { page, limit, sort: { isActive: -1, name: 1 }, select: FIELDS, populate: { path: 'branches', select: 'name code' } }));
});
exports.get = h(async (req, res) => res.json(await present(await load(req))));

exports.create = h(async (req, res) => {
  await assertGrant(req, req.body);
  const user = await new User({ ...req.body, branches: req.body.branches?.length ? req.body.branches : [req.scope.branch], restaurant: req.scope.restaurant, mustChangePassword: true }).save();
  await audit(req.actor, 'staff.created', { entity: 'User', id: user._id, summary: `${user.name} added as ${user.role}` });
  res.status(201).json(await present(user));
});

exports.update = h(async (req, res) => {
  const user = await load(req);
  assertCanManage(req, user);
  const self = String(user._id) === String(req.user._id);
  if (self && ['role', 'extraPermissions', 'deniedPermissions', 'branches'].some((k) => req.body[k] !== undefined && String(req.body[k]) !== String(user[k] ?? ''))) throw forbidden('Someone else has to change your own access');
  await assertGrant(req, { ...req.body, extraPermissions: req.body.extraPermissions?.filter((p) => !user.extraPermissions.includes(p)) });
  if (user.role === 'restaurant_admin' && req.body.role && req.body.role !== 'restaurant_admin') await assertNotLastAdmin(user);
  const before = user.role;
  user.set(req.body);
  await user.save();
  await audit(req.actor, 'staff.updated', { entity: 'User', id: user._id, summary: before === user.role ? `${user.name}'s record updated` : `${user.name} changed from ${before} to ${user.role}`, meta: { fields: Object.keys(req.body) } });
  res.json(await present(user));
});

const assertNotLastAdmin = async (user) => {
  if (!['super_admin', 'restaurant_admin'].includes(user.role)) return;
  const others = await User.countDocuments({ restaurant: user.restaurant, _id: { $ne: user._id }, role: { $in: ['super_admin', 'restaurant_admin'] }, isActive: true });
  if (!others) throw conflict('This is the only administrator, so it has to stay active');
};

exports.setStatus = h(async (req, res) => {
  const user = await load(req);
  if (String(user._id) === String(req.user._id)) throw badRequest('You cannot deactivate your own account');
  assertCanManage(req, user);
  user.isActive = req.body.isActive ?? !user.isActive;
  if (!user.isActive) await assertNotLastAdmin(user);
  await user.save();
  if (!user.isActive) await revokeSessions(user._id);
  await audit(req.actor, user.isActive ? 'staff.activated' : 'staff.deactivated', { entity: 'User', id: user._id, summary: `${user.name} ${user.isActive ? 'activated' : 'deactivated'}` });
  res.json(await present(user));
});

exports.resetPassword = h(async (req, res) => {
  const user = await load(req);
  if (String(user._id) === String(req.user._id)) throw badRequest('Use your profile page to change your own password');
  assertCanManage(req, user);
  user.password = req.body.password;
  user.mustChangePassword = true;
  user.failedLogins = 0;
  user.lockedUntil = undefined;
  await user.save();
  await revokeSessions(user._id);
  await audit(req.actor, 'staff.password_reset', { entity: 'User', id: user._id, summary: `Temporary password set for ${user.name}` });
  res.json({ message: `${user.name} must choose a new password at next sign-in` });
});
exports.resetLink = h(async (req, res) => {
  const user = await load(req);
  assertCanManage(req, user);
  const link = await createReset(user, req.user._id);
  await audit(req.actor, 'staff.reset_link', { entity: 'User', id: user._id, summary: `Password reset link created for ${user.name}` });
  res.json({ link, expiresInMinutes: 60 });
});

exports.activity = h(async (req, res) => {
  const user = await load(req);
  res.json(await paginate(AuditLog, { user: user._id }, { page: req.query.page, limit: req.query.limit }));
});

/* Roles */
exports.roles = h(async (req, res) => {
  const roles = await Promise.all(Object.values(ROLES).filter((r) => r !== 'super_admin' || req.user.role === 'super_admin').map(async (role) => ({
    role, permissions: await rolePermissions(req.scope.restaurant, role), defaults: DEFAULT_ROLE_PERMISSIONS[role], assignable: canManageRole(req.user.role, role), editable: role !== 'super_admin' && canManageRole(req.user.role, role) && role !== req.user.role && req.permissions.has(PERMISSIONS.MANAGE_ROLES),
  })));
  res.json({ roles, permissions: Object.values(PERMISSIONS) });
});
exports.saveRole = h(async (req, res) => {
  const { role } = req.params;
  if (role === 'super_admin' || role === req.user.role || !canManageRole(req.user.role, role)) throw forbidden('You cannot change this role');
  const permissions = [...new Set(req.body.permissions)];
  if (permissions.some((p) => !req.permissions.has(p) || p === PERMISSIONS.MANAGE_RESTAURANTS)) throw forbidden('You cannot grant a permission you do not have');
  await RolePermission.findOneAndUpdate({ restaurant: req.scope.restaurant, role }, { $set: { permissions } }, { upsert: true });
  clearCache();
  await audit(req.actor, 'roles.updated', { summary: `Permissions changed for ${role}`, meta: { permissions } });
  res.json({ role, permissions });
});

/* Shifts */
exports.shifts = h(async (req, res) => res.json(await Shift.find({ branch: req.scope.branch, isActive: true }).sort({ start: 1 }).lean()));
exports.createShift = h(async (req, res) => res.status(201).json(await new Shift({ ...req.scope, ...req.body }).save()));
exports.updateShift = h(async (req, res) => {
  const s = await Shift.findOneAndUpdate({ _id: req.params.id, branch: req.scope.branch }, { $set: req.body }, { returnDocument: 'after', runValidators: true });
  if (!s) throw notFound('Shift');
  res.json(s);
});
exports.assignments = h(async (req, res) => {
  const { from, to } = req.query;
  res.json(await ShiftAssignment.find({ branch: req.scope.branch, date: { $gte: from, $lte: to } }).populate('user', 'name role department').populate('shift', 'name start end').sort({ date: 1 }).lean());
});
exports.assign = h(async (req, res) => {
  const { user, shift, dates, notes } = req.body;
  if (!(await User.exists({ _id: user, restaurant: req.scope.restaurant }))) throw notFound('Staff member');
  if (!(await Shift.exists({ _id: shift, branch: req.scope.branch }))) throw notFound('Shift');
  for (const date of dates) await ShiftAssignment.updateOne({ branch: req.scope.branch, user, shift, date }, { $setOnInsert: { restaurant: req.scope.restaurant }, $set: { notes: notes || '' } }, { upsert: true });
  res.status(201).json({ message: 'Shift assigned', count: dates.length });
});
exports.unassign = h(async (req, res) => {
  await ShiftAssignment.deleteOne({ _id: req.params.id, branch: req.scope.branch });
  res.json({ message: 'Removed from shift' });
});

exports.auditLogs = h(async (req, res) => {
  const { q, action, user, page, limit, from, to } = req.query;
  const filter = { restaurant: req.scope.restaurant };
  if (!['super_admin', 'restaurant_admin'].includes(req.user.role)) filter.branch = req.scope.branch;
  if (action) filter.action = { $regex: `^${action.replace(/[^a-z._]/g, '')}` };
  if (user) filter.user = user;
  if (q) filter.$or = [{ summary: like(q) }, { userName: like(q) }];
  if (from) filter.createdAt = { $gte: new Date(`${from}T00:00:00+05:30`), $lt: new Date(Date.parse(`${to || from}T00:00:00+05:30`) + 864e5) };
  res.json(await paginate(AuditLog, filter, { page, limit }));
});
