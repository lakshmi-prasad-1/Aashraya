// Import this at the top of a browser check script: `import "./_playwright-ready.mjs";`
//
// Pages show a grey loading skeleton first and the real content a moment later (src/app/o/[slug]/loading.tsx).
// Playwright's goto() and reload() return as soon as the skeleton is there, so a script that reads the page at once would
// read the skeleton. This makes every page opened by chromium.launch() wait until the skeleton is gone. It also lets a
// redirect that is sent inside the stream finish before the script looks at the address.
import { chromium } from "playwright";

const SKELETON = '[data-loading="true"]';

async function settled(page) {
  try {
    await page.locator(SKELETON).waitFor({ state: "detached", timeout: 30000 });
  } catch {
    // a page that never leaves the skeleton is for the check itself to report
  }
}

function patchPage(page) {
  for (const method of ["goto", "reload"]) {
    const original = page[method].bind(page);
    page[method] = async (...args) => {
      const response = await original(...args);
      await settled(page);
      return response;
    };
  }
  return page;
}

function patchContext(context) {
  const newPage = context.newPage.bind(context);
  context.newPage = async (...args) => patchPage(await newPage(...args));
  return context;
}

const launch = chromium.launch.bind(chromium);
chromium.launch = async (...args) => {
  const browser = await launch(...args);
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...a) => patchContext(await newContext(...a));
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (...a) => patchPage(await newPage(...a));
  return browser;
};
