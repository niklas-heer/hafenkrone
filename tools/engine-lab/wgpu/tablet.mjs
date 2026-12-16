// Exercise the same controls an iPad player uses. This is desktop WebKit.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { webkit } from "playwright";
import { preview } from "vite";
import { muteTestPage, sizes } from "../../browser-kit.mjs";

// Trace the whole run without changing the game's measurement or
// relying on the names of minified functions. Launch times start at navigation.
// Intervals and canvas changes are relative to the market timer.
function traceLaunch() {
  const trace = window.rushLaunch = { frames: [], resizes: [] };
  window.Worker = class extends Worker {
    constructor(url, options) {
      super(url, options);
      if (!String(url).includes("planner.worker")) return;
      trace.plannerStarted ??= performance.now();
      this.addEventListener("message", () => { trace.planReady ??= performance.now(); }, { once: true });
    }
  };
  let last, observer, timer;
  requestAnimationFrame(function sample(now) {
    timer ??= document.querySelector(".rush-timer");
    if (timer && trace.timer === undefined) {
      trace.timer = now;
      const canvas = document.querySelector("#wgpu-view") ?? document.querySelector("#game-canvas");
      const record = () => trace.resizes.push({ at: performance.now() - trace.timer, width: canvas.width, height: canvas.height });
      record();
      observer = new MutationObserver(record);
      observer.observe(canvas, { attributeFilter: ["width", "height"] });
    }
    if (trace.timer !== undefined) {
      if (!timer.isConnected) {
        observer.disconnect();
        return;
      }
      if (last !== undefined) trace.frames.push({ start: last, ms: now - last });
      last = now;
    }
    requestAnimationFrame(sample);
  });
}

const webglOnly = process.argv.includes("--webgl");
const overlay = process.argv.includes("--overlay");
const origin = process.argv.slice(2).find(arg => !arg.startsWith("--"));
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
if (webglOnly) url.searchParams.set("engine", "webgl");
if (overlay) url.searchParams.set("perf", "details");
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
  await muteTestPage(page);
  if (process.env.TRACE_RUSH) await page.addInitScript(traceLaunch);
  await page.goto(url.href);
  const engines = webglOnly ? ["WebGL"] : ["Rust · WebGPU", "WebGL"];
  for (const [i, engine] of engines.entries()) {
    await page.locator(".rush-timer").waitFor({ timeout: 60000 });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.renderer), engine);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.simulation), "rust");
    if (overlay) {
      await page.waitForFunction(() => document.querySelector(".meter-line")?.getAttribute("d"));
      assert.match(await page.locator(".meter-device").innerText(), engine === "WebGL" ? /^WebGL / : /^WebGPU /);
      assert.match(await page.locator(".frame-meter strong").innerText(), /^\d+ FPS$/);
    }
    const result = page.locator(".rush-results");
    await result.waitFor({ timeout: 105000 });
    console.log(engine, await result.innerText());
    if (process.env.TRACE_RUSH) {
      const { frames, ...launch } = await page.evaluate(() => window.rushLaunch);
      console.log("Launch and resizes (ms)", launch, "Longest intervals (ms from start)",
        frames.sort((a, b) => b.ms - a.ms).slice(0, 8)
          .map(({start, ms}) => ({ at: start - launch.timer, ms })));
    }
    assert.equal(await result.locator("td").count(), 3 * (i + 1));
    await page.screenshot({path: ".lab/ipad/measure-" + (webglOnly ? "webgl" : i) + ".png"});
    assert.deepEqual(errors, []);
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("hafenkrone.voyage."))), []);
    if (!webglOnly) await page.locator("[data-compare]").tap();
  }
  if (!webglOnly) {
    await page.locator(".rush-timer").tap();
    await page.locator("dialog[open]").waitFor();
    assert.equal(await page.locator(".rush-results").count(), 0);
    assert.deepEqual(errors, []);
  }
} finally {
  await browser?.close();
  await server?.close();
}
