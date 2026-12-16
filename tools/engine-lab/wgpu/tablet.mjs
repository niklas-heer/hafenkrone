// Exercise the same controls an iPad player uses. This is desktop WebKit.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { webkit } from "playwright";
import { preview } from "vite";
import { sizes } from "../../browser-kit.mjs";

// Opt in to a short startup trace without changing the game's measurement or
// relying on the names of minified functions. All times start at navigation.
function traceLaunch() {
  const trace = window.rushLaunch = { frames: [] };
  window.Worker = class extends Worker {
    constructor(url, options) {
      super(url, options);
      if (!String(url).includes("planner.worker")) return;
      trace.plannerStarted ??= performance.now();
      this.addEventListener("message", () => { trace.planReady ??= performance.now(); }, { once: true });
    }
  };
  let last;
  requestAnimationFrame(function sample(now) {
    if (trace.timer === undefined && document.querySelector(".rush-timer")) trace.timer = now;
    if (trace.timer !== undefined) {
      if (last !== undefined) trace.frames.push({ start: last, ms: now - last });
      if (now - trace.timer >= 5000) return;
      last = now;
    }
    requestAnimationFrame(sample);
  });
}

const origin = process.argv[2];
const server = origin ? null : await preview({
  mode: "rust", build: { outDir: ".lab/rust-preview" },
  plugins: [{
    name:"local-tablet-access",
    configurePreviewServer(local) {
      local.middlewares.use("/api/access", (_req, res) => {
        res.setHeader("Content-Type","application/json");
        res.end(JSON.stringify({ allowed:true, account:false, guest:false, closed:false, until:Date.now()+86400000 }));
      });
    },
  }],
  preview: { host: "127.0.0.1", port: 0, open: false },
});
const url = new URL("?lang=en&island=rush&measure=1", origin || server.resolvedUrls.local[0]);
mkdirSync(".lab/ipad", { recursive: true });
let browser;
try {
  browser = await webkit.launch({ executablePath: process.env.WEBKIT_EXECUTABLE_PATH });
  const [width, height] = sizes.landscape;
  const page = await browser.newPage({
    viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2,
  });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("pageerror", e => console.error(e.stack));
  page.on("response", r => { if (r.status()>=400) console.warn(r.status(), r.url()); });
  if (process.env.TRACE_RUSH) await page.addInitScript(traceLaunch);
  await page.goto(url.href);
  for (const [i, engine] of ["Rust · WebGPU", "WebGL"].entries()) {
    await page.locator(".rush-timer").waitFor({ timeout: 60000 });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.renderer), engine);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.simulation), "rust");
    const result = page.locator(".rush-results");
    await result.waitFor({ timeout: 105000 });
    console.log(engine, await result.innerText());
    if (process.env.TRACE_RUSH) {
      const { frames, ...launch } = await page.evaluate(() => window.rushLaunch);
      console.log("Launch (ms)", launch, "Longest intervals in first 5 s",
        frames.sort((a, b) => b.ms - a.ms).slice(0, 5));
    }
    assert.equal(await result.locator("td").count(), 3 * (i + 1));
    await page.screenshot({path: ".lab/ipad/measure-" + i + ".png"});
    assert.deepEqual(errors, []);
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("hafenkrone.voyage."))), []);
    await page.locator("[data-compare]").tap();
  }
  await page.locator(".rush-timer").tap();
  await page.locator("dialog[open]").waitFor();
  assert.equal(await page.locator(".rush-results").count(), 0);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server?.close();
}
