# Going live: deployment and operations

Everything the code can do is done and tested. These steps need **your accounts**, so they are yours to do. Order matters.

## 1. Rotate the secrets that were shared during development (do this first)
The Supabase **secret key** and the **database password** were pasted into a chat while building. Treat them as exposed.
1. Supabase dashboard → *Project Settings → API Keys* → create a new **secret key**, then delete the old one.
2. *Project Settings → Database* → **Reset database password**.
3. Put the new values in `.env.local` (`SUPABASE_SECRET_KEY`, `SUPABASE_DB_URL`). Check that `.env.local` is never committed (it is in `.gitignore`).

## 2. Create a separate PRODUCTION Supabase project
Use one project for testing (the current one) and a **new one for real owners**, so tests and demos never touch real data. The free plan allows two projects.
1. Create the project (choose a region close to your users, e.g. Mumbai/Singapore).
2. Put its URL and keys in a separate env file for production (never reuse the test keys).
3. Apply the database to it: set `SUPABASE_DB_URL` to the **new** project and run `npm run db:push -- --yes`. All migrations in `supabase/migrations` are applied in order.
4. Create your platform-admin login: `npm run create-admin -- <login-id> "Your Name" <password>`.
5. Run `npm run verify:phase8` against it **once** before real use (it creates and removes its own test data) to confirm the security audit is clean.

## 3. Deploy the app (Vercel)
1. Push the code to a **private** GitHub repository.
2. In Vercel: *Add New → Project → import the repo*. Framework: Next.js (auto-detected).
3. Add these Environment Variables (Production):
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: the production project.
   - `SUPABASE_SECRET_KEY`: the production secret key (**server only**, never `NEXT_PUBLIC_`).
   - `CRON_SECRET`: 24+ random characters (`node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"`).
4. Deploy. `vercel.json` already schedules two jobs: the daily overdue notifications (`/api/cron/daily`) and a keep-alive (`/api/health`).
5. Add your domain under *Settings → Domains*.
6. **Licence note:** Vercel's free *Hobby* plan is for non-commercial use. Once real owners pay you, move to *Pro* (or another host).

## 3a. What is deployed now (27 Dec 2026)
- Vercel project **aashraya**, live at https://aashraya-orcin.vercel.app, functions in Singapore (`sin1`, next to the database; the default US region made pages several times slower). Deploy with `npx vercel deploy --prod --yes`.
- It currently uses the **test** Supabase project (demo data). Before real owners, create the separate production project (step 2), then replace the four variables in Vercel (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `CRON_SECRET`) and redeploy.
- `.vercelignore` keeps `backups/`, `scripts/`, `docs/` and `supabase/` out of the upload. Its rules start with `/` on purpose: a bare `supabase` also hid `src/lib/supabase` and broke the build. Check with `npx vercel deploy --prod --dry` after changing it.
- The Vercel project is connected to the GitHub repository, so pushing to `main` also deploys. Commit `vercel.json` and `.vercelignore` with the code.
- Vercel's free plan runs scheduled jobs once a day, so the health ping is daily.

## 3b. Installable app (PWA)
The site installs on phones and laptops as an app (`/manifest.webmanifest`, `/sw.js`, icons in `public/icons`). It needs **HTTPS** and a real address: a Vercel link or your own domain is enough. See `docs/INSTALL-ON-PHONE.md` for what to tell owners.
- The service worker keeps only public files (scripts, styles, icons). It never keeps a page, API reply or receipt, so nothing private stays on a shared phone.
- After changing the icons or the crest, run `node scripts/make-icons.mjs` (uses `public/brand/aashraya-crest.svg`), rebuild and redeploy.
- When the service worker file itself changes, raise `VERSION` in `public/sw.js` so installed apps drop the old cache.
- The daily job (`/api/cron/daily`) now also sends "leaving soon" reminders for residents who gave notice.

## 4. Backups (the free Supabase plan has none)
- **Make a backup any time:** `npm run backup` → `backups/<timestamp>/` (every table, the login accounts and all uploaded files, with checksums).
- **Check one is intact:** `npm run restore -- backups/<folder> --check`.
- **Rehearse a restore safely:** `npm run restore -- backups/<folder> --rehearse` runs the entire restore inside a transaction and rolls it back.
- **Restore for real** (disaster recovery or moving projects): create a new empty Supabase project → `npm run db:push -- --yes` → `npm run restore -- backups/<folder>`.
- **Automatic nightly backup:** the workflow in `.github/workflows/nightly.yml` does this. Add the repository secrets `SUPABASE_DB_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY`. Backups are stored as a private artifact for 14 days. **The repository MUST be private**, because backups contain personal and financial data. For longer retention, copy backups to encrypted storage you control.
- **Practise the restore drill once before going live** and again every few months.

## 5. Monitoring
- Uptime: point a free monitor (UptimeRobot, Better Stack) at `https://your-domain/api/health` (it returns `{"ok":true}` and exercises the database).
- Errors: the app writes errors to the hosting logs (Vercel → Logs). For alerts add Sentry (`npm i @sentry/nextjs`, add the DSN as an env var).
- Supabase free limits: 500 MB database, 1 GB file storage, projects pause after about a week of no activity (the keep-alive prevents this). Uploaded photos are shrunk in the browser to save space.

## 6. Security checklist (already built and tested)
- Row-level security on all 43 tables; anonymous visitors can read nothing: `npm run verify:phase8` includes an automatic audit.
- Residents have no organization membership at all; they can only call functions that return their own data.
- Money records are append-only (payments, dues, adjustments, deposits, salaries, expenses are reversed/voided, never edited).
- Login lock-out after 5 wrong passwords; same message for unknown IDs (no ID guessing).
- Private file storage with short-lived links, checked against the record's permissions.
- Browser security headers (no framing, no MIME sniffing, HSTS, strict referrer, restricted browser features).
- Secret key and cron secret are server-only.
Not covered: a strict Content-Security-Policy (needs per-request nonces), two-factor sign-in, and a penetration test by a third party before handling large amounts of real money.

## 7. First pilot
1. Create the owner's organization from the platform console (L0) and the owner login.
2. Sit with the owner: add one building, import their existing residents from Excel, assign fees, record the real payments of the last month.
3. Compare the dashboard with their notebook for the same month. Fix gaps in how they use it before adding more owners.
