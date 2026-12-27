// Browser check of the building page: floors, rooms and beds are edited in a panel and nothing on the page moves.
// Uses a temporary organization that is deleted at the end.
// Usage (production build running):  APP_URL=http://localhost:3100 npm run verify:building-ui
import { chromium } from "playwright";
import "./_playwright-ready.mjs";
import { admin, check, finish, makeOrg, makeUser, addMember, signIn, password, tag } from "./lib/harness.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3100";
const hex = () => Math.floor(Math.random() * 0xffff).toString(16);
const extraHTTPHeaders = { "x-forwarded-for": `2001:db8::${hex()}:${hex()}` }; // its own test address, see verify-moves-ui
const SHOTS = process.env.SHOTS;
const today = new Date().toISOString().slice(0, 10);
let browser;

try {
  const org = await makeOrg("bui");
  const slug = `${tag}-bui`.toLowerCase();
  const owner = await makeUser("bui-own");
  await addMember(org, owner, "Owner");
  const c = await signIn(owner);
  const layout = { floors: [
    { label: "Ground floor", rooms: [{ label: "101", beds: ["1", "2", "3", "4"] }, { label: "102", beds: ["A", "B"] }, { label: "103", beds: [] }] },
    { label: "1st floor", rooms: [] },
  ] };
  const building = (await c.rpc("create_building_with_layout", { p_org: org, p_name: "Tile House", p_code: "", p_address: "", p_layout: layout })).data;
  const beds = async (room) => (await admin.from("bed_directory").select("bed_id, bed_label, bed_status").eq("building_id", building).eq("room_label", room).order("bed_label")).data;
  const { data: types } = await c.from("resident_types").select("id").eq("organization_id", org).eq("includes_stay", true);
  const [b1, , b3, b4] = await beds("101");
  const [bA] = await beds("102");
  const krishna = (await c.from("residents").insert({ organization_id: org, building_id: building, resident_type_id: types[0].id, full_name: "Krishna With A Very Long Family Name", phone: "9876543210", join_date: today }).select("id").single()).data.id;
  const stay = await c.rpc("check_in", { p_resident: krishna, p_bed: b1.bed_id, p_start: today });
  await admin.from("beds").update({ status: "blocked" }).eq("id", b4.bed_id);
  const from = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10);
  const held = await admin.from("bed_reservations").insert({ organization_id: org, building_id: building, bed_id: bA.bed_id, person_name: "Ravi", phone: "9876543211", from_date: from, hold_until: from });
  check("test data created", !stay.error && !held.error, stay.error?.message ?? held.error?.message);

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await (await browser.newContext({ extraHTTPHeaders, viewport: { width: 1280, height: 900 } })).newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", (e) => check("no error in the page", false, e.message));
  await page.goto(`${APP}/login`);
  await page.getByLabel("Login ID or phone number").fill(owner.loginId);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/o\//);
  await page.goto(`${APP}/o/${slug}/buildings/${building}`);

  const seen = (loc) => loc.first().waitFor().then(() => true, () => false);
  const shot = async (name) => { if (SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${SHOTS}/b-${name}.png`, fullPage: false }); } };
  const room = (label) => page.getByRole("region", { name: `Room ${label}`, exact: true });
  const tiles = (label) => room(label).locator("li > button");
  const places = async () => JSON.stringify(await tiles("101").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y + window.scrollY, r.width, r.height].map(Math.round); })));
  const panel = page.locator("dialog.sheet");
  const save = () => panel.getByRole("button", { name: "Save", exact: true }).click();
  const closed = () => panel.waitFor({ state: "hidden" });

  for (const [width, height] of [[1280, 900], [390, 844], [320, 640]]) {
    console.log(`--- ${width} wide`);
    await page.setViewportSize({ width, height });
    await tiles("101").first().scrollIntoViewIfNeeded();
    const before = await places();
    const sizes = new Set(JSON.parse(before).map(([, , w, h]) => `${w}x${h}`));
    check("all tiles, Add bed included, are the same size", sizes.size === 1, [...sizes].join(" "));
    await shot(`page-${width}`);
    await tiles("101").nth(1).click();
    await panel.waitFor();
    await page.waitForTimeout(300);
    check("opening a bed does not move any tile", (await places()) === before);
    const box = await panel.boundingBox();
    check("the panel is inside the screen", box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height + 1, JSON.stringify(box));
    const [s, r] = await Promise.all([panel.getByRole("button", { name: "Save", exact: true }).boundingBox(), panel.getByRole("button", { name: "Remove bed" }).boundingBox()]);
    check("Save and Remove bed are side by side", Math.abs(s.y - r.y) < 4 && r.x > s.x + s.width);
    await shot(`bed-${width}`);
    await panel.getByRole("button", { name: "Close" }).click();
    await closed();
    check("the page fits the screen", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  }
  await page.setViewportSize({ width: 390, height: 844 });

  console.log("--- closing");
  await tiles("101").nth(1).click();
  await panel.getByLabel("Bed name").fill("Not saved");
  await page.keyboard.press("Escape");
  await closed();
  check("Escape closes without saving", (await beds("101")).some((b) => b.bed_label === "2"));
  await tiles("101").nth(1).click();
  await page.mouse.click(20, 20);
  await closed();
  check("tapping outside closes it, and the page can scroll again", (await page.evaluate(() => document.body.style.overflow)) !== "hidden");

  console.log("--- bed");
  await tiles("101").nth(1).click();
  await panel.getByLabel("Bed name").fill("3");
  await save();
  check("a name already used is refused in the panel, keeping what was typed", await seen(panel.getByRole("alert")) && (await panel.getByLabel("Bed name").inputValue()) === "3");
  await panel.getByLabel("Bed name").fill("2");
  await panel.getByLabel("Status").selectOption("maintenance");
  await save();
  await closed();
  check("saved: a short message and the new state on the tile", await seen(page.getByText("Bed saved")) && await seen(room("101").getByRole("button", { name: "Bed 2, Maintenance" })));
  check("blocked, reserved and occupied tiles say so", await seen(room("101").getByRole("button", { name: "Bed 4, Blocked" })) && await seen(room("102").getByText(/^Reserved /)) && await seen(room("101").getByRole("button", { name: /^Bed 1, Krishna/ })));
  await shot("states-390");
  await tiles("101").first().click();
  check("an occupied bed links to the resident", (await panel.getByRole("link", { name: "View resident" }).getAttribute("href")) === `/o/${slug}/residents/${krishna}`);
  check("...and cannot be removed or blocked", (await panel.getByRole("button", { name: "Remove bed" }).count()) === 0 && await panel.getByLabel("Status").isDisabled());
  await shot("occupied-390");
  await panel.getByLabel("Bed name").fill("1W");
  await save();
  await closed();
  check("...but can be renamed", await seen(room("101").getByRole("button", { name: /^Bed 1W, / })));
  await tiles("101").first().click();
  await panel.getByLabel("Bed name").fill("1");
  await save();
  await closed();
  await seen(room("101").getByRole("button", { name: /^Bed 1, / }));

  await tiles("101").nth(2).click();
  await panel.getByRole("button", { name: "Remove bed" }).click();
  const confirm = page.getByRole("dialog", { name: "Remove bed", exact: true });
  await confirm.waitFor();
  await shot("confirm-390");
  await page.keyboard.press("Escape");
  await confirm.waitFor({ state: "hidden" });
  check("Escape in the question keeps the bed and the panel", await panel.isVisible() && (await beds("101")).length === 4);
  await panel.getByRole("button", { name: "Remove bed" }).click();
  await confirm.getByRole("button", { name: "Remove", exact: true }).click();
  await closed();
  check("removed after confirming", await seen(page.getByText("Bed removed")) && !(await beds("101")).some((b) => b.bed_id === b3.bed_id));

  console.log("--- add beds");
  for (const label of ["101", "102", "103"]) {
    await room(label).getByRole("button", { name: `Add bed to room ${label}` }).click();
    await page.getByText(`Bed added to room ${label}`).waitFor();
  }
  const names = async (label) => (await beds(label)).map((b) => b.bed_label).join();
  check("new beds follow the room's names", (await names("101")) === "1,2,3,4" && (await names("102")) === "A,B,C" && (await names("103")) === "A", `${await names("101")} | ${await names("102")} | ${await names("103")}`);

  console.log("--- room, floor, areas");
  await page.getByRole("button", { name: "Edit room 101" }).click();
  check("a room with beds explains why it cannot be archived", await seen(panel.getByText(/remove its beds first/)) && (await panel.getByRole("button", { name: "Archive room" }).count()) === 0);
  await shot("room-390");
  await panel.getByLabel("Room name").fill("101X");
  const choice = (name) => panel.getByLabel("Type").locator("option", { hasText: name });
  check("types too small for 4 beds cannot be chosen, with the reason", await choice("Double sharing").isDisabled() && await choice("Triple sharing").isDisabled() && await choice("Four sharing").isEnabled() && await seen(panel.getByText(/has 4 beds/)));
  await panel.getByLabel("Type").selectOption({ label: "Four sharing" });
  await save();
  await closed();
  check("room renamed", await seen(room("101X")));
  check("a full room offers no Add bed", await room("101X").getByRole("button", { name: /^Add bed/ }).waitFor({ state: "detached" }).then(() => true, () => false));
  await page.getByRole("button", { name: "Add rooms" }).first().click();
  await panel.getByLabel("Type").selectOption({ label: "Double sharing" });
  const each = panel.getByLabel("Beds in each");
  check("choosing double sharing fills in 2 beds, 2 at most", (await each.inputValue()) === "2" && (await each.getAttribute("max")) === "2");
  await each.fill("3");
  await panel.getByRole("button", { name: "Add rooms" }).click();
  check("3 beds are not accepted for double sharing", !(await each.evaluate((e) => e.validity.valid)) && await panel.isVisible());
  await shot("rooms-390");
  await each.fill("2");
  await panel.getByRole("button", { name: "Add rooms" }).click();
  await closed();
  check("the new double sharing room is full with 2 beds", await seen(room("104").getByText("Double sharing")) && (await tiles("104").count()) === 2);
  await page.getByRole("button", { name: "Edit 1st floor" }).click();
  await panel.getByLabel("Floor name").fill("Top floor");
  await save();
  await closed();
  await page.getByRole("button", { name: "Edit Top floor" }).click();
  await panel.getByRole("button", { name: "Archive floor" }).click();
  await page.getByRole("dialog", { name: "Archive floor", exact: true }).getByRole("button", { name: "Archive", exact: true }).click();
  await closed();
  check("floor renamed, then archived", await page.getByRole("button", { name: "Edit Top floor" }).waitFor({ state: "detached" }).then(() => true, () => false));
  await page.getByRole("button", { name: "Add floor" }).click();
  await panel.getByLabel("Floor name").fill("Terrace");
  await panel.getByRole("button", { name: "Add floor" }).click();
  await closed();
  check("floor added", await seen(page.getByRole("button", { name: "Edit Terrace" })));
  await page.getByRole("button", { name: "Add area" }).first().click();
  await panel.getByRole("textbox", { name: "Name" }).fill("Washroom 1");
  await panel.getByRole("button", { name: "Add area" }).click();
  await closed();
  await page.getByRole("button", { name: /^Washroom 1/ }).click();
  await panel.getByRole("button", { name: "Remove area" }).click();
  await page.getByRole("dialog", { name: "Remove area", exact: true }).getByRole("button", { name: "Remove", exact: true }).click();
  await closed();
  check("area added, then removed", await page.getByRole("button", { name: /^Washroom 1/ }).waitFor({ state: "detached" }).then(() => true, () => false));
  const wizard = await page.context().newPage();
  wizard.setDefaultTimeout(20000);
  await wizard.goto(`${APP}/o/${slug}/buildings/new`);
  await wizard.getByRole("button", { name: "Add floor" }).click();
  await wizard.getByRole("button", { name: "Add room", exact: true }).click();
  await wizard.getByLabel("Number of beds").fill("5");
  await wizard.getByLabel("Room type").selectOption({ label: "Triple sharing" });
  const count = wizard.getByLabel("Number of beds");
  const filled = await count.inputValue();
  await count.fill("4");
  check("the new building form follows the type too", filled === "3" && (await count.inputValue()) === "3", `${filled} ${await count.inputValue()}`);
  await wizard.close();
  const floor = page.getByRole("button", { name: /^Ground floor/ });
  await floor.click();
  check("a floor folds away and keeps its numbers", !(await room("102").isVisible()) && /4 rooms · \d+ beds · 1 occupied/.test(await floor.innerText()), await floor.innerText());
} catch (e) {
  check("the run finished", false, e.message);
} finally {
  await browser?.close();
  await finish();
}
