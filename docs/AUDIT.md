# Audit of the original Kotbilling project

What was in `Kotbilling-main.zip` before any change, and what was done about it. "Tested" means it was run; "read" means it was seen in the code.

## Architecture found

React 19, Vite 7 and Mantine 8 in front. Express 4, Mongoose and Socket.IO behind, with MongoDB. This matched the expected stack, so it was kept.

## What existed

Sign-in, a dashboard, order entry, tables, a menu, basic inventory, billing, staff accounts, and screens for Swiggy and Zomato settings.

## What was broken

| Problem | How it was found | Now |
|---|---|---|
| The backend could not start: `dotenv`, `mongoose` and `socket.io` were missing from `package.json` | Tested | Fixed |
| The seed script deleted existing data, then failed on an invalid role | Tested | The seed only fills an empty database |
| The server accepted prices from the browser. A negative price gave a bill of -₹525 | Tested | The server prices every item itself |
| A discount of ₹99,999 was accepted, giving -₹100,524 marked as paid | Tested | Discounts are limited, need approval above a limit, and can never pass zero |
| The same order could be paid twice | Tested | Idempotency keys and database transactions |
| GST fixed at 5% in code, and the browser added tax a second time | Read | GST rules live in Settings and are calculated only on the server |
| A 5% service charge was on by default | Read | Off by default, and removable from any bill |
| Settings were stored only in one browser | Read | Stored in the database per branch |
| Live connections needed no sign-in and passed on anything a client sent | Read | Sign-in required, branch-only, and clients cannot publish |
| Any website could call the API | Read | Only the addresses in `FRONTEND_URL` |
| Dashboard and inventory could be read without the right role | Read | Every address checks a permission |
| Delivery webhooks skipped the signature check when no secret was set | Read | No secret means refused |
| "Connected" and menu sync were stand-ins | Read | "Connected" only after a real call succeeds |
| The Print KOT button did nothing, Reports was a stub, and there was no kitchen display | Read | All built |
| An occupied table could be reset while it had an open bill | Read | Table status follows its orders |
| Passwords in plain text in `data/users.json` | Read | File removed; passwords are hashed |
| 27 known package vulnerabilities, 17 lint problems, one 819 kB script | Tested | 0, 0, and a script per page |

## What was missing

Refunds, invoices, split payments, coupons, loyalty, recipes, purchases, suppliers, expiry, customers, shifts, roles that can be edited, floors, reservations, kitchen stations, item-level kitchen status, exports, audit log, notifications, password reset, branches, tests and documentation.

## Original files replaced

`data/users.json`, `services/orderMapper.js`, `services/statusCallback.js` and `services/webhookVerifier.js` were superseded. Their behaviour moved to `services/aggregator.js` and the database. The original files remain in the first commit and in the untouched zip.
