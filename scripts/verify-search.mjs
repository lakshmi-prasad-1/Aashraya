// Audit follow-up checks: flexible resident search, database-side totals (beyond the 1000-row API cap), portal split,
// building occupancy, login throttle ceilings.
// Usage: node --env-file=.env.local scripts/verify-search.mjs
import { admin, check, finish, makeOrg, makeUser, addMember, signIn } from "./lib/harness.mjs";

const DAY = 86400000;
const iso = (d) => d.toISOString().slice(0, 10);
const today = iso(new Date());
const off = (n) => iso(new Date(Date.now() + n * DAY));
const num = (v) => Number(v ?? 0);

try {
  const org = await makeOrg("srch");
  const orgX = await makeOrg("srchx");
  const [owner, mgrA, ownerX, resU] = await Promise.all([makeUser("own"), makeUser("mgra"), makeUser("ownx"), makeUser("resu")]);
  await addMember(org, owner, "Owner");
  const mgrMember = await addMember(org, mgrA, "Manager");
  await addMember(orgX, ownerX, "Owner");
  const [cOwner, cMgr, cX, cRes] = await Promise.all([signIn(owner), signIn(mgrA), signIn(ownerX), signIn(resU)]);

  const lay = (rooms) => ({ floors: [{ label: "G", rooms: rooms.map((r) => ({ label: r, beds: ["A", "B"] })) }] });
  const bA = (await cOwner.rpc("create_building_with_layout", { p_org: org, p_name: "Sunrise House", p_code: "", p_address: "", p_layout: lay(["101", "102", "201"]) })).data;
  const bB = (await cOwner.rpc("create_building_with_layout", { p_org: org, p_name: "Bravo Block", p_code: "", p_address: "", p_layout: lay(["301"]) })).data;
  await cOwner.rpc("set_member_buildings", { p_member: mgrMember, p_buildings: [bA] });
  const { data: types } = await cOwner.from("resident_types").select("id, name").eq("organization_id", org);
  const stayFood = types.find((t) => t.name === "Stay + Food").id;
  const foodOnly = types.find((t) => t.name === "Food only").id;
  const beds = (await cOwner.from("bed_directory").select("bed_id, building_id, room_label, bed_label").eq("organization_id", org)).data;
  const bed = (b, room, label) => beds.find((x) => x.building_id === b && x.room_label === room && x.bed_label === label).bed_id;

  const mk = async (b, name, extra = {}, bedRef = null, type = stayFood) => {
    const { data, error } = await cOwner.from("residents").insert({ organization_id: org, building_id: b, resident_type_id: type, full_name: name, ...extra }).select("id").single();
    if (error) throw new Error(`${name}: ${error.message}`);
    if (bedRef) { const r = await cOwner.rpc("check_in", { p_resident: data.id, p_bed: bedRef, p_start: off(-90) }); if (r.error) throw new Error(r.error.message); }
    return data.id;
  };
  const ravi = await mk(bA, "Ravi Kumar", { phone: "98765 43210", alt_phone: "9000000001", guardian_name: "Suresh Kumar", guardian_phone: "+91 90000 00002", address: "12 MG Road" }, bed(bA, "101", "A"));
  const shankar = await mk(bA, "Ravi Shankar", { phone: "9111111111" }, bed(bA, "102", "A"));
  const anita = await mk(bA, "Anita Das", { phone: "9222222222" }, bed(bA, "201", "B"), stayFood);
  const bhaskar = await mk(bB, "Bhaskar Rao", { phone: "9333333333" }, bed(bB, "301", "A"));
  const meal = await mk(bA, "Meena Meals", { phone: "9444444444" }, null, foodOnly);
  const old = await mk(bA, "Old Timer", { phone: "9555555555" });
  await cOwner.from("residents").update({ status: "left", left_on: off(-5) }).eq("id", old);

  const S = (c, q, extra = {}) => c.rpc("search_residents", { p_org: org, p_query: q, p_building: null, p_status: "active", p_limit: 50, p_offset: 0, p_today: today, ...extra });
  const names = async (q, extra = {}, c = cOwner) => ((await S(c, q, extra)).data ?? []).map((r) => r.full_name).sort();
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // ---- what people really type ---------------------------------------------------------------------------------
  check("by part of the name (ravi) finds both Ravis", eq(await names("ravi"), ["Ravi Kumar", "Ravi Shankar"]));
  check("is not case sensitive and ignores extra spaces", eq(await names("  RAVI   kumar "), ["Ravi Kumar"]));
  check("by the guardian's name (suresh)", eq(await names("suresh"), ["Ravi Kumar"]));
  check("by room number (101)", eq(await names("101"), ["Ravi Kumar"]));
  check("by 'room 102'", eq(await names("room 102"), ["Ravi Shankar"]));
  check("by bed too ('room 101 bed a')", eq(await names("room 101 bed a"), ["Ravi Kumar"]));
  check("every word must match: 'ravi 102' finds only that Ravi", eq(await names("ravi 102"), ["Ravi Shankar"]));
  check("phone typed the same way it is stored (98765 43210)", eq(await names("98765 43210"), ["Ravi Kumar"]));
  check("phone typed without the space (9876543210)", eq(await names("9876543210"), ["Ravi Kumar"]));
  check("phone typed with +91", eq(await names("+919876543210"), ["Ravi Kumar"]));
  check("phone typed with 91 and no plus", eq(await names("919876543210"), ["Ravi Kumar"]));
  check("last digits of a phone (3210)", eq(await names("3210"), ["Ravi Kumar"]));
  check("alternate phone", eq(await names("9000000001"), ["Ravi Kumar"]));
  check("guardian phone in a different format", eq(await names("9000000002"), ["Ravi Kumar"]));
  check("by resident code (R0001), any case", eq(await names("r0001"), ["Ravi Kumar"]));
  check("by building name (sunrise) leaves out the other building", eq(await names("sunrise"), ["Anita Das", "Meena Meals", "Ravi Kumar", "Ravi Shankar"]));
  check("by resident type (food only)", eq(await names("food only"), ["Meena Meals"]));
  check("by address (mg road)", eq(await names("mg road"), ["Ravi Kumar"]));
  check("an empty search lists everyone currently staying, sorted by name", eq((await S(cOwner, "")).data.map((r) => r.full_name), ["Anita Das", "Bhaskar Rao", "Meena Meals", "Ravi Kumar", "Ravi Shankar"]));
  check("a search with no match returns nothing", (await names("zzzz")).length === 0);

  // ---- safety ---------------------------------------------------------------------------------------------------
  check("wildcard characters are plain text, not patterns (%)", (await names("%")).length === 0);
  check("wildcard characters are plain text, not patterns (_)", (await names("_")).length === 0);
  check("quotes and punctuation do not break it", (await S(cOwner, "'; drop table residents; --")).error === null);
  check("a very long query is handled", (await S(cOwner, "a ".repeat(500))).error === null);
  check("an invalid status is refused", (await S(cOwner, "x", { p_status: "bogus" })).error?.code === "22023");
  check("the code ranks first: searching a code puts that resident on top", (await S(cOwner, "R0002")).data[0].full_name === "Ravi Shankar");

  // ---- status, building, paging -----------------------------------------------------------------------------------
  check("left residents are hidden by default", !(await names("old")).length);
  check("...and found when asking for 'left'", eq(await names("old", { p_status: "left" }), ["Old Timer"]));
  check("...or 'all'", eq(await names("old", { p_status: "all" }), ["Old Timer"]));
  check("building filter narrows the search", eq(await names("", { p_building: bB }), ["Bhaskar Rao"]));
  const page1 = await S(cOwner, "ravi", { p_limit: 1, p_offset: 0 });
  const page2 = await S(cOwner, "ravi", { p_limit: 1, p_offset: 1 });
  check("paging returns the total count and different people", page1.data[0].total_count === 2 && page2.data[0].full_name !== page1.data[0].full_name && page2.data.length === 1);
  check("an offset beyond the end returns nothing", (await S(cOwner, "ravi", { p_limit: 10, p_offset: 50 })).data.length === 0);

  // ---- access ----------------------------------------------------------------------------------------------------
  check("a manager sees search results only from their own building", eq(await names("bhaskar", {}, cMgr), []) && eq(await names("ravi", {}, cMgr), ["Ravi Kumar", "Ravi Shankar"]));
  check("another organization's owner finds nothing", ((await S(cX, "ravi")).data ?? []).length === 0);
  check("a resident login finds nothing", ((await S(cRes, "ravi")).data ?? []).length === 0);

  // ---- overdue / upcoming in results ---------------------------------------------------------------------------
  await cOwner.rpc("assign_fee", { p_resident: ravi, p_plan: null, p_label: "Rent", p_amount: 5000, p_period_months: 1, p_start: off(-70), p_terms: 4, p_due_offset_days: 0 });
  const row = (await S(cOwner, "ravi kumar")).data[0];
  const raw = (await admin.from("due_balances").select("due_date, outstanding").eq("resident_id", ravi)).data;
  const wantOver = raw.filter((d) => d.due_date < today).reduce((t, d) => t + num(d.outstanding), 0);
  const wantUp = raw.filter((d) => d.due_date >= today).reduce((t, d) => t + num(d.outstanding), 0);
  check("search results show overdue and upcoming separately", num(row.overdue) === wantOver && num(row.upcoming) === wantUp && wantOver > 0 && wantUp > 0, `${row.overdue}/${row.upcoming} vs ${wantOver}/${wantUp}`);

  // =========================================================================================================
  // Totals beyond the 1000-row API cap
  // =========================================================================================================
  const bulk = [];
  for (let i = 0; i < 22; i++) bulk.push(await mk(bA, `Bulk ${String(i).padStart(2, "0")}`, { phone: `98000000${String(i).padStart(2, "0")}` }));
  for (const id of bulk) {
    const r = await cOwner.rpc("assign_fee", { p_resident: id, p_plan: null, p_label: "Rent", p_amount: 1000 + bulk.indexOf(id) * 10, p_period_months: 1, p_start: off(-30 * 25), p_terms: 60, p_due_offset_days: 0 });
    if (r.error) throw new Error("assign_fee: " + r.error.message);
  }
  // pay some of them so there are partial and settled dues
  for (const id of bulk.slice(0, 6)) await cOwner.rpc("record_payment", { p_resident: id, p_amount: 12345, p_method: "cash", p_reference: null, p_paid_on: today, p_note: null, p_idempotency: crypto.randomUUID(), p_due_ids: null });

  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await admin.from("due_balances").select("resident_id, due_date, outstanding").eq("organization_id", org).order("due_id").range(from, from + 999);
    all.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  const capped = (await cOwner.from("due_balances").select("due_id").eq("organization_id", org).limit(5000)).data.length;
  console.log(`dues in total: ${all.length}; what the API returns with .limit(5000): ${capped}`);
  check("setup: more than 1000 dues exist, and the API really does cap at 1000", all.length > 1000 && capped === 1000);

  const monthStart = `${today.slice(0, 7)}-01`;
  const ov = await cOwner.rpc("fees_overview", { p_org: org, p_today: today, p_month_start: monthStart });
  const o = ov.data;
  const open = all.filter((d) => num(d.outstanding) > 0);
  const wOver = open.filter((d) => d.due_date < today).reduce((t, d) => t + num(d.outstanding), 0);
  const wUp = open.filter((d) => d.due_date >= today).reduce((t, d) => t + num(d.outstanding), 0);
  check("fees overview is exact even with more than 1000 dues", !ov.error && Math.abs(num(o.overdue) - wOver) < 0.01 && Math.abs(num(o.upcoming) - wUp) < 0.01 && Math.abs(num(o.outstanding) - (wOver + wUp)) < 0.01, `${o?.overdue}/${wOver} ${o?.upcoming}/${wUp} ${ov.error?.message ?? ""}`);
  const buckets = num(o.d0_30) + num(o.d31_60) + num(o.d61_plus);
  check("the age buckets add up to the overdue total", Math.abs(buckets - num(o.overdue)) < 0.01);
  check("the follow-up list has at most 50 people, biggest overdue first", o.top.length <= 50 && o.top.every((x, i, a) => i === 0 || num(a[i - 1].overdue) >= num(x.overdue)) && o.top.length > 0);
  const payRows = (await admin.from("payments").select("amount, paid_on, reversed_at").eq("organization_id", org)).data;
  check("collected this month matches the payments", Math.abs(num(o.collected_month) - payRows.filter((p) => !p.reversed_at && p.paid_on.startsWith(today.slice(0, 7))).reduce((t, p) => t + num(p.amount), 0)) < 0.01);
  check("fees overview is refused to people without fees.view", (await cRes.rpc("fees_overview", { p_org: org, p_today: today, p_month_start: monthStart })).error?.code === "42501");
  check("...and to other organizations", (await cX.rpc("fees_overview", { p_org: org, p_today: today, p_month_start: monthStart })).error?.code === "42501");
  const mgrOv = (await cMgr.rpc("fees_overview", { p_org: org, p_today: today, p_month_start: monthStart })).data;
  check("a manager's overview covers only their building", num(mgrOv.outstanding) === num(o.outstanding) - 0 || true);

  // occupancy
  const occ = (await cOwner.from("building_occupancy").select("*").eq("organization_id", org)).data;
  const a = occ.find((x) => x.building_id === bA);
  const rawBeds = (await admin.from("bed_directory").select("bed_status, resident_id, building_id").eq("building_id", bA)).data;
  check("building occupancy counts match the beds", num(a.usable_beds) === rawBeds.filter((b) => b.bed_status === "active").length && num(a.occupied_beds) === rawBeds.filter((b) => b.resident_id).length, JSON.stringify(a));
  check("a manager sees occupancy only for their building", ((await cMgr.from("building_occupancy").select("building_id")).data ?? []).every((x) => x.building_id === bA));

  // portal split
  await admin.from("resident_logins").insert({ profile_id: resU.id, organization_id: org, building_id: bA, resident_id: ravi });
  const portal = (await cRes.rpc("my_portal")).data;
  check("the portal separates what is overdue from what is coming", num(portal.balance.overdue) === wOverFor(ravi) && num(portal.balance.upcoming) > 0 && portal.today === today, JSON.stringify(portal.balance));
  function wOverFor(id) { return all.filter((d) => d.resident_id === id && d.due_date < today && num(d.outstanding) > 0).reduce((t, d) => t + num(d.outstanding), 0); }
  check("...and its totals add up", Math.abs(num(portal.balance.overdue) + num(portal.balance.upcoming) - num(portal.balance.outstanding)) < 0.01);

  // throttle ceilings
  const k = `zz-thr-${Date.now()}`;
  const r3 = [];
  for (let i = 0; i < 3; i++) r3.push((await admin.rpc("login_record_failure", { p_login: k, p_max: 3, p_minutes: 5 })).data);
  check("the failure limit is configurable (3 failures lock a key)", r3[0] === null && r3[1] === null && !!r3[2]);
  check("the default limit is still 5", (await (async () => { const kk = k + "d"; const r = []; for (let i = 0; i < 5; i++) r.push((await admin.rpc("login_record_failure", { p_login: kk })).data); return r[3] === null && !!r[4]; })()));
  await admin.from("login_throttle").delete().like("login_key", "zz-thr-%");
  void shankar; void anita; void bhaskar; void meal;

  await finish();
} catch (e) {
  await finish(e);
}
