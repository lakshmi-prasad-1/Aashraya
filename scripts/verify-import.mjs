// Phase 7 check: bulk resident import (database rules + browser flow).
// Usage: APP_URL=http://localhost:3100 node --env-file=.env.local scripts/verify-import.mjs
import { chromium } from "playwright";
import "./_playwright-ready.mjs";
import { admin, check, finish, makeOrg, makeUser, addMember, signIn, password, tag } from "./lib/harness.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3100";
let browser;

try {
  const org = await makeOrg("imp");
  const slug = `${tag}-imp`.toLowerCase();
  const org2 = await makeOrg("imp2");
  const [owner, mgrOther, staffU, owner2] = await Promise.all([makeUser("imp-own"), makeUser("imp-mgr"), makeUser("imp-staff"), makeUser("imp-own2")]);
  await addMember(org, owner, "Owner");
  const mgrMember = await addMember(org, mgrOther, "Manager");
  const staffMember = await addMember(org, staffU, "Staff");
  await addMember(org2, owner2, "Owner");
  const [cOwner, cMgr, cStaff, cOwner2] = await Promise.all([signIn(owner), signIn(mgrOther), signIn(staffU), signIn(owner2)]);

  const layout = { floors: [{ label: "G", rooms: [{ label: "101", beds: ["A", "B"] }, { label: "102", beds: ["A", "B"] }] }] };
  const bA = (await cOwner.rpc("create_building_with_layout", { p_org: org, p_name: "Alpha", p_code: "", p_address: "", p_layout: layout })).data;
  const bB = (await cOwner.rpc("create_building_with_layout", { p_org: org, p_name: "Bravo", p_code: "", p_address: "", p_layout: layout })).data;
  await cOwner.rpc("set_member_buildings", { p_member: mgrMember, p_buildings: [bB] });
  await cOwner.rpc("set_member_buildings", { p_member: staffMember, p_buildings: [bA] });

  const { data: types } = await cOwner.from("resident_types").select("id, name").eq("organization_id", org);
  const stayFood = types.find((t) => t.name === "Stay + Food").id;
  const { data: types2 } = await cOwner2.from("resident_types").select("id").eq("organization_id", org2);
  const { data: beds } = await cOwner.from("bed_directory").select("bed_id, room_label, bed_label").eq("building_id", bA);
  const bed = (r, b) => beds.find((x) => x.room_label === r && x.bed_label === b).bed_id;
  const row = (name, extra = {}) => ({ full_name: name, phone: "9000000000", alt_phone: "", guardian_name: "", guardian_phone: "", address: "", notes: "", join_date: "2026-01-05", resident_type_id: stayFood, bed_id: "", ...extra });
  const count = async () => (await admin.from("residents").select("id", { count: "exact", head: true }).eq("organization_id", org)).count;

  // ---- success path -------------------------------------------------------------------------------------------
  const k1 = crypto.randomUUID();
  const ok = await cOwner.rpc("import_residents", { p_building: bA, p_key: k1, p_rows: [row("One", { bed_id: bed("101", "A") }), row("Two", { bed_id: bed("101", "B") }), row("Three")] });
  check("import saves all rows and returns the count", ok.data === 3 && !ok.error, ok.error?.message);
  const { data: made } = await admin.from("residents").select("code, full_name, join_date").eq("organization_id", org).order("code");
  check("residents get sequential codes and the given join date", made.map((r) => r.code).join() === "R0001,R0002,R0003" && made[0].join_date === "2026-01-05", JSON.stringify(made));
  const { data: stays } = await admin.from("stays").select("bed_id, start_date").eq("organization_id", org);
  check("beds were assigned from the file (2 stays starting on the join date)", stays.length === 2 && stays.every((s) => s.start_date === "2026-01-05"));

  // ---- once only ----------------------------------------------------------------------------------------------
  const again = await cOwner.rpc("import_residents", { p_building: bA, p_key: k1, p_rows: [row("Dup")] });
  check("the same file cannot be imported twice", again.error?.code === "23505" && /already imported/i.test(again.error.message), again.error?.message);
  check("...and nothing extra was created", (await count()) === 3);
  const k2 = crypto.randomUUID();
  const race = await Promise.all([1, 2, 3].map(() => cOwner.rpc("import_residents", { p_building: bA, p_key: k2, p_rows: [row("Racer")] })));
  check("three simultaneous submits of one file: exactly one wins", race.filter((r) => !r.error).length === 1 && (await count()) === 4, race.map((r) => r.error?.code ?? "ok").join());

  // ---- all or nothing -----------------------------------------------------------------------------------------
  const before = await count();
  const bad = await cOwner.rpc("import_residents", { p_building: bA, p_key: crypto.randomUUID(), p_rows: [row("A1"), row("A2"), row("A3", { bed_id: bed("101", "A") })] });
  check("a failing row stops the whole import and names the row", !!bad.error && /^Row 3:/.test(bad.error.message), bad.error?.message);
  check("...and none of the earlier rows were saved", (await count()) === before);
  const foreignType = await cOwner.rpc("import_residents", { p_building: bA, p_key: crypto.randomUUID(), p_rows: [row("X", { resident_type_id: types2[0].id })] });
  check("a resident type from another organization is refused", !!foreignType.error && (await count()) === before, foreignType.error?.code);
  const twoSameBed = await cOwner.rpc("import_residents", { p_building: bA, p_key: crypto.randomUUID(), p_rows: [row("P", { bed_id: bed("102", "A") }), row("Q", { bed_id: bed("102", "A") })] });
  check("two people in the same bed in one file are refused, nothing saved", !!twoSameBed.error && (await count()) === before, twoSameBed.error?.code);
  const bBed = (await cOwner.from("bed_directory").select("bed_id").eq("building_id", bB).limit(1)).data[0].bed_id;
  const wrongBldg = await cOwner.rpc("import_residents", { p_building: bA, p_key: crypto.randomUUID(), p_rows: [row("W", { bed_id: bBed })] });
  check("a bed from another building is refused", !!wrongBldg.error && (await count()) === before, wrongBldg.error?.message);

  // ---- limits and permissions ----------------------------------------------------------------------------------
  const empty = await cOwner.rpc("import_residents", { p_building: bA, p_key: crypto.randomUUID(), p_rows: [] });
  check("an empty import is refused", empty.error?.code === "22023");
  const huge = await cOwner.rpc("import_residents", { p_building: bA, p_key: crypto.randomUUID(), p_rows: Array.from({ length: 501 }, (_, i) => row(`H${i}`)) });
  check("more than 500 rows is refused", huge.error?.code === "22023" && (await count()) === before);
  const asStaff = await cStaff.rpc("import_residents", { p_building: bA, p_key: crypto.randomUUID(), p_rows: [row("S")] });
  check("staff (no residents.manage) cannot import", asStaff.error?.code === "42501", asStaff.error?.code);
  const asMgr = await cMgr.rpc("import_residents", { p_building: bA, p_key: crypto.randomUUID(), p_rows: [row("M")] });
  check("a manager of another building cannot import here", asMgr.error?.code === "42501", asMgr.error?.code);
  const asOther = await cOwner2.rpc("import_residents", { p_building: bA, p_key: crypto.randomUUID(), p_rows: [row("O")] });
  check("another organization's owner cannot import", asOther.error?.code === "42501", asOther.error?.code);
  check("clients cannot write import batches directly", !!(await cMgr.from("import_batches").insert({ organization_id: org, building_id: bA, batch_key: crypto.randomUUID(), row_count: 1 })).error);

  // ---- browser -----------------------------------------------------------------------------------------------
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  const jsErrors = [];
  page.on("pageerror", (e) => jsErrors.push(e.message));
  await page.goto(`${APP}/login`);
  await page.getByLabel("Login ID or phone number").fill(owner.loginId);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/o\//);

  const tpl = await ctx.request.get(`${APP}/o/${slug}/residents/import/template`);
  check("template downloads as CSV", tpl.status() === 200 && /text\/csv/.test(tpl.headers()["content-type"]) && (await tpl.text()).includes("Name"));

  await page.goto(`${APP}/o/${slug}/residents/import`);
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
  check("mobile 390px no overflow: import page", scrollWidth <= innerWidth, `${scrollWidth}/${innerWidth}`);

  const csv = [
    "Name,Phone,Join date,Type,Room,Bed",
    "Browser Good 1,9111111101,10/02/2026,,102,A",
    "Browser Good 2,9111111102,2026-02-11,Food only,,",
    ",9111111103,,,,",
    "Browser Bad Bed,9111111104,,,101,A",
    "Browser Good 3,9111111105,,,,",
  ].join("\r\n");
  const file = { name: "residents.csv", mimeType: "text/csv", buffer: Buffer.from(csv) };
  await page.locator('select[name="buildingId"]').selectOption(bA);
  await page.locator('select[name="defaultTypeId"]').selectOption({ label: "Stay + Food" });
  await page.locator('input[name="file"]').setInputFiles(file);

  check("Import is disabled before the file is checked", await page.getByRole("button", { name: /2\. Import/ }).isDisabled());
  await page.getByRole("button", { name: "1. Check file" }).click();
  await page.getByText(/3 ready/).waitFor();
  const resultText = await page.getByLabel("Check result").innerText();
  check("check shows 3 ready and 2 with errors", /3 ready/.test(resultText) && /2 with errors/.test(resultText), resultText.slice(0, 200));
  check("errors name the row and the problem", /Name is missing/.test(resultText) && /already occupied/.test(resultText));
  check("nothing was saved by the check", !(await admin.from("residents").select("id").eq("organization_id", org).ilike("full_name", "Browser%")).data.length);

  await page.getByRole("button", { name: /2\. Import/ }).click();
  await page.getByRole("alert").getByText(/2 row\(s\) have errors/).waitFor();
  check("import refuses while errors remain unless skipping is ticked", !(await admin.from("residents").select("id").eq("organization_id", org).ilike("full_name", "Browser%")).data.length);

  await page.getByLabel("Skip rows with errors and import the rest").check();
  const importBtn = page.getByRole("button", { name: /2\. Import/ });
  await importBtn.dblclick();
  await page.getByRole("status").getByText(/Imported 3 residents \(2 rows skipped\)/).waitFor();
  const { data: imported } = await admin.from("residents").select("full_name, join_date").eq("organization_id", org).ilike("full_name", "Browser Good%").order("full_name");
  check("a double click imports each valid row exactly once", imported.length === 3, imported.map((r) => r.full_name).join());
  check("dd/mm/yyyy join date was read correctly", imported[0].join_date === "2026-02-10", imported[0].join_date);
  const { data: bedCheck } = await admin.from("bed_directory").select("resident_name").eq("building_id", bA).eq("room_label", "102").eq("bed_label", "A");
  check("the bed from the file is now occupied", bedCheck[0].resident_name === "Browser Good 1");

  await page.goto(`${APP}/o/${slug}/residents`);
  await page.getByText("Browser Good 3").waitFor();
  check("imported residents appear in the resident list", true);
  check("no JS errors", jsErrors.length === 0, jsErrors.join(" | "));
  await browser.close();
  await finish();
} catch (e) {
  if (browser) await browser.close().catch(() => {});
  await finish(e);
}
