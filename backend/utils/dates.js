/** Business-day helpers. A business day starts at `dayStartHour` in the branch time zone. */
const offsetMs = (date, tz) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(date).map((x) => [x.type, x.value]),
  );
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(date.getTime() / 1000) * 1000;
};

/** 'YYYY-MM-DD' of the business day that contains `date`. */
const businessDate = (date = new Date(), { timezone = 'Asia/Kolkata', dayStartHour = 0 } = {}) =>
  new Date(date.getTime() + offsetMs(date, timezone) - dayStartHour * 3600e3).toISOString().slice(0, 10);

/** UTC instant at which business day `ymd` starts. */
const dayStart = (ymd, { timezone = 'Asia/Kolkata', dayStartHour = 0 } = {}) => {
  const local = Date.parse(`${ymd}T00:00:00Z`) + dayStartHour * 3600e3;
  const guess = new Date(local - offsetMs(new Date(local), timezone));
  return new Date(local - offsetMs(guess, timezone));
};

const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** Half-open [from, to) range covering whole business days. */
const dayRange = (from, to, opts) => ({ $gte: dayStart(from, opts), $lt: dayStart(addDays(to, 1), opts) });

/** Indian financial year label, e.g. 2026-12-24 -> '26-27'. */
const financialYear = (ymd) => {
  const y = Number(ymd.slice(0, 4));
  const start = Number(ymd.slice(5, 7)) >= 4 ? y : y - 1;
  return `${String(start % 100).padStart(2, '0')}-${String((start + 1) % 100).padStart(2, '0')}`;
};

module.exports = { businessDate, dayStart, dayRange, addDays, financialYear };
