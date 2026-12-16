import { preview } from "vite";
import { launch, frames } from "./browser-kit.mjs";
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { scenarioFile } from "../src/dev/scenarios.ts";
import { ARCHIVE_VERSION } from "../src/account/rules.ts";
import { releases } from "../src/i18n/releases.ts";
import { releases as englishReleases } from "../src/i18n/en/releases.ts";
import { launchImages } from "../src/pwa/ipad.ts";

async function checkLanguages(page) {
  // An Island Routes tour starts the clock even if the player had paused.
  await page.locator('[data-action="speed"][data-speed="0"]').click();
  await page.locator('[data-speed="0"][aria-pressed="true"]').waitFor();
  const population = await page.locator(".res-pop").innerText();
  const picker = page.locator("select[data-language]");
  const resume = page.locator('[data-action="title"][data-id="continue"]');
  await page.locator('[data-modal="menu"]').click();
  const details = page.locator('[data-action="performance"][data-id="details"]');
  await details.click();
  assert.equal(await details.getAttribute("aria-pressed"), "true");
  await picker.selectOption("en");
  await page.locator('html[lang="en"] .title-screen').waitFor();
  await page.locator("#launch").waitFor({ state: "detached" });
  assert.match(await resume.innerText(), /Keep building/i);
  assert.ok((await picker.boundingBox()).height >= 44);
  await page.screenshot({path: ".lab/releases/english.png"});
  await page.locator(".news-link").click();
  assert.equal(await page.locator(".modal-news .news-heading strong").first().textContent(), englishReleases[0].title);
  await page.locator(".modal-news .icon-btn").click();
  await page.locator('[data-action="title"][data-id="audio"]').click();
  const sample = page.waitForResponse(r => r.url().endsWith("/voice/en/welcome-0.mp3"));
  await page.locator('[data-action="mix"][data-id="preview"]').click();
  assert.ok((await sample).fromServiceWorker());
  // Open the bare URL to verify the preference survives without a query string.
  await page.goto(new URL("/", page.url()).href);
  await page.locator('html[lang="en"] .title-screen').waitFor();
  await resume.click();
  await page.locator('[data-speed="0"][aria-pressed="true"]').waitFor();
  assert.equal(await page.locator(".res-pop").innerText(), population);
  const meter = page.locator('.frame-meter[data-mode="details"]');
  await meter.waitFor();
  assert.match(await meter.getAttribute("aria-label"), /Performance overlay/);
  await page.locator('[data-modal="menu"]').click();
  assert.equal(await details.getAttribute("aria-pressed"), "true");
  await page.locator('[data-action="performance"][data-id="off"]').click();
  await meter.waitFor({state:"detached"});
  await picker.selectOption("de");
  await page.locator('html[lang="de"] .title-screen').waitFor();
  assert.equal(await picker.inputValue(), "de");
  console.log("Offline language switch, English narration and saved town passed");
}

async function checkNotes(page) {
  const size = page.viewportSize();
  const link = page.locator(".title-screen .news-link");
  const modal = page.locator(".modal-news");
  const current = releases[0].version;
  mkdirSync(".lab/releases", { recursive: true });
  for (const [width, height] of [[1180, 820], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await link.waitFor();
    const backend = await page.evaluate(() => document.documentElement.dataset.renderer);
    assert.ok(["Rust · WebGPU", "WebGL"].includes(backend));
    assert.equal(await link.locator(".news-version [data-renderer]").textContent(), backend);
    assert.equal(await link.locator(".news-version").textContent(), backend + "v" + current);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.simulation), "rust");
    assert.equal(await link.locator(".news-badge").count(), width === 1180 ? 1 : 0);
    await page.locator(".title-screen").evaluate(el => Promise.all(
      el.getAnimations({subtree: true}).filter(a => a.effect.getTiming().iterations !== Infinity).map(a => a.finished),
    ));
    await page.screenshot({path: `.lab/releases/title-${width}.png`});
    await link.click();
    await modal.waitFor();
    assert.equal(await modal.locator(".news-issue").count(), releases.length);
    assert.ok(await modal.locator(".news-issue").first().locator("li").first().isVisible());
    await modal.locator("img").evaluateAll(images => Promise.all(images.map(image => image.decode())));
    await page.screenshot({path: `.lab/releases/notes-${width}.png`});
    await modal.locator(".news-help summary").click();
    assert.ok(await modal.locator(".news-help ol").isVisible());
    await modal.locator(".news-issue").last().locator("summary").click();
    assert.ok(await modal.locator(".news-issue").last().locator("li").first().isVisible());
    assert.ok(await modal.evaluate(el => el.querySelector(".modal-body").scrollWidth <= el.querySelector(".modal-body").clientWidth &&
      [...el.querySelectorAll("summary")].every(s => s.getBoundingClientRect().height >= 44)));
    await page.keyboard.press("Escape");
    await link.waitFor();
    assert.ok(await link.evaluate(el => document.activeElement === el));
  }
  await page.setViewportSize(size);
}

