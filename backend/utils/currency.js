/**
 * Currencies with two decimals, so all amounts stay in hundredths.
 * `print` is what a thermal printer's basic character set can show.
 */
const CURRENCIES = {
  INR: { symbol: '₹', print: 'Rs ' },
  AED: { symbol: 'AED ', print: 'AED ' },
  AUD: { symbol: 'A$', print: 'A$' },
  CAD: { symbol: 'C$', print: 'C$' },
  EUR: { symbol: '€', print: 'EUR ' },
  GBP: { symbol: '£', print: 'GBP ' },
  LKR: { symbol: 'LKR ', print: 'LKR ' },
  MYR: { symbol: 'RM ', print: 'RM ' },
  NPR: { symbol: 'NPR ', print: 'NPR ' },
  QAR: { symbol: 'QAR ', print: 'QAR ' },
  SAR: { symbol: 'SAR ', print: 'SAR ' },
  SGD: { symbol: 'S$', print: 'S$' },
  USD: { symbol: '$', print: '$' },
};
const currencyOf = (code) => CURRENCIES[code] || CURRENCIES.INR;

/** Messages are written with ₹; this shows them in the restaurant's own currency. */
const localise = (text, code) => (text && code && code !== 'INR' ? String(text).replaceAll('₹', currencyOf(code).symbol) : text);

module.exports = { CURRENCIES, currencyOf, localise };
