const { MenuItem, MenuCategory, KitchenStation, ModifierGroup } = require('../models');
const { badRequest, conflict } = require('../utils/errors');
const { toPaise, toRupees, percentOf } = require('../utils/money');

/** Minutes past midnight and weekday, in the branch time zone. */
const localTime = (now, timezone) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: timezone, hourCycle: 'h23', weekday: 'short', hour: '2-digit', minute: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value]));
  return { minutes: Number(p.hour) * 60 + Number(p.minute), day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
};
const toMinutes = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + m; };

const happyHourActive = (menuItem, now, timezone) => {
  const hh = menuItem.happyHour;
  if (!hh?.enabled || !hh.percentOff) return false;
  const { minutes, day } = localTime(now, timezone);
  const start = toMinutes(hh.start);
  const end = toMinutes(hh.end);
  if (start <= end) return hh.days.includes(day) && minutes >= start && minutes < end;
  // Runs past midnight: the early hours belong to the previous day.
  return (hh.days.includes(day) && minutes >= start) || (hh.days.includes((day + 6) % 7) && minutes < end);
};

const taxRateFor = (menuItem, settings) => {
  const rules = settings.tax?.rules || [];
  const rule = (menuItem?.taxRule && rules.find((r) => String(r._id) === String(menuItem.taxRule))) || rules.find((r) => r.isDefault);
  return rule?.rate ?? 0;
};

/**
 * Turn what the till sent (ids, quantities, choices) into priced order lines.
 * Prices always come from the menu; any price sent by the client is ignored.
 */
const buildItems = async (actor, requested, settings, now = new Date()) => {
  const { branch } = actor.scope;
  const ids = [...new Set(requested.map((r) => String(r.menuItem)))];
  const menu = new Map((await MenuItem.find({ _id: { $in: ids }, branch, isArchived: { $ne: true } }).lean()).map((m) => [String(m._id), m]));
  const comboIds = [...menu.values()].flatMap((m) => (m.isCombo ? m.comboItems.map((c) => c.menuItem) : []));
  const parts = new Map((comboIds.length ? await MenuItem.find({ _id: { $in: comboIds }, branch }).lean() : []).map((m) => [String(m._id), m]));
  const categories = new Map((await MenuCategory.find({ branch }).lean()).map((c) => [c.key, c]));
  const stations = await KitchenStation.find({ branch, isActive: true }).sort({ sort: 1 }).lean();
  const groupIds = [...menu.values()].flatMap((m) => m.modifierGroups || []);
  const groups = new Map((groupIds.length ? await ModifierGroup.find({ _id: { $in: groupIds }, branch }).lean() : []).map((g) => [String(g._id), g]));

  const activeStation = (id) => id && stations.find((s) => String(s._id) === String(id))?._id;
  const fallback = (stations.find((s) => s.isDefault) || stations[0])?._id || null;
  const stationFor = (m) => activeStation(m.station) || activeStation(categories.get(m.category)?.station) || fallback;

  return requested.map((r) => {
    const m = menu.get(String(r.menuItem));
    if (!m) throw badRequest('One of these items is no longer on the menu', 'ITEM_MISSING');
    if (!m.available) throw conflict(`${m.name} is sold out`, 'ITEM_UNAVAILABLE');

    let base = m.price;
    let variant = null;
    if (m.variants?.length) {
      variant = m.variants.find((v) => String(v._id) === String(r.variantId));
      if (!variant) throw badRequest(`Choose a size for ${m.name}`, 'VARIANT_REQUIRED');
      if (!variant.isAvailable) throw conflict(`${m.name} (${variant.name}) is sold out`, 'ITEM_UNAVAILABLE');
      base = variant.price;
    }
    const happyHour = happyHourActive(m, now, settings.day?.timezone || 'Asia/Kolkata');
    let paise = toPaise(base);
    if (happyHour) paise -= percentOf(paise, m.happyHour.percentOff);

    const chosen = [...new Set((r.modifiers || []).map(String))];
    const modifiers = [];
    for (const gid of m.modifierGroups || []) {
      const g = groups.get(String(gid));
      if (!g) continue;
      const picked = g.options.filter((o) => chosen.includes(String(o._id)));
      if (picked.length < g.minSelect) throw badRequest(`${m.name}: choose at least ${g.minSelect} from ${g.name}`, 'MODIFIER_REQUIRED');
      if (g.maxSelect && picked.length > g.maxSelect) throw badRequest(`${m.name}: choose at most ${g.maxSelect} from ${g.name}`, 'MODIFIER_LIMIT');
      for (const o of picked) {
        if (!o.isAvailable) throw conflict(`${o.name} is not available`, 'ITEM_UNAVAILABLE');
        modifiers.push({ groupId: g._id, optionId: o._id, name: o.name, price: o.price });
        paise += toPaise(o.price);
      }
    }
    if (modifiers.length !== chosen.length) throw badRequest(`${m.name}: one of the choices is not valid`, 'MODIFIER_INVALID');

    return {
      menuItem: m._id, name: m.name, category: m.category, variantId: variant?._id || null, variantName: variant?.name || '', modifiers,
      comboItems: m.isCombo ? m.comboItems.map((c) => {
        const p = parts.get(String(c.menuItem));
        if (!p) throw conflict(`${m.name} includes an item that no longer exists`, 'COMBO_BROKEN');
        const v = p.variants?.find((x) => String(x._id) === String(c.variantId));
        return { menuItem: p._id, variantId: v?._id, name: v ? `${p.name} (${v.name})` : p.name, quantity: c.quantity, station: stationFor(p) };
      }) : [],
      quantity: r.quantity, price: toRupees(paise), basePrice: base, happyHour, isVeg: m.isVeg, notes: r.notes || '',
      taxRate: taxRateFor(m, settings), hsn: m.hsn, station: stationFor(m), kitchenStatus: 'unsent', addedBy: actor.user?._id,
    };
  });
};

module.exports = { buildItems, taxRateFor, happyHourActive };
