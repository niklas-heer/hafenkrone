import { mkdirSync } from "node:fs";
import { frames, start, watch, withLab } from "./browser-kit.mjs";

const dir = "docs/images";
// The lab draws with Three.js unless it is asked for the renderer players see.
const engine = "wgpu-streets";
const reducedMotion = "reduce", deviceScaleFactor = 1.5;
mkdirSync(dir, { recursive: true });

await withLab(async (browser, url) => {
  // Frame the launch artwork for GitHub without starting the game.
  const banner = await browser.newPage({ viewport: { width: 1800, height: 600 }, reducedMotion });
  await banner.route("**/src/entry.ts", (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  await banner.goto(url);
  await banner.evaluate(() => Promise.all(Array.from(document.images, (img) => img.decode())));
  await banner.locator(".launch-scene").evaluate((scene) => scene.classList.add("ready"));
  await banner.addStyleTag({ content: `
    .launch-name span, .launch-course, .launch-gulls { display: none; }
    .launch-name { top: 6%; font-size: 7vw; }
    .launch-scene { width: 100%; height: 56.28vw; top: 31%; }
  ` });
  await banner.screenshot({ path: `${dir}/hafenkrone.jpg`, quality: 90 });
  await banner.close();

  async function captureOverview(lang, name) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 824 }, reducedMotion, deviceScaleFactor });
    const check = watch(page);
    await start(page, url, "research", false, lang, engine);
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

  /** Photographs a town without controls. `prepare` runs in the page before the camera moves. */
  async function captureTown(scene, shots, prepare) {
    const page = await browser.newPage({ viewport: { width: 1160, height: 700 }, reducedMotion, deviceScaleFactor });
    const check = watch(page);
    await start(page, url, scene, false, undefined, engine);
    await page.addStyleTag({ content: "#hud-root { display: none !important; }" });
    if (prepare) {
      await page.evaluate(prepare);
      await frames(page, 60);
    }
    for (const [name, hour, camera] of shots) {
      await page.evaluate(({ hour, camera }) => {
        __hk.speed(0);
        __hk.lightHour = hour;
        __hk.camera(camera);
      }, { hour, camera });
      await frames(page, 20);
      check();
      await page.screenshot({ path: `${dir}/${name}.jpg`, quality: 88 });
    }
    await page.close();
  }

  await captureTown("market", [
    ["marktplatz", 10, { targetX: 51, targetZ: 105, distance: 10, yaw: -0.9, pitchOffset: -0.05 }],
    ["leuchtfeuer", 20, { targetX: 58.6, targetZ: 118.5, distance: 14, yaw: 0.6, pitchOffset: -0.04 }],
  ]);
  await captureTown("winter", [
    ["winterhafen", 17.3, { targetX: 52, targetZ: 106, distance: 15, yaw: -0.8, pitchOffset: -0.2 }],
  ]);
  await captureTown("town", [
    ["ausstellung", 15.5, { targetX: 68.3, targetZ: 127.7, distance: 14, yaw: 0.75, pitchOffset: -0.2 }],
  ], () => {
    // Finish the harbour quarters and the floating exhibition of a guild voyage.
    const state = __hk.state(), chapters = Array.from({ length: 4 }, () => ({ option: 0, tick: 0 }));
    state.neighborhood = { version: 1, picks: { garden: chapters, craft: chapters, sail: chapters } };
    state.seed = 2_010_000_090;
    state.expedition = { stage: 5, paid: [0, 0], automatic: false, charter: "sail" };
    __hk.settle();
  });

  async function captureRoutes(lang, name) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion, deviceScaleFactor });
    page.setDefaultTimeout(90000);
    const check = watch(page);
    await start(page, url, "district", false, lang, engine);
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
