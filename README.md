# PG Manager

Multi-organization PG / hostel management: Next.js (App Router) + TypeScript + Supabase (Postgres, Auth, RLS).

## Run it

```
npm install
cp .env.example .env.local        # fill in the Supabase values (never commit .env.local)
npm run create-admin -- <login-id> "Your Name" <password>   # your L0 (platform admin) login, once
npm run dev                        # http://localhost:3000
```

## Database

Migrations live in `supabase/migrations` and are **never edited after they have been applied**; add a new file instead.

```
npm run db:status                  # what the remote database has applied
npm run db:push -- --yes           # apply new migrations (changes the hosted database: only run on purpose)
```

`SUPABASE_DB_URL` (in `.env.local`) is the Session pooler connection string, with the database password and **without** the `[ ]` around it.

## Checks

| Command | What it proves |
|---|---|
| `npm test` | Unit tests (layout naming, form-field validation, money parsing) |
| `npm run typecheck` / `npm run lint` / `npm run build` | Code health |
| `npm run verify:isolation` | Organization / building isolation, login scheme |
| `npm run verify:structure` | Floors/rooms/beds rules, rollback, archive guards |
| `npm run verify:money` | Residents, stays, inventory, fees, payments, deposits, check-out, audit |
| `npm run verify:pages` | Every screen renders with real data (needs the app running; set `APP_URL`) |
| `npm run verify:e2e` | Real Chrome walk through the main flow (needs the app running; set `APP_URL`) |

The `verify:*` scripts create temporary data in the real Supabase project tagged `zz-verify-…` and delete it afterwards.

For the page/e2e checks: `npm run build && npx next start -p 3100`, then `APP_URL=http://localhost:3100 npm run verify:pages`.

## Rules the code relies on

- Every table has Row Level Security. Clients can read within their organization/building scope; money and stays change **only** through database functions (`record_payment`, `check_in`, `check_out`, ...).
- Payments, dues, adjustments, deposits and audit rows are never edited or deleted. Mistakes are fixed by reversing a payment or adding an adjustment.
- Balances are computed (`due_balances`, `resident_balances`); nothing derived is stored.
- A resident's home building never changes (money rows depend on it).
