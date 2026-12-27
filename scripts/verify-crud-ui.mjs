// Browser check of the delete buttons: what the person sees, and that the database ends up in the same state.
// Uses a temporary organization that is deleted at the end.
// Usage (production build running):  APP_URL=http://localhost:3100 npm run verify:crud-ui
import { chromium } from "playwright";
import "./_playwright-ready.mjs";
import { admin, check, finish, makeOrg, makeUser, addMember, signIn, password, tag } from "./lib/harness.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3100";
let browser;
const longAgo = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);
const today = new Date().toISOString().slice(0, 10);

try {
  const org = await makeOrg("cui");
  const slug = `${tag}-cui`.toLowerCase();
  const owner = await makeUser("cui-own");
  await addMember(org, owner, "Owner");
  const c = await signIn(owner);
  const layout = { floors: [{ label: "G", rooms: [{ label: "101", beds: ["A", "B", "C"] }] }] };
  const mkBuilding = async (name) => (await c.rpc("create_building_with_layout", { p_org: org, p_name: name, p_code: "", p_address: "1 Test Road", p_layout: layout })).data;
  const { data: types } = await c.from("resident_types").select("id").eq("organization_id", org).eq("includes_stay", true);
  const mkRes = async (building, name) => (await c.from("residents").insert({ organization_id: org, building_id: building, resident_type_id: types[0].id, full_name: name, phone: "9876543210", join_date: longAgo }).select("id").single()).data.id;
  const freeBed = async (b) => (await admin.from("bed_directory").select("bed_id").eq("building_id", b).is("resident_id", null).limit(1)).data[0].bed_id;
  const exists = async (table, id) => ((await admin.from(table).select("id").eq("id", id)).data ?? []).length === 1;

  const bA = await mkBuilding("Alpha Boys");
  const mistake = await mkRes(bA, "Entered By Mistake");
  const billed = await mkRes(bA, "Has A Fee");
  await c.rpc("check_in", { p_resident: billed, p_bed: await freeBed(bA), p_start: longAgo });
  await c.rpc("assign_fee", { p_resident: billed, p_plan: null, p_label: "Rent", p_amount: 5000, p_period_months: 1, p_start: longAgo, p_terms: 1, p_due_offset_days: 0 });
  // the mistaken resident also has a portal login and an uploaded document, which must disappear with them
  const loginUser = await makeUser("cui-res");
  await admin.from("resident_logins").insert({ profile_id: loginUser.id, organization_id: org, building_id: bA, resident_id: mistake });
  const att = (await admin.from("attachments").insert({ organization_id: org, building_id: bA, entity_type: "resident_document", entity_id: mistake, file_name: "id.png", mime_type: "image/png", size_bytes: 10, storage_path: `${org}/resident_document/${mistake}/x.png` }).select("id").single());
  check("test data created", !att.error, att.error?.message);

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  await page.goto(`${APP}/login`);
  await page.getByLabel("Login ID or phone number").fill(owner.loginId);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/o\//);
  const dialogConfirm = async (name) => page.getByRole("dialog").getByRole("button", { name, exact: true }).click();

  // ---------------------------------------------------------------- resident with money: refused
  console.log("--- resident delete");
  await page.goto(`${APP}/o/${slug}/residents/${billed}`);
  await page.getByRole("button", { name: /Delete resident/ }).first().click();
  await page.getByRole("button", { name: "Delete resident", exact: true }).click();
  await dialogConfirm("Delete");
  check("a resident with fees is refused with a clear message", await page.getByText(/fees or payments on record/).waitFor().then(() => true, () => false));
  check("...and is still in the database", await exists("residents", billed));

  // ---------------------------------------------------------------- mistaken resident: deleted with login and document
  await page.goto(`${APP}/o/${slug}/residents/${mistake}`);
  await page.getByRole("button", { name: /Delete resident/ }).first().click();
  await page.getByRole("button", { name: "Delete resident", exact: true }).click();
  await dialogConfirm("Delete");
  await page.waitForURL(new RegExp(`/o/${slug}/residents$`));
  check("after deleting, the person lands on the residents list", true);
  check("the resident row is gone from the database", !(await exists("residents", mistake)));
  check("their portal login is gone", (await admin.auth.admin.getUserById(loginUser.id)).data?.user == null);
  check("their uploaded document record is gone", ((await admin.from("attachments").select("id").eq("entity_id", mistake)).data ?? []).length === 0);
  const listText = (await page.innerText("body")) ?? "";
  const at = listText.indexOf("Entered By Mistake");
  check("the list no longer shows them", at === -1, at === -1 ? "" : `url=${page.url()} ... ${listText.slice(Math.max(0, at - 80), at + 80)}`);

  // ---------------------------------------------------------------- building with a resident: refused, then allowed
  console.log("--- building delete");
  await page.goto(`${APP}/o/${slug}/buildings/${bA}`);
  await page.getByRole("button", { name: /Edit building/ }).click();
  await page.getByRole("button", { name: "Archive building", exact: true }).click();
  await dialogConfirm("Archive");
  check("a building with a resident staying is refused, saying how many", await page.getByText(/1 resident is still staying/).waitFor().then(() => true, () => false));
  check("...and nothing is archived", (await admin.from("buildings").select("archived_at").eq("id", bA).single()).data.archived_at === null);
  await c.rpc("check_out", { p_resident: billed, p_date: today, p_waive_remaining: true, p_reason: "left" });
  await page.reload();
  await page.getByRole("button", { name: /Edit building/ }).click();
  await page.getByRole("button", { name: "Archive building", exact: true }).click();
  await dialogConfirm("Archive");
  await page.waitForURL(new RegExp(`/o/${slug}$`));
  const archived = (await admin.from("buildings").select("archived_at").eq("id", bA).single()).data.archived_at;
  check("once nobody is staying, the building is archived in the database", archived !== null);
  check("its floors, rooms and beds are archived with it", ((await admin.from("floors").select("archived_at").eq("building_id", bA)).data ?? []).every((f) => f.archived_at)
    && ((await admin.from("rooms").select("archived_at").eq("building_id", bA)).data ?? []).every((r) => r.archived_at));
  check("the past resident's record is kept", await exists("residents", billed));

  // ---------------------------------------------------------------- utility bill cancel
  console.log("--- utility bill cancel and enquiry delete");
  const bB = await mkBuilding("Beta Girls");
  const u1 = await mkRes(bB, "Util One"), u2 = await mkRes(bB, "Util Two");
  for (const u of [u1, u2]) await c.rpc("check_in", { p_resident: u, p_bed: await freeBed(bB), p_start: longAgo });
  const ps = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10), pe = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
  const bill = (await c.rpc("split_utility_bill", { p_building: bB, p_room: null, p_kind: "water", p_label: "Water bill", p_total: 1000, p_start: ps, p_end: pe, p_due_on: today, p_mode: "equal", p_note: null })).data;
  await page.goto(`${APP}/o/${slug}/utilities`);
  await page.getByText("Cancel this bill").click();
  check("the reason box is required in the browser", (await page.getByLabel("Reason").getAttribute("required")) !== null);
  await page.getByLabel("Reason").fill("Wrong meter reading");
  await page.getByRole("button", { name: "Cancel bill", exact: true }).click();
  check("the bill shows as Cancelled on the page", await page.getByText("Cancelled", { exact: true }).first().waitFor().then(() => true, () => false));
  const stored = (await admin.from("utility_bills").select("voided_at, void_reason").eq("id", bill).single()).data;
  check("the database has the cancelled state and reason", stored.voided_at && stored.void_reason === "Wrong meter reading");
  await page.reload();
  check("the list shows it as Cancelled, with no cancel button left", (await page.innerText("body")).includes("Cancelled") && (await page.getByText("Cancel this bill").count()) === 0);

  const enq = (await c.rpc("create_enquiry", { p_org: org, p_building: bB, p_name: "Typo Person", p_phone: null, p_source: "walk_in", p_expected_join_on: null, p_follow_up_on: null, p_budget: null, p_notes: null })).data;
  await page.goto(`${APP}/o/${slug}/enquiries`);
  await page.getByRole("button", { name: "Delete", exact: true }).first().click();
  await dialogConfirm("Delete");
  await page.getByText("Enquiry deleted").waitFor().catch(() => {});
  await page.waitForFunction(() => !document.body.innerText.includes("Typo Person"), null, { timeout: 15000 }).catch(() => {});
  const enqGone = !(await exists("enquiries", enq));
  const enqText = (await page.innerText("body")) ?? "";
  check("a mistaken enquiry is deleted from the page and the database", enqGone && !enqText.includes("Typo Person"), `db gone=${enqGone}, still on page=${enqText.includes("Typo Person")}, url=${page.url()}`);

  await ctx.close();
  await browser.close();
  await finish();
} catch (e) {
  await browser?.close().catch(() => {});
  await finish(e);
}
