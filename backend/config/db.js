const mongoose = require('mongoose');
const env = require('./env');
const log = require('./logger');

// Queries started inside a transaction join it automatically (see utils/tx.js).
mongoose.set('transactionAsyncLocalStorage', true);
mongoose.set('strictQuery', true);

let supportsTransactions = false;

const connectDB = async (uri = env.mongoUri) => {
  const conn = await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000, autoIndex: false });
  const hello = await conn.connection.db.admin().command({ hello: 1 });
  supportsTransactions = Boolean(hello.setName || hello.msg === 'isdbgrid');
  log.info({ host: conn.connection.host, db: conn.connection.name, supportsTransactions }, 'MongoDB connected');
  if (!supportsTransactions) {
    log.warn('MongoDB is a standalone server, so multi-document transactions are off. Use a replica set in production (see docs/DEPLOYMENT.md).');
  }
  return conn;
};

mongoose.connection.on('error', (err) => log.error({ err }, 'MongoDB connection error'));
mongoose.connection.on('disconnected', () => log.warn('MongoDB disconnected; the driver will keep reconnecting'));
mongoose.connection.on('reconnected', () => log.info('MongoDB reconnected'));

/** A real round trip, not just the driver's cached state. */
const pingDB = async () => {
  if (mongoose.connection.readyState !== 1) return false;
  try {
    await mongoose.connection.db.admin().command({ ping: 1 }, { timeoutMS: 2000 });
    return true;
  } catch {
    return false;
  }
};

module.exports = { connectDB, pingDB, hasTransactions: () => supportsTransactions };
