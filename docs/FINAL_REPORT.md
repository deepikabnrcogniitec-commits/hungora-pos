# Final report

H-smart Serve by Hungora, 25 December 2026. Version 2.0.0 of the backend.

All 15 modules work with a saved database, server-side rules and automated tests. It is ready for a trial in one restaurant. Before real use it still needs a check with your printers, your GST rates confirmed by an accountant, and a deployment.

## 1. Completed modules

Sign-in and roles, dashboard, POS, kitchen tickets, kitchen display, tables and floors, billing and payments, menu, inventory and purchases, customers and loyalty, staff and shifts, reports, settings, notifications and activity log.

## 2. Partly completed

| Module | Works | Still needed |
|---|---|---|
| Delivery platforms | Signed webhooks, accept, reject, ready, menu and availability sync, logs and retries, tested against a stand-in | Partner access, then adjusting to Swiggy's and Zomato's real formats |
| Printing | Browser, network and bridge printing, tested with a simulated printer | A test with your printer models |
| Password reset by email | Reset links work, and a manager can create one | Your mail server's details |

## 3. Pending or not included

Card machine and UPI gateway links, currencies without two decimals (such as yen), working offline, opening the cash drawer automatically, SMS or WhatsApp messages, e-invoicing with the GST portal, staff attendance and payroll.

## 4. Working API

191 addresses plus the health check, all listed in [API.md](API.md).

## 5. Database changes

- 6 collections from the original were extended: users, tables, menu items, inventory, orders and platform settings.
- New: restaurants, branches, floors, stations, kitchen tickets, categories, modifier groups, recipes, coupons, payments, refunds, invoices, cash sessions, customers, loyalty entries, suppliers, purchase orders, purchases, stock batches, stock movements, reservations, shifts and assignments, role permissions, sessions, password resets, settings, notifications, audit logs, integration logs, print jobs and counters.
- Two migrations run at start. They add and convert, and delete no records.

## 6. External credentials required

| For | You need |
|---|---|
| Swiggy, Zomato | Partner approval, store ID, API key and secret, webhook secret, API address |
| Reset emails | Mail server, user and password |
| Hosting | A server or Atlas account, and a domain |

## 7. Integration limitations

- Swiggy's and Zomato's documents are private to partners, so nothing about them was guessed. The page shows Connected only after their server answers.
- Card and UPI payments are recorded when staff confirm them. The app cannot see your bank. Card and UPI refunds are sent by you, then confirmed with a reference.

## 8. Build and test results

Build passed, lint 0 problems, 70 of 70 server tests, 22 of 22 browser tests, and the main screens and live dine-in checked in Firefox and in Safari's engine on Linux, 0 known vulnerabilities. Details in [TESTING.md](TESTING.md).

## 9. Known issues

- Tills need a connection to the server. Orders cannot be taken while it is away.
- Run one server process. More than one needs a shared Socket.IO adapter first.
- Without a MongoDB replica set the server only warns. Do not take real payments that way.
- The design uses the logo and colours from hungora.com. Send the logo file and screenshots if you want changes.

## 10. Deployment

Follow [DEPLOYMENT.md](DEPLOYMENT.md), then [ONBOARDING.md](ONBOARDING.md). Nothing has been deployed.
