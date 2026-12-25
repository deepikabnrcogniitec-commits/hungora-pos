const { Restaurant, Branch } = require('../models');
const { reports, runReport } = require('../services/reports');
const files = require('../services/reports/export');
const { getSettings, dayOpts } = require('../services/settings');
const audit = require('../services/audit');
const h = require('../utils/asyncHandler');
const { businessDate } = require('../utils/dates');
const { badRequest } = require('../utils/errors');

const TYPES = { csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf: 'application/pdf' };

const prepare = async (req) => {
  const settings = await getSettings(req.scope);
  const today = businessDate(new Date(), dayOpts(settings));
  const from = req.query.from || today;
  const to = req.query.to || req.query.from || today;
  if (from > to) throw badRequest('The start date is after the end date');
  if (Date.parse(to) - Date.parse(from) > 366 * 864e5) throw badRequest('Choose a period of up to one year');
  return { settings, from, to };
};

exports.list = (_req, res) => res.json(Object.entries(reports).map(([id, r]) => ({ id, title: r.title, group: Boolean(r.group) })));
exports.run = h(async (req, res) => {
  const p = await prepare(req);
  res.json(await runReport(req.params.name, { ...req.query, ...p, scope: req.scope }));
});
exports.export = h(async (req, res) => {
  const p = await prepare(req);
  const { format, name } = req.params;
  const [r, restaurant, branch] = await Promise.all([runReport(name, { ...req.query, page: undefined, limit: undefined, ...p, scope: req.scope }), Restaurant.findById(req.scope.restaurant).lean(), Branch.findById(req.scope.branch).lean()]);
  if (format === 'pdf' && r.rows.length > 5000) throw badRequest('This report is too long for PDF. Use Excel or a shorter period.');
  const tz = p.settings.day.timezone;
  const body = await files[format](r, format === 'csv' ? tz : { tz, restaurant: `${restaurant?.name || 'Restaurant'}${branch ? `, ${branch.name}` : ''}` });
  await audit(req.actor, 'report.exported', { summary: `${r.title} exported as ${format.toUpperCase()} (${p.from} to ${p.to})` });
  res.type(TYPES[format]).attachment(`${name}-${p.from}-to-${p.to}.${format}`).send(body);
});
