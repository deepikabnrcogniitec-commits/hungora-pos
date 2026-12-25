# Admin guide

For owners and managers.

## Dashboard

Sales, bills, average, GST and discounts for the dates you choose, with what is happening now on the right. Most figures open the list behind them. Everything comes from saved orders.

## Menu

- The switch on each dish makes it available or sold out on every till at once.
- **Sizes** hold their own prices, such as Half and Full. **Add-ons and choices** can be optional or required, with a limit.
- **Combos** sell several dishes at one price. GST and stock follow the dishes inside.
- **Happy hour** changes the price on chosen days and times. The server applies it, so tills cannot differ.
- **Recipe** says what one portion uses, and shows what the portion costs.
- Remove from menu hides a dish but keeps its history. Tick Removed dishes to put it back.

## Inventory and purchases

- Stock goes down when a dish is sent to the kitchen, by recipe. Cancelling before cooking puts it back; cancelling after cooking records wastage.
- **Update** adds, removes, counts or wastes stock. Each change asks for a reason and stays in the history.
- **Purchases**: create a purchase order, then Receive what arrives. Part deliveries are fine. Average cost updates by itself.
- **Expiry** lists batches that end soon and writes them off.
- Selling continues below zero by default, so service is not stopped by a missing stock entry. Change this in Settings.

## Money

- A bill becomes paid only when recorded payments cover it. Then it gets the next invoice number, and it can no longer be edited.
- **Card and UPI are confirmed by your staff.** The app is not linked to a bank. Check the card machine or your UPI app before pressing Take.
- **Refunds** need a reason and permission. The original payment stays in the records. A card or UPI refund waits as "awaiting transfer" until you send the money yourself and enter its reference.
- **Cash drawer**: enter the opening cash, record cash in and out, and count at closing. The difference is saved.
- Staff who need more permission see a window where a manager signs in to approve. Both names are logged.

## Customers

Open a guest to see their visits, spending and points. Anyone allowed to approve discounts can also save a standing discount for a guest. It is not applied by itself: once the guest is on a bill, Billing shows a button to give it. It comes off if the guest is removed from the bill.

## Staff

| Role | For |
|---|---|
| Super admin | The owner. Everything, including several restaurants |
| Restaurant admin | Everything in one restaurant |
| Manager | Daily work, menu, stock, staff and reports. Not settings, roles or integrations |
| Cashier | Orders, bills, payments, customers, cash drawer |
| Waiter | Tables and orders, and payment if you keep it on |
| Kitchen manager, Kitchen staff | Kitchen display and tickets |
| Inventory manager | Stock and purchases |

Change what a role can do in Staff, Roles. Nobody can give themselves or others more than their own level. Deactivate people who leave: they are signed out at once, and their history stays. Forgot a password? Open the person and create a reset link or set a new password.

## Reports

Fifteen reports cover sales, orders, payments, GST, discounts, refunds, items, categories, slow items, staff, stock, wastage, purchases, tables and platforms. Choose dates, then export CSV, Excel or PDF. The GST report is a working paper for your accountant, not a filed return.

## Delivery platforms

Swiggy and Zomato give API access only to approved partners. After approval, enter the store ID, keys, API address and paths they send you in Integrations, copy the webhook address to them, and press Test. It shows Connected only when their server accepts your details. Then use Send menu.

Until then the page says Not set up, and you can enter those orders by hand as delivery orders.

## Activity log

Sign-ins, cancellations, discounts, refunds, price and stock changes, settings and staff changes, with who and when. It cannot be edited.
