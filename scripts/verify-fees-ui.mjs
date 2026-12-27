// Browser check that a fee means what the person typed, from the form to the resident's own page: a total stays a total, a monthly
// fee continues by itself and stops when they leave, and a fee saved wrongly can be corrected without touching payments.
// Uses a temporary organization that is deleted at the end.
// Usage (production build running):  APP_URL=http://localhost:3100 npm run verify:fees-ui
import { chromium } from "playwright";
import pg from "pg";
import "./_playwright-ready.mjs";
import { admin, check, finish, makeOrg, makeUser, addMember, signIn, password, tag } from "./lib/harness.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3100";
const hex = () => Math.floor(Math.random() * 0xffff).toString(16);
const extraHTTPHeaders = { "x-forwarded-for": `2001:db8::${hex()}:${hex()}` };
const SHOTS = process.env.SHOTS;
const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const add = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
let browser, db;

try {
  const org = await makeOrg("feui");
  const slug = `${tag}-feui`.toLowerCase();
  const owner = await makeUser("feui-own"), staff = await makeUser("feui-stf"), login = await makeUser("feui-res");
  await addMember(org, owner, "Owner");
  await addMember(org, staff, "Staff");
  const c = await signIn(owner), cStaff = await signIn(staff);
  const building = (await c.rpc("create_building_with_layout", { p_org: org, p_name: "Fee House", p_code: "", p_address: "", p_layout: { floors: [{ label: "G", rooms: [{ label: "101", beds: ["A", "B"] }] }] } })).data;
  const { data: types } = await c.from("resident_types").select("id").eq("organization_id", org).eq("includes_stay", true);
  await c.from("fee_plans").insert([
    { organization_id: org, name: "Yearly hostel fee", service: "stay", amount: 90000, cycle_mode: "every", cycle_unit: "year", cycle_every: 1 },
    { organization_id: org, name: "Joining kit", service: "other", amount: 1500, cycle_mode: "once" }]);
  const resident = async (name) => (await admin.from("residents").select("id").eq("organization_id", org).eq("full_name", name).single()).data.id;
  const fee = async (id) => (await admin.from("resident_fee_assignments").select("*").eq("resident_id", id).order("created_at")).data;
  const bills = async (id) => (await admin.from("due_balances").select("label, period_start, period_end, due_date, amount, adjustment, paid, outstanding").eq("resident_id", id).order("period_start")).data;

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const open = async (user, width) => {
    const page = await (await browser.newContext({ extraHTTPHeaders, viewport: { width, height: 900 } })).newPage();
    page.setDefaultTimeout(30000);
    page.on("pageerror", (e) => check("no error in the page", false, e.message));
    await page.goto(`${APP}/login`);
    await page.getByLabel("Login ID or phone number").fill(user.loginId);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/o\/|\/me/);
    return page;
  };
  const seen = (loc) => loc.first().waitFor().then(() => true, () => false);
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/f-${name}.png`, fullPage: true }); };

  console.log("--- adding a resident with a total fee");
  const page = await open(owner, 390);
  await page.goto(`${APP}/o/${slug}/residents/new`);
  await page.getByLabel("Full name").fill("Total Tara");
  await page.getByLabel("Set the fee now").check();
  const how = page.getByLabel("How is it charged?");
  check("nothing is chosen in advance", (await how.inputValue()) === "");
  await page.locator("input[name=rentAmount]").fill("80,000");
  await page.getByRole("button", { name: "Add resident" }).click();
  check("saving without choosing is not possible", !(await how.evaluate((e) => e.validity.valid)) && /residents\/new/.test(page.url()));
  await how.selectOption("month:1");
  check("every month shows what that is in a year", await seen(page.getByText("₹80,000 every month, which is ₹9,60,000 in a year.")));
  await how.selectOption("once");
  check("a total is called Total fee and said to be charged once", await seen(page.getByLabel(/^Total fee \(/)) && await seen(page.getByText("₹80,000 in total, charged once.")));
  await page.getByLabel(/^Pay by/).fill(add(30));
  await page.getByLabel("Payment received now").check();
  await page.locator("input[name=paymentAmount]").fill("5000");
  await shot(page, "new");
  check("the form fits a phone", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.getByRole("button", { name: "Add resident" }).click();
  await page.waitForURL(/\/residents\/[0-9a-f-]{36}/);
  const tara = await resident("Total Tara");
  const [t1] = await bills(tara), [tf] = await fee(tara);
  check("saved as one bill of 80,000 with 75,000 pending, to pay by the chosen day", (await bills(tara)).length === 1 && Number(t1.amount) === 80000 && Number(t1.outstanding) === 75000 && t1.due_date === add(30) && t1.period_end === null && tf.cycle_unit === null, JSON.stringify(t1));
  check("the resident page says one time", await seen(page.getByText("Rent · ₹80,000 one time")));

  console.log("--- with a plan");
  await page.goto(`${APP}/o/${slug}/residents/new`);
  await page.getByLabel("Full name").fill("Plan Priya");
  await page.getByLabel("Set the fee now").check();
  await page.getByLabel("Fee plan").selectOption({ label: "Yearly hostel fee (₹90,000 every year)" });
  check("a plan brings its own rhythm and amount", (await how.inputValue()) === "rule" && await seen(page.getByText("₹90,000 every year.", { exact: true })));
  await page.getByRole("button", { name: "Add resident" }).click();
  await page.waitForURL(/\/residents\/[0-9a-f-]{36}/);
  const priya = await resident("Plan Priya");
  const [p1] = await bills(priya);
  check("the plan is saved as yearly", Number(p1.amount) === 90000 && (await fee(priya))[0].cycle_unit === "year", JSON.stringify(p1));

  console.log("--- a fee saved wrongly, then corrected");
  await page.goto(`${APP}/o/${slug}/residents/new`);
  await page.getByLabel("Full name").fill("Wrong Wasim");
  await page.getByLabel("Set the fee now").check();
  await page.locator("input[name=rentAmount]").fill("80000");
  await how.selectOption("month:1");
  await page.getByLabel("Payment received now").check();
  await page.locator("input[name=paymentAmount]").fill("5000");
  await page.getByRole("button", { name: "Add resident" }).click();
  await page.waitForURL(/\/residents\/[0-9a-f-]{36}/);
  const wasim = await resident("Wrong Wasim");
  check("a monthly fee continues by itself", (await fee(wasim))[0].auto_extend_days === 7 && await seen(page.getByText("Next bill is added automatically")));
  await admin.from("resident_logins").insert({ profile_id: login.id, organization_id: org, building_id: building, resident_id: wasim });
  await page.getByRole("button", { name: "Charged wrongly?" }).click();
  await page.getByLabel("Should be").selectOption("once");
  check("the correction says what it will be", await seen(page.getByText("₹80,000 in total, charged once.")));
  await shot(page, "correct");
  await page.getByRole("button", { name: "Correct this fee" }).click();
  check("corrected on the page", await seen(page.getByText("Rent · ₹80,000 one time")));
  const wb = await bills(wasim);
  check("still one bill, the payment is untouched, and nothing repeats", wb.length === 1 && wb[0].label === "Rent" && Number(wb[0].paid) === 5000 && Number(wb[0].outstanding) === 75000 && (await fee(wasim))[0].auto_extend_days === null, JSON.stringify(wb));

  console.log("--- what the resident sees");
  const me = await open(login, 390);
  await me.goto(`${APP}/me`);
  await seen(me.getByText("Fee Plan"));
  const text = await me.locator("main").innerText();
  check("total 80,000, paid 5,000, pending 75,000 and one time", ["₹80,000", "₹5,000", "₹75,000", "one time"].every((x) => text.includes(x)));
  check("no yearly guess anywhere", !/9,60,000|₹[\d,]+\s*every month|approx/i.test(text), text.match(/.*(9,60,000|every month|approx).*/i)?.[0]);
  await shot(me, "me");

  console.log("--- adding a fee on the resident page, and a new plan");
  await page.goto(`${APP}/o/${slug}/residents/${tara}`);
  await page.locator("summary", { hasText: "Add fee" }).click();
  const form = page.locator("form", { has: page.getByRole("button", { name: "Add fee" }) });
  await form.locator("input[name=label]").fill("Laundry");
  await form.locator("input[name=amount]").fill("500");
  await form.getByLabel("How is it charged?").selectOption("month:1");
  check("the same sentence is shown there", await seen(form.getByText("₹500 every month, which is ₹6,000 in a year.")));
  await form.getByRole("button", { name: "Add fee" }).click();
  await page.getByText("Fee added").first().waitFor();
  check("the form is empty again after saving, so it is not added twice", (await form.locator("input[name=amount]").inputValue()) === "" && (await form.getByLabel("How is it charged?").inputValue()) === "");
  await page.getByRole("button", { name: "Stop automatic bills" }).click();
  check("automatic bills can be switched off", await seen(page.getByText("Next bill is not added automatically")));
  await page.getByRole("button", { name: "Add automatically" }).click();
  check("...and on again", await seen(page.getByText("Next bill is added automatically")));
  await page.goto(`${APP}/o/${slug}/fees`);
  const plan = page.locator("form", { has: page.getByRole("button", { name: "Add plan" }) });
  await plan.getByLabel("Plan name").fill("Half-year fee");
  await plan.locator("input[name=amount]").fill("40000");
  await plan.getByLabel("How is it charged?").selectOption("month:6");
  await plan.getByRole("button", { name: "Add plan" }).click();
  check("a new plan keeps the chosen rhythm", await seen(page.getByText("₹40,000 every 6 months", { exact: true })));

  console.log("--- rules in the database");
  const laundry = (await fee(tara)).find((f) => f.label === "Laundry").id;
  const fix = (cl, id, unit, every) => cl.rpc("correct_fee_cycle", { p_assignment: id, p_unit: unit, p_every: every });
  check("staff cannot correct a fee or switch it", Boolean((await fix(cStaff, laundry, null, null)).error) && Boolean((await cStaff.rpc("set_fee_auto", { p_assignment: laundry, p_on: false })).error));
  check("bills still cannot be edited directly", Boolean((await admin.from("fee_dues").update({ amount: 1 }).eq("assignment_id", laundry)).error));
  check("nothing to correct is refused", /already charged that way/.test((await fix(c, laundry, "month", 1)).error?.message ?? ""));
  await c.rpc("renew_assignment", { p_assignment: laundry, p_terms: 2 });
  check("with several bills it cannot become another rhythm", /More than one bill/.test((await fix(c, laundry, "year", 1)).error?.message ?? ""));
  const once = await fix(c, laundry, null, null);
  const lb = (await bills(tara)).filter((b) => b.label.startsWith("Laundry"));
  check("as a total, the unpaid later bills are cancelled", !once.error && lb.reduce((s, b) => s + Number(b.outstanding), 0) === 500, once.error?.message ?? JSON.stringify(lb));
  const gym = (await c.rpc("create_fee_assignment", { p_resident: priya, p_plan: null, p_label: "Gym", p_amount: 100, p_start: add(-40), p_terms: 2, p_options: { cycle: "every", cycle_unit: "month", cycle_every: 1 } })).data;
  const gymBills = (await admin.from("fee_dues").select("id").eq("assignment_id", gym).order("term_no")).data;
  await c.rpc("record_payment", { p_resident: priya, p_amount: 100, p_method: "cash", p_reference: null, p_paid_on: today, p_note: null, p_idempotency: crypto.randomUUID(), p_due_ids: [gymBills[1].id] });
  check("a fee with later periods paid is a repeating one and is left alone", /already paid for later periods/.test((await fix(c, gym, null, null)).error?.message ?? ""), JSON.stringify((await fix(c, gym, null, null)).error));

  // the daily job, for this organization only: run inside a transaction that is undone, so no real bill is made
  db = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();
  const mk = async (name, stay) => {
    const id = (await c.from("residents").insert({ organization_id: org, building_id: building, resident_type_id: types[0].id, full_name: name, phone: "9876543210", join_date: add(-70), stay_until: stay }).select("id").single()).data.id;
    await c.rpc("create_fee_assignment", { p_resident: id, p_plan: null, p_label: "Rent", p_amount: 7000, p_start: add(-70), p_terms: 1, p_options: { cycle: "every", cycle_unit: "day", cycle_every: 30 } });
    return id;
  };
  const stays = await mk("Stays On", null), leaves = await mk("Leaves Soon", add(20)), over = await mk("Stayed Longer", add(-10));
  await db.query("begin");
  await db.query("update public.resident_fee_assignments set auto_extend_days = null where organization_id <> $1 and auto_extend_days is not null", [org]);
  await db.query("update public.resident_fee_assignments set auto_extend_days = 25 where organization_id = $1 and auto_extend_days is not null", [org]);
  await db.query("select public.extend_fee_dues()");
  const n = async (id) => Number((await db.query("select count(*) n from public.fee_dues where resident_id = $1", [id])).rows[0].n);
  const got = [await n(stays), await n(leaves), await n(over)];
  await db.query("rollback");
  check("the next bills are made, none for a period that starts on or after the leaving day, and overstaying is still billed", got.join() === "4,3,4", got.join());
} catch (e) {
  check("the run finished", false, e.message);
} finally {
  await db?.end().catch(() => {});
  await browser?.close();
  await finish();
}
