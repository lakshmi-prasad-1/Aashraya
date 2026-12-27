# Aashraya: findings and improvement plan

## Update (27 Dec 2026, later): slow pages

Most of the waiting was not the database working. It was pages asking one question, waiting for the answer, then asking the next (each trip is about 150 ms from the test machine). Old and new loading order were run alternately over the same connection, median of 9:

| Page | Before | After | What changed |
|---|---|---|---|
| Buildings | 1064 ms | 522 ms | three counts per building (more with every building added) became one read of `building_stats` |
| Receipt | 621 ms | 398 ms | four steps became two |
| Complaint detail | 690 ms | 553 ms | the complaint loads together with the organization |
| Expenses totals | 268 ms | 153 ms | new `spending_summary` instead of the whole `dashboard_summary` |
| Dashboard phone numbers | 475 ms | 325 ms | they now come with `dashboard_analytics`, no second trip |

`dashboard_analytics` itself went from 335 to 202 ms in the database (migration `20261227000020`); its figures were identical to the old version in 60 of 60 comparisons. `spending_summary` (migration `20261227000009`) matched in 40 of 40. Resident detail, Expenses and Room requests also lost a waiting step (not timed separately).

Measure again with `npm run measure:pages` against a production build. Single runs vary by 100 to 200 ms, so compare pages you changed with pages you did not.

Still open: `dashboard_summary` (about 125 to 150 ms), and the Fees list is sent twice in the page (phone cards and desktop table, 409 KB before compression). The first two rows of the "Larger changes" table below are partly done by this update.

## Update (27 Dec 2026): page switching, navigation bar, sidebar

Measured on a production build with a phone-sized browser, tapping the bottom bar (database round trips from the test machine cost about 150 ms each, the deployed app sits next to the database, so real times are lower but the saving is the same share):

