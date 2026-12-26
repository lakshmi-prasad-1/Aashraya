// Scenario test of the billing rules (docs/BILLING-DESIGN.md) against the TEST organization (demo-sunrise).
// Everything runs inside one transaction that is rolled back, so nothing is saved. Needs the seeded test data
// (scripts/seed-test-org.mjs) and the billing migration applied.
//   npm run verify:billing
import pg from "pg";
const cl = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } }); await cl.connect();
const q = async (sql, params) => (await cl.query(sql, params)).rows;
const uid = (await q("select id from public.profiles where login_id='demo-owner'"))[0].id;
const org = (await q("select id from public.organizations where slug='demo-sunrise'"))[0].id;
const [bA, bB] = (await q("select id from public.buildings where organization_id=$1 and code in ('SBP','LLP') order by code desc", [org])).map((r) => r.id);
let pass = 0, fail = 0;
const eq = (label, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (ok) pass++; else fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `\n      got  ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`}`); };
async function asOwner(fn) { await cl.query("savepoint sp"); await cl.query("set local role authenticated"); await cl.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: "authenticated" })]); try { return await fn(); } finally { await cl.query("reset role").catch(() => {}); } }
await cl.query("begin");
await cl.query("delete from public.billing_rules where organization_id = $1", [org]); // rules saved by a person do not affect the scenarios (rolled back)
const prev = async (start, opts, terms = 4, amt = 3100, b = bA) => (await asOwner(async () => (await q("select term_no, period_start::text ps, period_end::text pe, due_date::text due, amount::float amt, part from public.preview_billing($1,$2,$3::date,$4,$5::jsonb,$6)", [org, b, start, amt, JSON.stringify(opts), terms])))).map((r) => `${r.term_no}|${r.ps}..${r.pe}|due ${r.due}|${r.amt}${r.part ? "|part" : ""}`);

console.log("--- 1. calendar month, due on the 5th, joined on the 17th");
const cal = { cycle: "every", cycle_unit: "month", cycle_every: 1, anchor: "calendar", due_mode: "day", due_day_of_month: 5 };
eq("prorate first period by days", await prev("2027-01-17", { ...cal, first_period: "prorate" }, 3), ["0|2027-01-17..2027-01-31|due 2027-01-17|1500|part", "1|2027-02-01..2027-02-28|due 2027-02-05|3100", "2|2027-03-01..2027-03-31|due 2027-03-05|3100"]);
eq("charge the full first period", (await prev("2027-01-17", { ...cal, first_period: "full" }, 1)), ["0|2027-01-17..2027-01-31|due 2027-01-17|3100|part"]);
eq("first part-period free: bill starts next month", await prev("2027-01-17", { ...cal, first_period: "free" }, 2), ["1|2027-02-01..2027-02-28|due 2027-02-05|3100", "2|2027-03-01..2027-03-31|due 2027-03-05|3100"]);
eq("joined on the 1st: a normal full period", await prev("2027-02-01", { ...cal, first_period: "prorate" }, 1), ["0|2027-02-01..2027-02-28|due 2027-02-05|3100"]);

console.log("\n--- 2. anniversary rent (17th to 16th), due 3 days before");
eq("start-date periods with a negative offset", await prev("2027-01-17", { cycle: "every", cycle_unit: "month", cycle_every: 1, anchor: "start_date", due_mode: "offset", due_offset_days: -3 }, 2), ["0|2027-01-17..2027-02-16|due 2027-01-14|3100", "1|2027-02-17..2027-03-16|due 2027-02-14|3100"]);

console.log("\n--- 3. paid after the period: due 7 days after month end; due on the 5th of next month");
eq("deadline counted from the end of the period", await prev("2027-01-01", { ...cal, due_mode: "offset", due_basis: "period_end", due_offset_days: 7 }, 2), ["0|2027-01-01..2027-01-31|due 2027-02-07|3100", "1|2027-02-01..2027-02-28|due 2027-03-07|3100"]);
eq("5th of the following month", await prev("2027-01-01", { ...cal, due_basis: "period_end", due_month_shift: 1 }, 2), ["0|2027-01-01..2027-01-31|due 2027-02-05|3100", "1|2027-02-01..2027-02-28|due 2027-03-05|3100"]);
eq("due on the 31st is clamped to the month length", await prev("2027-02-01", { ...cal, due_day_of_month: 31 }, 2), ["0|2027-02-01..2027-02-28|due 2027-02-28|3100", "1|2027-03-01..2027-03-31|due 2027-03-31|3100"]);

console.log("\n--- 4. short stays and long cycles");
eq("weekly", await prev("2027-01-04", { cycle: "every", cycle_unit: "week", cycle_every: 1 }, 2), ["0|2027-01-04..2027-01-10|due 2027-01-04|3100", "1|2027-01-11..2027-01-17|due 2027-01-11|3100"]);
eq("every 10 days", await prev("2027-01-04", { cycle: "every", cycle_unit: "day", cycle_every: 10 }, 2), ["0|2027-01-04..2027-01-13|due 2027-01-04|3100", "1|2027-01-14..2027-01-23|due 2027-01-14|3100"]);
eq("quarterly on the calendar, joined 10 Feb: part period to 30 Apr, then full quarters", await prev("2027-02-10", { cycle: "every", cycle_unit: "month", cycle_every: 3, anchor: "calendar", first_period: "full" }, 2), ["0|2027-02-10..2027-04-30|due 2027-02-10|3100|part", "1|2027-05-01..2027-07-31|due 2027-05-01|3100"]);
eq("yearly from the start date", await prev("2027-06-15", { cycle: "every", cycle_unit: "year", cycle_every: 1 }, 2), ["0|2027-06-15..2028-06-14|due 2027-06-15|3100", "1|2028-06-15..2029-06-14|due 2028-06-15|3100"]);
eq("one-time fee", await prev("2027-06-15", { cycle: "once" }, 3), ["0|2027-06-15..null|due 2027-06-15|3100"]);

console.log("\n--- 5. month-end start dates stay stable");
eq("31st: Jan 31, Feb 28, Mar 31, Apr 30", (await prev("2027-01-31", { cycle: "every", cycle_unit: "month", cycle_every: 1 }, 4)).map((x) => x.split("|")[1].split("..")[0]), ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);

console.log("\n--- 6. validation");
for (const [label, opts] of [["unknown unit", { cycle: "every", cycle_unit: "fortnight", cycle_every: 1 }], ["zero repeats", { cycle: "every", cycle_unit: "month", cycle_every: 0 }], ["due day 40", { due_mode: "day", due_day_of_month: 40 }], ["offset 999", { due_mode: "offset", due_offset_days: 999 }]]) {
  let err = null; try { await prev("2027-01-01", opts, 1); } catch (e) { err = e.message; } await cl.query("rollback to savepoint sp").catch(() => {});
  eq(`rejects ${label}`, err !== null, true);
}
eq("calendar anchor with days is quietly treated as start-date", await prev("2027-01-17", { cycle: "every", cycle_unit: "day", cycle_every: 30, anchor: "calendar" }, 1), ["0|2027-01-17..2027-02-15|due 2027-01-17|3100"]);

console.log("\n--- 7. organization rule, building rule, and what a new fee gets");
await cl.query("insert into public.billing_rules (organization_id, building_id, cycle_unit, cycle_every, period_anchor, due_day_of_month, first_period) values ($1, null, 'month', 1, 'calendar', 5, 'prorate')", [org]);
await cl.query("insert into public.billing_rules (organization_id, building_id, cycle_unit, cycle_every, period_anchor, due_basis, due_offset_days, first_period) values ($1, $2, 'month', 1, 'start_date', 'period_start', -2, 'full')", [org, bB]);
eq("building A follows the organization rule (5th, calendar)", await prev("2027-01-17", {}, 2, 3100, bA), ["0|2027-01-17..2027-01-31|due 2027-01-17|1500|part", "1|2027-02-01..2027-02-28|due 2027-02-05|3100"]);
eq("building B has its own rule (anniversary, due 2 days before)", await prev("2027-01-17", {}, 2, 3100, bB), ["0|2027-01-17..2027-02-16|due 2027-01-15|3100", "1|2027-02-17..2027-03-16|due 2027-02-15|3100"]);
eq("a resident-level option beats the building rule", await prev("2027-01-17", { due_mode: "offset", due_offset_days: 10 }, 1, 3100, bB), ["0|2027-01-17..2027-02-16|due 2027-01-27|3100"]);
eq("effective rule reports where it comes from", await asOwner(async () => [(await q("select public.effective_billing_rule($1,$2)->>'source' s", [org, bA]))[0].s, (await q("select public.effective_billing_rule($1,$2)->>'source' s", [org, bB]))[0].s]), ["organization", "building"]);

console.log("\n--- 8. real fees, renewals, check-out");
const rA = (await q("select r.id from public.residents r where r.building_id=$1 and r.status='active' and not exists (select 1 from public.resident_fee_assignments a where a.resident_id=r.id) limit 1", [bA]))[0]?.id
  ?? (await q("select r.id from public.residents r where r.building_id=$1 and r.status='active' limit 1", [bA]))[0].id;
const assign = (res, label, amt, start, terms, opts = {}) => asOwner(async () => (await q("select public.create_fee_assignment($1, null, $2, $3, $4::date, $5, $6::jsonb) id", [res, label, amt, start, terms, JSON.stringify(opts)]))[0].id);
const dues = async (id) => (await q("select term_no, period_start::text ps, due_date::text due, amount::float amt, label from public.fee_dues where assignment_id=$1 order by term_no", [id])).map((r) => `${r.term_no}|${r.ps}|${r.due}|${r.amt}|${r.label}`);
const a1 = await assign(rA, "Rent", 3100, "2027-01-17", 2);
eq("a new fee with no options uses the organization rule (calendar, 5th, prorate)", await dues(a1), ["0|2027-01-17|2027-01-17|1500|Rent - Jan 2027 (part month)", "1|2027-02-01|2027-02-05|3100|Rent - Feb 2027"]);
await asOwner(() => q("select public.renew_assignment($1, 2)", [a1]));
eq("renewing continues the same grid (Mar, Apr)", (await dues(a1)).slice(2), ["2|2027-03-01|2027-03-05|3100|Rent - Mar 2027", "3|2027-04-01|2027-04-05|3100|Rent - Apr 2027"]);
const a2 = await assign(rA, "Mess", 3000, "2027-01-17", 1, { first_period: "free" });
eq("'free' first period: the first bill is February", await dues(a2), ["1|2027-02-01|2027-02-05|3000|Mess - Feb 2027"]);
await asOwner(() => q("select public.renew_assignment($1, 1)", [a2]));
eq("renewing after a free start continues with March", (await dues(a2)).slice(1), ["2|2027-03-01|2027-03-05|3000|Mess - Mar 2027"]);
const a3 = await assign(rA, "Once", 500, "2027-01-17", 5, { cycle: "once" });
eq("one-time fee makes exactly one due", (await dues(a3)).length, 1);
const aLegacy = await asOwner(async () => (await q("select public.assign_fee($1, null, 'Legacy', 1000, 1, '2027-01-31'::date, 3, 4) id", [rA]))[0].id);
eq("the old assign_fee behaves exactly as before (monthly from start date, due +4 days)", await dues(aLegacy), ["0|2027-01-31|2027-02-04|1000|Legacy - Jan 2027", "1|2027-02-28|2027-03-04|1000|Legacy - Feb 2027", "2|2027-03-31|2027-04-04|1000|Legacy - Mar 2027"]);
const snap = (await q("select cycle_unit, cycle_every, period_months, due_basis, period_anchor from public.resident_fee_assignments where id=$1", [a1]))[0];
eq("the rule is copied onto the fee, legacy month column kept in step", [snap.cycle_unit, snap.cycle_every, snap.period_months, snap.due_basis, snap.period_anchor], ["month", 1, 1, "period_start", "calendar"]);

console.log("\n--- 9. automatic extension");
const rB = (await q("select r.id from public.residents r where r.building_id=$1 and r.status='active' offset 3 limit 1", [bA]))[0].id;
const a4 = await assign(rB, "Auto rent", 2000, (await q("select (current_date - 75)::text d"))[0].d, 1, { cycle: "every", cycle_unit: "month", cycle_every: 1, anchor: "start_date", due_mode: "offset", due_offset_days: 0, auto_extend: 20 });
const before = (await dues(a4)).length;
const made = (await q("select public.extend_fee_dues() n"))[0].n;
const last = (await q("select max(period_start)::text ps from public.fee_dues where assignment_id=$1", [a4]))[0].ps;
const horizon = (await q("select (current_date + 20)::text d"))[0].d;
const nextStart = (await q("select (period_start + interval '1 month')::date::text n from public.fee_dues where assignment_id=$1 order by term_no desc limit 1", [a4]))[0].n;
eq("extension created dues up to today + 20 days and not beyond", [before, made >= 3, last <= horizon, nextStart > horizon], [1, true, true, true]);
eq("running the job again creates nothing new for it", (await q("select public.extend_fee_dues() n"))[0].n, 0);

console.log("\n--- 10. check-out charging only the days stayed");
const rC = (await q("select r.id from public.residents r join public.stays s on s.resident_id=r.id and s.end_date is null where r.building_id=$1 and r.status='active' and s.start_date < '2026-12-30' offset 5 limit 1", [bA]))[0].id;
await asOwner(async () => { await q("delete from public.billing_rules where organization_id=$1", [org]); });
const a5 = await assign(rC, "Rent", 3100, "2027-01-01", 1, { cycle: "every", cycle_unit: "month", cycle_every: 1, anchor: "calendar", checkout_rule: "prorate" });
await asOwner(() => q("select public.check_out($1, '2027-01-12'::date, true, 'moving out')", [rC]));
const adj = (await q("select fa.amount::float amt, fa.reason from public.fee_adjustments fa join public.fee_dues d on d.id = fa.due_id where d.assignment_id=$1 order by fa.created_at", [a5]));
eq("19 unused days of a 31-day, 3100 period are waived first", [adj[0]?.amt, adj[0]?.reason], [1900, "Prorated at check-out: 19 unused days"]);
eq("then the remainder is waived at check-out", adj[1]?.amt, 1200);

console.log(`\n${fail ? fail + " FAILED, " : ""}${pass} passed`);
await cl.query("rollback"); await cl.end(); console.log(fail ? "SOME CHECKS FAILED" : "ALL CHECKS PASSED"); process.exit(fail ? 1 : 0);
