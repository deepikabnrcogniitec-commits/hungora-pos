/** The only place that sends socket events. Rooms are per branch, so tenants never see each other's data. */
const { AsyncLocalStorage } = require('async_hooks');

let io = null;

// Past sample bills run inside `quietly`, so nobody's screen fills with alerts and no printer starts.
const quiet = new AsyncLocalStorage();
const quietly = (work) => quiet.run(true, work);
const isQuiet = () => quiet.getStore() === true;

const room = {
  branch: (id) => `branch:${id}`,
  perm: (id, permission) => `branch:${id}:${permission}`,
  user: (id) => `user:${id}`,
};

const emitBranch = (branch, event, data) => !isQuiet() && io?.to(room.branch(branch)).emit(event, data);
const emitPermission = (branch, permission, event, data) => io?.to(room.perm(branch, permission)).emit(event, data);
const emitUser = (user, event, data) => io?.to(room.user(user)).emit(event, data);
const disconnectUser = (user) => io?.in(room.user(user)).disconnectSockets(true);

module.exports = { quietly, isQuiet, setIO: (x) => { io = x; }, room, emitBranch, emitPermission, emitUser, disconnectUser };
