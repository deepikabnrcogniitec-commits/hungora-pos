const { Table, Order, Reservation } = require('../models');
const { emitBranch } = require('./realtime');
const { getSettings } = require('./settings');

/**
 * Table status always follows its open orders. Called after anything that opens,
 * moves or closes an order, so status can never drift from reality.
 */
const syncTable = async (actor, tableId, after, { settled = false } = {}) => {
  if (!tableId) return null;
  const table = await Table.findOne({ _id: tableId, branch: actor.scope.branch });
  if (!table) return null;
  const open = await Order.findOne({ branch: actor.scope.branch, table: tableId, status: { $in: Order.OPEN } }).sort({ createdAt: -1 }).select('_id').lean();
  if (open) {
    if (table.status !== 'occupied') table.occupiedAt = new Date();
    table.status = 'occupied';
    table.currentOrderId = open._id;
  } else if (table.status === 'occupied') {
    const settings = await getSettings(actor.scope);
    const soon = await Reservation.findOne({ table: tableId, status: 'booked', startAt: { $gt: new Date(Date.now() - 30 * 60e3), $lt: new Date(Date.now() + 30 * 60e3) } }).lean();
    table.status = settled && settings.tables?.cleaningAfterPayment ? 'cleaning' : soon ? 'reserved' : 'available';
    table.currentOrderId = null;
    table.occupiedAt = undefined;
    await Reservation.updateMany({ table: tableId, status: 'seated' }, { $set: { status: 'completed' } });
    // Tables joined for this party go back to normal with it.
    await Table.updateMany({ branch: actor.scope.branch, mergedInto: tableId }, { $set: { mergedInto: null, status: table.status } });
  }
  await table.save();
  after(() => emitBranch(actor.scope.branch, 'table:updated', { _id: table._id, status: table.status }));
  return table;
};

module.exports = { syncTable };
