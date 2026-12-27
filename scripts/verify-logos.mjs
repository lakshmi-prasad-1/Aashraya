// Browser and database check of organization and building logos: upload and rejection rules, where the logo shows
// (menu, phone bar, building page and list, receipt page and PDFs, resident portal), who may change it, who may see it,
// and removal. Uses a temporary organization and removes its pictures afterwards.
// Usage: APP_URL=http://localhost:3100 node --env-file=.env.local scripts/verify-logos.mjs
import { chromium } from "playwright";
import "./_playwright-ready.mjs";
import sharp from "sharp";
import { PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { admin, check, finish, makeOrg, makeUser, addMember, signIn, password, tag } from "./lib/harness.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3100";
let browser;
const stored = [];

/** How many pictures a PDF contains (the Aashraya crest at the foot is always one). */
async function imagesInPdf(bytes) {
  const doc = await PDFDocument.load(bytes);
  let n = 0;
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream && obj.dict.get(PDFName.of("Subtype"))?.toString() === "/Image") n++;
  }
  return n;
}
const solid = (w, h, rgb, fmt = "png") => sharp({ create: { width: w, height: h, channels: 4, background: { ...rgb, alpha: 1 } } })[fmt]().toBuffer();

try {
  const org = await makeOrg("logo");
  const slug = `${tag}-logo`.toLowerCase();
  const otherOrg = await makeOrg("other");
  const owner = await makeUser("logo-own");
  const otherOwner = await makeUser("logo-oth");
  const manager = await makeUser("logo-mgr");
  const residentUser = await makeUser("logo-res");
  await addMember(org, owner, "Owner");
  await addMember(otherOrg, otherOwner, "Owner");
  const mgrMember = await addMember(org, manager, "Manager");

  const c = await signIn(owner);
  const layout = { floors: [{ label: "G", rooms: [{ label: "101", beds: ["A", "B"] }] }] };
  const bA = (await c.rpc("create_building_with_layout", { p_org: org, p_name: "Alpha Boys", p_code: "", p_address: "", p_layout: layout })).data;
  const bB = (await c.rpc("create_building_with_layout", { p_org: org, p_name: "Bravo Girls", p_code: "", p_address: "", p_layout: layout })).data;
  await admin.from("building_access").insert({ organization_id: org, member_id: mgrMember, building_id: bA });
  const { data: types } = await c.from("resident_types").select("id").eq("organization_id", org);
  const mk = async (b, name) => (await c.from("residents").insert({ organization_id: org, building_id: b, resident_type_id: types[0].id, full_name: name }).select("id").single()).data.id;
  const rA = await mk(bA, "Asha Alpha"), rB = await mk(bB, "Bina Bravo");
  await admin.from("resident_logins").insert({ profile_id: residentUser.id, organization_id: org, building_id: bA, resident_id: rA });
  const today = new Date().toISOString().slice(0, 10);
  const pay = async (resident) => {
    const { data, error } = await c.rpc("record_payment", { p_resident: resident, p_amount: 1000, p_method: "cash", p_reference: "", p_paid_on: today, p_note: "", p_idempotency: crypto.randomUUID() });
    if (error) throw new Error(`record_payment: ${error.message}`);
    return { id: data };
  };
  const pA = await pay(rA), pB = await pay(rB);

  // pictures to upload
  const wide = await solid(900, 300, { r: 20, g: 110, b: 60 });           // 3:1, must keep its shape
  const jpeg = await solid(300, 300, { r: 160, g: 60, b: 30 }, "jpeg");
  const tiny = await solid(20, 20, { r: 0, g: 0, b: 0 });
  const huge = await sharp({ create: { width: 1800, height: 1800, channels: 3, noise: { type: "gaussian", mean: 128, sigma: 90 } } }).png({ compressionLevel: 0 }).toBuffer();
  const fakePng = Buffer.from("<html><script>alert(1)</script></html>");
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100"/></svg>');

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const login = async (user, viewport = { width: 1280, height: 900 }) => {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    page.setDefaultTimeout(20000);
    await page.goto(`${APP}/login`);
    await page.getByLabel("Login ID or phone number").fill(user.loginId);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/o\/|\/me/);
    return { ctx, page };
  };
  const upload = async (page, name, mimeType, buffer) => {
    await page.locator('input[type="file"][name="logo"]').setInputFiles({ name, mimeType, buffer });
  };
  const crestSrc = "/icons/icon-192.png";
  const menuLogo = (page) => page.locator("aside#app-nav img").first();

  const { page } = await login(owner);

  // ---- before any logo: the Aashraya crest is the fallback ----------------------------------------------------------------------
  await page.goto(`${APP}/o/${slug}`);
  check("with no logo the menu shows the Aashraya crest", (await menuLogo(page).getAttribute("src")) === crestSrc);

  // ---- organization logo: refused pictures -----------------------------------------------------------------------------------------
  await page.goto(`${APP}/o/${slug}/settings`);
  await page.getByRole("heading", { name: "Logo", exact: true }).waitFor();
  const section = page.locator("section, div").filter({ has: page.getByRole("heading", { name: "Logo", exact: true }) }).last();
  void section;
  await upload(page, "svg.svg", "image/svg+xml", svg);
  check("an SVG is refused before it is sent", await page.getByText("Use a PNG, JPG or WebP picture.").count() === 1);
  await upload(page, "huge.png", "image/png", huge);
  check("a picture over 2 MB is refused before it is sent", huge.length > 2 * 1024 * 1024 && await page.getByText("The picture must be 2 MB or smaller.").count() === 1, `${huge.length} bytes`);
  await upload(page, "tiny.png", "image/png", tiny);
  await page.getByRole("button", { name: "Save logo" }).click();
  await page.getByText(/too small/).waitFor();
  check("a picture that is too small is refused with a clear message", true);
  await upload(page, "fake.png", "image/png", fakePng);
  await page.getByRole("button", { name: "Save logo" }).click();
  await page.getByText("The file contents do not match its file type.").waitFor();
  check("a file that only pretends to be a PNG is refused", true);
  check("nothing was stored by the refused uploads", (await admin.from("organizations").select("logo_updated_at").eq("id", org).single()).data.logo_updated_at === null);

  // ---- organization logo: upload ---------------------------------------------------------------------------------------------------
  await upload(page, "wide.png", "image/png", wide);
  await page.getByText("Not saved yet").waitFor();
  check("the chosen picture is previewed before saving", true);
  await page.getByRole("button", { name: "Save logo" }).click();
  await page.getByText(/Logo saved/).waitFor();
  check("after saving, the 'Not saved yet' note is gone", await page.getByText("Not saved yet").count() === 0);
  const orgRow = (await admin.from("organizations").select("logo_updated_at").eq("id", org).single()).data;
  stored.push(`org/${org}.png`);
  check("saving records the logo version", Boolean(orgRow.logo_updated_at));
  const { data: file } = await admin.storage.from("logos").download(`org/${org}.png`);
  const meta = await sharp(Buffer.from(await file.arrayBuffer())).metadata();
  check("the stored picture is a PNG that keeps its 3:1 shape (900x300 became 512x171)", meta.format === "png" && meta.width === 512 && Math.abs(meta.height - 171) <= 1, `${meta.format} ${meta.width}x${meta.height}`);

  // ---- where it shows --------------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/o/${slug}/residents`);
  const src = await menuLogo(page).getAttribute("src");
  check("the menu shows the organization's logo (versioned address)", src?.startsWith(`/logo/org/${org}?v=`) === true, src ?? "");
  check("the logo picture really loads", await menuLogo(page).evaluate((img) => img.complete && img.naturalWidth > 0));
  const got = await page.request.get(`${APP}${src}`);
  check("the picture is served as a PNG that the browser may keep for a year", got.status() === 200 && got.headers()["content-type"] === "image/png" && /max-age=31536000/.test(got.headers()["cache-control"] ?? ""), `${got.status()} ${got.headers()["cache-control"]}`);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`${APP}/o/${slug}/residents`);
  check("the phone top bar shows it too", ((await page.locator("header img").first().getAttribute("src")) ?? "").startsWith(`/logo/org/${org}`));
  await page.setViewportSize({ width: 1280, height: 900 });

  // ---- building logo ---------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/o/${slug}`);
  const alphaRow = page.getByRole("link", { name: /Alpha Boys/ });
  check("in the building list both buildings show the organization logo until one has its own", (await page.locator(`main ul img[src^="/logo/org/${org}"]`).count()) === 2);
  await page.goto(`${APP}/o/${slug}/buildings/${bA}`);
  await page.getByRole("button", { name: /Edit building/ }).click();
  await upload(page, "alpha.jpg", "image/jpeg", jpeg);
  await page.getByRole("button", { name: "Save logo" }).click();
  await page.getByText(/Logo saved/).waitFor();
  stored.push(`building/${bA}.png`);
  const bRow = (await admin.from("buildings").select("logo_updated_at").eq("id", bA).single()).data;
  check("Alpha Boys has its own logo recorded; Bravo Girls does not", Boolean(bRow.logo_updated_at) && (await admin.from("buildings").select("logo_updated_at").eq("id", bB).single()).data.logo_updated_at === null);
  await page.goto(`${APP}/o/${slug}/buildings/${bA}`);
  check("the building page shows the building's logo next to its name", await page.locator(`main h1 img[src^="/logo/building/${bA}"]`).count() === 1);
  await page.goto(`${APP}/o/${slug}`);
  void alphaRow;
  check("in the list Alpha shows its own logo and Bravo keeps the organization's", await page.locator(`main ul img[src^="/logo/building/${bA}"]`).count() === 1 && await page.locator(`main ul img[src^="/logo/org/${org}"]`).count() === 1);

  // ---- receipts --------------------------------------------------------------------------------------------------------------------
  const pdfA = await page.request.get(`${APP}/o/${slug}/receipts/${pA.id}/pdf`);
  const pdfB = await page.request.get(`${APP}/o/${slug}/receipts/${pB.id}/pdf`);
  check("both receipts download as PDFs", pdfA.status() === 200 && pdfB.status() === 200);
  check("each receipt carries a logo at the top as well as the crest at the foot (2 pictures)", (await imagesInPdf(await pdfA.body())) === 2 && (await imagesInPdf(await pdfB.body())) === 2);
  await page.goto(`${APP}/o/${slug}/receipts/${pA.id}`);
  check("the receipt page shows the building's logo for Alpha's resident", await page.locator(`article header img[src^="/logo/building/${bA}"]`).count() === 1);
  await page.goto(`${APP}/o/${slug}/receipts/${pB.id}`);
  check("...and the organization's logo for Bravo's resident", await page.locator(`article header img[src^="/logo/org/${org}"]`).count() === 1);

  // ---- who may see a logo ----------------------------------------------------------------------------------------------------------
  const other = await login(otherOwner);
  const seeOther = await other.page.request.get(`${APP}/logo/org/${org}`);
  check("another organization's owner cannot see this logo", seeOther.status() === 404, String(seeOther.status()));
  const anon = await fetch(`${APP}/logo/org/${org}`, { redirect: "manual" });
  check("a signed-out visitor cannot see it either", !(anon.headers.get("content-type") ?? "").startsWith("image/"), `${anon.status}`);
  const mgr = await login(manager);
  check("a manager sees the organization logo and their own building's", (await mgr.page.request.get(`${APP}/logo/org/${org}`)).status() === 200 && (await mgr.page.request.get(`${APP}/logo/building/${bA}`)).status() === 200);
  await mgr.page.goto(`${APP}/o/${slug}/residents`);
  check("the manager's menu shows the organization logo", ((await menuLogo(mgr.page).getAttribute("src")) ?? "").startsWith(`/logo/org/${org}`));
  const res = await login(residentUser);
  await res.page.goto(`${APP}/me`);
  const resSrc = (await menuLogo(res.page).getAttribute("src")) ?? "";
  check("a resident's portal shows their own building's logo", resSrc.startsWith(`/logo/building/${bA}?v=`), resSrc);
  check("a resident can load the organization and building pictures", (await res.page.request.get(`${APP}/logo/org/${org}`)).status() === 200 && (await res.page.request.get(`${APP}/logo/building/${bA}`)).status() === 200);
  check("...but not another organization's", (await res.page.request.get(`${APP}/logo/org/${otherOrg}`)).status() === 404);

  // ---- who may change a logo (database rules, as each person) -----------------------------------------------------------------------
  const cMgr = await signIn(manager);
  const cOther = await signIn(otherOwner);
  const stamp = new Date().toISOString();
  const orgByMgr = await cMgr.from("organizations").update({ logo_updated_at: stamp }).eq("id", org).select("id");
  check("a manager cannot change the organization logo", (orgByMgr.data ?? []).length === 0);
  const bravoByMgr = await cMgr.from("buildings").update({ logo_updated_at: stamp }).eq("id", bB).select("id");
  check("a manager cannot change a building they have no access to", (bravoByMgr.data ?? []).length === 0);
  const orgByOther = await cOther.from("organizations").update({ logo_updated_at: stamp }).eq("id", org).select("id");
  const bByOther = await cOther.from("buildings").update({ logo_updated_at: stamp }).eq("id", bA).select("id");
  check("another organization's owner cannot change either logo", (orgByOther.data ?? []).length === 0 && (bByOther.data ?? []).length === 0);
  check("none of those attempts changed anything", (await admin.from("organizations").select("logo_updated_at").eq("id", org).single()).data.logo_updated_at === orgRow.logo_updated_at);

  // ---- replace, then remove ------------------------------------------------------------------------------------------------------------
  await page.goto(`${APP}/o/${slug}/settings`);
  await upload(page, "new.jpg", "image/jpeg", jpeg);
  await page.getByRole("button", { name: "Save logo" }).click();
  await page.getByText(/Logo saved/).waitFor();
  const newer = (await admin.from("organizations").select("logo_updated_at").eq("id", org).single()).data.logo_updated_at;
  check("replacing a logo changes its version, so the new picture shows at once", newer !== orgRow.logo_updated_at);

  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Remove logo" }).click();
  await page.getByText("Logo removed.").waitFor();
  check("removing clears the version", (await admin.from("organizations").select("logo_updated_at").eq("id", org).single()).data.logo_updated_at === null);
  const { data: gone } = await admin.storage.from("logos").download(`org/${org}.png`);
  check("...and deletes the stored picture", !gone);
  await page.goto(`${APP}/o/${slug}/residents`);
  check("the menu goes back to the Aashraya crest", (await menuLogo(page).getAttribute("src")) === crestSrc);
  const pdfAfter = await page.request.get(`${APP}/o/${slug}/receipts/${pB.id}/pdf`);
  check("Bravo's receipt no longer has a header logo (1 picture: the crest)", (await imagesInPdf(await pdfAfter.body())) === 1);
  check("Alpha's receipt still has its building logo (2 pictures)", (await imagesInPdf(await (await page.request.get(`${APP}/o/${slug}/receipts/${pA.id}/pdf`)).body())) === 2);

  // ---- phone width -------------------------------------------------------------------------------------------------------------------------
  await page.setViewportSize({ width: 390, height: 800 });
  for (const path of ["/settings", `/buildings/${bA}`, ""]) {
    await page.goto(`${APP}/o/${slug}${path}`);
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
    check(`390px width, no sideways scrolling: ${path || "buildings"}`, scrollWidth <= innerWidth, `scrollWidth=${scrollWidth}`);
  }

  await admin.storage.from("logos").remove(stored);
  await finish();
} catch (e) {
  await browser?.close().catch(() => {});
  await admin.storage.from("logos").remove(stored).catch(() => {});
  await finish(e);
}
await browser?.close();
