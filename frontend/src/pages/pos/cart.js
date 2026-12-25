/** The unsent part of an order, kept on this device until it goes to the server. */
export const linePrice = (l, groups) => {
  const base = l.variantId ? l.item.variants.find((v) => v._id === l.variantId)?.livePrice : l.item.livePrice;
  return (base ?? l.item.livePrice) + groups.flatMap((g) => g.options).filter((o) => l.modifiers.includes(o._id)).reduce((s, o) => s + o.price, 0);
};
export const lineDetail = (l, groups) => [l.item.variants.find((v) => v._id === l.variantId)?.name, ...groups.flatMap((g) => g.options).filter((o) => l.modifiers.includes(o._id)).map((o) => o.name)].filter(Boolean).join(', ');
export const sameLine = (a, b) => a.item._id === b.item._id && a.variantId === b.variantId && (a.notes || '') === (b.notes || '') && [...a.modifiers].sort().join() === [...b.modifiers].sort().join();
export const addLine = (cart, line) => {
  const i = cart.findIndex((l) => sameLine(l, line));
  return i < 0 ? [...cart, line] : cart.map((l, j) => (j === i ? { ...l, quantity: l.quantity + line.quantity } : l));
};
/** An estimate for the till screen. The server works out the real bill. */
export const estimate = (cart, groups, settings) => {
  const items = cart.reduce((s, l) => s + Math.round(linePrice(l, groups) * 100) * l.quantity, 0) / 100;
  const included = settings?.tax?.pricesIncludeTax || settings?.tax?.enabled === false;
  const tax = included ? 0 : cart.reduce((s, l) => s + (linePrice(l, groups) * l.quantity * (l.item.taxRate || 0)) / 100, 0);
  return { items, total: items + tax };
};
export const toApi = (cart) => cart.map((l) => ({ menuItem: l.item._id, variantId: l.variantId || undefined, modifiers: l.modifiers, quantity: l.quantity, notes: l.notes || undefined }));
