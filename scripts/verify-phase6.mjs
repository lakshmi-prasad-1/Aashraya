// Integration + browser verification for Phase 6 (uploads, staff/salaries/advances, expenses/recurring).
// Usage: APP_URL=http://localhost:3100 node --env-file=.env.local scripts/verify-phase6.mjs
import { chromium } from "playwright";
import "./_playwright-ready.mjs";
import { admin, check, finish, makeOrg, makeUser, addMember, signIn, password, tag } from "./lib/harness.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3100";
const today = new Date().toISOString().slice(0, 10);
const currentMonth = today.slice(0, 7);
const uploadedPaths = [];
let browser;

async function loginInBrowser(page, loginId) {
  await page.goto(`${APP}/login`);
  await page.getByLabel("Login ID or phone number").fill(loginId);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/o\//);
}

async function assertNoOverflow(page, label) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  check(`mobile 390px no overflow: ${label}`, scrollWidth <= innerWidth, `scrollWidth=${scrollWidth}, innerWidth=${innerWidth}`);
}

try {
  const org1 = await makeOrg("p6a");
  const slug1 = `${tag}-p6a`.toLowerCase();
  const org2 = await makeOrg("p6b");

  const [owner1, mgrB, owner2] = await Promise.all([
    makeUser("p6-own1"),
    makeUser("p6-mgrb"),
    makeUser("p6-own2"),
  ]);
  await addMember(org1, owner1, "Owner");
  const mgrBMember = await addMember(org1, mgrB, "Manager");
  await addMember(org2, owner2, "Owner");

  const [cOwner1, cMgrB, cOwner2] = await Promise.all([signIn(owner1), signIn(mgrB), signIn(owner2)]);

  const bA = (await cOwner1.rpc("create_building_with_layout", {
    p_org: org1, p_name: "Block A", p_code: "A", p_address: "1 Rd",
    p_layout: { floors: [{ label: "G", rooms: [{ label: "101", beds: ["1"] }] }] },
  })).data;
  const bB = (await cOwner1.rpc("create_building_with_layout", {
    p_org: org1, p_name: "Block B", p_code: "B", p_address: "2 Rd",
    p_layout: { floors: [{ label: "G", rooms: [{ label: "201", beds: ["1"] }] }] },
  })).data;
  await cOwner1.rpc("set_member_buildings", { p_member: mgrBMember, p_buildings: [bB] });

  // -------------------------------------------------------------------------
  // 1. Staff, pay rates, advances, salary uniqueness & reversal
  // -------------------------------------------------------------------------
  const { data: staffId, error: stErr } = await cOwner1.rpc("create_staff", {
    p_org: org1, p_full_name: "Ramesh Warden", p_phone: "9988776655", p_job_title: "Warden",
    p_joining_date: "2026-01-01", p_monthly_salary: 12000, p_building_ids: [bA],
  });
  check("create_staff succeeds", !stErr && Boolean(staffId), stErr?.message);

  // Manager of Block B cannot read staff assigned only to Block A
  const { data: mgrStaff } = await cMgrB.from("staff_summary").select("staff_id").eq("staff_id", staffId);
  check("building-scoped manager cannot see staff from unassigned building", (mgrStaff?.length ?? 0) === 0);

  // Give ₹3,000 advance
  const { error: advErr } = await cOwner1.rpc("record_staff_advance", {
    p_staff: staffId, p_kind: "given", p_amount: 3000, p_method: "cash",
    p_reference: "", p_date: today, p_note: "Festival advance",
  });
  check("give staff advance succeeds", !advErr, advErr?.message);

  // Exceeding advance balance must fail
  const { error: overAdvErr } = await cOwner1.rpc("pay_salary", {
    p_staff: staffId, p_month: `${currentMonth}-01`, p_gross: 12000, p_deductions: 0,
    p_advance_recovered: 4000, p_method: "bank_transfer", p_reference: "", p_paid_on: today, p_note: "",
  });
  check("advance recovery exceeding balance is rejected", Boolean(overAdvErr), overAdvErr?.message);

  // Pay salary with ₹2,000 advance recovery -> net 10,000, remaining advance 1,000
  const { data: salId, error: paySalErr } = await cOwner1.rpc("pay_salary", {
    p_staff: staffId, p_month: `${currentMonth}-01`, p_gross: 12000, p_deductions: 0,
    p_advance_recovered: 2000, p_method: "bank_transfer", p_reference: "SAL-1", p_paid_on: today, p_note: "",
  });
  check("pay_salary succeeds", !paySalErr && Boolean(salId), paySalErr?.message);

  const { data: sum1 } = await cOwner1.from("staff_summary").select("advance_balance").eq("staff_id", staffId).single();
  check("advance balance reduced from 3,000 to 1,000 after recovery", Number(sum1?.advance_balance) === 1000, String(sum1?.advance_balance));

  // Duplicate salary for same month must fail
  const { error: dupSalErr } = await cOwner1.rpc("pay_salary", {
    p_staff: staffId, p_month: `${currentMonth}-01`, p_gross: 12000, p_deductions: 0,
    p_advance_recovered: 0, p_method: "cash", p_reference: "", p_paid_on: today, p_note: "",
  });
  check("salary cannot be paid twice for the same month", Boolean(dupSalErr), dupSalErr?.message);

  // Raise pay rate -> past salary stays 12,000
  const { error: raiseErr } = await cOwner1.rpc("add_staff_pay_rate", {
    p_staff: staffId, p_monthly_salary: 15000, p_effective_from: today, p_note: "Raise",
  });
  check("add_staff_pay_rate succeeds", !raiseErr, raiseErr?.message);
  const { data: oldSal } = await cOwner1.from("salary_payments").select("gross_amount").eq("id", salId).single();
  check("raise never rewrites past salary gross", Number(oldSal?.gross_amount) === 12000);

  // Reverse salary -> advance balance restores to 3,000 and spending_entries drops net salary
  const { error: revSalErr } = await cOwner1.rpc("reverse_salary", { p_salary: salId, p_reason: "Wrong month" });
  check("reverse_salary succeeds", !revSalErr, revSalErr?.message);

  const { data: sum2 } = await cOwner1.from("staff_summary").select("advance_balance").eq("staff_id", staffId).single();
  check("reversing salary restores advance balance to 3,000", Number(sum2?.advance_balance) === 3000, String(sum2?.advance_balance));

  const { data: spendAfterRev } = await cOwner1.from("spending_entries").select("source, amount").eq("organization_id", org1).eq("source", "salary");
  check("reversed salary is removed from spending_entries totals", (spendAfterRev?.length ?? 0) === 0);

  // Re-paying the reversed month now succeeds
  const { data: salId2, error: repayErr } = await cOwner1.rpc("pay_salary", {
    p_staff: staffId, p_month: `${currentMonth}-01`, p_gross: 12000, p_deductions: 0,
    p_advance_recovered: 1000, p_method: "bank_transfer", p_reference: "SAL-2", p_paid_on: today, p_note: "",
  });
  check("month can be re-paid after reversal", !repayErr && Boolean(salId2), repayErr?.message);

  // -------------------------------------------------------------------------
  // 2. Expenses: immutability, voiding, recurring idempotency, automatic salary link
  // -------------------------------------------------------------------------
  const { data: cats } = await cOwner1.from("expense_categories").select("id, name").eq("organization_id", org1);
  check("default expense categories seeded", (cats?.length ?? 0) >= 8);
  const elecCat = cats.find((c) => c.name === "Electricity") ?? cats[0];

  const { data: expId, error: expErr } = await cOwner1.rpc("record_expense", {
    p_org: org1, p_building: bA, p_category: elecCat.id, p_title: "Power bill",
    p_amount: 4500, p_date: today, p_vendor: "BESCOM", p_method: "upi", p_reference: "U1", p_note: "",
  });
  check("record_expense succeeds", !expErr && Boolean(expId), expErr?.message);

  // Direct edit via admin (testing DB trigger guard_expense_update) must fail
  const { error: editExpErr } = await admin.from("expenses").update({ amount: 100 }).eq("id", expId);
  check("expenses cannot be edited (DB trigger blocks update)", Boolean(editExpErr), editExpErr?.message);

  // Void expense -> removed from spending_entries
  const { error: voidErr } = await cOwner1.rpc("void_expense", { p_expense: expId, p_reason: "Duplicate entry" });
  check("void_expense succeeds", !voidErr, voidErr?.message);
  const { data: spendExp } = await cOwner1.from("spending_entries").select("id").eq("organization_id", org1).eq("source", "expense");
  check("voided expense removed from spending_entries", (spendExp?.length ?? 0) === 0);

  // Recurring expense idempotency
  const { error: recInsErr } = await cOwner1.from("recurring_expenses").insert({
    organization_id: org1, building_id: bB, category_id: elecCat.id,
    title: "Monthly internet", amount: 1500, vendor: "ACT", method: "upi", day_of_month: 5,
  });
  check("insert recurring expense succeeds", !recInsErr, recInsErr?.message);

  const { data: gen1 } = await cOwner1.rpc("create_monthly_recurring_expenses", { p_org: org1, p_month: `${currentMonth}-01` });
  const { data: gen2 } = await cOwner1.rpc("create_monthly_recurring_expenses", { p_org: org1, p_month: `${currentMonth}-01` });
  check("create_monthly_recurring_expenses creates once and is idempotent", gen1 === 1 && gen2 === 0, `gen1=${gen1}, gen2=${gen2}`);

  // -------------------------------------------------------------------------
  // 3. Browser E2E: upload PDF bill + resident ID doc + verify signed URL access & isolation
  // -------------------------------------------------------------------------
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const ctx1 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page1 = await ctx1.newPage();
  page1.setDefaultTimeout(15000);
  page1.on("dialog", (d) => d.accept());
  const jsErrors = [];
  page1.on("pageerror", (e) => jsErrors.push(e.message));

  await loginInBrowser(page1, owner1.loginId);
  await page1.goto(`${APP}/o/${slug1}/staff`);
  await assertNoOverflow(page1, "/o/[slug]/staff");
  await page1.getByText("Ramesh Warden").waitFor();

  await page1.goto(`${APP}/o/${slug1}/staff/${staffId}`);
  await assertNoOverflow(page1, "/o/[slug]/staff/[staffId]");
  await page1.getByText("Festival advance").waitFor();

  await page1.goto(`${APP}/o/${slug1}/expenses`);
  await assertNoOverflow(page1, "/o/[slug]/expenses");
  await page1.getByRole("table").getByText("Monthly internet").waitFor();

  // Upload a valid PDF bill on Block A expense via UI
  const pdfBuffer = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
  const expForm = page1.locator("form", { has: page1.getByRole("button", { name: "Record expense" }) });
  await expForm.getByLabel("Building").selectOption(bA);
  await expForm.getByLabel("Description").fill("Block A Generator Fuel");
  await expForm.getByLabel(/Amount/).fill("2200");
  await expForm.locator('input[name="bill"]').setInputFiles({
    name: "fuel-bill.pdf",
    mimeType: "application/pdf",
    buffer: pdfBuffer,
  });
  await expForm.getByRole("button", { name: "Record expense" }).click();
  await page1.getByText("Expense recorded").waitFor();
  await page1.reload();
  await page1.getByText("Block A Generator Fuel").waitFor();
  await page1.getByRole("link", { name: "Open bill" }).first().waitFor();
  check("Expense with PDF bill uploaded via UI", true);

  const { data: attRow } = await admin
    .from("attachments")
    .select("id, storage_path")
    .eq("organization_id", org1)
    .eq("entity_type", "expense")
    .eq("building_id", bA)
    .single();
  if (attRow) uploadedPaths.push(attRow.storage_path);

  // Verify owner1 can open the signed URL via Playwright request context (follows 302 -> signed URL -> %PDF-1.4)
  const ownerFileRes = await ctx1.request.get(`${APP}/o/${slug1}/files/${attRow.id}`);
  check("owner1 opens signed attachment URL (200 %PDF)", ownerFileRes.status() === 200 && (await ownerFileRes.text()).startsWith("%PDF"));

  // Verify Block B manager gets 404 when trying to open Block A's bill
  const ctxMgr = await browser.newContext();
  const pageMgr = await ctxMgr.newPage();
  await loginInBrowser(pageMgr, mgrB.loginId);
  const mgrFileRes = await ctxMgr.request.get(`${APP}/o/${slug1}/files/${attRow.id}`);
  check("Block B manager gets 404 for Block A attachment", mgrFileRes.status() === 404, String(mgrFileRes.status()));

  // Verify Org 2 owner gets 404 for Org 1's attachment
  const ctxOrg2 = await browser.newContext();
  const pageOrg2 = await ctxOrg2.newPage();
  await loginInBrowser(pageOrg2, owner2.loginId);
  const org2FileRes = await ctxOrg2.request.get(`${APP}/o/${slug1}/files/${attRow.id}`);
  check("Org 2 owner gets 404 for Org 1 attachment", org2FileRes.status() === 404, String(org2FileRes.status()));

  // Verify direct Supabase Storage download with user JWT is blocked
  const { data: directDl, error: directErr } = await cOwner2.storage.from("attachments").download(attRow.storage_path);
  check("direct Supabase Storage download by another org is blocked", !directDl && Boolean(directErr));

  // Verify resident ID document & payment proof upload via UI
  const { data: rTypes } = await cOwner1.from("resident_types").select("id").eq("organization_id", org1).eq("name", "Stay + Food").single();
  const { data: resRow } = await cOwner1
    .from("residents")
    .insert({ organization_id: org1, building_id: bA, resident_type_id: rTypes.id, full_name: "P6 Resident", phone: "9000000099" })
    .select("id")
    .single();
  await page1.goto(`${APP}/o/${slug1}/residents/${resRow.id}`);
  await assertNoOverflow(page1, "/o/[slug]/residents/[id] (with ID docs + proof)");

  await page1.getByText("ID documents", { exact: true }).first().click(); // collapsed by default
  const docForm = page1.locator("form", { has: page1.getByRole("button", { name: "Upload document" }) });
  await docForm.locator('input[name="file"]').setInputFiles({
    name: "aadhaar.pdf",
    mimeType: "application/pdf",
    buffer: pdfBuffer,
  });
  await docForm.getByRole("button", { name: "Upload document" }).click();
  await page1.getByText("Document uploaded").waitFor();
  await page1.reload();
  await page1.getByText("ID documents", { exact: true }).first().click(); // collapsed again after a reload
  await page1.getByText("aadhaar.pdf").waitFor();
  check("Resident ID document uploaded via UI", true);

  const payForm = page1.locator("form", { has: page1.getByRole("button", { name: "Record payment" }) });
  await payForm.getByLabel(/Amount/).fill("1000");
  await payForm.locator('input[name="proof"]').setInputFiles({
    name: "upi-proof.pdf",
    mimeType: "application/pdf",
    buffer: pdfBuffer,
  });
  await payForm.getByRole("button", { name: "Record payment" }).click();
  await page1.getByText("Payment recorded.").waitFor();
  await page1.reload();
  await page1.getByRole("link", { name: "Proof" }).first().waitFor();
  check("Payment proof uploaded and linked via UI", true);

  const { data: extraAtts } = await admin.from("attachments").select("storage_path").eq("organization_id", org1);
  for (const a of extraAtts ?? []) {
    if (!uploadedPaths.includes(a.storage_path)) uploadedPaths.push(a.storage_path);
  }

  check("no JS errors during Phase 6 UI checks", jsErrors.length === 0, jsErrors.join(" | "));
  await browser.close();
} catch (e) {
  if (browser) await browser.close().catch(() => {});
  if (uploadedPaths.length) await admin.storage.from("attachments").remove(uploadedPaths).catch(() => {});
  await finish(e);
}

if (uploadedPaths.length) await admin.storage.from("attachments").remove(uploadedPaths).catch(() => {});
await finish();
