// Builds every app icon from the crest: node scripts/make-icons.mjs
// Source of truth: public/brand/aashraya-crest.svg (square, 1024 units, cream background).
import { chromium } from "playwright";
import { readFileSync, mkdirSync } from "node:fs";

const svg = readFileSync("public/brand/aashraya-crest.svg", "utf8");
const BG = "#FBFAF6";
mkdirSync("public/icons", { recursive: true });

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();

async function render(file, size, { padding = 0, round = false } = {}) {
  // round: crop the viewBox to the crest's outer ring and clip to a circle on a transparent background.
  const markup = round ? svg.replace(/viewBox="[^"]*"/, 'viewBox="72 72 880 880"') : svg;
  const inner = size * (1 - padding * 2);
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<!doctype html><style>
    html,body{margin:0;width:${size}px;height:${size}px;background:${round ? "transparent" : BG}}
    body{display:grid;place-items:center}
    .c{width:${inner}px;height:${inner}px;${round ? "border-radius:50%;overflow:hidden" : ""}}
    .c svg{width:100%;height:100%;display:block}
  </style><div class="c">${markup}</div>`);
  await page.screenshot({ path: file, omitBackground: round, clip: { x: 0, y: 0, width: size, height: size } });
  console.log("wrote", file);
}

await render("public/icons/icon-192.png", 192);
await render("public/icons/icon-512.png", 512);
// Maskable icons are cropped to a circle or rounded square by the phone: keep the crest inside the central 80%.
await render("public/icons/maskable-512.png", 512, { padding: 0.1 });
await render("src/app/icon.png", 256);
await render("src/app/apple-icon.png", 180);
await browser.close();