async function checkLaunch(browser, target) {
  const p = await browser.newPage({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  try {
    // Hold admission so even a fast machine sees the first paint.
    const pending = Promise.withResolvers();
    await p.route("**/api/access", (route) => pending.resolve(route), { times: 1 });
    await p.goto(target.href);
    const route = await pending.promise;
    const scene = p.locator("#launch");
    await scene.waitFor();
    const art = scene.locator("picture img");
    const source = () => art.evaluate(async (img) => { await img.decode(); return img.currentSrc; });
    assert.ok((await source()).endsWith("/harbor.webp"));
    await scene.locator(".launch-ship").waitFor();
    assert.ok(await scene.evaluate((el) => el.getAnimations({ subtree: true }).length > 0));
    await p.emulateMedia({ reducedMotion: "reduce" });
    await p.setViewportSize({ width: 820, height: 1180 });
    await frames(p);
    assert.ok((await source()).endsWith("/harbor-tall.webp"));
    assert.equal(await scene.evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
    const launches = await p.locator('link[rel="apple-touch-startup-image"]').evaluateAll(
      (links) => links.map((link) => new URL(link.href).pathname),
    );
    assert.deepEqual(launches, launchImages.map(({ href }) => href));
    const icons = await p.locator('link[rel="apple-touch-icon"], link[rel="icon"]').evaluateAll(
      (links) => links.map((link) => ({ src: link.href, sizes: link.sizes.value })),
    );
    assert.ok(icons.some((icon) => icon.sizes === "167x167"));
    const manifest = JSON.parse(readFileSync("dist/manifest.webmanifest", "utf8"));
    for (const { src, sizes } of [...icons, ...manifest.icons]) {
      const actual = await p.evaluate(async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        return img.naturalWidth + "x" + img.naturalHeight;
      }, src);
      assert.equal(actual, sizes);
    }
    for (const href of launches) assert.ok(readFileSync("dist" + href).length > 0);
    await route.fulfill({ json: { allowed: false, closed: true, until: 0 } });
    await p.locator("[data-entry-login]").waitFor();
    assert.equal(await scene.isVisible(), false);
    const code = "123456789012345678901234";
    await p.locator("[data-invite-code]").fill(code);
    await p.route("**/api/access", route => route.fulfill({ json: { allowed: false, closed: true, until: 0 } }));
    await p.locator("[data-language]").selectOption("en");
    await p.locator('html[lang="en"] [data-entry-login]').waitFor();
    assert.equal(await p.locator("[data-invite-code]").inputValue(), code);
    assert.equal(new URL(p.url()).hash, "");
    assert.equal(await p.locator('link[rel="manifest"]').getAttribute("href"), "/manifest.en.webmanifest");
  } finally {
    await p.close();
  }
}
const {
  values: { url, previous },
} = parseArgs({ options: { url: { type: "string" }, previous: { type: "string" } } });
assert.ok(!previous || !url, "--previous is only for a local upgrade");
const start = performance.now();
let server,
  priorServer,
  releasePrefix = "",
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
    if (previous) {
      const outDir = resolve(previous);
      assert.notEqual(readFileSync(resolve(outDir, "sw.js"), "utf8"), sw, "Use a different release for --previous");
      // Serve both builds at one browser origin, through the same access
      // stub. The old worker must see the real new files on reconnect.
      priorServer = await preview({
        configFile: false, build: {outDir}, preview: { host: "127.0.0.1", port: 0, open: false },
      });
    }
    // Match the static host for both the page and the planner worker.
    const csp = readFileSync("dist/_headers","utf8").match(/Content-Security-Policy: (.+)/)[1];
    server = await preview({
      preview: { host: "127.0.0.1", port: 0, open: false },
      plugins: [
        {
          name: "simulate-previous-release",
          configurePreviewServer(s) {
            s.middlewares.use((req, res, next) => {
              res.setHeader("Content-Security-Policy",csp);
              // Vite preview has no Worker or D1. Exercise an open first visit.
              if (req.url === "/api/access") {
                res.setHeader("Content-Type", "application/json");
                res.setHeader("Cache-Control", "no-store");
                res.end(JSON.stringify({ allowed: true, closed: false, guest: false, account: false, until: Date.now() + 86400000 }));
                return;
              }
              if (req.url === "/api/session") {
                res.setHeader("Content-Type", "application/json");
                return res.end(JSON.stringify({user:null}));
              }
              if (priorServer && releasePrefix === "previous-") return priorServer.middlewares(req, res);
              if (req.url !== "/sw.js" || !releasePrefix) return next();
              res.setHeader("Content-Type", "text/javascript");
              res.end(
                sw.replace(
                  'const CACHE_NAME = "hafenkrone-precache-',
                  'const CACHE_NAME = "hafenkrone-precache-' + releasePrefix,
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
  if (!url) await checkLaunch(browser, target);
  releasePrefix = "previous-";
  const context = await browser.newContext();
  const errors = [];
  const page = async () => {
    const p = await context.newPage();
    p.setDefaultTimeout(20000);
    p.on("pageerror", (e) => errors.push(String(e)));
    p.on("console", m => {
      if (/Street planner unavailable|violates .*Content Security Policy/i.test(m.text())) errors.push(m.text());
    });
    p.on("response", (r) => {
      if (r.status() >= 400) errors.push(r.status() + " " + r.url());
    });
    return p;
  };
  const p = await page();
  if (!url) {
    const legacy = JSON.parse(scenarioFile("town"));
    delete legacy.lab;
    legacy.version = ARCHIVE_VERSION - 1;
    await p.addInitScript(
      ({ version, archive }) => {
        if (sessionStorage.getItem("seeded")) return;
        sessionStorage.setItem("seeded", "1");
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
    if (!url) await p.locator("#launch").waitFor({ state: "detached" });
    assert.equal(await p.evaluate(() => "__hk" in window || "__setCamera" in window), false);
    await p.waitForFunction(() => navigator.serviceWorker.controller);
    const keys = () =>
      p.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith("hafenkrone-precache-")));
    const before = await keys();
    assert.ok(before.length);
    if (!url) {
      if (previous) {
        const label = await p.locator(".news-version").first().innerText();
        assert.ok(!label.trim().endsWith("v" + releases[0].version), "Expected an older version");
        console.log("Upgrading", label, "to", releases[0].version);
      } else assert.ok(before.some((k) => k.includes("previous-")));
      assert.ok(
        await p.evaluate((v) => {
          const slot = (n) => "hafenkrone.voyage.v" + n + ".guest";
          return !localStorage.getItem(slot(v - 1)) && JSON.parse(localStorage.getItem(slot(v))).updatedAt === 123;
        }, ARCHIVE_VERSION),
        "legacy save migration",
      );
      await p.locator(title).click();
      await p.locator('[data-speed="1"]').click();
      await context.setOffline(true);
      await p.waitForFunction(() => !navigator.onLine);
      releasePrefix = "";
      // Reconnecting alone must discover the update. Never call update() from the test.
      await context.setOffline(false);
      const registration = await p.evaluateHandle(() => navigator.serviceWorker.ready);
      await p.waitForFunction((reg) => !!reg.waiting, registration);
      assert.ok((await keys()).length === 2, "previous cache retained during play");
      await p.locator('[data-speed="0"]').click();
      assert.equal(await p.locator(title).count(), 0);

      // A second tab at its title cannot take over a running island.
      const second = await page();
      await second.goto(target.href);
      await second.locator(title).waitFor();
      assert.equal(await second.evaluate(async () => {
        const worker = (await navigator.serviceWorker.ready).waiting;
        if (!worker) return "unexpected activation";
        const { port1, port2 } = new MessageChannel();
        return new Promise((resolve) => {
          port1.onmessage = (event) => resolve(event.data);
          worker.postMessage({ type: "hk:alone" }, [port2]);
        });
      }), false);
      await second.close();

      // A failed local write must leave the previous version usable.
      await p.evaluate(() => {
        const put = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key.startsWith("hafenkrone.voyage.")) throw new DOMException("Full", "QuotaExceededError");
          put.call(this, key, value);
        };
        window.restoreStorage = () => { Storage.prototype.setItem = put; };
      });
      const home = async () => {
        await p.locator('[data-modal="menu"]').click();
        await p.locator('[data-action="title"][data-id="home"]').click();
      };
      await home();
      await p.locator(".toast-error").waitFor();
      assert.equal((await keys()).length, 2);
      await p.evaluate(() => window.restoreStorage());
      await p.locator(title).click();
      await p.locator('[data-speed="2"]').click();
      const reloaded = p.waitForEvent("framenavigated", (frame) => frame === p.mainFrame());
      await home();
      await reloaded;
      await p.locator(title).waitFor();
      await p.locator("#launch").waitFor({ state: "detached" });
      await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      const next = await keys();
      assert.equal(next.length, 1, JSON.stringify(next));
      assert.ok(!before.includes(next[0]), "Previous build retired");
      assert.ok(!next[0].includes("previous-"));

      // Another release while the captain stays on the title should load
      // without a tap, without closing the app and without a manual refresh.
      await context.setOffline(true);
      await p.waitForFunction(() => !navigator.onLine);
      releasePrefix = "next-";
      const automatic = p.waitForEvent("framenavigated", (frame) => frame === p.mainFrame());
      await context.setOffline(false);
      await automatic;
      await p.locator(title).waitFor();
      await p.locator("#launch").waitFor({ state: "detached" });
      assert.ok((await keys()).some((key) => key.includes("next-")));
      await p.locator(title).click();
      await p.locator('[data-speed="2"][aria-pressed="true"]').waitFor();
    }
    await context.setOffline(true);
    await p.reload({ waitUntil: "domcontentloaded" });
    if (!url) {
      await p.locator("#launch").waitFor({ state: "detached" });
      await checkNotes(p);
      await p.reload({ waitUntil: "domcontentloaded" });
      await p.locator(title).waitFor();
      assert.equal(await p.locator(".news-link .news-badge").count(), 0);
    }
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
    if (!url) {
      await p.locator('[data-modal="menu"]').click();
      await p.locator(".news-link").click();
      await p.locator(".modal-news .icon-btn").click();
      await p.locator("#modal-title-menu").waitFor();
      await p.keyboard.press("Escape");
      // The offline upgrade must still be able to plan routes for a legacy
      // save and display its new, interactive household itinerary.
      await p.locator('[aria-keyshortcuts="m"][data-modal="chart"]').click();
      await p.locator('[data-action="visit"][data-id="routes"]').click();
      await p.locator('[data-action="visit-control"][data-id="person"]').click();
      await p.locator(".street-stops button").first().waitFor();
      await p.locator('[data-action="visit-control"][data-id="exit"]').click();
      assert.ok(await p.evaluate(async () => {
        const cache = await caches.open((await caches.keys()).find(k=>k.startsWith("hafenkrone-precache-")));
        return (await cache.keys()).some(r=>r.url.includes("/planner.worker-"));
      }), "the planner worker is available offline");
      await checkLanguages(p);
    }
    assert.deepEqual(errors, []);
    console.log(
      url
        ? "Deployment offline smoke passed"
        : "Production isolation, save migration, reconnect, deferred update, offline play and pause passed",
      Math.round(performance.now() - start),
      "ms",
    );
  }
} finally {
  await browser?.close();
  if (server) await server.close();
  if (priorServer) await priorServer.close();
}
