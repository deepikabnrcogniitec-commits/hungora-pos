const { Settings, Restaurant } = require('../models');

const cache = new Map();
const TTL = 15_000;

/** Branch settings as a plain object, created with defaults on first use. */
const getSettings = async (scope) => {
  const key = String(scope.branch);
  const hit = cache.get(key);
  if (hit && hit.at > Date.now() - TTL) return hit.value;
  let doc = await Settings.findOne({ branch: scope.branch });
  if (!doc) {
    doc = await Settings.findOneAndUpdate(
      { branch: scope.branch },
      { $setOnInsert: { restaurant: scope.restaurant, branch: scope.branch } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
  }
  const restaurant = await Restaurant.findById(doc.restaurant).select('currency').lean();
  const value = { ...doc.toObject(), currency: restaurant?.currency || 'INR' };
  cache.set(key, { at: Date.now(), value });
  return value;
};

const dayOpts = (settings) => ({ timezone: settings.day?.timezone || 'Asia/Kolkata', dayStartHour: settings.day?.startHour || 0 });

module.exports = { getSettings, dayOpts, clearSettings: (branch) => (branch ? cache.delete(String(branch)) : cache.clear()) };
