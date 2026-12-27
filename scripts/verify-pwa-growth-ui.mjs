// Browser check of the installable app (manifest, icons, service worker, offline page, nothing private cached) and of the
// growth screens: PG details on receipts, notice and exit, enquiries -> resident, utility bill split, profit report, plan notice.
// Uses a temporary organization that is deleted at the end.
// Usage (production build running):  APP_URL=http://localhost:3100 npm run verify:pwa
import { chromium } from "playwright";
import "./_playwright-ready.mjs";
import { admin, check, finish, makeOrg, makeUser, addMember, signIn, password, tag } from "./lib/harness.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3100";
let browser;

try {
  // ---------------------------------------------------------------- 1. installable app (no sign-in needed)
  console.log("--- installable app");
  const manifestRes = await fetch(`${APP}/manifest.webmanifest`);
  const manifest = await manifestRes.json();
  check("manifest is served without signing in", manifestRes.ok && manifest.name?.includes("Aashraya"));
  check("manifest opens full screen, from the start page, in the brand colours", manifest.display === "standalone" && manifest.start_url.startsWith("/") && manifest.theme_color === "#1d382b");
  const sizes = (manifest.icons ?? []).map((i) => `${i.sizes}:${i.purpose}`);
  check("manifest has 192, 512 and a maskable icon", ["192x192:any", "512x512:any", "512x512:maskable"].every((s) => sizes.includes(s)), sizes.join(" "));
  for (const icon of manifest.icons ?? []) {
    const r = await fetch(`${APP}${icon.src}`);
    check(`icon ${icon.src} loads as a PNG`, r.ok && r.headers.get("content-type") === "image/png");
  }
  const sw = await fetch(`${APP}/sw.js`);
  check("service worker is served without signing in, as JavaScript, never cached", sw.ok && /javascript/.test(sw.headers.get("content-type") ?? "") && /no-cache|no-store/.test(sw.headers.get("cache-control") ?? ""));
  const offline = await fetch(`${APP}/offline.html`);
  check("offline page is served without signing in", offline.ok && (await offline.text()).includes("You are offline"));
  const loginHtml = await (await fetch(`${APP}/login`)).text();
  check("login page links the manifest, the home-screen icon and the theme colour", /rel="manifest"/.test(loginHtml) && /apple-touch-icon/.test(loginHtml) && /name="theme-color"/.test(loginHtml));

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const anon = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p0 = await anon.newPage();
  await p0.goto(`${APP}/login`);
  const cdp = await anon.newCDPSession(p0);
  const inst = await cdp.send("Page.getInstallabilityErrors").catch(() => ({ installabilityErrors: ["unsupported"] }));
  // "in-incognito" only says this test browser has a throw-away profile; it is not a problem with the app.
  const blockers = inst.installabilityErrors.map((e) => e.errorId ?? e).filter((id) => id !== "in-incognito");
  check("Chrome finds nothing that blocks installing the app", blockers.length === 0, JSON.stringify(blockers));
  await p0.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready.then(() => true), null, { timeout: 15000 }).catch(() => {});
  const registered = await p0.evaluate(async () => { const r = await navigator.serviceWorker.ready; return Boolean(r.active); });
  check("service worker registers and activates", registered);
  await p0.reload(); // now controlled by the worker
  await anon.setOffline(true);
  await p0.goto(`${APP}/login`).catch(() => {});
  check("with no internet, opening the app shows the friendly offline page", (await p0.textContent("body"))?.includes("You are offline") === true);
  await anon.setOffline(false);
  await anon.close();

  // ---------------------------------------------------------------- 2. temporary organization with two residents
  console.log("\n--- growth screens");
  const org = await makeOrg("grow");
  const slug = `${tag}-grow`.toLowerCase();
  const owner = await makeUser("grow-own");
  await addMember(org, owner, "Owner");
  const c = await signIn(owner);
  const layout = { floors: [{ label: "G", rooms: [{ label: "101", beds: ["A", "B", "C"] }] }] };
  const building = (await c.rpc("create_building_with_layout", { p_org: org, p_name: "Alpha Boys", p_code: "", p_address: "1 Test Road", p_layout: layout })).data;
  const { data: types } = await c.from("resident_types").select("id").eq("organization_id", org).eq("includes_stay", true);
  const { data: beds } = await c.from("bed_directory").select("bed_id").eq("building_id", building).order("bed_label");
  const longAgo = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);
  const mk = async (name, bed) => {
    const id = (await c.from("residents").insert({ organization_id: org, building_id: building, resident_type_id: types[0].id, full_name: name, phone: "9876543210", join_date: longAgo }).select("id").single()).data.id;
    const ci = await c.rpc("check_in", { p_resident: id, p_bed: bed, p_start: longAgo });
    if (ci.error) throw new Error(ci.error.message);
    return id;
  };
  const r1 = await mk("Asha Alpha", beds[0].bed_id);
  const r2 = await mk("Bina Bravo", beds[1].bed_id);

  // one real payment so there is a receipt to look at
  const asg = (await c.rpc("assign_fee", { p_resident: r1, p_plan: null, p_label: "Rent", p_amount: 6000, p_period_months: 1, p_start: longAgo, p_terms: 1, p_due_offset_days: 0 })).data;
  const payment = (await c.rpc("record_payment", { p_resident: r1, p_amount: 6000, p_method: "upi", p_reference: "TEST1", p_paid_on: longAgo, p_note: "", p_idempotency: crypto.randomUUID() }));
  check("test payment recorded", !payment.error && Boolean(asg), payment.error?.message);

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  await page.goto(`${APP}/login`);
  await page.getByLabel("Login ID or phone number").fill(owner.loginId);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/o\//);

  // ---- PG details on receipts
  await page.goto(`${APP}/o/${slug}/settings`);
  await page.getByLabel("Address on receipts").fill("12 MG Road, Bengaluru");
  await page.getByLabel("Phone on receipts").fill("080 1234 5678");

  await page.getByLabel(/Note at the bottom of receipts/).fill("Rent is due by the 5th. Thank you!");
  await page.getByRole("button", { name: "Save organization" }).click();
  await page.getByText("Organization settings saved").waitFor();
  check("PG details are saved", true);
  // the UPI ID on receipts is the first payment method the building's residents see
  const addUpi = async (upi) => { await page.goto(`${APP}/o/${slug}/payment-methods`); await page.getByRole("button", { name: "Add payment method, All buildings" }).click(); const d = page.getByRole("dialog"); await d.getByLabel("Name residents see").fill("UPI"); await d.getByRole("textbox", { name: "UPI ID" }).fill(upi); await d.getByRole("button", { name: "Save" }).click(); };
  await addUpi("alphapg@okbank");
  await page.getByText("Saved. Residents see it now.").waitFor();
  const payId = (await admin.from("payments").select("id").eq("organization_id", org).limit(1).single()).data.id;
  await page.goto(`${APP}/o/${slug}/receipts/${payId}`);
  const receipt = (await page.textContent("article")) ?? "";
  check("receipt shows the phone, UPI ID and the owner's note", receipt.includes("080 1234 5678") && receipt.includes("alphapg@okbank") && receipt.includes("Rent is due by the 5th"), receipt.slice(0, 160));
  const pdfRes = await ctx.request.get(`${APP}/o/${slug}/receipts/${payId}/pdf`);
  const pdfBytes = Buffer.from(await pdfRes.body());
  check("the receipt PDF still downloads (with the crest embedded)", pdfRes.ok() && pdfBytes.subarray(0, 4).toString() === "%PDF" && pdfBytes.length > 8000, `${pdfBytes.length} bytes`);
  await addUpi("not a upi id");
  check("a wrong UPI ID is refused with a clear message", await page.getByText("A UPI ID looks like name@bank").waitFor().then(() => true, () => false));

  // ---- notice and exit
  await page.goto(`${APP}/o/${slug}/residents/${r2}`);
  await page.getByRole("button", { name: /More/ }).click();
  await page.getByRole("button", { name: "Save notice" }).click();
  await page.getByText(/Notice saved/).waitFor();
  await page.reload();
  check("the resident page shows the leaving date after notice is given", await page.getByText(/Leaving on/).first().isVisible());
  await page.goto(`${APP}/o/${slug}/residents`);
  check("the residents list shows them under Leaving soon", await page.getByRole("region", { name: "Leaving soon" }).getByText("Bina Bravo").isVisible());
  await page.goto(`${APP}/o/${slug}/residents/${r2}`);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Cancel notice" }).click();
  await page.waitForFunction(() => !document.body.innerText.includes("Leaving on"), null, { timeout: 15000 });
  check("cancelling the notice removes the banner", true);

  // ---- enquiries -> resident
  await page.goto(`${APP}/o/${slug}/enquiries`);
  await page.getByLabel("Name", { exact: true }).fill("Zara Prospect");
  await page.getByLabel(/^Phone/).fill("9123456780");
  await page.getByRole("button", { name: "Save enquiry" }).click();
  await page.getByText("Enquiry saved").waitFor();
  await page.reload();
  check("the enquiry appears in the list with a call and WhatsApp link", await page.getByText("Zara Prospect").isVisible() && await page.getByRole("link", { name: "WhatsApp" }).isVisible());
  await page.getByRole("button", { name: "Update" }).click();
  await page.locator('select[name="status"]').selectOption("visit_scheduled");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("Saved", { exact: true }).waitFor();
  await page.reload();
  check("moving it to 'Visit planned' sticks", await page.getByText("Visit planned").first().isVisible());
  await page.getByRole("button", { name: "Add as resident" }).click();
  await page.waitForURL(/residents\/new\?enquiry=/);
  check("the add-resident form is pre-filled from the enquiry", (await page.getByLabel("Full name").inputValue()) === "Zara Prospect" && (await page.getByLabel(/^Phone/).inputValue()) === "9123456780");
  await page.getByRole("button", { name: "Add resident" }).click();
  await page.waitForURL(/residents\/[0-9a-f-]{36}/);
  const enq = (await admin.from("enquiries").select("status, resident_id").eq("organization_id", org).single()).data;
  check("saving the resident marks the enquiry as joined and links it", enq.status === "joined" && Boolean(enq.resident_id));

  // ---- utility bill split
  const start = longAgo, end = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10), due = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  const q = new URLSearchParams({ where: `b:${building}`, kind: "electricity", total: "1000", start, end, due, mode: "by_days", label: "Electricity test" });
  await page.goto(`${APP}/o/${slug}/utilities?${q}`);
  await page.getByText("2. Check the split").waitFor();
  const rowsText = (await page.locator("tbody").first().textContent()) ?? "";
  check("the preview lists the two residents who stayed, not the new one without a bed", rowsText.includes("Asha Alpha") && rowsText.includes("Bina Bravo") && !rowsText.includes("Zara"));
  check("the preview total is exactly the bill", /1,000/.test((await page.locator("tfoot").first().textContent()) ?? ""));
  await page.getByRole("button", { name: "Create 2 dues" }).click();
  await page.getByText("Every resident now has their share").waitFor();
  const dues = (await admin.from("fee_dues").select("amount, label").eq("organization_id", org).like("label", "Electricity test%")).data;
  check("each resident has a due, adding up to 1,000", dues.length === 2 && Math.round(dues.reduce((s, d) => s + Number(d.amount), 0) * 100) === 100000, JSON.stringify(dues));
  await page.goto(`${APP}/o/${slug}/utilities?${q}`);
  await page.getByRole("button", { name: /Create \d dues/ }).click();
  check("splitting the same bill again is refused", await page.getByText("already been split").waitFor().then(() => true, () => false));
  await page.goto(`${APP}/o/${slug}/utilities`);
  check("the bill is listed under bills already split", await page.getByText("Electricity test").first().isVisible());

  // ---- profit report
  const from = longAgo, to = new Date().toISOString().slice(0, 10);
  await page.goto(`${APP}/o/${slug}/reports?report=profit&from=${from}&to=${to}`);
  const report = (await page.textContent("main")) ?? "";
  check("the profit report lists the building with what was collected", report.includes("Alpha Boys") && /6,?000/.test(report), report.slice(report.indexOf("Profit by building"), report.indexOf("Profit by building") + 700));
  const csv = await ctx.request.get(`${APP}/o/${slug}/reports/export?report=profit&from=${from}&to=${to}`);
  check("and downloads as CSV", csv.ok() && (await csv.text()).includes("Alpha Boys"));

  // ---- plan notice
  await admin.from("organizations").update({ plan: "trial", plan_until: new Date(Date.now() - 86400000).toISOString().slice(0, 10) }).eq("id", org);
  await page.goto(`${APP}/o/${slug}/residents`);
  check("an ended trial shows a notice to the owner", await page.getByText(/free trial ended on/).isVisible());
  await admin.from("organizations").update({ plan: "standard", plan_until: null }).eq("id", org);
  await page.goto(`${APP}/o/${slug}/residents`);
  check("and the notice goes away once the plan is extended", (await page.getByText(/free trial ended on/).count()) === 0);

  // ---- nothing private is kept by the service worker
  const cached = await page.evaluate(async () => {
    const out = [];
    for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) out.push(new URL(req.url).pathname);
    return out;
  });
  const bad = cached.filter((p) => !(p.startsWith("/_next/static/") || p.startsWith("/icons/") || p.startsWith("/brand/") || p === "/offline.html"));
  check("the service worker kept only public files, no page, API reply or receipt", bad.length === 0, bad.join(", "));
  check("it did keep the public files", cached.length > 0, `${cached.length} files`);
} catch (e) {
  await finish(e);
} finally {
  await browser?.close();
}
await finish();
