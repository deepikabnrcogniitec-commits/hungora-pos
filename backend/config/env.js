const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const isProd = process.env.NODE_ENV === 'production';
const isTest = process.env.NODE_ENV === 'test';

const env = {
  isProd,
  isTest,
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGODB_URI,
  jwtSecret: process.env.JWT_SECRET,
  accessTtl: process.env.JWT_ACCESS_TTL || '15m',
  refreshDays: Number(process.env.REFRESH_TTL_DAYS) || 7,
  encryptionKey: process.env.ENCRYPTION_KEY,
  setupToken: process.env.SETUP_TOKEN || '',
  // Lets the setup page offer a practice restaurant. Off in production unless asked for.
  sampleData: process.env.SAMPLE_DATA ? process.env.SAMPLE_DATA === 'on' : !isProd,
  appUrl: (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, ''),
  origins: (process.env.FRONTEND_URL || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',').map((s) => s.trim()).filter(Boolean),
  uploadDir: path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads')),
  trustProxy: Number(process.env.TRUST_PROXY || 0),
  // Set COOKIE_SECURE=false only when serving over plain HTTP on a trusted LAN.
  cookieSecure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd,
  logLevel: process.env.LOG_LEVEL || (isTest ? 'silent' : 'info'),
  rateLimit: process.env.RATE_LIMIT !== 'off',
  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    from: process.env.SMTP_FROM,
  },
};

const problems = [];
if (!env.mongoUri) problems.push('MONGODB_URI is not set');
if (!env.jwtSecret || env.jwtSecret.length < 32) problems.push('JWT_SECRET must be at least 32 characters');
if (!env.encryptionKey || env.encryptionKey.length < 32) problems.push('ENCRYPTION_KEY must be at least 32 characters');

env.assertValid = () => {
  if (problems.length) {
    throw new Error(`Invalid configuration:\n  - ${problems.join('\n  - ')}\nRun "npm run setup:env" to create a .env with secure values.`);
  }
};

module.exports = env;
