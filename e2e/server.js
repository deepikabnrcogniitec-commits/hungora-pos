/** Starts the production server on a throwaway test database: node e2e/server.js <port> <database> [seed] */
const path = require('path');
const { spawnSync } = require('child_process');

const [, , port, db, seed] = process.argv;
if (!/_e2e(_|$)/.test(db)) throw new Error('Test databases must have "_e2e" in their name');
const backend = path.join(__dirname, '..', 'backend');
const base = (process.env.E2E_MONGODB || 'mongodb://127.0.0.1:27017/DB?replicaSet=rs0&directConnection=true').replace('/DB', `/${db}`);
Object.assign(process.env, {
  MONGODB_URI: base, PORT: port, FRONTEND_URL: `http://localhost:${port}`, APP_URL: `http://localhost:${port}`, COOKIE_SECURE: 'false', RATE_LIMIT: 'off', LOG_LEVEL: 'error', SETUP_TOKEN: 'e2e-setup-code', SMTP_HOST: '', UPLOAD_DIR: path.join(backend, 'uploads', 'e2e'),
  JWT_SECRET: 'e2e-only-secret-e2e-only-secret-e2e-only', ENCRYPTION_KEY: 'e2e-only-secret-e2e-only-secret-e2e-only', DEMO_PASSWORD: 'Demo12345', DEMO_ACTIVITY: 'off', SAMPLE_DATA: 'on',
});
(async () => {
  const mongoose = require(path.join(backend, 'node_modules', 'mongoose'));
  await mongoose.connect(base);
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  if (seed) {
    const r = spawnSync(process.execPath, ['seeds/seed.js'], { cwd: backend, env: { ...process.env, NODE_ENV: 'development' }, encoding: 'utf8' });
    if (r.status) throw new Error(r.stderr || r.stdout);
  }
  process.env.NODE_ENV = 'production';
  process.chdir(backend);
  const child = require('child_process').spawn(process.execPath, ['server.js'], { stdio: 'inherit' });
  ['SIGTERM', 'SIGINT'].forEach((s) => process.on(s, () => child.kill(s)));
  child.on('exit', (c) => process.exit(c || 0));
})().catch((e) => { console.error(e); process.exit(1); });
