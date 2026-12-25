# Security checklist

## Built in and covered by tests

- [x] Passwords hashed with bcrypt; at least 8 characters with a letter and a number
- [x] Access tokens last 15 minutes and stay in memory. Refresh tokens are httpOnly cookies, change on every use, and reuse of an old one ends the session
- [x] 20 sign-in tries per 15 minutes, and an account locks for 15 minutes after 8 wrong passwords
- [x] First-run setup needs a one-time code from the server log. No default accounts
- [x] Permissions checked on the server for every address and on live connections
- [x] One restaurant or branch cannot see another's data
- [x] Prices, taxes, totals and paid status come only from the server
- [x] Payments cannot be repeated by a double tap or two tills at once
- [x] Finished payments are never deleted; refunds are separate records
- [x] Every request validated; database operators in input are refused
- [x] Uploads are limited in size and must really be images
- [x] Helmet headers with a content security policy, and CORS limited to `FRONTEND_URL`
- [x] Delivery webhooks need a valid signature
- [x] Delivery credentials encrypted (AES-256-GCM) and never sent back to the browser
- [x] The activity log cannot be changed through the app
- [x] No known vulnerabilities in packages (`npm audit`, 25 December 2026)

## For you, before real use

- [ ] HTTPS, with `COOKIE_SECURE` left empty
- [ ] A MongoDB user with a strong password, and no database port open to the internet
- [ ] `backend/.env` readable only by the server's user, and never shared or committed
- [ ] A safe copy of `ENCRYPTION_KEY`
- [ ] Nightly backups, and one practice restore
- [ ] One account per person, with the smallest role that works
- [ ] Operating system updates, and `npm audit` once a month
- [ ] An independent security test before several restaurants share one server

## Not included

Two-step sign-in, and card processing. No card numbers are ever entered or stored.
