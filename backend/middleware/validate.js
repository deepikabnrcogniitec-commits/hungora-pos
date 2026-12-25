const { badRequest } = require('../utils/errors');

/** validate({ body, query, params }) with Zod schemas. Parsed values replace the raw ones. */
const validate = (schemas) => (req, _res, next) => {
  for (const part of ['params', 'query', 'body']) {
    if (!schemas[part]) continue;
    const r = schemas[part].safeParse(req[part] ?? {});
    if (!r.success) {
      const details = r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
      const first = details[0];
      return next(badRequest(first.field ? `${first.field}: ${first.message}` : first.message, 'VALIDATION', details));
    }
    req[part] = r.data;
  }
  next();
};

module.exports = validate;
