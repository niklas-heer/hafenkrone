// Serve the local build at the production origin inside a fresh browser only.
// Intercept every request, including the account API and the failing counter.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gameOrigin, siteEvents } from "../src/site-events.ts";
import { launch } from "./browser-kit.mjs";

const browser = await launch();
try {
  const csp = readFileSync("dist/_headers", "utf8").match(/Content-Security-Policy: (.+)/)[1];
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, serviceWorkers: "block", hasTouch: true });
  page.setDefaultTimeout(45000);
  const errors = [];
  const actions = [];
  // Milestones such as the device depend on timing. The original five must arrive exactly once.
  const site = () => actions.filter(a => siteEvents.includes(a.split("/")[0]));
  let admitted = true;
  page.on("pageerror", err => errors.push(err.message));
  await page.addInitScript(() => Object.defineProperty(navigator, "webdriver", { value: false }));
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (url.origin !== gameOrigin) {
      errors.push("Unexpected external request");
      return route.abort();
    }
    if (path.startsWith("/_events/")) {
      const h = await request.allHeaders();
      if (h.origin !== gameOrigin || h.cookie || h.referer || h["x-site-event"] !== "1" ||
          request.method() !== "POST" || request.postData() !== null || url.search)
        errors.push("Unexpected event request data");
      actions.push(path.slice("/_events/".length));
      return route.fulfill({ status: 503 });
    }
    if (path === "/api/access") return route.fulfill({
      json: { allowed: admitted, closed: !admitted, guest: false, account: false, until: Date.now() + 86400000 },
    });
    if (path === "/api/session") return route.fulfill({ json: { user: null } });
    return route.fulfill({
      path: "dist" + (path === "/" ? "/index.html" : path),
      headers: { "Content-Security-Policy": csp },
    });
  });

  const title = id => page.locator(`[data-action="title"][data-id="${id}"]`);
  await page.goto(gameOrigin + "/?lang=en");
  assert.match(await page.locator(".title-counts").innerText(), /Daily totals/);
  await title("tutorial").tap();
  await title("lesson").tap();
  await page.locator('[data-action="confirm-placement"]').tap();
  await page.locator('[data-modal="menu"]').tap();
  const guide = page.locator(".quick-guide summary");
  await guide.tap();
  await guide.tap();
  await guide.tap();
  await title("home").tap();
  await title("continue").tap();
  assert.deepEqual(site(), ["view", "start/guest", "build/guest", "guide/guest"]);
  assert.ok(actions.includes("landscape/guest"));
  assert.ok(actions.includes("language-en/guest"));
  assert.equal(actions.filter(a => /^webg(pu|l)\/guest$/.test(a)).length, 1);
  assert.equal(new Set(actions).size, actions.length);
  actions.length = 0;

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(gameOrigin + "/?lang=de");
  assert.match(await page.locator(".title-counts").innerText(), /als Gast oder mit Konto/);
  const resumed = page.waitForRequest(gameOrigin + "/_events/resume/guest");
  await title("continue").tap();
  await resumed;
  admitted = false;
  await page.goto(gameOrigin + "/?lang=en");
  assert.match(await page.locator(".entry-card").innerText(), /Daily totals/);
  assert.deepEqual(site(), ["view", "resume/guest", "view"]);
  assert.deepEqual(errors, []);
  console.log("Website counts, guest save, quick guide and invitation screen passed");
} finally {
  await browser.close();
}
