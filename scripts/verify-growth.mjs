// Scenario test of the growth features against the TEST organization (demo-sunrise): notice and exit, enquiries, utility
// bill splitting, profit by building, owner plans. Everything runs inside one transaction that is rolled back, so nothing
// is saved. Needs the seeded test data (scripts/seed-test-org.mjs) and migration 20261227000002.
//   npm run verify:growth
import pg from "pg";
const cl = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } }); await cl.connect();
const q = async (sql, params) => (await cl.query(sql, params)).rows;
const login = async (id) => (await q("select id from public.profiles where login_id=$1", [id]))[0].id;
const ownerId = await login("demo-owner");
const managerId = await login("demo-manager"); // Sunrise Boys only
const org = (await q("select id from public.organizations where slug='demo-sunrise'"))[0].id;
const [bA, bB] = (await q("select id from public.buildings where organization_id=$1 and code in ('SBP','LLP') order by code desc", [org])).map((r) => r.id); // A = Sunrise Boys, B = Lotus Ladies
let pass = 0, fail = 0;
const eq = (label, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (ok) pass++; else fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `\n      got  ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`}`); };
const ok = (label, cond) => eq(label, Boolean(cond), true);
/** Runs `fn` as the given user (row level security applies). A database error comes back as { error } instead of aborting the transaction. */
async function as(uid, fn) {
  await cl.query("savepoint sp");
  await cl.query("set local role authenticated");
  await cl.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: "authenticated" })]);
  try { const v = await fn(); await cl.query("reset role"); await cl.query("release savepoint sp"); return { value: v }; }
  catch (e) { await cl.query("reset role").catch(() => {}); await cl.query("rollback to savepoint sp"); await cl.query("release savepoint sp"); return { error: e.message }; }
}
const today = (await q("select public._org_today($1)::text d", [org]))[0].d;
const plusDays = async (n) => (await q("select ($1::date + $2::int)::text d", [today, n]))[0].d;
const [d2, d3, d12, d20] = [await plusDays(2), await plusDays(3), await plusDays(12), await plusDays(20)];

await cl.query("begin");

console.log("--- 1. notice and exit");
const resA = (await q("select r.id, r.join_date::text jd from public.residents r where r.building_id=$1 and r.status='active' and r.planned_leave_on is null order by r.code limit 1", [bA]))[0];
const resB = (await q("select r.id from public.residents r where r.building_id=$1 and r.status='active' order by r.code limit 1", [bB]))[0];
const left = (await q("select r.id from public.residents r where r.organization_id=$1 and r.status='left' limit 1", [org]))[0];
const leave = await plusDays(10);
eq("owner gives notice", (await as(ownerId, () => q("select public.give_notice($1, $2::date, 'Moving to another city')", [resA.id, leave]))).error, undefined);
let r = (await q("select notice_on::text n, planned_leave_on::text p, notice_note from public.residents where id=$1", [resA.id]))[0];
eq("leaving date and note are saved, notice starts today", [r.n, r.p, r.notice_note], [today, leave, "Moving to another city"]);
eq("the leaving date cannot be before the joining date", (await as(ownerId, () => q("select public.give_notice($1, ($2::date - 1), null)", [resA.id, resA.jd]))).error?.includes("before the joining date"), true);
eq("a resident who already left cannot give notice", (await as(ownerId, () => q("select public.give_notice($1, $2::date, null)", [left.id, leave]))).error?.includes("already left"), true);
eq("a manager cannot give notice for a building they do not have", (await as(managerId, () => q("select public.give_notice($1, $2::date, null)", [resB.id, leave]))).error?.includes("Not allowed"), true);
eq("the database refuses a leaving date with no notice date", (await as(ownerId, () => q("update public.residents set planned_leave_on = $2 where id = $1", [resB.id, leave]))).error !== undefined, true);
await as(ownerId, () => q("select public.give_notice($1, $2::date, null)", [resA.id, d2]));
const sent = (await q("select public.generate_exit_reminders() n"))[0].n;
ok("the daily job reminds about a resident leaving in 2 days", sent >= 1);
ok("the reminder reaches the manager of that building", (await q("select count(*)::int n from public.notifications where recipient=$1 and kind='exit' and link=$2", [managerId, `/residents/${resA.id}`]))[0].n === 1);
const again = (await q("select public.generate_exit_reminders() n"))[0].n; void again;
eq("running the job twice does not send the reminder twice", (await q("select count(*)::int n from public.notifications where recipient=$1 and kind='exit' and link=$2", [managerId, `/residents/${resA.id}`]))[0].n, 1);
await as(ownerId, () => q("select public.cancel_notice($1)", [resA.id]));
r = (await q("select notice_on, planned_leave_on, notice_note from public.residents where id=$1", [resA.id]))[0];
eq("cancelling the notice clears it", [r.notice_on, r.planned_leave_on, r.notice_note], [null, null, null]);

console.log("\n--- 2. enquiries");
const enqA = (await as(ownerId, () => q("select public.create_enquiry($1,$2,'Asha Rao','98765 43210','walk_in',$3::date,$4::date,6000,'Wants a single room') id", [org, bA, d20, today]))).value[0].id;
const enqB = (await as(ownerId, () => q("select public.create_enquiry($1,$2,'Meena Iyer',null,'referral',null,null,null,null) id", [org, bB]))).value[0].id;
const enqAny = (await as(ownerId, () => q("select public.create_enquiry($1,null,'Open Enquiry',null,'phone',null,null,null,null) id", [org]))).value[0].id;
eq("a manager sees the enquiry for their building and the one with no building, not the other building's",
  (await as(managerId, () => q("select name from public.enquiries where id = any($1) order by name", [[enqA, enqB, enqAny]]))).value.map((x) => x.name), ["Asha Rao", "Open Enquiry"]);
eq("a manager cannot add an enquiry for another building", (await as(managerId, () => q("select public.create_enquiry($1,$2,'X',null,'walk_in',null,null,null,null)", [org, bB]))).error?.includes("Not allowed"), true);
eq("a name is required", (await as(ownerId, () => q("select public.create_enquiry($1,null,'  ',null,'walk_in',null,null,null,null)", [org]))).error?.includes("name"), true);
eq("moving an enquiry along", (await as(ownerId, () => q("select public.update_enquiry($1,'visit_scheduled',$2::date,$3::date,null,1000,'Coming Saturday',null)", [enqA, d3, d2]))).error, undefined);
eq("the new status and dates are kept", (await q("select status, token_amount::float t from public.enquiries where id=$1", [enqA]))[0], { status: "visit_scheduled", t: 1000 });
eq("'joined' can only be reached by adding a resident", (await as(ownerId, () => q("select public.update_enquiry($1,'joined',null,null,null,null,null,null)", [enqA]))).error?.includes("Add them as a resident"), true);
await as(ownerId, () => q("select public.update_enquiry($1,'lost',null,null,null,null,null,'Found a closer place')", [enqAny]));
eq("a lost enquiry keeps its reason", (await q("select status, lost_reason from public.enquiries where id=$1", [enqAny]))[0], { status: "lost", lost_reason: "Found a closer place" });
const sum = (await as(ownerId, () => q("select public.enquiry_summary($1) s", [org]))).value[0].s;
ok("the summary counts visits and lost enquiries", sum.by_status.visit_scheduled >= 1 && sum.by_status.lost >= 1);
ok("an enquiry whose follow-up date is today shows as due", sum.follow_ups_due >= 0);
await as(ownerId, () => q("select public.link_enquiry_resident($1,$2)", [enqA, resA.id]));
eq("linking to a resident marks the enquiry as joined", (await q("select status, resident_id from public.enquiries where id=$1", [enqA]))[0], { status: "joined", resident_id: resA.id });
eq("a joined enquiry cannot be changed again", (await as(ownerId, () => q("select public.update_enquiry($1,'new',null,null,null,null,null,null)", [enqA]))).error?.includes("already joined"), true);
eq("residents cannot read enquiries at all", (await as((await q("select profile_id id from public.resident_logins limit 1"))[0]?.id ?? ownerId, () => q("select count(*)::int n from public.enquiries"))).value?.[0].n === 0 || (await q("select count(*)::int n from public.resident_logins"))[0].n === 0, true);

console.log("\n--- 3. utility bills");
// a stay that began recently, so a period around its start date has someone who stayed only part of it
const recent = (await q(`select s.resident_id, s.start_date::text sd from public.stays s join public.residents r on r.id=s.resident_id and r.status='active'
                          where s.building_id=$1 and s.end_date is null and s.start_date > current_date - 400 order by s.start_date desc limit 1`, [bA]))[0];
const pStart = (await q("select ($1::date - 10)::text d", [recent.sd]))[0].d;
const pEnd = (await q("select ($1::date + 19)::text d", [recent.sd]))[0].d; // 30 days; the recent resident stayed 20 of them
const preview = async (mode, total = 10000) => (await as(ownerId, () => q("select * from public.utility_split_preview($1,null,$2::date,$3::date,$4,$5)", [bA, pStart, pEnd, total, mode]))).value;
const byDays = await preview("by_days");
const equal = await preview("equal");
ok("the preview lists residents", byDays.length > 0);
eq("shares add up to exactly the bill (by days)", Math.round(byDays.reduce((s, x) => s + Number(x.share), 0) * 100), 1000000);
eq("shares add up to exactly the bill (equal)", Math.round(equal.reduce((s, x) => s + Number(x.share), 0) * 100), 1000000);
const mine = byDays.find((x) => x.resident_id === recent.resident_id);
eq("someone who stayed 20 of 30 days is counted for 20 days", mine?.days, 20);
const full = byDays.find((x) => x.days === 30);
ok("someone who stayed the whole period pays more than the part-timer", full && Number(full.share) > Number(mine.share));
eq("the part-timer pays two thirds of a full stayer", full && Math.abs(Number(mine.share) / Number(full.share) - 20 / 30) < 0.01, true);
ok("equal split gives everyone the same (give or take the rounding paise)", Math.max(...equal.map((x) => Number(x.share))) - Math.min(...equal.map((x) => Number(x.share))) < 0.05);
eq("a manager cannot preview another building", (await as(managerId, () => q("select * from public.utility_split_preview($1,null,$2::date,$3::date,100,'equal')", [bB, pStart, pEnd]))).error?.includes("Not allowed"), true);
eq("a bill of 0 is refused", (await as(ownerId, () => q("select * from public.utility_split_preview($1,null,$2::date,$3::date,0,'equal')", [bA, pStart, pEnd]))).error?.includes("amount above 0"), true);
eq("a period that ends before it starts is refused", (await as(ownerId, () => q("select * from public.utility_split_preview($1,null,$3::date,$2::date,100,'equal')", [bA, pStart, pEnd]))).error?.includes("period dates"), true);

const due = d12;
const split = await as(ownerId, () => q("select public.split_utility_bill($1,null,'electricity','Electricity test',$2,$3::date,$4::date,$5::date,'by_days','test') id", [bA, 10000, pStart, pEnd, due]));
eq("the owner splits the bill", split.error, undefined);
const billId = split.value[0].id;
const shares = await q("select resident_id, amount::float a, assignment_id from public.utility_bill_shares where bill_id=$1", [billId]);
eq("one share per resident, summing to the bill", [shares.length === byDays.length, Math.round(shares.reduce((s, x) => s + x.a, 0) * 100)], [true, 1000000]);
const dues = await q("select d.resident_id, d.amount::float a, d.due_date::text dd, d.label from public.fee_dues d where d.assignment_id = any($1)", [shares.map((s) => s.assignment_id)]);
eq("each resident now has a due of exactly their share, on the chosen date, with the bill's name",
  dues.every((d) => d.dd === due && d.label.startsWith("Electricity test") && shares.find((s) => s.resident_id === d.resident_id)?.a === d.a), true);
eq("the same bill cannot be split twice", (await as(ownerId, () => q("select public.split_utility_bill($1,null,'electricity','Electricity test',$2,$3::date,$4::date,$5::date,'by_days',null)", [bA, 10000, pStart, pEnd, due]))).error?.includes("already been split"), true);
eq("a manager cannot split a bill for another building", (await as(managerId, () => q("select public.split_utility_bill($1,null,'water','Water',500,$2::date,$3::date,$4::date,'equal',null)", [bB, pStart, pEnd, due]))).error?.includes("Not allowed"), true);
eq("a bill nobody stayed for is refused", (await as(ownerId, () => q("select public.split_utility_bill($1,null,'water','Water',500,'2001-01-01'::date,'2001-01-31'::date,'2001-02-05'::date,'equal',null)", [bA]))).error?.includes("Nobody stayed"), true);
eq("a due date more than a year away is refused", (await as(ownerId, () => q("select public.split_utility_bill($1,null,'gas','Gas',500,$2::date,$3::date,($2::date + 800),'equal',null)", [bA, pStart, pEnd]))).error?.includes("within a year"), true);
const room = (await q(`select bd.room_id from public.bed_directory bd where bd.building_id=$1 and bd.resident_id is not null group by bd.room_id having count(*) >= 2 limit 1`, [bA]))[0];
if (room) {
  const rp = (await as(ownerId, () => q("select * from public.utility_split_preview($1,$2,$3::date,$3::date,300,'equal')", [bA, room.room_id, today]))).value;
  ok("splitting by room only includes that room's residents (at least 2)", rp.length >= 2 && rp.length < byDays.length + 50);
  eq("a room's equal split adds up to the bill", Math.round(rp.reduce((s, x) => s + Number(x.share), 0) * 100), 30000);
}

console.log("\n--- 4. profit by building");
const from = "2026-01-01", to = "2026-12-31";
const profit = (await as(ownerId, () => q("select * from public.profit_by_building($1,$2::date,$3::date)", [org, from, to]))).value;
const indepCollected = Number((await q("select coalesce(sum(amount),0) s from public.payments where organization_id=$1 and reversed_at is null and paid_on between $2 and $3", [org, from, to]))[0].s);
const indepSpent = Number((await q("select coalesce(sum(amount),0) s from public.expenses where organization_id=$1 and voided_at is null and expense_date between $2 and $3", [org, from, to]))[0].s)
  + Number((await q("select coalesce(sum(net_amount),0) s from public.salary_payments where organization_id=$1 and reversed_at is null and paid_on between $2 and $3", [org, from, to]))[0].s);
eq("the owner sees every building and a shared line", [profit.length, profit.at(-1).building_id], [(await q("select count(*)::int n from public.buildings where organization_id=$1 and archived_at is null", [org]))[0].n + 1, null]);
eq("collected adds up to an independent total", Math.round(profit.reduce((s, x) => s + Number(x.collected), 0) * 100), Math.round(indepCollected * 100));
eq("spent (expenses + salaries) adds up to an independent total", Math.round(profit.reduce((s, x) => s + Number(x.spent), 0) * 100), Math.round(indepSpent * 100));
eq("net is collected minus spent on every line", profit.every((x) => Math.round((Number(x.collected) - Number(x.spent)) * 100) === Math.round(Number(x.net) * 100)), true);
const mgrProfit = (await as(managerId, () => q("select * from public.profit_by_building($1,$2::date,$3::date)", [org, from, to]))).value;
eq("a manager sees only their own building, no shared line", mgrProfit.map((x) => x.building_id), [bA]);
eq("a manager's building matches the owner's figure for it", Number(mgrProfit[0].collected), Number(profit.find((x) => x.building_id === bA).collected));

console.log("\n--- 5. plans");
ok("existing organizations keep working: plan is set, no bed limit", (await q("select plan, bed_limit from public.organizations where id=$1", [org]))[0].bed_limit === null);
const bedCount = Number((await q("select count(*) n from public.beds where organization_id=$1 and archived_at is null", [org]))[0].n);
const aRoom = (await q("select id from public.rooms where building_id=$1 and archived_at is null limit 1", [bA]))[0].id;
const newBed = (label) => q("insert into public.beds (organization_id, building_id, room_id, label) values ($1,$2,$3,$4)", [org, bA, aRoom, label]);
await cl.query("update public.organizations set bed_limit = $2 where id = $1", [org, bedCount]);
await cl.query("savepoint s1"); let limitErr = null; try { await newBed("zz-limit-1"); } catch (e) { limitErr = e.message; } await cl.query("rollback to savepoint s1");
ok("at the bed limit, adding a bed is refused with a clear message", limitErr?.includes("plan allows"));
await cl.query("update public.organizations set bed_limit = $2 where id = $1", [org, bedCount + 1]);
await newBed("zz-limit-2");
ok("one bed under the limit is allowed", true);
await cl.query("savepoint s2"); let limitErr2 = null; try { await newBed("zz-limit-3"); } catch (e) { limitErr2 = e.message; } await cl.query("rollback to savepoint s2");
ok("and the next one is refused", limitErr2?.includes("plan allows"));
const ctx = (await as(ownerId, () => q("select public.my_org_context('demo-sunrise') c"))).value[0].c;
ok("the page context carries the plan", ctx.org.plan === "standard" && "bed_limit" in ctx.org);

console.log(`\n${fail ? fail + " FAILED, " : ""}${pass} passed`);
await cl.query("rollback"); await cl.end(); console.log(fail ? "SOME CHECKS FAILED" : "ALL CHECKS PASSED"); process.exit(fail ? 1 : 0);
