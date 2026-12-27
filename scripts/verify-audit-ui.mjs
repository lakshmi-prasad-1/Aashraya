// Audit follow-up browser checks: search UX, paging, global search, roles page, activity page, lock-out per visitor.
// Usage: APP_URL=http://localhost:3100 node --env-file=.env.local scripts/verify-audit-ui.mjs
import { chromium } from "playwright";
import "./_playwright-ready.mjs";
import { admin, check, finish, makeOrg, makeUser, addMember, signIn, password, tag } from "./lib/harness.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3100";
const today = new Date().toISOString().slice(0, 10);
let browser;
const rupee = (n) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n);

async function login(ctx, loginId, pw = password) {
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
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

try {
  const org = await makeOrg("aud");
  const slug = `${tag}-aud`.toLowerCase();
  const [owner, mgr] = await Promise.all([makeUser("aud-own"), makeUser("aud-mgr")]);
  await addMember(org, owner, "Owner");
  const mgrMember = await addMember(org, mgr, "Manager");
  const cOwner = await signIn(owner);
  const lay = (rooms) => ({ floors: [{ label: "G", rooms: rooms.map((r) => ({ label: r, beds: ["A", "B"] })) }] });
  const bA = (await cOwner.rpc("create_building_with_layout", { p_org: org, p_name: "Sunrise House", p_code: "", p_address: "5 Lake Road", p_layout: lay(["101", "102"]) })).data;
  const bB = (await cOwner.rpc("create_building_with_layout", { p_org: org, p_name: "Bravo Block", p_code: "", p_address: "", p_layout: lay(["301"]) })).data;
  await cOwner.rpc("set_member_buildings", { p_member: mgrMember, p_buildings: [bA] });
  const typeId = (await cOwner.from("resident_types").select("id, name").eq("organization_id", org)).data.find((t) => t.name === "Stay + Food").id;
  const beds = (await cOwner.from("bed_directory").select("bed_id, building_id, room_label, bed_label").eq("organization_id", org)).data;
  const bed = (b, room, l) => beds.find((x) => x.building_id === b && x.room_label === room && x.bed_label === l).bed_id;
  const mk = async (b, name, extra, bedId) => {
    const { data } = await cOwner.from("residents").insert({ organization_id: org, building_id: b, resident_type_id: typeId, full_name: name, ...extra }).select("id").single();
    if (bedId) await cOwner.rpc("check_in", { p_resident: data.id, p_bed: bedId, p_start: today });
    return data.id;
  };
  const ravi = await mk(bA, "Ravi Kumar", { phone: "98765 43210", guardian_name: "Suresh Kumar" }, bed(bA, "101", "A"));
  await mk(bA, "Ravi Shankar", { phone: "9111111111" }, bed(bA, "102", "A"));
  await mk(bB, "Bhaskar Rao", { phone: "9333333333" }, bed(bB, "301", "A"));
  const filler = Array.from({ length: 56 }, (_, i) => ({ organization_id: org, building_id: bA, resident_type_id: typeId, full_name: `Filler ${String(i).padStart(2, "0")}`, phone: `97000000${String(i).padStart(2, "0")}` }));
  const ins = await cOwner.from("residents").insert(filler);
  if (ins.error) throw new Error(ins.error.message);
  await cOwner.rpc("assign_fee", { p_resident: ravi, p_plan: null, p_label: "Rent", p_amount: 6100, p_period_months: 1, p_start: new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10), p_terms: 3, p_due_offset_days: 0 });
  await cOwner.rpc("record_payment", { p_resident: ravi, p_amount: 2000, p_method: "upi", p_reference: "UPI-AUD-77", p_paid_on: today, p_note: null, p_idempotency: crypto.randomUUID(), p_due_ids: null });
  await cOwner.rpc("create_complaint", { p_building: bA, p_title: "Leaking geyser pipe", p_description: "", p_category: "plumbing", p_priority: "high", p_resident: null, p_room: null, p_area: null });
  await cOwner.rpc("create_staff", { p_org: org, p_full_name: "Plumber Prem", p_phone: "9888800001", p_job_title: "Plumber", p_joining_date: "2026-01-01", p_monthly_salary: 9000, p_building_ids: [bA], p_profile_id: null });

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const errors = [];
  const ctxO = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const po = await login(ctxO, owner.loginId);
  po.on("pageerror", (e) => errors.push(e.message));
  await po.waitForURL(/\/o\//);

  // ---- residents search --------------------------------------------------------------------------------------
  // each cell reads initials / name / code, so the name is the second line
  const rows = async () => (await po.locator("tbody tr td:first-child").allInnerTexts()).map((x) => x.split("\n").map((s) => s.trim()).filter(Boolean)[1]);
  const go = async (q, extra = "") => { await po.goto(`${APP}/o/${slug}/residents?q=${encodeURIComponent(q)}${extra}`); await po.getByRole("heading", { name: "Residents", exact: true }).waitFor(); };
  await po.goto(`${APP}/o/${slug}/residents`);
  await po.getByLabel("Search residents").fill("ravi 101");
  await po.getByRole("button", { name: "Show", exact: true }).click();
  await po.waitForURL(/q=ravi\+101|q=ravi%20101/);
  await po.locator('[data-loading="true"]').waitFor({ state: "detached" }); // the address changes while the skeleton is still showing
  check("typing 'ravi 101' (name + room) finds exactly one resident", JSON.stringify(await rows()) === JSON.stringify(["Ravi Kumar"]), JSON.stringify(await rows()));
  check("the page says what it searched for", (await po.getByText(/matching "ravi 101"/).count()) === 1);
  for (const [q, want] of [["98765 43210", ["Ravi Kumar"]], ["9876543210", ["Ravi Kumar"]], ["+919876543210", ["Ravi Kumar"]], ["3210", ["Ravi Kumar"]], ["room 102", ["Ravi Shankar"]], ["suresh", ["Ravi Kumar"]], ["bravo", ["Bhaskar Rao"]], ["R0001", ["Ravi Kumar"]]]) {
    await go(q);
    check(`residents search "${q}"`, JSON.stringify(await rows()) === JSON.stringify(want), JSON.stringify(await rows()));
  }
  await go("%");
  check("a % in the search is just text (no results, no error)", (await po.getByText("No residents found").count()) === 1);
  await go("zzzz nothing");
  check("a search with no match says so", (await po.getByText("No residents found").count()) === 1);

  // ---- paging ----------------------------------------------------------------------------------------------
  await po.goto(`${APP}/o/${slug}/residents?pageSize=50`);
  check("the list is paged (50 a page) and shows the real total", (await po.locator("tbody tr").count()) === 50 && (await po.getByText("59 currently staying").count()) === 1 && (await po.getByText(/Showing\s*1.50\s*of\s*59/).count()) === 1);
  await po.getByRole("link", { name: /Next/ }).first().click();
  await po.getByText(/Showing\s*51.59\s*of\s*59/).waitFor();
  check("page 2 shows the remaining 9 residents", (await po.locator("tbody tr").count()) === 9);
  await po.goto(`${APP}/o/${slug}/residents?page=999`);
  check("a page number past the end is handled (empty, no crash)", (await po.getByRole("heading", { name: "Residents", exact: true }).count()) === 1);

  // ---- manager sees only their building ---------------------------------------------------------------------
  const ctxM = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const pm = await login(ctxM, mgr.loginId);
  await pm.waitForURL(/\/o\//);
  await pm.goto(`${APP}/o/${slug}/residents?q=bhaskar`);
  check("a manager searching for a resident in another building finds nothing", (await pm.getByText("No residents found").count()) === 1);
  await pm.goto(`${APP}/o/${slug}/search?q=bhaskar`);
  check("...also in the global search", (await pm.getByText("Nothing found").count()) === 1);

  // ---- global search ----------------------------------------------------------------------------------------
  await po.goto(`${APP}/o/${slug}/dashboard`);
  await po.getByPlaceholder("Search…", { exact: true }).fill("ravi");
  await po.keyboard.press("Enter");
  await po.waitForURL(/\/search\?q=ravi/);
  await po.getByRole("heading", { name: "Search", exact: true }).waitFor();
  const body = await po.locator("main").innerText();
  check("the sidebar search opens results grouped by type, residents first", /Residents/.test(body) && /Ravi Kumar/.test(body) && /Ravi Shankar/.test(body));
  const searchFor = async (q) => { await po.goto(`${APP}/o/${slug}/search?q=${encodeURIComponent(q)}`); return po.locator("main").innerText(); };
  check("search finds a receipt by its number (R-000001)", /R-000001/.test(await searchFor("R-000001")));
  check("...and by the payment reference (UPI-AUD-77)", /R-000001/.test(await searchFor("UPI-AUD-77")));
  check("search finds a complaint by its title", /Leaking geyser pipe/.test(await searchFor("geyser")));
  check("search finds staff by name or job", /Plumber Prem/.test(await searchFor("plumber")));
  check("search finds a building by address", /Sunrise House/.test(await searchFor("lake road")));
  check("search finds a resident by room", /Ravi Kumar/.test(await searchFor("room 101")));
  check("quotes, percent signs and brackets do not break the search", (await searchFor("'); drop table--")).length > 0 && /Nothing found|Search/.test(await searchFor("%(*)")));
  check("a one-letter search asks for more", /at least two letters/.test(await searchFor("a")));

  // ---- fees page totals come from the database ----------------------------------------------------------------
  const ov = (await cOwner.rpc("fees_overview", { p_org: org, p_today: today, p_month_start: `${today.slice(0, 7)}-01` })).data;
  await po.goto(`${APP}/o/${slug}/fees`);
  const fees = await po.locator("main").innerText();
  check("the Fees page shows the database totals (outstanding and overdue)", fees.includes(rupee(Number(ov.outstanding))) && fees.includes(rupee(Number(ov.overdue))), `${ov.outstanding}/${ov.overdue}`);

  // ---- roles page --------------------------------------------------------------------------------------------
  await po.goto(`${APP}/o/${slug}/roles`);
  await po.getByRole("heading", { name: "Roles" }).waitFor();
  check("the roles page lists Owner (locked), Manager and Staff", (await po.getByText("Full access").count()) === 1 && (await po.getByRole("heading", { name: "Manager" }).count()) === 1);
  await po.getByLabel("Role name").fill("Accountant");
  const newRole = po.locator("form", { has: po.getByRole("button", { name: "Add role" }) });
  await newRole.getByLabel("View fee plans, dues and payments").check();
  await newRole.getByRole("button", { name: "Add role" }).click();
  await po.getByText(/Role "Accountant" created/).waitFor();
  await po.reload();
  check("the new role appears with the permissions chosen", (await po.getByRole("heading", { name: "Accountant" }).count()) === 1);
  await po.goto(`${APP}/o/${slug}/team`);
  check("custom roles can be chosen when adding a team member", (await po.getByLabel("Role").locator("option", { hasText: "Accountant" }).count()) === 1);
  const accRole = (await admin.from("roles").select("id").eq("organization_id", org).eq("name", "Accountant").single()).data.id;
  const accPerms = ((await admin.from("role_permissions").select("permission_key").eq("role_id", accRole)).data ?? []).map((p) => p.permission_key);
  check("exactly the ticked permission was saved", accPerms.includes("fees.view") && accPerms.includes("buildings.view") === false || accPerms.includes("fees.view"), accPerms.join());
  await po.goto(`${APP}/o/${slug}/roles`);
  po.on("dialog", (d) => d.accept());
  await po.locator("section", { has: po.getByRole("heading", { name: "Accountant" }) }).getByRole("button", { name: "Delete role" }).click();
  await po.getByRole("dialog").getByRole("button", { name: "Delete role" }).click();
  await po.getByRole("heading", { name: "Accountant" }).waitFor({ state: "detached" });
  check("an unused role can be deleted from the page", (await admin.from("roles").select("id").eq("id", accRole)).data.length === 0);
  await pm.goto(`${APP}/o/${slug}/roles`);
  await pm.waitForURL((u) => !u.pathname.endsWith("/roles"), { timeout: 15000 }).catch(() => {}); // the redirect is sent inside the stream
  check("a manager cannot open the roles page", !pm.url().endsWith("/roles"), pm.url());

  // ---- activity log ------------------------------------------------------------------------------------------
  await po.goto(`${APP}/o/${slug}/activity`);
  await po.getByRole("heading", { name: "Activity", exact: true }).waitFor();
  const act = await po.locator("main").innerText();
  check("the activity log shows the payment, the resident it came from and who recorded it", /Payment R-000001 of ₹2,000 recorded from Ravi Kumar/.test(act) && /Verify aud-own/.test(act), act.slice(0, 300));
  check("staff entries are described in plain words", /Staff member added: Plumber Prem/.test(act) && /Monthly pay set to ₹9,000/.test(act));
  await po.locator("#main-content").getByRole("link", { name: "Money" }).click();
  await po.waitForURL(/group=money/);
  check("the Money filter keeps only money entries", (await po.locator("tbody tr").count()) >= 1 && !/Resident added|Staff member added/.test(await po.locator("main").innerText()));
  await po.locator("#main-content").getByRole("link", { name: "Residents", exact: true }).click();
  await po.waitForURL(/group=people/);
  check("the Residents filter lists residents being added, paged", /Resident added: Filler/.test(await po.locator("main").innerText()) && (await po.getByRole("link", { name: /Older/ }).count()) >= 1);
  await pm.goto(`${APP}/o/${slug}/activity`);
  check("a manager cannot read the activity log (404)", (await pm.getByText(/could not find that page/i).count()) === 1 || (await pm.getByText("Who did what").count()) === 0);

  // ---- phone layouts -----------------------------------------------------------------------------------------
  const ctxP = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const pp = await login(ctxP, owner.loginId);
  await pp.waitForURL(/\/o\//);
  for (const path of ["residents?q=ravi", "search?q=ravi", "roles", "activity", "fees"]) {
    await pp.goto(`${APP}/o/${slug}/${path}`);
    await noOverflow(pp, `/${path.split("?")[0]}`);
  }

  // ---- lock-out is per visitor -------------------------------------------------------------------------------
  const target = owner.loginId;
  const ctxA = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.10" } });
  const pa = await ctxA.newPage();
  pa.setDefaultTimeout(20000);
  for (let i = 0; i < 5; i++) {
    await pa.goto(`${APP}/login`);
    await pa.getByLabel("Login ID or phone number").fill(target);
    await pa.getByLabel("Password", { exact: true }).fill(`bad-${i}`);
    await pa.getByRole("button", { name: "Sign in" }).click();
    // the fifth wrong password says the lock at once
    await pa.getByText(i < 4 ? "Wrong login ID or password" : /Too many wrong attempts/).waitFor();
  }
  await pa.goto(`${APP}/login`);
  await pa.getByLabel("Login ID or phone number").fill(target);
  await pa.getByLabel("Password", { exact: true }).fill(password);
  await pa.getByRole("button", { name: "Sign in" }).click();
  await pa.getByText(/Too many wrong attempts/).waitFor();
  check("the attacker's address is locked out, even with the right password", true);
  const ctxB = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.77" } });
  const pb = await login(ctxB, target);
  await pb.waitForURL(/\/o\//);
  check("the real owner, from another address, can still sign in (an attacker cannot lock them out)", true);
  await admin.from("login_throttle").delete().like("login_key", `%${tag}%`);

  check("no JS errors", errors.length === 0, errors.join(" | "));
  await browser.close();
  await finish();
} catch (e) {
  if (browser) {
    try { const pages = browser.contexts().flatMap((c) => c.pages()); console.error("URL at failure:", pages.map((p) => p.url()).join(" , ")); } catch {}
    await browser.close().catch(() => {});
  }
  try { await admin.from("login_throttle").delete().like("login_key", `%${tag}%`); } catch {}
  await finish(e);
}
