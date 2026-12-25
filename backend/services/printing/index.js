const net = require('net');
const { PrintJob, Kot } = require('../../models');
const { emitBranch, isQuiet } = require('../realtime');
const { badRequest } = require('../../utils/errors');
const log = require('../../config/logger');
const { kotDoc } = require('./documents');

// Printers live on the restaurant's own network. Refusing public addresses stops the
// server from being used to open connections elsewhere.
const isPrivateHost = (h) => /^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|127\.0\.0\.1)$/.test(h) && h.split('.').every((n) => Number(n) <= 255);

const sendTcp = (host, port, data, timeout = 5000) => new Promise((resolve, reject) => {
  const socket = net.createConnection({ host, port });
  const fail = (err) => { socket.destroy(); reject(err); };
  socket.setTimeout(timeout, () => fail(new Error('The printer did not respond')));
  socket.once('error', (e) => fail(new Error(e.code === 'ECONNREFUSED' ? 'The printer refused the connection' : `Could not reach the printer (${e.code || e.message})`)));
  socket.once('connect', () => socket.end(data, () => resolve()));
});

const publish = (job) => emitBranch(job.branch, 'print:job', { _id: job._id, status: job.status, error: job.error, title: job.title, printerName: job.printerName });

const deliver = async (jobId) => {
  const job = await PrintJob.findById(jobId).select('+payload');
  if (!job || job.connection !== 'network') return job;
  const { getSettings } = require('../settings');
  const settings = await getSettings({ restaurant: job.restaurant, branch: job.branch });
  const printer = settings.printers.find((p) => String(p._id) === String(job.printerId));
  job.attempts += 1;
  try {
    if (!printer) throw new Error('This printer was removed from settings');
    if (!isPrivateHost(printer.host)) throw new Error('Use the printer address on your local network, such as 192.168.1.50');
    await sendTcp(printer.host, printer.port, Buffer.from(job.payload, 'base64'));
    job.status = 'printed';
    job.error = '';
  } catch (err) {
    job.status = 'failed';
    job.error = err.message;
    log.warn({ job: job._id, error: err.message }, 'Print failed');
  }
  await job.save();
  publish(job);
  return job;
};

/** Save a job, then print it (network) or leave it for the print bridge to collect. */
const queueJob = async (scope, printer, { kind, title, data, order }) => {
  if (!printer || printer.connection === 'browser') throw badRequest('This printer prints from the browser');
  const job = await PrintJob.create({
    ...scope, printerId: printer._id, printerName: printer.name, connection: printer.connection, kind, title, payload: data.toString('base64'), order,
  });
  if (printer.connection === 'network') return deliver(job._id);
  publish(job);
  return job;
};

const activePrinter = (settings, purpose, station) => {
  const list = (settings.printers || []).filter((p) => p.isActive !== false && p.purpose === purpose);
  if (purpose !== 'kot') return list[0];
  return list.find((p) => p.stations?.some((s) => String(s) === String(station))) || list.find((p) => !p.stations?.length);
};

/** Automatic kitchen printing. Browser printers are handled by the till itself. */
const queueKotPrint = async (actor, kot, settings, { reprint = false, force = false } = {}) => {
  if (isQuiet() || (!force && !settings.kot?.autoPrint)) return null;
  const printer = activePrinter(settings, 'kot', kot.station);
  if (!printer || printer.connection === 'browser') return null;
  const data = kotDoc(kot, { paperWidth: printer.paperWidth, timezone: settings.day?.timezone, reprint });
  const job = await queueJob(actor.scope, printer, { kind: 'kot', title: `KOT ${kot.number}`, data, order: kot.order });
  await Kot.updateOne({ _id: kot._id }, { $inc: { printCount: 1 } });
  return job;
};

module.exports = { queueJob, queueKotPrint, activePrinter, deliver, isPrivateHost, publish };
