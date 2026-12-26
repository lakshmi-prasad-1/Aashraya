# Project audit: bugs, decisions, improvements and roadmap

Written after Phases 0-9 were built. Method: read the code path by path, ask "what would a real warden or owner do here, and
what breaks?", then **prove or disprove every suspicion with a test against the real database** before changing anything.
Items marked ✅ are fixed and covered by an automated check. Items marked 🟡 are decisions or known limits. Items marked 🔵 are upgrades.

---

## 1. Bugs found (and fixed)

| # | Bug | Why it mattered | Proof / fix |
|---|---|---|---|
| ✅ 1 | **The API silently returns at most 1000 rows**, whatever `.limit()` says. The Fees page and the building occupancy bars added up numbers in the app from those capped lists. | A PG with ~1000+ open dues would see **wrong totals with no error**: understated outstanding, wrong "who to follow up", wrong occupancy. | Reproduced: 1,324 dues exist, the API returned 1,000. Totals now come from SQL (`fees_overview`, `building_occupancy`). `verify:search` compares them to an independent calculation over all 1,324. |
| ✅ 2 | **Dates from timestamps showed the UTC day** (complaint raised date, reversal date, inventory history). | India is 5½ hours ahead of UTC, so anything recorded between midnight and about 5:30 am showed **yesterday's date**. | New `formatTimestamp` uses the organization's time zone; unit-tested (20:00 UTC on 2 Dec is already 3 Dec in India). |
| ✅ 3 | **Resident portal used the server's UTC date for "overdue"**. | In the first 5½ hours of each day (India time) a fee due today looked "not yet due" when it should have been due, and the other way round at the day boundary. | `my_portal()` now returns "today" in the organization's time zone. |
| ✅ 4 | **"Owes" counted fees not yet due.** Dues for all terms are generated upfront, so a resident who is fully up to date still "owed" ₹36,000. | The owner sees red numbers everywhere and cannot tell who really needs chasing. Residents saw "You owe" for future months. | Lists and the portal now show **Overdue** (red) separately from **Upcoming** (grey). |
| ✅ 5 | **Login lock-out could be used against the owner.** Anyone could type 5 wrong passwords for the owner's ID and lock the real owner out for 15 minutes, repeatedly. | A cheap denial-of-service against the most important account. | Three counters: login+visitor address (5), address (30), login overall (30). `verify:auditui` shows an attacker's address is locked while the real owner signs in from elsewhere. |
| ✅ 6 | **Login-ID check treated `_` as a wildcard** (`ilike`), so `a_b` was reported as taken if `axb` existed. | Wrongly refused valid new logins. | Wildcards escaped. |
| ✅ 7 | **Deleting an organization depended on database cascade order** (several checks ran mid-cascade); plan-based fees blocked it, and org-wide fee plans/expenses were silently left behind. | Test data piled up in the real project; real offboarding would fail. | Direct cascade links + deferred checks (migrations `..000006`, `..0304`). Test cleanup now fails loudly. |
| ✅ 8 | **Three screens lost their success message after saving** (assign-fee panel, "Raise complaint" panel, "Login created" message). | The user cannot tell whether it worked; for the resident login they never saw the credentials to hand over. | Panels keep their own state; found by browser tests, not by reading. |
| ✅ 9 | **Resident list was capped at 200 with no way to see the rest** except searching. | An owner with 250 residents could not browse them. | Paged (50 a page) with a real total. |
| ✅ 10 | **The audit trail existed in the database but nobody could read it**, and roles could not be edited although the permissions engine supports it. | Two promised features had no screen. | New **Activity** page (owners only) and **Roles and permissions** page. |

## 2. Search: what changed and why

Before: name, phone or code only, as one literal text match. Phone typed as `98765 43210` did not find `9876543210`. No room search.
Now one flexible search over **name, resident code, phone / alternate / guardian phone (any format, with or without +91, or just the last digits), guardian name, building, resident type, room, bed and address**:

- Every word must match something, so `ravi 101` = a Ravi in room 101, `room 102`, `3210`, `suresh` (guardian), `bravo` (building).
- Ranking: exact code first, then name starts-with, then exact room, then the rest.
- Works on a manager's own buildings only (runs with the caller's access rules); `%`, `_`, quotes are plain text.
- A **global search** (sidebar box, phone top bar) also finds complaints, staff, receipts (by number or UPI reference), expenses and buildings.

**Decision: SQL function instead of a search library.** It is exact, respects permissions automatically and needs no extra service.
It scans residents per query. After the access-rule rewrite (section 7) it answers in under 0.3 s at 212 residents. If an owner passes ~10,000 residents, add a `pg_trgm` index (one migration).

## 3. Flow questions and the decisions made

