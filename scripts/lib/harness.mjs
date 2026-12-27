// Shared helpers for the integration check scripts (run against the real Supabase project; everything is cleaned up).
import { createClient } from "@supabase/supabase-js";

export const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
export const pub = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

export const tag = `zz-verify-${Date.now().toString(36)}`;
export const password = "Verify-" + Math.random().toString(36).slice(2) + "9!";
const createdUsers = [];
const createdOrgs = [];
let failures = 0;

export const check = (name, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!ok) failures++;
};

export async function makeUser(suffix) {
  const loginId = `${tag}-${suffix}`.toLowerCase();
  const { data, error } = await admin.auth.admin.createUser({ email: `${loginId}@login.invalid`, password, email_confirm: true });
  if (error) throw new Error(`createUser ${suffix}: ${error.message}`);
  createdUsers.push(data.user.id);
  const { error: pe } = await admin.from("profiles").insert({ id: data.user.id, login_id: loginId, full_name: `Verify ${suffix}`, must_change_password: false });
  if (pe) throw new Error(`profile ${suffix}: ${pe.message}`);
  return { id: data.user.id, loginId };
}

export async function makeOrg(suffix) {
  const { data, error } = await admin.from("organizations").insert({ name: `${tag} ${suffix}`, slug: `${tag}-${suffix}`.toLowerCase() }).select("id").single();
  if (error) throw new Error(`org ${suffix}: ${error.message}`);
  createdOrgs.push(data.id);
  return data.id;
}

export async function addMember(orgId, user, roleName) {
  const { data: role } = await admin.from("roles").select("id").eq("organization_id", orgId).eq("name", roleName).single();
  const { data, error } = await admin.from("org_members").insert({ organization_id: orgId, profile_id: user.id, role_id: role.id }).select("id").single();
  if (error) throw new Error(`member: ${error.message}`);
  return data.id;
}

export async function signIn(user) {
  const c = createClient(url, pub, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email: `${user.loginId}@login.invalid`, password });
  if (error) throw new Error(`sign in ${user.loginId}: ${error.message}`);
  return c;
}

export async function finish(err) {
  if (err) { failures++; console.error("ERROR", err.message); }
  // Users first: organizations cannot be removed while they still have members, and that error used to be ignored,
  // which left test organizations behind in the real project.
  for (const id of createdUsers) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error && !/not found/i.test(error.message)) console.error(`cleanup: could not delete user ${id}: ${error.message}`);
  }
  for (const id of createdOrgs) {
    const { error } = await admin.from("organizations").delete().eq("id", id);
    if (error) { console.error(`cleanup: could not delete organization ${id}: ${error.message}`); failures++; }
  }
  console.log(`cleanup done (${createdOrgs.length} orgs, ${createdUsers.length} users removed)`);
  console.log(failures === 0 ? "ALL CHECKS PASSED" : `${failures} CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}
