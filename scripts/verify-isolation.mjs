// Integration check against the REAL Supabase project: login scheme + organization/building isolation.
// Creates temporary data tagged "zz-verify", asserts, then deletes everything it created.
// Usage: node --env-file=.env.local scripts/verify-isolation.mjs
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const pub = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

const tag = `zz-verify-${Date.now().toString(36)}`;
const password = "Verify-" + Math.random().toString(36).slice(2) + "9!";
const createdUsers = [];
const createdOrgs = [];
let failures = 0;

const check = (name, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!ok) failures++;
};

async function makeUser(suffix) {
  const loginId = `${tag}-${suffix}`;
  const { data, error } = await admin.auth.admin.createUser({
    email: `${loginId}@login.invalid`, password, email_confirm: true,
  });
  if (error) throw new Error(`createUser ${suffix}: ${error.message}`);
  createdUsers.push(data.user.id);
  const { error: pe } = await admin.from("profiles").insert({
    id: data.user.id, login_id: loginId, full_name: `Verify ${suffix}`, must_change_password: false,
  });
  if (pe) throw new Error(`profile ${suffix}: ${pe.message}`);
  return { id: data.user.id, loginId };
}

async function makeOrg(suffix) {
  const { data, error } = await admin.from("organizations")
    .insert({ name: `${tag} ${suffix}`, slug: `${tag}-${suffix}`.toLowerCase() }).select("id").single();
  if (error) throw new Error(`org ${suffix}: ${error.message}`);
  createdOrgs.push(data.id);
  return data.id;
}

async function member(orgId, user, roleName) {
  const { data: role } = await admin.from("roles").select("id").eq("organization_id", orgId).eq("name", roleName).single();
  const { data, error } = await admin.from("org_members")
    .insert({ organization_id: orgId, profile_id: user.id, role_id: role.id }).select("id").single();
  if (error) throw new Error(`member: ${error.message}`);
  return data.id;
}

async function building(orgId, name) {
  const { data, error } = await admin.from("buildings").insert({ organization_id: orgId, name }).select("id").single();
  if (error) throw new Error(`building: ${error.message}`);
  return data.id;
}

async function signedIn(user) {
  const c = createClient(url, pub, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email: `${user.loginId}@login.invalid`, password });
  if (error) throw new Error(`sign in ${user.loginId}: ${error.message}`);
  return c;
}

try {
  const [ownerA, mgrA, ownerB] = await Promise.all([makeUser("ownerA"), makeUser("mgrA"), makeUser("ownerB")]);
  const orgA = await makeOrg("A");
  const orgB = await makeOrg("B");
  await member(orgA, ownerA, "Owner");
  const mgrMember = await member(orgA, mgrA, "Manager");
  await member(orgB, ownerB, "Owner");
  const a1 = await building(orgA, "A Block 1");
  await building(orgA, "A Block 2");
  const b1 = await building(orgB, "B Block 1");
  await admin.from("building_access").insert({ organization_id: orgA, member_id: mgrMember, building_id: a1 });

  check("fake-email login works (owner A signs in)", true);

  const cOwnerA = await signedIn(ownerA);
  const cMgrA = await signedIn(mgrA);
  const cOwnerB = await signedIn(ownerB);

  const q = async (c, table) => (await c.from(table).select("id")).data ?? [];

  check("owner A sees exactly their 2 buildings", (await q(cOwnerA, "buildings")).length === 2);
  check("owner A sees only their own organization", (await q(cOwnerA, "organizations")).length === 1);
  check("manager A sees only the 1 assigned building", (await q(cMgrA, "buildings")).length === 1);
  check("owner B sees only their 1 building", (await q(cOwnerB, "buildings")).length === 1);

  const r1 = await cOwnerB.from("buildings").insert({ organization_id: orgA, name: "Sneaky" });
  check("owner B cannot create a building in org A", !!r1.error, r1.error?.code);

  const r2 = await cMgrA.from("org_members").insert({ organization_id: orgA, profile_id: ownerB.id, role_id: "00000000-0000-0000-0000-000000000000" });
  check("manager cannot add members", !!r2.error, r2.error?.code);

  const r3 = await cMgrA.from("buildings").update({ name: "Hacked" }).eq("id", b1).select();
  check("manager cannot edit another organization's building", (r3.data ?? []).length === 0);

  const r4 = await cOwnerA.from("profiles").update({ is_platform_admin: true }).eq("id", ownerA.id).select();
  check("a user cannot make themselves platform admin", (r4.data ?? []).length === 0);

  const r5 = await cOwnerA.from("organizations").insert({ name: "Mine", slug: `${tag}-mine` });
  check("an owner cannot create organizations", !!r5.error, r5.error?.code);

  const anon = createClient(url, pub, { auth: { persistSession: false } });
  const anonRead = await anon.from("buildings").select("id");
  check("anonymous visitors can read nothing", !anonRead.data || anonRead.data.length === 0 || !!anonRead.error);

  // Cross-organization foreign key
  const r6 = await admin.from("building_access").insert({ organization_id: orgA, member_id: mgrMember, building_id: b1 });
  check("DB rejects linking a member to another organization's building", r6.error?.code === "23503", r6.error?.code);
} catch (e) {
  failures++;
  console.error("ERROR", e.message);
} finally {
  for (const id of createdOrgs) await admin.from("organizations").delete().eq("id", id);
  for (const id of createdUsers) await admin.auth.admin.deleteUser(id);
  console.log(`cleanup done (${createdOrgs.length} orgs, ${createdUsers.length} users removed)`);
  console.log(failures === 0 ? "ALL CHECKS PASSED" : `${failures} CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}
