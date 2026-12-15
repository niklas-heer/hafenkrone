// Capture the shell without starting a game. The native iPad still and the
// responsive page share artwork, typography and device-specific framing.
import { mkdirSync } from "node:fs";
import { launchImages } from "../src/pwa/ipad.ts";
import { withLab } from "./browser-kit.mjs";

mkdirSync("public/launch/ipad", { recursive: true });
await withLab(async (browser, url) => {
  const page = await browser.newPage({ deviceScaleFactor: 2, reducedMotion: "reduce" });
  await page.route("**/src/entry.ts", (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  for (const { width, height, href } of launchImages) {
    await page.setViewportSize({ width, height });
    await page.goto(url);
    await page.evaluate(() => Promise.all(Array.from(document.images, (img) => img.decode())));
    await page.locator(".launch-scene").evaluate((scene) => scene.classList.add("ready"));
    await page.locator("#launch").screenshot({ path: "public" + href, quality: 80 });
  }
});
