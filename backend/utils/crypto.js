const crypto = require('crypto');
const env = require('../config/env');

const key = () => crypto.createHash('sha256').update(String(env.encryptionKey)).digest();

/** AES-256-GCM for third-party credentials stored in the database. */
const encrypt = (plain) => {
  if (!plain) return '';
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return `enc:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${data.toString('base64')}`;
};

const decrypt = (value) => {
  if (!value || !value.startsWith('enc:')) return value || ''; // values saved before encryption
  const [, iv, tag, data] = value.split(':');
  const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
};

const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

module.exports = { encrypt, decrypt, sha256, randomToken, safeEqual };
