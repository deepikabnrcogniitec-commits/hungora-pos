const { User, Session, PasswordReset, Restaurant, Branch, AuditLog } = require('../models');
const env = require('../config/env');
const tokens = require('../services/authTokens');
const { verifyCredentials } = require('../services/approval');
const { rolePermissions, effectivePermissions } = require('../services/access');
const { resolveScope } = require('../middleware/auth');
const { sendMail, mailConfigured } = require('../services/mailer');
const { checkSetupCode, completeSetup, setupState } = require('../services/setup');
const { startSample } = require('../services/sample');
const audit = require('../services/audit');
const notify = require('../services/notify');
const h = require('../utils/asyncHandler');
const { randomToken, sha256 } = require('../utils/crypto');
const { paginate } = require('../utils/http');
const { PERMISSIONS: P } = require('../utils/permissions');
const { badRequest, unauthorized } = require('../utils/errors');

const anon = (req, user) => ({ user, ip: req.ip, scope: { restaurant: user?.restaurant, branch: user?.branches?.[0] } });

const branchesFor = (user) => {
  const f = { isActive: true };
  if (user.role !== 'super_admin') f.restaurant = user.restaurant;
  if (!['super_admin', 'restaurant_admin'].includes(user.role)) f._id = { $in: user.branches };
  return Branch.find(f).select('name code restaurant').populate('restaurant', 'name logoUrl').sort({ createdAt: 1 }).lean();
};

const profile = async (user, requestedBranch) => {
  const [permissions, branches] = await Promise.all([effectivePermissions(user), branchesFor(user)]);
  let scope = null;
  try {
    scope = await resolveScope(user, branches.some((b) => String(b._id) === requestedBranch) ? requestedBranch : undefined);
  } catch { /* an account with no branch can still sign in and see why */ }
  const restaurant = scope && (await Restaurant.findById(scope.restaurant).select('name logoUrl currency isSample').lean());
  return {
    id: user._id, username: user.username, name: user.name, email: user.email, phone: user.phone, role: user.role, department: user.department, mustChangePassword: user.mustChangePassword, lastLoginAt: user.lastLoginAt,
    permissions: [...permissions], branches, activeBranch: scope?.branch || null, restaurant,
  };
};

const sendSession = async (req, res, user) => {
  const { refresh, token } = await tokens.startSession(user, req);
  res.cookie(tokens.COOKIE, refresh, tokens.cookieOptions());
  res.json({ token, user: await profile(user) });
};

exports.login = h(async (req, res) => {
  const { user, ok, locked } = await verifyCredentials(req.body.username, req.body.password);
  if (locked) throw unauthorized('Too many wrong passwords. This account is locked for 15 minutes.', 'LOCKED');
  if (!ok) {
    if (user) await audit(anon(req, user), 'auth.login_failed', { entity: 'User', id: user._id, summary: `Failed sign-in for ${user.username}` });
    throw unauthorized('Wrong username or password', 'BAD_CREDENTIALS');
  }
  if (!user.isActive) throw unauthorized('This account is deactivated. Ask your manager.', 'ACCOUNT_DISABLED');
  user.lastLoginAt = new Date();
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: user.lastLoginAt } });
  await audit(anon(req, user), 'auth.login', { entity: 'User', id: user._id, summary: `${user.name} signed in` });
  await sendSession(req, res, user);
});

exports.refresh = h(async (req, res) => {
  // Nobody has signed in on this browser yet: an ordinary answer, not an error.
  if (!req.cookies[tokens.COOKIE]) return res.json({ token: null, user: null });
  try {
    const { refresh, session, token } = await tokens.rotateSession(req.cookies[tokens.COOKIE]);
    if (refresh) res.cookie(tokens.COOKIE, refresh, tokens.cookieOptions());
    return res.json({ token, user: await profile(session.user, req.headers['x-branch-id']) });
  } catch (err) {
    if (err.status === 401) res.clearCookie(tokens.COOKIE, { ...tokens.cookieOptions(), maxAge: undefined });
    throw err;
  }
});

exports.logout = h(async (req, res) => {
  const cookie = req.cookies[tokens.COOKIE];
  if (cookie) await Session.updateOne({ tokenHash: sha256(cookie) }, { $set: { revokedAt: new Date() } });
  res.clearCookie(tokens.COOKIE, { ...tokens.cookieOptions(), maxAge: undefined });
  res.json({ message: 'Signed out' });
});

exports.me = h(async (req, res) => res.json(await profile(req.user, req.headers['x-branch-id'])));

exports.updateProfile = h(async (req, res) => {
  Object.assign(req.user, req.body);
  await req.user.save();
  res.json(await profile(req.user, req.headers['x-branch-id']));
});

