// Renders every page as a real signed-in user against a RUNNING app and real (temporary) data.
// Catches wrong column names, broken queries and permission redirects that type-checking cannot.
// Usage: (start the app, e.g. `npx next start -p 3100`)  then
//        APP_URL=http://localhost:3100 node --env-file=.env.local scripts/smoke-pages.mjs
import { admin, check, finish, makeOrg, makeUser, addMember, signIn, url as supaUrl, tag } from "./lib/harness.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3100";
const ref = new URL(supaUrl).hostname.split(".")[0];
const today = new Date().toISOString().slice(0, 10);

/** Builds the cookies @supabase/ssr expects for a signed-in session. */
async function cookieFor(client) {
  const { data } = await client.auth.getSession();
  const value = "base64-" + Buffer.from(JSON.stringify(data.session)).toString("base64url");
  const name = `sb-${ref}-auth-token`;
  const size = 3180;
  if (value.length <= size) return `${name}=${value}`;
  const parts = [];
  for (let i = 0; i * size < value.length; i++) parts.push(`${name}.${i}=${value.slice(i * size, (i + 1) * size)}`);
  return parts.join("; ");
}

async function get(path, cookie) {
  const res = await fetch(APP + path, { headers: cookie ? { cookie } : {}, redirect: "manual" });
  return { status: res.status, location: res.headers.get("location"), text: await res.text() };
}

