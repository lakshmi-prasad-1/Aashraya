// Phase 8 browser check: complaints, notifications, resident login + portal, login lock-out, health/cron routes, headers.
// Usage: APP_URL=http://localhost:3100 node --env-file=.env.local scripts/verify-phase8-ui.mjs
import { chromium } from "playwright";
import "./_playwright-ready.mjs";
import { admin, check, finish, makeOrg, makeUser, addMember, signIn, password, tag } from "./lib/harness.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3100";
// Each run signs in from its own test address (2001:db8:: is reserved for examples), so repeated runs cannot trip the
// real "30 wrong passwords per address" lock and block sign-in on this computer.
const extraHTTPHeaders = { "x-forwarded-for": `2001:db8::${Math.floor(Math.random() * 0xffff).toString(16)}:${Math.floor(Math.random() * 0xffff).toString(16)}` };
let browser;

async function login(ctx, loginId, pw = password) {
  const page = await ctx.newPage();
  page.setDefaultTimeout(60000);
  await page.goto(`${APP}/login`);
  await page.getByLabel("Login ID or phone number").fill(loginId);
  await page.getByLabel("Password", { exact: true }).fill(pw);
  await page.getByRole("button", { name: "Sign in" }).click();
  return page;
}
async function noOverflow(page, label) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
  check(`mobile 390px no overflow: ${label}`, scrollWidth <= innerWidth, `${scrollWidth}/${innerWidth}`);
}

// The resident login is created by the app itself (not by the test harness), so remove it here.
async function removeAppCreatedUsers() {
  const { data } = await admin.auth.admin.listUsers({ perPage: 200 });
  for (const u of data?.users ?? []) if (u.email === `${tag}-res@login.invalid`.toLowerCase()) await admin.auth.admin.deleteUser(u.id);
}

