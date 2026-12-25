let zone = 'Asia/Kolkata';
let startHour = 0;
export const setClock = (day) => { zone = day?.timezone || zone; startHour = day?.startHour || 0; };
export const getZone = () => zone;

/** Amounts are never converted; this only changes how they are written. Keep the codes in step with backend/utils/currency.js. */
export const CURRENCIES = { INR: ['₹', 'Indian rupee'], AED: ['AED ', 'UAE dirham'], AUD: ['A$', 'Australian dollar'], CAD: ['C$', 'Canadian dollar'], EUR: ['€', 'Euro'], GBP: ['£', 'British pound'], LKR: ['LKR ', 'Sri Lankan rupee'], MYR: ['RM ', 'Malaysian ringgit'], NPR: ['NPR ', 'Nepalese rupee'], QAR: ['QAR ', 'Qatari riyal'], SAR: ['SAR ', 'Saudi riyal'], SGD: ['S$', 'Singapore dollar'], USD: ['$', 'US dollar'] };
let currency = 'INR';
export const setCurrency = (code) => { currency = CURRENCIES[code] ? code : 'INR'; };
export const symbol = () => CURRENCIES[currency][0];
export const isRupee = () => currency === 'INR';

const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const intl = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
export const money = (n) => `${symbol()}${(isRupee() ? inr : intl).format(Number(n) || 0)}`;
/** Drops the paise when there are none, for prices and headline numbers. */
export const price = (n) => (Number(n) % 1 ? money(n) : `${symbol()}${isRupee() ? whole.format(Number(n) || 0) : Math.round(Number(n) || 0).toLocaleString('en-US')}`);
export const compact = (n) => {
  const big = isRupee() ? [[1e7, 'Cr'], [1e5, 'L']] : [[1e9, 'B'], [1e6, 'M']];
  const [size, unit] = big.find(([v]) => n >= v) || (n >= 1000 ? [1000, 'k'] : [1, '']);
  return `${symbol()}${(n / size).toFixed(unit === '' || (unit === 'k' && n >= 1e4) ? 0 : 1)}${unit}`;
};
export const number = (n) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 }).format(Number(n) || 0);

const dt = (d, o) => (d ? new Intl.DateTimeFormat('en-IN', { timeZone: zone, ...o }).format(new Date(d)) : '');
export const time = (d) => dt(d, { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
export const date = (d) => dt(d, { day: 'numeric', month: 'short', year: 'numeric' });
export const day = (d) => dt(d, { weekday: 'short', day: 'numeric', month: 'short' });
export const dateTime = (d) => (d ? `${dt(d, { day: 'numeric', month: 'short' })}, ${time(d)}` : '');
/** YYYY-MM-DD in the restaurant's time zone. */
export const ymd = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
/** The business day running now. With a 5 AM start, 1 AM still belongs to the day before, as on the server. */
export const today = () => ymd(Date.now() - startHour * 36e5);
export const addDays = (s, n) => new Date(Date.parse(`${s}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

export const minutesSince = (d, now = Date.now()) => Math.max(0, Math.floor((now - new Date(d)) / 60000));
export const elapsed = (d, now) => { const m = minutesSince(d, now); return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)}d`; };
export const ago = (d, now) => (minutesSince(d, now) < 1 ? 'just now' : `${elapsed(d, now)} ago`);

export const label = (s) => String(s ?? '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
export const plural = (n, one, many = one.endsWith('y') && !/[aeiou]y$/.test(one) ? `${one.slice(0, -1)}ies` : `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;

export const ORDER_TYPES = { dine_in: 'Dine-in', takeaway: 'Takeaway', delivery: 'Delivery', online: 'Online' };
export const METHODS = { cash: 'Cash', card: 'Card', upi: 'UPI', online: 'Online', split: 'Split' };
export const ROLE_NAMES = { super_admin: 'Super admin', restaurant_admin: 'Restaurant admin', manager: 'Manager', cashier: 'Cashier', waiter: 'Waiter', kitchen_manager: 'Kitchen manager', kitchen_staff: 'Kitchen staff', inventory_manager: 'Inventory manager' };
export const PLATFORMS = { swiggy: 'Swiggy', zomato: 'Zomato' };
export const where = (o) => (o.type === 'dine_in' ? `Table ${o.tableNumber ?? '-'}` : o.type === 'online' ? PLATFORMS[o.platform] || label(o.platform) : ORDER_TYPES[o.type]);
export const isOpen = (o) => !['completed', 'cancelled'].includes(o.status);
