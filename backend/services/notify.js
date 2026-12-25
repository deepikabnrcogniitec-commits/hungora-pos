const { Notification } = require('../models');
const { getSettings } = require('./settings');
const { localise } = require('../utils/currency');
const { emitPermission, emitUser, isQuiet } = require('./realtime');

const TOGGLE = { new_order: 'newOrder', online_order: 'newOrder', kitchen_ready: 'kitchenReady', payment: 'payment', refund: 'payment', low_stock: 'lowStock' };

/** Save a notification and push it live to everyone in the branch who holds `permission`. */
const notify = async (scope, { type, title, body = '', link = '', permission, user, dedupeKey }) => {
  if (isQuiet()) return null;
  const settings = await getSettings(scope);
  if (TOGGLE[type] && settings.notifications?.[TOGGLE[type]] === false) return null;
  if (dedupeKey) {
    const recent = await Notification.exists({ branch: scope.branch, dedupeKey, createdAt: { $gt: new Date(Date.now() - 12 * 3600e3) } });
    if (recent) return null;
  }
  const row = await Notification.create({ ...scope, type, title: localise(title, settings.currency), body: localise(body, settings.currency), link, permission, user, dedupeKey });
  const payload = { ...row.toObject(), read: false, readBy: undefined };
  if (user) emitUser(user, 'notification', payload);
  else emitPermission(scope.branch, permission, 'notification', payload);
  return row;
};

module.exports = notify;