exports.changePassword = h(async (req, res) => {
  const user = await User.findById(req.user._id).select('+password');
  if (!(await user.matchPassword(req.body.currentPassword))) throw badRequest('Your current password is not correct', 'BAD_PASSWORD');
  if (req.body.currentPassword === req.body.newPassword) throw badRequest('Choose a password you have not just used');
  user.password = req.body.newPassword;
  user.mustChangePassword = false;
  await user.save();
  await tokens.revokeSessions(user._id, req.sessionId);
  await audit(req.actor, 'auth.password_changed', { entity: 'User', id: user._id, summary: `${user.name} changed their password` });
  res.json({ message: 'Password changed. Other devices have been signed out.' });
});

/** Create a one-hour, single-use reset link. */
const createReset = async (user, createdBy) => {
  const token = randomToken();
  await PasswordReset.updateMany({ user: user._id, usedAt: null }, { $set: { usedAt: new Date() } });
  await PasswordReset.create({ user: user._id, tokenHash: sha256(token), createdBy, expiresAt: new Date(Date.now() + 3600e3) });
  return `${env.appUrl}/reset-password#${token}`;
};
exports.createReset = createReset;

exports.forgotPassword = h(async (req, res) => {
  const key = req.body.login.toLowerCase();
  const user = await User.findOne({ $or: [{ username: key }, { email: key }], isActive: true });
  if (user) {
    if (mailConfigured()) {
      const link = await createReset(user);
      sendMail({
        to: user.email, subject: 'Reset your H-smart Serve password',
        text: `Hello ${user.name},\n\nUse this link within one hour to choose a new password:\n${link}\n\nIf you did not ask for this, you can ignore this email.\n\nH-smart Serve by Hungora`,
      }).catch((err) => req.log?.error({ err }, 'Reset email failed'));
    } else if (user.branches[0] || user.restaurant) {
      const branch = user.branches[0] || (await Branch.findOne({ restaurant: user.restaurant }).select('_id').lean())?._id;
      if (branch) await notify({ restaurant: user.restaurant, branch }, { type: 'password_reset', permission: P.MANAGE_USERS, title: 'Password help needed', body: `${user.name} (${user.username}) cannot sign in`, link: '/admin/staff', dedupeKey: `reset:${user._id}` });
    }
  }
  // Same answer either way, so this cannot be used to find out who has an account.
  res.json({ email: mailConfigured(), message: mailConfigured() ? 'If that account exists, a reset link is on its way to its email address.' : 'If that account exists, your manager has been told and can give you a reset link.' });
});

exports.resetPassword = h(async (req, res) => {
  const row = await PasswordReset.findOneAndUpdate({ tokenHash: sha256(req.body.token), usedAt: null, expiresAt: { $gt: new Date() } }, { $set: { usedAt: new Date() } });
  const user = row && (await User.findById(row.user));
  if (!user?.isActive) throw badRequest('This reset link has expired or was already used', 'RESET_INVALID');
  user.password = req.body.password;
  user.mustChangePassword = false;
  user.failedLogins = 0;
  user.lockedUntil = undefined;
  await user.save();
  await tokens.revokeSessions(user._id);
  await audit(anon(req, user), 'auth.password_reset', { entity: 'User', id: user._id, summary: `${user.name} reset their password` });
  res.json({ message: 'Password changed. You can sign in now.' });
});

exports.sessions = h(async (req, res) => {
  const rows = await Session.find({ user: req.user._id, revokedAt: null, expiresAt: { $gt: new Date() } }).select('userAgent ip lastUsedAt createdAt').sort({ lastUsedAt: -1 }).lean();
  res.json(rows.map((s) => ({ ...s, current: String(s._id) === String(req.sessionId) })));
});
exports.revokeSession = h(async (req, res) => {
  await Session.updateOne({ _id: req.params.id, user: req.user._id }, { $set: { revokedAt: new Date() } });
  res.json({ message: 'Device signed out' });
});
exports.activity = h(async (req, res) => res.json(await paginate(AuditLog, { user: req.user._id }, { page: req.query.page, limit: req.query.limit })));

exports.setupState = h(async (_req, res) => res.json(await setupState()));
exports.setup = h(async (req, res) => {
  const user = await completeSetup(req.body);
  await audit(anon(req, user), 'setup.completed', { entity: 'User', id: user._id, summary: `${user.name} set up H-smart Serve` });
  res.status(201);
  await sendSession(req, res, user);
});
exports.checkSetup = h(async (req, res) => { await checkSetupCode(req.body.setupToken); res.json({ ok: true }); });
exports.setupSample = h(async (req, res) => {
  const { user } = await startSample(req.body);
  await audit(anon(req, user), 'setup.completed', { entity: 'User', id: user._id, summary: `${user.name} started the sample restaurant` });
  res.status(201);
  await sendSession(req, res, user);
});
exports.rolePermissions = rolePermissions;
