// Creates a populated demo organization so the app can be explored (and screenshotted) with realistic data.
// Usage:  npm run seed:demo            (refuses if the demo already exists)
//         npm run seed:demo -- --reset (deletes the demo organization and its logins, then recreates it)
// Demo logins (printed at the end):  demo-owner / demo-manager, password below.
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const pub = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const SLUG = "demo-sunrise";
const PASSWORD = "Demo@12345";
const OWNER = "demo-owner";
const MANAGER = "demo-manager";
const RESIDENT_ID = "demo-resident";
const reset = process.argv.includes("--reset");

// deterministic "random" so the demo looks the same every time
let seed = 20261202;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));

const DAY = 86400000;
const todayD = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
const off = (n) => new Date(todayD.getTime() + n * DAY).toISOString().slice(0, 10);
const monthStart = (back) => new Date(Date.UTC(todayD.getUTCFullYear(), todayD.getUTCMonth() - back, 1)).toISOString().slice(0, 10);

const must = (label, r) => { if (r.error) throw new Error(`${label}: ${r.error.message}`); return r.data; };

async function removeDemo() {
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 200 });
  for (const u of users.users.filter((x) => [OWNER, MANAGER, RESIDENT_ID].some((l) => x.email === `${l}@login.invalid`))) await admin.auth.admin.deleteUser(u.id);
  await admin.from("organizations").delete().eq("slug", SLUG);
}

const existing = (await admin.from("organizations").select("id").eq("slug", SLUG).maybeSingle()).data;
if (existing && !reset) { console.log(`The demo organization already exists. Run with --reset to rebuild it.\nLogin: ${OWNER} / ${PASSWORD}`); process.exit(0); }
if (reset) await removeDemo();

async function makeUser(loginId, fullName) {
  const { data, error } = await admin.auth.admin.createUser({ email: `${loginId}@login.invalid`, password: PASSWORD, email_confirm: true });
  if (error) throw new Error(`user ${loginId}: ${error.message}`);
  must("profile", await admin.from("profiles").insert({ id: data.user.id, login_id: loginId, full_name: fullName, must_change_password: false }));
  return data.user.id;
}
const signIn = async (loginId) => {
  const c = createClient(url, pub, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email: `${loginId}@login.invalid`, password: PASSWORD });
  if (error) throw new Error(error.message);
  return c;
};

console.log("Creating demo organization…");
const org = must("org", await admin.from("organizations").insert({
  name: "Sunrise PG & Hostels", slug: SLUG, address: "14 MG Road", city: "Bengaluru", state: "Karnataka", pincode: "560001",
  expected_building_count: 2, avg_strength: 60,
}).select("id").single()).id;
const ownerId = await makeUser(OWNER, "Meera Nair");
const mgrId = await makeUser(MANAGER, "Arun Kumar");
const roleId = async (n) => must("role", await admin.from("roles").select("id").eq("organization_id", org).eq("name", n).single()).id;
must("owner", await admin.from("org_members").insert({ organization_id: org, profile_id: ownerId, role_id: await roleId("Owner") }));
const mgrMember = must("manager", await admin.from("org_members").insert({ organization_id: org, profile_id: mgrId, role_id: await roleId("Manager") }).select("id").single()).id;
const c = await signIn(OWNER);

const layout = (floors, rooms, bedsPer) => ({
  floors: Array.from({ length: floors }, (_, f) => ({
    label: f === 0 ? "Ground" : `Floor ${f}`,
    rooms: Array.from({ length: rooms }, (_, r) => ({ label: String((f + 1) * 100 + r + 1), beds: Array.from({ length: bedsPer[(f + r) % bedsPer.length] }, (_, b) => String.fromCharCode(65 + b)) })),
  })),
});
const b1 = must("b1", await c.rpc("create_building_with_layout", { p_org: org, p_name: "Sunrise Boys PG", p_code: "SBP", p_address: "14 MG Road, Bengaluru", p_layout: layout(3, 5, [2, 3, 2, 4]) }));
const b2 = must("b2", await c.rpc("create_building_with_layout", { p_org: org, p_name: "Lotus Ladies PG", p_code: "LLP", p_address: "22 Church Street, Bengaluru", p_layout: layout(2, 4, [2, 3]) }));
must("access", await c.rpc("set_member_buildings", { p_member: mgrMember, p_buildings: [b1] }));

const types = must("types", await c.from("resident_types").select("id, name").eq("organization_id", org));
const tid = (n) => types.find((t) => t.name === n).id;
const beds = must("beds", await c.from("bed_directory").select("bed_id, building_id").eq("organization_id", org));
const freeBeds = { [b1]: beds.filter((b) => b.building_id === b1).map((b) => b.bed_id), [b2]: beds.filter((b) => b.building_id === b2).map((b) => b.bed_id) };

