const { PERMISSIONS } = require('../utils/permissions');
const { forbidden, unauthorized } = require('../utils/errors');

/** Allow the request when the user holds at least one of `permissions`. */
const requirePermission = (...permissions) => (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  if (!permissions.some((p) => req.permissions.has(p))) return next(forbidden());
  next();
};

module.exports = { requirePermission, PERMISSIONS };
