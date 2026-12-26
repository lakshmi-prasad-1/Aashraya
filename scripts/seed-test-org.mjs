// Adds a large, realistic data set to the TEST organization (slug "demo-sunrise") so every screen can be exercised.
// Additive only: it never deletes anything and refuses to run against any other organization.
// Usage:  node --env-file=.env.local scripts/seed-test-org.mjs            (refuses if the org already has > 100 residents)
//         node --env-file=.env.local scripts/seed-test-org.mjs --force
// Every failed database call is counted and printed at the end: failures here are candidate bugs, not noise.
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const pub = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const SLUG = "demo-sunrise";
const OWNER = "demo-owner";
const PASSWORD = "Demo@12345";
const force = process.argv.includes("--force");

let seed = 77123;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const chance = (p) => rnd() < p;
const DAY = 86400000;
const todayD = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
const off = (n) => new Date(todayD.getTime() + n * DAY).toISOString().slice(0, 10);
const monthStart = (back) => new Date(Date.UTC(todayD.getUTCFullYear(), todayD.getUTCMonth() - back, 1)).toISOString().slice(0, 10);
const monthsBetween = (iso) => Math.max(0, (todayD.getUTCFullYear() - Number(iso.slice(0, 4))) * 12 + todayD.getUTCMonth() - (Number(iso.slice(5, 7)) - 1));

const failures = new Map();
const counts = new Map();
const ok = (k) => counts.set(k, (counts.get(k) ?? 0) + 1);
const fail = (k, msg) => { const key = `${k}: ${msg}`; failures.set(key, (failures.get(key) ?? 0) + 1); };
// run a supabase call; record result, never throw
async function step(label, p) {
  try {
    const r = await p;
    if (r.error) { fail(label, r.error.message); return null; }
    ok(label); return r.data ?? true;
  } catch (e) { fail(label, String(e.message ?? e)); return null; }
}
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const idx = i++; await fn(items[idx], idx); } }));
}

// ---- guard: only the test organization --------------------------------------------------------
const org = (await admin.from("organizations").select("id,name,slug").eq("slug", SLUG).maybeSingle()).data;
if (!org || org.name !== "Sunrise PG & Hostels") { console.error("Test organization not found. Nothing was changed."); process.exit(1); }
const { count: have } = await admin.from("residents").select("id", { count: "exact", head: true }).eq("organization_id", org.id);
if ((have ?? 0) > 100 && !force) { console.log(`Already has ${have} residents. Use --force to add more.`); process.exit(0); }

const c = createClient(url, pub, { auth: { persistSession: false } });
{ const { error } = await c.auth.signInWithPassword({ email: `${OWNER}@login.invalid`, password: PASSWORD }); if (error) throw new Error(error.message); }
const orgId = org.id;
const t0 = Date.now();

// ---- buildings and structure ------------------------------------------------------------------
const blds = (await c.from("buildings").select("id,name,code").eq("organization_id", orgId).is("archived_at", null)).data;
const b1 = blds.find((b) => b.code === "SBP").id;
const b2 = blds.find((b) => b.code === "LLP").id;
const lay = (labels, rooms, bedsPer, start) => ({ floors: labels.map((label, f) => ({ label, rooms: Array.from({ length: rooms }, (_, r) => ({ label: String(start + f * 100 + r + 1), beds: Array.from({ length: bedsPer[(f + r) % bedsPer.length] }, (_, b) => String.fromCharCode(65 + b)) })) })) });
await step("add floors SBP", c.rpc("add_layout_to_building", { p_building: b1, p_layout: lay(["Floor 3", "Floor 4", "Terrace block"], 8, [2, 3, 4, 3], 300) }));
await step("add floors LLP", c.rpc("add_layout_to_building", { p_building: b2, p_layout: lay(["Floor 2", "Floor 3"], 7, [2, 3, 3, 4], 200) }));
// a third building that stays EMPTY on purpose (tests empty states everywhere)
await step("create empty building", c.rpc("create_building_with_layout", { p_org: orgId, p_name: "Orchid Annex", p_code: "OAX", p_address: "9 Brigade Road, Bengaluru", p_layout: { floors: [{ label: "Ground", rooms: [{ label: "G1", beds: ["A", "B"] }] }] } }));

