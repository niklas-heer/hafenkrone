// Run only against an isolated localhost Worker. Never grant roles in the live database.
import { launch } from "./browser-kit.mjs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";

const origin = "http://localhost:8791";
const db = ".lab/account-check";
const out = ".lab/playtest-" + Date.now();
mkdirSync(out, { recursive: true });
console.log(out);
const browser = await launch();
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  context.setDefaultTimeout(15000);
  context.on("page", (page) => page.on("pageerror", (e) => errors.push(String(e))));
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  await client.send("WebAuthn.enable");
  await client.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await page.goto(origin + "/?spielprobe=town", { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.locator(".trial-unavailable a").click();
  assert.equal(new URL(page.url()).search, "");
  const title = page.locator('[data-action="title"][data-id="account"]');
  await title.waitFor();
  await page.screenshot({ path: out + "/opening.png", animations: "disabled" });
  await title.click();
  const name = "Probe" + Date.now();
  await page.fill("#captain-name", name);
  const registered = page.waitForResponse((res) => res.url().endsWith("/register/verify"));
  await page.click('[data-command="register"]');
  assert.equal((await registered).status(), 200);
  await page.locator(".voyage-user").click();
  assert.equal(await page.locator('[data-command="admin"]').count(), 0);
  await page.click('[data-command="playtest"]');
  await page.fill("dialog textarea", "Mehr Möwen bitte. <b>Eine Idee</b>");
  await page.click("[data-send]");
  await page.locator("[data-clear]").waitFor();
  await page.click("[data-share]");
  await page.locator("[data-share]").filter({ hasText: "löschen" }).waitFor();
  await page.screenshot({ path: out + "/sharing.png" });
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("dialog[open]").count(), 0);
  execFileSync(
    "pnpm",
    [
      "exec",
      "wrangler",
      "d1",
      "execute",
      "hafenkrone",
      "--local",
      "--persist-to",
      db,
      "--command",
      `INSERT OR REPLACE INTO harbor_admin(slot,user_id) SELECT 1,id FROM users WHERE name='${name}'`,
    ],
    { stdio: "pipe" },
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await title.click();
  await page.click('[data-command="admin"]');
  await page.locator(".admin-captain").filter({ hasText: name }).waitFor();
  const captain = page.locator(".admin-captain").filter({ hasText: name });
  assert.equal(await captain.locator("blockquote").innerText(), "Mehr Möwen bitte. <b>Eine Idee</b>");
  await captain.locator(".admin-more > summary").click();
  await page.screenshot({ path: out + "/admin.png" });
  await page.click('label[for="admin-view-islands"]');
  const pictures = page.locator("[data-example] img");
  assert.equal(await pictures.count(), 8);
  await pictures.evaluateAll(images => Promise.all(images.map(image => image.decode())));
  await page.screenshot({ path: out + "/examples.png" });
  const saves = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
  const before = await saves();
  assert.ok(Object.keys(before).length);
  const example = context.waitForEvent("page");
  await page.click('[data-example="crisis"]');
  const trial = await example;
  const writes = [];
  trial.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.url());
  });
  await trial.click(".trial-button");
  await trial.fill('input[name="gold"]', "87654");
  await trial.screenshot({ path: out + "/trial.png" });
  await trial.click("dialog form button");
  await trial.locator(".bar-resources").filter({ hasText: "87.654" }).waitFor();
  await trial.click('[data-action="speed"][data-speed="3"]');
  await trial.waitForFunction(() => document.querySelector('[data-speed="3"][aria-pressed="true"]'));
  await trial.reload({ waitUntil: "domcontentloaded" });
  await trial.locator(".trial-button").waitFor();
  assert.doesNotMatch(await trial.locator(".bar-resources").innerText(), /87.654/);
  await trial.goto(origin + "/?spielprobe=community", { waitUntil: "domcontentloaded" });
  await trial.click('.ctl[data-modal="harbor"]');
  await trial.click('[data-tab="goals"][data-action="book-tab"]');
  await trial.click("section.public-works summary");
  await trial.screenshot({ path: out + "/gift.png" });
  await trial.click('button[data-action="commission"][data-id^="community-"]');
  await trial.locator(".bar-resources").filter({ hasText: "38.000" }).waitFor();
  await trial.close();
  assert.deepEqual(writes, []);
  assert.deepEqual(await saves(), before);
  await page.bringToFront();
  await page.keyboard.press("Escape");
  await page.click('[data-command="playtest"]');
  await page.click("[data-share]");
  await page.locator("[data-share]").filter({ hasText: "mit Niklas" }).waitFor();
  await page.click("[data-clear]");
  await page.locator("[data-send]").waitFor();
  await page.keyboard.press("Escape");
  execFileSync("pnpm", [
    "exec", "wrangler", "d1", "execute", "hafenkrone", "--local", "--persist-to", db, "--command",
    "UPDATE sessions SET created_at=0 WHERE user_id = (SELECT user_id FROM harbor_admin)",
  ], { stdio: "pipe" });
  await page.click('[data-command="admin"]');
  const login = page.waitForResponse(res => res.url().endsWith("/login/verify"));
  await page.locator(".playtest-scroll button").click();
  assert.equal((await login).status(), 200);
  await page.locator(".voyage-user").click();
  await page.click('[data-command="admin"]');
  await page.locator(".admin-captain").filter({hasText:name}).waitFor();
  assert.deepEqual(errors, []);
  console.log("Local passkey, feedback, sharing, admin, test island and save isolation passed");
} finally {
  await browser.close();
}
