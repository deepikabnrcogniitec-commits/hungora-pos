const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { User, Session, Branch } = require('../models');
const { effectivePermissions } = require('../services/access');
const { unauthorized, forbidden } = require('../utils/errors');

/** Turn an access token into a signed-in user. Shared by HTTP requests and sockets. */
const authenticateToken = async (token) => {
  let claims;
  try {
    claims = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] });
  } catch (err) {
    throw unauthorized(err.name === 'TokenExpiredError' ? 'Your session needs refreshing' : 'Please sign in again', err.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID');
  }
  const [user, session] = await Promise.all([User.findById(claims.sub), Session.findById(claims.sid).select('revokedAt expiresAt user').lean()]);
  if (!user || !session || String(session.user) !== String(user._id)) throw unauthorized('Please sign in again', 'SESSION_ENDED');
  if (session.revokedAt || session.expiresAt < new Date()) throw unauthorized('Your session has ended. Please sign in again', 'SESSION_ENDED');
  if (!user.isActive) throw unauthorized('This account is deactivated', 'ACCOUNT_DISABLED');
  return { user, sessionId: session._id, permissions: await effectivePermissions(user) };
};

/** Work out which restaurant and branch a request acts on, and refuse any the user has no access to. */
const resolveScope = async (user, requested) => {
  const filter = { isActive: true };
  if (user.role !== 'super_admin') filter.restaurant = user.restaurant;
  if (!['super_admin', 'restaurant_admin'].includes(user.role)) filter._id = { $in: user.branches };
  let branch;
  if (requested) {
    if (!/^[0-9a-f]{24}$/i.test(requested)) throw forbidden('You do not have access to that branch', 'BRANCH_DENIED');
    branch = await Branch.findOne({ $and: [filter, { _id: requested }] }).lean();
    if (!branch) throw forbidden('You do not have access to that branch', 'BRANCH_DENIED');
  } else {
    const home = user.restaurant ? { ...filter, restaurant: user.restaurant } : filter;
    branch = await Branch.findOne(home).sort({ createdAt: 1 }).lean();
  }
  if (!branch) throw forbidden('Your account is not assigned to an active branch', 'NO_BRANCH');
  return { restaurant: branch.restaurant, branch: branch._id };
};

const protect = async (req, _res, next) => {
  try {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) throw unauthorized('Please sign in to continue', 'NO_TOKEN');
    const auth = await authenticateToken(header.slice(7));
    req.user = auth.user;
    req.sessionId = auth.sessionId;
    req.permissions = auth.permissions;
    req.scope = await resolveScope(auth.user, req.headers['x-branch-id']);
    // Everything a service needs to know about who is acting.
    req.actor = { user: auth.user, permissions: auth.permissions, scope: req.scope, ip: req.ip };
    if (auth.user.mustChangePassword && !req.originalUrl.startsWith('/api/auth/')) {
      throw forbidden('Please choose a new password first', 'PASSWORD_CHANGE_REQUIRED');
    }
    next();
  } catch (err) {
    next(err);
  }
};

module.exports = { protect, authenticateToken, resolveScope };
