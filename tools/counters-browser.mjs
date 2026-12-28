// Serve the local build at the production origin inside a fresh browser only.
// Intercept every request, including the account API and the failing counter.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { gameOrigin, siteEvents } from "../src/site-events.ts";
import { launch } from "./browser-kit.mjs";

const out = ".lab/counters";
mkdirSync(out, { recursive: true });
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

  // Eight days pass after a long game. A plain file of the same origin has no game that could save again.
  const later = async (days) => {
    await page.goto(gameOrigin + "/manifest.webmanifest");
    await page.evaluate((ago) => {
      const key = Object.keys(localStorage).find(k => /^hafenkrone\.voyage\.v\d+\.guest$/.test(k));
      const save = JSON.parse(localStorage.getItem(key));
      if (!(Date.now() - save.updatedAt < 600000)) throw Error("The guest save has no time of play");
      localStorage.setItem(key, JSON.stringify({ ...save, updatedAt: Date.now() - ago }));
      localStorage.setItem("hafenkrone.question.v1", '{"due":true}');
      localStorage.removeItem("hafenkrone.intro.guest");
    }, days * 86400000);
    actions.length = 0;
  };
  const card = page.locator(".title-question");
  await later(8);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(gameOrigin + "/?lang=de");
  await card.locator("h2").filter({ hasText: "Warum hast du beim letzten Mal aufgehört?" }).waitFor();
  await page.locator("#launch").waitFor({ state: "detached" });
  assert.ok(await title("continue").isVisible());
  for (const [name, width, height] of [["desktop", 1440, 900], ["landscape", 1180, 820], ["portrait", 820, 1180], ["short", 667, 375], ["phone", 390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${out}/question-${name}.png`, animations: "disabled" });
    const continueBox = await title("continue").boundingBox();
    assert.ok(continueBox.y >= 0 && continueBox.y + continueBox.height <= height, "The question hides the way into the game at " + name);
    const picker = await page.locator(".title-screen .language-picker").boundingBox();
    const menu = await page.locator(".title-panel").boundingBox();
    assert.ok(menu.x + menu.width <= picker.x || menu.y >= picker.y + picker.height, "The menu slides under the language picker at " + name);
    const asked = await card.boundingBox();
    assert.ok(
      asked.x + asked.width <= picker.x || asked.x >= picker.x + picker.width || asked.y >= picker.y + picker.height,
      "The question covers the language picker at " + name,
    );
    for (const button of await card.locator("button").all()) {
      const box = await button.boundingBox();
      assert.ok(box.width >= 44 && box.height >= 44, "Small target in the question at " + name);
      assert.ok(box.y >= 0 && box.y + box.height <= height, "The question is cut off at " + name);
    }
  }
  await card.locator('[data-id="goal"]').tap();
  await card.locator('[role="status"]').waitFor();
  await page.screenshot({ path: out + "/question-thanks.png", animations: "disabled" });
  await title("continue").tap();
  await page.locator(".title-screen").waitFor({ state: "detached" });
  for (const action of ["asked", "stop-goal", "resume", "return-day", "return-week"])
    assert.equal(actions.filter(a => a === action + "/guest").length, 1, action);
  actions.length = 0;

  // Reloading at once is neither another return nor another question.
  await page.goto(gameOrigin + "/?lang=de");
  assert.match(await page.locator(".title-counts").innerText(), /als Gast oder mit Konto/);
  const resumed = page.waitForRequest(gameOrigin + "/_events/resume/guest");
  await title("continue").tap();
  await resumed;
  assert.equal(await card.count(), 0);
  assert.ok(!actions.some(a => /^(return|asked|stop)/.test(a)));
  admitted = false;
  await page.goto(gameOrigin + "/?lang=en");
  assert.match(await page.locator(".entry-card").innerText(), /Daily totals/);
  assert.deepEqual(site(), ["view", "resume/guest", "view"]);
  assert.deepEqual(errors, []);
  console.log("Website counts, guest save, return after a week, one question, quick guide and invitation screen passed");
} finally {
  await browser.close();
}
