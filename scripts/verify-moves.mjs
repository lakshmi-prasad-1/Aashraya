// Moving residents (room, building, swap) and changing fees, against the REAL test project.
// Three independent parts, each on its own temporary organizations (removed at the end), run at the same time:
//   1  another room with a new rent    2  another building    3  other rhythms, planned moves, swaps
//   npm run verify:moves            all parts
//   npm run verify:moves -- 2       only part 2
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const part = process.argv[2];
if (!part) {
  const run = (n) => new Promise((done) => {
    const p = spawn(process.execPath, [fileURLToPath(import.meta.url), String(n)], { env: process.env });
    let out = "";
    p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => { console.log(out); done(code); });
  });
  const codes = await Promise.all([1, 2, 3].map(run));
  console.log(codes.every((c) => c === 0) ? "ALL PARTS PASSED" : `FAILED PARTS: ${codes.map((c, i) => (c ? i + 1 : null)).filter(Boolean).join(", ")}`);
  process.exit(codes.every((c) => c === 0) ? 0 : 1);
}

const { admin, addMember, check, finish, makeOrg, makeUser, signIn } = await import("./lib/harness.mjs");

const add = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);   // the organizations run on Indian time
const round = (n) => Math.round(n * 100) / 100;
const same = (a, b) => Math.abs(a - b) < 0.005;
const span = (d) => (Date.parse(d.period_end) - Date.parse(d.period_start)) / 86400000 + 1;

