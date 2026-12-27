// Verifies L0 console, Team page, Settings forms, and 390px phone-width layout across every screen.
// Usage: APP_URL=http://localhost:3100 node --env-file=.env.local scripts/verify-step0-ui.mjs
import { chromium } from "playwright";
import "./_playwright-ready.mjs";
import { admin, check, finish, makeUser, password, signIn, tag } from "./lib/harness.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3100";
const extraOrgIds = [];
const extraUserIds = [];
let browser;

async function assertNoOverflow(page, label) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  check(`mobile 390px no overflow: ${label}`, scrollWidth <= innerWidth, `scrollWidth=${scrollWidth}, innerWidth=${innerWidth}`);
}

try {
  const l0User = await makeUser("l0");
  await admin.from("profiles").update({ is_platform_admin: true }).eq("id", l0User.id);

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("dialog", (d) => d.accept());
  const jsErrors = [];
  page.on("pageerror", (e) => jsErrors.push(e.message));

  // 1. Login at mobile width
  await page.goto(`${APP}/login`);
  await assertNoOverflow(page, "/login");
  await page.getByLabel("Login ID or phone number").fill(l0User.loginId);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/l0");

  // 2. L0 console: create organization + first owner
  await assertNoOverflow(page, "/l0");
  const orgName = `${tag} L0 Org`;
  const ownerLoginId = `${tag}-l0owner`.toLowerCase();
  const ownerTempPass = "TempPass99!";
  await page.getByLabel("Name", { exact: true }).fill(orgName);
  await page.getByLabel("City").fill("Bengaluru");
  await page.getByLabel("Owner name").fill("L0 Owner");
  await page.getByLabel("Login ID (phone number or username)").fill(ownerLoginId);
  await page.getByLabel("Temporary password").fill(ownerTempPass);
  await page.getByRole("button", { name: "Create organization" }).click();
  await page.waitForURL(/\/l0\/[0-9a-f-]{36}$/);

  const orgId = page.url().split("/").pop();
  extraOrgIds.push(orgId);
  const { data: orgRow } = await admin.from("organizations").select("slug").eq("id", orgId).single();
  const slug = orgRow.slug;

  const { data: createdProfiles } = await admin.from("profiles").select("id").like("login_id", `${tag}-%`);
  for (const p of createdProfiles ?? []) {
    if (p.id !== l0User.id) extraUserIds.push(p.id);
  }

  await assertNoOverflow(page, "/l0/[orgId]");
  await page.getByRole("heading", { name: orgName }).waitFor();

  // L0: suspend and reactivate org
  await page.getByRole("button", { name: "Suspend" }).click();
  await page.getByRole("button", { name: "Reactivate" }).waitFor();
  await page.getByRole("button", { name: "Reactivate" }).click();
  await page.getByRole("button", { name: "Suspend" }).waitFor();
  check("L0 suspend/reactivate works", true);

  // L0: add another member + reset password
  const mgrLoginId = `${tag}-l0mgr`.toLowerCase();
  await page.getByLabel("Full name").fill("L0 Manager");
  await page.getByLabel("Login ID (phone number or username)").fill(mgrLoginId);
  await page.getByLabel("Temporary password").fill("TempPass88!");
  await page.getByRole("button", { name: "Create login" }).click();
  await page.getByText(/Manager account created/).waitFor();
  check("L0 add member works", true);

  const { data: mgrProf } = await admin.from("profiles").select("id").eq("login_id", mgrLoginId).single();
  if (mgrProf) extraUserIds.push(mgrProf.id);

  await page.getByPlaceholder("New temporary password").first().fill("ResetPass77!");
  await page.getByRole("button", { name: "Reset password" }).first().click();
  await page.getByText(/Password reset/).first().waitFor();
  check("L0 reset password works", true);

  // Sign in as the owner using the newly reset password; should redirect to /change-password
  await page.getByRole("link", { name: "All organizations" }).click();
  await page.waitForURL("**/l0");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/login");
  await page.getByLabel("Login ID or phone number").fill(ownerLoginId);
  await page.getByLabel("Password", { exact: true }).fill("ResetPass77!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/change-password");
  await assertNoOverflow(page, "/change-password");
  await page.getByLabel(/^New password/).fill(password);
  await page.getByLabel("Confirm new password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Save password" }).click();
  await page.waitForURL(`**/o/${slug}`);
  check("Forced password change on first login works", true);

  // 3. Create a building, resident, payment so we can check mobile layout on every screen
  await assertNoOverflow(page, "/o/[slug] (empty)");
  const { data: ownerProf } = await admin.from("profiles").select("id").eq("login_id", ownerLoginId).single();
  const cOwner = await signIn({ id: ownerProf.id, loginId: ownerLoginId });
  const { data: bId, error: bErr } = await cOwner.rpc("create_building_with_layout", {
    p_org: orgId,
    p_name: "Mobile Block",
    p_code: "MB",
    p_address: "10 Main Rd",
    p_layout: { floors: [{ label: "Ground", rooms: [{ label: "101", beds: ["A", "B"] }] }] },
  });
  if (bErr) throw new Error(`building rpc: ${bErr.message}`);
  const { data: rTypes } = await cOwner.from("resident_types").select("id").eq("organization_id", orgId).eq("name", "Stay + Food").single();
  const { data: res, error: rErr } = await cOwner
    .from("residents")
    .insert({ organization_id: orgId, building_id: bId, resident_type_id: rTypes.id, full_name: "Mobile Resident", phone: "9000000002" })
    .select("id")
    .single();
  if (rErr) throw new Error(`resident insert: ${rErr.message}`);
  const { data: beds } = await cOwner.from("bed_directory").select("bed_id").eq("building_id", bId);
  const today = new Date().toISOString().slice(0, 10);
  await cOwner.rpc("check_in", { p_resident: res.id, p_bed: beds[0].bed_id, p_start: today });
  await cOwner.rpc("assign_fee", { p_resident: res.id, p_plan: null, p_label: "Monthly rent", p_amount: 5000, p_period_months: 1, p_start: today, p_terms: 1 });
  const { data: payId } = await cOwner.rpc("record_payment", {
    p_resident: res.id, p_amount: 2000, p_method: "upi", p_reference: "UPI-MOB", p_paid_on: today, p_note: null, p_idempotency: crypto.randomUUID(), p_due_ids: null,
  });

  // 4. Settings forms test
  await page.goto(`${APP}/o/${slug}/settings`);
  await assertNoOverflow(page, "/o/[slug]/settings");
  await page.getByLabel("New type name").fill("Short stay");
  await page.getByRole("button", { name: "Add type" }).click();
  await page.getByText("Resident type added").waitFor();
  await page.reload();
  await page.getByText("Short stay").waitFor();
  check("Settings: add resident type works", true);

  await page.getByLabel("Field name").fill("Course");
  await page.getByLabel("Kind of answer").selectOption("select");
  await page.getByLabel(/Options/).fill("BTech\nMBA");
  await page.getByRole("button", { name: "Add field" }).click();
  await page.getByText("Field added to the resident form").waitFor();
  await page.reload();
  await page.getByText("Course", { exact: true }).waitFor();
  await page.getByText(/BTech, MBA/).waitFor();
  check("Settings: add select custom field works", true);

  // 5. Team page forms test
  await page.goto(`${APP}/o/${slug}/team`);
  await assertNoOverflow(page, "/o/[slug]/team");
  const staffLoginId = `${tag}-staff`.toLowerCase();
  const addTeamForm = page.locator("form", { has: page.getByRole("button", { name: "Create login" }) });
  await addTeamForm.getByLabel("Role").selectOption("Staff");
  await addTeamForm.getByLabel("Full name").fill("Team Staff");
  await addTeamForm.getByLabel("Login ID (phone number or username)").fill(staffLoginId);
  await addTeamForm.getByLabel("Temporary password").fill("StaffPass99!");
  await addTeamForm.getByLabel("Mobile Block").check();
  await addTeamForm.getByRole("button", { name: "Create login" }).click();
  await page.getByText(/Staff login created/).waitFor();
  const { data: staffProf } = await admin.from("profiles").select("id").eq("login_id", staffLoginId).single();
  if (staffProf) extraUserIds.push(staffProf.id);
  check("Team: add staff with building access works", true);

  await page.reload();
  await page.getByText("Team Staff").waitFor();
  // Save building access for manager (first non-owner member)
  await page.getByRole("button", { name: "Save access" }).first().click();
  await page.getByText("Building access saved").waitFor();
  check("Team: update building access works", true);

  // Disable then enable login
  await page.getByRole("button", { name: "Disable login" }).first().click();
  await page.getByText("Login disabled").waitFor();
  await page.getByRole("button", { name: "Enable login" }).first().waitFor();
  await page.getByRole("button", { name: "Enable login" }).first().click();
  await page.getByText("Login enabled").waitFor();
  check("Team: disable/enable login works", true);

  // 6. Phone-width pass over remaining screens
  for (const [path, label] of [
    [`/o/${slug}`, "buildings list"],
    [`/o/${slug}/buildings/new`, "building wizard"],
    [`/o/${slug}/buildings/${bId}`, "building detail"],
    [`/o/${slug}/buildings/${bId}/inventory`, "inventory"],
    [`/o/${slug}/residents`, "residents list"],
    [`/o/${slug}/residents/new`, "new resident"],
    [`/o/${slug}/residents/${res.id}`, "resident detail"],
    [`/o/${slug}/fees`, "fees"],
    [`/o/${slug}/receipts/${payId}`, "receipt"],
  ]) {
    await page.goto(`${APP}${path}`);
    await assertNoOverflow(page, label);
  }

  if (ownerProf && !extraUserIds.includes(ownerProf.id)) extraUserIds.push(ownerProf.id);
  check("no JS errors during Step 0 UI pass", jsErrors.length === 0, jsErrors.join(" | "));
  await browser.close();
} catch (e) {
  if (browser) {
    try {
      const pages = browser.contexts().flatMap((c) => c.pages());
      if (pages[0]) {
        console.error("URL at failure:", pages[0].url());
        console.error("Page text:", (await pages[0].locator("body").innerText()).slice(0, 500).replace(/\n+/g, " | "));
      }
    } catch {}
    await browser.close().catch(() => {});
  }
  for (const id of extraUserIds) await admin.auth.admin.deleteUser(id);
  for (const id of extraOrgIds) await admin.from("organizations").delete().eq("id", id);
  await finish(e);
}

for (const id of extraUserIds) await admin.auth.admin.deleteUser(id);
for (const id of extraOrgIds) await admin.from("organizations").delete().eq("id", id);
await finish();
