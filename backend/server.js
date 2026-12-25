const http = require('http');
const mongoose = require('mongoose');
const env = require('./config/env');
const log = require('./config/logger');
const { connectDB } = require('./config/db');
const { runMigrations } = require('./scripts/migrate');
const { prepareSetup } = require('./services/setup');
const { retryDue } = require('./services/aggregator');
const attachSockets = require('./sockets');

const start = async () => {
  env.assertValid();
  await connectDB();
  await runMigrations();
  const app = require('./app');
  const server = http.createServer(app);
  const io = attachSockets(server);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(env.port, resolve); });
  log.info(`H-smart Serve API is running on http://localhost:${env.port}`);
  await prepareSetup();
  const retry = setInterval(() => retryDue().catch((err) => log.error({ err }, 'Platform retry failed')), 60_000);

  const stop = async (signal) => {
    log.info(`${signal} received, shutting down`);
    clearInterval(retry);
    setTimeout(() => process.exit(1), 10_000).unref();
    await new Promise((r) => { io.close(r); });
    await mongoose.disconnect();
    process.exit(0);
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
};

process.on('unhandledRejection', (err) => log.error({ err }, 'Unhandled rejection'));
start().catch((err) => {
  log.fatal(err.message);
  process.exit(1);
});