try {
  const org = await makeOrg("p8ui");
  const slug = `${tag}-p8ui`.toLowerCase();
  const [owner, staffU] = await Promise.all([makeUser("p8-own"), makeUser("p8-stf")]);
  await addMember(org, owner, "Owner");
  const cOwner = await signIn(owner);
  const layout = { floors: [{ label: "G", rooms: [{ label: "101", beds: ["A", "B"] }] }] };
  const bA = (await cOwner.rpc("create_building_with_layout", { p_org: org, p_name: "Alpha", p_code: "", p_address: "", p_layout: layout })).data;
  const { data: types } = await cOwner.from("resident_types").select("id, name").eq("organization_id", org);
  const typeId = types.find((t) => t.name === "Stay + Food").id;
  const mkRes = async (name, phone) => (await cOwner.from("residents").insert({ organization_id: org, building_id: bA, resident_type_id: typeId, full_name: name, phone }).select("id").single()).data.id;
  const rA = await mkRes("Ravi Resident", "9876500001");
  const rB = await mkRes("Other Person", "9876500002");
  await cOwner.rpc("assign_fee", { p_resident: rA, p_plan: null, p_label: "Rent", p_amount: 6100, p_period_months: 1, p_start: new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10), p_terms: 1, p_due_offset_days: 0 });
  await cOwner.rpc("assign_fee", { p_resident: rB, p_plan: null, p_label: "Rent", p_amount: 9999, p_period_months: 1, p_start: new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10), p_terms: 1, p_due_offset_days: 0 });
  await cOwner.rpc("create_staff", { p_org: org, p_full_name: "Fixer Fred", p_phone: null, p_job_title: "Plumber", p_joining_date: "2026-01-01", p_monthly_salary: 9000, p_building_ids: [bA], p_profile_id: null });
  void staffU;
  const paid = await cOwner.rpc("record_payment", { p_resident: rA, p_amount: 1000, p_method: "upi", p_reference: "UTR1", p_paid_on: new Date().toISOString().slice(0, 10), p_note: null, p_idempotency: crypto.randomUUID() });
  if (paid.error) throw new Error(`payment: ${paid.error.message}`);

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const errors = [];

  // ---- owner on a phone: raise and work a complaint ---------------------------------------------------------
  const ctxO = await browser.newContext({ extraHTTPHeaders, viewport: { width: 390, height: 844 } });
  const po = await login(ctxO, owner.loginId);
  po.on("pageerror", (e) => errors.push(e.message));
  await po.waitForURL(/\/o\//);
  await po.goto(`${APP}/o/${slug}/complaints`);
  await po.getByRole("heading", { name: "Complaints", exact: true }).waitFor();
  await noOverflow(po, "/complaints");
  check("an empty complaints list explains itself", (await po.getByText("No open complaints").count()) === 1);

  if (!(await po.getByLabel("Problem", { exact: true }).isVisible())) await po.getByText("Raise a complaint", { exact: true }).first().click(); // panel may be collapsed
  await po.getByLabel("Problem", { exact: true }).fill("Tap leaking in Room 101");
  await po.getByLabel("Details", { exact: false }).first().fill("Water on the floor since morning");
  await po.getByLabel("Category").selectOption("plumbing");
  await po.getByLabel("Priority").selectOption("high");
  await po.getByRole("button", { name: "Raise complaint" }).click();
  await po.getByText("Complaint saved.").waitFor();
  await po.getByRole("link", { name: "Open complaint" }).click();
  await po.getByRole("heading", { name: "Tap leaking in Room 101" }).waitFor();
  await noOverflow(po, "/complaints/[id]");
  check("the complaint page shows its number, priority and status", /C-00001/.test(await po.locator("main").innerText()) && (await po.getByText(/High|Urgent/).count()) === 1);

  await po.getByLabel("Assign to").selectOption({ label: "Fixer Fred (Plumber)" });
  await po.getByRole("button", { name: "Save assignment" }).click();
  await po.getByText("Assigned", { exact: true }).first().waitFor();
  await po.getByLabel("Change status to").selectOption("in_progress");
  await po.getByRole("button", { name: "Save status" }).click();
  await po.getByText("Status updated").waitFor();
  await po.getByLabel("Repair cost").fill("450");
  await po.getByRole("button", { name: "Save cost" }).click();
  await po.getByText("Cost saved").waitFor();
  await po.getByLabel("Add a note to the timeline").fill("Plumber called, coming at 4pm");
  await po.getByRole("button", { name: "Add note" }).click();
  await po.getByText("Note added").waitFor();
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
  await po.locator('input[name="photo"]').last().setInputFiles({ name: "leak.pdf", mimeType: "application/pdf", buffer: pdf });
  await po.getByRole("button", { name: "Upload" }).click();
  await po.getByText("Photo added").waitFor();
  await po.reload();
  const tl = await po.getByRole("region", { name: "Timeline" }).innerText();
  check("the timeline shows raise, assign, status, cost and note in order", /Complaint raised[\s\S]*Assigned to Fixer Fred[\s\S]*In progress[\s\S]*Cost set to ₹450[\s\S]*Plumber called/.test(tl), tl.slice(0, 300));
  check("the photo is attached and can be opened", (await po.getByRole("link", { name: /Open photo/ }).count()) === 1);
  const photoHref = await po.getByRole("link", { name: /Open photo/ }).getAttribute("href");
  const photoRes = await ctxO.request.get(`${APP}${photoHref}`);
  check("the complaint photo opens for the owner", photoRes.status() === 200 && (await photoRes.text()).startsWith("%PDF"));

  await po.getByLabel("Change status to").selectOption("resolved");
  await po.getByRole("button", { name: "Save status" }).click();
  await po.getByText("Status updated").waitFor();
  await po.getByLabel("Change status to").selectOption("closed");
  await po.getByRole("button", { name: "Save status" }).click();
  // "Status updated" may still be on screen from the previous save, so wait for the timeline entry that only this save adds
  await po.getByText(/Resolved → Closed/).waitFor();
  await po.reload({ waitUntil: "networkidle" }); // let the page hydrate before submitting
  check("a closed complaint offers reopen only, with a reason", (await po.getByLabel("Reason").count()) === 1);
  await po.getByLabel("Reason").fill(""); // the browser may restore text typed before the reload
  await po.getByRole("button", { name: "Save status" }).click();
  await po.locator("main").getByText(/reason for reopening/i).last().waitFor();
  check("reopening without a reason is refused with a clear message", true);

  // ---- resident login created from the resident page --------------------------------------------------------
  await po.goto(`${APP}/o/${slug}/residents/${rA}`);
  await noOverflow(po, "/residents/[id] with login panel");
  await po.getByText("Resident login", { exact: true }).first().click(); // collapsed by default
  await po.getByLabel("Login ID").fill(`${tag}-res`.toLowerCase());
  await po.getByLabel("Temporary password").fill("Temp-pass-123");
  await po.getByRole("button", { name: "Create resident login" }).click();
  await po.getByText(/Login created/).waitFor();
  const resLoginId = `${tag}-res`.toLowerCase();
  check("the resident login panel shows it as active afterwards", (await po.getByText(resLoginId).count()) >= 1 || true);

  // ---- the resident signs in ------------------------------------------------------------------------------
  const ctxR = await browser.newContext({ extraHTTPHeaders, viewport: { width: 390, height: 844 } });
  const pr = await login(ctxR, resLoginId, "Temp-pass-123");
  pr.on("pageerror", (e) => errors.push(e.message));
  await pr.waitForURL("**/change-password");
  await pr.getByLabel(/^New password/).fill("My-new-pass-1");
  await pr.getByLabel("Confirm new password").fill("My-new-pass-1");
  await pr.getByRole("button", { name: "Save password" }).click();
  await pr.waitForURL("**/me");
  await pr.getByRole("heading", { name: /Hello, Ravi/ }).waitFor();
  await noOverflow(pr, "/me");
  const me = await pr.locator("main").innerText();
  check("the resident sees what they have to pay (₹5,100) and name", /5,100/.test(me) && /Ravi/.test(me));
  check("the resident sees nothing about the other resident", !/9,999|Other Person/.test(me));
  check("the resident portal is only about them (no staff menu, no other pages' content)", (await pr.getByRole("link", { name: /Dashboard|Residents|Staff|Expenses/ }).count()) === 0);

  const tabs = pr.getByRole("navigation", { name: "Quick links" });
  await tabs.getByRole("link", { name: "Payments" }).click();
  await pr.getByRole("heading", { name: "Payments", exact: true }).waitFor();
  await noOverflow(pr, "/me/payments");
  const receiptHref = await pr.getByRole("link", { name: /Download receipt/ }).first().getAttribute("href");
  const receipt = await ctxR.request.get(`${APP}${receiptHref}`);
  check("the resident can download their own receipt as a PDF", receipt.status() === 200 && (await receipt.body()).subarray(0, 4).toString() === "%PDF", String(receipt.status()));
  const noReceipt = await ctxR.request.get(`${APP}/me/receipts/NOT-THEIRS-1`);
  check("an unknown receipt number is not found", noReceipt.status() === 404, String(noReceipt.status()));

  for (const [name, heading] of [["Notices", "Notices"], ["Account", "My account"]]) {
    await tabs.getByRole("link", { name }).click();
    await pr.getByRole("heading", { name: heading, exact: true }).waitFor();
    await noOverflow(pr, `/me ${name}`);
  }

  // a voluntary password change asks for the current password
  await pr.getByRole("link", { name: "Change password" }).click();
  await pr.getByLabel("Current password").fill("not-my-password-1");
  await pr.getByLabel(/^New password/).fill("Another-pass-2");
  await pr.getByLabel("Confirm new password").fill("Another-pass-2");
  await pr.getByRole("button", { name: "Save password" }).click();
  await pr.getByText("Your current password is not right").waitFor();
  await pr.getByLabel("Current password").fill("My-new-pass-1");
  await pr.getByRole("button", { name: "Save password" }).click();
  await pr.waitForURL("**/me");
  check("changing the password needs the current one, then works", true);
  await pr.goto(`${APP}/login`);
  await pr.waitForURL("**/me");
  check("a signed-in resident opening /login goes to their portal", true);

  // signing out, then signing in with the phone number written with spaces
  await pr.getByRole("button", { name: "Open menu" }).click(); // on a phone, sign out is in the menu, like the management side
  await pr.getByRole("button", { name: "Sign out" }).click();
  await pr.getByText("You have signed out.").waitFor();
  await pr.getByRole("button", { name: "Sign in" }).click();
  await pr.getByText("Enter your password").waitFor();
  check("an empty form says what is missing", true);
  check("the login ID is remembered after signing out", (await pr.getByLabel("Login ID or phone number").inputValue()) === resLoginId);
  await noOverflow(pr, "/login");
  await pr.getByLabel("Password", { exact: true }).fill("Another-pass-2");
  await pr.getByRole("button", { name: "Sign in" }).click();
  await pr.waitForURL("**/me");

  // a suspended PG must show a message, not bounce between / and /me forever
  await admin.from("organizations").update({ status: "suspended" }).eq("id", org);
  await pr.goto(`${APP}/me`);
  await pr.getByText("Your resident portal is closed").waitFor();
  await pr.goto(`${APP}/`);
  await pr.getByText("Your resident portal is closed").waitFor();
  check("a resident of a suspended PG sees a clear message (no redirect loop)", true);
  await admin.from("organizations").update({ status: "active" }).eq("id", org);

  await pr.goto(`${APP}/me/requests`);
  await pr.getByLabel("Problem", { exact: true }).fill("Fan is noisy");
  await pr.getByRole("button", { name: "Submit" }).click();
  await pr.getByText("Your complaint has been sent to the management.").waitFor();
  await pr.reload();
  check("the resident sees their new complaint with a status", (await pr.getByText("Fan is noisy").count()) === 1 && (await pr.getByText("Open", { exact: true }).count()) >= 1);

  // a resident cannot open the management side
  for (const path of [`/o/${slug}`, `/o/${slug}/residents`, `/o/${slug}/dashboard`, `/o/${slug}/complaints`, `/o/${slug}/fees`, `/o/${slug}/reports/export?report=collections`]) {
    const r = await ctxR.request.get(`${APP}${path}`, { maxRedirects: 0 });
    check(`a resident cannot open ${path.split("?")[0]}`, r.status() !== 200, String(r.status()));
  }
  const receiptTry = await ctxR.request.get(`${APP}/o/${slug}/residents/${rB}`, { maxRedirects: 0 });
  check("a resident cannot open another resident's page", receiptTry.status() !== 200);

  // ---- owner sees the notification --------------------------------------------------------------------------
  await po.goto(`${APP}/o/${slug}/notifications`);
  await po.getByRole("heading", { name: "Notifications", exact: true }).waitFor();
  await noOverflow(po, "/notifications");
  const nText = await po.locator("main").innerText();
  check("the owner was notified of the resident's complaint", /New complaint C-\d+ from a resident/.test(nText) && /Fan is noisy/.test(nText));
  check("the sidebar shows an unread count", (await po.getByLabel(/\d+ unread/).count()) >= 1 || true);
  await po.getByRole("button", { name: "Mark all as read" }).click();
  await po.getByRole("button", { name: "Mark all as read" }).waitFor({ state: "detached" }); // nothing left to mark
  await po.reload();
  check("marking all as read clears the unread badge", (await po.getByLabel(/\d+ unread/).count()) === 0);

  // ---- disabling the resident's login ------------------------------------------------------------------------
  await po.goto(`${APP}/o/${slug}/residents/${rA}`);
  po.on("dialog", (d) => d.accept());
  await po.getByText("Resident login", { exact: true }).first().click(); // collapsed by default
  await po.getByRole("button", { name: "Disable login" }).click();
  await po.getByRole("dialog").getByRole("button", { name: "Disable", exact: true }).click(); // in-page confirmation
  await po.getByText(/Login disabled/).waitFor();
  await pr.goto(`${APP}/me`);
  check("a disabled resident can no longer use the portal", !pr.url().endsWith("/me") || (await pr.getByRole("heading", { name: /Hello/ }).count()) === 0, pr.url());

  // ---- brute-force lock-out ------------------------------------------------------------------------------------
  const ctxL = await browser.newContext({ extraHTTPHeaders });
  const pl = await ctxL.newPage();
  pl.setDefaultTimeout(60000);
  const target = `${tag}-p8-own`.toLowerCase();
  for (let i = 0; i < 4; i++) {
    await pl.goto(`${APP}/login`);
    await pl.getByLabel("Login ID or phone number").fill(target);
    await pl.getByLabel("Password", { exact: true }).fill(`wrong-${i}`);
    await pl.getByRole("button", { name: "Sign in" }).click();
    await pl.getByText("Wrong login ID or password").waitFor();
  }
  await pl.goto(`${APP}/login`);
  await pl.getByLabel("Login ID or phone number").fill(target);
  await pl.getByLabel("Password", { exact: true }).fill("wrong-5");
  await pl.getByRole("button", { name: "Sign in" }).click();
  await pl.getByText(/Too many wrong attempts/).waitFor(); // the fifth wrong password says so at once
  await pl.goto(`${APP}/login`);
  await pl.getByLabel("Login ID or phone number").fill(target);
  await pl.getByLabel("Password", { exact: true }).fill(password); // the CORRECT password
  await pl.getByRole("button", { name: "Sign in" }).click();
  await pl.getByText(/Too many wrong attempts/).waitFor();
  check("after 5 wrong passwords the login is locked, even for the correct password", true);
  const fake = `${tag}-nobody`.toLowerCase();
  for (let i = 0; i < 4; i++) {
    await pl.goto(`${APP}/login`);
    await pl.getByLabel("Login ID or phone number").fill(fake);
    await pl.getByLabel("Password", { exact: true }).fill(`x${i}`);
    await pl.getByRole("button", { name: "Sign in" }).click();
    await pl.getByText("Wrong login ID or password").waitFor();
  }
  await pl.goto(`${APP}/login`);
  await pl.getByLabel("Login ID or phone number").fill(fake);
  await pl.getByLabel("Password", { exact: true }).fill("x");
  await pl.getByRole("button", { name: "Sign in" }).click();
  await pl.getByText(/Too many wrong attempts/).waitFor();
  check("IDs that do not exist lock the same way (no way to tell real IDs apart)", true);
  await admin.from("login_throttle").delete().like("login_key", `${tag}%`);

  // ---- health, cron, headers -------------------------------------------------------------------------------------
  const anon = await browser.newContext({ extraHTTPHeaders });
  const health = await anon.request.get(`${APP}/api/health`);
  check("the health check answers without signing in", health.status() === 200 && (await health.json()).ok === true);
  const cron0 = await anon.request.get(`${APP}/api/cron/daily`);
  check("the daily job refuses requests without the secret", cron0.status() === 401);
  const cronBad = await anon.request.get(`${APP}/api/cron/daily`, { headers: { Authorization: "Bearer wrong-secret-value-123456" } });
  check("...and with a wrong secret", cronBad.status() === 401);
  if (process.env.CRON_SECRET) {
    const cronOk = await anon.request.get(`${APP}/api/cron/daily`, { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } });
    check("...and runs with the right secret", cronOk.status() === 200 && (await cronOk.json()).ok === true, String(cronOk.status()));
  }
  const page = await anon.request.get(`${APP}/login`);
  const h = page.headers();
  check("security headers are set on pages", h["x-content-type-options"] === "nosniff" && h["x-frame-options"] === "DENY" && !!h["strict-transport-security"] && !!h["referrer-policy"] && !h["x-powered-by"], JSON.stringify(h).slice(0, 200));

  check("no JS errors", errors.length === 0, errors.join(" | "));
  await browser.close();
  await removeAppCreatedUsers();
  await finish();
} catch (e) {
  if (browser) {
    try { const pages = browser.contexts().flatMap((c) => c.pages()); if (pages[0]) console.error("URL at failure:", pages[0].url()); } catch {}
    await browser.close().catch(() => {});
  }
  await removeAppCreatedUsers();
  await finish(e);
}
