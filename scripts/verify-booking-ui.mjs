// Browser check of the booking screens, on a temporary organization that is deleted at the end. Three people work at the
// same time in separate browser windows, so it stays short:
//   A  add a resident with rent, deposit and an advance payment     B  reserve a bed, change it, then the person arrives
//   C  a resident asks to stay longer, the owner approves with another bed later
// Usage (production build running):  APP_URL=http://localhost:3100 npm run verify:booking-ui
import { chromium } from "playwright";
import "./_playwright-ready.mjs";
import { admin, check, finish, makeOrg, makeUser, addMember, signIn, password, tag } from "./lib/harness.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3100";
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const seen = (locator) => locator.first().waitFor().then(() => true, () => false);
let browser;
const pages = [];
const only = process.argv[2] ?? "ABC";   // e.g. "BC" runs just those two

try {
  const [org, owner, resUser] = await Promise.all([makeOrg("bui"), makeUser("bui-own"), makeUser("bui-res")]);
  const slug = `${tag}-bui`.toLowerCase();
  const O = `${APP}/o/${slug}`;
  await addMember(org, owner, "Owner");
  const c = await signIn(owner);
  const rows = async (table, filter) => (await admin.from(table).select("*").match(filter)).data ?? [];
  const layout = { floors: [{ label: "G", rooms: [{ label: "101", beds: ["A", "B", "C", "D", "E", "F"] }] }] };
  const building = (await c.rpc("create_building_with_layout", { p_org: org, p_name: "Alpha", p_code: "", p_address: "", p_layout: layout })).data;
  const beds = (await admin.from("bed_directory").select("bed_id, bed_label").eq("building_id", building).order("bed_label")).data;
  const bed = (l) => beds.find((b) => b.bed_label === l).bed_id;
  const type = (await admin.from("resident_types").select("id").eq("organization_id", org).eq("includes_stay", true).limit(1).single()).data.id;
  const cara = (await c.rpc("add_resident_full", { p_building: building, p_resident: { resident_type_id: type, full_name: "Cara Stays", join_date: day(-60), stay_until: day(20) }, p_bed: bed("C") })).data;
  await admin.from("resident_logins").insert({ profile_id: resUser.id, organization_id: org, building_id: building, resident_id: cara });

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const open = async (user, viewport) => {
    const page = await (await browser.newContext({ viewport })).newPage();
    page.setDefaultTimeout(12000);
    pages.push(page);
    await page.goto(`${APP}/login`);
    await page.getByLabel("Login ID or phone number").fill(user.loginId);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/(o\/|me)/);
    return page;
  };
  const optionFor = (page, label) => page.locator("select[name=bedId] option", { hasText: `Bed ${label}` });
  const wide = { width: 1280, height: 900 }, phone = { width: 390, height: 844 };

  async function addWithMoney() {
    const p = await open(owner, phone);
    await p.goto(`${O}/residents/new`);
    await p.getByLabel("Full name").fill("Asha Form");
    await p.locator("select[name=bedId]").selectOption(bed("A"));
    await p.getByLabel(/^Stays until/).fill(day(330));
    await p.getByLabel("Set the fee now").check();
    await p.locator("input[name=rentAmount]").fill("6000");
    await p.locator("select[name=howCharged]").selectOption("month:1");
    await p.getByLabel("Security deposit received").check();
    await p.locator("input[name=depositAmount]").fill("12000");
    await p.getByLabel("Payment received now").check();
    await p.locator("input[name=paymentAmount]").fill("-1");
    await p.getByRole("button", { name: "Add resident" }).click();
    check("A: a wrong payment amount is explained, and the form keeps what was typed", await seen(p.getByText(/^Payment: /)) && (await p.getByLabel("Full name").inputValue()) === "Asha Form" && (await rows("residents", { organization_id: org, full_name: "Asha Form" })).length === 0);
    await p.locator("input[name=paymentAmount]").fill("9000");
    check("A: nothing overflows sideways on a phone", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await p.getByRole("button", { name: "Add resident" }).click();
    await p.waitForURL(/\/residents\/[0-9a-f-]{36}/);
    const r = (await rows("residents", { organization_id: org, full_name: "Asha Form" }))[0];
    const [stay, dues, dep, pay] = await Promise.all([rows("stays", { resident_id: r.id }), rows("fee_dues", { resident_id: r.id }), rows("deposit_transactions", { resident_id: r.id }), rows("payments", { resident_id: r.id })]);
    check("A: resident, bed, rent, deposit and payment are all in the database", stay[0]?.bed_id === bed("A") && dues.length > 0 && Number(dues[0].amount) === 6000 && Number(dep[0]?.amount) === 12000 && Number(pay[0]?.amount) === 9000 && r.stay_until === day(330));
    check("A: their page shows the stay period", await seen(p.getByText(/^Agreed until/)));
  }

  async function reserveAndArrive() {
    const p = await open(owner, wide);
    await p.goto(`${O}/reservations`);
    await p.getByRole("button", { name: /Reserve a bed/ }).click();
    await p.getByLabel("Name", { exact: true }).fill("Ravi Later");
    await p.getByLabel("Arrives on").fill(day(9));
    await optionFor(p, "B").waitFor({ state: "attached" });
    check("B: a bed someone lives in is not offered", (await optionFor(p, "C").count()) === 0);
    await p.locator("select[name=bedId]").selectOption(bed("B"));
    await p.locator("input[name=token]").fill("2000");
    await p.getByRole("button", { name: "Reserve bed" }).click();
    check("B: the reservation is confirmed", await seen(p.getByText(/Bed reserved for Ravi Later/)));
    const rv = (await rows("bed_reservations", { organization_id: org, person_name: "Ravi Later" }))[0];
    check("B: it is saved with the token held", rv?.bed_id === bed("B") && rv.from_date === day(9) && rv.token_state === "held");
    await p.getByRole("button", { name: "Change", exact: true }).click();
    const form = p.locator("form", { has: p.getByRole("button", { name: "Save changes" }) });
    await form.getByLabel("Name", { exact: true }).fill("Ravi Kumar");
    await form.locator("select[name=bedId] option", { hasText: "Bed B" }).waitFor({ state: "attached" });
    await form.getByRole("button", { name: "Save changes" }).click();
    await seen(p.getByText("Reservation changed"));
    check("B: a change is saved", (await rows("bed_reservations", { id: rv.id }))[0].person_name === "Ravi Kumar");
    await p.goto(`${O}/residents/new`);
    check("B: a reserved bed is not offered when adding someone else", (await optionFor(p, "B").count()) === 0 && (await optionFor(p, "F").count()) === 1);
    await p.goto(`${O}/buildings/${building}`);
    check("B: the building page marks the bed as reserved", await seen(p.getByText(/^Reserved /)));
    await p.goto(`${O}/reservations`);
    await p.getByRole("link", { name: /Arrived: add as resident/ }).click();
    await p.waitForURL(/reservation=/);
    check("B: the form is filled in from the reservation", (await p.getByLabel("Full name").inputValue()) === "Ravi Kumar");
    await p.getByRole("button", { name: "Add resident" }).click();
    await p.waitForURL(/\/residents\/[0-9a-f-]{36}/);
    const done = (await rows("bed_reservations", { id: rv.id }))[0];
    const pay = await rows("payments", { resident_id: done.resident_id });
    check("B: on arrival they get the bed and the token becomes their payment", done.status === "converted" && done.token_state === "applied" && Number(pay[0]?.amount) === 2000
      && (await rows("stays", { resident_id: done.resident_id }))[0]?.bed_id === bed("B"));
  }

  async function stayLonger() {
    const [me, p] = await Promise.all([open(resUser, phone), open(owner, wide)]);
    await p.goto(`${O}/residents`);
    check("C: the residents page lists a stay that is about to end", await seen(p.getByText(/Stay ends/)));
    await me.goto(`${APP}/me/requests`);
    await me.getByLabel(/^Stay until/).fill(day(200));
    await me.locator("select[name=sameBed]").selectOption("no");
    await me.getByLabel(/^Which room or bed/).fill("Near the window");
    await me.locator("form", { has: me.locator("select[name=sameBed]") }).getByRole("button", { name: "Send request" }).click();
    check("C: a resident can ask to stay longer", await seen(me.getByRole("button", { name: "Withdraw request" })));
    await p.goto(`${O}/requests`);
    check("C: the owner sees the request", await seen(p.getByText(/Near the window/)));
    await p.getByRole("link", { name: "Review" }).click();
    await p.waitForURL(/#stay/);
    const form = p.locator("form", { has: p.getByRole("button", { name: "Approve and extend" }) });
    check("C: the approval form is filled in from the request", (await form.locator("input[name=until]").inputValue()) === day(200) && await form.getByLabel("Another bed").isChecked());
    await form.locator("input[name=moveOn]").fill(day(12));
    await form.locator("select[name=bedId] option", { hasText: "Bed E" }).waitFor({ state: "attached" });
    await form.locator("select[name=bedId]").selectOption(bed("E"));
    await form.getByRole("button", { name: "Approve and extend" }).click();
    check("C: the planned move is shown", await seen(p.getByText(/^Moves to Room 101 · Bed E/)));
    const [r, mv, st] = await Promise.all([rows("residents", { id: cara }), rows("bed_reservations", { resident_id: cara }), rows("stays", { resident_id: cara })]);
    check("C: the database has the new end date, the held bed, and they still sleep in the old bed", r[0].stay_until === day(200) && mv[0]?.kind === "move" && mv[0].bed_id === bed("E") && mv[0].from_date === day(12) && st.length === 1 && st[0].bed_id === bed("C"));
    await me.reload();
    check("C: the resident sees it approved, with the move", await seen(me.getByText("Approved")) && await seen(me.getByText(/You move to Room 101 · Bed E/)));
    await p.getByRole("button", { name: "Move now" }).click();
    await p.getByRole("dialog").getByRole("button", { name: "Move now", exact: true }).click();
    await p.getByText(/^Moves to Room 101/).waitFor({ state: "detached" });
    check("C: \"move now\" moves them today", (await rows("stays", { resident_id: cara })).find((s) => s.end_date === null)?.bed_id === bed("E"));
  }

  const results = await Promise.allSettled([only.includes("A") && addWithMoney(), only.includes("B") && reserveAndArrive(), only.includes("C") && stayLonger()]);
  results.forEach((r, i) => { if (r.status === "rejected") check(`${"ABC"[i]}: ran to the end`, false, String(r.reason?.message).slice(0, 400)); });
  if (results.some((r) => r.status === "rejected")) for (const p of pages) console.log("   on", p.url(), "alerts:", await p.locator("[role=alert]").allInnerTexts().catch(() => []));
  await browser.close();
  await finish();
} catch (e) {
  await browser?.close().catch(() => {});
  await finish(e);
}