| Question | Decision and reasoning |
|---|---|
| Generate all fee terms upfront, or one month at a time? | **Keep upfront.** It allows advance payments, shows the whole year and keeps receipts simple. The cost (confusing totals) is solved by splitting *overdue* and *upcoming* everywhere. |
| What should "owes" mean to an owner? | The money **past its due date**. Upcoming is shown but never called "owed". |
| Can a manager see residents of buildings they were not given? | **No**: building access is enforced in the database for residents, fees, complaints, files, search and reports (tested). |
| Should anyone with building access read residents even without `residents.view`? | **Yes, deliberately.** Receipts, complaints and fee screens need resident names. Hiding names would break an Accountant role. Fee *amounts* are protected separately by `fees.view`. |
| Should the default Staff role see fees? | It did (`fees.view`). Wardens usually need to know who owes, so the default stays, but the owner can now remove it in **Roles**. |
| Should a lock-out hide whether an ID exists? | **Yes.** Unknown IDs lock exactly like real ones; the same message is shown. |
| Should residents be organization members? | **No.** Residents get no membership at all, so every existing access rule hides everything from them by default; they only reach `my_portal()` and `resident_raise_complaint()`. Safer than adding a "Resident" role and trusting every policy. |
| Move a resident between buildings? | Still **check out + new record** (keeps each building's ledger clean). A guided "transfer" wizard is on the roadmap. |
| Late fees automatic? | **No, manual** (penalty adjustment). Auto late-fees are policy-heavy and can anger residents; offered as an owner-configurable option later. |
| Net cash vs profit? | The dashboard shows **cash basis** (collected minus spent) with *billed* beside it, and deposits never counted as income. Stated on screen. |

## 4. Known limits (not bugs, but be aware)

- 🟡 **No strict Content-Security-Policy** (needs per-request nonces); other headers are set. No two-factor sign-in yet.
- 🟡 **Salary is a fixed monthly amount**; no attendance or leave.
- 🟡 **Dues are not prorated** for a resident who joins mid-month (the owner can adjust with a discount).
- 🟡 **Receipts print "Rs."** because standard PDF fonts have no rupee sign; names in Hindi/Kannada print as "?" in the PDF.
- 🟡 **Reports preview shows 100 rows** (the CSV download has everything).
- 🟡 Free Supabase: 500 MB database, 1 GB files, no managed backups (use `npm run backup`), projects pause when idle (the keep-alive prevents it).
- 🟡 The test suite runs against the **live Supabase project**, so tests leave nothing behind but need the network and occasionally flake on a slow connection (seen twice; reruns passed).

## 5. Roadmap (prioritised; each is independent)

**A. Collect money faster (highest value)**
1. 🔵 UPI QR / payment link on every due; later Razorpay with automatic reconciliation into the same ledger.
2. 🔵 Deposit receipts and refund vouchers (there is no receipt for deposits today).
3. 🔵 Resident statement (PDF) for a date range, for leaving residents and disputes.
4. 🔵 Residents download their own receipts in the portal.

**B. Fewer manual chores**
5. 🔵 Daily "fees ending this month: renew?" reminders (nothing warns an owner that a resident's 12 terms are running out).
6. 🔵 Scheduled WhatsApp/SMS reminders (needs a provider such as WhatsApp Business API or MSG91).
7. 🔵 Optional automatic late fees; bulk fee assignment ("₹6,000 rent for every resident of Block A").
8. 🔵 Proration for mid-month joiners/leavers.

**C. Day-to-day PG life**
9. 🔵 Electricity / utility billing: meter reading split across a room or building.
10. 🔵 Notices and announcements to all residents (shows in the portal); meal menu and attendance; visitor log.
11. 🔵 Enquiries and bed booking (lead → advance → check-in), and a vacancy calendar.
12. 🔵 Staff attendance and leave if per-day salary is needed.

**D. Reach and trust**
13. 🔵 Installable phone app (PWA), Hindi and Kannada labels, resident photo.
14. 🔵 Two-factor sign-in for owners, strict CSP, organization switcher for people in several organizations.
15. 🔵 Owner self-service data export (today only the operator can run a backup).
16. 🔵 Error monitoring (Sentry) and an uptime monitor on `/api/health`.

## 6. How to keep it correct as it grows

- Add a check to `verify:*` for every new money or access rule (the pattern is established).
- Never add up rows in the app: use SQL totals, because API lists are capped at 1000.
- Show timestamps with `formatTimestamp(…, org.timezone)`, never by cutting the ISO text.
- New tables: row level security on, no anonymous grants, `npm run verify:phase8` includes the security audit that will catch it.

## 7. Performance rule found with realistic data (Dec 2026)

With 212 residents, 3,045 dues and 1,908 payments the dashboard, fees overview and two report downloads hit the 8 second
statement limit. Cause: every policy called `has_permission(org, 'x')` / `can_access_building(building)` once **per row**, and those
are SECURITY DEFINER functions that Postgres cannot inline (3 to 6 lookups each).

- Migration `20261226000001_rls_performance.sql` rewrote every policy to `org IN (select _perm_orgs('x'))` and
  `building IN (select _building_ids())`. These sub-selects do not depend on the row, so Postgres runs them once per query.
  Timings went from 6 to 47 s down to 0.2 to 1.4 s (`npm run verify:perf`).
- **Rule for new policies: use the set form above, never `has_permission()` / `can_access_building()` on row columns.** Those
  helpers are still fine inside database functions, where they run once per call.
- `my_org_context(slug)` returns the organization, the user's permissions, role, unread count and sidebar counts in one call;
  pages no longer ask for permissions one at a time.
- Test data for this: `node --env-file=.env.local scripts/seed-test-org.mjs` (test organization only, adds rows, never deletes).

