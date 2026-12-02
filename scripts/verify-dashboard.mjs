// Phase 7 check: dashboard_summary must equal an independent calculation from the raw rows,
// after random fees, payments, reversals, discounts/waivers/penalties, expenses, voids, salaries and advances.
// Usage: node --env-file=.env.local scripts/verify-dashboard.mjs   (SEED=123 to replay a run)
import { admin, check, finish, makeOrg, makeUser, addMember, signIn } from "./lib/harness.mjs";

const SEED = Number(process.env.SEED ?? Date.now() % 100000);
console.log(`seed ${SEED}`);
let s = SEED;
const rnd = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));

const DAY = 86400000;
const iso = (d) => d.toISOString().slice(0, 10);
const todayD = new Date(`${iso(new Date())}T00:00:00Z`);
const today = iso(todayD);
const off = (n) => iso(new Date(todayD.getTime() + n * DAY));
const num = (v) => Number(v ?? 0);
const near = (a, b) => Math.abs(a - b) < 0.005;

try {
  const org = await makeOrg("dash");
  const [owner, mgrA, staffU] = await Promise.all([makeUser("dash-own"), makeUser("dash-mgr"), makeUser("dash-staff")]);
  await addMember(org, owner, "Owner");
  const mgrMember = await addMember(org, mgrA, "Manager");
  await addMember(org, staffU, "Staff");
  const [cOwner, cMgr, cStaff] = await Promise.all([signIn(owner), signIn(mgrA), signIn(staffU)]);

  const layout = (n) => ({ floors: [{ label: "G", rooms: Array.from({ length: n }, (_, i) => ({ label: String(100 + i), beds: ["A", "B"] })) }] });
  const bA = (await cOwner.rpc("create_building_with_layout", { p_org: org, p_name: "A", p_code: "", p_address: "", p_layout: layout(4) })).data;
  const bB = (await cOwner.rpc("create_building_with_layout", { p_org: org, p_name: "B", p_code: "", p_address: "", p_layout: layout(2) })).data;
  await cOwner.rpc("set_member_buildings", { p_member: mgrMember, p_buildings: [bA] });

  const { data: types } = await cOwner.from("resident_types").select("id, name").eq("organization_id", org);
  const stayFood = types.find((t) => t.name === "Stay + Food").id;
  const beds = (await cOwner.from("bed_directory").select("bed_id, building_id").eq("organization_id", org)).data;
  const bedsOf = (b) => beds.filter((x) => x.building_id === b).map((x) => x.bed_id);

  // ---- random world -----------------------------------------------------------------------------------------
  const residents = [];
  const bedPool = { [bA]: bedsOf(bA), [bB]: bedsOf(bB) };
  for (let i = 0; i < 14; i++) {
    const b = rnd() < 0.65 ? bA : bB;
    const { data: r, error } = await cOwner.from("residents")
      .insert({ organization_id: org, building_id: b, resident_type_id: stayFood, full_name: `Res ${i}` }).select("id").single();
    if (error) throw new Error(error.message);
    residents.push({ id: r.id, building: b });
    if (bedPool[b].length && rnd() < 0.7) {
      const bed = bedPool[b].shift();
      const ci = await cOwner.rpc("check_in", { p_resident: r.id, p_bed: bed, p_start: off(-100) });
      if (ci.error) throw new Error(ci.error.message);
    }
  }
  // two beds under maintenance (only free beds can be)
  let maint = 0;
  for (const b of [bA, bB]) if (bedPool[b].length) { await cOwner.from("beds").update({ status: "maintenance" }).eq("id", bedPool[b].shift()); maint++; }

  for (const r of residents) {
    const n = int(1, 3);
    for (let k = 0; k < n; k++) {
      const a = await cOwner.rpc("assign_fee", {
        p_resident: r.id, p_plan: null, p_label: pick(["Rent", "Food", "Electricity"]), p_amount: int(5, 40) * 100,
        p_period_months: pick([1, 1, 3]), p_start: off(pick([-110, -75, -40, -10, 5, 25])), p_terms: int(1, 3), p_due_offset_days: 0,
      });
      if (a.error) throw new Error("assign_fee " + a.error.message);
    }
  }
  const methods = ["cash", "upi", "bank_transfer"];
  const payments = [];
  for (let i = 0; i < 40; i++) {
    const r = pick(residents);
    const p = await cOwner.rpc("record_payment", {
      p_resident: r.id, p_amount: int(1, 30) * 100, p_method: pick(methods), p_reference: null, p_paid_on: off(-int(0, 100)),
      p_note: null, p_idempotency: null, p_due_ids: null,
    });
    if (p.error) throw new Error("record_payment " + p.error.message);
    payments.push(p.data);
  }
  let reversed = 0;
  for (const id of payments.filter(() => rnd() < 0.25)) {
    const r = await cOwner.rpc("reverse_payment", { p_payment: id, p_reason: "test reversal" });
    if (!r.error) reversed++;
  }
  const { data: dueRows } = await cOwner.from("due_balances").select("due_id, outstanding, amount").eq("organization_id", org);
  let adjusted = 0;
  for (const d of dueRows.filter(() => rnd() < 0.35)) {
    const kind = pick(["discount", "waiver", "penalty"]);
    const max = kind === "penalty" ? 300 : Math.max(1, Math.floor(num(d.outstanding)));
    if (kind !== "penalty" && num(d.outstanding) < 1) continue;
    const amt = Math.min(max, int(1, 20) * 10);
    const r = await cOwner.rpc("add_adjustment", { p_due: d.due_id, p_kind: kind, p_amount: amt, p_reason: "test" });
    if (!r.error) adjusted++;
  }
  for (const r of residents.slice(0, 5)) {
    await cOwner.rpc("record_deposit", { p_resident: r.id, p_kind: "received", p_amount: int(5, 20) * 100, p_method: "cash", p_reference: "", p_date: off(-50), p_note: "" });
  }
  await cOwner.rpc("record_deposit", { p_resident: residents[0].id, p_kind: "deduction", p_amount: 100, p_method: "cash", p_reference: "", p_date: off(-5), p_note: "damage" });

  const { data: cats } = await cOwner.from("expense_categories").select("id").eq("organization_id", org);
  const expIds = [];
  for (let i = 0; i < 12; i++) {
    const r = await cOwner.rpc("record_expense", {
      p_org: org, p_building: pick([bA, bB, null]), p_category: pick(cats).id, p_title: `Exp ${i}`, p_amount: int(2, 50) * 100,
      p_date: off(-int(0, 120)), p_vendor: "V", p_method: "cash", p_reference: "", p_note: "",
    });
    if (r.error) throw new Error("record_expense " + r.error.message);
    expIds.push(r.data);
  }
  for (const id of expIds.filter(() => rnd() < 0.3)) await cOwner.rpc("void_expense", { p_expense: id, p_reason: "dup" });

  const staffId = (await cOwner.rpc("create_staff", { p_org: org, p_full_name: "Cook", p_phone: "9000000001", p_job_title: "Cook", p_joining_date: "2026-01-01", p_monthly_salary: 9000, p_building_ids: [bA] })).data;
  await cOwner.rpc("record_staff_advance", { p_staff: staffId, p_kind: "given", p_amount: 2000, p_method: "cash", p_reference: "", p_date: off(-20), p_note: "" });
  const m0 = `${today.slice(0, 7)}-01`;
  const sal = await cOwner.rpc("pay_salary", { p_staff: staffId, p_month: m0, p_gross: 9000, p_deductions: 500, p_advance_recovered: 1000, p_method: "cash", p_reference: "", p_paid_on: today, p_note: "" });
  check("setup: salary paid", !sal.error, sal.error?.message);
  console.log(`world: ${residents.length} residents, ${payments.length} payments (${reversed} reversed), ${adjusted} adjustments, ${expIds.length} expenses, ${maint} beds in maintenance`);

  // ---- oracle: computed in JS straight from raw rows ---------------------------------------------------------
  const raw = async (t, cols = "*") => (await admin.from(t).select(cols).eq("organization_id", org).limit(10000)).data ?? [];
  const [dues, adjs, pays, allocs, exps, sals, advs, deps, residentRows, stays, bedRows] = await Promise.all([
    raw("fee_dues"), raw("fee_adjustments"), raw("payments"), raw("payment_allocations"), raw("expenses"),
    raw("salary_payments"), raw("staff_advances"), raw("deposit_transactions"), raw("residents"), raw("stays"), raw("beds"),
  ]);
  const payById = new Map(pays.map((p) => [p.id, p]));
  const dueNet = (d) => {
    const adj = adjs.filter((a) => a.due_id === d.id).reduce((t, a) => t + (a.kind === "penalty" ? num(a.amount) : -num(a.amount)), 0);
    const paid = allocs.filter((a) => a.due_id === d.id && !payById.get(a.payment_id).reversed_at).reduce((t, a) => t + num(a.amount), 0);
    return { billed: num(d.amount) + adj, outstanding: num(d.amount) + adj - paid };
  };

  const oracle = (building, from, to) => {
    const inB = (x) => !building || x.building_id === building;
    const duesB = dues.filter(inB);
    const billed = duesB.filter((d) => d.due_date >= from && d.due_date <= to).reduce((t, d) => t + dueNet(d).billed, 0);
    const collected = pays.filter((p) => inB(p) && !p.reversed_at && p.paid_on >= from && p.paid_on <= to).reduce((t, p) => t + num(p.amount), 0);
    let o30 = 0, o60 = 0, o61 = 0, upcoming = 0; const people = new Set();
    for (const d of duesB) {
      const o = dueNet(d).outstanding; if (o <= 0) continue;
      if (d.due_date >= today) { upcoming += o; continue; }
      const age = Math.round((todayD - new Date(`${d.due_date}T00:00:00Z`)) / DAY);
      people.add(d.resident_id);
      if (age <= 30) o30 += o; else if (age <= 60) o60 += o; else o61 += o;
    }
    const e = exps.filter((x) => !x.voided_at && (!building || x.building_id === building) && x.expense_date >= from && x.expense_date <= to).reduce((t, x) => t + num(x.amount), 0);
    const sl = building ? 0 : sals.filter((x) => !x.reversed_at && x.paid_on >= from && x.paid_on <= to).reduce((t, x) => t + num(x.net_amount), 0);
    const ad = building ? 0 : advs.filter((x) => x.kind === "given" && x.txn_date >= from && x.txn_date <= to).reduce((t, x) => t + num(x.amount), 0);
    const deposits = deps.filter((x) => inB(x)).reduce((t, x) => t + (x.kind === "received" ? num(x.amount) : -num(x.amount)), 0);
    const bedsB = bedRows.filter((b) => !b.archived_at && (!building || b.building_id === building));
    const occupiedIds = new Set(stays.filter((x) => !x.end_date).map((x) => x.bed_id));
    return {
      billed, collected, overdue: o30 + o60 + o61, o30, o60, o61, upcoming, people: people.size, exp: e, sal: sl, adv: ad, deposits,
      beds: bedsB.length, occupied: bedsB.filter((b) => b.status === "active" && occupiedIds.has(b.id)).length,
      vacant: bedsB.filter((b) => b.status === "active" && !occupiedIds.has(b.id)).length, unavailable: bedsB.filter((b) => b.status !== "active").length,
      active: residentRows.filter((r) => r.status === "active" && (!building || r.building_id === building)).length,
    };
  };

  const compare = async (label, client, building, from, to) => {
    const { data, error } = await client.rpc("dashboard_summary", { p_org: org, p_building: building, p_from: from, p_to: to, p_today: today });
    if (error) { check(`${label}: dashboard_summary runs`, false, error.message); return; }
    const o = oracle(building, from, to);
    const got = {
      billed: num(data.billed), collected: num(data.collected), overdue: num(data.overdue.total), o30: num(data.overdue.d0_30), o60: num(data.overdue.d31_60),
      o61: num(data.overdue.d61_plus), upcoming: num(data.upcoming), people: data.overdue.residents, exp: num(data.spending.expenses),
      sal: num(data.spending.salaries), adv: num(data.spending.advances), deposits: num(data.deposits_held),
      beds: data.beds.total, occupied: data.beds.occupied, vacant: data.beds.vacant, unavailable: data.beds.unavailable, active: data.active_residents,
    };
    const bad = Object.keys(got).filter((k) => !near(got[k], o[k]));
    check(`${label}: every figure equals the raw-row calculation`, bad.length === 0, bad.map((k) => `${k}: dashboard ${got[k]} vs raw ${o[k]}`).join("; "));
    check(`${label}: outstanding = overdue + upcoming and net = collected - spending`,
      near(num(data.outstanding), got.overdue + got.upcoming) && near(num(data.net_cash), got.collected - (got.exp + got.sal + got.adv)));
    check(`${label}: beds add up (occupied + vacant + unavailable = total)`, got.occupied + got.vacant + got.unavailable === got.beds);
    return data;
  };

  const wide = [off(-120), off(60)];
  const full = await compare("owner, all buildings, wide range", cOwner, null, ...wide);
  await compare("owner, building A", cOwner, bA, ...wide);
  await compare("owner, building B", cOwner, bB, ...wide);
  await compare("owner, narrow range (last 30 days)", cOwner, null, off(-30), today);
  await compare("owner, single day", cOwner, null, today, today);

  // conservation: everything ever collected is either applied to a dues or held as advance credit
  const everCollected = pays.filter((p) => !p.reversed_at).reduce((t, p) => t + num(p.amount), 0);
  const applied = allocs.filter((a) => !payById.get(a.payment_id).reversed_at).reduce((t, a) => t + num(a.amount), 0);
  const { data: bal } = await cOwner.from("resident_balances").select("credit, outstanding").eq("organization_id", org);
  const credit = bal.reduce((t, b) => t + num(b.credit), 0);
  check("money is conserved: collected = applied to dues + advance credit", near(everCollected, applied + credit), `${everCollected} vs ${applied}+${credit}`);

  check("series has 6 months, last = this month", full.series.length === 6 && full.series[5].month === today.slice(0, 7), full.series.map((x) => x.month).join());
  const seriesCollected = full.series.reduce((t, x) => t + num(x.collected), 0);
  const seriesSpent = full.series.reduce((t, x) => t + num(x.spent), 0);
  const sixStart = `${off(0).slice(0, 7)}-01`;
  const sixFrom = iso(new Date(Date.UTC(todayD.getUTCFullYear(), todayD.getUTCMonth() - 5, 1)));
  const o6 = oracle(null, sixFrom, iso(new Date(Date.UTC(todayD.getUTCFullYear(), todayD.getUTCMonth() + 1, 0))));
  check("6-month series totals equal the raw sums", near(seriesCollected, o6.collected) && near(seriesSpent, o6.exp + o6.sal + o6.adv), `${seriesCollected}/${o6.collected} ${seriesSpent}/${o6.exp + o6.sal + o6.adv}`);
  void sixStart;

  check("deposits are not counted as income (collected excludes deposit receipts)", near(num(full.collected), oracle(null, ...wide).collected));

  // ---- permissions and scoping -------------------------------------------------------------------------------
  // A building-scoped manager asking for "everything" gets only their building's figures (plus organization-wide expenses).
  const mgrRes = await cMgr.rpc("dashboard_summary", { p_org: org, p_building: null, p_from: wide[0], p_to: wide[1], p_today: today });
  const mA = oracle(bA, ...wide);
  const orgWideExp = exps.filter((x) => !x.voided_at && !x.building_id && x.expense_date >= wide[0] && x.expense_date <= wide[1]).reduce((t, x) => t + num(x.amount), 0);
  const md = mgrRes.data;
  const mgrGot = {
    billed: num(md?.billed), collected: num(md?.collected), overdue: num(md?.overdue.total), upcoming: num(md?.upcoming),
    deposits: num(md?.deposits_held), beds: md?.beds.total, occupied: md?.beds.occupied, active: md?.active_residents, exp: num(md?.spending.expenses),
  };
  const mgrWant = { ...mA, exp: mA.exp + orgWideExp };
  const mgrBad = Object.keys(mgrGot).filter((k) => !near(mgrGot[k], mgrWant[k]));
  check("manager (building A only): unfiltered numbers cover only their building", !mgrRes.error && mgrBad.length === 0,
    mgrRes.error?.message ?? mgrBad.map((k) => `${k}: ${mgrGot[k]} vs ${mgrWant[k]}`).join("; "));
  const mgrB = await cMgr.rpc("dashboard_summary", { p_org: org, p_building: bB, p_from: wide[0], p_to: wide[1], p_today: today });
  check("manager cannot request a building they don't have", mgrB.error?.code === "42501", mgrB.error?.code);
  const staffTry = await cStaff.rpc("dashboard_summary", { p_org: org, p_building: null, p_from: wide[0], p_to: wide[1], p_today: today });
  check("staff without reports.view is refused", staffTry.error?.code === "42501", staffTry.error?.code);
  const bad = await cOwner.rpc("dashboard_summary", { p_org: org, p_building: null, p_from: wide[1], p_to: wide[0], p_today: today });
  check("an inverted date range is refused", !!bad.error, bad.error?.code);

  // another organization's owner gets nothing
  const otherOrg = await makeOrg("dash2");
  const other = await makeUser("dash-other");
  await addMember(otherOrg, other, "Owner");
  const cOther = await signIn(other);
  const cross = await cOther.rpc("dashboard_summary", { p_org: org, p_building: null, p_from: wide[0], p_to: wide[1], p_today: today });
  check("another organization's owner is refused", cross.error?.code === "42501", cross.error?.code);
  const crossB = await cOther.rpc("dashboard_summary", { p_org: otherOrg, p_building: bA, p_from: wide[0], p_to: wide[1], p_today: today });
  check("a building from another organization is refused", crossB.error?.code === "42501", crossB.error?.code);
  const anon = await (await import("@supabase/supabase-js")).createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)
    .rpc("dashboard_summary", { p_org: org, p_building: null, p_from: wide[0], p_to: wide[1], p_today: today });
  check("signed-out visitors are refused", !!anon.error, anon.error?.code);

  await finish();
} catch (e) {
  await finish(e);
}
