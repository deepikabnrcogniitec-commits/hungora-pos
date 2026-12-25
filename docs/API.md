# API reference

Base address: `http://localhost:5000/api`. Requests and answers are JSON.

## Signing in

1. `POST /auth/login` with `{ "username", "password" }` returns `{ "token", "user" }` and sets an httpOnly refresh cookie.
2. Send the token on every call: `Authorization: Bearer <token>`. It lasts 15 minutes.
3. `POST /auth/refresh` (with the cookie) returns a new token and a new cookie. Using an old cookie again ends the session.

People who work in more than one branch choose it with the `X-Branch-Id` header. The server checks that they belong to it.

## Conventions

- Money is in rupees with two decimals. The server ignores any price, tax, total or paid status sent by a client.
- Lists accept `page` and `limit` and return `{ items, total, page, pages }`. Dates are `YYYY-MM-DD` business days in the branch's time zone.
- Creating something returns `201`. Errors look like `{ "message": "…", "code": "…" }`.

| Status | Meaning |
|---|---|
| 400 | Something in the request is wrong |
| 401 | Not signed in, or the token has expired |
| 403 | The role may not do this. `APPROVAL_REQUIRED` means a manager's sign-in is needed |
| 404 | Not found, or it belongs to another restaurant or branch |
| 409 | It clashes with the current state, for example the bill is already paid |
| 429 | Too many requests |

### Taking a payment

`POST /orders/:id/payment`

```json
{ "idempotencyKey": "a-new-unique-id-for-this-tap", "payments": [{ "method": "cash", "amount": 500, "received": 1000 }, { "method": "upi", "amount": 239, "reference": "UTR123" }] }
```

Sending the same key again returns the first result and never charges twice. A bill becomes paid, and gets its invoice number, only when recorded payments cover the total.

### Manager approval

Discounts above the staff limit, cancelling cooked food and refunds answer `403 APPROVAL_REQUIRED` for staff without that permission. Send the same request again with `"approval": { "username": "…", "password": "…" }` from someone who has it. The activity log records both names.

### Delivery platform webhooks

`POST /aggregator/webhook/:platform/:configId` with the raw JSON signed as HMAC-SHA256 using the webhook secret, in the platform's signature header. Unsigned or wrongly signed calls get `403`. A repeated order ID returns the existing order.

### Print bridge

`GET /print/bridge/jobs` and `POST /print/bridge/jobs/:id` use an `X-Bridge-Token` header in place of a sign-in. Create the key in Settings, Printing.

## Live updates (Socket.IO)

Connect to the same address with `auth: { token, branch }`. The server refuses connections without a valid token and only sends events of that branch. Clients cannot publish events.

`order:new`, `order:updated`, `kot:new`, `kot:updated`, `table:updated`, `reservation:updated`, `payment:new`, `online:new`, `menu:updated`, `settings:updated`, `inventory:updated`, `integration:log`, `print:job`, `notification`

## All addresses

"No sign-in" addresses have their own protection: the setup code, a login limit, a one-time reset token, a webhook signature or the print bridge key.

<!-- routes -->
191 addresses, plus `GET /api/health`.

### Delivery platforms

| Method | Address | Who can call it |
|---|---|---|
| POST | `/api/aggregator/webhook/:platform` | No sign-in (see notes) |
| POST | `/api/aggregator/webhook/:platform/:configId` | No sign-in (see notes) |
| GET | `/api/aggregator/config` | `manage_aggregators` |
| GET | `/api/aggregator/config/:platform` | `manage_aggregators` |
| PUT | `/api/aggregator/config/:platform` | `manage_aggregators` |
| POST | `/api/aggregator/config/:platform/test` | `manage_aggregators` |
| GET | `/api/aggregator/menu/:platform` | `manage_aggregators` |
| PUT | `/api/aggregator/menu/:platform/overrides` | `manage_aggregators` |
| POST | `/api/aggregator/menu/:platform/sync` | `manage_aggregators` |
| GET | `/api/aggregator/logs` | `manage_aggregators` |
| POST | `/api/aggregator/logs/:id/retry` | `manage_aggregators` |
| GET | `/api/aggregator/analytics` | `view_aggregator_stats` |
| POST | `/api/aggregator/orders/:id/ready` | `accept_online_orders` |

### Sign-in and account

