const log = require('../config/logger');
const { getSettings } = require('../services/settings');
const { localise } = require('../utils/currency');

const notFoundHandler = (req, res) => res.status(404).json({ message: 'That address does not exist', code: 'NOT_FOUND' });

const errorHandler = async (err, req, res, _next) => {
  let { status, message, code, details } = err;
  if (err.name === 'ValidationError') {
    status = 400;
    code = 'VALIDATION';
    message = Object.values(err.errors).map((e) => e.message).join('. ');
  } else if (err.name === 'CastError') {
    status = 400;
    code = 'INVALID_ID';
    message = `Invalid ${err.path}`;
  } else if (err.name === 'VersionError' || err.hasErrorLabel?.('TransientTransactionError')) {
    status = 409;
    code = 'STALE';
    message = 'Someone else changed this at the same time. Refresh and try again.';
  } else if (err.code === 11000) {
    status = 409;
    code = 'DUPLICATE';
    const field = Object.keys(err.keyPattern || {}).filter((k) => !['branch', 'restaurant'].includes(k)).join(', ');
    message = `A record with this ${field || 'value'} already exists`;
  } else if (err.name === 'MulterError') {
    status = 400;
    message = err.code === 'LIMIT_FILE_SIZE' ? 'The file is too large' : err.message;
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'The request body is not valid JSON';
  } else if (err.type === 'entity.too.large') {
    status = 413;
    message = 'The request is too large';
  }
  if (!status || status >= 500) {
    (req.log || log).error({ err }, 'Unhandled error');
    status = status || 500;
    message = 'Something went wrong on the server. Please try again.';
    code = 'SERVER_ERROR';
    details = undefined;
  }
  if (message.includes('₹') && req.scope?.branch) message = localise(message, (await getSettings(req.scope).catch(() => ({}))).currency);
  res.status(status).json({ message, code, details });
};

module.exports = { errorHandler, notFoundHandler };
