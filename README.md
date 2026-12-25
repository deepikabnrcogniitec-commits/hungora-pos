# H-smart Serve by Hungora

Restaurant POS, billing and kitchen display: orders, KOT, tables, GST bills, payments, menu, inventory, customers, staff, delivery platforms and reports. Built on the Kotbilling project.

React 19, Vite and Mantine in front; Node, Express, Socket.IO and MongoDB behind.

## Start it

You need Node 20.19 or newer (22 recommended) and MongoDB 7 running as a replica set. Docker Desktop is the easy way to get the second one.

```bash
npm install          # tools for this folder
npm run setup        # installs both apps and creates backend/.env with random secrets
npm run db           # starts MongoDB in Docker (skip it if you use your own or Atlas)
npm run dev          # backend on http://localhost:5000, frontend on http://localhost:5173
```

The first start prints a setup link in the terminal. Open it, then choose **Set up my restaurant** or **Try a sample restaurant**. The sample has records in every module, and every screen is marked "Sample data". There are no default accounts or passwords.

**From the sample to your own restaurant.** Stop the app. In `backend/.env`, change the database name in `MONGODB_URI`, for example `/hsmartserve?` to `/myrestaurant?`. Start the app and the setup page opens again. The sample stays in the old database, so you can change the name back at any time.

**Updating.** Stop the app with Ctrl+C, extract the new zip over the same folder and replace the files, then run `npm run dev`. Your `backend/.env` is not in the zip, and your data is in MongoDB, so both stay. Keep the folder's name: Docker names your database storage after it. If a release changes packages, run `npm run setup` first.

**Before a demo.** In the sample restaurant, press **Sample data** at the top and then **Add fresh sample records**. It fills the past week and today with bills, kitchen tickets, bookings, online orders and stock. It only adds what is missing, and the server refuses it for any restaurant that is not marked as a sample.

`npm run seed` does the same from the terminal: it creates the sample in an empty database and prints random passwords once, or tops up a sample that is already there. It stops if the database holds a real restaurant.

## Run Backend & Frontend Separately

If running together causes memory issues, run them in separate terminals:

**Terminal 1 - Backend:**
```bash
cd backend
npm run dev
```

**Terminal 2 - Frontend:**
```bash
cd frontend
$env:NODE_OPTIONS="--max-old-space-size=4096"  # Windows PowerShell
npm run dev
```

Then open http://localhost:5173

## Demo Credentials

After running `npm run seed`, use these credentials to login:

| Role | Username | Password |
|------|----------|----------|
| Owner | owner | Admin@123 |
| Manager | manager | Admin@123 |
| Cashier | cashier | Admin@123 |
| Waiter | waiter | Admin@123 |
| Kitchen | kitchen | Admin@123 |
| Inventory | stock | Admin@123 |

`backend/.env` is only created when it does not exist. An existing one is left alone.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Both apps, restarting on changes |
| `npm run build` | Builds the frontend into `frontend/dist` |
| `npm start` | Runs the backend. With `NODE_ENV=production` it also serves the built frontend |
| `npm run migrate` | Database updates (they also run at every start) |
| `npm run lint` | Checks the code style of both apps |
| `npm test` | 70 server tests, on separate `_test` databases |
| `npm run test:e2e` | Browser tests, on separate `_e2e` databases. Run `npm run build` and `npx playwright install chromium` first |

## Guides

- [Implementation checklist](IMPLEMENTATION_CHECKLIST.md) and [final report](docs/FINAL_REPORT.md)
- [Restaurant onboarding](docs/ONBOARDING.md), [admin guide](docs/ADMIN_GUIDE.md), [staff guide](docs/STAFF_GUIDE.md), [printer setup](docs/PRINTERS.md)
- [Deployment and backups](docs/DEPLOYMENT.md), [security checklist](docs/SECURITY.md), [API](docs/API.md)
- [Audit of the original project](docs/AUDIT.md), [testing report](docs/TESTING.md)

## Folders

```
backend/       routes, controllers, services, models, middleware, validators, utils, tests
frontend/src/  pages, components, layout, lib, styles
print-bridge/  small program for printers the server cannot reach
e2e/           browser tests
docs/          guides and screenshots
```
