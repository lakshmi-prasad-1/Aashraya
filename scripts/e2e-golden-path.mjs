// Real-browser walk through the main flow using the actual forms and server actions, against a RUNNING app.
// Usage: APP_URL=http://localhost:3100 node --env-file=.env.local scripts/e2e-golden-path.mjs
import { chromium } from "playwright";
import "./_playwright-ready.mjs";
import { admin, check, finish, makeOrg, makeUser, addMember, password, tag } from "./lib/harness.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3100";
let browser;

const step = async (name, fn) => {
  try {
    await fn();
    check(name, true);
  } catch (e) {
    check(name, false, String(e.message).split("\n")[0]);
    throw e;
  }
};

try {
  const orgId = await makeOrg("e2e");
  const slug = `${tag}-e2e`.toLowerCase();
  const owner = await makeUser("owner");
  await addMember(orgId, owner, "Owner");

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  page.on("dialog", (d) => d.accept());
  const jsErrors = [];
  page.on("pageerror", (e) => jsErrors.push(e.message));

  await step("sign in with login ID + password", async () => {
    await page.goto(`${APP}/login`);
    await page.getByLabel("Login ID or phone number").fill(owner.loginId);
    await page.getByLabel("Password", { exact: true }).fill("wrong-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByText("Wrong login ID or password").waitFor();
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(`**/o/${slug}`);
  });

  let buildingUrl = "";
  await step("wizard: generate 2 floors x 3 rooms x 2 beds, edit one room, create building", async () => {
    await page.getByRole("link", { name: "Add building" }).first().first().click();
    await page.getByLabel("Building name").fill("E2E Block");
    await page.getByLabel("Floors", { exact: true }).fill("2");
    await page.getByLabel("Rooms per floor").fill("3");
    await page.getByLabel("Beds per room").fill("2");
    await page.getByRole("button", { name: "Generate layout" }).click();
    await page.getByText("2 floors · 6 rooms · 12 beds").waitFor();
    // make the layout uneven: first room gets 4 beds
    await page.getByLabel("Number of beds").first().fill("4");
    await page.getByText("2 floors · 6 rooms · 14 beds").waitFor();
    await page.getByRole("button", { name: "Add building" }).click();
    await page.waitForURL(/\/buildings\/[0-9a-f-]{36}$/);
    buildingUrl = page.url();
    await page.getByText("Ground floor").waitFor();
  });

  await step("building page shows the uneven structure (14 beds)", async () => {
    await page.getByText("14", { exact: false }).first().waitFor();
    const body = await page.locator("main").innerText();
    if (!/2\s*floors/.test(body) || !/6\s*rooms/.test(body) || !/14\s*beds/.test(body)) throw new Error("counts not shown: " + body.slice(0, 200));
  });

  await step("add rooms to a floor from the building page", async () => {
    await page.getByRole("button", { name: "Add rooms" }).first().click();
    await page.getByLabel("How many rooms").fill("2");
    await page.getByRole("dialog").getByRole("button", { name: "Add rooms" }).click();
    await page.getByText("Rooms added").waitFor();
    await page.reload();
    const body = await page.locator("main").innerText();
    if (!/8\s*rooms/.test(body)) throw new Error("expected 8 rooms: " + body.slice(0, 250));
  });

  await step("inventory: add 3 ceiling fans to the building and change quantity", async () => {
    await page.goto(buildingUrl + "/inventory");
    await page.locator('input[name="itemName"]').fill("Ceiling fan");
    await page.getByLabel("Quantity", { exact: true }).first().fill("3");
    await page.getByRole("button", { name: "Add item" }).click();
    await page.getByText("Item added").waitFor();
    await page.reload();
    await page.getByText("Qty 3").waitFor();
    await page.getByLabel("Quantity", { exact: true }).last().fill("5");
    await page.getByRole("button", { name: "Save", exact: true }).last().click();
    await page.getByText("Saved").first().waitFor();
    await page.reload();
    await page.getByText("Qty 5").waitFor();
    await page.getByText("History (2)").waitFor();
  });

  await step("settings: add a custom resident field 'Company name'", async () => {
    await page.goto(`${APP}/o/${slug}/settings`);
    await page.getByLabel("Field name").fill("Company name");
    await page.getByRole("button", { name: "Add field" }).click();
    await page.getByText("Field added to the resident form").waitFor();
  });

  let residentUrl = "";
  await step("add a resident with the custom field and a bed", async () => {
    await page.goto(`${APP}/o/${slug}/residents/new`);
    await page.getByLabel("Full name").fill("E2E Student");
    await page.locator('input[name="phone"]').fill("9876500001");
    await page.getByLabel("Company name").fill("Acme College");
    await page.locator('select[name="bedId"]').selectOption({ index: 1 });
    await page.getByRole("button", { name: "Add resident" }).click();
    await page.waitForURL(/\/residents\/[0-9a-f-]{36}/);
    residentUrl = page.url().split("?")[0];
    await page.getByRole("heading", { name: /E2E Student/ }).waitFor();
    await page.getByText(/Currently in/).waitFor();
  });

  await step("phone with letters is rejected with a clear message", async () => {
    await page.goto(`${APP}/o/${slug}/residents/new`);
    await page.getByLabel("Full name").fill("Bad Phone");
    await page.locator('input[name="phone"]').fill("abc123");
    await page.getByRole("button", { name: "Add resident" }).click();
    await page.getByText(/Phone numbers can only have digits/).waitFor();
  });

  await step("assign a custom monthly fee of 6000 for 2 terms", async () => {
    await page.goto(residentUrl);
    await page.locator("summary", { hasText: "Add fee" }).click(); // the fee form is collapsed until opened
    const form = page.locator("form", { has: page.getByRole("button", { name: "Add fee" }) });
    await form.locator('input[name="label"]').fill("E2E hostel fee");
    await form.locator('input[name="amount"]').fill("6000");
    await form.getByLabel("How is it charged?").selectOption("month:1");
    await form.locator('input[name="terms"]').fill("2");
    await form.getByRole("button", { name: "Add fee" }).click();
    await page.getByText("Fee added").waitFor();
    await page.reload();
    const rows = await page.locator("table", { hasText: "Adjusted" }).locator("tbody tr", { hasText: "E2E hostel fee - " }).count();
    if (rows !== 2) throw new Error(`expected 2 monthly dues, saw ${rows}`);
  });

  await step("record a payment of 2500 by UPI and open the receipt", async () => {
    const form = page.locator("form", { has: page.getByRole("button", { name: "Record payment" }) });
    await form.getByLabel(/Amount/).fill("2500");
    await form.getByLabel("Paid by").selectOption("upi");
    await form.getByLabel("Reference").fill("UPI-E2E-1");
    await form.getByRole("button", { name: "Record payment" }).click();
    await page.getByText("Payment recorded.").waitFor();
    await page.getByRole("link", { name: "Open receipt" }).click();
    await page.getByText("PAYMENT RECEIPT").waitFor();
    await page.getByText("R-000001").first().waitFor();
    await page.getByText("UPI-E2E-1").waitFor();
  });

  await step("balance after payment is 9,500 owed (12,000 - 2,500)", async () => {
    await page.goto(residentUrl);
    await page.getByText("₹9,500").first().waitFor();
  });

  await step("a second payment gets receipt R-000002 (a fresh key, not mistaken for a retry)", async () => {
    const form = page.locator("form", { has: page.getByRole("button", { name: "Record payment" }) });
    await form.getByLabel(/Amount/).fill("500");
    await form.getByRole("button", { name: "Record payment" }).click();
    await page.getByText("Payment recorded.").waitFor();
    await form.getByLabel(/Amount/).fill("500");
    await form.getByRole("button", { name: "Record payment" }).click();
    await page.waitForTimeout(1500);
    await page.reload();
    await page.getByText("R-000003").first().waitFor();
    await page.getByText("₹8,500").first().waitFor();
  });

  await step("check-out form refuses a date on/before the check-in date (browser-level min)", async () => {
    await page.getByRole("button", { name: /^More/ }).first().click(); // check-out sits under "More"
    const min = await page.getByLabel("Check-out date").getAttribute("min");
    const value = await page.getByLabel("Check-out date").inputValue();
    if (!min || value < min) throw new Error(`default check-out date ${value} is before allowed minimum ${min}`);
  });

  await step("check-out is refused while money is owed (real error alert, not static text)", async () => {
    await page.getByRole("button", { name: "Check out", exact: true }).last().click();
    await page.getByRole("dialog").getByRole("button", { name: "Check out" }).click(); // in-page confirmation
    await page.getByRole("alert").filter({ hasText: /fees pending/ }).waitFor();
  });

  await step("check-out with a waiver and reason succeeds, resident is marked Left", async () => {
    await page.getByLabel("Waive pending fees").check();
    await page.getByLabel("Reason for waiving").fill("settled outside the system");
    await page.getByRole("button", { name: "Check out", exact: true }).last().click();
    await page.getByRole("dialog").getByRole("button", { name: "Check out" }).click(); // in-page confirmation
    // the check-out form disappears once the resident has left, so wait for the resident's new status
    await page.getByText(/Left /).first().waitFor();
    await page.reload();
    await page.getByText(/Left /).first().waitFor();
    await page.getByText("Make active again").waitFor();
  });

  await step("fees overview and residents list render with data", async () => {
    await page.goto(`${APP}/o/${slug}/fees`);
    await page.getByText("Collected this month").waitFor();
    await page.getByText("₹3,500").first().waitFor();
    await page.goto(`${APP}/o/${slug}/residents?status=all`);
    await page.getByText("E2E Student").waitFor();
  });

  check("no JavaScript errors occurred in the browser", jsErrors.length === 0, jsErrors.join(" | "));

  // The database agrees with what the screens showed
  const { data: pays } = await admin.from("payments").select("amount").eq("organization_id", orgId);
  check("database holds exactly 3 payments totalling 3,500", pays.length === 3 && pays.reduce((s, p) => s + Number(p.amount), 0) === 3500);
  const { data: leftBed } = await admin.from("bed_directory").select("resident_id").eq("organization_id", orgId).not("resident_id", "is", null);
  check("the bed was released at check-out", leftBed.length === 0);

  await browser.close();
  await finish();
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
  await finish(e);
}
