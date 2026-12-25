# Deployment

Two ways to run it. Nothing has been deployed yet; these steps were tried on one Linux machine, except where marked.

- **In the restaurant:** one PC runs the server, and tills, phones and the kitchen screen open its address. It keeps working without internet and reaches printers directly.
- **On a server on the internet:** open it from anywhere. The restaurant needs internet, and printers need the [print bridge](PRINTERS.md).

## Before you start

- Node 20.19 or newer.
- MongoDB 7 as a **replica set**. Payments and stock use transactions, and only a replica set has them. Atlas clusters already are one. Without one the server still starts but warns in the log, and `/api/health` shows `"transactions":false`. Do not take real payments in that state.
- For the internet: a domain name and HTTPS.

## Install

```bash
npm install && npm run setup     # creates backend/.env with random secrets
npm run build
```

Edit `backend/.env`:

| Setting | Value |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | `5000` |
| `MONGODB_URI` | Your database address, with a user and password |
| `FRONTEND_URL`, `APP_URL` | The address people open, such as `https://pos.example.com` |
| `TRUST_PROXY` | `1` behind nginx, otherwise `0` |
| `COOKIE_SECURE` | Leave empty with HTTPS. `false` only for plain HTTP on a trusted restaurant network |
| `SMTP_*` | Your mail account, for "Forgot password" emails (optional) |

**Keep a safe copy of `ENCRYPTION_KEY`.** Without it, saved delivery platform credentials cannot be read. Changing `JWT_SECRET` signs everyone out.

Start it with `npm start`. One process serves the website, the API and live updates. The first start prints the setup code in the log.

## Keep it running (example, not tried here)

`/etc/systemd/system/hsmartserve.service`:

```ini
[Unit]
Description=H-smart Serve
After=network-online.target

[Service]
User=hsmartserve
WorkingDirectory=/opt/h-smart-serve/backend
ExecStart=/usr/bin/node server.js
Restart=always

[Install]
WantedBy=multi-user.target
```

Run **one** process. Live updates and login limits are kept in memory, so several copies would need a shared Socket.IO adapter first.

## HTTPS with nginx (example, not tried here)

```nginx
server {
  listen 443 ssl;
  server_name pos.example.com;
  # ssl_certificate lines, for example from certbot
  client_max_body_size 6m;
  location / {
    proxy_pass http://127.0.0.1:5000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

## Health check and logs

`GET /api/health` returns 200 with `"database":"connected"` and `"transactions":true`, or 503 when the database is away. Point your uptime monitor at it. Logs are JSON lines on standard output; passwords and tokens are not written to them.

## Backups

Take one every night and before every update, and keep copies on another machine.

```bash
mongodump --uri "$MONGODB_URI" --archive --gzip > hsmartserve-$(date +%F).gz
```

Also copy `backend/uploads` (dish photos and logo) and `backend/.env`.

- Suggested: 14 daily, 8 weekly and 12 monthly copies. Your accountant can say how long invoices must be kept.
- Practise restoring once a month, **into another name** so live data is not touched:

```bash
mongorestore --uri "mongodb://…" --archive --gzip --nsFrom 'hsmartserve.*' --nsTo 'hsmartserve_check.*' < hsmartserve-2026-12-25.gz
```

This backup and restore was tried on a small database and the records matched. On Atlas, turn on its own backups as well.

## Moving from the old Kotbilling

1. Back up the old database.
2. Point `MONGODB_URI` at it and start the server. The update adds a restaurant, a branch and new fields. It deletes no records. It replaces four old indexes with per-branch ones.
3. People keep their usernames and passwords if they were in MongoDB. If nobody can sign in, run `node scripts/create-admin.js --username owner --name "Name" --email you@example.com` in `backend`. It prints a temporary password once.
4. Check Settings, Taxes and charges. The old app always charged 5%, so that is the starting rule.

This was tested with sample data in the old format, not with your real database. Try it on a copy first.

## Updating

Back up, replace the code, run `npm run setup` and `npm run build`, then restart. To go back, restore the previous code; if the database changed, restore the backup too.
