/** Create an administrator from the server, e.g. when moving an old Kotbilling database across or after a lockout.
 *  node scripts/create-admin.js --username owner --name "Owner Name" --email owner@example.com [--role super_admin] */
const mongoose = require('mongoose');
const crypto = require('crypto');
const { parseArgs } = require('util');
const env = require('../config/env');
const { connectDB } = require('../config/db');
const { User, Restaurant, Branch } = require('../models');

const { values } = parseArgs({ options: { username: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' }, role: { type: 'string', default: 'super_admin' } } });
(async () => {
  if (!values.username || !values.name || !values.email) throw new Error('Give --username, --name and --email');
  if (!['super_admin', 'restaurant_admin'].includes(values.role)) throw new Error('--role must be super_admin or restaurant_admin');
  env.assertValid();
  await connectDB();
  const restaurant = await Restaurant.findOne().sort({ createdAt: 1 });
  if (!restaurant) throw new Error('No restaurant exists yet. Start the server and use the setup page instead.');
  const password = `${crypto.randomBytes(9).toString('base64url')}7a`;
  await User.create({ restaurant: restaurant._id, branches: (await Branch.find({ restaurant: restaurant._id })).map((b) => b._id), username: values.username, name: values.name, email: values.email, role: values.role, password, mustChangePassword: true });
  console.log(`Account created. Temporary password (shown once): ${password}`);
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
