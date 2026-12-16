// Exercise the same controls an iPad player uses. This is desktop WebKit.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { webkit } from "playwright";
import { preview } from "vite";
import { sizes } from "../../browser-kit.mjs";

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
  await page.goto(url.href);
  for (const [i, engine] of ["Rust · WebGPU", "WebGL"].entries()) {
    await page.locator(".rush-timer").waitFor({ timeout: 60000 });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.renderer), engine);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.simulation), "rust");
    const result = page.locator(".rush-results");
    await result.waitFor({ timeout: 105000 });
    console.log(engine, await result.innerText());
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