try {
  const [org, orgB] = await Promise.all([makeOrg(`moves${part}`), makeOrg(`movesx${part}`)]);
  const users = [];   // one after the other: the login service times out when many accounts are created at once
  for (const n of ["mowner", "mgra", "mgrb", "mstaff", "mownerx", "mres"]) users.push(await makeUser(`${n}${part}`));
  const [owner, mgrA, mgrB, viewer, ownerB, person] = users;
  const [, mA, mB] = await Promise.all([addMember(org, owner, "Owner"), addMember(org, mgrA, "Manager"), addMember(org, mgrB, "Manager"), addMember(org, viewer, "Staff"), addMember(orgB, ownerB, "Owner")]);
  const [c, cA, cB, cV, cX] = await Promise.all([owner, mgrA, mgrB, viewer, ownerB].map(signIn));
  const rows = async (t, f) => { const r = await admin.from(t).select("*").match(f); if (r.error) throw new Error(`${t}: ${r.error.message}`); return r.data; };
  const layout = { floors: [{ label: "G", rooms: [{ label: "101", beds: ["A", "B", "C", "D", "E", "F"] }, { label: "AC1", beds: ["A", "B", "C", "D", "E", "F"] }] }] };
  const build = async (cl, o, name) => { const r = await cl.rpc("create_building_with_layout", { p_org: o, p_name: name, p_code: "", p_address: "", p_layout: layout }); if (r.error) throw new Error(r.error.message); return r.data; };
  const north = await build(c, org, "North"), south = await build(c, org, "South"), alien = await build(cX, orgB, "Alien");
  await c.rpc("set_member_buildings", { p_member: mA, p_buildings: [north] });
  await c.rpc("set_member_buildings", { p_member: mB, p_buildings: [south] });
  const beds = {};
  for (const [k, id] of [["north", north], ["south", south], ["alien", alien]]) for (const b of await rows("bed_directory", { building_id: id })) beds[`${k} ${b.room_label} ${b.bed_label}`] = b.bed_id;
  const types = await rows("resident_types", { organization_id: org });
  const stay = types.find((t) => t.includes_stay).id, noStay = types.find((t) => !t.includes_stay)?.id;

  const start = add(today, -10);
  /** A resident with monthly rent since 10 days ago. `pay` rupees are paid; `terms` months are billed. */
  const make = async (name, bed, { rent = 6000, pay = 0, terms = 1, building = north, type = stay, from = start } = {}) => {
    const r = await c.rpc("add_resident_full", {
      p_building: building, p_resident: { resident_type_id: type, full_name: name, phone: "9876543210", join_date: from }, p_bed: bed ? beds[bed] : null,
      p_fee: rent ? { label: "Rent", amount: rent, terms, cycle: "every", cycle_unit: "month", cycle_every: 1 } : null, p_deposit: { amount: 5000, method: "cash", date: from },
      p_payment: pay ? { amount: pay, method: "cash", paid_on: from, idempotency: crypto.randomUUID() } : null,
    });
    if (r.error) throw new Error(`${name}: ${r.error.message}`);
    return r.data;
  };
  const fee = async (rid) => (await rows("resident_fee_assignments", { resident_id: rid, status: "active" })).find((a) => a.cycle_unit);
  const dues = async (rid) => (await rows("due_balances", { resident_id: rid })).sort((a, b) => a.period_start.localeCompare(b.period_start));
  const owed = async (rid) => round((await dues(rid)).reduce((s, d) => s + Number(d.outstanding), 0));
  const move = (cl, rid, building, bed, extra = {}) => cl.rpc("move_resident", { p_resident: rid, p_building: building, p_bed: bed ? beds[bed] : null, p_on: today, ...extra });
  const says = (r, re) => Boolean(r.error) && re.test(r.error.message);
  const stays = async (rid) => (await rows("stays", { resident_id: rid })).sort((a, b) => a.start_date.localeCompare(b.start_date));

  /** Every resident: no period may be billed twice (cancelled dues do not count; extra charges have no period end). */
  const billedTwice = async () => {
    const twice = [];
    for (const { id, full_name } of await rows("residents", { organization_id: org })) {
      const live = (await dues(id)).filter((x) => x.period_end && Number(x.amount) + Number(x.adjustment) > 0);
      for (let i = 1; i < live.length; i++) if (live[i].period_start <= live[i - 1].period_end) twice.push(`${full_name} ${live[i].period_start}`);
    }
    return twice;
  };
  // the running month: 10 days are over
  const [y, mo, dd] = start.split("-").map(Number);
  const monthEnd = new Date(Date.UTC(y, mo, Math.min(dd, new Date(Date.UTC(y, mo + 1, 0)).getUTCDate())));
  const days = Math.round((monthEnd - Date.parse(start)) / 86400000), left = days - 10;
  const diff = round((3000 * left) / days);

  if (part === "1") {
  console.log("--- another room, new rent from the next month");
  const r1 = await make("Ravi Next", "north 101 A", { pay: 6000 });
  const a1 = await fee(r1);
  let m = await move(c, r1, north, "north AC1 A", { p_changes: [{ assignment: a1.id, action: "amount", amount: 9000 }], p_dry: true });
  check("the preview answers without saving anything", !m.error && m.data.fees[0].new_amount === 9000 && (await stays(r1)).length === 1 && (await fee(r1)).id === a1.id && (await rows("resident_moves", { resident_id: r1 })).length === 0, m.error?.message);
  const preview = JSON.stringify({ ...m.data.fees[0], assignment: 0 });
  m = await move(c, r1, north, "north AC1 A", { p_changes: [{ assignment: a1.id, action: "amount", amount: 9000 }] });
  check("the move and the new rent are saved together", !m.error && JSON.stringify({ ...m.data.fees[0], assignment: 0 }) === preview, m.error?.message);
  let d = await dues(r1);
  check("this month stays paid at 6000, next month is 9000", d.length === 2 && Number(d[0].paid) === 6000 && Number(d[1].amount) === 9000 && (await owed(r1)) === 9000, JSON.stringify(d.map((x) => [x.period_start, x.amount, x.outstanding])));
  check("the new month starts where the old one ended", d[1].period_start === add(d[0].period_end, 1));
  check("the bed history has both rooms", (await stays(r1)).length === 2 && (await stays(r1))[0].end_date === today);

  console.log("--- another room, new rent from today (paid, not paid, paid ahead)");
  const r2 = await make("Sita Now", "north 101 F", { pay: 6000 });
  m = await move(c, r2, north, "north AC1 B", { p_timing: "now", p_changes: [{ assignment: (await fee(r2)).id, action: "amount", amount: 9000 }] });
  d = await dues(r2);
  check("the test and the database agree on the length of the month", span(d[0]) === days);
  check("dearer room: only the difference for the remaining days is charged", !m.error && same(Number(m.data.fees[0].extra), diff) && same(await owed(r2), diff + 9000), `${m.error?.message ?? ""} ${await owed(r2)} vs ${diff + 9000}`);
  m = await c.rpc("change_resident_fee", { p_assignment: (await fee(r2)).id, p_change: { action: "amount", amount: 6000 }, p_timing: "now" });
  check("back to the old rent the same day cancels the difference exactly", !m.error && same(await owed(r2), 6000), `${m.error?.message ?? ""} ${await owed(r2)}`);

  await c.rpc("change_resident_fee", { p_assignment: (await fee(r2)).id, p_change: { action: "amount", amount: 7000 } });
  m = await c.rpc("change_resident_fee", { p_assignment: (await fee(r2)).id, p_change: { action: "amount", amount: 7500 } });
  check("changed again and again before it starts: only the last amount counts", !m.error && m.data.fees[0].from === add((await dues(r2))[0].period_end, 1) && same(await owed(r2), 7500), `${m.error?.message ?? ""} ${await owed(r2)}`);

  const r3 = await make("Tara Cheaper", "north AC1 C", { rent: 9000, pay: 9000 });
  m = await move(c, r3, north, "north 101 B", { p_timing: "now", p_changes: [{ assignment: (await fee(r3)).id, action: "amount", amount: 6000 }] });
  check("cheaper room, month already paid: the next month is reduced", !m.error && same(await owed(r3), 6000 - diff), `${m.error?.message ?? ""} ${await owed(r3)} vs ${6000 - diff}`);
  const r4 = await make("Uma Unpaid", "north AC1 D", { rent: 9000 });
  m = await move(c, r4, north, "north 101 C", { p_timing: "now", p_changes: [{ assignment: (await fee(r4)).id, action: "amount", amount: 6000 }] });
  check("cheaper room, month not paid: this month is reduced", !m.error && same(Number((await dues(r4))[0].outstanding), 9000 - diff), m.error?.message);

  const r5 = await make("Veer Ahead", "north 101 D", { pay: 18000, terms: 3 });
  m = await move(c, r5, north, "north AC1 E", { p_timing: "now", p_changes: [{ assignment: (await fee(r5)).id, action: "amount", amount: 9000 }] });
  d = await dues(r5);
  check("three months paid ahead: the difference is charged for each of them, then 9000", !m.error && same(await owed(r5), diff + 3000 + 3000 + 9000), `${m.error?.message ?? ""} ${await owed(r5)}`);
  check("no payment was changed", (await rows("payments", { resident_id: r5 })).length === 1 && Number((await rows("payments", { resident_id: r5 }))[0].amount) === 18000);
  const r6 = await make("Wasim Big Credit", "north AC1 F", { rent: 9000, pay: 27000, terms: 3 });
  m = await move(c, r6, north, "north 101 E", { p_timing: "now", p_changes: [{ assignment: (await fee(r6)).id, action: "amount", amount: 2000 }] });
  const back = Number(m.data?.fees[0].credit);
  const billed = (await dues(r6)).reduce((s, x) => s + Number(x.amount) + Number(x.adjustment), 0);
  check("a credit larger than one month is spread over several months, nothing is lost", !m.error && m.data.left_over === 0 && back > 14000 && (await dues(r6)).filter((x) => Number(x.amount) === 2000).length > 7 && same(billed - 27000, await owed(r6)), `${m.error?.message ?? ""} ${back}`);

  }

  if (part === "2") {
  let m, d;
  console.log("--- another building of the same organization");
  const r7 = await make("Yash Building", "north 101 F", { pay: 2000 });
  await admin.from("resident_logins").insert({ profile_id: person.id, organization_id: org, building_id: north, resident_id: r7 });
  const a7 = await fee(r7);
  check("a manager of only one building cannot move someone to the other", says(await move(cA, r7, south, "south 101 A"), /Not allowed/));
  check("staff without permission cannot move anyone", says(await move(cV, r7, north, "north 101 A"), /Not allowed/));
  check("not to a building of another organization", says(await move(c, r7, alien, "alien 101 A"), /not found/i));
  check("the bed must be in the chosen building", says(await move(c, r7, south, "north 101 A"), /not in this building/));
  check("a bed is needed", says(await move(c, r7, south, null), /Choose the new bed/));
  check("the building cannot be edited directly", Boolean((await c.from("residents").update({ building_id: south }).eq("id", r7)).error));
  const plan = (await c.from("fee_plans").insert({ organization_id: org, building_id: south, name: "South AC", service: "stay", amount: 8000, cycle_mode: "every", cycle_unit: "month", cycle_every: 1 }).select("id").single()).data.id;
  const northPlan = (await c.from("fee_plans").insert({ organization_id: org, building_id: north, name: "North only", service: "stay", amount: 5000, cycle_mode: "every", cycle_unit: "month", cycle_every: 1 }).select("id").single()).data.id;
  check("a plan of the old building is refused", says(await move(c, r7, south, "south AC1 A", { p_changes: [{ assignment: a7.id, action: "plan", plan: northPlan }] }), /not available in this building/));
  m = await move(c, r7, south, "south AC1 A", { p_changes: [{ assignment: a7.id, action: "plan", plan }], p_note: "Closer to work" });
  check("moved to the other building with its fee plan", !m.error, m.error?.message);
  const after = (await rows("residents", { id: r7 }))[0];
  d = await dues(r7);
  check("same person, same code, new building", after.building_id === south && (await rows("residents", { organization_id: org, full_name: "Yash Building" })).length === 1);
  check("old due and payment stay with North, the new due is in South", d[0].building_id === north && d[1].building_id === south && Number(d[1].amount) === 8000 && (await rows("payments", { resident_id: r7 }))[0].building_id === north);
  check("the login moved along", (await rows("resident_logins", { resident_id: r7 }))[0].building_id === south);
  const cR = await signIn(person);
  const portal = await cR.rpc("my_portal");
  check("the resident still sees every due in the portal", !portal.error && (!portal.data.dues || portal.data.dues.length === 2), portal.error?.message);

  const list = async (cl) => (await cl.from("residents").select("id").eq("organization_id", org).eq("id", r7)).data.length;
  check("the South manager sees them now, the North manager no longer", (await list(cB)) === 1 && (await list(cA)) === 0);
  const seen = (await cB.from("resident_balances").select("*").eq("resident_id", r7).single()).data;
  check("the South manager sees the full balance and the deposit", same(Number(seen.outstanding), 12000) && Number(seen.deposit_balance) === 5000, JSON.stringify(seen));
  const pay = await cB.rpc("record_payment", { p_resident: r7, p_amount: 4000, p_method: "cash", p_reference: "", p_paid_on: today, p_note: "", p_idempotency: crypto.randomUUID() });
  check("South can collect what was owed to North", !pay.error && (await owed(r7)) === 8000, pay.error?.message);
  const northDue = (await cA.from("due_balances").select("*").eq("resident_id", r7)).data;
  check("North sees its due as paid", northDue.length === 1 && Number(northDue[0].outstanding) === 0, JSON.stringify(northDue));
  check("North still knows who the old payment was from", (await cA.rpc("moved_resident_names", { p_org: org })).data.some((x) => x.id === r7 && x.full_name === "Yash Building"));
  check("another organization learns nothing", (await cX.rpc("moved_resident_names", { p_org: org })).data.length === 0);
  const profit = (await c.rpc("profit_by_building", { p_org: org, p_from: start, p_to: today })).data;
  check("each building keeps the money it collected", Number(profit.find((p) => p.building_id === south).collected) === 4000);
  const wrong = async (table, row) => { const r = await admin.from(table).insert({ organization_id: org, building_id: north, resident_id: r7, ...row }); return Boolean(r.error) && /different building/.test(r.error.message); };
  check("nothing new can be put in the building they left", (await wrong("payments", { amount: 1, method: "cash", paid_on: today, receipt_no: "X-1" })) && (await wrong("deposit_transactions", { kind: "received", amount: 1, txn_date: today }))
    && (await wrong("resident_bed_change_requests", { reason: "x" })) && (await wrong("stays", { bed_id: beds["north 101 A"], start_date: today })));
  check("a complaint for the old building cannot name them", Boolean((await c.rpc("create_complaint", { p_building: north, p_title: "Test", p_description: "", p_category: "other", p_priority: "normal", p_resident: r7 })).error));
  check("both managers are told", (await rows("notifications", { recipient: mgrB.id, kind: "move" })).length === 1 && (await rows("notifications", { recipient: mgrA.id, kind: "move" })).length === 1);
  const bill = await cA.rpc("split_utility_bill", { p_building: north, p_room: null, p_kind: "electricity", p_label: "Power", p_total: 700, p_start: start, p_end: add(today, -1), p_due_on: today, p_mode: "by_days" });
  check("a later electricity bill of North still reaches them, booked in North", !bill.error && (await rows("fee_dues", { resident_id: r7, label: "Power" }))[0]?.building_id === north, bill.error?.message);
  m = await move(c, r7, north, "north 101 F", { p_on: today });
  check("a second move on the same day corrects the first (no empty stay left)", !m.error && (await stays(r7)).length === 2 && (await rows("residents", { id: r7 }))[0].building_id === north, m.error?.message);

  const outAfter = await c.rpc("check_out", { p_resident: r7, p_date: add(today, 1), p_waive_remaining: true, p_reason: "end of test" });
  check("someone who moved between buildings can check out", !outAfter.error && (await owed(r7)) === 0, outAfter.error?.message);
  }

  if (part === "3") {
  let m, d;
  console.log("--- without a bed, other rhythm, stopping a fee");
  if (noStay) {
    const r8 = await make("Zoya Mess", null, { type: noStay, rent: 3000 });
    m = await move(c, r8, south, null);
    check("someone without a bed can change building", !m.error && (await rows("residents", { id: r8 }))[0].building_id === south && (await fee(r8)).building_id === south, m.error?.message);
  }
  const weekly = (await c.from("fee_plans").insert({ organization_id: org, name: "Weekly", service: "stay", amount: 1500, cycle_mode: "every", cycle_unit: "week", cycle_every: 1 }).select("id").single()).data.id;
  const r9 = await make("Anil Weekly", "north 101 A", { pay: 6000 });
  m = await c.rpc("change_resident_fee", { p_assignment: (await fee(r9)).id, p_change: { action: "plan", plan: weekly }, p_timing: "now" });
  const unused = round((6000 * left) / days);
  check("monthly to weekly: a new weekly fee starts today, unused days are given back", !m.error && (await fee(r9)).cycle_unit === "week" && (await fee(r9)).start_date === today && same(Number(m.data.fees[0].credit), unused), `${m.error?.message ?? ""} ${JSON.stringify(m.data)}`);
  const r10 = await make("Bina Stop", "south 101 B", { building: south, pay: 6000 });
  m = await c.rpc("change_resident_fee", { p_assignment: (await fee(r10)).id, p_change: { action: "stop" }, p_timing: "now" });
  check("stopping the only fee reports the money that must be given back by hand", !m.error && same(Number(m.data.left_over), unused) && !(await fee(r10)), m.error?.message);

  console.log("--- a rent change for a later month");
  const r11 = await make("Chitra Later", "south 101 C", { building: south });
  const first = (await dues(r11))[0];
  m = await c.rpc("change_resident_fee", { p_assignment: (await fee(r11)).id, p_change: { action: "amount", amount: 6500 }, p_on: add(first.period_end, 40) });
  d = await dues(r11);
  check("the months before it are billed at the old rent", !m.error && d.map((x) => Number(x.amount)).join() === "6000,6000,6000,6500", `${m.error?.message ?? ""} ${d.map((x) => x.amount)}`);
  check("the same amount again is refused", says(await c.rpc("change_resident_fee", { p_assignment: (await fee(r11)).id, p_change: { action: "amount", amount: 6500 } }), /already/));
  check("0 and three decimals are refused", says(await c.rpc("change_resident_fee", { p_assignment: (await fee(r11)).id, p_change: { action: "amount", amount: 0 } }), /above 0/) && says(await c.rpc("change_resident_fee", { p_assignment: (await fee(r11)).id, p_change: { action: "amount", amount: 1.234 } }), /decimals/));

  console.log("--- planned moves");
  const r12 = await make("Dev Planned", "south 101 D", { building: south });
  const r13 = await make("Esha Waits", "south 101 E", { building: south });
  const when = add(today, 5);
  m = await move(c, r12, north, "north AC1 F", { p_on: when, p_timing: "now", p_changes: [{ assignment: (await fee(r12)).id, action: "amount", amount: 9000 }] });
  check("a move to another building can be planned with its rent", !m.error && m.data.when === "planned" && (await rows("residents", { id: r12 }))[0].building_id === south && Number((await fee(r12)).amount) === 6000, m.error?.message);
  check("the bed is held: nobody else can take it", says(await move(c, r13, north, "north AC1 F"), /reserved/));
  m = await move(c, r13, south, "south 101 D", { p_on: when });
  check("the bed they leave can be planned for the next person", !m.error, m.error?.message);
  check("the fee cannot be changed behind the plan's back", says(await c.rpc("change_resident_fee", { p_assignment: (await fee(r12)).id, p_change: { action: "amount", amount: 7000 } }), /planned move/));
  check("a second plan is refused", says(await move(c, r12, south, "south 101 F"), /already planned/));
  // the day arrives (dates moved back; the waiting person is tried first on purpose)
  await admin.from("bed_reservations").update({ from_date: today, hold_until: today }).eq("resident_id", r12);
  await admin.from("bed_reservations").update({ from_date: add(today, -1), hold_until: today }).eq("resident_id", r13);
  const ran = await admin.rpc("apply_due_moves");
  const now12 = (await rows("residents", { id: r12 }))[0];
  check("the daily job moves both, whichever is tried first", !ran.error && now12.building_id === north && (await stays(r13)).at(-1).bed_id === beds["south 101 D"], ran.error?.message);
  check("the planned rent change happened on that day", Number((await fee(r12)).amount) === 9000 && same(await owed(r12), 6000 + diff + 9000), String(await owed(r12)));
  const r14 = await make("Farah Cancel", "south 101 F", { building: south });
  await move(c, r14, north, "north 101 B", { p_on: when });
  const held = (await rows("bed_reservations", { resident_id: r14, status: "active" }))[0];
  const cancelled = await c.rpc("cancel_reservation", { p_id: held.id, p_reason: "Changed their mind" });
  check("a planned move can be cancelled", !cancelled.error && (await rows("bed_reservations", { id: held.id }))[0].status === "cancelled", cancelled.error?.message);
  await c.rpc("give_notice", { p_resident: r14, p_leave_on: add(today, 3), p_note: "" });
  check("no move after the leaving date", says(await move(c, r14, north, "north 101 B", { p_on: when }), /leaving on/));

  console.log("--- swapping two beds");
  const [s13, s14] = [(await stays(r13)).at(-1).bed_id, (await stays(r14)).at(-1).bed_id];
  await admin.from("residents").update({ planned_leave_on: null, notice_on: null }).eq("id", r14);
  const swap = await c.rpc("swap_beds", { p_a: r13, p_b: r14 });
  check("two residents change places in one step", !swap.error && (await stays(r13)).at(-1).bed_id === s14 && (await stays(r14)).at(-1).bed_id === s13, swap.error?.message);
  check("not between two buildings, not with yourself", says(await c.rpc("swap_beds", { p_a: r13, p_b: r12 }), /same building/) && says(await c.rpc("swap_beds", { p_a: r13, p_b: r13 }), /different/));

  console.log("--- two people at the same moment");
  const [q1, q2] = await Promise.all([make("Gita Race", "south AC1 B", { building: south }), make("Hari Race", "south AC1 C", { building: south })]);
  const race = await Promise.all([move(c, q1, north, "north 101 C"), move(c, q2, north, "north 101 C")]);
  check("only one of two gets the same bed, the other keeps everything", race.filter((x) => !x.error).length === 1 && (await stays(race[0].error ? q1 : q2)).length === 1 && (await rows("residents", { id: race[0].error ? q1 : q2 }))[0].building_id === south);
  }
  const twice = await billedTwice();
  const known = part === "3" ? twice.filter((x) => !x.startsWith("Anil Weekly")) : twice;   // his monthly period was partly given back when the weekly fee began
  check("no period is billed twice for anyone", known.length === 0, known.join(", "));
  await finish();
} catch (e) { await finish(e); }