const boys = ["Rahul Sharma", "Vikram Singh", "Aditya Verma", "Karthik Reddy", "Suresh Babu", "Manoj Patil", "Arjun Menon", "Nitin Joshi", "Rohan Gupta", "Deepak Yadav", "Sanjay Iyer", "Pranav Desai", "Harish Rao", "Imran Khan", "Gokul Krishnan", "Abhishek Jain", "Naveen Kumar", "Siddharth Roy", "Tarun Mehta", "Yogesh Naik"];
const girls = ["Priya Nair", "Ananya Reddy", "Divya Sharma", "Sneha Patil", "Kavya Menon", "Pooja Singh", "Neha Gupta", "Lakshmi Iyer", "Ritu Verma", "Swathi Rao", "Meghana Joshi", "Aishwarya K", "Shruti Desai", "Bhavana Naik"];

const residents = [];
const make = async (name, building, kind) => {
  const type = kind === "food" ? tid("Food only") : kind === "stay" ? tid("Stay only") : tid("Stay + Food");
  const join = off(-int(20, 140));
  const phone = `9${int(100000000, 899999999)}`;
  const r = must("resident", await c.from("residents").insert({ organization_id: org, building_id: building, resident_type_id: type, full_name: name, phone, guardian_name: `${name.split(" ")[1] ?? "Parent"} Sr`, guardian_phone: `9${int(100000000, 899999999)}`, join_date: join }).select("id").single()).id;
  if (kind !== "food" && freeBeds[building].length) must("check_in", await c.rpc("check_in", { p_resident: r, p_bed: freeBeds[building].shift(), p_start: join }));
  residents.push({ id: r, building, kind, join });
};
for (const n of boys) await make(n, b1, rnd() < 0.12 ? "food" : rnd() < 0.2 ? "stay" : "both");
for (const n of girls) await make(n, b2, rnd() < 0.1 ? "food" : "both");
console.log(`  ${residents.length} residents`);

// fees: a few months of rent / food, some paid, some overdue
for (const r of residents) {
  const start = monthStart(Math.min(3, Math.floor((todayD - new Date(r.join)) / (30 * DAY))));
  const stay = r.kind !== "food", food = r.kind !== "stay";
  if (stay) must("rent", await c.rpc("assign_fee", { p_resident: r.id, p_plan: null, p_label: "Rent", p_amount: pick([6000, 7000, 8000, 9000]), p_period_months: 1, p_start: start, p_terms: 4, p_due_offset_days: 4 }));
  if (food) must("food", await c.rpc("assign_fee", { p_resident: r.id, p_plan: null, p_label: "Food", p_amount: 3000, p_period_months: 1, p_start: start, p_terms: 4, p_due_offset_days: 4 }));
  if (rnd() < 0.7) must("deposit", await c.rpc("record_deposit", { p_resident: r.id, p_kind: "received", p_amount: pick([5000, 8000, 10000]), p_method: pick(["cash", "upi"]), p_reference: "", p_date: r.join, p_note: "Security deposit" }));
}
// payments: most residents pay what is due so far, a few fall behind
let n = 0;
for (const r of residents) {
  const { data: dues } = await c.from("due_balances").select("due_id, due_date, outstanding").eq("resident_id", r.id).gt("outstanding", 0).lt("due_date", off(1)).order("due_date");
  const behind = rnd() < 0.3;
  const toPay = (dues ?? []).slice(0, behind ? Math.max(0, (dues ?? []).length - int(1, 3)) : (dues ?? []).length);
  for (const d of toPay) {
    const key = crypto.randomUUID();
    const paidOn = new Date(Math.min(todayD.getTime(), new Date(d.due_date).getTime() + int(0, 6) * DAY)).toISOString().slice(0, 10);
    must("pay", await c.rpc("record_payment", { p_resident: r.id, p_amount: Number(d.outstanding), p_method: pick(["upi", "upi", "cash", "bank_transfer"]), p_reference: "", p_paid_on: paidOn, p_note: "", p_idempotency: key, p_due_ids: [d.due_id] }));
    n++;
  }
}
// a handful of late payers settle their oldest overdue due today / yesterday, so this month shows collections
let late = 0;
for (const r of residents) {
  if (late >= 12) break;
  const { data: overdue } = await c.from("due_balances").select("due_id, outstanding").eq("resident_id", r.id).gt("outstanding", 0).lt("due_date", off(0)).order("due_date").limit(1);
  if (!overdue?.length || rnd() < 0.4) continue;
  must("late pay", await c.rpc("record_payment", { p_resident: r.id, p_amount: Number(overdue[0].outstanding), p_method: pick(["upi", "cash"]), p_reference: "", p_paid_on: off(-int(0, 1)), p_note: "", p_idempotency: crypto.randomUUID(), p_due_ids: [overdue[0].due_id] }));
  late++; n++;
}
console.log(`  ${n} payments`);

