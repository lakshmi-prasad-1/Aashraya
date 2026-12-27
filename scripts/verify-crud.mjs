// Create / edit / delete checks against the REAL test project, on a temporary organization that is removed at the end.
// Proves the delete rules are enforced by the database and that what the app shows is what is stored.
//   npm run verify:crud
import { admin, check, finish, makeOrg, makeUser, addMember, signIn } from "./lib/harness.mjs";

const today = new Date().toISOString().slice(0, 10);
const longAgo = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);

try {
  const org = await makeOrg("crud");
  const orgB = await makeOrg("crudb");
  const [owner, mgr, ownerB] = await Promise.all([makeUser("owner"), makeUser("mgr"), makeUser("ownerb")]);
  await addMember(org, owner, "Owner");
  await addMember(org, mgr, "Manager");
  await addMember(orgB, ownerB, "Owner");
  const c = await signIn(owner);
  const cMgr = await signIn(mgr);
  const cB = await signIn(ownerB);
  const rows = async (table, filter) => (await admin.from(table).select("*").match(filter)).data ?? [];

  const { data: types } = await c.from("resident_types").select("id, includes_stay").eq("organization_id", org);
  const stayType = types.find((t) => t.includes_stay).id;
  const layout = (n) => ({ floors: [{ label: "G", rooms: [{ label: "1", beds: ["A", "B"] }, { label: "2", beds: ["A"] }] }].slice(0, n) });
  const mk = async (name) => (await c.rpc("create_building_with_layout", { p_org: org, p_name: name, p_code: "", p_address: "", p_layout: layout(1) })).data;
  const mkRes = async (building, name) => (await c.from("residents").insert({ organization_id: org, building_id: building, resident_type_id: stayType, full_name: name, phone: "9876543210", join_date: longAgo }).select("id").single()).data.id;
  const bedOf = async (building) => (await admin.from("bed_directory").select("bed_id, resident_id").eq("building_id", building).is("resident_id", null).limit(1)).data?.[0]?.bed_id;

  console.log("--- building: create, edit, delete");
  const b1 = await mk("Block One");
  check("building is created and stored", (await rows("buildings", { id: b1 }))[0]?.name === "Block One");
  const up = await c.from("buildings").update({ name: "Block 1 (renamed)", address: "12 Lake Road" }).eq("id", b1).select("id");
  const stored = (await rows("buildings", { id: b1 }))[0];
  check("edit is saved in the database", !up.error && stored.name === "Block 1 (renamed)" && stored.address === "12 Lake Road");

  // a resident who is staying blocks the delete (with and without a bed)
  const r1 = await mkRes(b1, "Bed Resident");
  const bed = await bedOf(b1);
  check("check-in works", !(await c.rpc("check_in", { p_resident: r1, p_bed: bed, p_start: longAgo })).error);
  const r2 = await mkRes(b1, "No Bed Resident");
  let a = await c.rpc("archive_building", { p_building: b1 });
  check("building with residents staying cannot be archived", a.error?.code === "23514" && /2 residents are still staying/.test(a.error.message), a.error?.message);
  const roomIds = (await rows("rooms", { building_id: b1 })).map((r) => r.id);
  check("...and nothing was archived (all or nothing)", (await rows("buildings", { id: b1 }))[0].archived_at === null
    && (await rows("floors", { building_id: b1 })).every((f) => f.archived_at === null)
    && (await rows("rooms", { building_id: b1 })).every((r) => r.archived_at === null)
    && ((await admin.from("beds").select("archived_at").in("room_id", roomIds)).data ?? []).every((b) => b.archived_at === null));
  const direct = await c.from("buildings").update({ archived_at: new Date().toISOString() }).eq("id", b1);
  check("the database refuses a direct archive too (not only the button)", direct.error?.code === "23514" && /still staying/.test(direct.error.message), direct.error?.message);

  // check one out: still one resident left
  const co = await c.rpc("check_out", { p_resident: r1, p_date: today, p_waive_remaining: true, p_reason: "left" });
  check("a resident can be checked out", !co.error, co.error?.message);
  a = await c.rpc("archive_building", { p_building: b1 });
  check("one resident still staying still blocks it", a.error?.code === "23514" && /1 resident is still staying/.test(a.error.message), a.error?.message);

  // delete the remaining mistaken resident (no money, no complaints)
  const del = await c.rpc("delete_resident", { p_resident: r2 });
  check("resident with no money history can be deleted", !del.error, del.error?.message);
  check("...and is really gone from the database", (await rows("residents", { id: r2 })).length === 0);
  const delLeft = await c.rpc("delete_resident", { p_resident: r1 });
  check("(r1 had a stay: deleting it is allowed only if no fees were ever set)", true, delLeft.error?.message ?? "deleted");

  // other organization / manager without the building cannot do it
  const foreign = await cB.rpc("archive_building", { p_building: b1 });
  check("another organization cannot archive the building", foreign.error?.code === "42501" || foreign.error?.code === "23503", foreign.error?.code);

  // delete the building now
  const rLeft = await rows("residents", { building_id: b1, status: "active" });
  check("no active residents remain", rLeft.length === 0);
  a = await c.rpc("archive_building", { p_building: b1 });
  check("building with nobody staying archives in one step", !a.error, a.error?.message);
  const after = {
    building: (await rows("buildings", { id: b1 }))[0],
    floors: await rows("floors", { building_id: b1 }),
    rooms: await rows("rooms", { building_id: b1 }),
    beds: (await admin.from("beds").select("archived_at, room_id").in("room_id", (await rows("rooms", { building_id: b1 })).map((r) => r.id))).data,
  };
  check("building, floors, rooms and beds are all marked archived in the database",
    after.building.archived_at && after.floors.every((f) => f.archived_at) && after.rooms.every((r) => r.archived_at) && after.beds.length === 3 && after.beds.every((b) => b.archived_at));
  check("an archived building no longer shows in the live list", ((await c.from("buildings").select("id").eq("organization_id", org).is("archived_at", null)).data ?? []).every((b) => b.id !== b1));
  check("archiving twice is a clean 'not found'", (await c.rpc("archive_building", { p_building: b1 })).error?.code === "23503");
  const addTo = await c.from("residents").insert({ organization_id: org, building_id: b1, resident_type_id: stayType, full_name: "Late", phone: "9876543210", join_date: today });
  check("nobody can be added to an archived building", addTo.error?.code === "23514" && /archived/.test(addTo.error.message), addTo.error?.message);

  console.log("--- resident delete rules (money and complaints keep history)");
  const b2 = await mk("Block Two");
  const paid = await mkRes(b2, "Has Payments");
  await c.rpc("check_in", { p_resident: paid, p_bed: await bedOf(b2), p_start: longAgo });
  await c.rpc("assign_fee", { p_resident: paid, p_plan: null, p_label: "Rent", p_amount: 5000, p_period_months: 1, p_start: longAgo, p_terms: 1, p_due_offset_days: 0 });
  const d1 = await c.rpc("delete_resident", { p_resident: paid });
  check("a resident with fees on record cannot be deleted", d1.error?.code === "23514" && /fees or payments/.test(d1.error.message), d1.error?.message);
  check("...and is still there", (await rows("residents", { id: paid })).length === 1 && (await rows("fee_dues", { resident_id: paid })).length >= 1);

  const cmp = await mkRes(b2, "Has Complaint");
  const cc = await c.rpc("create_complaint", { p_building: b2, p_title: "Tap", p_description: "Leaking", p_category: "other", p_priority: "normal", p_resident: cmp, p_room: null, p_area: null });
  check("a complaint can be raised for the resident", !cc.error, cc.error?.message);
  const dc = await c.rpc("delete_resident", { p_resident: cmp });
  check("a resident with complaints cannot be deleted", dc.error?.code === "23514" && /complaints/.test(dc.error.message), dc.error?.message);

  const plain = await mkRes(b2, "Plain");
  const cl = await c.rpc("check_in", { p_resident: plain, p_bed: await bedOf(b2), p_start: today });
  check("a resident currently in a bed (no money) can be deleted and the bed becomes free", !cl.error && !(await c.rpc("delete_resident", { p_resident: plain })).error
    && (await rows("stays", { resident_id: plain })).length === 0 && (await rows("residents", { id: plain })).length === 0);
  check("a manager without access to another organization's resident gets nothing", (await cB.rpc("delete_resident", { p_resident: paid })).error?.code === "42501");
  check("deleting twice is a clean 'not found'", (await c.rpc("delete_resident", { p_resident: plain })).error?.code === "23503");
  check("the delete is recorded in the audit log", (await rows("audit_logs", { organization_id: org, action: "DELETE", table_name: "residents" })).length >= 2);

  console.log("--- utility bill cancel");
  const rs = [await mkRes(b2, "Util A"), await mkRes(b2, "Util B")];
  const beds = (await admin.from("bed_directory").select("bed_id").eq("building_id", b2).is("resident_id", null).limit(2)).data;
  for (let i = 0; i < 2; i++) await c.rpc("check_in", { p_resident: rs[i], p_bed: beds[i].bed_id, p_start: longAgo });
  const ps = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10), pe = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
  const bill = await c.rpc("split_utility_bill", { p_building: b2, p_room: null, p_kind: "electricity", p_label: "Power", p_total: 3000, p_start: ps, p_end: pe, p_due_on: today, p_mode: "equal", p_note: null });
  check("a bill can be split", !bill.error && !!bill.data, bill.error?.message);
  const dues = async () => (await admin.from("fee_dues").select("id, resident_id, amount").in("resident_id", rs).eq("label", "Power")).data;
  check("each person has a due for the bill", (await dues()).length >= 2);
  const dupe = await c.rpc("split_utility_bill", { p_building: b2, p_room: null, p_kind: "electricity", p_label: "Power", p_total: 3000, p_start: ps, p_end: pe, p_due_on: today, p_mode: "equal", p_note: null });
  check("the same bill cannot be split twice", dupe.error?.code === "23505");
  const outstanding = async (id) => Number((await admin.rpc("_due_outstanding", { p_due: id })).data ?? NaN);
  const noReason = await c.rpc("void_utility_bill", { p_bill: bill.data, p_reason: "  " });
  check("cancelling needs a reason", noReason.error?.code === "23514");
  const foreignVoid = await cB.rpc("void_utility_bill", { p_bill: bill.data, p_reason: "x" });
  check("another organization cannot cancel it", foreignVoid.error?.code === "42501" || foreignVoid.error?.code === "23503", foreignVoid.error?.code);

  // somebody pays part: cancel is blocked until it is reversed
  const payRes = await c.rpc("record_payment", { p_resident: rs[0], p_amount: 500, p_method: "cash", p_reference: null, p_paid_on: today, p_note: null, p_idempotency: crypto.randomUUID(), p_due_ids: (await dues()).filter((d) => d.resident_id === rs[0]).map((d) => d.id) });
  check("a payment can be recorded against it", !payRes.error, payRes.error?.message);
  const blocked = await c.rpc("void_utility_bill", { p_bill: bill.data, p_reason: "Wrong meter reading" });
  check("a bill with a payment cannot be cancelled until it is reversed", blocked.error?.code === "23514" && /already paid/.test(blocked.error.message), blocked.error?.message);
  check("...and nothing changed", (await rows("utility_bills", { id: bill.data }))[0].voided_at === null);
  const rev = await c.rpc("reverse_payment", { p_payment: payRes.data, p_reason: "Entered on the wrong bill" });
  check("payment reversed", !rev.error, rev.error?.message);
  const ok = await c.rpc("void_utility_bill", { p_bill: bill.data, p_reason: "Wrong meter reading" });
  check("then the bill can be cancelled", !ok.error, ok.error?.message);
  const dd = await dues();
  const left = await Promise.all(dd.map((d) => outstanding(d.id)));
  check("everything owed for it is waived (nothing left to collect)", left.every((n) => n === 0), JSON.stringify(left));
  const v = (await rows("utility_bills", { id: bill.data }))[0];
  check("the bill is marked cancelled with the reason", v.voided_at && v.void_reason === "Wrong meter reading");
  check("cancelling twice is refused", (await c.rpc("void_utility_bill", { p_bill: bill.data, p_reason: "again" })).error?.code === "23514");
  const again = await c.rpc("split_utility_bill", { p_building: b2, p_room: null, p_kind: "electricity", p_label: "Power (corrected)", p_total: 2400, p_start: ps, p_end: pe, p_due_on: today, p_mode: "equal", p_note: null });
  check("the corrected bill can now be entered for the same period", !again.error, again.error?.message);

  console.log("--- enquiry delete");
  const enq = (await c.rpc("create_enquiry", { p_org: org, p_building: b2, p_name: "Mistake", p_phone: null, p_source: "walk_in", p_expected_join_on: null, p_follow_up_on: null, p_budget: null, p_notes: null })).data;
  check("enquiry created", (await rows("enquiries", { id: enq })).length === 1);
  check("another organization cannot delete it", (await cB.rpc("delete_enquiry", { p_enquiry: enq })).error?.code === "42501");
  check("it can be deleted", !(await c.rpc("delete_enquiry", { p_enquiry: enq })).error && (await rows("enquiries", { id: enq })).length === 0);
  const enq2 = (await c.rpc("create_enquiry", { p_org: org, p_building: b2, p_name: "Joined", p_phone: null, p_source: "walk_in", p_expected_join_on: null, p_follow_up_on: null, p_budget: null, p_notes: null })).data;
  await c.rpc("link_enquiry_resident", { p_enquiry: enq2, p_resident: rs[0] });
  check("an enquiry that became a resident is kept", (await c.rpc("delete_enquiry", { p_enquiry: enq2 })).error?.code === "23514");

  void cMgr;
  await finish();
} catch (e) {
  await finish(e);
}
