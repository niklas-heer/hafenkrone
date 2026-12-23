import { chromium } from "playwright";
import { createServer } from "vite";
import { existsSync } from "node:fs";
import assert from "node:assert/strict";
export const sizes = {
  desktop: [1440, 900],
  landscape: [1180, 820],
  portrait: [820, 1180],
  phone: [390, 844],
};
export function launch() {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  return chromium.launch({
    executablePath: process.env.HK_BROWSER || (existsSync(chrome) ? chrome : undefined),
    args: ["--enable-unsafe-swiftshader", "--mute-audio"],
  });
}
// WebKit has no Chromium mute switch. Use the game's master switch in
// the isolated test profile before boot, including after a comparison reload.
export function muteTestPage(page) {
  return page.addInitScript(() => localStorage.setItem("hafenkrone.sound.enabled.v1", "false"));
}
export async function withLab(test) {
  const server = await createServer({
    mode: "lab",
    server: { host: "127.0.0.1", port: 0, open: false, hmr: false },
  });
  let browser;
  try {
    await server.listen();
    browser = await launch();
    await test(browser, server.resolvedUrls.local[0]);
  } finally {
    await browser?.close();
    await server.close();
  }
}
export function watch(page) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.stack));
  page.on("console", (m) => {
    if (m.type() === "error" || /shader error|INVALID_OPERATION|WebGL: CONTEXT_LOST/i.test(m.text()))
      errors.push(m.text());
  });
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.status() + " " + r.url());
  });
  return () => assert.deepEqual(errors, []);
}
export async function frames(page, n = 3) {
  await page.evaluate(
    (n) =>
      new Promise((resolve) => {
        function tick() {
          if (--n <= 0) resolve();
          else requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      }),
    n,
  );
}
export async function start(page, url, scene = "fresh", panel = false, lang, engine) {
  const query = new URLSearchParams({panel: String(Number(panel)), scenario: scene});
  if (lang) query.set("lang", lang);
  if (engine) query.set("engine", engine);
  await page.goto(url + "?" + query);
  await page.waitForFunction(() => window.__hk?.ready || window.__hk?.error, null, { timeout: 60000 });
  assert.equal(await page.evaluate(() => window.__hk.error), "");
  if (lang) assert.equal(await page.locator("html").getAttribute("lang"), lang);
  await frames(page);
}
