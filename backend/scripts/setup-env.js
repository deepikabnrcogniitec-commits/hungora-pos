/** Create backend/.env with strong random secrets. Never touches a file that already exists. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const target = path.join(__dirname, '..', '.env');
if (fs.existsSync(target)) {
  const have = fs.readFileSync(target, 'utf8');
  const missing = ['MONGODB_URI', 'JWT_SECRET', 'ENCRYPTION_KEY'].filter((k) => !new RegExp(`^${k}=.+`, 'm').test(have));
  console.log(missing.length ? `backend/.env already exists and was not changed. Please add: ${missing.join(', ')}` : 'backend/.env already exists. Nothing changed.');
  process.exit(0);
}
const secret = () => crypto.randomBytes(48).toString('base64url');
const text = fs.readFileSync(path.join(__dirname, '..', '.env.example'), 'utf8').replace(/^JWT_SECRET=$/m, `JWT_SECRET=${secret()}`).replace(/^ENCRYPTION_KEY=$/m, `ENCRYPTION_KEY=${secret()}`);
fs.writeFileSync(target, text, { mode: 0o600 });
console.log('Created backend/.env with new random secrets.');
