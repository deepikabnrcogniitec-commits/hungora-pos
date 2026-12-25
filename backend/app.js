const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const pinoHttp = require('pino-http');
const env = require('./config/env');
const log = require('./config/logger');
const { pingDB, hasTransactions } = require('./config/db');
const { apiLimiter } = require('./middleware/rateLimit');
const { errorHandler, notFoundHandler } = require('./middleware/error');
const { version } = require('./package.json');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', env.trustProxy);
app.set('query parser', 'simple'); // no nested objects in query strings, so no operator injection

app.use(helmet({
  contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'blob:'], connectSrc: ["'self'", 'ws:', 'wss:'], fontSrc: ["'self'", 'data:'], objectSrc: ["'none'"], frameAncestors: ["'none'"], upgradeInsecureRequests: null } },
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  hsts: env.cookieSecure ? undefined : false,
}));
app.use(cors({ origin: (origin, cb) => cb(null, !origin || env.origins.includes(origin)), credentials: true }));
app.use(compression());
app.use(pinoHttp({ logger: log, autoLogging: { ignore: (req) => req.url === '/api/health' }, customLogLevel: (_q, r, e) => (e || r.statusCode >= 500 ? 'error' : r.statusCode >= 400 ? 'info' : 'debug'), serializers: { req: (r) => ({ id: r.id, method: r.method, url: r.url }), res: (r) => ({ statusCode: r.statusCode }) } }));

app.get('/api/health', async (_req, res) => {
  const db = await pingDB();
  res.status(db ? 200 : 503).json({ status: db ? 'ok' : 'degraded', database: db ? 'connected' : 'unavailable', transactions: hasTransactions(), version, uptime: Math.round(process.uptime()), timestamp: new Date().toISOString() });
});

app.use('/uploads', express.static(env.uploadDir, { maxAge: '30d', index: false, dotfiles: 'deny' }));
app.use('/api', apiLimiter);
// Before express.json(): webhook signatures are checked against the raw body.
app.use('/api/aggregator', require('./routes/aggregator'));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

app.use('/api/auth', require('./routes/auth'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/orders', require('./routes/orders'));
app.use('/api/kots', require('./routes/kots'));
app.use('/api/tables', require('./routes/tables'));
app.use('/api/menu', require('./routes/menu'));
app.use('/api/inventory', require('./routes/inventory'));
app.use('/api/customers', require('./routes/customers'));
app.use('/api/users', require('./routes/users'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api', require('./routes/settings'));
app.use('/api', require('./routes/misc'));
app.use('/api', notFoundHandler);

// In production one server can deliver the built frontend as well.
const dist = path.join(__dirname, '..', 'frontend', 'dist');
if (env.isProd && fs.existsSync(dist)) {
  app.use(express.static(dist, { index: false, setHeaders: (res, f) => res.setHeader('Cache-Control', f.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache') }));
  app.get('*', (_req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(dist, 'index.html')));
}
app.use(notFoundHandler);
app.use(errorHandler);
module.exports = app;