// ---- catalog bits: resident custom fields, fee plans, areas, announcements --------------------
for (const [key, label, field_type, options, sort_order] of [["college_or_company", "College / Company", "text", [], 1], ["blood_group", "Blood group", "select", ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"], 2], ["id_proof_no", "ID proof last 4 digits", "text", [], 3], ["vehicle", "Has a vehicle", "boolean", [], 4]]) {
  await step("custom field", c.from("custom_field_definitions").insert({ organization_id: orgId, entity: "resident", key, label, field_type, options, sort_order }));
}
for (const [name, service, amount, period] of [["Standard rent (double sharing)", "stay", 7000, 1], ["Single room rent", "stay", 11000, 1], ["Triple sharing rent", "stay", 5500, 1], ["Mess (veg)", "food", 3000, 1], ["Mess (non-veg)", "food", 3600, 1], ["Quarterly rent (double)", "stay", 20000, 3], ["Registration fee", "other", 1000, null], ["Laundry (monthly)", "other", 500, 1]]) {
  await step("fee plan", c.from("fee_plans").insert({ organization_id: orgId, name, service, amount, period_months: period }));
}
for (const [title, body] of [["Water supply off on Sunday", "Water will be off from 10 am to 2 pm for tank cleaning. Please store water."], ["Rent due date", "Rent is due by the 5th of every month. Pay by UPI or cash at the office."], ["Visitors", "Visitors are allowed only in the common hall until 8 pm."]]) {
  await step("announcement", c.from("resident_announcements").insert({ organization_id: orgId, title, body }));
}

// ---- residents ---------------------------------------------------------------------------------
const types = (await c.from("resident_types").select("id,name").eq("organization_id", orgId)).data;
const tid = (n) => types.find((t) => t.name === n)?.id ?? types[0].id;
const planRows = (await c.from("fee_plans").select("id,name,service,amount,period_months").eq("organization_id", orgId)).data;
const bedsAll = (await c.from("bed_directory").select("bed_id,building_id").eq("organization_id", orgId)).data;
const occupied = new Set((await c.from("stays").select("bed_id").eq("organization_id", orgId).is("end_date", null)).data.map((s) => s.bed_id));
const free = { [b1]: bedsAll.filter((b) => b.building_id === b1 && !occupied.has(b.bed_id)).map((b) => b.bed_id), [b2]: bedsAll.filter((b) => b.building_id === b2 && !occupied.has(b.bed_id)).map((b) => b.bed_id) };
console.log(`Free beds: SBP ${free[b1].length}, LLP ${free[b2].length}`);

const mFirst = ["Aarav", "Vihaan", "Arjun", "Sai", "Reyansh", "Ayaan", "Krishna", "Ishaan", "Rohit", "Mohit", "Akash", "Varun", "Kiran", "Ramesh", "Prakash", "Mahesh", "Ganesh", "Vijay", "Ajay", "Sanjeev", "Tejas", "Chirag", "Dhruv", "Faisal", "Gaurav", "Harsha", "Jagadish", "Kunal", "Lokesh", "Mithun"];
const fFirst = ["Aadhya", "Diya", "Ira", "Myra", "Anika", "Navya", "Saanvi", "Kiara", "Riya", "Tanvi", "Meera", "Nandini", "Pallavi", "Rashmi", "Shilpa", "Trisha", "Usha", "Vaishnavi", "Yamini", "Zoya", "Bhumika", "Charulatha", "Deepika", "Esha", "Fathima", "Gayathri", "Harini", "Indu", "Jyothi", "Keerthi"];
const last = ["Sharma", "Reddy", "Nair", "Iyer", "Patil", "Gowda", "Rao", "Kulkarni", "Shetty", "Hegde", "Bhat", "Naidu", "Menon", "Pillai", "Das", "Banerjee", "Chatterjee", "Mishra", "Pandey", "Tiwari", "Singh", "Yadav", "Khan", "Ansari", "D'Souza", "Fernandes", "Thomas", "Joseph", "Varghese", "Kapoor"];
const edgeNames = [
  "Venkata Subrahmanyam Satyanarayana Murthy Kothapalli", // very long name
  "A", // single character
  "Mohammed Abdul Rahman Al-Farsi", "ಕಾರ್ತಿಕ್ ಗೌಡ", "राहुल वर्मा", "Ravi O'Neil", "Zoë Müller", "  Spaced   Name  ",
  "<script>alert(1)</script>", "Robert'); DROP TABLE residents;--", "=SUM(A1:A9)", "+91 Injection", "@cmd|' /C calc'!A0",
];
const colleges = ["RV College of Engineering", "Infosys Mysore Road", "Christ University", "TCS Whitefield", "Bangalore Medical College", "Wipro Electronic City", "PES University", "Accenture Manyata", "Self employed", "Amazon BLR"];
const used = new Set();
const phone = () => { let p; do { p = `${pick([6, 7, 8, 9])}${int(100000000, 999999999)}`; } while (used.has(p)); used.add(p); return p; };

const people = [];
const plan = (b, n) => { for (let i = 0; i < n; i++) people.push({ b, name: b === b1 ? `${pick(mFirst)} ${pick(last)}` : `${pick(fFirst)} ${pick(last)}` }); };
plan(b1, 95); plan(b2, 70);
edgeNames.forEach((name, i) => people.push({ b: i % 2 ? b2 : b1, name, edge: true }));
// shuffle so join dates are mixed
for (let i = people.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [people[i], people[j]] = [people[j], people[i]]; }

const made = [];
await pool(people, 6, async (p) => {
  const kind = chance(0.1) ? "food" : chance(0.08) ? "stay" : "both";
  const join = off(-int(3, 330));
  const hasBed = kind !== "food" && free[p.b].length > 0 && !(chance(0.03));
  const noPhone = chance(0.04);
  const row = {
    organization_id: orgId, building_id: p.b, resident_type_id: kind === "food" ? tid("Food only") : kind === "stay" ? tid("Stay only") : tid("Stay + Food"),
    full_name: p.name, phone: noPhone ? null : phone(), alt_phone: chance(0.2) ? phone() : null,
    guardian_name: chance(0.9) ? `${pick(last)} ${pick(["Sr", "Kumar", "Devi", "Prasad"])}` : null, guardian_phone: chance(0.9) ? phone() : null,
    address: chance(0.8) ? `${int(1, 300)}, ${pick(["Gandhi Nagar", "Jayanagar 4th Block", "Rajajinagar", "Vijayanagar", "Indiranagar", "Koramangala", "Malleshwaram"])}, ${pick(["Mysuru", "Hubballi", "Mangaluru", "Belagavi", "Chennai", "Hyderabad", "Kochi", "Pune"])}` : null,
    notes: chance(0.1) ? pick(["Needs ground floor room", "Allergic to peanuts", "Late night shifts, keep dinner", "Vegetarian only", "Parents visit monthly"]) : null,
    join_date: join,
    custom: { college_or_company: pick(colleges), blood_group: pick(["A+", "B+", "O+", "AB+", "O-"]), id_proof_no: String(int(1000, 9999)), vehicle: chance(0.3) },
  };
  const id = await step("resident", c.from("residents").insert(row).select("id").single());
  if (!id) return;
  const rid = id.id;
  let bed = null;
  if (hasBed) { bed = free[p.b].shift(); await step("check_in", c.rpc("check_in", { p_resident: rid, p_bed: bed, p_start: join })); }
  made.push({ id: rid, b: p.b, kind, join, bed, edge: !!p.edge });
});
console.log(`Residents created: ${made.length}`);

// ---- fees ----------------------------------------------------------------------------------------
const planBy = (n) => planRows.find((x) => x.name === n);
await pool(made, 6, async (r) => {
  const mb = monthsBetween(r.join);
  const start = monthStart(Math.min(mb, 11));
  const terms = Math.min(12, Math.max(2, mb + 1 + int(1, 3)));
  const stay = r.kind !== "food", food = r.kind !== "stay";
  if (stay) {
    const useQuarter = chance(0.08), usePlan = chance(0.5);
    if (useQuarter) await step("assign quarterly", c.rpc("assign_fee", { p_resident: r.id, p_plan: planBy("Quarterly rent (double)").id, p_label: "Rent", p_amount: 20000, p_period_months: 3, p_start: start, p_terms: Math.max(2, Math.ceil(terms / 3)), p_due_offset_days: 4 }));
    else if (usePlan) { const pl = planBy(pick(["Standard rent (double sharing)", "Single room rent", "Triple sharing rent"])); await step("assign plan", c.rpc("assign_fee", { p_resident: r.id, p_plan: pl.id, p_label: null, p_amount: null, p_period_months: null, p_start: start, p_terms: terms, p_due_offset_days: 4 })); }
    else await step("assign rent", c.rpc("assign_fee", { p_resident: r.id, p_plan: null, p_label: "Rent", p_amount: pick([5500, 6500, 7000, 7500, 8500, 9500, 12000]), p_period_months: 1, p_start: start, p_terms: terms, p_due_offset_days: 4 }));
  }
  if (food) await step("assign food", c.rpc("assign_fee", { p_resident: r.id, p_plan: null, p_label: "Food", p_amount: pick([3000, 3000, 3600]), p_period_months: 1, p_start: start, p_terms: terms, p_due_offset_days: 4 }));
  if (chance(0.15)) await step("assign one-time", c.rpc("assign_fee", { p_resident: r.id, p_plan: planBy("Registration fee").id, p_label: null, p_amount: null, p_period_months: null, p_start: r.join, p_terms: 1, p_due_offset_days: 0 }));
  if (chance(0.12)) await step("assign laundry", c.rpc("assign_fee", { p_resident: r.id, p_plan: planBy("Laundry (monthly)").id, p_label: null, p_amount: null, p_period_months: null, p_start: start, p_terms: terms, p_due_offset_days: 10 }));
  if (chance(0.78)) await step("deposit in", c.rpc("record_deposit", { p_resident: r.id, p_kind: "received", p_amount: pick([5000, 7000, 10000, 15000]), p_method: pick(["cash", "upi", "bank_transfer"]), p_reference: "", p_date: r.join, p_note: "Security deposit" }));
});

// ---- payments: on time, late, partial, behind, advance, reversed, adjustments ------------------------
const methods = ["upi", "upi", "upi", "cash", "cash", "bank_transfer", "card", "cheque", "other"];
const reverseLater = [];
await pool(made, 6, async (r) => {
  const dues = (await c.from("due_balances").select("due_id,due_date,outstanding").eq("resident_id", r.id).gt("outstanding", 0).order("due_date")).data ?? [];
  const past = dues.filter((d) => d.due_date < off(1));
  const future = dues.filter((d) => d.due_date >= off(1));
  const profile = rnd();
  let toPay, partial = null;
  if (profile < 0.5) toPay = past;                                           // up to date
  else if (profile < 0.7) toPay = past.slice(0, Math.max(0, past.length - int(2, 4))); // 2-4 months overdue
  else if (profile < 0.82) { toPay = past.slice(0, Math.max(0, past.length - 1)); partial = past[past.length - 1]; } // last one half paid
  else if (profile < 0.9) toPay = past.concat(future.slice(0, int(1, 2)));    // paid in advance
  else if (profile < 0.95) toPay = [];                                        // never paid anything
  else toPay = past.slice(0, 1);                                              // paid first month only
  for (const d of toPay) {
    const late = chance(0.25) ? int(6, 20) : int(0, 5);
    const paidOn = new Date(Math.min(todayD.getTime(), new Date(d.due_date).getTime() + late * DAY)).toISOString().slice(0, 10);
    const id = await step("payment", c.rpc("record_payment", { p_resident: r.id, p_amount: Number(d.outstanding), p_method: pick(methods), p_reference: chance(0.4) ? `UPI${int(100000000000, 999999999999)}` : "", p_paid_on: paidOn, p_note: chance(0.05) ? "Paid by parent" : "", p_idempotency: crypto.randomUUID(), p_due_ids: [d.due_id] }));
    if (id && chance(0.015)) reverseLater.push(id);
  }
  if (partial) await step("partial payment", c.rpc("record_payment", { p_resident: r.id, p_amount: Math.max(1, Math.round(Number(partial.outstanding) / 2)), p_method: pick(methods), p_reference: "", p_paid_on: off(-int(0, 8)), p_note: "Part payment", p_idempotency: crypto.randomUUID(), p_due_ids: [partial.due_id] }));
  if (chance(0.08) && past.length) await step("adjust discount", c.rpc("add_adjustment", { p_due: pick(past).due_id, p_kind: pick(["discount", "waiver", "penalty"]), p_amount: pick([100, 200, 500]), p_reason: pick(["Festival discount", "Late payment penalty", "Water shortage compensation", "Referral discount"]) }));
});
for (const id of reverseLater) await step("reverse payment", c.rpc("reverse_payment", { p_payment: typeof id === "string" ? id : id, p_reason: pick(["Entered twice by mistake", "Cheque bounced", "Wrong resident"]) }));
// a handful of invalid money calls on purpose: each one MUST be rejected (counted below, not as seed failures)
const expectRejected = [];
const sample = made[0];
for (const [label, args] of [
  ["payment zero", { p_amount: 0 }], ["payment negative", { p_amount: -500 }], ["payment 3 decimals", { p_amount: 100.123 }],
]) {
  const r = await c.rpc("record_payment", { p_resident: sample.id, p_amount: 1, p_method: "upi", p_reference: "", p_paid_on: off(0), p_note: "", p_idempotency: crypto.randomUUID(), p_due_ids: null, ...args });
  expectRejected.push([label, r.error ? "rejected" : "ACCEPTED (BUG)"]);
}
{ const k = crypto.randomUUID(); const a = { p_resident: sample.id, p_amount: 10, p_method: "cash", p_reference: "", p_paid_on: off(0), p_note: "idempotency probe", p_idempotency: k, p_due_ids: null }; const r1 = await c.rpc("record_payment", a); const r2 = await c.rpc("record_payment", a); expectRejected.push(["same idempotency key twice", r1.data && r1.data === r2.data ? "same payment returned (good)" : `DIFFERENT (${r1.error?.message ?? r1.data} / ${r2.error?.message ?? r2.data}) (BUG?)`]); }
{ const r = await c.rpc("record_payment", { p_resident: sample.id, p_amount: 10, p_method: "cash", p_reference: "", p_paid_on: off(30), p_note: "future dated", p_idempotency: crypto.randomUUID(), p_due_ids: null }); expectRejected.push(["payment dated in the future", r.error ? "rejected" : "ACCEPTED (check)"]); }

// ---- check-outs, bed transfers, deposit refunds ---------------------------------------------------------
const stayers = made.filter((r) => r.bed);
const leavers = stayers.filter(() => chance(0.1)).slice(0, 16);
for (const r of leavers) {
  const when = off(-int(1, Math.max(2, Math.min(60, (todayD - new Date(r.join)) / DAY - 1 | 0))));
  const waive = chance(0.5);
  const ok1 = await step("check_out", c.rpc("check_out", { p_resident: r.id, p_date: when, p_waive_remaining: waive, p_reason: pick(["Course completed", "Job transfer", "Moved to own house", "Fees too high", "Left without notice"]) }));
  if (ok1) { r.left = true; if (chance(0.7)) await step("deposit refund", c.rpc("record_deposit", { p_resident: r.id, p_kind: pick(["refund", "refund", "deduction"]), p_amount: pick([2000, 3000, 5000]), p_method: "upi", p_reference: "", p_date: when, p_note: "Settled at check-out" })); }
}
const movers = stayers.filter((r) => !r.left && chance(0.06)).slice(0, 8);
for (const r of movers) { const nb = free[r.b].shift(); if (nb) await step("transfer_bed", c.rpc("transfer_bed", { p_resident: r.id, p_new_bed: nb, p_date: off(-int(1, 20)) })); }

// ---- staff, salaries, advances -------------------------------------------------------------------------------
const staffNew = [["Murali Krishna", "Cook", 15000, [b1]], ["Savitha Bai", "Housekeeping", 9500, [b2]], ["Imran Pasha", "Electrician (visiting)", 8000, [b1, b2]], ["Rukmini", "Cook", 14000, [b2]], ["Dinesh Kumar", "Security", 12500, [b2]], ["Anil Reddy", "Accountant", 22000, [b1, b2]], ["Pushpa", "Housekeeping", 9000, [b1]]];
const staffIds = [];
for (const [name, title, sal, bl] of staffNew) {
  const id = await step("staff", c.rpc("create_staff", { p_org: orgId, p_full_name: name, p_phone: phone(), p_job_title: title, p_joining_date: off(-int(60, 500)), p_monthly_salary: sal, p_building_ids: bl }));
  if (id) staffIds.push({ id, sal });
}
const allStaff = (await c.from("staff").select("id,full_name").eq("organization_id", orgId)).data;
for (const s of allStaff) {
  const sal = (await c.from("staff_pay_rates").select("monthly_salary").eq("staff_id", s.id).order("effective_from", { ascending: false }).limit(1).maybeSingle()).data?.monthly_salary ?? 10000;
  for (let m = 5; m >= 1; m--) {
    if (chance(0.06)) continue; // a few unpaid months
    await step("salary", c.rpc("pay_salary", { p_staff: s.id, p_month: monthStart(m), p_gross: Number(sal), p_deductions: chance(0.15) ? 500 : 0, p_advance_recovered: 0, p_method: pick(["bank_transfer", "cash", "upi"]), p_reference: "", p_paid_on: off(-m * 30 + 3 > 0 ? 0 : -m * 30 + 3), p_note: "" }));
  }
  if (chance(0.4)) await step("advance", c.rpc("record_staff_advance", { p_staff: s.id, p_kind: "given", p_amount: pick([2000, 3000, 5000]), p_method: "cash", p_reference: "", p_date: off(-int(5, 60)), p_note: "Advance for family function" }));
}
if (staffIds[0]) await step("raise", c.rpc("add_staff_pay_rate", { p_staff: staffIds[0].id, p_monthly_salary: staffIds[0].sal + 1500, p_effective_from: monthStart(1), p_note: "Annual increment" }));

// ---- expenses (12 months), recurring, void -----------------------------------------------------------------------------
const cats = (await c.from("expense_categories").select("id,name").eq("organization_id", orgId)).data;
const cat = (n) => (cats.find((x) => x.name === n) ?? pick(cats)).id;
const expTpl = [["Electricity", "Electricity bill", 21000, "BESCOM"], ["Internet", "Broadband", 2300, "ACT Fibernet"], ["Groceries", "Monthly grocery", 52000, "Reliance Fresh"], ["Repairs", "Plumbing repair", 3500, "Local plumber"], ["Cleaning", "Cleaning supplies", 2800, "Supermart"], ["Water", "Water tanker", 5200, "City Water"], ["Groceries", "Vegetables", 14000, "Market"], ["Gas", "LPG cylinders", 9500, "Indane"]];
const expIds = [];
for (let m = 0; m < 12; m++) for (const [k, title, amt, vendor] of expTpl) {
  if (chance(0.15)) continue;
  const id = await step("expense", c.rpc("record_expense", { p_org: orgId, p_building: chance(0.5) ? b1 : chance(0.5) ? b2 : null, p_category: cat(k), p_title: title, p_amount: Math.round(amt * (0.85 + rnd() * 0.35)), p_date: off(-(m * 30 + int(0, 25))), p_vendor: vendor, p_method: pick(["upi", "cash", "bank_transfer"]), p_reference: "", p_note: chance(0.1) ? "Bill attached" : "" }));
  if (id && chance(0.03)) expIds.push(id);
}
for (const id of expIds) await step("void expense", c.rpc("void_expense", { p_expense: id, p_reason: "Duplicate entry" }));
for (const [k, title, amt, vendor, day] of [["Internet", "Broadband", 2300, "ACT Fibernet", 5], ["Electricity", "Electricity bill", 21000, "BESCOM", 10], ["Water", "Water tanker", 5200, "City Water", 15]]) {
  await step("recurring", c.from("recurring_expenses").insert({ organization_id: orgId, building_id: null, category_id: cat(k), title, amount: amt, vendor, method: "bank_transfer", day_of_month: day }));
}

// ---- inventory --------------------------------------------------------------------------------------------------------------
const items = (await c.from("catalog_items").select("id,kind,name").eq("organization_id", orgId).eq("kind", "item_type")).data;
const rooms = (await c.from("rooms").select("id,building_id").eq("organization_id", orgId).is("archived_at", null).limit(80)).data;
for (const rm of rooms.filter(() => chance(0.5))) for (const it of [pick(items), pick(items)]) {
  await step("inventory", c.from("inventory_items").insert({ organization_id: orgId, building_id: rm.building_id, room_id: rm.id, item_type_id: it.id, quantity: int(1, 4), condition: pick(["good", "good", "good", "fair", "needs_repair"]), notes: null, serial_no: chance(0.2) ? `SN${int(10000, 99999)}` : null, warranty_until: chance(0.2) ? off(int(-100, 500)) : null }));
}

// ---- complaints, with every status and priority ----------------------------------------------------------------------------------
const complaintTitles = [["Tap leaking", "plumbing"], ["Wi-Fi slow in the evening", "internet"], ["Bulb fused in corridor", "electrical"], ["Food was cold", "food"], ["Geyser not heating", "plumbing"], ["Fan makes noise", "furniture"], ["Cupboard lock broken", "furniture"], ["Mosquito problem on terrace", "cleanliness"], ["Power backup not working", "electrical"], ["Bathroom not cleaned", "cleanliness"], ["Noise after 11 pm", "other"], ["Water not coming on 3rd floor", "plumbing"]];
const staffRows = (await c.from("staff").select("id").eq("organization_id", orgId)).data;
const active = made.filter((r) => !r.left);
for (let i = 0; i < 45; i++) {
  const [t, cat1] = pick(complaintTitles); const r = pick(active);
  const id = await step("complaint", c.rpc("create_complaint", { p_building: r.b, p_title: `${t}${chance(0.3) ? ` (room ${int(101, 420)})` : ""}`, p_description: chance(0.8) ? "Please check and fix as soon as possible." : "", p_category: cat1, p_priority: pick(["low", "normal", "normal", "high", "urgent"]), p_resident: chance(0.6) ? r.id : null, p_room: null, p_area: null }));
  if (!id) continue;
  const stage = pick(["open", "open", "assigned", "progress", "resolved", "closed"]);
  if (stage !== "open") await step("assign complaint", c.rpc("assign_complaint", { p_complaint: id, p_staff: pick(staffRows).id }));
  if (["progress", "resolved", "closed"].includes(stage)) await step("complaint progress", c.rpc("set_complaint_status", { p_complaint: id, p_status: "in_progress", p_note: "Working on it" }));
  if (chance(0.3)) await step("complaint comment", c.rpc("add_complaint_comment", { p_complaint: id, p_note: "Called the vendor, visit tomorrow." }));
  if (["resolved", "closed"].includes(stage)) { await step("complaint cost", c.rpc("set_complaint_cost", { p_complaint: id, p_amount: pick([150, 350, 800, 1500]), p_note: "Parts and labour" })); await step("complaint resolve", c.rpc("set_complaint_status", { p_complaint: id, p_status: "resolved", p_note: "Fixed" })); }
  if (stage === "closed") await step("complaint close", c.rpc("set_complaint_status", { p_complaint: id, p_status: "closed", p_note: "" }));
}

// ---- resident portal logins, complaints and bed-change requests ----------------------------------------------------------------------
const portalPeople = active.filter((r) => r.bed).slice(0, 6);
const portalLogins = [];
for (let i = 0; i < portalPeople.length; i++) {
  const r = portalPeople[i]; const login = `test-resident-${i + 1}`;
  const u = await admin.auth.admin.createUser({ email: `${login}@login.invalid`, password: PASSWORD, email_confirm: true });
  if (u.error) { fail("portal user", u.error.message); continue; }
  const nm = (await c.from("residents").select("full_name").eq("id", r.id).single()).data.full_name;
  await step("portal profile", admin.from("profiles").insert({ id: u.data.user.id, login_id: login, full_name: nm, must_change_password: false }));
  await step("portal link", admin.from("resident_logins").insert({ profile_id: u.data.user.id, organization_id: orgId, building_id: r.b, resident_id: r.id }));
  portalLogins.push(login);
  const rc = createClient(url, pub, { auth: { persistSession: false } });
  const si = await rc.auth.signInWithPassword({ email: `${login}@login.invalid`, password: PASSWORD });
  if (si.error) { fail("portal sign in", si.error.message); continue; }
  if (i < 4) await step("portal complaint", rc.rpc("resident_raise_complaint", { p_title: pick(["Fan not working", "Mess food quality", "Door lock stuck", "Need extra blanket"]), p_description: "Raised from the resident app", p_category: pick(["furniture", "food", "other"]) }));
  if (i === 4 || i === 5) await step("bed change request", rc.rpc("resident_request_bed_change", { p_preferred_room: "Any room on the ground floor", p_reason: "Knee pain, cannot use stairs" }));
}
await step("overdue notifications", admin.rpc("generate_overdue_notifications"));

// ---- report -----------------------------------------------------------------------------------------------------------------------------------
console.log(`\nDone in ${Math.round((Date.now() - t0) / 1000)}s`);
console.log("OK counts:", Object.fromEntries(counts));
console.log("\nChecks that must be rejected / idempotent:"); for (const [l, v] of expectRejected) console.log(`  ${l}: ${v}`);
console.log(`\nFailed calls (${[...failures.values()].reduce((a, b) => a + b, 0)}):`); for (const [k, n] of failures) console.log(`  x${n}  ${k}`);
console.log(`\nLogins (password ${PASSWORD}): ${OWNER}, demo-manager (SBP only), demo-resident, ${portalLogins.join(", ")}`);
