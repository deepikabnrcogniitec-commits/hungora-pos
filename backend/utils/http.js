const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const like = (s) => ({ $regex: escapeRegex(String(s).trim()), $options: 'i' });

/** Paginate a query. Returns { items, total, page, pages }. */
const paginate = async (Model, filter, { page = 1, limit = 25, sort = { createdAt: -1 }, populate, select, lean = true } = {}) => {
  let q = Model.find(filter).sort(sort).skip((page - 1) * limit).limit(limit);
  if (populate) q = q.populate(populate);
  if (select) q = q.select(select);
  if (lean) q = q.lean();
  const [items, total] = await Promise.all([q, Model.countDocuments(filter)]);
  return { items, total, page, pages: Math.max(1, Math.ceil(total / limit)) };
};

module.exports = { escapeRegex, like, paginate };
