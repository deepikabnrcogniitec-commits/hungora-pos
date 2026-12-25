const mongoose = require('mongoose');
const { hasTransactions } = require('../config/db');
const log = require('../config/logger');

/**
 * Run `work` atomically. On a replica set this is a MongoDB transaction; on a
 * standalone server the steps run one by one and rely on version checks and
 * unique indexes. `after(fn)` queues side effects (socket events, printing)
 * that must only happen once the data is saved.
 *
 * MongoDB does not allow parallel operations in one transaction, so `work`
 * must await its queries one at a time.
 */
const tx = async (work) => {
  let queue = [];
  const after = (fn) => queue.push(fn);
  let result;
  if (hasTransactions()) {
    await mongoose.connection.transaction(async () => {
      queue = []; // the driver may retry the whole callback
      result = await work(after);
    });
  } else {
    result = await work(after);
  }
  for (const fn of queue) {
    try {
      await fn();
    } catch (err) {
      log.error({ err }, 'Post-commit step failed');
    }
  }
  return result;
};

module.exports = tx;
