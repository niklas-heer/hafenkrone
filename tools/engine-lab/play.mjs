import { frames } from "../browser-kit.mjs";
import { out, viewport } from "./extract.mjs";
import { monitor } from "./replay.mjs";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";

export async function play(browser, url, mode) {
  const page = await browser.newPage({viewport, hasTouch:true});
  const clean = monitor(page);
  await page.goto(url + "?scenario=city&panel=0&engine=" + (mode==="crowd" ? "wgpu&commute" : mode));
  await page.waitForFunction(mode => window.__hk?.ready &&
    (mode === "three" || window.engineLab?.draws > 0), mode, {timeout:60000});
  const live = await page.evaluate(async () => {
    __hk.lightHour = 11;
    __hk.camera({targetX:75, targetZ:78, distance:19});
    __hk.speed(1);
    const frame = () => new Promise(requestAnimationFrame);
    for (let i=0; i<30; i++) await frame();
    const tick = __hk.state().tick;
    __hk.samples.length = 0;
    for (let i=0; i<180; i++) {
      __hk.camera({yaw:Math.PI/4+i*.012, distance:36+24*Math.cos(i*Math.PI/90)});
      await frame();
    }
    const samples = __hk.samples.slice();
    __hk.speed(0);
    return {samples, ticks:__hk.state().tick-tick, initial:window.engineLab};
  });
  assert.ok(live.ticks>0 && live.samples.some(s => s.drawn));
  if (mode === "three-gpu") assert.equal(live.initial.backend, "webgpu");
  if (mode === "crowd") assert.ok(live.initial.moving > 1000);
  clean();
  await page.evaluate(() => __hk.camera({targetX:75,targetZ:78,distance:19,yaw:Math.PI/4}));
  await frames(page);
  await page.screenshot({path:out+"live-"+mode+".png"});

  // Pick a legal house site, then use the real build tool and confirmation.
  const site = await page.evaluate(async () => {
    const {canPlaceBuilding} = await import("/src/engine/simulation.ts");
    const {anchorForTap} = await import("/src/ui/advice.ts");
    const state = __hk.state();
    for (const tile of state.tiles) {
      const {x,y} = anchorForTap("house",tile);
      if (x<40 || y<70 || !canPlaceBuilding(state,"house",x,y).ok) continue;
      __hk.camera({targetX:tile.x,targetZ:tile.y,distance:18,pitchOffset:.36});
      return {x,y,before:state.buildings.length};
    }
    throw Error("No site");
  });
  await frames(page);
  await page.locator('.dock-item[data-tool="house"]').tap();
  await frames(page);
  await page.touchscreen.tap(590,410);
  await frames(page);
  assert.equal(await page.evaluate(() => __hk.state().buildings.length),site.before);
  await page.locator('[data-action="confirm-placement"]').tap({timeout:5000});
  await frames(page);
  const house = await page.evaluate(({x,y}) =>
    __hk.state().buildings.find(b => b.type==="house" && b.x===x && b.y===y),site);
  assert.ok(house, "Placement missed its tile");
  await page.evaluate(() => __hk.step(120));
  await frames(page,5);
  live.edited = await page.evaluate(() => window.engineLab);
  const restored = await page.evaluate(async id => {
    const raw = __hk.export();
    await __hk.load("fresh");
    __hk.import(raw);
    const b = __hk.state().buildings.find(b => b.id===id);
    if (__hk.selected() !== null) throw Error("Expected no initial selection");
    __hk.camera({targetX:b.x+.5, targetZ:b.y+.5, distance:12, pitchOffset:.43});
    return b.buildProgress;
  },house.id);
  assert.equal(restored,100);
  await frames(page,5);
  await page.touchscreen.tap(590,410);
  await frames(page,5);
  assert.equal(await page.evaluate(() => __hk.selected()),house.id);
  if (mode === "wgpu-streets") {
    const pick = await page.evaluate(() => window.engineLab.picking);
    assert.ok(pick.queries && pick.hits, "the tap did not hit a building in Rust");
    assert.ok(pick.targets > 0 && pick.targets < site.before, "first tap uploaded the whole city");
    console.log("First tap", pick);
  }
  clean();
  await page.close();
  const dt = live.samples.map(s => s.dt).sort((a,b) => a-b);
  const summary = {mode, ticks:live.ticks, p95Ms:dt[Math.ceil(dt.length*.95)-1],
    cpuMs:live.samples.reduce((sum,s) => sum+s.cpu,0)/dt.length, initial:live.initial, edited:live.edited};
  console.log("Live",summary);
  writeFileSync(out+"live-"+mode+".json", JSON.stringify({...summary,samples:live.samples},null,2));
}
