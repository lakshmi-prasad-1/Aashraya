// Read-only timing check on the TEST organization (slug demo-sunrise, seeded with scripts/seed-test-org.mjs).
// Fails if a screen's database work is slow. Before the RLS rewrite (migration 20261226000001) these took 6 to 47 seconds
// or hit the 8 second statement limit at about 200 residents.
//   npm run verify:perf
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const org = (await admin.from("organizations").select("id").eq("slug", "demo-sunrise").maybeSingle()).data?.id;
if (!org) { console.log("The test organization (demo-sunrise) is not there. Nothing checked."); process.exit(0); }
const { count } = await admin.from("residents").select("id", { count: "exact", head: true }).eq("organization_id", org);
const c = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
const si = await c.auth.signInWithPassword({ email: "demo-owner@login.invalid", password: "Demo@12345" });
if (si.error) { console.error("Could not sign in as demo-owner:", si.error.message); process.exit(1); }

const today = new Date().toISOString().slice(0, 10), monthStart = `${today.slice(0, 8)}01`;
const LIMIT_MS = Number(process.env.PERF_LIMIT_MS ?? 3000);
let bad = 0;
async function time(label, run) {
  const t = Date.now(); const r = await run(); const ms = Date.now() - t;
  const ok = !r.error && ms <= LIMIT_MS; if (!ok) bad++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label.padEnd(38)} ${String(ms).padStart(5)} ms${r.error ? "  " + r.error.message : ""}`);
}
console.log(`${count} residents in the test organization, limit ${LIMIT_MS} ms per call\n`);
await time("org context (every page)", () => c.rpc("my_org_context", { p_slug: "demo-sunrise" }));
await time("dashboard_summary", () => c.rpc("dashboard_summary", { p_org: org, p_building: null, p_from: monthStart, p_to: today, p_today: today }));
await time("dashboard_analytics", () => c.rpc("dashboard_analytics", { p_org: org, p_building: null, p_from: monthStart, p_to: today, p_today: today }));
await time("fees_overview", () => c.rpc("fees_overview", { p_org: org, p_today: today, p_month_start: monthStart }));
await time("due_balances (1000 rows)", () => c.from("due_balances").select("due_id, due_date, outstanding").eq("organization_id", org).gt("outstanding", 0).order("due_date").order("due_id").range(0, 999));
await time("due_balances (next 1000 rows)", () => c.from("due_balances").select("due_id, due_date, outstanding").eq("organization_id", org).gt("outstanding", 0).order("due_date").order("due_id").range(1000, 1999));
await time("resident_balances (all)", () => c.from("resident_balances").select("resident_id, outstanding, credit, deposit_balance").eq("organization_id", org).order("resident_id").range(0, 999));
await time("search_residents", () => c.rpc("search_residents", { p_org: org, p_query: "sharma", p_building: null, p_status: "active", p_limit: 20, p_offset: 0, p_today: today }));
await time("bed_directory (all beds)", () => c.from("bed_directory").select("bed_id, resident_id, room_label, bed_label").eq("organization_id", org).range(0, 999));
await time("audit_logs page", () => c.from("audit_logs").select("id, table_name, action, at").eq("organization_id", org).order("id", { ascending: false }).range(0, 49));
// a manager (not an owner) goes through the building-access rules, which were once 5x slower
const m = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
const ms2 = await m.auth.signInWithPassword({ email: "demo-manager@login.invalid", password: "Demo@12345" });
if (!ms2.error) {
  console.log("\nas demo-manager (one building):");
  await time("dashboard_summary", () => m.rpc("dashboard_summary", { p_org: org, p_building: null, p_from: monthStart, p_to: today, p_today: today }));
  await time("dashboard_analytics", () => m.rpc("dashboard_analytics", { p_org: org, p_building: null, p_from: monthStart, p_to: today, p_today: today }));
  await time("fees_overview", () => m.rpc("fees_overview", { p_org: org, p_today: today, p_month_start: monthStart }));
  await time("salary_payments", () => m.from("salary_payments").select("id").eq("organization_id", org));
  await time("due_balances (1000 rows)", () => m.from("due_balances").select("due_id").eq("organization_id", org).gt("outstanding", 0).range(0, 999));
}
console.log(bad ? `\n${bad} check(s) too slow or failed` : "\nALL CHECKS PASSED");
process.exit(bad ? 1 : 0);
