const bcrypt = require('bcryptjs');
const { schema, ref, text, ObjectId, model } = require('./_base');
const { ROLES } = require('../utils/permissions');

const s = schema({
  restaurant: ref('Restaurant'),
  branches: [{ type: ObjectId, ref: 'Branch' }],
  username: { type: String, required: [true, 'Username is required'], unique: true, trim: true, lowercase: true },
  password: { type: String, required: [true, 'Password is required'], minlength: 6, select: false },
  name: { type: String, required: [true, 'Name is required'], trim: true },
  email: { type: String, required: [true, 'Email is required'], unique: true, trim: true, lowercase: true },
  phone: text(20),
  // 'admin' is the original app's role; the migration turns it into restaurant_admin.
  role: { type: String, enum: [...Object.values(ROLES), 'admin'], default: 'waiter' },
  extraPermissions: [String],
  deniedPermissions: [String],
  department: text(60),
  employeeCode: text(30),
  joinedOn: Date,
  isActive: { type: Boolean, default: true },
  mustChangePassword: { type: Boolean, default: false },
  passwordChangedAt: Date,
  lastLoginAt: Date,
  failedLogins: { type: Number, default: 0 },
  lockedUntil: Date,
});
s.index({ restaurant: 1, role: 1 });

s.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 12);
  this.passwordChangedAt = new Date();
});
s.methods.matchPassword = function matchPassword(entered) {
  return bcrypt.compare(entered, this.password);
};
module.exports = model('User', s);
