// Booking work against the REAL test project. Three independent parts, each on its own temporary organization that is
// removed at the end, run at the same time:
//   1  add a resident with bed + rent + deposit + payment in one step (advance payments, all-or-nothing)
//   2  bed reservations for future joiners
//   3  staying longer: same bed, another bed (now or later), rent change, requests from the resident
//   npm run verify:booking            all parts
//   npm run verify:booking -- 2       only part 2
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

const { admin, check, finish, makeOrg, makeUser, addMember, signIn, tag } = await import("./lib/harness.mjs");
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const today = day(0);

try {
  const [org, orgB, owner, staff, ownerB] = await Promise.all([makeOrg(`book${part}`), makeOrg(`other${part}`), makeUser(`owner${part}`), makeUser(`staff${part}`), makeUser(`ownerb${part}`)]);
  const slug = `${tag}-book${part}`.toLowerCase();
  await Promise.all([addMember(org, owner, "Owner"), addMember(org, staff, "Staff"), addMember(orgB, ownerB, "Owner")]);
  const [c, cStaff, cB] = await Promise.all([signIn(owner), signIn(staff), signIn(ownerB)]);
  const rows = async (table, filter) => (await admin.from(table).select("*").match(filter)).data ?? [];
  const { data: types } = await c.from("resident_types").select("id, includes_stay").eq("organization_id", org);
  const stayType = types.find((t) => t.includes_stay).id;
  const layout = { floors: [{ label: "G", rooms: [{ label: "1", beds: ["A", "B", "C", "D"] }, { label: "2", beds: ["A", "B"] }] }] };
  const building = (await c.rpc("create_building_with_layout", { p_org: org, p_name: "Main", p_code: "", p_address: "", p_layout: layout })).data;
  const bedList = async () => (await admin.from("bed_directory").select("bed_id, room_label, bed_label, resident_id").eq("building_id", building).order("room_label").order("bed_label")).data;
  const person = (name, extra = {}) => ({ resident_type_id: stayType, full_name: name, phone: "9876543210", join_date: today, ...extra });
  const dueTotal = async (rid) => ((await rows("fee_dues", { resident_id: rid })).reduce((s, d) => s + Number(d.amount), 0));
  const paid = async (rid) => ((await rows("payments", { resident_id: rid })).filter((p) => !p.reversed_at).reduce((s, p) => s + Number(p.amount), 0));
  const outstanding = async (rid) => (await Promise.all((await rows("fee_dues", { resident_id: rid })).map((d) => admin.rpc("_due_outstanding", { p_due: d.id })))).reduce((s, x) => s + Number(x.data), 0);

  if (part === "1") {
  console.log("--- part 1: add a resident with rent, deposit and payment in one step");
  const beds = await bedList();
  const key1 = crypto.randomUUID();
  const full = await c.rpc("add_resident_full", {
    p_building: building, p_resident: person("Asha Full", { stay_until: day(330) }), p_bed: beds[0].bed_id,
    p_fee: { label: "Rent", amount: 6000, terms: 3, cycle: "every", cycle_unit: "month", cycle_every: 1 },
    p_deposit: { amount: 12000, method: "cash", reference: "", date: today, note: "" },
    p_payment: { amount: 6000, method: "upi", reference: "UPI1", paid_on: today, note: "", idempotency: key1 },
  });
  check("resident, bed, rent, deposit and payment are saved together", !full.error && !!full.data, full.error?.message);
  const rid = full.data;
  check("the resident is in the chosen bed", (await rows("stays", { resident_id: rid })).length === 1 && (await bedList()).find((b) => b.bed_id === beds[0].bed_id).resident_id === rid);
  check("rent created 3 monthly dues of 6000", (await rows("fee_dues", { resident_id: rid })).length === 3 && (await dueTotal(rid)) === 18000);
  check("the deposit is recorded as held", (await rows("deposit_transactions", { resident_id: rid })).some((d) => d.kind === "received" && Number(d.amount) === 12000));
  check("the first month is paid, the rest still owed", (await paid(rid)) === 6000 && (await outstanding(rid)) === 12000, String(await outstanding(rid)));
  check("the stay period end is saved", (await rows("residents", { id: rid }))[0].stay_until === day(330));
  const again = await c.rpc("add_resident_full", {
    p_building: building, p_resident: person("Asha Full"), p_bed: beds[1].bed_id, p_fee: null, p_deposit: null,
    p_payment: { amount: 6000, method: "upi", reference: "UPI1", paid_on: today, note: "", idempotency: key1 },
  });
  check("a double click returns the same resident instead of adding another", !again.error && again.data === rid && (await rows("residents", { organization_id: org })).length === 1, again.error?.message);

  // advance payment: pay 4 months up front while only 2 dues exist; the rest waits as credit
  const adv = await c.rpc("add_resident_full", {
    p_building: building, p_resident: person("Ben Advance"), p_bed: beds[1].bed_id,
    p_fee: { label: "Rent", amount: 5000, terms: 2, cycle: "every", cycle_unit: "month", cycle_every: 1 }, p_deposit: null,
    p_payment: { amount: 20000, method: "cash", reference: "", paid_on: today, note: "4 months in advance", idempotency: crypto.randomUUID() },
  });
  check("an advance payment larger than the dues is accepted", !adv.error, adv.error?.message);
  check("it clears the dues that exist", (await outstanding(adv.data)) === 0, String(await outstanding(adv.data)));
  const extra = await rows("fee_dues", { resident_id: adv.data });
  check("the remaining credit is kept (paid 20000, dues 10000)", (await paid(adv.data)) === 20000 && extra.length === 2);
  await c.rpc("renew_assignment", { p_assignment: (await rows("resident_fee_assignments", { resident_id: adv.data }))[0].id, p_terms: 2 });
  check("when more months are added, the credit pays them automatically", (await outstanding(adv.data)) === 0 && (await rows("fee_dues", { resident_id: adv.data })).length === 4);

  // payment only (no fee yet): kept as credit
  const only = await c.rpc("add_resident_full", { p_building: building, p_resident: person("Cara PayOnly"), p_bed: null, p_fee: null, p_deposit: null,
    p_payment: { amount: 3000, method: "cash", reference: "", paid_on: today, note: "token", idempotency: crypto.randomUUID() } });
  check("a payment with no fee yet is kept as credit", !only.error && (await paid(only.data)) === 3000);
  check("deposit and rent are optional: a bare resident works", !(await c.rpc("add_resident_full", { p_building: building, p_resident: person("Dan Bare") })).error);

  console.log("--- part 1: all or nothing");
  const before = (await rows("residents", { organization_id: org })).length;
  const badPay = await c.rpc("add_resident_full", { p_building: building, p_resident: person("Eve Broken"), p_bed: beds[2].bed_id,
    p_fee: { label: "Rent", amount: 5000, terms: 1, cycle: "every", cycle_unit: "month", cycle_every: 1 }, p_deposit: { amount: 1000, method: "cash" },
    p_payment: { amount: -5, method: "cash", paid_on: today, idempotency: crypto.randomUUID() } });
  check("a bad payment amount is refused", badPay.error?.code === "23514", badPay.error?.message);
  check("...and nothing else was saved (no resident, bed, fee or deposit left behind)",
    (await rows("residents", { organization_id: org })).length === before && (await bedList()).find((b) => b.bed_id === beds[2].bed_id).resident_id === null
    && (await rows("resident_fee_assignments", { organization_id: org })).filter((a) => a.label === "Rent").length === 2
    && (await rows("deposit_transactions", { organization_id: org })).length === 1);
  const takenBed = await c.rpc("add_resident_full", { p_building: building, p_resident: person("Fay Taken"), p_bed: beds[0].bed_id });
  check("a bed that is already taken is refused", !!takenBed.error && (await rows("residents", { organization_id: org })).length === before, takenBed.error?.message);
  const future = await c.rpc("add_resident_full", { p_building: building, p_resident: person("Gus Future", { join_date: day(5) }) });
  check("a joining date in the future is refused (reserve a bed instead)", future.error?.code === "23514" && /reserve/.test(future.error.message), future.error?.message);
  const badEnd = await c.rpc("add_resident_full", { p_building: building, p_resident: person("Hal BadEnd", { stay_until: day(-3) }) });
  check("a stay period that ends before the joining date is refused", badEnd.error?.code === "23514");
  const noPerm = await cStaff.rpc("add_resident_full", { p_building: building, p_resident: person("Ivy Staff") });
  check("a user without permission cannot add residents", noPerm.error?.code === "42501", noPerm.error?.code);
  const foreign = await cB.rpc("add_resident_full", { p_building: building, p_resident: person("Jay Foreign") });
  check("another organization cannot add into this building", foreign.error?.code === "42501", foreign.error?.code);
  const noFeePerm = await c.rpc("add_resident_full", { p_building: building, p_resident: person("Kim NoName"), p_fee: { label: "", amount: null } });
  check("a rent with no name or amount is refused and saves nothing", !!noFeePerm.error && (await rows("residents", { organization_id: org })).filter((r) => r.full_name === "Kim NoName").length === 0, noFeePerm.error?.message);
  }

  if (part === "2") {
  const setup = await bedList();
  const rid = (await c.rpc("add_resident_full", { p_building: building, p_resident: person("Asha Full"), p_bed: setup[0].bed_id })).data;
  await c.rpc("add_resident_full", { p_building: building, p_resident: person("Ben Advance"), p_bed: setup[1].bed_id });
  console.log("--- part 2: reserving beds");
  const bs = await bedList();                       // [1A taken by Asha, 1B taken by Ben, 1C, 1D, 2A, 2B]
  const [b1A, , b1C, b1D, b2A, b2B] = bs.map((b) => b.bed_id);
  const reserve = (cl, over = {}) => cl.rpc("create_reservation", { p_building: building, p_bed: b1C, p_name: "Rita Future", p_phone: null, p_from: day(10), p_to: null, p_hold_days: 2, p_note: null, p_token: 0, p_token_method: null, p_token_on: null, p_enquiry: null, ...over });
  const free = async (from, to = null) => ((await c.rpc("bed_availability", { p_building: building, p_from: from, p_to: to })).data ?? []).map((b) => b.bed_id);
  const res = (id) => rows("bed_reservations", { id }).then((r) => r[0]);

  const rv1 = await reserve(c, { p_phone: "9000000001" });
  check("a free bed can be reserved for a future date", !rv1.error, rv1.error?.message);
  check("the bed still shows as empty now (a reservation is not a stay)", (await bedList()).find((b) => b.bed_id === b1C).resident_id === null);
  check("it is no longer offered for an open-ended stay from today", !(await free(today)).includes(b1C));
  check("it is offered for a short stay that ends before the reservation", (await free(today, day(10))).includes(b1C));
  const clash = await reserve(c, { p_name: "Someone Else", p_from: day(20) });
  check("the same bed cannot be reserved twice for overlapping dates (says who has it)", clash.error?.code === "23514" && /Rita Future/.test(clash.error.message), clash.error?.message);
  const dupPhone = await reserve(c, { p_bed: b1D, p_name: "Rita Again", p_phone: "9000000001" });
  check("one phone number cannot hold two beds for the same dates", dupPhone.error?.code === "23514", dupPhone.error?.message);
  const short1 = await reserve(c, { p_bed: b1D, p_name: "Short Stay", p_from: day(5), p_to: day(20) });
  const after = await reserve(c, { p_bed: b1D, p_name: "Next Person", p_from: day(20) });
  check("back-to-back bookings on one bed work (one ends the day the next begins)", !short1.error && !after.error, after.error?.message ?? short1.error?.message);

  console.log("--- part 2: beds someone is sleeping in");
  const occ = await reserve(c, { p_bed: b1A, p_name: "Wants Asha Bed", p_from: day(30) });
  check("a bed with a resident and no leaving date is refused, with what to do", occ.error?.code === "23514" && /no leaving date/.test(occ.error.message), occ.error?.message);
  await c.rpc("give_notice", { p_resident: rid, p_leave_on: day(15), p_note: null });
  const tooEarly = await reserve(c, { p_bed: b1A, p_name: "Too Early", p_from: day(10) });
  check("once they gave notice, a date before they leave is refused (says until when)", tooEarly.error?.code === "23514" && /occupied until/.test(tooEarly.error.message), tooEarly.error?.message);
  const okAfter = await reserve(c, { p_bed: b1A, p_name: "After Asha", p_from: day(15) });
  check("from the day they leave, the bed can be reserved", !okAfter.error, okAfter.error?.message);
  const cn = await c.rpc("cancel_notice", { p_resident: rid });
  check("their notice can no longer be cancelled: the bed is promised to someone", cn.error?.code === "23514" && /After Asha/.test(cn.error.message), cn.error?.message);
  check("nor postponed past that day", (await c.rpc("give_notice", { p_resident: rid, p_leave_on: day(25), p_note: null })).error?.code === "23514");
  check("leaving earlier is fine", !(await c.rpc("give_notice", { p_resident: rid, p_leave_on: day(12), p_note: null })).error);

  console.log("--- part 2: a reserved bed stays reserved");
  const dana = (await c.rpc("add_resident_full", { p_building: building, p_resident: person("Dana NoBed") })).data;
  const ci = await c.rpc("check_in", { p_resident: dana, p_bed: b1C, p_start: today });
  check("nobody else can be checked into a reserved bed", ci.error?.code === "23514" && /reserved for Rita/.test(ci.error.message), ci.error?.message);
  await c.rpc("check_in", { p_resident: dana, p_bed: b2A, p_start: day(-3) });
  const mv = await c.rpc("transfer_bed", { p_resident: dana, p_new_bed: b1C, p_date: today });
  check("nobody can be moved into a reserved bed either", mv.error?.code === "23514" && /reserved/.test(mv.error.message), mv.error?.message);
  const maint = await c.from("beds").update({ status: "maintenance" }).eq("id", b1C).select("id");
  check("a reserved bed cannot be put under maintenance", maint.error?.code === "23514" && /reserved/.test(maint.error.message), maint.error?.message);
  const arch = await c.rpc("archive_building", { p_building: building });
  check("a building with reservations (or residents) cannot be archived", arch.error?.code === "23514", arch.error?.message);

  console.log("--- part 2: rules and permissions");
  const lateStart = await c.rpc("check_in", { p_resident: (await c.rpc("add_resident_full", { p_building: building, p_resident: person("Early Bird") })).data, p_bed: b2B, p_start: day(6) });
  check("a stay cannot start in the future (reserve instead)", lateStart.error?.code === "23514", lateStart.error?.message);
  const past = await reserve(c, { p_bed: b2B, p_from: day(-1) });
  check("an arrival date in the past is refused", past.error?.code === "23514", past.error?.message);
  check("staff without permission cannot reserve", (await reserve(cStaff, { p_bed: b2B })).error?.code === "42501");
  check("another organization cannot reserve here", (await reserve(cB, { p_bed: b2B })).error?.code === "42501");
  check("another organization cannot read reservations", ((await cB.from("bed_reservations").select("id")).data ?? []).length === 0);
  const noMethod = await reserve(c, { p_bed: b2B, p_token: 1000 });
  check("a token needs how it was paid", noMethod.error?.code === "23514", noMethod.error?.message);
  const race = await Promise.all(["Race One", "Race Two", "Race Three"].map((n) => reserve(c, { p_bed: b2B, p_name: n, p_from: day(3) })));
  check("three people booking one bed at the same moment: exactly one succeeds", race.filter((r) => !r.error).length === 1, race.map((r) => r.error?.message ?? "ok").join(" | ").slice(0, 200));
  const raceId = race.find((r) => !r.error).data;

  console.log("--- part 2: change, cancel, token");
  const ch = await c.rpc("change_reservation", { p_id: raceId, p_bed: b2B, p_name: "Race Winner", p_phone: "9000000009", p_from: day(4), p_to: day(60), p_hold_until: day(6), p_note: "Arrives by train" });
  check("a reservation can be changed", !ch.error && (await res(raceId)).from_date === day(4) && (await res(raceId)).person_name === "Race Winner", ch.error?.message);
  const chClash = await c.rpc("change_reservation", { p_id: raceId, p_bed: b1C, p_name: "Race Winner", p_phone: null, p_from: day(12), p_to: null, p_hold_until: day(13), p_note: null });
  check("changing it onto a reserved bed is refused", chClash.error?.code === "23514", chClash.error?.message);
  await c.rpc("cancel_reservation", { p_id: raceId, p_reason: "Changed their mind", p_token_action: null });
  check("a cancelled reservation frees the bed", (await free(day(4), day(60))).includes(b2B));
  const tok = (await reserve(c, { p_bed: b2B, p_name: "Token Person", p_phone: "9000000010", p_token: 2000, p_token_method: "upi" })).data;
  const cxNo = await c.rpc("cancel_reservation", { p_id: tok, p_reason: "Not coming", p_token_action: null });
  check("cancelling with a held token asks what happened to the money", cxNo.error?.code === "23514" && /token/.test(cxNo.error.message), cxNo.error?.message);
  check("cancelling twice is refused", !(await c.rpc("cancel_reservation", { p_id: tok, p_reason: "Not coming", p_token_action: "refunded" })).error && (await res(tok)).token_state === "refunded"
    && (await c.rpc("cancel_reservation", { p_id: tok, p_reason: "x", p_token_action: null })).error?.code === "23514");

  console.log("--- part 2: arrival (turning a reservation into a resident)");
  const enq = (await c.rpc("create_enquiry", { p_org: org, p_building: building, p_name: "Neel Enquiry", p_phone: "9000000011", p_source: "walk_in", p_expected_join_on: null, p_follow_up_on: null, p_budget: null, p_notes: null })).data;
  const arr = (await reserve(c, { p_bed: b2B, p_name: "Neel Enquiry", p_phone: "9000000011", p_from: today, p_token: 1500, p_token_method: "cash", p_enquiry: enq })).data;
  check("reserving from an enquiry marks it booked", (await rows("enquiries", { id: enq }))[0].status === "booked");
  const wrongBed = await c.rpc("add_resident_full", { p_building: building, p_resident: person("Neel Enquiry"), p_bed: b1D, p_reservation: arr });
  check("the reserved person must use the reserved bed (change the reservation to use another)", wrongBed.error?.code === "23514", wrongBed.error?.message);
  const conv = await c.rpc("add_resident_full", { p_building: building, p_resident: person("Neel Enquiry"), p_reservation: arr,
    p_fee: { label: "Rent", amount: 5000, terms: 1, cycle: "every", cycle_unit: "month", cycle_every: 1 } });
  check("arrival creates the resident in the reserved bed", !conv.error && (await rows("stays", { resident_id: conv.data })).some((s) => s.bed_id === b2B && s.end_date === null), conv.error?.message);
  const rvA = await res(arr);
  check("the reservation is marked arrived and linked", rvA.status === "converted" && rvA.resident_id === conv.data);
  check("the token became the first payment and reduced the rent", rvA.token_state === "applied" && (await paid(conv.data)) === 1500 && (await outstanding(conv.data)) === 3500, `${await paid(conv.data)} / ${await outstanding(conv.data)}`);
  check("the enquiry is marked joined", (await rows("enquiries", { id: enq }))[0].status === "joined");
  const conv2 = await c.rpc("add_resident_full", { p_building: building, p_resident: person("Neel Enquiry"), p_reservation: arr });
  check("clicking twice returns the same resident (token not counted twice)", conv2.data === conv.data && (await paid(conv.data)) === 1500, conv2.error?.message);

  console.log("--- part 2: nobody arrived");
  const noShow = (await reserve(c, { p_bed: b1D, p_name: "No Show", p_phone: "9000000012", p_from: day(60), p_token: 500, p_token_method: "cash" }));
  check("(setup) reservation for the no-show", noShow.error?.code === "23514", noShow.error?.message);
  const nsBuilding = (await c.rpc("create_building_with_layout", { p_org: org, p_name: "Annex", p_code: "", p_address: "", p_layout: layout })).data;
  const nsBed = (await admin.from("bed_directory").select("bed_id").eq("building_id", nsBuilding).limit(1)).data[0].bed_id;
  const ns = (await c.rpc("create_reservation", { p_building: nsBuilding, p_bed: nsBed, p_name: "No Show", p_phone: "9000000012", p_from: today, p_to: null, p_hold_days: 0, p_note: null, p_token: 500, p_token_method: "cash", p_token_on: null, p_enquiry: null })).data;
  await admin.from("bed_reservations").update({ from_date: day(-4), hold_until: day(-2) }).eq("id", ns);
  const expired = await admin.rpc("process_reservations");
  check("the daily job expires a reservation nobody claimed", !expired.error && (await res(ns)).status === "expired", expired.error?.message);
  check("...the bed is free again", ((await c.rpc("bed_availability", { p_building: nsBuilding, p_from: today, p_to: null })).data ?? []).some((b) => b.bed_id === nsBed));
  check("...the managers were told, with the token still to settle", (await rows("notifications", { organization_id: org })).some((n) => /No Show/.test(n.title) && /500/.test(n.body)));
  check("...and the token can be settled afterwards", !(await c.rpc("resolve_reservation_token", { p_id: ns, p_action: "forfeited" })).error && (await res(ns)).token_state === "forfeited");
  check("an expired reservation cannot be turned into a resident", (await c.rpc("add_resident_full", { p_building: nsBuilding, p_resident: person("No Show"), p_reservation: ns })).error?.code === "23514");
  }

  if (part === "3") {
  console.log("--- part 3: staying longer in the same bed");
  const [bA, bB, bC, bD, bE, bF] = (await bedList()).map((b) => b.bed_id);
  const add = async (name, bed, over = {}, fee = null) => { const x = await c.rpc("add_resident_full", { p_building: building, p_resident: person(name, over), p_bed: bed, p_fee: fee }); if (x.error) throw new Error(`${name}: ${x.error.message}`); return x.data; };
  const renew = (cl, id, over = {}) => cl.rpc("renew_stay", { p_resident: id, p_until: day(200), p_new_bed: null, p_move_on: null, p_assignment: null, p_rent: null, p_rent_from: null, p_extend_dues: false, p_note: null, ...over });
  const resident = (id) => rows("residents", { id }).then((r) => r[0]);
  const inBed = async (id) => (await rows("stays", { resident_id: id })).find((s) => s.end_date === null)?.bed_id ?? null;
  const reserveBed = (bed, name, from) => c.rpc("create_reservation", { p_building: building, p_bed: bed, p_name: name, p_phone: null, p_from: from });
  const monthly = (amount, terms) => ({ label: "Rent", amount, terms, cycle: "every", cycle_unit: "month", cycle_every: 1 });

  const ana = await add("Ana", bA, { join_date: day(-100), stay_until: day(20) });
  await c.rpc("give_notice", { p_resident: ana, p_leave_on: day(20), p_note: null });
  const r1 = await renew(c, ana);
  let row = await resident(ana);
  check("a stay can be extended in the same bed, and the notice is cleared", !r1.error && row.stay_until === day(200) && row.planned_leave_on === null && (await inBed(ana)) === bA, r1.error?.message);
  check("the renewal is kept as a record", (await rows("stay_renewals", { resident_id: ana })).some((q) => q.status === "approved" && q.old_until === day(20) && q.new_until === day(200)));
  check("it can also run with no end date", !(await renew(c, ana, { p_until: null })).error && (await resident(ana)).stay_until === null);
  check("an end date in the past is refused", (await renew(c, ana, { p_until: day(-1) })).error?.code === "23514");
  check("staff and other organizations cannot renew", (await renew(cStaff, ana)).error?.code === "42501" && (await renew(cB, ana)).error?.code === "42501");

  console.log("--- part 3: the bed is promised to the next person");
  await c.rpc("give_notice", { p_resident: ana, p_leave_on: day(10), p_note: null });
  check("(setup) next person reserves the bed", !(await reserveBed(bA, "Next Nita", day(15))).error);
  const tooLong = await renew(c, ana, { p_until: day(40) });
  check("staying past the next person's arrival is refused, saying who and when", tooLong.error?.code === "23514" && /Next Nita/.test(tooLong.error.message), tooLong.error?.message);
  const few = await renew(c, ana, { p_until: day(14) });
  row = await resident(ana);
  check("a few more days before they arrive is allowed, and the leaving date follows", !few.error && row.stay_until === day(14) && row.planned_leave_on === day(14), few.error?.message);

  console.log("--- part 3: another bed");
  const lateMove = await renew(c, ana, { p_new_bed: bB, p_move_on: day(18) });
  check("moving out after the next person arrives is refused", lateMove.error?.code === "23514", lateMove.error?.message);
  const sched = await renew(c, ana, { p_new_bed: bB, p_move_on: day(15) });
  check("a move to another bed can be scheduled for a later date", !sched.error && sched.data.moved === "scheduled", sched.error?.message);
  check("until then they stay in the old bed and the new one is held", (await inBed(ana)) === bA && (await reserveBed(bB, "Too Late", day(30))).error?.code === "23514");
  const move = (await rows("bed_reservations", { resident_id: ana })).find((m) => m.status === "active");
  const cxMove = await c.rpc("cancel_reservation", { p_id: move.id, p_reason: "Changed plan" });
  check("the move cannot be cancelled while the old bed is promised to someone", cxMove.error?.code === "23514" && /Next Nita/.test(cxMove.error.message), cxMove.error?.message);
  check("a second move cannot be scheduled on top", (await renew(c, ana, { p_new_bed: bC, p_move_on: day(5) })).error?.code === "23514");
  await admin.from("bed_reservations").update({ from_date: today, hold_until: today }).eq("id", move.id);
  const job = await admin.rpc("apply_due_moves");
  check("on the day, the daily job moves them", !job.error && (await inBed(ana)) === bB && (await rows("bed_reservations", { id: move.id }))[0].status === "converted", job.error?.message);
  check("their stay history shows both beds", (await rows("stays", { resident_id: ana })).length === 2);

  const bob = await add("Bob", bC, { join_date: day(-30) });
  const now = await renew(c, bob, { p_new_bed: bD, p_move_on: today });
  check("a move for today happens at once", !now.error && now.data.moved === "now" && (await inBed(bob)) === bD, now.error?.message);
  check("a bed someone lives in cannot be chosen", (await renew(c, bob, { p_new_bed: bB, p_move_on: day(5) })).error?.code === "23514");

  const cat = await add("Cat", bE, { join_date: day(-30) });
  const dev = await add("Dev", bF, { join_date: day(-30) });
  await c.rpc("give_notice", { p_resident: dev, p_leave_on: day(5), p_note: null });
  const intoDev = await renew(c, cat, { p_new_bed: bF, p_move_on: day(5) });
  check("a move into a bed that will be empty by then works", !intoDev.error, intoDev.error?.message);
  const mvCat = (await rows("bed_reservations", { resident_id: cat })).find((m) => m.status === "active");
  await admin.from("bed_reservations").update({ from_date: today, hold_until: today }).eq("id", mvCat.id);
  const stuck = await admin.rpc("apply_due_moves");
  check("if the last person has not left, nothing breaks and the manager is told", !stuck.error && (await inBed(cat)) === bE && (await rows("bed_reservations", { id: mvCat.id }))[0].status === "active"
    && (await rows("notifications", { organization_id: org })).some((n) => /could not happen: Cat/.test(n.title)), stuck.error?.message);
  check("\"move now\" is refused while the bed is taken", (await c.rpc("move_now", { p_id: mvCat.id })).error?.code === "23514");
  await c.rpc("check_out", { p_resident: dev, p_date: today, p_waive_remaining: true, p_reason: "left" });
  const mn = await c.rpc("move_now", { p_id: mvCat.id });
  check("after they leave, \"move now\" works", !mn.error && (await inBed(cat)) === bF, mn.error?.message);
  await renew(c, cat, { p_new_bed: bE, p_move_on: day(9) });
  await c.rpc("check_out", { p_resident: cat, p_date: day(1), p_waive_remaining: true, p_reason: "left" });
  check("checking out cancels a scheduled move and frees that bed", !(await rows("bed_reservations", { resident_id: cat })).some((m) => m.status === "active"));
  check("someone who left cannot be renewed", (await renew(c, cat)).error?.code === "23514");

  console.log("--- part 3: rent");
  const eli = await add("Eli", bC, { join_date: today, stay_until: day(80) }, monthly(5000, 4));
  const asg = (await rows("resident_fee_assignments", { resident_id: eli }))[0];
  await c.rpc("record_payment", { p_resident: eli, p_amount: 10000, p_method: "cash", p_reference: null, p_paid_on: today, p_note: null, p_idempotency: crypto.randomUUID(), p_due_ids: null });
  const oldDues = (await rows("fee_dues", { assignment_id: asg.id })).sort((x, y) => x.term_no - y.term_no);
  const raise = await renew(c, eli, { p_until: day(180), p_assignment: asg.id, p_rent: 6000, p_rent_from: today });
  const asgs = await rows("resident_fee_assignments", { resident_id: eli });
  const fresh = asgs.find((x) => x.status === "active");
  const newDues = (await rows("fee_dues", { assignment_id: fresh.id })).sort((x, y) => x.term_no - y.term_no);
  check("months already paid keep the old rent; the new rent starts after them", !raise.error && raise.data.rent_from === oldDues[2].period_start, raise.error?.message ?? JSON.stringify(raise.data));
  check("the unpaid future months are charged once, at the new rent", newDues.length === 2 && newDues.every((d) => Number(d.amount) === 6000) && newDues[0].period_start === oldDues[2].period_start && (await outstanding(eli)) === 12000, String(await outstanding(eli)));
  check("only one rent is active", asgs.filter((x) => x.status === "active").length === 1 && asgs.find((x) => x.id === asg.id).status === "ended");
  const self = await renew(c, eli, { p_until: day(290), p_extend_dues: true });
  check("a fee that adds its own bills gets none in advance", !self.error && fresh.auto_extend_days === 7 && self.data.dues_added === 0, self.error?.message ?? JSON.stringify(self.data));
  await c.rpc("set_fee_auto", { p_assignment: fresh.id, p_on: false });
  const ext = await renew(c, eli, { p_until: day(300), p_extend_dues: true });
  const all = (await rows("fee_dues", { assignment_id: fresh.id })).map((d) => d.period_start).sort();
  check("dues can be added up to the new end date, none after it, none twice", !ext.error && ext.data.dues_added > 0 && all.at(-1) < day(300) && new Set(all).size === all.length, ext.error?.message);
  const badRent = await renew(c, eli, { p_until: day(400), p_assignment: asg.id, p_rent: 7000 });
  check("a wrong fee is refused and nothing changes (all or nothing)", badRent.error?.code === "23514" && (await resident(eli)).stay_until === day(300), badRent.error?.message);

  console.log("--- part 3: asked for by the resident");
  const login = await makeUser(`res${part}`);
  await admin.from("resident_logins").insert({ profile_id: login.id, organization_id: org, building_id: building, resident_id: eli });
  const me = await signIn(login);
  const ask = await me.rpc("request_my_renewal", { p_until: day(500), p_same_bed: false, p_preferred_bed: "Ground floor", p_note: "One more year" });
  check("a resident can ask to stay longer from their own login", !ask.error, ask.error?.message);
  check("only one open request at a time", (await me.rpc("request_my_renewal", { p_until: null, p_same_bed: true, p_preferred_bed: null, p_note: null })).error?.code === "23514");
  check("they see its status, and cannot approve it themselves", (await me.rpc("my_stay")).data?.requests?.[0]?.status === "pending" && (await renew(me, eli)).error?.code === "42501");
  check("the managers are told, and the sidebar counts it", (await rows("notifications", { organization_id: org })).some((n) => /Wants to stay longer: Eli/.test(n.title)) && (await c.rpc("nav_signals", { p_slug: slug })).data?.pending_requests === 1);
  check("asking changes nothing by itself", (await resident(eli)).stay_until === day(300));
  await c.rpc("decline_renewal", { p_id: ask.data, p_note: "Building closes for repairs" });
  const seen = (await me.rpc("my_stay")).data.requests[0];
  check("a declined request shows the reply", seen.status === "declined" && seen.manager_note === "Building closes for repairs");
  const ask2 = await me.rpc("request_my_renewal", { p_until: day(350), p_same_bed: true, p_preferred_bed: null, p_note: null });
  const okd = await renew(c, eli, { p_until: day(350) });
  check("approving applies it and closes the request", !okd.error && (await rows("stay_renewals", { id: ask2.data }))[0].status === "approved" && (await resident(eli)).stay_until === day(350), okd.error?.message);
  await admin.from("residents").update({ join_date: day(-60), stay_until: day(5) }).eq("id", bob);
  const rem = await admin.rpc("generate_stay_end_reminders");
  await admin.rpc("generate_stay_end_reminders");
  check("the manager is reminded before the period ends, once", !rem.error && (await rows("notifications", { organization_id: org })).filter((n) => /Stay period ending: Bob/.test(n.title)).length === 1, rem.error?.message);
  }
  void dueTotal; void slug;
  await finish();
} catch (e) {
  await finish(e);
}
