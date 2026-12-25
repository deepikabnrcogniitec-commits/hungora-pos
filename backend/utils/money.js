/**
 * Money helpers. Every calculation in the app runs on integer paise.
 * Rupee values with two decimals are only used at the edges (API and database).
 */
const toPaise = (rupees) => {
  const n = Number(rupees);
  if (!Number.isFinite(n)) throw new TypeError(`Not a money amount: ${rupees}`);
  // toFixed(3) first removes binary noise such as 1.005 * 100 = 100.49999
  return Math.round(Number((n * 100).toFixed(3)));
};

const toRupees = (paise) => Math.round(paise) / 100;

/** Percentages are converted to basis points so 2.5% is the integer 250. */
const toBps = (percent) => Math.round(Number(percent || 0) * 100);

const percentOf = (paise, percent) => Math.round((paise * toBps(percent)) / 10000);

/** Split `total` across `weights` so the parts always add up exactly to `total`. */
const allocate = (total, weights) => {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!sum || !total) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i] += 1;
    left -= 1;
  }
  return out;
};

const sumPaise = (list, pick = (x) => x) => list.reduce((s, x) => s + toPaise(pick(x) || 0), 0);

module.exports = { toPaise, toRupees, toBps, percentOf, allocate, sumPaise };
