const { mongoose, model } = require('./_base');

const s = new mongoose.Schema({ _id: String, seq: { type: Number, default: 0 } });
s.statics.next = async function next(key, start = 1) {
  const doc = await this.findOneAndUpdate({ _id: key }, [{ $set: { seq: { $add: [{ $ifNull: ['$seq', start - 1] }, 1] } } }], {
    upsert: true, returnDocument: 'after', updatePipeline: true,
  });
  return doc.seq;
};
module.exports = model('Counter', s);
