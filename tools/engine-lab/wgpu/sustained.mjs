// Time the packaged game without enabling lab globals or changing game code.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { webkit } from "playwright";
import { preview } from "vite";
import { muteTestPage, sizes } from "../../browser-kit.mjs";

const origin = process.argv[2];
const server = origin ? null : await preview({
  mode: "rust", build: { outDir: ".lab/rust-preview" },
  preview: { host: "127.0.0.1", port: 0, open: false },
});
const url = new URL("?lang=en&island=rush", origin || server.resolvedUrls.local[0]);
const out = ".lab/ipad/rush-" + Date.now() + ".json";
mkdirSync(".lab/ipad", { recursive: true });

function probe() {
  const raf = window.requestAnimationFrame.bind(window);
  const write = GPUQueue.prototype.writeBuffer;
  let active = false, writes = 0, callbackMs = 0, last, action;
  const rows = [];
  GPUQueue.prototype.writeBuffer = function (...args) {
    if (active) writes++;
    return write.apply(this, args);
  };
  window.requestAnimationFrame = fn => raf(stamp => {
    if (!active) return fn(stamp);
    const start = performance.now();
    try { return fn(stamp); }
    finally { callbackMs += performance.now() - start; }
  });
  // Register this before the game loop, so each row covers the callbacks
  // between two display timestamps, including the frame that ran long.
  function sample(stamp) {
    if (active) {
      if (last) {
        last.dt = stamp - last.stamp;
        last.callbackMs = callbackMs;
        last.writes = writes;
        rows.push(last);
      }
      const canvas = document.querySelector("#wgpu-view");
      last = { stamp, action, width: canvas?.width, height: canvas?.height };
      writes = callbackMs = 0;
    }
    raf(sample);
  }
  raf(sample);
  window.rushProbe = {
    start() { active = true; action = "resume"; },
    mark(label) { action = label; },
    finish() { active = false; return rows; },
  };
}

let browser;
try {
  browser = await webkit.launch({ executablePath: process.env.WEBKIT_EXECUTABLE_PATH });
  const [width, height] = sizes.landscape;
  const page = await browser.newPage({
    viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2,
    serviceWorkers: "block",
  });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  if (server) await page.route("**/api/access", r => r.fulfill({ json: {
    allowed: true, account: false, guest: false, closed: false, until: Date.now() + 86400000,
  } }));
  await page.addInitScript(probe);
  await muteTestPage(page);
  await page.goto(url.href);
  await page.locator("#launch").waitFor({ state: "detached" });
  const renderer = () => page.evaluate(() => document.documentElement.dataset.renderer);
  assert.equal(await renderer(), "Rust · WebGPU");
  await page.evaluate(() => window.rushProbe.start());
  await page.locator('[data-speed="1"]').tap();
  for (let round = 1; round <= 7; round++) {
    if (round === 3 || round === 4) {
      await page.evaluate(() => window.rushProbe.mark("turn screen"));
      await page.setViewportSize(round === 3 ? { width: height, height: width } : { width, height });
    }
    for (const [op, dir] of [["rotate", 1], ["zoom", -1], ["rotate", -1], ["zoom", 1]]) {
      await page.evaluate(label => window.rushProbe.mark(label), [round, op, dir].join(" "));
      await page.locator(`.camera-quick [data-action="${op}"][data-direction="${dir}"]`).tap();
      await page.waitForTimeout(6000);
    }
    await page.locator('[data-speed="1"][aria-pressed="true"]').waitFor();
    assert.equal(await renderer(), "Rust · WebGPU");
  }
  const rows = await page.evaluate(() => window.rushProbe.finish());
  assert.ok(rows.length && rows.some(row => row.writes));
  const times = rows.map(r => r.dt).sort((a,b) => a-b);
  const summary = {
    browser: browser.version(), frames: rows.length, p95: times[Math.floor(times.length * .95)],
    max: times.at(-1), over100: times.filter(t => t > 100).length,
    writesPerFrame: rows.reduce((n,r) => n + r.writes, 0) / rows.length,
  };
  writeFileSync(out, JSON.stringify({ url, summary, errors, rows }));
  console.log(out, summary, rows.filter(r => r.dt > 100).slice(0, 10));
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server?.close();
}
