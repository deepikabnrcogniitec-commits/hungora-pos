const { AuditLog } = require('../models');
const { getSettings } = require('./settings');
const { localise } = require('../utils/currency');
const log = require('../config/logger');

/** Record who did what. Inside a transaction the entry commits or rolls back with the change itself. */
const audit = async (actor, action, { entity, id, summary, meta } = {}) => {
  const text = summary?.includes('₹') && actor.scope?.branch ? localise(summary, (await getSettings(actor.scope)).currency) : summary;
  const row = {
    restaurant: actor.scope?.restaurant, branch: actor.scope?.branch,
    user: actor.user?._id, userName: actor.user?.name || 'System', role: actor.user?.role,
    action, entity, entityId: id, summary: text?.slice(0, 300), meta, ip: actor.ip,
  };
  log.debug({ action, summary }, 'audit');
  await new AuditLog(row).save();
};

module.exports = audit;
