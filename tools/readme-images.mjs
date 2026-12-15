import { mkdirSync } from "node:fs";
import { frames, start, watch, withLab } from "./browser-kit.mjs";

const dir = "docs/images";
mkdirSync(dir, { recursive: true });

await withLab(async (browser, url) => {
  // Frame the launch artwork for GitHub without starting the game.
  const banner = await browser.newPage({ viewport: { width: 1800, height: 600 }, reducedMotion: "reduce" });
  await banner.route("**/src/entry.ts", (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  await banner.goto(url);
  await banner.evaluate(() => Promise.all(Array.from(document.images, (img) => img.decode())));
  await banner.locator(".launch-scene").evaluate((scene) => scene.classList.add("ready"));
  await banner.addStyleTag({ content: `
    .launch-name span, .launch-glints i:not(:first-child) { display: none; }
    .launch-name { top: 6%; font-size: 7vw; }
    .launch-scene { width: 100%; height: 56.28vw; top: 31%; }
  ` });
  await banner.screenshot({ path: `${dir}/hafenkrone.jpg`, quality: 90 });
  await banner.close();

  const page = await browser.newPage({ viewport: { width: 1440, height: 824 }, reducedMotion: "reduce" });
  const check = watch(page);
  async function capture(name, hour, camera) {
    await page.evaluate(({ hour, camera }) => {
      __hk.speed(0);
      __hk.lightHour = hour;
      __hk.camera(camera);
    }, { hour, camera });
    await frames(page, 7);
    check();
    await page.screenshot({ path: `${dir}/${name}.jpg`, quality: 90 });
  }

  await start(page, url, "research");
  await page.evaluate(() => __hk.step(780)); // The merchant has just docked.
  await capture("kapland", 11.6, { targetX: 55.5, targetZ: 108.3, distance: 32, yaw: -0.89, pitchOffset: 0.04 });

  await page.evaluate(() => __hk.load("market"));
  await page.setViewportSize({ width: 1160, height: 700 });
  await page.addStyleTag({ content: "#hud-root { display: none !important; }" });
  await capture("marktplatz", 11.8, { targetX: 53.6, targetZ: 108.7, distance: 12, yaw: -0.8, pitchOffset: 0.01 });
  await capture("leuchtfeuer", 20, { targetX: 58.6, targetZ: 118.5, distance: 14, yaw: 0.6, pitchOffset: -0.04 });
});
