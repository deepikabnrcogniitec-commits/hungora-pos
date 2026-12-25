const mongoose = require('mongoose');

const { ObjectId, Mixed } = mongoose.Schema.Types;

/** Every operational record belongs to one restaurant and one branch. */
const tenant = {
  restaurant: { type: ObjectId, ref: 'Restaurant', index: true },
  branch: { type: ObjectId, ref: 'Branch' },
};
const ref = (model, extra = {}) => ({ type: ObjectId, ref: model, default: null, ...extra });
const money = (extra = {}) => ({ type: Number, default: 0, ...extra });
const text = (max = 500, extra = {}) => ({ type: String, trim: true, maxlength: max, default: '', ...extra });
const schema = (def, opts = {}) => new mongoose.Schema(def, { timestamps: true, ...opts });
const model = (name, s) => mongoose.models[name] || mongoose.model(name, s);

module.exports = { mongoose, ObjectId, Mixed, tenant, ref, money, text, schema, model };
