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
  await page.evaluate(() => __hk.step(200));
  await ready();
  await population();
  const freight = await page.evaluate(() => {
    const carts = districtLab.carts().filter(c => !c.arrived && !c.stationary);
    const nearby = a => carts.filter(b => Math.hypot(a.x-b.x,a.z-b.z)<5).length;
    const center = carts.sort((a,b) => nearby(b)-nearby(a))[0];
    __hk.camera({targetX:center.x,targetZ:center.z,distance:13});
    return __hk.export();
  });
  assert.ok(JSON.parse(freight).lab.district.pauses.length>0);
  await frames(page);
  await page.screenshot({path:out+"district-freight.png"});
  const haul = () => page.evaluate(() => {
    __hk.step(10);
    const {goods,carts} = __hk.state();
    return {goods,carts,pauses:JSON.parse(__hk.export()).lab.district.pauses};
  });
  const expectedHaul = await haul();
  await page.evaluate(raw => __hk.import(raw),freight);
  await ready();
  assert.deepEqual(await haul(),expectedHaul);
  await page.evaluate(() => __hk.step(180));
  await ready();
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
  assert.ok(stats.pantry>0 && stats.carts+stats.waiting>0);
  assert.ok(await page.evaluate(() => __hk.state().stats.breadProduced>0 &&
    __hk.flow("fish").used>0 && __hk.flow("bread").used>0));
  await page.evaluate(() => __hk.camera({yaw:Math.PI/4,distance:15}));
  await frames(page);
  await page.screenshot({path:out+"district.png"});

  // Reload the actual island before checking an individual delivery.
  const snapshot = await page.evaluate(() => __hk.export());
  const before = await person();
  // Compare the same live freight, sales and in-flight baskets after reload.
  const resume = () => page.evaluate(() => {
    __hk.step(120);
    const {goods,carts,stats} = __hk.state();
    return {goods,carts,stats,district:JSON.parse(__hk.export()).lab.district};
  });
  const expected = await resume();
  await page.evaluate(async raw => {await __hk.load("fresh"); __hk.import(raw);},snapshot);
  await ready();
  assert.deepEqual(await person(),before);
  assert.deepEqual(await resume(),expected);
  await ready();
  const home = await person();
  assert.equal(home.home,first.home);
  assert.ok(home.delivered && !home.token);

  const changed = await page.evaluate(async () => {
    const {toggleBuildingPause} = await import("/src/engine/simulation.ts");
    const s = __hk.state(), id = districtLab.inspect(0).job;
    const {plans,district} = engineLab;
    if (!toggleBuildingPause(s,id)) throw Error("No workshop to close");
    s.goods.bread = s.goods.fish = 0;
    __hk.step(0);
    return {id,plans,purchases:district.purchases};
  });
  await page.waitForFunction(n => engineLab.plans>n && engineLab.district,changed.plans);
  const closed = await page.evaluate(id => {
    const stats = districtLab.totals();
    for (let i=0; i<stats.size; i++) if (districtLab.inspect(i).job===id) throw Error("Closed workplace");
    return stats;
  },changed.id);
  assert.equal(closed.purchases,changed.purchases);
  await page.evaluate(() => __hk.step(6));
  await ready();
  const shortage = await page.evaluate(() => districtLab.totals());
  assert.ok(shortage.soldOut>closed.soldOut && shortage.purchases>=closed.purchases);
  await page.evaluate(() => {
    __hk.state().goods.fish=32;
    __hk.step(3);
  });
  await ready();
  const restocked = await page.evaluate(() => districtLab.totals());
  assert.ok(restocked.fishBought>shortage.fishBought && restocked.fish<32);
  assert.equal(restocked.fishBought-shortage.fishBought,32-restocked.fish);
  clean();
  await page.close();
  const dt = samples.map(s => s.dt).sort((a,b) => a-b);
  const report = {browser:browser.version(),stats,closed,ticks,p95Ms:dt[Math.ceil(dt.length*.95)-1],
    cpuMs:samples.reduce((sum,s)=>sum+s.cpu,0)/samples.length};
  console.log("Live district",report);
  writeFileSync(out+"live-district.json",JSON.stringify({...report,samples},null,2));
}
