// Exercise the real models, weather and island clock in both renderers.
import assert from "node:assert/strict";
import { frames, withLab } from "../../browser-kit.mjs";
import { runFolder, json } from "../../runs.mjs";
import { buildWasm } from "../build.mjs";
import { viewport } from "../extract.mjs";
import { monitor } from "../replay.mjs";

const out = runFolder("animation");
buildWasm("wgpu","harbor_probe");

async function inspect(browser, url, engine) {
  const page = await browser.newPage({viewport,hasTouch:true});
  const clean = monitor(page);
  page.setDefaultTimeout(90000);
  await page.goto(url+"?scenario=merchant&panel=0&engine="+engine);
  const ready = async () => {
    await page.waitForFunction(()=>window.__hk?.error || (window.__hk?.ready && !__hk.planning));
    await page.evaluate(()=>{
      if (__hk.error) throw Error(__hk.error);
      __hk.hold=true;
      document.getElementById("hud-root").style.visibility="hidden";
    });
  };
  await ready();
  const report = {};
  async function shot(name) {
    await frames(page,6);
    clean();
    const snap = await page.evaluate(()=>{
      const {tick,seed,population,goods,trader} = __hk.state();
      const {motion,effects,draws} = window.engineLab ?? {};
      return {state:{tick,seed,population,goods,phase:trader.phase},motion,effects,draws};
    });
    report[name] = snap;
    const image = await page.screenshot({path:out+"/"+engine+"-"+name+".png"});
    console.log(engine,name,snap.state.tick,snap.motion?.instances,snap.effects?.groups);
    return image;
  }
  await page.evaluate(()=>{
    __hk.lightHour=22;
    __hk.preset("harbor");
    __hk.camera({distance:12,yaw:.44,pitchOffset:.08});
  });
  const held = await shot("night");
  await frames(page,8);
  assert.ok(held.equals(await page.screenshot()),"A paused scene moved");
  await page.evaluate(()=>__hk.step(4));
  const later = await shot("later");
  assert.ok(!held.equals(later),"The island did not animate");
  await page.evaluate(async ()=>{
    const {TRADER_DOCK_TICKS} = await import("/src/engine/buildings.ts");
    __hk.lightHour=11;
    __hk.step(TRADER_DOCK_TICKS-__hk.state().trader.phaseTicks+5);
    __hk.camera({distance:19,yaw:.55,pitchOffset:.2});
  });
  await shot("sailing");
  assert.equal(report.sailing.state.phase,"departing");
  await page.evaluate(()=>__hk.load("town"));
  await ready();
  await page.evaluate(()=>{
    const mill = __hk.state().buildings.find(b=>b.type==="windmill");
    __hk.lightHour=11;
    if (mill) __hk.camera({targetX:mill.x+.5,targetZ:mill.y+.5,yaw:.72,distance:11,pitchOffset:.1});
  });
  await shot("town");
  await page.evaluate(()=>__hk.step(3));
  await shot("work");
  await page.evaluate(()=>__hk.load("fresh"));
  await ready();
  await page.evaluate(()=>{__hk.preset("harbor");__hk.step(330-__hk.state().tick);});
  await shot("shower");
  await page.evaluate(()=>__hk.step(60));
  await shot("rainbow");
  clean();
  await page.close();
  json(out+"/"+engine+".json",report);
  return report;
}

await withLab(async (browser,url)=>{
  const rust = await inspect(browser,url,"wgpu-streets");
  const webgl = await inspect(browser,url,"three");
  for (const name in rust) assert.deepEqual(rust[name].state,webgl[name].state);
  const night = rust.night.effects.groups;
  assert.ok(night["lighthouse-beam"] && night["lantern-pools"] && night["chimney-smoke-puffs"]);
  assert.ok(rust.sailing.effects.groups["bay-trader-wake-plumes"]);
  assert.ok(rust.town.motion.instances && rust.work.motion.posed);
  assert.ok(rust.shower.effects.groups["fine-rain"]);
  assert.ok(rust.rainbow.effects.groups.rainbow);
  console.log("Matched clock, goods and population across all captures");
});
