import { preview } from "vite";
import { launch, frames } from "./browser-kit.mjs";
import { parseArgs } from "node:util";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { scenarioFile } from "../src/dev/scenarios.ts";
import { ARCHIVE_VERSION } from "../src/account/rules.ts";
const {
  values: { url },
} = parseArgs({ options: { url: { type: "string" } } });
const start = performance.now();
let server,
  old = true,
  browser;
try {
  if (!url) {
    assert.equal(readdirSync("dist/play").filter((name) => /^main-.*\.js$/.test(name)).length, 1);
    for (const dir of ["dist/assets/", "dist/play/"])
      for (const name of readdirSync(dir).filter((name) => name.endsWith(".js"))) {
        assert.doesNotMatch(
          readFileSync(dir + name, "utf8"),
          /__hk|__setCamera|hafenkrone\.lab|Scenario generation in progress/,
        );
      }
    const sw = readFileSync("dist/sw.js", "utf8");
    server = await preview({
      preview: { host: "127.0.0.1", port: 0, open: false },
      plugins: [
        {
          name: "simulate-previous-release",
          configurePreviewServer(s) {
            s.middlewares.use((req, res, next) => {
              // Vite preview has no Worker or D1. Exercise an open first visit.
              if (req.url === "/api/access") {
                res.setHeader("Content-Type", "application/json");
                res.setHeader("Cache-Control", "no-store");
                res.end(JSON.stringify({ allowed: true, closed: false, guest: false, account: false, until: Date.now() + 86400000 }));
                return;
              }
              if (req.url !== "/sw.js" || !old) return next();
              res.setHeader("Content-Type", "text/javascript");
              res.end(
                sw.replace(
                  'const CACHE_NAME = "hafenkrone-precache-',
                  'const CACHE_NAME = "hafenkrone-precache-previous-',
                ),
              );
            });
          },
        },
      ],
    });
  }
  const target = new URL(url ?? server.resolvedUrls.local[0]);
  if (target.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(target.hostname))
    throw Error("Offline verification requires HTTPS or localhost");
  browser = await launch();
  const context = await browser.newContext();
  const errors = [];
  const page = async () => {
    const p = await context.newPage();
    p.setDefaultTimeout(20000);
    p.on("pageerror", (e) => errors.push(String(e)));
    p.on("response", (r) => {
      if (r.status() >= 400) errors.push(r.status() + " " + r.url());
    });
    return p;
  };
  let p = await page();
  if (!url) {
    const legacy = JSON.parse(scenarioFile("town"));
    delete legacy.lab;
    legacy.version = ARCHIVE_VERSION - 1;
    await p.addInitScript(
      ({ version, archive }) => {
        localStorage.setItem(
          "hafenkrone.voyage.v" + version + ".guest",
          JSON.stringify({ archive, revision: 0, dirty: true, updatedAt: 123 }),
        );
      },
      { version: legacy.version, archive: JSON.stringify(legacy) },
    );
  }
  const title = '[data-action="title"][data-id="continue"]';
  const policy = url ? await (await context.request.get(new URL("/api/access", target).href)).json() : null;
  await p.goto(target.href);
  if (policy?.closed) {
    await p.locator("[data-entry-login]").waitFor();
    assert.equal(await p.locator(title).count(), 0);
    assert.equal(await p.locator("[data-invite-redeem]").count(), 1);
    assert.deepEqual(errors, []);
    console.log("Deployment is invite-only. Guest entrance and passkey login visible.");
  } else {
    await p.locator(title).waitFor();
    assert.equal(await p.evaluate(() => "__hk" in window || "__setCamera" in window), false);
    await p.waitForFunction(() => navigator.serviceWorker.controller);
    const keys = () =>
      p.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith("hafenkrone-precache-")));
    const before = await keys();
    assert.ok(before.length);
    if (!url) {
      assert.ok(before.some((k) => k.includes("previous-")));
      assert.ok(
        await p.evaluate((v) => {
          const slot = (n) => "hafenkrone.voyage.v" + n + ".guest";
          return !localStorage.getItem(slot(v - 1)) && JSON.parse(localStorage.getItem(slot(v))).updatedAt === 123;
        }, ARCHIVE_VERSION),
        "legacy save migration",
      );
      old = false;
      await p.evaluate(async () => {
        await (await navigator.serviceWorker.ready).update();
      });
      await p.waitForFunction(async () => !!(await navigator.serviceWorker.ready).waiting);
      assert.ok((await keys()).length === 2, "previous cache retained during play");
      // Let the previous worker retire before opening the next client.
      const oldWorker = context.serviceWorkers()[0];
      const closed = oldWorker.waitForEvent("close", { timeout: 15000 });
      await p.close();
      await closed;
      p = await page();
      await p.goto(target.href);
      await p.locator(title).waitFor();
      await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      const next = await keys();
      assert.equal(next.length, 1, JSON.stringify(next));
    }
    await context.setOffline(true);
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.locator(title).click();
    await p.locator('[data-action="speed"][data-speed="1"]').click();
    await frames(p, 6);
    await p.locator('[data-action="speed"][data-speed="0"]').click();
    await p.locator('[data-speed="0"][aria-pressed="true"]').waitFor();
    if (!url)
      assert.ok(
        await p
          .locator(".res-pop")
          .innerText()
          .then((s) => Number(s) > 0),
      );
    assert.deepEqual(errors, []);
    console.log(
      url
        ? "Deployment offline smoke passed"
        : "Production isolation, save migration, worker update, offline play and pause passed",
      Math.round(performance.now() - start),
      "ms",
    );
  }
} finally {
  await browser?.close();
  if (server) await server.close();
}
