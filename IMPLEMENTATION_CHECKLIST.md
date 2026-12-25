# Implementation checklist

Updated 25 December 2026. `[x]` built and tested, `[~]` built but waiting for something outside the project, `[ ]` not done.

## Phases

- [x] 1. Audit and setup: [audit](docs/AUDIT.md), both apps start, database connection verified
- [x] 2. Hungora branding and design system
- [x] 3. Sign-in, 8 roles, editable permissions
- [x] 4. Dashboard, POS, orders, tables
- [x] 5. Kitchen tickets and live kitchen display
- [~] 6. Billing, payments, invoices, printing (real printers not tested)
- [x] 7. Menu, inventory, purchases, recipes
- [x] 8. Customers and staff
- [~] 9. Delivery platforms (waiting for partner credentials)
- [x] 10. Reports, analytics, settings
- [x] 11. Security, speed, phone and tablet layouts
- [x] 12. End-to-end tests and production preparation

## Modules

- [x] 1. Authentication: sign in and out, refresh, sessions, profile, password change, activation, login history
- [~] 1b. Forgot password by email (needs a mail server; manager-made links work)
- [x] 2. Dashboard: all figures from saved orders, dates, drill-down
- [x] 3. POS: three order types, variants, add-ons, notes, hold, edit, cancel, split, merge, transfer, shortcuts
- [x] 4. KOT: automatic, per station, all six statuses, item level, reprint, history
- [x] 5. KDS: live, timers, stations, rush, late, accept, recall, sound, full screen
- [x] 6. Tables: floors, sections, plan editor, reservations, joining, cleaning
- [x] 7. Billing: CGST, SGST, IGST, discounts, coupons, split and part payments, refunds, invoices, preview, reprint
- [x] 8. Menu: sizes, add-ons, combos, happy hour, photos, recipes, bulk upload
- [x] 9. Inventory: suppliers, purchase orders, batches, expiry, wastage, valuation, history
- [x] 10. Customers: history, spending, groups, loyalty, standing discounts
- [x] 11. Staff: accounts, roles, departments, shifts, activity
- [~] 12. Online orders: tested against a stand-in platform only
- [x] 13. Reports: 15 reports, CSV, Excel and PDF
- [x] 14. Settings, saved per branch, with a choice of currency
- [x] 15. Notifications and activity log

## Workflows in a browser

- [x] Sign-in and first setup on one page, with an optional sample restaurant that has records in every module
- [x] A dine-in, B takeaway, C kitchen, D inventory, E refund, F reporting
- [~] G online orders (stand-in platform)
- [x] Main screens and live dine-in also checked in Firefox and in Safari's engine on Linux
- [ ] Safari on a real iPhone, iPad or Mac

## Documents

- [x] Audit, API, deployment and backups, security, printers, onboarding, admin, staff, testing, final report

## Next, needing you

- [ ] Logo file and screenshots, if the design should follow them more closely
- [ ] GST rates confirmed by your accountant
- [ ] A test with your printers
- [ ] Swiggy and Zomato partner access
- [ ] A choice of where it runs, then deployment and a trial day
