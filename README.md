# Aashraya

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
| `npm run verify:billing` | 34 billing scenarios (calendar vs joining-date periods, due on the 5th, part first period, weekly/yearly, building rules, renewals, extension, prorated check-out). Runs in a rolled-back transaction on the test organization |
| `npm run verify:billingui` | Browser check of the Billing rules page, per-building rules, assigning fees and the organization currency (temporary organization) |
| `npm run verify:perf` | Read-only timing of the dashboard, fees, balances and search on the seeded test organization (fails if a call is slow) |
| `npm run verify:pages` | Every screen renders with real data (needs the app running; set `APP_URL`) |
| `npm run verify:e2e` | Real Chrome walk through the main flow (needs the app running; set `APP_URL`) |
| `npm run verify:growth` | Notice and exit, enquiries, utility bill split (exact shares), profit by building, owner plans and bed limits (rolled back, nothing saved) |
| `npm run verify:pwa` | Installable app (manifest, icons, service worker, offline page, nothing private cached) and the growth screens in a real browser (needs the production build running; set `APP_URL`) |

The `verify:*` scripts create temporary data in the real Supabase project tagged `zz-verify-…` and delete it afterwards.

For the page/e2e checks: `npm run build && npx next start -p 3100`, then `APP_URL=http://localhost:3100 npm run verify:pages`.

## Rules the code relies on

- **Nothing about how a PG charges is fixed in code.** How often, when a period starts, the deadline, the first and last period, and automatic extension are *billing rules* set per organization, per building, per fee plan or per resident fee. See [docs/BILLING-DESIGN.md](docs/BILLING-DESIGN.md).
- Every table has Row Level Security. Clients can read within their organization/building scope; money and stays change **only** through database functions (`record_payment`, `check_in`, `check_out`, ...).
- Payments, dues, adjustments, deposits and audit rows are never edited or deleted. Mistakes are fixed by reversing a payment or adding an adjustment.
- Balances are computed (`due_balances`, `resident_balances`); nothing derived is stored.
- A resident's home building never changes (money rows depend on it).


---

## Status

All planned phases are built and covered by automated checks:

| Phase | What | Check |
|---|---|---|
| 0-1 | Sign-in, organizations, roles, building access | `npm run verify:isolation` |
| 2-3 | Buildings, floors, rooms, beds, areas, inventory | `npm run verify:structure` |
| 4-5 | Residents, stays, fees, payments, receipts, deposits | `npm run verify:money` |
| 6 | Uploads, staff and salaries, expenses | `npm run verify:phase6` |
| 7 | Dashboard, reports, CSV import, PDF receipts, WhatsApp | `npm run verify:dashboard`, `verify:reports`, `verify:import` |
| 8 | Complaints, notifications, resident portal | `npm run verify:phase8`, `verify:phase8ui` |
| 9 | Security audit, login lock-out, backups, headers | `npm run verify:phase8` (audit), `npm run backup` |

Plus `npm test` (unit), `npm run verify:pages`, `npm run verify:e2e`. The browser checks need the app running (`npm run build && npx next start -p 3100`).

- **Larger test data:** `node --env-file=.env.local scripts/seed-test-org.mjs` then `scripts/seed-test-org-topup.mjs` add about 180 residents, 3,000 dues and 1,900 payments to the demo organization only.
- **Try it with sample data:** `npm run seed:demo` then sign in as `demo-owner` / `Demo@12345`.
- **Owner's guide:** [docs/OWNER-GUIDE.md](docs/OWNER-GUIDE.md)
- **Going live (rotate keys, production project, Vercel, backups):** [docs/DEPLOY.md](docs/DEPLOY.md)