| Method | Address | Who can call it |
|---|---|---|
| GET | `/api/auth/setup` | No sign-in (see notes) |
| POST | `/api/auth/setup` | No sign-in (see notes) |
| POST | `/api/auth/setup/check` | No sign-in (see notes) |
| POST | `/api/auth/setup/sample` | No sign-in (see notes) |
| POST | `/api/auth/login` | No sign-in (see notes) |
| POST | `/api/auth/refresh` | No sign-in (see notes) |
| POST | `/api/auth/logout` | No sign-in (see notes) |
| POST | `/api/auth/forgot-password` | No sign-in (see notes) |
| POST | `/api/auth/reset-password` | No sign-in (see notes) |
| GET | `/api/auth/me` | Any signed-in user |
| PUT | `/api/auth/me` | Any signed-in user |
| PUT | `/api/auth/password` | Any signed-in user |
| GET | `/api/auth/sessions` | Any signed-in user |
| DELETE | `/api/auth/sessions/:id` | Any signed-in user |
| GET | `/api/auth/activity` | Any signed-in user |

### Dashboard

| Method | Address | Who can call it |
|---|---|---|
| GET | `/api/dashboard` | `view_dashboard` |
| GET | `/api/dashboard/stats` | `view_dashboard` |
| GET | `/api/dashboard/trend` | `view_reports` |
| GET | `/api/dashboard/running-orders` | `view_orders` |
| GET | `/api/dashboard/online-orders` | `view_online_orders` |
| GET | `/api/dashboard/sales/daily` | `view_reports` |
| GET | `/api/dashboard/sales/weekly` | `view_reports` |
| GET | `/api/dashboard/sales/monthly` | `view_reports` |

### Orders, bills, payments and refunds

| Method | Address | Who can call it |
|---|---|---|
| GET | `/api/orders/kitchen` | `view_kitchen` |
| PATCH | `/api/orders/kitchen/:id/status` | `update_kitchen_status` |
| GET | `/api/orders/online` | `view_online_orders` |
| POST | `/api/orders/:id/accept` | `accept_online_orders` |
| POST | `/api/orders/:id/reject` | `accept_online_orders` |
| GET | `/api/orders` | `view_orders` or `view_billing` |
| POST | `/api/orders` | `create_order` |
| POST | `/api/orders/refunds/:id/complete` | `process_refund` |
| GET | `/api/orders/:id` | `view_orders` or `view_billing` |
| GET | `/api/orders/:id/receipt` | `view_billing` or `view_orders` |
| POST | `/api/orders/:id/print` | `view_billing` |
| PATCH | `/api/orders/:id` | `edit_order` |
| POST | `/api/orders/:id/items` | `edit_order` |
| PATCH | `/api/orders/:id/items/:itemId` | `edit_order` |
| POST | `/api/orders/:id/items/:itemId/cancel` | `edit_order` or `cancel_order` |
| POST | `/api/orders/:id/cancel` | `edit_order` or `cancel_order` |
| POST | `/api/orders/:id/hold` | `edit_order` |
| POST | `/api/orders/:id/resume` | `edit_order` |
| POST | `/api/orders/:id/send` | `edit_order` |
| POST | `/api/orders/:id/serve` | `edit_order` |
| POST | `/api/orders/:id/split` | `edit_order` |
| POST | `/api/orders/:id/merge` | `edit_order` |
| POST | `/api/orders/:id/transfer` | `edit_order` |
| PATCH | `/api/orders/:id/status` | `edit_order` |
| PUT | `/api/orders/:id/discount` | `edit_order` or `process_payment` |
| PUT | `/api/orders/:id/customer-discount` | `apply_discount` or `process_payment` |
| PUT | `/api/orders/:id/coupon` | `apply_discount` or `process_payment` |
| PUT | `/api/orders/:id/loyalty` | `process_payment` |
| POST | `/api/orders/:id/payment` | `process_payment` |
| POST | `/api/orders/:id/refund` | `process_refund` or `process_payment` |

### Kitchen tickets and stations

| Method | Address | Who can call it |
|---|---|---|
| GET | `/api/kots/stations` | Any signed-in user |
| POST | `/api/kots/stations` | `manage_kitchen` |
| PUT | `/api/kots/stations/:id` | `manage_kitchen` |
| DELETE | `/api/kots/stations/:id` | `manage_kitchen` |
| GET | `/api/kots/board` | `view_kitchen` |
| GET | `/api/kots` | `view_kitchen` |
| PATCH | `/api/kots/:id/status` | `update_kitchen_status` |
| PATCH | `/api/kots/:id/priority` | `update_kitchen_status` or `edit_order` |
| POST | `/api/kots/:id/print` | `view_kitchen` |