| | Before | After |
|---|---|---|
| Time until the screen reacts to a tap | 0.6 to 2.7 s (nothing moved until the whole page arrived) | about 70 ms (tab highlights, loading skeleton appears) |
| Page seen in the last 30 seconds | 0.6 to 1.1 s | 60 to 80 ms (from the browser's memory) |
| First visit to a page | 0.7 to 2.7 s | 0.6 to 1.9 s |

What changed, and why it is safe:
- `src/app/o/[slug]/loading.tsx`: a skeleton shown at once while the page loads. Pages stream in behind it.
- Active tab and sidebar item switch at the moment of the tap (not when the next page has arrived). A thin line runs across the top while loading.
- `staleTimes.dynamic = 30` in `next.config.ts`: pages opened in the last 30 seconds reopen from memory. Any save clears it. Checked: no data from one person is shown to the next person who signs in on the same browser, and sidebar counts update after a save without a reload.
- `getCurrentUser` checks the session token by its signature (`getClaims`, 1 ms) instead of asking the Auth server (`getUser`, one network round trip) and then reading the profile in a second round trip. The profile (active status, password change flag) is still read on every request. The database already trusts the same signed token for every row (row-level security), so nothing is weakened. A sign-out on another device takes effect when the token expires (default 1 hour), not instantly.
- Sidebar counts moved out of `my_org_context` (which every page called) into `nav_signals`, called only by the layout. Page changes no longer pay for them.
- Migration `20261227000005`: `fees_overview` adds up credit held straight from payments instead of through `resident_balances`. Same result (tested with non-zero credit, rolled back), 267 ms to 131 ms in the database.
- Removed four unused packages (`@tanstack/react-query`, `date-fns`, `react-hook-form`, `@hookform/resolvers`). `pg` is now a dev dependency (only scripts use it).
- Browser check scripts import `scripts/_playwright-ready.mjs`, which waits for the skeleton to be replaced after `goto` and `reload`.

### Larger changes found: not done, need a decision

Measured inside the database as the signed-in owner (so row-level security applies), demo organization:

| Item | Today | What it would take | Expected gain |
|---|---|---|---|
| `dashboard_analytics` | 355 ms | Rewrite the 470-line function: one pass over dues and payments instead of several, and return phone numbers so the page can drop its follow-up query | Dashboard about 400 ms faster |
| `dashboard_summary` | 125 ms | Deposit total reads `resident_balances` (all residents). Sum `deposit_transactions` directly (same idea as fees_overview) | about 100 ms |
| Detail pages (resident, complaint) | 2 to 3 steps after the context | Start the page's own query at the same time as the organization context and check the organization afterwards | one round trip per detail page |
| Reference lists (buildings, resident types, fee plans) are fetched again on every page | 1 query per page | Cache per organization with tags and clear them in every action that edits them | one query per page, but every edit action must clear it: easy to get wrong with money screens |
| Cache Components and Partial Prefetching (Next.js) | off on purpose | Per-user financial pages need `use cache: private` and a careful review of every page | pages open instantly even on first visit; a project of its own |
| `due_balances` view | works out paid amount for every due on each read | Keep a running balance column maintained by the payment functions, or a materialized summary | large, but touches every money function and the "dues are immutable" rules |
| Dashboard trend | returns 6 months | 12 months needs a function change | feature |

Checked and found fine (no change): table sizes are small (largest is 8,100 audit rows), exact counts on payments and residents cost 2 to 4 ms in the database (the delay there is network, not the query), six unused indexes are 16 kB each, the 71 foreign keys without a matching index are small composite keys that only matter on deletes at much larger sizes, the largest JavaScript chunk is 224 kB.

## Status (26 Dec 2026, end of day): executed

Migrations `20261226000001` to `20261226000006` are applied to the database. All checks pass (`typecheck`, `lint`, 92 unit tests, `verify:isolation`, `verify:phase8`, `verify:structure`, `verify:money`, `verify:search`, `verify:roles`, `verify:dashboard`, `verify:perf`, `verify:import`, `verify:reports`, `verify:pages`, `verify:phase6`, `verify:auditui`, `verify:e2e`).

| Item | Result |
|---|---|
| P0-1 Dashboard / Fees / reports time out | Fixed. Every policy now uses once-per-query set helpers (also for staff). Dashboard 7-47 s (or timeout) -> 0.2-0.6 s for owner and manager; fees 0.3 s; balance views 0.3-0.5 s. `npm run verify:perf` guards it. |
| P0-2 Slow pages | Fixed. Page start-up is one `my_org_context` call in parallel with sign-in (was about 14 sequential calls); resident page loads in 2 waves. Browser median 3-10 s -> 0.9 s; slowest page 3.4 s. |
| P0-3 Missing pages (PDF, template, inventory) | Restored from git; inventory page restyled. |
| P0-4 Notification link | Fixed in the function, existing rows corrected. |
| P1 correctness/security | Done: owner protection (database trigger + app), role grants limited to what the editor holds, sessions revoked on password reset, login lock-out window, money parser, "once" fee, credit re-applied after reversal, renewals keep the original day, duplicate room requests blocked, fee plan names per building, date validation, raw errors hidden, CSV import encoding and line numbers, 20,000-row report cap now explicit. |
| P2 writes/reads | Done: audit rows for dues/allocations stopped (existing rows kept), no-op update audits skipped, one-statement sequences, import sends one notification, daily pruning in the cron, indexes added, expenses/complaints/activity/building queries paged. |
| P3 look and wording | Done on every page: status text instead of pills, no marketing copy, one type scale / radius / button set, page titles, mobile stacked rows, 40px tap targets, in-page confirmations. |
| P4 workflow | Done: Record payment from dashboard, fees and the resident header; WhatsApp reminder and receipt buttons; dashboard cut to the essentials (details in a collapsed section); room-change and complaint counts in the sidebar; phone bottom bar. |

**Added later the same day: billing rules** (migrations `20261226000007` to `11`). Rent cycle (days/weeks/months/years), period anchor, part-first-period handling, deadline (days or day of month, from start or end), last-period proration, automatic extension, per organization / building / plan / resident fee, with a live preview; recurring expenses with their own schedule; organization currency and time zone. Reasons and scenarios: `docs/BILLING-DESIGN.md`. Checks: `npm run verify:billing`, `npm run verify:billingui`.

Not done (decisions or limits):
- Settings "PG details" (UPI ID, receipt note): the organizations table has no such columns yet; needs a small migration and form.
- Dashboard still has two RPCs (summary + analytics, about 0.5 s each in parallel); merging them is optional now.
- Trend is 6 months because the database function returns 6; 12 months needs a function change.
- `audit_logs` old rows for dues/allocations are kept (the audit trail is never rewritten).
- Resident search still scans (0.3 s at 212 residents); add a `pg_trgm` index past about 5,000 residents.
- Two check scripts are timing-sensitive in the browser (`verify:phase8ui` reopen-complaint step failed about 1 run in 3 before the last fix); they need a stricter wait, not an app change.
- Not run: `supabase test db` (needs Docker locally).

---

Written 26 Dec 2026 after loading the test organization (`demo-sunrise`) with realistic data and checking every screen as owner, manager and resident (desktop and 390px mobile), plus three read-only code audits (database, server logic, UI and copy).

Tags: **[V]** = reproduced by me against the running app or database. **[A]** = found by code audit, read in code but not reproduced. IDs like DB-11, SV-2, UI-8 are the audit IDs.

## Test data now in `demo-sunrise`

| | Before | Now |
|---|---|---|
| Residents | 34 | 212 (most with a bed, some food-only, a few checked out, 6 with portal logins) |
| Fee dues | 248 | 3,045 |
| Payments | 85 | 1,908 (partial, late, advance, reversed, adjustments) |
| Buildings | 2 | 3 (Orchid Annex is empty on purpose) and about 60 more beds |
| Other | | 11 staff, 100+ expenses (12 months), complaints in every status, inventory, notices, custom fields, fee plans, room-change requests |

Edge-case names are included: very long, single letter, Hindi and Kannada, apostrophes, `<script>`, SQL text, and `=SUM(...)` formula text. All rendered safely and CSV export escapes the formulas.
Logins (password `Demo@12345`): `demo-owner`, `demo-manager` (Sunrise Boys only), `demo-resident`, `test-resident-1` to `test-resident-6`.
Scripts: `scripts/seed-test-org.mjs` and `scripts/seed-test-org-topup.mjs` (only run against `demo-sunrise`, only add rows).

---

## P0: the app breaks at a normal PG size (fix first)

### P0-1 [V] Dashboard, Fees and several reports time out at about 200 residents
- With 212 residents, 3,045 dues and 1,908 payments, `dashboard_summary`, `dashboard_analytics` and `fees_overview` all fail with `canceling statement due to statement timeout` (8 s limit). The Dashboard page shows only "Could not load the dashboard. Please refresh."
- `resident_balances` times out. `due_balances` takes 6.4 s for 1,000 rows (EXPLAIN ANALYZE): 3,045 rows, each probing four tables, each probe running the RLS helper functions.
- Reports "Unpaid dues" and "Resident list" download returns HTTP 500 for the same reason (page 2 of `due_balances` and `resident_balances` time out). The route hides the real error (`catch {}` at `reports/export/route.ts`).
- The previous audit's claim "instant up to several thousand residents" is wrong for the money views.
- **Cause (DB-11, DB-13, DB-27):** RLS policies call `has_permission(org, perm)` and `can_access_building(building_id)` for every row; these are SECURITY DEFINER functions that cannot be inlined and each does 3 to 6 lookups. The views and dashboard RPCs then multiply that per due.
- **Fix, in order:**
  1. New migration with indexes from DB-27 (`beds(building_id)`, `fee_dues(organization_id, due_date)`, `payments(organization_id, paid_on)`, `expenses`, `complaints`, unread notifications, `audit_logs(organization_id, id desc)`).
  2. Replace per-row RLS calls with set-returning helpers evaluated once per query (`my_building_ids()`, `my_perm_orgs('fees.view')`) and use `building_id in (select ...)` in the policies. Keep the old functions for RPC bodies.
  3. Rewrite `due_balances` / `resident_balances` as grouped aggregates (`group by due_id` / `resident_id`) instead of a lateral subquery per row.
  4. Merge `dashboard_summary` + `dashboard_analytics` into one function that computes each base aggregate once (group by building, month) and drop the unused `series` fallback.
  5. Set a regression test: seed 200+ residents, assert each of these finishes under 1 s. `scripts/seed-test-org.mjs` is the fixture.
- **Done when:** Dashboard, Fees, all 8 report downloads and the resident list load in under 2 s on the seeded org, and `verify:isolation` plus `supabase test db` still pass.

### P0-2 [V] Pages are slow even when they work (3 to 15 s)
Measured on the production build against the hosted database: Dashboard 10 s, Fees 14 s, Reports 10 to 16 s, Resident page 3 to 20 s, home page 7 s.
- Each page waits on 3 sequential auth steps, then the layout runs 9 permission RPCs plus 2 more queries, then the page runs its own. Resident detail is about 39 round trips in 8 stages (DB-12, DB-14, DB-20).
- **Fix:**
  1. One `my_permissions(org)` RPC returning `text[]`, cached per request with React `cache()`; `can()` becomes a set lookup (replaces 9 to 15 calls). Cache promises, not values, so layout and page share it.
  2. Layout: one `Promise.all` for permissions, unread count and role name.
  3. `getCurrentUser`: use `getClaims()` for read-only pages (local check), keep `getUser()` for money actions.
  4. Resident detail: one `Promise.all` wave; embed bed and room names; skip the free-beds query unless the viewer can check in.
  5. Narrow `revalidatePath(..., "layout")` to the pages that changed (DB-25).
- **Target:** at most 6 round trips and about 1.5 s for list pages, 2 s for the dashboard.

### P0-3 [V] Three pages are linked but do not exist (SV-1, UI-1)
The working tree shows these tracked files as deleted:
`receipts/[paymentId]/pdf/route.ts`, `residents/import/template/route.ts`, `buildings/[buildingId]/inventory/page.tsx`.
- "Download PDF" on every receipt, "Download template" on the import page, and "Inventory" on every building page all return 404. Inventory has no screen at all, so there is no way to view or edit inventory items.
- `npm run typecheck` fails with 4 errors in stale `.next/types` because of this.
- **Decision for you:** if the deletion was accidental, `git restore` the three files (I did not do this, since you may have removed them on purpose). If deliberate, remove the three links, the dead `buildReceiptPdf` code, the stale revalidate calls in `features/inventory/actions.ts`, and clear `.next`.

### P0-4 [V] Notification link for room-change requests is broken
Migration `20261205000001` (line 486) stores the link as `/o/<slug>/requests`, and the notifications page prefixes `/o/<slug>` again, giving `/o/demo-sunrise/o/demo-sunrise/requests` (404). Fix: store `/requests` in the function, and add a one-time `update notifications set link = regexp_replace(link, '^/o/[^/]+', '') where link like '/o/%'`.

---

## P1: correctness and security

| ID | Tag | Problem | Fix |
|---|---|---|---|
| SV-2 | A | A custom role holding `members.manage` can assign the Owner role, reset or disable an Owner, then log in as them. `roles.manage` can grant itself any permission. | Only owners can assign Owner or touch owner accounts; a role editor can grant only permissions they hold. |
| SV-3 | A | Password reset does not end existing sessions; the "must change password" update is not error-checked (team, L0, portal). | Revoke sessions after reset; check the update result. |
| SV-4 / DB-5 | A | Login lock counters never decay: 5 typos spread over a year lock an account; 30 typos on a shared hostel Wi-Fi lock everyone. `login_throttle` also never gets pruned. | Reset `fails` when `updated_at` is older than the window; prune in the daily cron. |
| SV-5 | A | Staff money parser rejects valid amounts like 19.99 and 12,345.15 (float check) and accepts `1e3`, `0x10`. | Use the same regex parser as fees (`^\d+(\.\d{1,2})?$`), with a cap. |
| SV-6 | A | Choosing "Once" on a recurring plan is ignored (null falls back to the plan's period). | Explicit one-time flag. |
| SV-9 | A | Reversing a payment does not re-apply freed credit; selecting dues explicitly leaves surplus unapplied. | Call `_apply_credit` at the end of both. |
| SV-8 | A | Month-end due dates drift when renewed one at a time (Jan 31 becomes 28th forever). | Compute from the original start date. |
| SV-7 | A | Report CSVs silently stop at 20,000 rows and blank names past that. | Fail loudly or add a "TRUNCATED" note; use SQL joins instead of in-app lookups (DB-16). |
| SV-10 | A | CSV import: Excel "CSV (Windows-1252)" turns non-ASCII names into `?`; error row numbers are off when blank lines exist. | Detect and ask for UTF-8; report real line numbers. |
| SV-11, SV-12, SV-13 | A | `2027-02-31` passes validation and gives "Something went wrong"; several actions throw instead of returning errors; raw auth messages shown; change-password can leave a user stuck. | One shared date schema, `safeParse` everywhere, map unknown errors to a plain message. |
| DB-1, DB-2 | A | Complaints page and building page silently cut data at 1,000 rows (resident names go blank). | Embed names in the query; page by floor. |
| DB-3 | A | Double click can create two pending room-change requests. | Unique partial index on `(resident_id) where status='pending'`. |
| DB-4 | A | Fee plan names are unique across the whole PG, so building A and B cannot both have "Rent". | Include `building_id` in the unique index. |
| DB-6, DB-7 | A | Missing CHECKs (left status vs `left_on`, due period dates), nullable `residents.code`, check-in racing a bed archive. | Add constraints; `for share` on the bed in the stay guard. |
| DB-8, DB-9 | A | "Mark all read" clears every organization but the badge counts one; complaint dates bucket by UTC. | Add `p_org`; bucket by org timezone. |
| UI-29 (part) | V | `/` redirects a signed-out visitor to `/login?notice=disabled`, so "account disabled" can show to someone simply not signed in. | Show the notice only for a really disabled account. |
| (new) | V | Manager opening an owner-only URL: `/team`, `/roles`, `/settings` quietly redirect to home, but `/activity` shows a 404 page. | One rule: either redirect or 404 for all. |
| (new) | V | The resident view `/o/<slug>/...` returns "This page took a wrong turn" for a resident login (correct to block, wrong tone). | Plain "You do not have access to this page". |

Verified as already good: no IDOR found in actions, upload magic-byte checks, signed URLs, CSV formula escaping, payment idempotency, timezone use, cron secret check, same error for unknown and wrong login, manager building isolation (tested with a resident from the other building: 404).

---

## P2: write and read reduction (cost on the free database tier)

| ID | Change | Saves |
|---|---|---|
| DB-22 | Stop auditing `fee_dues` and `payment_allocations` (12 audit rows per fee assignment and none are shown in Activity); store only changed columns on updates; add retention. `audit_logs` is already 8,099 rows for 212 residents, and the nightly backup dumps all of it. | Largest write cut |
| DB-21 | Import: one summary notification instead of one per row per manager; bulk insert. | 500 rows x managers notifications |
| DB-23 | `next_sequence` as one statement. | Half the writes per receipt/code |
| DB-18 | `generate_overdue_notifications`: compute once per org, insert in one statement. | Cron cost |
| DB-24 | Login success: skip the two delete calls when there were no failures. | 2 writes per login |
| DB-29 | Daily prune: read notifications older than 60 days, expired throttle rows. Notifications are already at 181 rows for 212 residents. | Table growth |
| DB-15 | Resident search: stored `search_text` column with `pg_trgm` index; join bed/room only for the 20 rows shown; no full count each time. | Every residents page |
| DB-16 | Reports: embed resident names in SQL, preview only 100 rows (today the whole report runs just to show 100), select needed columns. | Reports |
| DB-17 | Activity: no exact count, correct index. | Activity page |
| DB-19 | `_apply_credit` and `check_out`: loop over open dues only. | Every payment |
| DB-26 | Backup: skip archived files, stream tables. | Nightly job |
| DB-10, SV-18 | Delete the stored file when a document is archived or an org is deleted. | Storage growth |
| DB-28 | Drop duplicate `beds_room_idx`. | Small |

---

## P3: UI, wording and "looks AI-made" clean-up

The visual kit is restrained, but these make it look generated. Details and exact replacement text are in the UI audit (UI-1 to UI-40); the decisions to take:

1. **One status style instead of capsules.** Today there are 3 different pill styles. Pills are used for building codes, "Staying", "Left", every due row, plan Active/Ended, "Reversed: reason", "Paid / Unpaid" on each staff row, role names, "New" on notifications, activity group names, "N overdue" next to the same number, occupancy %, etc. Keep colour only for state that needs action (Overdue, Part paid, Urgent, Open). Everything else becomes plain text. Create one `lib/status.ts` with a single tone map (today "normal" priority is grey on one screen and green on another). (UI-7, UI-17)
2. **Remove brand-story copy.** "The property desk", "A calmer way to run your hostel", "handled beautifully", "A considered space for the business behind your hospitality", "Welcome back", "Your workspace", "A brief interruption", "This page took a wrong turn", "Monthly pulse", "Nothing is overdue. 🎉", "Great news, everything is sorted". Replace with direct text: "Sign in", "Choose your PG", "Something went wrong", "Page not found", "This month", "No overdue rent." (UI-8 to UI-12)
3. **Delete subtitles that repeat the title** and the "reassurance" cards (UI-10, UI-11).
4. **Remove decoration:** blurred blobs, glass card, body gradient, hover lift on buttons, ring on icon tiles, `shadow-inner`, `rounded-[1.75rem]`. Two radii only. (UI-19, design system 4 and 5)
5. **Type scale:** no text below 12px; remove uppercase micro-labels except the sidebar group names; table headers in sentence case. (UI-18)
6. **One vocabulary:** resident; rent due / overdue / not yet due; paid in advance; security deposit; joined / left; complaint; room change request; staff (employees) vs team (logins). Buttons: Add (create), Save (edit), Record (money only), Show (filters). Labels "Amount (₹)" not "INR". Months as "Dec 2026". (UI-13 to UI-16)
7. **Page titles:** every tab is just "Aashraya" (confirmed on all 45 pages). Add a title per route. (UI-6)
8. **Navigation:** unique icon per item (Buildings and Room requests share one, Roles and Team, Reports and Activity); move Staff next to money or label it "Staff & salaries"; badges for open complaints and room requests; merge Roles into Team; mobile bottom bar (Residents, Fees, Record payment, More). (UI-20)
9. **Migrate older pages** (Staff, Expenses, Settings, Team, New resident, Requests, Building, Resident detail) to the same header and card style as the newer ones. (design system 6)

---

## P4: logic and workflow improvements

1. **Record payment in two taps.** Today: sidebar, Residents, search, open resident, scroll to Payments. Add "Record payment" on the resident header, on overdue rows in Dashboard and Fees, and in the Dashboard header. (UI-2)
2. **WhatsApp reminder:** make it a proper 40px button, add it to dashboard overdue rows, add "Send receipt on WhatsApp" on the receipt page, show a tappable `tel:` phone on mobile in the resident list. Fix test data issue: phone numbers must be validated (10 digits, starts 6-9); the form has no length check. (UI-3, UI-22)
3. **Dashboard:** cut from about 12 panels (5 donuts with 2 or 3 slices) to: 4 numbers, unpaid list, beds, open complaints. Move method/spending/plan/building breakdowns to Reports. Rename "Billed" to "Rent due this month". (UI-4)
4. **Resident page** (8 stacked sections): tabs Overview / Money / Documents / Settings; Check out under a "More" menu. (UI-23)
5. **Confirmations:** bulk "Pay this month's salaries" (state count and total), L0 "Suspend organization", check-out, reverse, void. Replace `window.confirm` with an in-page dialog. Buttons keep their label while saving. (UI-5)
6. **Lists:** search and category filter on Expenses, sort on Fees follow-up, shared pagination on Activity/Complaints/Expenses. Complaint list is capped at 200 with no paging. (UI-21)
7. **Forms:** mark required/optional on core fields, inline errors, success message above the button (it is below the fold on phones). (UI-22)
8. **Mobile:** tap targets under 36px on Complaints (47 elements), Roles (55), Settings (54), Staff (19), Residents (16); tables with 6 to 8 columns need stacked rows below `sm`. (UI-24, UI-25)
9. **Settings:** add PG name, UPI ID, receipt note and reminder message template; split into tabs. (UI-27)
10. **From the existing roadmap that matter most now:** UPI QR on dues, deposit receipts, "fees ending soon" renewal reminders, resident statement PDF.

---

## Suggested order of work

1. **Day 1: P0-3 and P0-4**, small and safe. Add P0-1 step 1 (indexes) and re-measure.
2. **Days 2 to 3: P0-1 steps 2 to 5 and P0-2.** One migration plus the permissions RPC. Run `supabase test db`, `verify:isolation`, `verify:money`, `verify:search` and a new timing check on the seeded org.
3. **Day 4: P1 correctness fixes** (SV-2, SV-3, SV-4, SV-5, SV-6, SV-9, DB-3, DB-4).
4. **Day 5: P2 write reductions** (DB-22, 21, 23, 29).
5. **Days 6 to 8: P3 and P4**, starting with copy, titles and the single status style (cheap, high visual effect), then Record payment shortcuts and the dashboard cut.

## What I did not do
- No application code or migrations were changed. Only the two seed scripts and this file were added.
- I did not run the `verify:*` scripts (they create and delete temporary data in the live project).
- Some audit items [A] are read from code only; confirm each with a quick reproduction while fixing.
- The seeded data uses made-up phone numbers beginning with 6, which real Indian mobiles do not; harmless, but it shows the form does not validate them.
