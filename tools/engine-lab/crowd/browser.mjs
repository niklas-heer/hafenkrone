import { frames } from "../../browser-kit.mjs";
import { out, viewport } from "../extract.mjs";
import { monitor } from "../replay.mjs";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";

export async function playDistrict(browser,url) {
  const page = await browser.newPage({viewport,hasTouch:true});
  const clean = monitor(page);
  await page.goto(url+"?scenario=district&engine=wgpu&panel=0");
  const ready = async () => {
    await frames(page,4);
    await page.waitForFunction(() => window.engineLab?.district,null,{timeout:60000});
    clean();
  };
  await ready();
  const population = async () => assert.equal(
    await page.evaluate(() => engineLab.district.size+engineLab.district.unserved),
    await page.evaluate(() => __hk.state().buildings.reduce((n,b) => n+b.residents,0)));
  const person = () => page.evaluate(() => districtLab.inspect(0));
  const first = await person();
  assert.equal(await page.evaluate(() => engineLab.district.size),10000);
  await page.locator("#district summary").tap();
  await page.locator("#district button").tap();
  await frames(page);
  await page.evaluate(() => __hk.step(390));
  await ready();
  await population();
  const {samples,stats,ticks} = await page.evaluate(async () => {
    __hk.camera({targetX:75,targetZ:86,distance:20,pitchOffset:.15});
    __hk.speed(1);
    const frame = () => new Promise(requestAnimationFrame);
    for (let i=0; i<30; i++) await frame();
    const start = __hk.state().tick;
    __hk.samples.length = 0;
    for (let i=0; i<180; i++) {
      __hk.camera({yaw:Math.PI/4+i*.012, distance:36+24*Math.cos(i*Math.PI/90)});
      await frame();
    }
    const samples = __hk.samples.slice();
    __hk.speed(0);
    return {samples,stats:engineLab.district,ticks:__hk.state().tick-start};
  });
  assert.ok(ticks>0 && stats.walking>0 && stats.shopping>0 && stats.delivered>0);
  await page.evaluate(() => __hk.camera({yaw:Math.PI/4,distance:15}));
  await frames(page);
  await page.screenshot({path:out+"district.png"});

  // Reload the actual island before checking an individual delivery.
  const snapshot = await page.evaluate(() => __hk.export());
  const before = await person();
  await page.evaluate(async raw => {await __hk.load("fresh"); __hk.import(raw);},snapshot);
  await ready();
  assert.deepEqual(await person(),before);
  await page.evaluate(() => __hk.step(120));
  await ready();
  const home = await person();
  assert.equal(home.home,first.home);
  assert.ok(home.delivered && !home.token);

  const changed = await page.evaluate(async () => {
    const {toggleBuildingPause} = await import("/src/engine/simulation.ts");
    const s = __hk.state(), id = districtLab.inspect(0).job;
    const plans = engineLab.plans;
    if (!toggleBuildingPause(s,id)) throw Error("No workshop to close");
    s.goods.bread = s.goods.fish = 0;
    __hk.step(0);
    return {id,plans};
  });
  await page.waitForFunction(n => engineLab.plans>n && engineLab.district,changed.plans);
  const closed = await page.evaluate(id => {
    const stats = districtLab.totals();
    for (let i=0; i<stats.size; i++) if (districtLab.inspect(i).job===id) throw Error("Closed workplace");
    return stats;
  },changed.id);
  assert.ok(closed.size>0 && closed.soldOut>0 && closed.purchases===0);
  clean();
  await page.close();
  const dt = samples.map(s => s.dt).sort((a,b) => a-b);
  const report = {browser:browser.version(),stats,closed,ticks,p95Ms:dt[Math.ceil(dt.length*.95)-1],
    cpuMs:samples.reduce((sum,s)=>sum+s.cpu,0)/samples.length};
  console.log("Live district",report);
  writeFileSync(out+"live-district.json",JSON.stringify({...report,samples},null,2));
}
