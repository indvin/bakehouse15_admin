# Bake House 15 back-office

Orders, inventory and customers (with birthdays and anniversaries) for the bakery.
Works on a phone (bottom tabs, bottom sheets) and on a desktop (sidebar, side drawer).
Same look as the storefront: raspberry and caramel, Figtree and Josefin Sans, light and dark.

## What it does

| Screen | You can |
|---|---|
| Dashboard | See open orders, what is due today, unpaid money, stock alerts, upcoming birthdays and anniversaries, deliveries for 7 days, sales by delivery date |
| Orders | Add and edit orders from the menu (½ kg / 1 kg prices fill in), move them New, Confirmed, Baking, Ready, Delivered, mark paid, WhatsApp the customer, filter and search, export CSV |
| Inventory | Track ingredients and packaging with a reorder level. Add stock, use, record waste, or enter a physical count. Every change is kept in a history. Low and out-of-stock items show on the dashboard |
| Customers | Name, phone, address, notes, and any number of birthdays, anniversaries or other dates. The Special days tab lists what is coming, with a one-tap WhatsApp greeting and a "new order" shortcut |

A customer is created automatically the first time you save an order with a new phone number.
Phone numbers are stored as `91XXXXXXXXXX`, so WhatsApp links work.

## Run it locally

```bash
uv sync
cp .env.example .env        # then set BH15_ADMIN_PASSWORD
BH15_SEED_DEMO=1 uv run uvicorn app.main:app --reload --port 8001
```

Open http://localhost:8001 and sign in. Without a password set, development mode uses `bakehouse15`
and prints a warning. `BH15_SEED_DEMO=1` adds sample data, and only to an empty database.

Tests: `uv sync` then `uv run pytest`.

## Settings (environment variables)

| Variable | Meaning |
|---|---|
| `BH15_ENV` | `production` turns on strict checks (the Dockerfile sets it) |
| `BH15_ADMIN_PASSWORD` | Login password. Required in production, 8+ characters |
| `BH15_SECRET_KEY` | Signs the login cookie. Required in production, 16+ characters |
| `BH15_DATABASE_URL` | Default `sqlite:///./bakehouse15.db`. `postgres://` and `postgresql://` URLs work |
| `BH15_TIMEZONE` | Default `Asia/Kolkata`. Decides what "today" is |
| `BH15_SEED_DEMO` | `1` adds sample data to an empty database |
| `BH15_COOKIE_SECURE` | Defaults to on in production |

## Deploy to Cloud Run

Cloud Run's disk is temporary, so **use Postgres there**. A SQLite file would be lost on every restart.

```bash
gcloud run deploy bakehouse15-admin --source . --region asia-south1 --allow-unauthenticated \
  --set-env-vars BH15_DATABASE_URL="postgresql://USER:PASS@HOST:5432/bakehouse15" \
  --set-secrets BH15_ADMIN_PASSWORD=bh15-admin-password:latest,BH15_SECRET_KEY=bh15-secret-key:latest
```

`--allow-unauthenticated` only opens the URL; the app itself asks for the password and keeps all data behind it.
Put the password and key in Secret Manager as shown. Tables are created on first start.

## How it is built

- FastAPI, SQLAlchemy 2, one login for the owner (signed cookie, 5 wrong tries per 5 minutes per IP).
- Every `/api` route except login needs the session. Cross-site writes are refused. CSP allows scripts from this site only.
- Front end is plain ES modules in `app/static`, no build step, no inline scripts.
- Stock cannot go below zero. Deleting a customer keeps their past orders (name and phone stay on each order).
- CSV exports are protected against spreadsheet formula injection.

## Not included (on purpose)

- Recipes that subtract ingredients automatically when an order is baked. Stock is changed by hand so it matches the shelf.
- Several staff logins or roles.
- Database migrations. Tables are created if missing; add Alembic before changing columns on live data.
