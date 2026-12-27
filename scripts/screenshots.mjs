// Takes screenshots of the main screens (desktop + phone) using the demo organization.
// Usage: APP_URL=http://localhost:3000 OUT=<folder> node scripts/screenshots.mjs [only-name ...]
import { chromium } from "playwright";
import "./_playwright-ready.mjs";
import fs from "node:fs";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const OUT = process.env.OUT ?? "./screenshots";
const SLUG = "demo-sunrise";
const only = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });

async function login(ctx, id) {
  const page = await ctx.newPage();
  await page.goto(`${APP}/login`);
  await page.getByLabel("Login ID or phone number").fill(id);
  await page.getByLabel("Password", { exact: true }).fill("Demo@12345");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/o\//, { timeout: 60000 });
  return page;
}
const want = (n) => only.length === 0 || only.includes(n);

// signed-out login page
for (const [tag, vp] of [["desktop", { width: 1366, height: 820 }], ["mobile", { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport: vp });
  const p = await ctx.newPage();
  if (want("login")) { await p.goto(`${APP}/login`); await p.screenshot({ path: `${OUT}/login-${tag}.png` }); }
  await ctx.close();
}

for (const [tag, vp] of [["desktop", { width: 1366, height: 820 }], ["mobile", { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport: vp });
  const page = await login(ctx, "demo-owner");
  const { data } = { data: null };
  void data;
  const shots = [
    ["buildings", `/o/${SLUG}`],
    ["dashboard", `/o/${SLUG}/dashboard`],
    ["residents", `/o/${SLUG}/residents`],
    ["fees", `/o/${SLUG}/fees`],
    ["reports", `/o/${SLUG}/reports?report=collections`],
    ["expenses", `/o/${SLUG}/expenses`],
    ["staff", `/o/${SLUG}/staff`],
    ["team", `/o/${SLUG}/team`],
    ["settings", `/o/${SLUG}/settings`],
    ["import", `/o/${SLUG}/residents/import`],
    ["newbuilding", `/o/${SLUG}/buildings/new`],
    ["complaints", `/o/${SLUG}/complaints`],
    ["notifications", `/o/${SLUG}/notifications`],
  ];
  for (const [name, path] of shots) {
    if (!want(name)) continue;
    await page.goto(`${APP}${path}`, { waitUntil: "networkidle" });
    await page.screenshot({ path: `${OUT}/${name}-${tag}.png`, fullPage: true });
  }
  // a building and a resident detail page: follow the first link
  if (want("building")) {
    await page.goto(`${APP}/o/${SLUG}`);
    await page.locator(`a[href*="/buildings/"]:not([href$="/new"])`).first().click();
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: `${OUT}/building-${tag}.png`, fullPage: true });
  }
  if (want("resident")) {
    await page.goto(`${APP}/o/${SLUG}/residents`);
    await page.locator(`a[href*="/residents/"]:not([href$="/new"]):not([href$="/import"])`).first().click();
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: `${OUT}/resident-${tag}.png`, fullPage: true });
  }
  if (want("complaint")) {
    await page.goto(`${APP}/o/${SLUG}/complaints`);
    await page.locator(`a[href*="/complaints/"]`).first().click();
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: `${OUT}/complaint-${tag}.png`, fullPage: true });
  }
  if (tag === "mobile" && want("drawer")) {
    await page.goto(`${APP}/o/${SLUG}/dashboard`);
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/drawer-mobile.png` });
  }
  await ctx.close();
}

// resident portal
if (want("portal")) {
  for (const [tag, vp] of [["desktop", { width: 1100, height: 820 }], ["mobile", { width: 390, height: 844 }]]) {
    const ctx = await browser.newContext({ viewport: vp });
    const p = await ctx.newPage();
    await p.goto(`${APP}/login`);
    await p.getByLabel("Login ID or phone number").fill("demo-resident");
    await p.getByLabel("Password", { exact: true }).fill("Demo@12345");
    await p.getByRole("button", { name: "Sign in" }).click();
    await p.waitForURL(/\/me/, { timeout: 60000 });
    await p.waitForLoadState("networkidle");
    await p.screenshot({ path: `${OUT}/portal-${tag}.png`, fullPage: true });
    await ctx.close();
  }
}

// L0 console
if (want("l0")) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 820 } });
  const p = await ctx.newPage();
  await p.goto(`${APP}/login`);
  await p.getByLabel("Login ID or phone number").fill(process.env.L0_ID ?? "");
  await p.getByLabel("Password", { exact: true }).fill(process.env.L0_PASSWORD ?? "");
  await p.getByRole("button", { name: "Sign in" }).click();
  await p.waitForURL(/\/l0/, { timeout: 20000 }).catch(() => {});
  await p.screenshot({ path: `${OUT}/l0-desktop.png`, fullPage: true });
  await ctx.close();
}
await browser.close();
console.log("done");
