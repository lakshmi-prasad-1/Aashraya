// Browser and database check of resident photos: adding one with a new resident, changing and removing it, what is
// rejected, who may see or change it, and that the file goes away with the resident. Temporary organization, cleaned up.
// Usage (production build running):  APP_URL=http://localhost:3100 npm run verify:photos
import { chromium } from "playwright";
import "./_playwright-ready.mjs";
import sharp from "sharp";
import { admin, check, finish, makeOrg, makeUser, addMember, signIn, password, tag } from "./lib/harness.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3100";
const seen = (l) => l.first().waitFor().then(() => true, () => false);
const file = async (id) => { const { data } = await admin.storage.from("resident-photos").download(`${id}.webp`); return data ? Buffer.from(await data.arrayBuffer()) : null; };
const made = [];
let browser;

try {
  const [org, other, owner, mgr, stranger] = await Promise.all([makeOrg("pic"), makeOrg("pico"), makeUser("pic-own"), makeUser("pic-mgr"), makeUser("pic-str")]);
  const slug = `${tag}-pic`.toLowerCase();
  const [, mgrMember] = await Promise.all([addMember(org, owner, "Owner"), addMember(org, mgr, "Manager"), addMember(other, stranger, "Owner")]);
  const [c, cMgr] = await Promise.all([signIn(owner), signIn(mgr)]);
  const layout = { floors: [{ label: "G", rooms: [{ label: "1", beds: ["A"] }] }] };
  const mk = async (name) => (await c.rpc("create_building_with_layout", { p_org: org, p_name: name, p_code: "", p_address: "", p_layout: layout })).data;
  await mk("Alpha"); const bB = await mk("Bravo");
  await admin.from("building_access").insert({ organization_id: org, member_id: mgrMember, building_id: bB });
  // a big "phone photo", wider than tall, and turned on its side the way phones save them
  const big = await sharp({ create: { width: 3000, height: 2000, channels: 3, noise: { type: "gaussian", mean: 128, sigma: 60 } } }).jpeg({ quality: 90 }).withMetadata({ orientation: 6 }).toBuffer();
  const red = await sharp({ create: { width: 300, height: 300, channels: 3, background: { r: 200, g: 20, b: 20 } } }).png().toBuffer();

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const open = async (user) => {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    page.setDefaultTimeout(15000);
    await page.goto(`${APP}/login`);
    await page.getByLabel("Login ID or phone number").fill(user.loginId);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/o\//);
    return page;
  };
  const [p, pm, ps] = [await open(owner), await open(mgr), await open(stranger)];
  const loaded = (page) => page.waitForFunction(() => [...document.querySelectorAll('img[src^="/photo/resident/"]')].some((i) => i.complete && i.naturalWidth === 400), null, { timeout: 15000 }).then(() => true, () => false);

  await p.goto(`${APP}/o/${slug}/residents/new`);
  await p.getByLabel("Full name").fill("Asha Photo");
  await p.locator("input[name=photo]").setInputFiles({ name: "note.jpg", mimeType: "image/jpeg", buffer: Buffer.from("<html>not a photo</html>") });
  check("a file that is not a photo is refused at once", await seen(p.getByText(/could not be read/)));
  await p.locator("input[name=photo]").setInputFiles({ name: "IMG_1.jpg", mimeType: "image/jpeg", buffer: big });
  await p.locator('form img[src^="blob:"]').waitFor();
  const sent = await p.locator("input[name=photo]").evaluate((i) => i.files[0].size);
  check("a large phone photo is shrunk before it is sent", big.length > 2_000_000 && sent < 700_000, `${Math.round(big.length / 1024)} KB -> ${Math.round(sent / 1024)} KB`);
  await p.getByRole("button", { name: "Add resident" }).click();
  await p.waitForURL(/\/residents\/[0-9a-f-]{36}/);
  const id = p.url().match(/residents\/([0-9a-f-]{36})/)[1]; made.push(id);
  const img = await file(id);
  const meta = img && await sharp(img).metadata();
  check("it is stored as a small square picture without hidden phone data", meta?.format === "webp" && meta.width === 400 && meta.height === 400 && !meta.exif, meta && `${Math.round(img.length / 1024)} KB`);
  check("the resident page shows it", await loaded(p));
  await p.goto(`${APP}/o/${slug}/residents`);
  check("the residents list shows it", await loaded(p));
  check("nothing overflows sideways on a phone", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

  const src = await p.locator('img[src^="/photo/resident/"]').first().getAttribute("src");
  const get = (page) => page.context().request.get(APP + src).then((r) => r.status());
  const out = await fetch(APP + src, { redirect: "manual" });
  check("signed-out visitors cannot open it", out.status !== 200 && !(out.headers.get("content-type") ?? "").startsWith("image/"), `${out.status} ${out.headers.get("location") ?? ""}`);
  check("another organization cannot open it", (await get(ps)) === 404);
  check("a manager of another building cannot open it", (await get(pm)) === 404);
  const hack = await cMgr.from("residents").update({ photo_updated_at: null }).eq("id", id).select("id");
  check("nor change it", (hack.data ?? []).length === 0);
  const direct = await cMgr.storage.from("resident-photos").download(`${id}.webp`);
  check("nobody can read the storage directly, not even staff", Boolean(direct.error) && Boolean((await c.storage.from("resident-photos").download(`${id}.webp`)).error));

  await p.goto(`${APP}/o/${slug}/residents/${id}`);
  await p.getByRole("button", { name: "Change photo" }).click();
  // skip the browser's own check, to prove the server checks too
  await p.locator("input[name=photo]").evaluate((i) => { const t = new DataTransfer(); t.items.add(new File(["<script>1</script>"], "x.png", { type: "image/png" })); i.files = t.files; });
  await p.getByRole("button", { name: "Save photo" }).click();
  check("the server refuses a disguised file and keeps the old photo", await seen(p.getByText(/do not match its file type/)) && (await file(id))?.equals(img));
  await p.locator("input[name=photo]").setInputFiles({ name: "red.png", mimeType: "image/png", buffer: red });
  await p.locator('form img[src^="blob:"]').waitFor();
  await p.getByRole("button", { name: "Save photo" }).click();
  await p.waitForFunction((old) => { const i = document.querySelector('h1 img'); return i && i.getAttribute("src") !== old && i.complete && i.naturalWidth > 0; }, src);
  const px = await sharp(await file(id)).stats();
  check("a changed photo shows at once", px.channels[0].mean > 150 && px.channels[1].mean < 60);

  await p.getByRole("button", { name: "Remove photo" }).click();
  await p.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
  await p.locator("h1 img").waitFor({ state: "detached" }).catch(async () => {
    const row = (await admin.from("residents").select("photo_updated_at").eq("id", id).single()).data;
    throw new Error(`photo still shown; database says ${JSON.stringify(row)}; messages: ${JSON.stringify(await p.locator("[role=alert],[role=status]").allInnerTexts())}; dialog open: ${await p.getByRole("dialog").count()}`);
  });
  check("removing it deletes the file and shows initials again", (await file(id)) === null && (await p.locator("h1").innerText()).includes("AP"));

  await p.locator("input[name=photo]").setInputFiles({ name: "red.png", mimeType: "image/png", buffer: red });
  await p.locator('form img[src^="blob:"]').waitFor();
  await p.getByRole("button", { name: "Save photo" }).click();
  await p.locator("h1 img").waitFor();
  await p.getByRole("button", { name: /^Delete resident/ }).first().click();
  await p.getByRole("button", { name: "Delete resident", exact: true }).click();
  await p.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await p.waitForURL(/\/residents$/);
  check("deleting the resident deletes the photo file", (await file(id)) === null);
  await browser.close();
  await finish();
} catch (e) {
  await browser?.close().catch(() => {});
  if (made.length) await admin.storage.from("resident-photos").remove(made.map((id) => `${id}.webp`));
  await finish(e);
}
