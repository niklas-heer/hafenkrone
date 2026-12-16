// node tools/engine-lab/ocean/check.mjs [--quick]
// Draws the ocean in a real browser, plays on it and compares it with the regular game.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { withLab, watch, frames, sizes } from "../../browser-kit.mjs";

const out = ".lab/ocean/", quick = process.argv.includes("--quick");
mkdirSync(out, {recursive: true});
const hours = {day: 11, sunset: 18.2, night: 23};

await withLab(async (browser, url) => {
  async function open(scenario, engine, size = "landscape", extra = "") {
    const page = await browser.newPage({viewport: {width: sizes[size][0], height: sizes[size][1]}, hasTouch: true, deviceScaleFactor: 1.5});
    const clean = watch(page);
    await page.goto(`${url}?scenario=${scenario}&panel=0&engine=${engine}${extra}`);
    await page.waitForFunction(() => window.__hk?.ready || window.__hk?.error, null, {timeout: 60000});
    assert.equal(await page.evaluate(() => __hk.error), "");
    if (engine === "ocean") await page.waitForFunction(() => window.engineLab?.draws > 0);
    return {page, clean};
  }
  async function shoot(page, name, hour, view = {}) {
    await page.evaluate(([hour, view]) => {
      __hk.lightHour = hour;
      __hk.preset("harbor");
      __hk.camera(view);
    }, [hour, view]);
    await frames(page, 6);
    await page.screenshot({path: out + name + ".png"});
  }

  const report = {};
  for (const scenario of ["fresh", "merchant"]) {
    const {page, clean} = await open(scenario, "ocean");
    for (const [name, hour] of Object.entries(hours)) {
      await shoot(page, `${scenario}-${name}`, hour, {distance: 20});
      if (!quick) await shoot(page, `${scenario}-${name}-wide`, hour, {distance: 48, yaw: 2.4});
    }
    await shoot(page, scenario + "-low", hours.sunset, {distance: 17, pitchOffset: -.5, yaw: 5.2});
    report.graphics = await page.evaluate(() => __hk.graphics());
    report[scenario] = await page.evaluate(() => window.engineLab);
    assert.equal(report[scenario].mode, "ocean");
    assert.ok(report[scenario].mirrors > 0, "The harbour has no reflection");
    clean();
    await page.close();
  }
  {
    const {page} = await open("merchant", "three");
    for (const [name, hour] of Object.entries(hours)) await shoot(page, "before-" + name, hour, {distance: 20});
    await page.close();
  }
  if (!quick) {
    // The sea must move with the island clock and hold still with it.
    const {page, clean} = await open("merchant", "ocean");
    await page.evaluate(() => { __hk.lightHour = 11; __hk.preset("harbor"); });
    const shot = () => page.locator("canvas").first().screenshot({style: "#hud,#ui,.hud{visibility:hidden!important}"});
    await frames(page, 5);
    const before = await shot();
    const draws = () => page.evaluate(() => window.engineLab.draws);
    const first = await draws();
    await page.evaluate(() => __hk.speed(1));
    await page.waitForFunction(n => window.engineLab.draws > n + 20, first);
    await page.evaluate(() => __hk.speed(0));
    await frames(page, 4);
    assert.ok(!before.equals(await shot()), "The water stood still");
    const held = await draws();
    await frames(page, 20);
    assert.equal(await draws(), held, "A paused island should not keep drawing");

    // One finger pans, the camera buttons turn, and a house needs its confirmation.
    await page.evaluate(() => __hk.preset("town"));
    await frames(page);
    const target = () => page.evaluate(() => { const raw = JSON.parse(__hk.export()); return raw.lab.camera; });
    const start = await target();
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", {type, touchPoints: type === "touchEnd" ? [] : [{x, y}]});
    await touch("touchStart", 600, 420);
    for (let i = 1; i <= 8; i++) await touch("touchMove", 600 + i * 12, 420 + i * 7);
    await touch("touchEnd");
    await frames(page, 30);
    const end = await target();
    assert.ok(Math.hypot(end.targetX - start.targetX, end.targetZ - start.targetZ) > .5, "Touch panning failed");
    const site = await page.evaluate(async () => {
      const {canPlaceBuilding} = await import("/src/engine/simulation.ts");
      const {anchorForTap} = await import("/src/ui/advice.ts");
      const state = __hk.state();
      for (const tile of state.tiles) {
        const {x, y} = anchorForTap("house", tile);
        if (!canPlaceBuilding(state, "house", x, y).ok) continue;
        __hk.camera({targetX: tile.x, targetZ: tile.y, distance: 18, pitchOffset: .36});
        return {x, y, before: state.buildings.length, tile: {x: tile.x, y: tile.y}};
      }
      throw Error("No site");
    });
    await page.locator('.dock-item[data-tool="house"]').tap();
    await frames(page);
    const spot = await page.evaluate(({tile}) => __hk.point(tile.x, tile.y), site);
    await page.touchscreen.tap(spot.x, spot.y);
    await frames(page);
    assert.equal(await page.evaluate(() => __hk.state().buildings.length), site.before);
    await page.locator('[data-action="confirm-placement"]').tap({timeout: 5000});
    await frames(page);
    assert.equal(await page.evaluate(() => __hk.state().buildings.length), site.before + 1);
    // Loading another island swaps the sea with it.
    await page.evaluate(() => __hk.load("fresh"));
    await frames(page, 5);
    clean();
    await page.close();

    // Same island and steps, same economy. Then the cost of a moving camera.
    const run = {};
    for (const [engine, extra] of [["three", ""], ["ocean", "&mirror=0"], ["ocean", ""]]) {
      const {page, clean} = await open("town", engine, "landscape", extra);
      const result = await page.evaluate(async () => {
        __hk.step(240);
        const island = structuredClone(__hk.state());
        const economy = JSON.stringify(island);
        __hk.preset("harbor");
        __hk.speed(1);
        const frame = () => new Promise(requestAnimationFrame);
        for (let i = 0; i < 40; i++) await frame();
        __hk.samples.length = 0;
        for (let i = 0; i < 180; i++) { __hk.camera({yaw: i * .012}); await frame(); }
        const s = __hk.samples.filter(s => s.drawn), mean = k => s.reduce((n, v) => n + v[k], 0) / s.length;
        const dt = s.map(v => v.dt).sort((a, b) => a - b);
        __hk.speed(0);
        return {economy, frameP95: dt[Math.floor(dt.length * .95)], cpu: mean("cpu"), calls: mean("calls"), triangles: mean("triangles")};
      });
      run[engine + extra] = result;
      clean();
      await page.close();
    }
    assert.equal(run.ocean.economy, run.three.economy, "The sea changed the economy");
    report.cost = Object.fromEntries(Object.entries(run).map(([k, {economy: _, ...v}]) => [k, v]));
    for (const size of ["portrait", "phone"]) {
      const {page, clean} = await open("merchant", "ocean", size);
      await shoot(page, "merchant-" + size, hours.sunset, {distance: 24});
      clean();
      await page.close();
    }
  }
  writeFileSync(out + "report.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
});
