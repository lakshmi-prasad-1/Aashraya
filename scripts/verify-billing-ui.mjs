// Browser check of the billing screens: organization rule, building rule, live preview, assigning a fee with and without
// custom terms, per-building differences, and the organization's currency.
// Usage: APP_URL=http://localhost:3100 node --env-file=.env.local scripts/verify-billing-ui.mjs   (uses a temporary organization)
import { chromium } from "playwright";
import "./_playwright-ready.mjs";
import { admin, check, finish, makeOrg, makeUser, addMember, signIn, password, tag } from "./lib/harness.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3100";
let browser;

try {
  const org = await makeOrg("bill");
  const slug = `${tag}-bill`.toLowerCase();
  const owner = await makeUser("bill-own");
  await addMember(org, owner, "Owner");
  const c = await signIn(owner);
  const layout = { floors: [{ label: "G", rooms: [{ label: "101", beds: ["A", "B"] }] }] };
  const bA = (await c.rpc("create_building_with_layout", { p_org: org, p_name: "Alpha Boys", p_code: "", p_address: "", p_layout: layout })).data;
  const bB = (await c.rpc("create_building_with_layout", { p_org: org, p_name: "Bravo Girls", p_code: "", p_address: "", p_layout: layout })).data;
  const { data: types } = await c.from("resident_types").select("id, name").eq("organization_id", org);
  const mk = async (b, name) => (await c.from("residents").insert({ organization_id: org, building_id: b, resident_type_id: types[0].id, full_name: name }).select("id").single()).data.id;
  const rA = await mk(bA, "Asha Alpha"), rB = await mk(bB, "Bina Bravo");

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  await page.goto(`${APP}/login`);
  await page.getByLabel("Login ID or phone number").fill(owner.loginId);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/o\//);

  // ---- organization rule: calendar months, due on the 5th, part first period charged by days --------------------------------
  await page.goto(`${APP}/o/${slug}/billing`);
  await page.getByRole("heading", { name: "Billing rules" }).waitFor();
  check("an organization with no rule shows the standard rule", await page.getByText("Not set yet, using the standard rule").count() === 1);
  check("the rule sentence reads properly (no NaN or undefined)", !/NaN|undefined/.test(await page.locator("main").innerText()) && (await page.locator("main").innerText()).includes("due on the first day of each period"));
  await page.getByLabel("Each period starts").first().selectOption("calendar");
  await page.getByLabel("If someone joins part-way through the first period").first().selectOption("prorate");
  await page.locator('select[name="dueMode"]').first().selectOption("day");
  await page.locator('input[name="dueDayOfMonth"]').first().fill("5");
  await page.getByLabel("Try it with a joining date").first().fill("2027-01-17");
  await page.getByLabel("and an amount").first().fill("3100");
  await page.getByText("(part period)").first().waitFor();            // the live preview answered
  check("preview shows the part first period and the 5th deadline", (await page.locator("main").innerText()).includes("05 Feb 2027"));
  await page.getByRole("button", { name: "Save rule" }).first().click();
  await page.getByText(/Rule saved\. Buildings without their own rule use it/).first().waitFor();
  const orgRule = (await admin.from("billing_rules").select("*").eq("organization_id", org).is("building_id", null).single()).data;
  check("the organization rule is saved as entered", orgRule.period_anchor === "calendar" && orgRule.first_period === "prorate" && orgRule.due_day_of_month === 5, JSON.stringify(orgRule));

  // ---- a building with its own rule ------------------------------------------------------------------------------------------
  await page.reload();
  await page.getByRole("button", { name: /Bravo Girls/ }).click();
  const bravo = page.locator("section").filter({ has: page.getByRole("button", { name: /Bravo Girls/ }) });
  await bravo.getByLabel("Each period starts").selectOption("start_date");
  await bravo.locator('select[name="dueMode"]').selectOption("offset");
  await bravo.locator('input[name="dueOffsetDays"]').fill("-2");
  await bravo.getByRole("button", { name: "Give this building its own rule" }).click();
  await page.getByText(/Rule saved for this building/).first().waitFor();
  const bRule = (await admin.from("billing_rules").select("*").eq("organization_id", org).eq("building_id", bB).single()).data;
  check("Bravo Girls has its own rule (joining date, 2 days before)", bRule.period_anchor === "start_date" && bRule.due_offset_days === -2 && bRule.due_day_of_month === null, JSON.stringify(bRule));

  // ---- assigning a fee: each building follows its own rule -------------------------------------------------------------------
  async function addFee(residentId, label, amount, start) {
    await page.goto(`${APP}/o/${slug}/residents/${residentId}`);
    await page.locator("summary", { hasText: "Add fee" }).click();
    const form = page.locator("form", { has: page.getByRole("button", { name: "Add fee" }) });
    await form.locator('input[name="label"]').fill(label);
    await form.locator('input[name="amount"]').fill(String(amount));
    await form.getByLabel("How is it charged?").selectOption("month:1");
    await form.locator('input[name="startDate"]').fill(start);
    return form;
  }
  let form = await addFee(rA, "Rent", 3100, "2027-01-17");
  check("the assign-fee form describes the rule that applies (no NaN or undefined)", !/NaN|undefined/.test(await page.locator("main").innerText()) && (await page.locator("main").innerText()).includes("follow the organization's rule"));
  await page.getByText("(part period)").first().waitFor();
  await form.getByRole("button", { name: "Add fee" }).click();
  await page.getByText("Fee added").waitFor();
  const dA = (await admin.from("fee_dues").select("period_start, period_end, due_date, amount, label").eq("resident_id", rA).order("period_start")).data;
  check("Alpha (organization rule): part first period charged by days, due on the day they joined", dA.length === 1 && dA[0].due_date === "2027-01-17" && Number(dA[0].amount) === 1500 && dA[0].period_end === "2027-01-31", JSON.stringify(dA));

  form = await addFee(rB, "Rent", 3100, "2027-01-17");
  await form.getByRole("button", { name: "Add fee" }).click();
  await page.getByText("Fee added").waitFor();
  const dB = (await admin.from("fee_dues").select("period_start, period_end, due_date, amount").eq("resident_id", rB).order("period_start")).data;
  check("Bravo (own rule): periods start on the joining date, due 2 days before", dB.length === 1 && dB[0].period_start === "2027-01-17" && dB[0].due_date === "2027-01-15" && Number(dB[0].amount) === 3100, JSON.stringify(dB));

  // ---- one fee with its own terms: every 2 weeks, due 3 days after the period ends --------------------------------------------------
  form = await addFee(rA, "Laundry", 400, "2027-03-01");
  await form.locator('select[name="howCharged"]').selectOption("other");
  await form.locator('input[name="cycleEvery"]').fill("2");
  await form.locator('select[name="cycleUnit"]').selectOption("week");
  await form.getByLabel("Use different billing terms for this fee only").check();
  await form.locator('select[name="dueMode"]').selectOption("offset");
  await form.getByLabel("Counted from").selectOption("period_end");
  await form.locator('input[name="dueOffsetDays"]').fill("3");
  await form.getByLabel("Bills to add now").fill("3");
  await page.getByText("17 Mar 2027").first().waitFor();                // period end 14 Mar + 3 days: shown in the preview
  await form.getByRole("button", { name: "Add fee" }).click();
  await page.getByText("Fee added").waitFor();
  const dL = (await admin.from("fee_dues").select("period_start, period_end, due_date").eq("resident_id", rA).like("label", "Laundry%").order("period_start")).data;
  check("a fee with its own terms: three fortnightly periods, due 3 days after each ends",
    JSON.stringify(dL) === JSON.stringify([
      { period_start: "2027-03-01", period_end: "2027-03-14", due_date: "2027-03-17" },
      { period_start: "2027-03-15", period_end: "2027-03-28", due_date: "2027-03-31" },
      { period_start: "2027-03-29", period_end: "2027-04-11", due_date: "2027-04-14" }]), JSON.stringify(dL));

  // ---- the building returns to the organization rule ------------------------------------------------------------------------------------
  await page.goto(`${APP}/o/${slug}/billing`);
  await page.getByRole("button", { name: /Bravo Girls/ }).click();
  await page.getByRole("button", { name: "Use the organization rule instead" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Use organization rule" }).click();
  await page.getByText(/now follows the organization rule/).first().waitFor();
  check("removing a building's rule leaves fees already assigned unchanged", (await admin.from("fee_dues").select("id").eq("resident_id", rB)).data.length === 1 && (await admin.from("billing_rules").select("id").eq("organization_id", org).eq("building_id", bB)).data.length === 0);

  // ---- currency follows the organization ----------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/o/${slug}/settings`);
  await page.getByLabel("Currency").fill("USD");
  await page.getByLabel("Time zone").fill("America/New_York");
  await page.getByRole("button", { name: "Save organization" }).click();
  await page.getByText(/Organization settings saved/).waitFor();
  await page.goto(`${APP}/o/${slug}/residents/${rA}`);
  check("amounts are shown in the organization's currency", (await page.locator("main").innerText()).includes("$"));
  await page.goto(`${APP}/o/${slug}/settings`);
  await page.getByLabel("Currency").fill("XX");
  await page.getByRole("button", { name: "Save organization" }).click();
  await page.getByText(/3-letter currency code/).waitFor();
  check("a bad currency code is refused with a clear message", true);

  // ---- phone width ---------------------------------------------------------------------------------------------------------------------------
  await page.setViewportSize({ width: 390, height: 800 });
  for (const path of ["/billing", `/residents/${rA}`, "/settings"]) {
    await page.goto(`${APP}/o/${slug}${path}`);
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
    check(`390px width, no sideways scrolling: ${path.split("/")[1]}`, scrollWidth <= innerWidth, `scrollWidth=${scrollWidth}`);
  }
  await finish();
} catch (e) {
  await browser?.close().catch(() => {});
  await finish(e);
}
await browser?.close();
