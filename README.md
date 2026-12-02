# Shelfwise · Digital Library Management System

A full-stack library circulation project. The frontend and API are separate Vercel projects; the API connects to MySQL using a connection pool. The database is normalized into catalog, member, copy, loan, reservation, and fine tables.

## Project layout

- `frontend/` — React + Vite single-page app; deploy this folder as one Vercel project.
- `backend/` — Vercel serverless API and MySQL schema; deploy this folder as a second Vercel project.

## 1. Create the MySQL database

Open MySQL Workbench or the MySQL command line and run `backend/database/schema.sql`. It creates `digital_library`, its tables, indexes, and a small demonstration catalog. You can change the demo rows or remove them before submission.

## 2. Run locally

In `backend/`, copy `.env.example` to `.env` and set the values for your MySQL installation. Choose a private administrator password of at least 12 characters and a random `AUTH_SECRET` of at least 32 characters. `FRONTEND_URL` accepts a comma-separated list of allowed frontend origins (for example, your production and preview URLs); trailing slashes are ignored. Keep real credentials in `.env` or Vercel environment settings, never in `.env.example`. In one terminal:

```sh
cd backend
npm install
npm run dev
```

In a second terminal:

```sh
cd frontend
npm install
npm run dev
```

Open the Vite URL printed in the terminal (normally `http://localhost:5173`). The frontend defaults to `http://localhost:3001/api`; override `VITE_API_URL` if needed. Set `FRONTEND_URL` in the backend `.env` to the frontend origin if you use another port.

## 3. Deploy separately to Vercel

Create two Vercel projects from the same Git repository:

1. Frontend project **Root Directory**: `frontend`. Add `VITE_API_URL=https://YOUR-BACKEND.vercel.app/api` as an environment variable, then deploy.
2. Backend project **Root Directory**: `backend`. Add `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME=digital_library`, `FRONTEND_URL=https://YOUR-FRONTEND.vercel.app`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and a private random `AUTH_SECRET` of at least 32 characters. Set `DEMO_MODE=true` to enable the read-only demo button. Use a comma-separated `FRONTEND_URL` value if you need to allow more than one frontend origin. Import `backend/database/schema.sql` into the MySQL server reachable from Vercel. Deploy.

Use a MySQL server with a public/TLS connection or a managed MySQL provider reachable by Vercel functions. A MySQL server installed only on your own computer is not reachable by a deployed Vercel API. Never put MySQL credentials in frontend environment variables. After deploying, redeploy the frontend if its API URL changes.

The backend also supports local development with `npm run dev` (requires Vercel CLI). Sign in using the admin email/password from `.env`, or enable `DEMO_MODE=true` for read-only demo access. Set `DEMO_MODE=true` in Vercel to enable the login page's demo button. API routes are under `/api`: `/health`, `/auth/login`, `/auth/demo`, `/dashboard`, `/books`, `/members`, `/loans`, `/loans/issue`, `/loans/:id/return`, `/reservations`, `/fines`, and `/reports`. Data routes require a signed, eight-hour administrator session; demo sessions cannot change records.

## Project scope

The app tracks titles, authors, publishers, categories, physical copies, members, issue and return dates, active reservations, overdue balances, fines, and circulation reports. The database stores loans as history; returning a book updates its copy and records any accrued fine. Reservation fulfillment and fine payment are available via the API.
