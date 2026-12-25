const { Server } = require('socket.io');
const env = require('./config/env');
const log = require('./config/logger');
const { authenticateToken, resolveScope } = require('./middleware/auth');
const { setIO, room } = require('./services/realtime');

/**
 * Sockets only carry news from the server. Clients cannot publish anything, and
 * each one joins only the rooms its account allows.
 */
const attachSockets = (server) => {
  const io = new Server(server, { cors: { origin: env.origins, credentials: true }, maxHttpBufferSize: 1e4 });
  io.use(async (socket, next) => {
    try {
      const { token, branch } = socket.handshake.auth || {};
      if (!token) throw new Error('Sign in first');
      const auth = await authenticateToken(token);
      const scope = await resolveScope(auth.user, branch);
      socket.data = { user: String(auth.user._id), session: String(auth.sessionId), token };
      socket.join([room.user(auth.user._id), room.branch(scope.branch), ...[...auth.permissions].map((p) => room.perm(scope.branch, p))]);
      next();
    } catch (err) {
      const e = new Error(err.message);
      e.data = { code: err.code || 'UNAUTHORIZED' };
      next(e);
    }
  });
  io.on('connection', (socket) => {
    log.debug({ user: socket.data.user }, 'Socket connected');
    // Check again now and then, so a revoked session or changed role takes effect on open connections.
    const timer = setInterval(async () => {
      const { Session, User } = require('./models');
      const [s, u] = await Promise.all([Session.findById(socket.data.session).select('revokedAt expiresAt').lean(), User.findById(socket.data.user).select('isActive').lean()]).catch(() => [true, true]);
      if (!s || s.revokedAt || s.expiresAt < new Date() || !u || u.isActive === false) socket.disconnect(true);
    }, 60_000);
    timer.unref();
    socket.on('disconnect', () => clearInterval(timer));
  });
  setIO(io);
  return io;
};
module.exports = attachSockets;
