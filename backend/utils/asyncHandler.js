/** Express 4 does not catch rejected promises, so every async controller goes through this. */
module.exports = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
