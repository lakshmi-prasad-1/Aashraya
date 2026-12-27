// Times every page of the demo organization as its owner: one cold request and four warm ones, to the end of the response
// (the page streams, so this is when the last part arrives). Read-only.
// Usage: APP_URL=http://localhost:3210 node --env-file=.env.local scripts/measure-pages.mjs [name,name,...]
//   Run it against a production build (npm run build && npx next start -p 3210). A dev server is much slower.
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const APP = process.env.APP_URL ?? "http://localhost:3210";
const SLUG = "demo-sunrise";
const only = process.argv[2]?.split(",");
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

const { data: org } = await admin.from("organizations").select("id").eq("slug", SLUG).single();
const first = async (table, extra = (q) => q) => (await extra(admin.from(table).select("id").eq("organization_id", org.id).limit(1)).maybeSingle()).data?.id;
const buildingId = await first("buildings", (q) => q.is("archived_at", null));
const { data: payment } = await admin.from("payments").select("id, resident_id").eq("organization_id", org.id).is("reversed_at", null).limit(1).maybeSingle();
const complaintId = await first("complaints");
const staffId = await first("staff");

const pages = [
  ["buildings", ""], ["dashboard", "/dashboard"], ["residents", "/residents"], ["resident detail", `/residents/${payment?.resident_id}`],
  ["fees", "/fees"], ["utilities", "/utilities"], ["billing rules", "/billing"], ["expenses", "/expenses"], ["staff", "/staff"],
  ["staff detail", `/staff/${staffId}`], ["reports", "/reports"], ["complaints", "/complaints"], ["complaint detail", `/complaints/${complaintId}`],
  ["enquiries", "/enquiries"], ["room requests", "/requests"], ["notifications", "/notifications"], ["activity", "/activity"],
  ["team", "/team"], ["roles", "/roles"], ["settings", "/settings"], ["search", "/search?q=ravi"], ["building detail", `/buildings/${buildingId}`],
  ["inventory", `/buildings/${buildingId}/inventory`], ["receipt", `/receipts/${payment?.id}`],
].filter(([name]) => !only || only.some((o) => name.includes(o)));

// the cost of just reaching the database from here, so slow pages can be read in "round trips"
const probe = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
const trips = [];
for (let i = 0; i < 7; i++) { const s = performance.now(); await probe.from("buildings").select("id").limit(1); trips.push(performance.now() - s); }
const trip = med(trips);

const browser = await chromium.launch({ channel: "chrome", headless: true });
const ctx = await browser.newContext();
const page = await ctx.newPage();
await page.goto(`${APP}/login`, { waitUntil: "load" });
await page.getByLabel("Login ID or phone number").fill("demo-owner");
await page.getByLabel("Password", { exact: true }).fill("Demo@12345");
await page.getByRole("button", { name: "Sign in" }).click();
await page.waitForURL(/\/o\//, { timeout: 120000 });

const timeOne = async (path) => {
  const s = performance.now();
  const r = await ctx.request.get(`${APP}/o/${SLUG}${path}`, { timeout: 120000 });
  const body = await r.body();
  return { ms: performance.now() - s, status: r.status(), kb: body.length / 1024 };
};
const rows = [];
for (const [name, path] of pages) {
  const cold = await timeOne(path);
  const warm = [];
  for (let i = 0; i < 4; i++) warm.push((await timeOne(path)).ms);
  rows.push({ page: name, status: cold.status, "cold ms": Math.round(cold.ms), "warm median": Math.round(med(warm)), "warm best": Math.round(Math.min(...warm)), "best in trips": +(Math.min(...warm) / trip).toFixed(1), "html KB": Math.round(cold.kb) });
}
rows.sort((a, b) => b["warm best"] - a["warm best"]);
console.log(`one database round trip from here: ${Math.round(trip)} ms`);
console.table(rows);
await browser.close();
