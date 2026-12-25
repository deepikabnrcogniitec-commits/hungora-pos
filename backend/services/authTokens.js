const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { Session } = require('../models');
const { randomToken, sha256 } = require('../utils/crypto');
const { unauthorized } = require('../utils/errors');
const { disconnectUser } = require('./realtime');

const COOKIE = 'hss_refresh';
const cookieOptions = () => ({ httpOnly: true, secure: env.cookieSecure, sameSite: 'strict', path: '/api/auth', maxAge: env.refreshDays * 864e5 });

const accessToken = (user, sessionId) => jwt.sign({ sid: String(sessionId) }, env.jwtSecret, { subject: String(user._id), expiresIn: env.accessTtl, algorithm: 'HS256' });

const startSession = async (user, req) => {
  const refresh = randomToken(48);
  const session = await Session.create({
    user: user._id, tokenHash: sha256(refresh), userAgent: (req.headers['user-agent'] || '').slice(0, 300), ip: req.ip,
    expiresAt: new Date(Date.now() + env.refreshDays * 864e5),
  });
  return { refresh, session, token: accessToken(user, session._id) };
};

/**
 * Swap a refresh token for a new one. If an already-used token turns up, it may
 * have been stolen, so the session is ended. A short grace period covers two
 * browser tabs refreshing at the same moment.
 */
const rotateSession = async (refresh) => {
  if (!refresh) throw unauthorized('Please sign in', 'NO_SESSION');
  const hash = sha256(refresh);
  const next = randomToken(48);
  const session = await Session.findOneAndUpdate(
    { tokenHash: hash, revokedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { tokenHash: sha256(next), previousHash: hash, rotatedAt: new Date(), lastUsedAt: new Date(), expiresAt: new Date(Date.now() + env.refreshDays * 864e5) } },
    { returnDocument: 'after' },
  ).populate('user');
  if (session) {
    if (!session.user?.isActive) throw unauthorized('This account is deactivated', 'ACCOUNT_DISABLED');
    return { refresh: next, session, token: accessToken(session.user, session._id) };
  }
  const reused = await Session.findOne({ previousHash: hash, revokedAt: null }).populate('user');
  if (reused) {
    if (Date.now() - reused.rotatedAt < 20_000 && reused.user?.isActive) {
      return { refresh: null, session: reused, token: accessToken(reused.user, reused._id) };
    }
    reused.revokedAt = new Date();
    await reused.save();
    disconnectUser(reused.user?._id);
  }
  throw unauthorized('Your session has ended. Please sign in again', 'SESSION_ENDED');
};

const revokeSessions = async (userId, exceptSession) => {
  await Session.updateMany({ user: userId, revokedAt: null, ...(exceptSession && { _id: { $ne: exceptSession } }) }, { $set: { revokedAt: new Date() } });
  if (!exceptSession) disconnectUser(userId);
};

module.exports = { COOKIE, cookieOptions, startSession, rotateSession, revokeSessions };