### Tables, floors and reservations

| Method | Address | Who can call it |
|---|---|---|
| GET | `/api/tables/floors` | `view_tables` |
| POST | `/api/tables/floors` | `manage_floors` |
| PUT | `/api/tables/floors/:id` | `manage_floors` |
| DELETE | `/api/tables/floors/:id` | `manage_floors` |
| GET | `/api/tables/reservations` | `view_tables` |
| POST | `/api/tables/reservations` | `manage_tables` |
| PUT | `/api/tables/reservations/:id` | `manage_tables` |
| GET | `/api/tables/stats` | `view_tables` |
| PUT | `/api/tables/layout` | `manage_floors` |
| GET | `/api/tables` | `view_tables` |
| POST | `/api/tables` | `manage_floors` |
| GET | `/api/tables/:id` | `view_tables` |
| PUT | `/api/tables/:id` | `manage_floors` |
| DELETE | `/api/tables/:id` | `manage_floors` |
| PATCH | `/api/tables/:id/status` | `manage_tables` |
| POST | `/api/tables/:id/reserve` | `manage_tables` |
| POST | `/api/tables/:id/release` | `manage_tables` |
| POST | `/api/tables/:id/join` | `manage_tables` |
| POST | `/api/tables/:id/separate` | `manage_tables` |
| POST | `/api/tables/:id/refresh` | `manage_tables` |

### Menu, recipes and coupons

| Method | Address | Who can call it |
|---|---|---|
| GET | `/api/menu/categories` | Any signed-in user |
| POST | `/api/menu/categories` | `manage_menu` |
| PUT | `/api/menu/categories/:id` | `manage_menu` |
| DELETE | `/api/menu/categories/:id` | `manage_menu` |
| GET | `/api/menu/modifier-groups` | Any signed-in user |
| POST | `/api/menu/modifier-groups` | `manage_menu` |
| PUT | `/api/menu/modifier-groups/:id` | `manage_menu` |
| DELETE | `/api/menu/modifier-groups/:id` | `manage_menu` |
| GET | `/api/menu/bulk/template` | `manage_menu` |
| POST | `/api/menu/bulk` | `manage_menu` |
| GET | `/api/menu/recipes` | `manage_menu` or `view_inventory` |
| PUT | `/api/menu/recipes` | `manage_menu` or `manage_inventory` |
| GET | `/api/menu/coupons` | `manage_coupons` |
| POST | `/api/menu/coupons` | `manage_coupons` |
| PUT | `/api/menu/coupons/:id` | `manage_coupons` |
| GET | `/api/menu/category/:category` | Any signed-in user |
| GET | `/api/menu` | Any signed-in user |
| POST | `/api/menu` | `manage_menu` |
| GET | `/api/menu/:id` | Any signed-in user |
| PUT | `/api/menu/:id` | `manage_menu` |
| PATCH | `/api/menu/:id/availability` | `manage_menu` or `manage_kitchen` |
| POST | `/api/menu/:id/image` | `manage_menu` |
| POST | `/api/menu/:id/restore` | `manage_menu` |
| DELETE | `/api/menu/:id` | `manage_menu` |

### Inventory and purchases

| Method | Address | Who can call it |
|---|---|---|
| GET | `/api/inventory/low-stock` | `view_inventory` or `manage_inventory` or `manage_menu` |
| GET | `/api/inventory/stats` | `view_inventory` or `manage_inventory` or `manage_menu` |
| GET | `/api/inventory/movements` | `view_inventory` or `manage_inventory` or `manage_menu` |
| GET | `/api/inventory/expiring` | `view_inventory` or `manage_inventory` or `manage_menu` |
| POST | `/api/inventory/batches/:id/write-off` | `manage_inventory` |
| GET | `/api/inventory/suppliers` | `view_inventory` or `manage_purchases` |
| POST | `/api/inventory/suppliers` | `manage_purchases` |
| PUT | `/api/inventory/suppliers/:id` | `manage_purchases` |
| GET | `/api/inventory/purchase-orders` | `manage_purchases` |
| POST | `/api/inventory/purchase-orders` | `manage_purchases` |
| PUT | `/api/inventory/purchase-orders/:id` | `manage_purchases` |
| POST | `/api/inventory/purchase-orders/:id/cancel` | `manage_purchases` |
| GET | `/api/inventory/purchases` | `manage_purchases` |
| POST | `/api/inventory/purchases` | `manage_purchases` |
| GET | `/api/inventory` | `view_inventory` or `manage_inventory` or `manage_menu` |
| POST | `/api/inventory` | `manage_inventory` |
| GET | `/api/inventory/:id` | `view_inventory` or `manage_inventory` or `manage_menu` |
| PUT | `/api/inventory/:id` | `manage_inventory` |
| POST | `/api/inventory/:id/move` | `manage_inventory` |
| PATCH | `/api/inventory/:id/stock` | `manage_inventory` |
| DELETE | `/api/inventory/:id` | `manage_inventory` |

