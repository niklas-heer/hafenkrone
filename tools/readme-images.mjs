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

  async function captureOverview(lang, name) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 824 }, reducedMotion: "reduce" });
    const check = watch(page);
    await start(page, url, "research", false, lang);
    await page.evaluate(() => {
      __hk.event("merchant");
      __hk.speed(0);
      __hk.lightHour = 11.6;
      __hk.camera({ targetX: 55.5, targetZ: 108.3, distance: 32, yaw: -0.89, pitchOffset: 0.04 });
    });
    const toggle = page.locator('[data-action="toggle-goal"][aria-expanded="true"]');
    if (await toggle.count()) await toggle.click();
    await frames(page, 7);
    check();
    await page.screenshot({ path: `${dir}/${name}.jpg`, quality: 90 });
    await page.close();
  }

  await captureOverview("en", "kapland-en");
  await captureOverview("de", "kapland");

  const closeUp = await browser.newPage({ viewport: { width: 1160, height: 700 }, reducedMotion: "reduce" });
  const checkCloseUp = watch(closeUp);
  async function capture(name, hour, camera) {
    await closeUp.evaluate(({ hour, camera }) => {
      __hk.speed(0);
      __hk.lightHour = hour;
      __hk.camera(camera);
    }, { hour, camera });
    await frames(closeUp, 7);
    checkCloseUp();
    await closeUp.screenshot({ path: `${dir}/${name}.jpg`, quality: 90 });
  }

  await start(closeUp, url, "market");
  await closeUp.addStyleTag({ content: "#hud-root { display: none !important; }" });
  await capture("marktplatz", 11.8, { targetX: 53.6, targetZ: 108.7, distance: 12, yaw: -0.8, pitchOffset: 0.01 });
  await capture("leuchtfeuer", 20, { targetX: 58.6, targetZ: 118.5, distance: 14, yaw: 0.6, pitchOffset: -0.04 });
  await closeUp.close();

  async function captureRoutes(lang, name) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    page.setDefaultTimeout(90000);
    const check = watch(page);
    await start(page, url, "district", false, lang);
    await page.waitForFunction(() => window.__hk.streetStats().assigned === 10000 && !__hk.planning);
    await page.evaluate(() => {
      __hk.hold = true;
      __hk.step(390);
      __hk.camera({ targetX: 81, targetZ: 76 });
      __hk.open("chart");
    });
    await frames(page);
    await page.locator('[data-action="visit"][data-id="routes"]').click();
    await frames(page);
    await page.evaluate(() => __hk.settle());
    await frames(page, 7);
    check();
    await page.screenshot({ path: `${dir}/${name}.jpg`, quality: 92 });
    await page.close();
  }

  await captureRoutes("en", "island-routes");
  await captureRoutes("de", "inselwege");
});
