// Integration check for Phases 3-5 (inventory, residents/stays, fees/payments) against the REAL Supabase project.
// Creates temporary data, asserts, and removes everything it created.
// Usage: node --env-file=.env.local scripts/verify-residents-fees.mjs
import { admin, check, finish, makeOrg, makeUser, addMember, signIn } from "./lib/harness.mjs";

const today = new Date().toISOString().slice(0, 10);
const money = (n) => Number(n);

try {
  const orgA = await makeOrg("a");
  const orgB = await makeOrg("b");
  const [ownerA, mgrA, staffA, ownerB, mgr2] = await Promise.all([
    makeUser("ownera"), makeUser("mgra"), makeUser("staffa"), makeUser("ownerb"), makeUser("mgr2"),
  ]);
  await addMember(orgA, ownerA, "Owner");
  const mgrMember = await addMember(orgA, mgrA, "Manager");
  const staffMember = await addMember(orgA, staffA, "Staff");
  await addMember(orgB, ownerB, "Owner");
  const mgr2Member = await addMember(orgA, mgr2, "Manager");

  const [cOwner, cMgr, cStaff, cOwnerB, cMgr2] = await Promise.all([
    signIn(ownerA), signIn(mgrA), signIn(staffA), signIn(ownerB), signIn(mgr2),
  ]);

  // ---- structure: building 1 (rooms 101: A,B / 102: A,B), building 2 (one room) -----------------------------
  const b1 = (await cOwner.rpc("create_building_with_layout", {
    p_org: orgA, p_name: "Main", p_code: "", p_address: "",
    p_layout: { floors: [{ label: "Ground", rooms: [{ label: "101", beds: ["A", "B"] }, { label: "102", beds: ["A", "B"] }] }] },
  })).data;
  const b2 = (await cOwner.rpc("create_building_with_layout", {
    p_org: orgA, p_name: "Annex", p_code: "", p_address: "",
    p_layout: { floors: [{ label: "Ground", rooms: [{ label: "1", beds: ["A"] }] }] },
  })).data;
  await cOwner.rpc("set_member_buildings", { p_member: mgrMember, p_buildings: [b1] });
  await cOwner.rpc("set_member_buildings", { p_member: mgr2Member, p_buildings: [b2] });
  // staff can SEE building 1, so every "staff cannot ..." check below really tests the permission, not missing access
  await cOwner.rpc("set_member_buildings", { p_member: staffMember, p_buildings: [b1] });

  const { data: dir } = await cOwner.from("bed_directory").select("*").eq("building_id", b1);
  const bed = (room, label) => dir.find((b) => b.room_label === room && b.bed_label === label).bed_id;
  const bed101A = bed("101", "A"), bed101B = bed("101", "B"), bed102A = bed("102", "A"), bed102B = bed("102", "B");
  check("bed directory lists all 4 beds as free", dir.length === 4 && dir.every((b) => !b.resident_id));

  // ---- inventory --------------------------------------------------------------------------------------------
  const { data: itemTypes } = await cOwner.from("catalog_items").select("id, name").eq("organization_id", orgA).eq("kind", "item_type");
  const fan = itemTypes.find((t) => t.name === "Ceiling fan").id;
  const { data: room101 } = await cOwner.from("rooms").select("id").eq("building_id", b1).eq("label", "101").single();
  const item = await cMgr.from("inventory_items").insert({ organization_id: orgA, building_id: b1, room_id: room101.id, item_type_id: fan, quantity: 2 }).select("id").single();
  check("manager can add inventory to a room", !item.error, item.error?.message);
  await cMgr.from("inventory_items").update({ quantity: 3 }).eq("id", item.data.id);
  await cMgr.from("inventory_items").update({ condition: "needs_repair" }).eq("id", item.data.id);
  const { data: ev } = await cMgr.from("inventory_events").select("event_type, quantity_before, quantity_after").eq("item_id", item.data.id).order("id");
  check("inventory history is recorded automatically (added, quantity, condition)",
    ev?.map((e) => e.event_type).join() === "added,quantity_changed,condition_changed" && ev[1].quantity_before === 2 && ev[1].quantity_after === 3, JSON.stringify(ev));
  const twoPlaces = await cMgr.from("inventory_items").insert({ organization_id: orgA, building_id: b1, room_id: room101.id, floor_id: (await cOwner.from("floors").select("id").eq("building_id", b1).single()).data.id, item_type_id: fan });
  check("an item cannot be in two places at once", !!twoPlaces.error, twoPlaces.error?.code);
  const staffItem = await cStaff.from("inventory_items").insert({ organization_id: orgA, building_id: b1, item_type_id: fan });
  check("staff without inventory.manage cannot add items", !!staffItem.error, staffItem.error?.code);
  const evWrite = await cOwner.from("inventory_events").insert({ organization_id: orgA, building_id: b1, item_id: item.data.id, event_type: "added" });
  check("clients cannot write history rows directly", !!evWrite.error, evWrite.error?.code);

  // ---- residents --------------------------------------------------------------------------------------------
  const { data: types } = await cOwner.from("resident_types").select("id, name, includes_stay, includes_food").eq("organization_id", orgA);
  const stayFood = types.find((t) => t.name === "Stay + Food").id;
  const foodOnly = types.find((t) => t.name === "Food only").id;
  check("default resident types are seeded (stay+food, stay only, food only)", types.length === 3);

  const newRes = async (c, building, name, type = stayFood) =>
    c.from("residents").insert({ organization_id: orgA, building_id: building, resident_type_id: type, full_name: name }).select("id, code").single();

  const r1 = await newRes(cMgr, b1, "Resident One");
  const r2 = await newRes(cMgr, b1, "Resident Two");
  const r3 = await newRes(cMgr, b1, "Food Only Person", foodOnly);
  check("residents get sequential gap-free codes", r1.data?.code === "R0001" && r2.data?.code === "R0002" && r3.data?.code === "R0003", `${r1.data?.code},${r2.data?.code},${r3.data?.code}`);
  const staffRes = await newRes(cStaff, b1, "Nope");
  check("staff cannot add residents", !!staffRes.error, staffRes.error?.code);
  const wrongBuilding = await newRes(cMgr, b2, "Wrong building");
  check("a manager cannot add residents to a building they don't have", !!wrongBuilding.error, wrongBuilding.error?.code);
  const moveBuilding = await admin.from("residents").update({ building_id: b2 }).eq("id", r1.data.id);
  check("a resident's home building cannot be changed", !!moveBuilding.error, moveBuilding.error?.code);

  // ---- stays ------------------------------------------------------------------------------------------------
  const ci1 = await cMgr.rpc("check_in", { p_resident: r1.data.id, p_bed: bed101A, p_start: "2026-01-01" });
  check("manager can check a resident into a bed", !ci1.error, ci1.error?.message);
  const dbl = await cMgr.rpc("check_in", { p_resident: r2.data.id, p_bed: bed101A, p_start: "2026-01-05" });
  check("the same bed cannot be given to a second resident", !!dbl.error, dbl.error?.code);
  const twice = await cMgr.rpc("check_in", { p_resident: r1.data.id, p_bed: bed101B, p_start: "2026-01-05" });
  check("a resident cannot occupy two beds at once", !!twice.error, twice.error?.code);
  const foodStay = await cMgr.rpc("check_in", { p_resident: r3.data.id, p_bed: bed101B, p_start: "2026-01-01" });
  check("a food-only resident cannot be given a bed", foodStay.error?.code === "23514", foodStay.error?.message);
  const otherBuildingBed = await cMgr.rpc("check_in", { p_resident: r2.data.id, p_bed: (await admin.from("beds").select("id").eq("building_id", b2).single()).data.id, p_start: "2026-01-01" });
  check("a bed from another building is refused", !!otherBuildingBed.error, otherBuildingBed.error?.code);
  const blockBed = await cMgr.from("beds").update({ status: "maintenance" }).eq("id", bed101A);
  check("an occupied bed cannot be put under maintenance", blockBed.error?.code === "23514", blockBed.error?.code);
  await cMgr.from("beds").update({ status: "maintenance" }).eq("id", bed102B);
  const maintStay = await cMgr.rpc("check_in", { p_resident: r2.data.id, p_bed: bed102B, p_start: "2026-01-01" });
  check("a bed under maintenance cannot be assigned", maintStay.error?.code === "23514", maintStay.error?.code);
  const staffCheckin = await cStaff.rpc("check_in", { p_resident: r2.data.id, p_bed: bed102A, p_start: "2026-01-01" });
  check("staff cannot check residents in", staffCheckin.error?.code === "42501", staffCheckin.error?.code);

  // concurrency: two residents race for the same free bed
  const raceA = await newRes(cMgr, b1, "Racer A");
  const raceB = await newRes(cMgr, b1, "Racer B");
  const race = await Promise.all([
    cMgr.rpc("check_in", { p_resident: raceA.data.id, p_bed: bed102A, p_start: "2026-02-01" }),
    cMgr.rpc("check_in", { p_resident: raceB.data.id, p_bed: bed102A, p_start: "2026-02-01" }),
  ]);
  check("two simultaneous check-ins to one bed: exactly one wins", race.filter((r) => !r.error).length === 1, race.map((r) => r.error?.code ?? "ok").join());

  const early = await cMgr.rpc("transfer_bed", { p_resident: r1.data.id, p_new_bed: bed101B, p_date: "2026-01-01" });
  check("a transfer on/before the check-in date is refused", early.error?.code === "23514", early.error?.message);
  const tr = await cMgr.rpc("transfer_bed", { p_resident: r1.data.id, p_new_bed: bed101B, p_date: "2026-02-10" });
  check("a resident can be transferred to another bed", !tr.error, tr.error?.message);
  const { data: stays1 } = await cOwner.from("stays").select("bed_id, start_date, end_date").eq("resident_id", r1.data.id).order("start_date");
  check("transfer keeps full bed history (old stay ended, new stay open)",
    stays1.length === 2 && stays1[0].end_date === "2026-02-10" && stays1[1].end_date === null && stays1[1].bed_id === bed101B);
  const reuse = await cMgr.rpc("check_in", { p_resident: r2.data.id, p_bed: bed101A, p_start: "2026-02-10" });
  check("the vacated bed can immediately be re-used", !reuse.error, reuse.error?.message);
  const hardDelete = await cOwner.from("stays").delete().eq("resident_id", r1.data.id).select();
  check("clients cannot delete stay history", !!hardDelete.error || (hardDelete.data ?? []).length === 0);

  // ---- fee plans & dues -------------------------------------------------------------------------------------
  const plan = await cOwner.from("fee_plans").insert({ organization_id: orgA, name: "Yearly hostel fee", service: "stay", amount: 60000, period_months: 12 }).select("id").single();
  check("owner can create a yearly fee plan", !plan.error, plan.error?.message);
  const staffPlan = await cStaff.from("fee_plans").insert({ organization_id: orgA, name: "x", amount: 1, period_months: 1 });
  check("staff cannot create fee plans", !!staffPlan.error, staffPlan.error?.code);

  // monthly custom fee starting at month end: 31 Jan, 28 Feb, 31 Mar
  const asg = await cMgr.rpc("assign_fee", { p_resident: r1.data.id, p_plan: null, p_label: "Food", p_amount: 5000, p_period_months: 1, p_start: "2026-01-31", p_terms: 3, p_due_offset_days: 0 });
  check("manager can assign a monthly fee for 3 terms", !asg.error, asg.error?.message);
  let { data: dues } = await cOwner.from("due_balances").select("*").eq("resident_id", r1.data.id).order("due_date");
  check("3 dues generated with month-end dates handled (31 Jan, 28 Feb, 31 Mar)",
    dues.length === 3 && dues.map((d) => d.period_start).join() === "2026-01-31,2026-02-28,2026-03-31", dues.map((d) => d.period_start).join());
  check("each due is 5000 and fully outstanding", dues.every((d) => money(d.amount) === 5000 && money(d.outstanding) === 5000));

  const yearly = await cMgr.rpc("assign_fee", { p_resident: r1.data.id, p_plan: plan.data.id, p_label: null, p_amount: null, p_period_months: null, p_start: "2026-01-01", p_terms: 1, p_due_offset_days: 0 });
  check("a plan-based yearly fee creates one due of 60000", !yearly.error, yearly.error?.message);
  const zero = await cMgr.rpc("assign_fee", { p_resident: r1.data.id, p_plan: null, p_label: "Zero", p_amount: 0, p_period_months: 1, p_start: "2026-01-01", p_terms: 1 });
  check("a fee of 0 is refused", zero.error?.code === "23514", zero.error?.code);
  const staffFee = await cStaff.rpc("assign_fee", { p_resident: r1.data.id, p_plan: null, p_label: "x", p_amount: 10, p_period_months: 1, p_start: "2026-01-01", p_terms: 1 });
  check("staff cannot assign fees", staffFee.error?.code === "42501", staffFee.error?.code);

  // ---- payments ---------------------------------------------------------------------------------------------
  const bal = async (id) => (await cOwner.from("resident_balances").select("*").eq("resident_id", id).single()).data;
  const dueRows = async (id) => (await cOwner.from("due_balances").select("*").eq("resident_id", id).order("due_date")).data;
  check("balance before paying: 75000 outstanding", money((await bal(r1.data.id)).outstanding) === 75000);

  const pay = (c, args) => c.rpc("record_payment", { p_resident: args.resident, p_amount: args.amount, p_method: args.method ?? "cash", p_reference: args.ref ?? null, p_paid_on: today, p_note: null, p_idempotency: args.key ?? null, p_due_ids: args.dues ?? null });
  // pay the 3 monthly food dues first by selecting them explicitly: 7000 -> 5000 + 2000
  const foodDueIds = dues.map((d) => d.due_id);
  const p1 = await pay(cMgr, { resident: r1.data.id, amount: 7000, dues: foodDueIds });
  check("a partial payment is recorded", !p1.error, p1.error?.message);
  dues = (await dueRows(r1.data.id)).filter((d) => foodDueIds.includes(d.due_id));
  check("7000 paid -> due1 fully paid (0), due2 has 3000 left", money(dues[0].outstanding) === 0 && money(dues[1].outstanding) === 3000 && money(dues[2].outstanding) === 5000, dues.map((d) => d.outstanding).join());

  const key = crypto.randomUUID();
  const [k1, k2] = [await pay(cMgr, { resident: r1.data.id, amount: 1000, key }), await pay(cMgr, { resident: r1.data.id, amount: 1000, key })];
  check("the same payment sent twice (same key) is recorded once", !k1.error && !k2.error && k1.data === k2.data);
  const { count: payCount } = await admin.from("payments").select("*", { count: "exact", head: true }).eq("resident_id", r1.data.id);
  check("only 2 payments exist for the resident so far", payCount === 2, String(payCount));

  const { data: pRow } = await cOwner.from("payments").select("receipt_no").eq("id", p1.data).single();
  check("receipts are numbered R-000001 first", pRow.receipt_no === "R-000001", pRow.receipt_no);

  // overpay: remaining outstanding = 75000 - 8000 = 67000; pay 70000 -> oldest dues first; 3000 credit
  const big = await pay(cMgr, { resident: r1.data.id, amount: 70000 });
  check("an overpayment is accepted", !big.error, big.error?.message);
  let b = await bal(r1.data.id);
  check("overpayment clears everything and leaves 3000 as advance credit", money(b.outstanding) === 0 && money(b.credit) === 3000, JSON.stringify(b));

  // a new fee automatically consumes the advance credit
  await cMgr.rpc("assign_fee", { p_resident: r1.data.id, p_plan: null, p_label: "Electricity", p_amount: 1200, p_period_months: null, p_start: "2026-04-01", p_terms: 1 });
  b = await bal(r1.data.id);
  check("a new due is paid from advance credit automatically (credit 3000 -> 1800)", money(b.outstanding) === 0 && money(b.credit) === 1800, JSON.stringify(b));

  // concurrency: 5 parallel payments of 400 against one 1000 due
  const racer = await newRes(cMgr, b1, "Payment Racer");
  await cMgr.rpc("assign_fee", { p_resident: racer.data.id, p_plan: null, p_label: "Fee", p_amount: 1000, p_period_months: null, p_start: "2026-01-01", p_terms: 1 });
  const parallel = await Promise.all(Array.from({ length: 5 }, () => pay(cMgr, { resident: racer.data.id, amount: 400 })));
  const rb = await bal(racer.data.id);
  check("5 simultaneous payments never over-allocate (outstanding 0, credit 1000)", parallel.every((p) => !p.error) && money(rb.outstanding) === 0 && money(rb.credit) === 1000, JSON.stringify(rb));
  const { data: allocs } = await admin.from("payment_allocations").select("amount").eq("building_id", b1).in("due_id", (await dueRows(racer.data.id)).map((d) => d.due_id));
  check("allocations for that due add up to exactly 1000", money(allocs.reduce((s, a) => s + Number(a.amount), 0)) === 1000);

  // bad input
  check("a payment of 0 is refused", (await pay(cMgr, { resident: r1.data.id, amount: 0 })).error?.code === "23514");
  check("a payment with 3 decimals is refused", (await pay(cMgr, { resident: r1.data.id, amount: 10.123 })).error?.code === "23514");
  check("staff cannot record payments", (await pay(cStaff, { resident: r1.data.id, amount: 100 })).error?.code === "42501");
  check("another organization cannot record a payment", (await pay(cOwnerB, { resident: r1.data.id, amount: 100 })).error?.code === "42501");

  // reversal
  const pc = await pay(cMgr, { resident: r2.data.id, amount: 500 });
  const revMgr = await cMgr.rpc("reverse_payment", { p_payment: pc.data, p_reason: "wrong resident" });
  check("a manager without payments.reverse cannot reverse", revMgr.error?.code === "42501", revMgr.error?.code);
  const noReason = await cOwner.rpc("reverse_payment", { p_payment: pc.data, p_reason: " " });
  check("a reversal needs a reason", noReason.error?.code === "23514");
  await cMgr.rpc("assign_fee", { p_resident: r2.data.id, p_plan: null, p_label: "Rev test", p_amount: 800, p_period_months: null, p_start: "2026-01-01", p_terms: 1 });
  b = await bal(r2.data.id);
  check("before reversal: 500 credit auto-applied to the 800 due (300 left)", money(b.outstanding) === 300 && money(b.credit) === 0, JSON.stringify(b));
  const rev = await cOwner.rpc("reverse_payment", { p_payment: pc.data, p_reason: "wrong resident" });
  check("owner can reverse a payment", !rev.error, rev.error?.message);
  b = await bal(r2.data.id);
  check("after reversal the money is no longer counted (outstanding back to 800)", money(b.outstanding) === 800 && money(b.credit) === 0, JSON.stringify(b));
  check("a payment cannot be reversed twice", (await cOwner.rpc("reverse_payment", { p_payment: pc.data, p_reason: "again" })).error?.code === "23514");
  check("a payment's amount cannot be edited directly", !!(await admin.from("payments").update({ amount: 1 }).eq("id", pc.data)).error);
  check("a reversed payment cannot be modified at all", !!(await admin.from("payments").update({ note: "x" }).eq("id", pc.data)).error);
  check("clients cannot insert payments directly (must use record_payment)", !!(await cMgr.from("payments").insert({ organization_id: orgA, building_id: b1, resident_id: r2.data.id, amount: 5, method: "cash", paid_on: today, receipt_no: "HACK" })).error);

  // adjustments
  const r2dues = await dueRows(r2.data.id);
  const due800 = r2dues[0].due_id;
  check("a waiver larger than what is due is refused", (await cMgr.rpc("add_adjustment", { p_due: due800, p_kind: "waiver", p_amount: 900, p_reason: "x" })).error?.code === "23514");
  check("an adjustment needs a reason", !!(await cMgr.rpc("add_adjustment", { p_due: due800, p_kind: "discount", p_amount: 100, p_reason: "  " })).error);
  check("a 100 discount is accepted", !(await cMgr.rpc("add_adjustment", { p_due: due800, p_kind: "discount", p_amount: 100, p_reason: "early payment" })).error);
  check("a 50 late penalty is accepted", !(await cMgr.rpc("add_adjustment", { p_due: due800, p_kind: "penalty", p_amount: 50, p_reason: "late" })).error);
  check("due now 800 - 100 + 50 = 750", money((await dueRows(r2.data.id))[0].outstanding) === 750);
  check("staff cannot waive", (await cStaff.rpc("add_adjustment", { p_due: due800, p_kind: "waiver", p_amount: 10, p_reason: "x" })).error?.code === "42501");
  check("adjustment history cannot be edited", !!(await admin.from("fee_adjustments").update({ amount: 1 }).eq("due_id", due800)).error);
  check("a due's amount cannot be edited", !!(await admin.from("fee_dues").update({ amount: 1 }).eq("id", due800)).error);

  // deposits
  const dep = (kind, amount) => cMgr.rpc("record_deposit", { p_resident: r2.data.id, p_kind: kind, p_amount: amount, p_method: "cash", p_reference: null, p_date: today, p_note: null });
  check("deposit received", !(await dep("received", 10000)).error);
  check("deposit deduction (damage)", !(await dep("deduction", 3000)).error);
  check("refund above the balance (8000 > 7000) is refused", (await dep("refund", 8000)).error?.code === "23514");
  check("refund of the exact balance is allowed", !(await dep("refund", 7000)).error);
  check("deposit balance is now 0 and separate from fees", money((await bal(r2.data.id)).deposit_balance) === 0);

  // renewal
  const asgRow = (await cOwner.from("resident_fee_assignments").select("id").eq("resident_id", r1.data.id).eq("label", "Food").single()).data;
  const renew = await cMgr.rpc("renew_assignment", { p_assignment: asgRow.id, p_terms: 2 });
  const { data: afterRenew } = await cOwner.from("due_balances").select("period_start").eq("assignment_id", asgRow.id).order("period_start");
  check("renewal adds the next 2 monthly terms after the last one", !renew.error && afterRenew.length === 5 && afterRenew[3].period_start === "2026-04-30", afterRenew.map((d) => d.period_start).join());
  check("renewing twice does not duplicate terms", !(await cMgr.rpc("renew_assignment", { p_assignment: asgRow.id, p_terms: 1 })).error && (await cOwner.from("due_balances").select("due_id").eq("assignment_id", asgRow.id)).data.length === 6);

  // ---- check-out --------------------------------------------------------------------------------------------
  const co1 = await cMgr.rpc("check_out", { p_resident: r2.data.id, p_date: "2026-03-01", p_waive_remaining: false, p_reason: null });
  check("check-out is refused while money is still owed", co1.error?.code === "23514" && /fees pending/.test(co1.error.message), co1.error?.message);
  const co2 = await cMgr.rpc("check_out", { p_resident: r2.data.id, p_date: "2026-03-01", p_waive_remaining: true, p_reason: " " });
  check("waiving at check-out needs a reason", co2.error?.code === "23514", co2.error?.message);
  const co3 = await cMgr.rpc("check_out", { p_resident: r2.data.id, p_date: "2026-03-01", p_waive_remaining: true, p_reason: "settled in cash outside the system" });
  check("check-out with a reasoned waiver succeeds", !co3.error, co3.error?.message);
  const left = (await cOwner.from("residents").select("status, left_on").eq("id", r2.data.id).single()).data;
  check("resident is marked left with the check-out date", left.status === "left" && left.left_on === "2026-03-01");
  check("their outstanding balance is now 0 (waiver recorded, history kept)", money((await bal(r2.data.id)).outstanding) === 0);
  const { data: wv } = await admin.from("fee_adjustments").select("kind, reason").eq("resident_id", r2.data.id).eq("kind", "waiver");
  check("the waiver and its reason are stored", wv.length === 1 && /Waived at check-out/.test(wv[0].reason));
  check("the bed is free again after check-out", (await cOwner.from("bed_directory").select("resident_id").eq("bed_id", bed101A).single()).data.resident_id === null);
  check("a resident who left cannot get new fees", (await cMgr.rpc("assign_fee", { p_resident: r2.data.id, p_plan: null, p_label: "x", p_amount: 10, p_period_months: null, p_start: "2026-05-01", p_terms: 1 })).error?.code === "23514");
  check("a resident who left cannot be checked into a bed", !!(await cMgr.rpc("check_in", { p_resident: r2.data.id, p_bed: bed101A, p_start: "2026-05-01" })).error);

  // future dues are cancelled automatically; fully paid resident checks out cleanly
  const early2 = await newRes(cMgr, b1, "Early Leaver");
  await cMgr.rpc("check_in", { p_resident: early2.data.id, p_bed: bed101A, p_start: "2026-03-02" });
  await cMgr.rpc("assign_fee", { p_resident: early2.data.id, p_plan: null, p_label: "Rent", p_amount: 3000, p_period_months: 1, p_start: "2026-03-02", p_terms: 4 });
  await pay(cMgr, { resident: early2.data.id, amount: 3000 });
  const co4 = await cMgr.rpc("check_out", { p_resident: early2.data.id, p_date: "2026-03-20", p_waive_remaining: false, p_reason: null });
  check("check-out cancels not-yet-started dues and succeeds when current dues are paid", !co4.error, co4.error?.message);
  const eb = await bal(early2.data.id);
  check("future dues were waived automatically (outstanding 0)", money(eb.outstanding) === 0);

  // food-only resident (no bed) can check out
  await cMgr.rpc("assign_fee", { p_resident: r3.data.id, p_plan: null, p_label: "Mess", p_amount: 2500, p_period_months: 1, p_start: "2026-01-01", p_terms: 1 });
  await pay(cMgr, { resident: r3.data.id, amount: 2500 });
  check("a food-only resident (no bed) can be checked out", !(await cMgr.rpc("check_out", { p_resident: r3.data.id, p_date: "2026-02-01", p_waive_remaining: false, p_reason: null })).error);

  // ---- isolation of money data ------------------------------------------------------------------------------
  check("org B owner sees no org A payments or dues", (await cOwnerB.from("payments").select("id")).data.length === 0 && (await cOwnerB.from("due_balances").select("due_id")).data.length === 0);
  check("org B owner sees no org A residents", (await cOwnerB.from("residents").select("id")).data.length === 0);
  check("a manager of building 2 sees none of building 1's residents or money", (await cMgr2.from("residents").select("id")).data.length === 0 && (await cMgr2.from("payments").select("id")).data.length === 0);
  check("a manager of building 1 sees building 1's residents", (await cMgr.from("residents").select("id")).data.length >= 4);
  check("staff can see fees (fees.view) but not edit", (await cStaff.from("payments").select("id")).data.length > 0);

  // ---- audit log --------------------------------------------------------------------------------------------
  const { data: audit } = await cOwner.from("audit_logs").select("table_name, action").eq("organization_id", orgA);
  check("owner can read the audit log, which recorded payments, residents and stays",
    ["payments", "residents", "stays", "fee_adjustments"].every((t) => audit.some((a) => a.table_name === t)), [...new Set(audit.map((a) => a.table_name))].join());
  check("a manager cannot read the audit log", (await cMgr.from("audit_logs").select("id")).data.length === 0);
  check("the audit log cannot be altered by clients", !!(await cOwner.from("audit_logs").update({ action: "x" }).eq("organization_id", orgA)).error || (await cOwner.from("audit_logs").select("action").eq("action", "x")).data.length === 0);

  // ---- the books always balance ---------------------------------------------------------------------------
  const { data: allPayments } = await admin.from("payments").select("id, amount, reversed_at").eq("organization_id", orgA);
  const { data: allAllocs } = await admin.from("payment_allocations").select("payment_id, amount").eq("organization_id", orgA);
  const allocByPayment = new Map();
  allAllocs.forEach((a) => allocByPayment.set(a.payment_id, (allocByPayment.get(a.payment_id) ?? 0) + Number(a.amount)));
  check("no payment is ever allocated more than its amount", allPayments.every((p) => (allocByPayment.get(p.id) ?? 0) <= Number(p.amount) + 1e-9));
  const { data: allDues } = await cOwner.from("due_balances").select("outstanding").eq("organization_id", orgA);
  check("no due ever has a negative balance", allDues.every((d) => Number(d.outstanding) >= 0));

  await finish();
} catch (e) {
  await finish(e);
}
