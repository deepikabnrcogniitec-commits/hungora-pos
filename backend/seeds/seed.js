/**
 * Creates the sample restaurant in an EMPTY database, so staff can practise.
 * Run again later, it only adds missing sample records to that same restaurant.
 * It never deletes anything, and it stops if the database holds a real restaurant.
 * Passwords are random and shown once.
 *   npm run seed
 */
const crypto = require('crypto');
const mongoose = require('mongoose');
const env = require('../config/env');
const { connectDB } = require('../config/db');
const { runMigrations } = require('../scripts/migrate');
const { createSample } = require('../services/sample');
const { fillSample } = require('../services/sampleRecords');
const { Restaurant, Branch } = require('../models');

const newPassword = () => process.env.DEMO_PASSWORD || `${crypto.randomBytes(6).toString('base64url')}7a`;

(async () => {
  env.assertValid();
  if (env.isProd) throw new Error('The sample data is not for production. Open the setup page instead.');
  await connectDB();
  await runMigrations();
  const sample = await Restaurant.findOne({ isSample: true }).lean();
  if (sample) {
    const branch = await Branch.findOne({ restaurant: sample._id }).sort({ createdAt: 1 }).lean();
    const { bills } = await fillSample({ restaurant: sample._id, branch: branch._id });
    console.log(`Sample records added to ${sample.name}: ${bills} bills, and anything else that was missing. Sign-ins are unchanged.`);
    await mongoose.disconnect();
    return;
  }
  const { accounts } = await createSample({ username: 'owner', name: 'Demo Owner', password: newPassword() }, { staffPassword: newPassword, activity: process.env.DEMO_ACTIVITY !== 'off' });
  console.table(accounts);
  console.log('Sample restaurant created. Write these passwords down; they are not stored anywhere else.');
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
