// Second pass for the TEST organization only (slug demo-sunrise): adds floors with non-clashing room labels,
// seats residents who have no bed, then adds complaints/inventory with the correct enum values.
import { createClient } from "@supabase/supabase-js";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, pub = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const org = (await admin.from("organizations").select("id,name").eq("slug", "demo-sunrise").maybeSingle()).data;
if (!org || org.name !== "Sunrise PG & Hostels") { console.error("test org not found"); process.exit(1); }
const c = createClient(url, pub, { auth: { persistSession: false } });
const si = await c.auth.signInWithPassword({ email: "demo-owner@login.invalid", password: "Demo@12345" }); if (si.error) throw si.error;
let seed = 4242; const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)]; const int = (a, b) => a + Math.floor(rnd() * (b - a + 1)); const chance = (p) => rnd() < p;
const errs = new Map(); const bump = (k, m) => errs.set(`${k}: ${m}`, (errs.get(`${k}: ${m}`) ?? 0) + 1);

const blds = (await c.from("buildings").select("id,code").eq("organization_id", org.id)).data;
const b1 = blds.find((b) => b.code === "SBP").id, b2 = blds.find((b) => b.code === "LLP").id;
const lay = (labels, rooms, bedsPer, start) => ({ floors: labels.map((label, f) => ({ label, rooms: Array.from({ length: rooms }, (_, r) => ({ label: String(start + f * 100 + r + 1), beds: Array.from({ length: bedsPer[(f + r) % bedsPer.length] }, (_, b) => String.fromCharCode(65 + b)) })) })) });
for (const [b, l] of [[b1, lay(["Floor 3", "Floor 4", "Terrace block"], 8, [2, 3, 4, 3], 400)], [b2, lay(["Floor 2", "Floor 3"], 7, [2, 3, 3, 4], 300)]]) {
  const r = await c.rpc("add_layout_to_building", { p_building: b, p_layout: l }); if (r.error) bump("add floors", r.error.message);
}
const beds = (await c.from("bed_directory").select("bed_id,building_id").eq("organization_id", org.id)).data;
const taken = new Set((await c.from("stays").select("bed_id").eq("organization_id", org.id).is("end_date", null)).data.map((s) => s.bed_id));
const free = { [b1]: beds.filter((b) => b.building_id === b1 && !taken.has(b.bed_id)).map((b) => b.bed_id), [b2]: beds.filter((b) => b.building_id === b2 && !taken.has(b.bed_id)).map((b) => b.bed_id) };
console.log("free beds", free[b1].length, free[b2].length);
// residents who have a bed-type plan (not Food only) but no current stay
const res = (await c.from("residents").select("id,building_id,join_date,resident_types(name)").eq("organization_id", org.id).eq("status", "active").limit(1000)).data;
const staying = new Set((await c.from("stays").select("resident_id").eq("organization_id", org.id).is("end_date", null)).data.map((s) => s.resident_id));
let seated = 0;
for (const r of res) {
  if (staying.has(r.id) || r.resident_types?.name === "Food only") continue;
  if (chance(0.06)) continue; // leave a few without a bed on purpose
  const bed = free[r.building_id]?.shift(); if (!bed) continue;
  const e = await c.rpc("check_in", { p_resident: r.id, p_bed: bed, p_start: r.join_date });
  if (e.error) bump("check_in", e.error.message); else seated++;
}
console.log("seated", seated);
const items = (await c.from("catalog_items").select("id").eq("organization_id", org.id).eq("kind", "item_type")).data;
const rooms = (await c.from("rooms").select("id,building_id").eq("organization_id", org.id).is("archived_at", null).limit(120)).data;
let inv = 0;
for (const rm of rooms.filter(() => chance(0.4))) { const e = await c.from("inventory_items").insert({ organization_id: org.id, building_id: rm.building_id, room_id: rm.id, item_type_id: pick(items).id, quantity: int(1, 4), condition: pick(["good", "working", "needs_repair", "damaged", "missing"]) }); if (e.error) bump("inventory", e.error.message); else inv++; }
const staff = (await c.from("staff").select("id").eq("organization_id", org.id)).data;
const act = res.filter((r) => staying.has(r.id));
const titles = [["Tap leaking", "plumbing"], ["Wi-Fi slow", "internet"], ["Bulb fused", "electrical"], ["Food was cold", "food"], ["Geyser not heating", "plumbing"], ["Fan makes noise", "furniture"], ["Bathroom not cleaned", "cleaning"], ["Loud music after 11 pm", "noise"], ["Main gate left open at night", "security"], ["Wrong room allotted", "other"]];
let cm = 0;
for (let i = 0; i < 18; i++) {
  const [t, cat] = pick(titles); const r = pick(act.length ? act : res);
  const id = await c.rpc("create_complaint", { p_building: r.building_id, p_title: t, p_description: "Please check.", p_category: cat, p_priority: pick(["low", "normal", "high", "urgent"]), p_resident: r.id, p_room: null, p_area: null });
  if (id.error) { bump("complaint", id.error.message); continue; } cm++;
  if (chance(0.5)) await c.rpc("assign_complaint", { p_complaint: id.data, p_staff: pick(staff).id });
}
console.log("inventory", inv, "complaints", cm);
for (const [k, n] of errs) console.log(`x${n} ${k}`);
await admin.rpc("generate_overdue_notifications");
