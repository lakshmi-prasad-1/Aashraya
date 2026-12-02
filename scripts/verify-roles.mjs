// Roles and permissions management (database rules). Usage: node --env-file=.env.local scripts/verify-roles.mjs
import { admin, check, finish, makeOrg, makeUser, addMember, signIn } from "./lib/harness.mjs";

const denied = (r) => !!r.error;
try {
  const org = await makeOrg("roles");
  const orgX = await makeOrg("rolesx");
  const [owner, mgr, acct, ownerX] = await Promise.all([makeUser("own"), makeUser("mgr"), makeUser("acct"), makeUser("ownx")]);
  await addMember(org, owner, "Owner");
  await addMember(org, mgr, "Manager");
  await addMember(orgX, ownerX, "Owner");
  const [cOwner, cMgr, cX] = await Promise.all([signIn(owner), signIn(mgr), signIn(ownerX)]);

  const roles = (await cOwner.from("roles").select("id, name, is_owner").eq("organization_id", org)).data;
  const ownerRole = roles.find((r) => r.is_owner).id;
  const managerRole = roles.find((r) => r.name === "Manager").id;
  const staffRole = roles.find((r) => r.name === "Staff").id;
  const perms = async (roleId) => ((await admin.from("role_permissions").select("permission_key").eq("role_id", roleId)).data ?? []).map((p) => p.permission_key).sort();

  const created = await cOwner.rpc("create_custom_role", { p_org: org, p_name: "  Accountant ", p_keys: ["fees.view", "payments.record", "reports.view", "residents.view", "nonsense.key"] });
  check("an owner can create a custom role", !created.error && !!created.data, created.error?.message);
  const acctRole = created.data;
  check("unknown permission keys are ignored, duplicates removed", JSON.stringify(await perms(acctRole)) === JSON.stringify(["fees.view", "payments.record", "reports.view", "residents.view"]));
  check("the name is trimmed", (await admin.from("roles").select("name").eq("id", acctRole).single()).data.name === "Accountant");
  check("a duplicate role name (any case) is refused", (await cOwner.rpc("create_custom_role", { p_org: org, p_name: "accountant", p_keys: [] })).error?.code === "23505");
  check("an empty or 41-character name is refused", denied(await cOwner.rpc("create_custom_role", { p_org: org, p_name: "  ", p_keys: [] })) && denied(await cOwner.rpc("create_custom_role", { p_org: org, p_name: "x".repeat(41), p_keys: [] })));

  check("a manager (no roles.manage) cannot create roles", (await cMgr.rpc("create_custom_role", { p_org: org, p_name: "Boss", p_keys: ["org.manage"] })).error?.code === "42501");
  check("a manager cannot grant themselves more permissions", (await cMgr.rpc("set_role_permissions", { p_role: managerRole, p_keys: ["roles.manage", "org.manage"] })).error?.code === "42501");
  check("...nor delete a role", (await cMgr.rpc("delete_custom_role", { p_role: acctRole })).error?.code === "42501");
  check("another organization's owner cannot touch these roles", denied(await cX.rpc("set_role_permissions", { p_role: acctRole, p_keys: [] })) && denied(await cX.rpc("delete_custom_role", { p_role: acctRole })));
  check("direct writes to role permissions are not possible for a manager", denied(await cMgr.from("role_permissions").insert({ organization_id: org, role_id: managerRole, permission_key: "roles.manage" })));

  check("the Owner role cannot be changed (you can never lock yourself out)", (await cOwner.rpc("set_role_permissions", { p_role: ownerRole, p_keys: [] })).error?.code === "23514");
  check("...and still has every permission", (await perms(ownerRole)).length === (await admin.from("permissions").select("key")).data.length);

  check("permissions of a role can be changed", !(await cOwner.rpc("set_role_permissions", { p_role: acctRole, p_keys: ["fees.view", "reports.view"] })).error && JSON.stringify(await perms(acctRole)) === JSON.stringify(["fees.view", "reports.view"]));
  check("changing a default role works too (Staff loses fee access)", !(await cOwner.rpc("set_role_permissions", { p_role: staffRole, p_keys: ["buildings.view", "residents.view", "complaints.manage"] })).error && !(await perms(staffRole)).includes("fees.view"));

  // the new role really controls access
  const member = await addMember(org, acct, "Accountant");
  const cAcct = await signIn(acct);
  const layout = { floors: [{ label: "G", rooms: [{ label: "101", beds: ["A"] }] }] };
  const b = (await cOwner.rpc("create_building_with_layout", { p_org: org, p_name: "A", p_code: "", p_address: "", p_layout: layout })).data;
  await cOwner.rpc("set_member_buildings", { p_member: member, p_buildings: [b] });
  const today = new Date().toISOString().slice(0, 10);
  check("the custom role's permissions apply: it may view fees", !(await cAcct.rpc("fees_overview", { p_org: org, p_today: today, p_month_start: `${today.slice(0, 7)}-01` })).error);
  check("...but cannot raise complaints (not granted)", (await cAcct.rpc("create_complaint", { p_building: b, p_title: "x", p_description: "", p_category: "other", p_priority: "low", p_resident: null, p_room: null, p_area: null })).error?.code === "42501");
  await cOwner.rpc("set_role_permissions", { p_role: acctRole, p_keys: ["fees.view", "reports.view", "complaints.manage"] });
  check("granting a permission takes effect immediately", !(await cAcct.rpc("create_complaint", { p_building: b, p_title: "x", p_description: "", p_category: "other", p_priority: "low", p_resident: null, p_room: null, p_area: null })).error);

  // deleting
  check("a role that people still have cannot be deleted", (await cOwner.rpc("delete_custom_role", { p_role: acctRole })).error?.code === "23514");
  check("the default roles cannot be deleted", (await cOwner.rpc("delete_custom_role", { p_role: managerRole })).error?.code === "23514" && (await cOwner.rpc("delete_custom_role", { p_role: ownerRole })).error?.code === "23514");
  const spare = (await cOwner.rpc("create_custom_role", { p_org: org, p_name: "Spare", p_keys: ["fees.view"] })).data;
  check("an unused custom role can be deleted, with its permissions", !(await cOwner.rpc("delete_custom_role", { p_role: spare })).error && (await admin.from("roles").select("id").eq("id", spare)).data.length === 0 && (await perms(spare)).length === 0);

  await finish();
} catch (e) {
  await finish(e);
}