### Customers

| Method | Address | Who can call it |
|---|---|---|
| GET | `/api/customers` | `view_customers` |
| GET | `/api/customers/segments` | `view_customers` |
| POST | `/api/customers` | `manage_customers` or `create_order` |
| GET | `/api/customers/:id` | `view_customers` |
| PUT | `/api/customers/:id` | `manage_customers` |
| POST | `/api/customers/:id/points` | `approve_discount` |
| DELETE | `/api/customers/:id` | `manage_customers` |

### Staff, roles, shifts and activity log

| Method | Address | Who can call it |
|---|---|---|
| GET | `/api/users/roles` | `manage_users` or `manage_roles` |
| PUT | `/api/users/roles/:role` | `manage_roles` |
| GET | `/api/users/audit` | `view_audit` |
| GET | `/api/users/shifts` | `manage_users` |
| POST | `/api/users/shifts` | `manage_users` |
| PUT | `/api/users/shifts/:id` | `manage_users` |
| GET | `/api/users/shift-assignments` | `manage_users` |
| POST | `/api/users/shift-assignments` | `manage_users` |
| DELETE | `/api/users/shift-assignments/:id` | `manage_users` |
| GET | `/api/users` | `manage_users` |
| POST | `/api/users` | `manage_users` |
| GET | `/api/users/:id` | `manage_users` |
| PUT | `/api/users/:id` | `manage_users` |
| PATCH | `/api/users/:id/status` | `manage_users` |
| PATCH | `/api/users/:id/password` | `manage_users` |
| POST | `/api/users/:id/reset-link` | `manage_users` |
| GET | `/api/users/:id/activity` | `manage_users` |
| DELETE | `/api/users/:id` | `manage_users` |

### Reports

| Method | Address | Who can call it |
|---|---|---|
| GET | `/api/reports` | `view_reports` |
| GET | `/api/reports/:name` | `view_reports` |
| GET | `/api/reports/:name/export/:format` | `export_reports` |

### Settings, printing, branches and restaurants

| Method | Address | Who can call it |
|---|---|---|
| GET | `/api/print/bridge/jobs` | No sign-in (see notes) |
| POST | `/api/print/bridge/jobs/:id` | No sign-in (see notes) |
| GET | `/api/settings` | Any signed-in user |
| PUT | `/api/settings` | `manage_settings` |
| PUT | `/api/settings/restaurant` | `manage_settings` |
| POST | `/api/settings/logo` | `manage_settings` |
| POST | `/api/settings/printers/:id/test` | `manage_settings` |
| POST | `/api/settings/sample-records` | `manage_users` or `manage_settings` |
| GET | `/api/print/jobs` | `manage_settings` |
| POST | `/api/print/jobs/:id/retry` | `manage_settings` or `process_payment` |
| POST | `/api/print/bridge/token` | `manage_settings` |
| GET | `/api/branches` | `manage_branches` or `manage_users` |
| POST | `/api/branches` | `manage_branches` |
| PUT | `/api/branches/:id` | `manage_branches` |
| GET | `/api/restaurants` | `manage_restaurants` |
| POST | `/api/restaurants` | `manage_restaurants` |

### Cash drawer and notifications

| Method | Address | Who can call it |
|---|---|---|
| GET | `/api/cash/current` | `manage_cash` or `process_payment` |
| GET | `/api/cash` | `manage_cash` |
| POST | `/api/cash/open` | `manage_cash` |
| POST | `/api/cash/entry` | `manage_cash` |
| POST | `/api/cash/close` | `manage_cash` |
| GET | `/api/notifications` | Any signed-in user |
| POST | `/api/notifications/read` | Any signed-in user |
<!-- /routes -->
