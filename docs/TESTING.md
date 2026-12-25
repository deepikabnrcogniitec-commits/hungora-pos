# Testing report

Run on 25 December 2026 (IST) on Linux with Node 22, MongoDB 7, Chrome, Firefox 153 and WebKitGTK (the open-source build of Safari's engine).

| Check | Result |
|---|---|
| Server tests | 70 of 70 passed |
| Browser tests on the production build | 22 of 22 passed, in Chrome |
| Firefox: 22 pages at two widths, live dine-in, sign-in kept after reload | Passed, no errors |
| Safari's engine on Linux: the same checks | Passed, no errors |
| Lint, both apps | 0 problems |
| Production build | Passed |
| Known package vulnerabilities | 0 |
| Update of a demo made by the first version | Worked: labelled, then filled with 52 bills, sign-ins unchanged |
| Clean install from an empty folder and database | Worked: install, setup code, owner account, extra admin |
| Backup, then restore under another name | Worked, record counts matched |

## Your seven workflows, in a real browser

| Workflow | Result |
|---|---|
| A. Dine-in, with waiter, kitchen and cashier signed in at once | Passed |
| B. Takeaway, with change | Passed |
| C. Kitchen: accept, cook, ready, served, recall, rush, stations | Passed |
| D. Inventory: recipe, sale, count, wastage, purchase order, delivery | Passed |
| E. Refund with manager approval | Passed |
| F. Reports agree with the bills, and export to CSV, Excel and PDF | Passed |
| G. Online order from a signed webhook, duplicates ignored | Passed against a **stand-in** platform, not Swiggy or Zomato |

Also tested: hold, split, merge, transfer and cancel; reservations and joined tables; menu and bulk upload; standing customer discounts; staff accounts; cash drawer; network and bridge printing; first-run setup, for a new restaurant and for the sample; what each role can open. Thirty pages were checked for errors, overflow and accessibility (WCAG A and AA) on desktop, and for errors and overflow on tablet and phone.

## Money

Fifteen tests cover GST splits, inclusive prices, discounts, service charge and rounding, including 3,000 random bills whose parts must add up exactly. Double taps and simultaneous payments charge once, and simultaneous bills get separate invoice numbers with no gaps.

## Speed

With 30,000 past orders on the test machine:

| Action | Time |
|---|---|
| Menu, tables, kitchen board | 8 to 11 ms |
| Dashboard | about 35 ms |
| Yearly sales report | 110 ms |
| Yearly GST report | 380 ms |
| 50 devices calling at once, no pause | half within 157 ms, 95% within 277 ms |

## Problems the tests found, now fixed

- The Tables page could crash when the floor list arrived after the table list.
- After midnight, the evening's paid bills disappeared from Billing even with a later day start.
- A paid order stayed open, and its table occupied, after the kitchen's last Served.
- A deactivated person's open screen was not signed out.

## Not tested

- Real thermal printers. A simulated ESC/POS printer received the correct data
- Swiggy's and Zomato's own servers
- Sending email through a real mail server
- Safari on a real iPhone, iPad or Mac, and real Android phones and tablets. Their screen sizes were tested in Chrome
- A restaurant trading in a currency other than rupees, beyond the automated tests
- An internet deployment, the nginx and systemd examples, and a full day in a restaurant
- Your own Kotbilling database. The move was tested with sample data in the old format

## Run them yourself

`npm test`, and `npm run build && npm run test:e2e`. They use databases ending in `_test` or containing `_e2e`, and refuse any other name.