// expenses and staff
const cats = must("cats", await c.from("expense_categories").select("id, name").eq("organization_id", org));
const cat = (n) => (cats.find((x) => x.name === n) ?? cats[0]).id;
const exp = [["Electricity", "Electricity bill", 18500, "BESCOM"], ["Internet", "Broadband", 1800, "ACT Fibernet"], ["Groceries", "Monthly grocery", 42000, "Reliance Fresh"], ["Repairs", "Plumbing repair", 3200, "Local plumber"], ["Cleaning", "Cleaning supplies", 2400, "Supermart"], ["Water", "Water tanker", 4500, "City Water"]];
for (let m = 0; m < 4; m++) {
  for (const [k, title, amt, vendor] of exp) {
    if (rnd() < 0.2) continue;
    must("expense", await c.rpc("record_expense", { p_org: org, p_building: rnd() < 0.5 ? b1 : null, p_category: cat(k), p_title: title, p_amount: Math.round(amt * (0.9 + rnd() * 0.25)), p_date: off(-(m * 30 + int(0, 25))), p_vendor: vendor, p_method: pick(["upi", "cash", "bank_transfer"]), p_reference: "", p_note: "" }));
  }
}
const staff = [["Ramesh Babu", "Warden", 18000, [b1]], ["Lakshmi Devi", "Cook", 14000, [b1, b2]], ["Santosh Kumar", "Security", 12000, [b1]], ["Geeta Rani", "Housekeeping", 10000, [b2]]];
for (const [name, title, sal, bl] of staff) {
  const id = must("staff", await c.rpc("create_staff", { p_org: org, p_full_name: name, p_phone: `9${int(100000000, 899999999)}`, p_job_title: title, p_joining_date: off(-300), p_monthly_salary: sal, p_building_ids: bl }));
  for (let m = 2; m >= 0; m--) {
    if (m === 0 && rnd() < 0.5) continue;
    must("salary", await c.rpc("pay_salary", { p_staff: id, p_month: monthStart(m), p_gross: sal, p_deductions: 0, p_advance_recovered: 0, p_method: "bank_transfer", p_reference: "", p_paid_on: off(-m * 30 + 1 > 0 ? 0 : -m * 30 + 1), p_note: "" }));
  }
}
console.log("  staff, expenses");

// complaints at different stages, and one resident with a portal login
const staffRows = must("staff rows", await c.from("staff").select("id, full_name").eq("organization_id", org));
const fixer = staffRows.find((s) => s.full_name === "Ramesh Babu").id;
const complaints = [
  ["Tap leaking in Room 101", "plumbing", "high", "assign"], ["Wi-Fi is very slow in the evening", "internet", "normal", "progress"],
  ["Bulb not working in corridor", "electrical", "low", "resolved"], ["Food quality needs improvement", "food", "normal", "open"], ["Geyser not heating", "plumbing", "urgent", "open"],
];
for (const [title, category, priority, stage] of complaints) {
  const id = must("complaint", await c.rpc("create_complaint", { p_building: b1, p_title: title, p_description: "Reported by the warden", p_category: category, p_priority: priority, p_resident: null, p_room: null, p_area: null }));
  if (stage !== "open") must("assign", await c.rpc("assign_complaint", { p_complaint: id, p_staff: fixer }));
  if (stage === "progress" || stage === "resolved") must("progress", await c.rpc("set_complaint_status", { p_complaint: id, p_status: "in_progress", p_note: "Working on it" }));
  if (stage === "resolved") { must("cost", await c.rpc("set_complaint_cost", { p_complaint: id, p_amount: 350, p_note: "New bulb and labour" })); must("resolve", await c.rpc("set_complaint_status", { p_complaint: id, p_status: "resolved", p_note: "Replaced" })); }
}
const portalRes = residents.find((r) => r.building === b1 && r.kind !== "food");
const RESIDENT = "demo-resident";
const resUserId = await makeUser(RESIDENT, "Rahul Sharma");
must("resident login", await admin.from("profiles").update({ must_change_password: false }).eq("id", resUserId));
must("resident link", await admin.from("resident_logins").insert({ profile_id: resUserId, organization_id: org, building_id: b1, resident_id: portalRes.id }));
const cRes = await signIn(RESIDENT);
must("resident complaint", await cRes.rpc("resident_raise_complaint", { p_title: "Fan makes a noise at night", p_description: "Started this week", p_category: "furniture" }));
await admin.rpc("generate_overdue_notifications");
console.log("  complaints, resident login, notifications");
console.log(`\nDemo ready.\n  URL:      http://localhost:3000   (organization: Sunrise PG & Hostels)\n  Owner:    ${OWNER} / ${PASSWORD}\n  Manager:  ${MANAGER} / ${PASSWORD}   (only sees Sunrise Boys PG)
  Resident: ${RESIDENT} / ${PASSWORD}   (the resident portal at /me)`);
