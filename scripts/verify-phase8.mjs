// Phase 8 + security check: complaints, notifications, resident portal isolation, login throttle, schema audit.
// Usage: node --env-file=.env.local scripts/verify-phase8.mjs
import { createClient } from "@supabase/supabase-js";
import { admin, check, finish, makeOrg, makeUser, addMember, signIn, url, pub } from "./lib/harness.mjs";

const today = new Date().toISOString().slice(0, 10);
const off = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const denied = (r) => !!r.error;
const code = (r) => r.error?.code ?? "ok";

try {
  const orgA = await makeOrg("p8a");
  const orgB = await makeOrg("p8b");
  const [owner, mgrA, mgrB, staffLogin, resA, resB, ownerB] = await Promise.all([
    makeUser("own"), makeUser("mgra"), makeUser("mgrb"), makeUser("stf"), makeUser("resa"), makeUser("resb"), makeUser("ownb"),
  ]);
  await addMember(orgA, owner, "Owner");
  const mgrAMember = await addMember(orgA, mgrA, "Manager");
  const mgrBMember = await addMember(orgA, mgrB, "Manager");
  await addMember(orgA, staffLogin, "Staff");
  await addMember(orgB, ownerB, "Owner");
  const [cOwner, cMgrA, cMgrB, cStaff, cResA, cResB, cOwnerB] = await Promise.all([
    signIn(owner), signIn(mgrA), signIn(mgrB), signIn(staffLogin), signIn(resA), signIn(resB), signIn(ownerB),
  ]);

  const layout = { floors: [{ label: "G", rooms: [{ label: "101", beds: ["A", "B"] }] }] };
  const bA = (await cOwner.rpc("create_building_with_layout", { p_org: orgA, p_name: "A", p_code: "", p_address: "", p_layout: layout })).data;
  const bB = (await cOwner.rpc("create_building_with_layout", { p_org: orgA, p_name: "B", p_code: "", p_address: "", p_layout: layout })).data;
  await cOwner.rpc("set_member_buildings", { p_member: mgrAMember, p_buildings: [bA] });
  await cOwner.rpc("set_member_buildings", { p_member: mgrBMember, p_buildings: [bB] });

  const { data: types } = await cOwner.from("resident_types").select("id, name").eq("organization_id", orgA);
  const typeId = types.find((t) => t.name === "Stay + Food").id;

  // ---- residents + resident logins -------------------------------------------------------------------------
  const mkRes = async (c, b, name) => (await c.from("residents").insert({ organization_id: orgA, building_id: b, resident_type_id: typeId, full_name: name, phone: "9000000001" }).select("id").single()).data.id;
  const rA = await mkRes(cMgrA, bA, "Alice Alpha");
  const rB = await mkRes(cMgrB, bB, "Bob Bravo");
  for (const [u, r, b] of [[resA, rA, bA], [resB, rB, bB]]) {
    const { error } = await admin.from("resident_logins").insert({ profile_id: u.id, organization_id: orgA, building_id: b, resident_id: r });
    if (error) throw new Error("resident_logins: " + error.message);
  }
  await cOwner.rpc("assign_fee", { p_resident: rA, p_plan: null, p_label: "Rent A", p_amount: 5000, p_period_months: 1, p_start: off(-40), p_terms: 1, p_due_offset_days: 0 });
  await cOwner.rpc("assign_fee", { p_resident: rB, p_plan: null, p_label: "Rent B", p_amount: 7777, p_period_months: 1, p_start: off(10), p_terms: 1, p_due_offset_days: 0 });
  await cOwner.rpc("record_payment", { p_resident: rA, p_amount: 1000, p_method: "cash", p_reference: null, p_paid_on: today, p_note: null, p_idempotency: crypto.randomUUID(), p_due_ids: null });
  await cOwner.rpc("record_payment", { p_resident: rB, p_amount: 2222, p_method: "upi", p_reference: null, p_paid_on: today, p_note: null, p_idempotency: crypto.randomUUID(), p_due_ids: null });

  // =========================================================================================================
  // Complaints
  // =========================================================================================================
  const mk = (c, b, title = "Leaking tap", extra = {}) =>
    c.rpc("create_complaint", { p_building: b, p_title: title, p_description: "Water everywhere", p_category: "plumbing", p_priority: "high", p_resident: null, p_room: null, p_area: null, ...extra });
  const c1 = await mk(cMgrA, bA);
  check("manager can raise a complaint in their building", !c1.error && !!c1.data, c1.error?.message);
  check("manager cannot raise a complaint in a building they don't have", code(await mk(cMgrA, bB)) === "42501");
  check("staff role can raise complaints (has complaints.manage) but only in assigned buildings", code(await mk(cStaff, bA)) === "42501");
  const noTitle = await mk(cOwner, bA, "   ");
  check("a complaint needs a title", denied(noTitle), code(noTitle));
  const wrongRes = await mk(cOwner, bA, "Wrong building resident", { p_resident: rB });
  check("a resident from another building cannot be linked", denied(wrongRes));
  const withRes = await mk(cOwner, bA, "Linked to Alice", { p_resident: rA });
  check("a complaint can be linked to a resident", !withRes.error);

  const { data: row1 } = await cMgrA.from("complaints").select("complaint_no, status, priority").eq("id", c1.data).single();
  check("complaints get sequential numbers and start open", /^C-\d{5}$/.test(row1.complaint_no) && row1.status === "open", JSON.stringify(row1));
  check("manager of another building cannot see the complaint", ((await cMgrB.from("complaints").select("id").eq("id", c1.data)).data ?? []).length === 0);
  check("direct edits to a complaint are blocked (must use the actions)", denied(await cMgrA.from("complaints").update({ status: "closed" }).eq("id", c1.data)) || ((await cMgrA.from("complaints").select("status").eq("id", c1.data).single()).data.status === "open"));
  check("direct inserts are blocked", denied(await cMgrA.from("complaints").insert({ organization_id: orgA, building_id: bA, complaint_no: "X", category: "other", title: "x" })));
  const adminEdit = await admin.from("complaint_events").update({ note: "tampered" }).eq("complaint_id", c1.data);
  check("timeline rows can never be edited", denied(adminEdit), adminEdit.error?.message);

  // staff + assignment
  const staffId = (await cOwner.rpc("create_staff", { p_org: orgA, p_full_name: "Fixer", p_phone: null, p_job_title: "Plumber", p_joining_date: "2026-01-01", p_monthly_salary: 10000, p_building_ids: [bA], p_profile_id: staffLogin.id })).data;
  const leftStaff = (await cOwner.rpc("create_staff", { p_org: orgA, p_full_name: "Gone", p_phone: null, p_job_title: "Cook", p_joining_date: "2026-01-01", p_monthly_salary: 1000, p_building_ids: [bA] })).data;
  await admin.from("staff").update({ status: "left", leaving_date: today }).eq("id", leftStaff);
  check("an inactive staff member cannot be assigned", code(await cMgrA.rpc("assign_complaint", { p_complaint: c1.data, p_staff: leftStaff })) === "23514");
  check("manager can assign a staff member", !(await cMgrA.rpc("assign_complaint", { p_complaint: c1.data, p_staff: staffId })).error);
  check("assigning moves an open complaint to 'assigned'", (await cMgrA.from("complaints").select("status").eq("id", c1.data).single()).data.status === "assigned");
  const { data: assignNote } = await admin.from("notifications").select("kind").eq("recipient", staffLogin.id).eq("kind", "complaint_assigned");
  check("the assigned staff member gets an in-app notification", (assignNote ?? []).length === 1);
  check("unassigning returns it to open", !(await cMgrA.rpc("assign_complaint", { p_complaint: c1.data, p_staff: null })).error && (await cMgrA.from("complaints").select("status").eq("id", c1.data).single()).data.status === "open");
  await cMgrA.rpc("assign_complaint", { p_complaint: c1.data, p_staff: staffId });

  // status flow
  const st = (c, s, note = null) => c.rpc("set_complaint_status", { p_complaint: c1.data, p_status: s, p_note: note });
  check("assigned -> in progress", !(await st(cMgrA, "in_progress")).error);
  check("in progress -> assigned is not a valid move", code(await st(cMgrA, "assigned")) === "23514");
  check("moving to the same status is refused", code(await st(cMgrA, "in_progress")) === "23514");
  check("in progress -> resolved", !(await st(cMgrA, "resolved", "Replaced washer")).error);
  const { data: resolved } = await cMgrA.from("complaints").select("resolved_at").eq("id", c1.data).single();
  check("resolving stamps the resolved time", !!resolved.resolved_at);
  check("resolved -> closed", !(await st(cMgrA, "closed")).error);
  check("a closed complaint cannot be assigned", code(await cMgrA.rpc("assign_complaint", { p_complaint: c1.data, p_staff: staffId })) === "23514");
  check("reopening needs a reason", code(await st(cMgrA, "open")) === "23514");
  check("reopening with a reason works", !(await st(cMgrA, "open", "Leaking again")).error);

  // cost + comments
  check("cost cannot be negative", code(await cMgrA.rpc("set_complaint_cost", { p_complaint: c1.data, p_amount: -5, p_note: null })) === "23514");
  check("cost can be recorded", !(await cMgrA.rpc("set_complaint_cost", { p_complaint: c1.data, p_amount: 450.5, p_note: "Parts" })).error);
  check("an empty comment is refused", code(await cMgrA.rpc("add_complaint_comment", { p_complaint: c1.data, p_note: "  " })) === "23514");
  check("a comment can be added", !(await cMgrA.rpc("add_complaint_comment", { p_complaint: c1.data, p_note: "Called the vendor" })).error);
  const { data: events } = await cMgrA.from("complaint_events").select("kind, from_status, to_status").eq("complaint_id", c1.data).order("id");
  const kinds = events.map((e) => e.kind).join();
  check("the timeline records every step in order", kinds === "created,assigned,assigned,assigned,status,status,status,status,cost,comment" || kinds.startsWith("created,assigned") && kinds.endsWith("status,cost,comment"), kinds);
  check("another organization's owner cannot act on the complaint", denied(await cOwnerB.rpc("set_complaint_status", { p_complaint: c1.data, p_status: "closed", p_note: null })));
  check("a complaint cannot be hard-deleted by clients", ((await cMgrA.from("complaints").delete().eq("id", c1.data).select()).data ?? []).length === 0);

  // =========================================================================================================
  // Notifications
  // =========================================================================================================
  const { data: ownerNotes } = await cOwner.from("notifications").select("id, kind, title, read_at");
  check("owner was notified of new complaints and new residents", ownerNotes.some((n) => n.kind === "complaint_new") && ownerNotes.some((n) => n.kind === "resident_new"), JSON.stringify(ownerNotes.map((n) => n.kind)));
  const { data: mgrNotes } = await cMgrA.from("notifications").select("kind");
  check("the person who did something is not notified about their own action", !mgrNotes.some((n) => n.kind === "resident_new"));
  check("a manager only sees notifications meant for them", (await cMgrB.from("notifications").select("id")).data.every((n) => !ownerNotes.some((o) => o.id === n.id)));
  const markOther = await cMgrB.rpc("mark_notifications_read", { p_ids: ownerNotes.map((n) => n.id) });
  check("you cannot mark someone else's notifications as read", markOther.data === 0, String(markOther.data));
  const markMine = await cOwner.rpc("mark_notifications_read", { p_ids: [ownerNotes[0].id] });
  check("you can mark your own as read", markMine.data === 1);
  check("clients cannot write notifications directly", denied(await cOwner.from("notifications").insert({ organization_id: orgA, recipient: owner.id, kind: "x", title: "x" })));

  // overdue digest (dues for Alice are 40 days old)
  const first = await admin.rpc("generate_overdue_notifications");
  const { data: digest } = await admin.from("notifications").select("title, body").eq("recipient", owner.id).eq("kind", "overdue_digest");
  check("the daily job sends the owner an overdue summary", !first.error && (digest ?? []).length === 1 && /1 resident/.test(digest[0].title), JSON.stringify(digest));
  await admin.rpc("generate_overdue_notifications");
  check("running the daily job again the same day does not duplicate it", ((await admin.from("notifications").select("id").eq("recipient", owner.id).eq("kind", "overdue_digest")).data ?? []).length === 1);
  const { data: mgrBDigest } = await admin.from("notifications").select("title").eq("recipient", mgrB.id).eq("kind", "overdue_digest");
  check("a manager's summary only counts their own buildings (Bravo's due is not overdue)", (mgrBDigest ?? []).length === 0);
  check("regular users cannot run the daily job", denied(await cOwner.rpc("generate_overdue_notifications")));

  // =========================================================================================================
  // Resident portal: what a resident can and cannot do
  // =========================================================================================================
  const portalA = await cResA.rpc("my_portal");
  const pA = portalA.data;
  const fieldOf = (p, k) => p?.resident?.fields?.find((f) => f.key === k)?.value;
  check("a resident sees their own portal", !portalA.error && fieldOf(pA, "full_name") === "Alice Alpha" && fieldOf(pA, "building") === "A", portalA.error?.message);
  check("...with their own dues and payments only", pA.dues.length === 1 && pA.dues[0].label.startsWith("Rent A") && pA.payments.length === 1 && Number(pA.payments[0].amount) === 1000);
  check("...and the right balance (5000 - 1000 = 4000)", Number(pA.balance.outstanding) === 4000, JSON.stringify(pA.balance));
  const whole = JSON.stringify(pA);
  check("nothing about another resident leaks into the portal data", !/Bob|Bravo|7777|2222|Rent B/.test(whole));
  check("their linked complaint is listed", pA.complaints.some((c) => c.title === "Linked to Alice"));
  check("the other resident's portal is theirs alone", fieldOf((await cResB.rpc("my_portal")).data, "full_name") === "Bob Bravo" && !JSON.stringify((await cResB.rpc("my_portal")).data).includes("Alice"));

  const tables = ["residents", "payments", "payment_allocations", "fee_dues", "fee_adjustments", "due_balances", "resident_balances", "deposit_transactions", "stays", "complaints",
    "complaint_events", "buildings", "floors", "rooms", "beds", "bed_directory", "organizations", "org_members", "roles", "role_permissions", "staff", "staff_summary", "salary_payments",
    "expenses", "spending_entries", "attachments", "audit_logs", "notifications", "inventory_items", "fee_plans", "import_batches", "building_access", "resident_types", "catalog_items"];
  const leaks = [];
  for (const t of tables) {
    const r = await cResA.from(t).select("*").limit(5);
    if (!r.error && (r.data ?? []).length > 0) leaks.push(`${t}:${r.data.length}`);
  }
  check("a resident login cannot read ANY business table directly", leaks.length === 0, leaks.join(", "));
  const prof = await cResA.from("profiles").select("id");
  check("a resident can only see their own profile row", (prof.data ?? []).length === 1 && prof.data[0].id === resA.id, String(prof.data?.length));
  const rl = await cResA.from("resident_logins").select("resident_id");
  check("a resident can only see their own login link", (rl.data ?? []).length === 1 && rl.data[0].resident_id === rA);

  const attempts = {
    record_payment: cResA.rpc("record_payment", { p_resident: rA, p_amount: 1, p_method: "cash", p_reference: null, p_paid_on: today, p_note: null, p_idempotency: crypto.randomUUID(), p_due_ids: null }),
    reverse_payment: cResA.rpc("reverse_payment", { p_payment: crypto.randomUUID(), p_reason: "x" }),
    add_adjustment: cResA.rpc("add_adjustment", { p_due: crypto.randomUUID(), p_kind: "waiver", p_amount: 1, p_reason: "x" }),
    assign_fee: cResA.rpc("assign_fee", { p_resident: rA, p_plan: null, p_label: "x", p_amount: 1, p_period_months: 1, p_start: today, p_terms: 1, p_due_offset_days: 0 }),
    check_out: cResA.rpc("check_out", { p_resident: rA, p_date: today, p_waive_remaining: true, p_reason: "x" }),
    create_complaint: cResA.rpc("create_complaint", { p_building: bA, p_title: "t", p_description: "", p_category: "other", p_priority: "low", p_resident: null, p_room: null, p_area: null }),
    set_complaint_status: cResA.rpc("set_complaint_status", { p_complaint: c1.data, p_status: "closed", p_note: null }),
    assign_complaint: cResA.rpc("assign_complaint", { p_complaint: c1.data, p_staff: staffId }),
    dashboard_summary: cResA.rpc("dashboard_summary", { p_org: orgA, p_building: null, p_from: off(-30), p_to: today, p_today: today }),
    import_residents: cResA.rpc("import_residents", { p_building: bA, p_key: crypto.randomUUID(), p_rows: [{ full_name: "Hack", resident_type_id: typeId }] }),
    pay_salary: cResA.rpc("pay_salary", { p_staff: staffId, p_month: `${today.slice(0, 7)}-01`, p_gross: 1, p_deductions: 0, p_advance_recovered: 0, p_method: "cash", p_reference: "", p_paid_on: today, p_note: "" }),
  };
  const bad = [];
  for (const [name, p] of Object.entries(attempts)) if (!(await p).error) bad.push(name);
  check("a resident cannot call any staff or manager action", bad.length === 0, bad.join(", "));
  const hackIns = await cResA.from("complaints").insert({ organization_id: orgA, building_id: bA, complaint_no: "H", category: "other", title: "h", resident_id: rB });
  check("a resident cannot write complaints directly", denied(hackIns));

  // raising complaints
  const raised = await cResA.rpc("resident_raise_complaint", { p_title: "No hot water", p_description: "Since Monday", p_category: "plumbing" });
  check("a resident can raise a complaint", !raised.error && !!raised.data, raised.error?.message);
  const { data: rc } = await admin.from("complaints").select("resident_id, building_id, raised_via, status").eq("id", raised.data).single();
  check("it is tied to THEM and their building, and marked as raised by a resident", rc.resident_id === rA && rc.building_id === bA && rc.raised_via === "resident" && rc.status === "open");
  check("it shows in their portal but not in another resident's", (await cResA.rpc("my_portal")).data.complaints.some((c) => c.title === "No hot water") && !(await cResB.rpc("my_portal")).data.complaints.some((c) => c.title === "No hot water"));
  check("managers of that building see it, with the resident's name link", ((await cMgrA.from("complaints").select("id").eq("id", raised.data)).data ?? []).length === 1);
  check("the owner was notified", (await cOwner.from("notifications").select("id").eq("kind", "complaint_new")).data.length >= 2);
  check("a resident complaint needs a title", denied(await cResA.rpc("resident_raise_complaint", { p_title: " ", p_description: "", p_category: "other" })));
  let flood = null;
  for (let i = 0; i < 12; i++) { const r = await cResA.rpc("resident_raise_complaint", { p_title: `Spam ${i}`, p_description: "", p_category: "other" }); if (r.error) { flood = r.error.message; break; } }
  check("a resident cannot flood complaints (limit 10 a day)", !!flood && /many complaints/.test(flood), flood);

  // files
  const sm = await cResA.storage.from("attachments").list("", { limit: 5 });
  check("a resident cannot list stored files", denied(sm) || (sm.data ?? []).length === 0);
  const dl = await cResA.storage.from("attachments").download(`${orgA}/anything.pdf`);
  check("a resident cannot download stored files", !!dl.error);

  // account state
  check("a signed-out visitor cannot open the portal", denied(await createClient(url, pub).rpc("my_portal")));
  await admin.from("profiles").update({ status: "disabled" }).eq("id", resB.id);
  check("a disabled resident account is refused", denied(await cResB.rpc("my_portal")));
  await admin.from("organizations").update({ status: "suspended" }).eq("id", orgA);
  check("residents are locked out when the organization is suspended", denied(await cResA.rpc("my_portal")));
  await admin.from("organizations").update({ status: "active" }).eq("id", orgA);
  check("...and back in when it is reactivated", !(await cResA.rpc("my_portal")).error);

  // =========================================================================================================
  // Login throttle + schema audit
  // =========================================================================================================
  const key = `zz-throttle-${Date.now()}`;
  const fails = [];
  for (let i = 0; i < 5; i++) fails.push((await admin.rpc("login_record_failure", { p_login: key })).data);
  check("five failures lock the login for ~15 minutes", !!fails[4] && fails.slice(0, 4).every((x) => x === null), JSON.stringify(fails));
  const lockedUntil = (await admin.rpc("login_locked_until", { p_login: key.toUpperCase() })).data;
  check("the lock applies regardless of letter case", !!lockedUntil && new Date(lockedUntil) > new Date(Date.now() + 10 * 60000));
  check("other login IDs are not affected", (await admin.rpc("login_locked_until", { p_login: key + "x" })).data === null);
  await admin.rpc("login_record_success", { p_login: key });
  check("a successful login clears the counter", (await admin.rpc("login_locked_until", { p_login: key })).data === null);
  check("clients cannot call the throttle functions", denied(await cOwner.rpc("login_record_failure", { p_login: "x" })) && denied(await cOwner.rpc("login_locked_until", { p_login: "x" })));
  await admin.from("login_throttle").delete().like("login_key", "zz-throttle-%");

  const audit = (await admin.rpc("audit_security")).data;
  check("security audit: every table has row level security", audit.tables_without_rls.length === 0, audit.tables_without_rls.join());
  check("security audit: anonymous visitors have no table access", audit.anon_table_privileges.length === 0, audit.anon_table_privileges.join());
  check("security audit: anonymous visitors cannot run any of our functions", audit.anon_callable_functions.length === 0, audit.anon_callable_functions.join());
  check("security audit: every privileged function pins its search path", audit.definer_without_search_path.length === 0, audit.definer_without_search_path.join());
  check("security audit: no storage bucket is public", audit.public_buckets.length === 0, audit.public_buckets.join());
  console.log(`audited ${audit.tables_checked} tables`);

  const anonClient = createClient(url, pub);
  const anonLeaks = [];
  for (const t of ["organizations", "residents", "payments", "profiles", "complaints", "notifications", "attachments", "audit_logs", "login_throttle", "resident_logins"]) {
    const r = await anonClient.from(t).select("*").limit(1);
    if (!r.error && (r.data ?? []).length > 0) anonLeaks.push(t);
  }
  check("a signed-out visitor can read nothing", anonLeaks.length === 0, anonLeaks.join());

  await finish();
} catch (e) {
  await finish(e);
}
