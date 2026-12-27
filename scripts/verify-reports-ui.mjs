// Phase 7 browser check: dashboard page, reports page and CSV downloads (scoping, formula safety, permissions, phone width).
// Usage: APP_URL=http://localhost:3100 node --env-file=.env.local scripts/verify-reports-ui.mjs
import { chromium } from "playwright";
import "./_playwright-ready.mjs";
import { admin, check, finish, makeOrg, makeUser, addMember, signIn, password, tag } from "./lib/harness.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3100";
const today = new Date().toISOString().slice(0, 10);
let browser;

async function login(ctx, loginId) {
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(`${APP}/login`);
  await page.getByLabel("Login ID or phone number").fill(loginId);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/o\//);
  return page;
}
async function noOverflow(page, label) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
  check(`mobile 390px no overflow: ${label}`, scrollWidth <= innerWidth, `scrollWidth=${scrollWidth}, innerWidth=${innerWidth}`);
}

try {
  const org = await makeOrg("rep");
  const slug = `${tag}-rep`.toLowerCase();
  const [owner, mgr, staffU] = await Promise.all([makeUser("rep-own"), makeUser("rep-mgr"), makeUser("rep-staff")]);
  await addMember(org, owner, "Owner");
  const mgrMember = await addMember(org, mgr, "Manager");
  await addMember(org, staffU, "Staff");
  const cOwner = await signIn(owner);

  const layout = { floors: [{ label: "G", rooms: [{ label: "101", beds: ["A", "B"] }] }] };
  const bA = (await cOwner.rpc("create_building_with_layout", { p_org: org, p_name: "Alpha", p_code: "", p_address: "", p_layout: layout })).data;
  const bB = (await cOwner.rpc("create_building_with_layout", { p_org: org, p_name: "Bravo", p_code: "", p_address: "", p_layout: layout })).data;
  await cOwner.rpc("set_member_buildings", { p_member: mgrMember, p_buildings: [bA] });

  const { data: types } = await cOwner.from("resident_types").select("id, name").eq("organization_id", org);
  const typeId = types.find((t) => t.name === "Stay + Food").id;
  const mk = async (b, name) => (await cOwner.from("residents").insert({ organization_id: org, building_id: b, resident_type_id: typeId, full_name: name }).select("id").single()).data.id;
  const rA = await mk(bA, "Anita Alpha");
  const rB = await mk(bB, "Bhaskar Bravo");
  const rEvil = await mk(bA, '=HYPERLINK("http://evil.example","click")');
  for (const r of [rA, rB, rEvil]) {
    await cOwner.rpc("assign_fee", { p_resident: r, p_plan: null, p_label: "Rent", p_amount: 5000, p_period_months: 1, p_start: today, p_terms: 1, p_due_offset_days: 0 });
  }
  await cOwner.rpc("record_payment", { p_resident: rA, p_amount: 3000, p_method: "upi", p_reference: "R1", p_paid_on: today, p_note: null, p_idempotency: null, p_due_ids: null });
  await cOwner.rpc("record_payment", { p_resident: rB, p_amount: 1234, p_method: "cash", p_reference: null, p_paid_on: today, p_note: null, p_idempotency: null, p_due_ids: null });
  const { data: cats } = await cOwner.from("expense_categories").select("id").eq("organization_id", org);
  await cOwner.rpc("record_expense", { p_org: org, p_building: bB, p_category: cats[0].id, p_title: "Bravo only bill", p_amount: 777, p_date: today, p_vendor: "V", p_method: "cash", p_reference: "", p_note: "" });

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const jsErrors = [];

  // ---- owner on a phone ---------------------------------------------------------------------------------------
  const ctxO = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const po = await login(ctxO, owner.loginId);
  po.on("pageerror", (e) => jsErrors.push(e.message));
  await po.goto(`${APP}/o/${slug}/dashboard`);
  await po.getByRole("heading", { name: "Dashboard" }).waitFor();
  await noOverflow(po, "/dashboard");
  const { data: sum } = await cOwner.rpc("dashboard_summary", { p_org: org, p_building: null, p_from: `${today.slice(0, 7)}-01`, p_to: new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7), 0)).toISOString().slice(0, 10), p_today: today });
  const body = await po.locator("main").innerText();
  const rupee = (n) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n);
  check("dashboard shows the collected figure from the database (₹4,234)", Number(sum.collected) === 4234 && body.includes(rupee(sum.collected)), rupee(sum.collected));
  check("dashboard shows the outstanding figure (₹10,766)", Number(sum.outstanding) === 10766 && body.includes(rupee(sum.outstanding)), rupee(sum.outstanding));
  check("dashboard shows the spending figure (₹777)", body.includes(rupee(777)));
  check("dashboard shows occupancy and the 6-month table", /occupied|occupancy/i.test(body) && /last (six|6) months/i.test(body), `occupancy:${/occupied|occupancy/i.test(body)} trend:${/last (six|6) months/i.test(body)}`);

  await po.goto(`${APP}/o/${slug}/dashboard?building=${bB}`);
  const bBody = await po.locator("main").innerText();
  check("building filter changes the numbers (Bravo collected ₹1,234)", bBody.includes(rupee(1234)) && !bBody.includes(rupee(4234)));
  await po.goto(`${APP}/o/${slug}/dashboard?building=not-a-uuid&month=garbage`);
  await po.getByRole("heading", { name: "Dashboard" }).waitFor();
  check("garbage filters fall back safely", true);

  await po.goto(`${APP}/o/${slug}/reports`);
  await noOverflow(po, "/reports");
  for (const key of ["occupancy", "residents", "dues", "collections", "expenses", "payroll", "deposits", "repairs"]) {
    await po.goto(`${APP}/o/${slug}/reports?report=${key}`);
    const failed = await po.getByText("Could not build this report").count();
    check(`report page renders: ${key}`, failed === 0);
  }
  await noOverflow(po, "/reports?report=collections");

  // ---- CSV downloads ------------------------------------------------------------------------------------------
  const get = (ctx, path) => ctx.request.get(`${APP}/o/${slug}/reports/export?${path}`);
  const res = await get(ctxO, "report=collections");
  const csv = await res.text();
  check("collections CSV downloads with a filename and CSV type", res.status() === 200 && /text\/csv/.test(res.headers()["content-type"]) && /attachment; filename=".*collections/.test(res.headers()["content-disposition"] ?? ""), res.headers()["content-disposition"]);
  check("collections CSV has both payments and the right amounts", csv.includes("3000") && csv.includes("1234") && csv.includes("Anita Alpha"));
  const dues = await (await get(ctxO, "report=dues")).text();
  check("formula-looking resident names are neutralised in CSV", dues.includes(`"'=HYPERLINK`) && !/(^|,)"?=HYPERLINK/m.test(dues));
  const onlyB = await (await get(ctxO, `report=collections&building=${bB}`)).text();
  check("CSV building filter excludes the other building", onlyB.includes("1234") && !onlyB.includes("Anita Alpha"));
  const payroll = await get(ctxO, "report=payroll");
  check("owner can download payroll CSV", payroll.status() === 200);
  check("unknown report is a 404", (await get(ctxO, "report=nope")).status() === 404);
  const hostile = await get(ctxO, "report=collections&from=2027-02-30&to=%27%3B%20drop&building=%27%20or%201=1");
  check("hostile query values are ignored, not executed", hostile.status() === 200);

  // ---- PDF receipts and WhatsApp reminders ----------------------------------------------------------------------
  const { data: payRows } = await admin.from("payments").select("id, resident_id, receipt_no").eq("organization_id", org);
  const payA = payRows.find((x) => x.resident_id === rA);
  const payB = payRows.find((x) => x.resident_id === rB);
  const pdfRes = await ctxO.request.get(`${APP}/o/${slug}/receipts/${payA.id}/pdf`);
  const pdfBytes = await pdfRes.body();
  check("owner downloads a real PDF receipt", pdfRes.status() === 200 && /application\/pdf/.test(pdfRes.headers()["content-type"]) && pdfBytes.subarray(0, 5).toString() === "%PDF-" && (pdfRes.headers()["content-disposition"] ?? "").includes(payA.receipt_no), pdfRes.headers()["content-disposition"]);
  const html = await po.goto(`${APP}/o/${slug}/receipts/${payA.id}`);
  check("receipt page has a Download PDF button", html.status() === 200 && (await po.getByRole("link", { name: "Download PDF" }).count()) === 1);
  check("bad receipt id is a 404 for the PDF", (await ctxO.request.get(`${APP}/o/${slug}/receipts/not-a-uuid/pdf`)).status() === 404);

  await admin.from("residents").update({ phone: "98765 43210" }).eq("id", rA);
  const rC = await mk(bA, "Chitra Overdue");
  await admin.from("residents").update({ phone: "9812345678" }).eq("id", rC);
  await cOwner.rpc("assign_fee", { p_resident: rC, p_plan: null, p_label: "Old rent", p_amount: 4000, p_period_months: 1, p_start: new Date(Date.now() - 45 * 86400000).toISOString().slice(0, 10), p_terms: 1, p_due_offset_days: 0 });
  await po.goto(`${APP}/o/${slug}/residents/${rA}`);
  const wa = await po.getByRole("link", { name: /WhatsApp/ }).getAttribute("href");
  check("resident page has a WhatsApp reminder with the right number and amount", wa?.startsWith("https://wa.me/919876543210?text=") && decodeURIComponent(wa).includes("2,000") && decodeURIComponent(wa).includes("Anita Alpha"), wa);
  await po.goto(`${APP}/o/${slug}/fees`);
  const waFees = await po.getByRole("link", { name: /Remind Chitra Overdue/ }).getAttribute("href");
  check("fees page lists overdue residents with a WhatsApp link", waFees?.startsWith("https://wa.me/919812345678?text=") && decodeURIComponent(waFees).includes("4,000"), waFees);
  await noOverflow(po, "/fees (with reminders)");

  // ---- manager (building Alpha only) ---------------------------------------------------------------------------
  const ctxM = await browser.newContext();
  const pm = await login(ctxM, mgr.loginId);
  void pm;
  const mCsv = await (await get(ctxM, "report=collections")).text();
  check("manager's CSV contains only their building's payments", mCsv.includes("Anita Alpha") && !mCsv.includes("1234") && !mCsv.includes("Bhaskar"));
  const mExp = await (await get(ctxM, "report=expenses")).text();
  check("manager's expense CSV does not include the other building's bill", !mExp.includes("Bravo only bill"));
  const mBuilding = await (await get(ctxM, `report=collections&building=${bB}`)).text();
  check("manager asking for another building gets only their own data (filter ignored)", !mBuilding.includes("1234") && !mBuilding.includes("Bhaskar"));
  check("manager can download a receipt from their own building", (await ctxM.request.get(`${APP}/o/${slug}/receipts/${payA.id}/pdf`)).status() === 200);
  check("manager gets 404 for the other building's receipt PDF", (await ctxM.request.get(`${APP}/o/${slug}/receipts/${payB.id}/pdf`)).status() === 404);
  const mPage = await ctxM.newPage();
  await mPage.goto(`${APP}/o/${slug}/dashboard?building=${bB}`);
  const mBody = await mPage.locator("main").innerText();
  check("manager's dashboard ignores a building they cannot see", !mBody.includes(rupee(1234)) && mBody.includes(rupee(3000)));

  // ---- staff role: no reports -----------------------------------------------------------------------------------
  const ctxS = await browser.newContext();
  await login(ctxS, staffU.loginId);
  check("staff cannot download reports (404)", (await get(ctxS, "report=collections")).status() === 404);
  check("staff cannot download receipts (404)", (await ctxS.request.get(`${APP}/o/${slug}/receipts/${payA.id}/pdf`)).status() === 404);
  const sPage = await ctxS.newPage();
  await sPage.goto(`${APP}/o/${slug}/dashboard`);
  await sPage.waitForURL((u) => !u.pathname.endsWith("/dashboard"), { timeout: 15000 }).catch(() => {}); // the redirect is sent inside the stream
  check("staff are sent away from the dashboard", !sPage.url().endsWith("/dashboard"), sPage.url());

  // ---- signed-out ------------------------------------------------------------------------------------------------
  const ctxN = await browser.newContext();
  const anon = await ctxN.request.get(`${APP}/o/${slug}/reports/export?report=collections`, { maxRedirects: 0 });
  check("signed-out visitors cannot download reports", anon.status() !== 200, String(anon.status()));
  const anonPdf = await ctxN.request.get(`${APP}/o/${slug}/receipts/${payA.id}/pdf`, { maxRedirects: 0 });
  check("signed-out visitors cannot download receipts", anonPdf.status() !== 200, String(anonPdf.status()));

  check("no JS errors", jsErrors.length === 0, jsErrors.join(" | "));
  await browser.close();
  await finish();
} catch (e) {
  if (browser) await browser.close().catch(() => {});
  await finish(e);
}
void admin;