try {
  const orgId = await makeOrg("smoke");
  const slug = `${tag}-smoke`.toLowerCase();
  const [owner, mgr] = await Promise.all([makeUser("owner"), makeUser("mgr")]);
  await addMember(orgId, owner, "Owner");
  const mgrMember = await addMember(orgId, mgr, "Manager");
  const cOwner = await signIn(owner);
  const cMgr = await signIn(mgr);

  const bId = (await cOwner.rpc("create_building_with_layout", {
    p_org: orgId, p_name: "Smoke Block", p_code: "SB", p_address: "1 Test Road",
    p_layout: { floors: [{ label: "Ground", rooms: [{ label: "101", beds: ["A", "B"] }] }] },
  })).data;
  await cOwner.rpc("set_member_buildings", { p_member: mgrMember, p_buildings: [bId] });

  const { data: types } = await cOwner.from("resident_types").select("id, name").eq("organization_id", orgId);
  await admin.from("custom_field_definitions").insert({ organization_id: orgId, entity: "resident", key: "company", label: "Company name", field_type: "text", required: false });
  const res = (await cOwner.from("residents").insert({
    organization_id: orgId, building_id: bId, resident_type_id: types.find((t) => t.name === "Stay + Food").id,
    full_name: "Smoke Resident", phone: "9000000001", custom: { company: "Acme" },
  }).select("id").single()).data;
  const { data: beds } = await cOwner.from("bed_directory").select("bed_id").eq("building_id", bId);
  await cOwner.rpc("check_in", { p_resident: res.id, p_bed: beds[0].bed_id, p_start: today });
  await cOwner.rpc("assign_fee", { p_resident: res.id, p_plan: null, p_label: "Smoke hostel fee", p_amount: 4000, p_period_months: 1, p_start: today, p_terms: 2 });
  const payId = (await cOwner.rpc("record_payment", { p_resident: res.id, p_amount: 1500, p_method: "upi", p_reference: "UPI123", p_paid_on: today, p_note: null, p_idempotency: crypto.randomUUID(), p_due_ids: null })).data;
  const { data: fan } = await cOwner.from("catalog_items").select("id").eq("organization_id", orgId).eq("kind", "item_type").eq("name", "Ceiling fan").single();
  const { data: room } = await cOwner.from("rooms").select("id").eq("building_id", bId).single();
  await cOwner.from("inventory_items").insert({ organization_id: orgId, building_id: bId, room_id: room.id, item_type_id: fan.id, quantity: 2 });
  await cOwner.from("fee_plans").insert({ organization_id: orgId, name: "Smoke yearly plan", amount: 60000, period_months: 12 });
  await cOwner.rpc("record_deposit", { p_resident: res.id, p_kind: "received", p_amount: 5000, p_method: "cash", p_reference: null, p_date: today, p_note: null });

  const owner_c = await cookieFor(cOwner);
  const mgr_c = await cookieFor(cMgr);

  const noAuth = await get(`/o/${slug}`, null);
  check("signed-out visitors are sent to /login", noAuth.status >= 300 && noAuth.status < 400 && /\/login/.test(noAuth.location ?? ""), `${noAuth.status} ${noAuth.location}`);

  const pages = [
    [`/o/${slug}`, "Smoke Block", "buildings list"],
    [`/o/${slug}/buildings/new`, "Quick start", "building wizard"],
    [`/o/${slug}/buildings/${bId}`, "Ground", "building page (floor shown)"],
    [`/o/${slug}/buildings/${bId}`, "Smoke Resident", "building page (bed occupant shown)"],
    [`/o/${slug}/buildings/${bId}/inventory`, "Ceiling fan", "inventory"],
    [`/o/${slug}/residents`, "Smoke Resident", "residents list"],
    [`/o/${slug}/reservations`, "Reserve a bed", "reservations"],
    [`/o/${slug}/residents/new`, "Company name", "add resident (custom field shown)"],
    [`/o/${slug}/residents/${res.id}`, "Smoke hostel fee", "resident page (dues)"],
    [`/o/${slug}/residents/${res.id}`, "R-000001", "resident page (receipt listed)"],
    [`/o/${slug}/residents/${res.id}`, "Room 101", "resident page (bed)"],
    [`/o/${slug}/residents/${res.id}`, "Security deposit", "resident page (deposit)"],
    [`/o/${slug}/fees`, "Smoke yearly plan", "fees overview + plans"],
    [`/o/${slug}/settings`, "Resident types", "settings"],
    [`/o/${slug}/team`, "Add a team member", "team"],
    [`/o/${slug}/receipts/${payId}`, "Payment receipt", "receipt"],
    [`/o/${slug}/enquiries`, "Add an enquiry", "enquiries"],
    [`/o/${slug}/utilities`, "Enter the bill", "utility bills"],
    [`/o/${slug}/reports?report=profit`, "Profit by building", "profit report"],
  ];
  for (const [path, needle, label] of pages) {
    const r = await get(path, owner_c);
    check(`owner: ${label} renders`, r.status === 200 && r.text.includes(needle) && !/Application error|digest/i.test(r.text.slice(0, 20000)), `${r.status}${r.status !== 200 ? " " + (r.location ?? "") : ""}${r.status === 200 && !r.text.includes(needle) ? ` (missing "${needle}")` : ""}`);
  }
  const rec = await get(`/o/${slug}/receipts/${payId}`, owner_c);
  check("receipt shows amount, resident and reference", /1,500(\.00)?/.test(rec.text) && rec.text.includes("Smoke Resident") && rec.text.includes("UPI123"));
  const rp = await get(`/o/${slug}/residents/${res.id}`, owner_c);
  check("resident page shows correct balance math (8000 due - 1500 paid = 6,500 owed)", /6,500(\.00)?/.test(rp.text), "");
  check("resident page shows deposit held (5,000)", /5,000(\.00)?/.test(rp.text));
  check("custom field value is shown in the edit form", rp.text.includes("Acme"));

  // manager (building-scoped, no members.manage / org.manage)
  for (const [path, needle, label] of [
    [`/o/${slug}`, "Smoke Block", "buildings"], [`/o/${slug}/residents/${res.id}`, "Smoke hostel fee", "resident"], [`/o/${slug}/fees`, "Fee plans", "fees"],
  ]) {
    const r = await get(path, mgr_c);
    check(`manager: ${label} renders`, r.status === 200 && r.text.includes(needle), String(r.status));
  }
  for (const p of ["team", "settings"]) {
    const r = await get(`/o/${slug}/${p}`, mgr_c);
    // Either a real HTTP redirect, or (since pages show a loading skeleton first) a redirect sent inside the stream with none of the page's content.
    const streamed = r.status === 200 && r.text.includes(`NEXT_REDIRECT;replace;/o/${slug};`) && !r.text.includes("Save organization") && !/Invite|Add member/.test(r.text);
    check(`manager is redirected away from /${p}`, (r.status >= 300 && r.status < 400) || streamed, String(r.status));
  }
  const mr = await get(`/o/${slug}/residents/${res.id}`, mgr_c);
  check("manager sees no 'Reverse' control (lacks payments.reverse)", !/>Reverse</.test(mr.text));
  const or = await get(`/o/${slug}/residents/${res.id}`, owner_c);
  check("owner does see 'Reverse'", /Reverse/.test(or.text));

  // other org's owner cannot read this organization's pages
  const otherOrg = await makeOrg("smoke2");
  const other = await makeUser("other");
  await addMember(otherOrg, other, "Owner");
  const otherCookie = await cookieFor(await signIn(other));
  const blocked = await get(`/o/${slug}/residents/${res.id}`, otherCookie);
  check("another organization's owner gets 404 for this resident", blocked.status === 404, String(blocked.status));
  const blockedReceipt = await get(`/o/${slug}/receipts/${payId}`, otherCookie);
  check("and cannot open its receipts", blockedReceipt.status === 404, String(blockedReceipt.status));

  await finish();
} catch (e) {
  await finish(e);
}
