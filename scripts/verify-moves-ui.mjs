// Browser check of moving a resident and changing a fee, on a computer and a phone width.
// Uses a temporary organization that is deleted at the end.
// Usage (production build running):  APP_URL=http://localhost:3100 npm run verify:moves-ui
import { chromium } from "playwright";
import "./_playwright-ready.mjs";
import { admin, check, finish, makeOrg, makeUser, addMember, signIn, password, tag } from "./lib/harness.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3100";
// Each run signs in from its own test address (2001:db8:: is reserved for examples), so repeated runs cannot trip the
// real "30 wrong passwords per address" lock and block sign-in on this computer.
const extraHTTPHeaders = { "x-forwarded-for": `2001:db8::${Math.floor(Math.random() * 0xffff).toString(16)}:${Math.floor(Math.random() * 0xffff).toString(16)}` };
const SHOTS = process.env.SHOTS;   // a folder for screenshots, if wanted
const add = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
let browser;

try {
  const org = await makeOrg("mvui");
  const slug = `${tag}-mvui`.toLowerCase();
  const owner = await makeUser("mvui-own");
  const mgr = await makeUser("mvui-mgr");
  await addMember(org, owner, "Owner");
  const member = await addMember(org, mgr, "Manager");
  const c = await signIn(owner);
  const layout = { floors: [{ label: "G", rooms: [{ label: "101", beds: ["A", "B"] }, { label: "AC1", beds: ["A", "B"] }] }] };
  const mk = async (name) => (await c.rpc("create_building_with_layout", { p_org: org, p_name: name, p_code: "", p_address: "", p_layout: layout })).data;
  const north = await mk("North House"), south = await mk("South House");
  await c.rpc("set_member_buildings", { p_member: member, p_buildings: [south] });
  const { data: types } = await c.from("resident_types").select("id").eq("organization_id", org).eq("includes_stay", true);
  const bed = async (b, room, l) => (await admin.from("bed_directory").select("bed_id").eq("building_id", b).eq("room_label", room).eq("bed_label", l).single()).data.bed_id;
  const person = async (name, bedId) => {
    const r = await c.rpc("add_resident_full", { p_building: north, p_resident: { resident_type_id: types[0].id, full_name: name, phone: "9876543210", join_date: add(today, -10) }, p_bed: bedId,
      p_fee: { label: "Rent", amount: 6000, terms: 1, cycle: "every", cycle_unit: "month", cycle_every: 1 }, p_deposit: null,
      p_payment: { amount: 6000, method: "cash", paid_on: add(today, -10), idempotency: crypto.randomUUID() } });
    if (r.error) throw new Error(r.error.message);
    return r.data;
  };
  const asha = await person("Asha Mover", await bed(north, "101", "A"));
  const bina = await person("Bina Neighbour", await bed(north, "101", "B"));
  const request = await admin.from("resident_bed_change_requests").insert({ organization_id: org, building_id: north, resident_id: asha, preferred_room: "AC room", reason: "Too hot" });
  check("test data created", !request.error, request.error?.message);

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const open = async (user, width) => {
    const page = await (await browser.newContext({ extraHTTPHeaders, viewport: { width, height: 900 } })).newPage();
    page.setDefaultTimeout(30000);
    page.on("pageerror", (e) => check("no error in the page", false, e.message));
    await page.goto(`${APP}/login`);
    await page.getByLabel("Login ID or phone number").fill(user.loginId);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/o\//);
    return page;
  };
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
  const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const seen = (loc) => loc.first().waitFor().then(() => true, () => false);
  const bedOf = async (id) => (await admin.from("stays").select("bed_id").eq("resident_id", id).is("end_date", null).single()).data?.bed_id;

  const page = await open(owner, 1280);
  console.log("--- from the request to an AC room, dearer from today");
  await page.goto(`${APP}/o/${slug}/requests`);
  await page.getByRole("link", { name: "Move them" }).click();
  await page.waitForURL(new RegExp(`/residents/${asha}`));
  await page.getByRole("button", { name: "Move to another room or building" }).click();
  const newBed = page.getByLabel("New bed");
  await newBed.locator("option", { hasText: "Room AC1 · Bed A" }).waitFor({ state: "attached" });
  await newBed.selectOption({ value: await bed(north, "AC1", "A") });
  const rent = page.getByLabel(/^Rent \(now/).first();
  await rent.selectOption("amount");
  await page.getByRole("textbox", { name: "New amount" }).fill("9000");
  await page.getByLabel("Change starts").selectOption("now");
  check("the preview shows the new rent and the difference", await seen(page.getByText(/6,000.*→.*9,000/)) && await seen(page.getByText(/Extra for the remaining days/)));
  await shot(page, "move-form");
  check("nothing is saved by the preview", (await bedOf(asha)) === (await bed(north, "101", "A")));
  await page.getByRole("button", { name: "Move", exact: true }).click();
  check("saved, with the result in words", await seen(page.getByText(/^Moved\. Rent: /)));
  check("the database has the new bed", (await bedOf(asha)) === (await bed(north, "AC1", "A")));
  check("the request is closed", (await admin.from("resident_bed_change_requests").select("status").eq("resident_id", asha).single()).data.status === "approved");
  check("the history shows the move", await seen(page.getByText(/Room 101 · Bed A → Room AC1 · Bed A/)));

  console.log("--- change a fee without moving");
  await page.getByRole("button", { name: "Change a fee" }).click();
  await page.getByRole("textbox", { name: "New amount" }).last().fill("8500");
  await page.getByRole("button", { name: "Save change" }).click();
  check("the fee change is saved and explained", await seen(page.getByText(/^Rent: .*9,000.*→.*8,500/)));

  const live = (await admin.from("due_balances").select("period_start, period_end, amount, adjustment").eq("resident_id", asha)).data.filter((d) => d.period_end && Number(d.amount) + Number(d.adjustment) > 0);
  check("each month is billed once", new Set(live.map((d) => d.period_start)).size === live.length && live.length === 2, JSON.stringify(live));
  check("a replaced bill is shown as cancelled, not paid", await seen(page.getByText("Cancelled", { exact: true }).filter({ visible: true })));

  console.log("--- to the other building");
  const phone = await open(owner, 390);
  await phone.goto(`${APP}/o/${slug}/residents/${asha}`);
  await phone.getByRole("button", { name: "Move to another room or building" }).click();
  await phone.getByRole("combobox", { name: /^Building/ }).selectOption({ label: "South House" });
  const southBed = await bed(south, "101", "A");
  await phone.getByLabel("New bed").locator(`option[value="${southBed}"]`).waitFor({ state: "attached" });
  await phone.getByLabel("New bed").selectOption(southBed);
  await shot(phone, "move-phone");
  check("the form fits a phone", await fits(phone));
  await phone.getByRole("button", { name: "Move", exact: true }).click();
  check("moved to the other building", await seen(phone.getByText(/^Moved\. Rent stays/)));
  check("old bills say which building they belong to", await seen(phone.getByText("· North House")));

  console.log("--- the manager of only the new building");
  const m = await open(mgr, 1280);
  await m.goto(`${APP}/o/${slug}/residents/${asha}`);
  check("sees the whole history: old payment and old bed", await seen(m.getByText("R-000001")) && await seen(m.getByText(/Another building · Room 101/)));
  check("cannot open the other building's receipt from here", (await m.getByRole("link", { name: "R-000001" }).count()) === 0);
  await shot(m, "manager");

  console.log("--- swap and plan");
  const cara = await person("Cara Third", await bed(north, "AC1", "B"));
  await page.goto(`${APP}/o/${slug}/residents/${bina}`);
  await page.getByRole("button", { name: "Swap beds" }).first().click();
  await page.getByLabel("Swap with").selectOption(cara);
  await page.getByRole("button", { name: "Swap beds", exact: true }).last().click();
  check("two residents swap beds", await seen(page.getByText(/Beds swapped/)) && (await bedOf(bina)) === (await bed(north, "AC1", "B")));
  await page.getByRole("button", { name: "Move to another room or building" }).click();
  await page.getByLabel("Move date").fill(add(today, 7));
  const later = await bed(north, "101", "A");
  await page.getByLabel("New bed").locator(`option[value="${later}"]`).waitFor({ state: "attached" });
  await page.getByLabel("New bed").selectOption(later);
  await page.getByRole("button", { name: "Plan move" }).click();
  check("a move can be planned", await seen(page.getByText(/^The move is planned for/)));
  check("the planned move is shown with a way to cancel it", await seen(page.getByText(/Moves to Room 101 · Bed A/)));
  check("the page fits the screen", await fits(page));
  await browser.close();
  await finish();
} catch (e) { await browser?.close(); await finish(e); }
