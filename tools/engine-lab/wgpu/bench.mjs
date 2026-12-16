// Compare the cost of each switch on an identical orbit, then let the economy
// advance on the real island clock. Paused and playing samples stay separate.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { withLab, frames } from "../../browser-kit.mjs";
import { runFolder, json } from "../../runs.mjs";
import { buildWasm } from "../build.mjs";
import { viewport } from "../extract.mjs";
import { monitor } from "../replay.mjs";

const profiles = {
  three: {engine:"three"},
  baseline: {cpu:"legacy", split:"0", cull:"0", sea:"classic"},
  visibility: {cpu:"legacy",sea:"classic"},
  cpu: {split:"0", cull:"0", sea:"classic"},
  culled: {sea:"classic"},
  previous: {},
  full: {},
};
const {values} = parseArgs({options:{
  profiles:{type:"string",default:Object.keys(profiles).join(",")},
  scenes:{type:"string",default:"merchant,city,district"},
  frames:{type:"string",default:"240"},
  runs:{type:"string",default:"1"},
  "warm-audio":{type:"boolean",default:false},
  "no-build":{type:"boolean",default:false},
}});
const count = Number(values.frames), runs = Number(values.runs);
assert.ok(Number.isInteger(count) && count >= 60 && count <= 900);
assert.ok(Number.isInteger(runs) && runs >= 1);
const out = runFolder("street-perf");
if (values.profiles !== "three" && !values["no-build"]) buildWasm("wgpu","harbor_probe");

function summary(samples) {
  assert.equal(samples.length,count);
  assert.ok(samples.every(s=>s.drawn), "Missing camera redraw");
  const dt = samples.map(s=>s.dt).sort((a,b)=>a-b);
  const mean = key => samples.reduce((sum,s)=>sum+s[key],0)/samples.length;
  return {cpu:mean("cpu"), simulation:mean("simulation"), p95:dt[Math.ceil(count*.95)-1],
    over25:dt.filter(t=>t>25).length, fps:1000/mean("dt")};
}

async function measure(page, url, scenario, profile, run) {
  const clean = monitor(page);
  assert.ok(Object.hasOwn(profiles,profile));
  const detail = profile === "full" ? {} : {motion:"0",effects:"0",relief:"0"};
  const query = new URLSearchParams({scenario,panel:"0",engine:"wgpu-streets",...detail,...profiles[profile]});
  await page.goto(url+"?"+query);
  await page.waitForFunction(()=>window.__hk?.error || (window.__hk?.ready && !__hk.planning),null,{timeout:90000});
  const initial = await page.evaluate(scene=>{
    if (__hk.error) throw Error(__hk.error);
    __hk.hold = true;
    __hk.lightHour = 11;
    if (scene === "district") {
      __hk.step(390);
      __hk.camera({targetX:81,targetZ:76,yaw:.34,pitchOffset:.2,distance:56});
    } else if (scene === "city") {
      __hk.camera({targetX:75,targetZ:78,yaw:.7,pitchOffset:0,distance:40});
    } else {
      __hk.preset("harbor");
      __hk.camera({distance:12,yaw:.44,pitchOffset:.08});
    }
    document.getElementById("hud-root").style.visibility = "hidden";
    const {planMs, ...traffic} = __hk.streetStats();
    const {tick,seed,goods,buildings} = __hk.state();
    return {seed,tick,goods,buildings:buildings.length,traffic,pose:JSON.parse(__hk.export()).lab.camera};
  },scenario);
  if (values["warm-audio"]) {
    // Unlock the device with a real gesture outside the timed orbit. The
    // separate hitch harness measures this startup cost and checks playback.
    await page.mouse.click(20,20);
    await frames(page,10);
  }
  await frames(page,5);
  clean();
  const id = [scenario,profile,run].join("-");
  if (!run) await page.screenshot({path:out+"/"+id+".png"});
  const data = await page.evaluate(async ({count,pose})=>{
    const raf = () => new Promise(requestAnimationFrame);
    const orbit = i => __hk.camera({yaw:pose.yaw+i*.009,distance:pose.distance*(1-.18*Math.sin(Math.PI*i/count))});
    const capture = async playing => {
      for (let i=-30;i<0;i++) {orbit(i);await raf();}
      __hk.samples.length = 0;
      const start = __hk.state().tick;
      if (playing) { __hk.hold = false; __hk.speed(1); }
      const first = window.engineLab?.mirrors ?? 0;
      for (let i=0;i<count;i++) {orbit(i);await raf();}
      const end = __hk.state().tick;
      const {mirrors=0,walkers,carts,culling,cpuBypass,coastUploads,draws} = window.engineLab ?? {};
      return {start,end,mirrors:mirrors-first,walkers,carts,culling,cpuBypass,coastUploads,draws,samples:__hk.samples.slice()};
    };
    const fixed = await capture(false);
    const live = await capture(true);
    __hk.speed(0);
    return {fixed,live};
  }, {count,pose:initial.pose});
  clean();
  assert.equal(data.fixed.start,initial.tick);
  assert.equal(data.fixed.end,initial.tick);
  assert.ok(data.live.end > data.live.start, "Island clock failed to advance");
  if (profile !== "three") {
    assert.ok(data.live.draws >= 2*count);
    assert.equal(data.live.cpuBypass ?? false,profiles[profile].cpu !== "legacy");
    const {main, shadow} = data.fixed.culling;
    console.log(id, main, shadow);
    if (profiles[profile].cull === "0") assert.equal(main.skipped + shadow.skipped,0);
    if (scenario === "district") {
      assert.ok(data.fixed.walkers && data.fixed.carts);
      if (profiles[profile].cull !== "0") assert.ok(main.saved > 0);
    }
    if (!profiles[profile].sea && scenario === "merchant") assert.ok(data.fixed.mirrors > 0);
    if (profiles[profile].sea === "classic") assert.equal(data.fixed.mirrors,0);
  }
  json(out+"/"+id+".json",{initial,...data});
  const rows = Object.entries(data).map(([clock,{samples,...meta}])=>{
    const row = {scenario,profile,run,clock,...meta,...summary(samples)};
    console.log(id,clock,"cpu",row.cpu.toFixed(2),"p95",row.p95.toFixed(1),"over25",row.over25,"ticks",row.end-row.start);
    return row;
  });
  return {initial,rows};
}

await withLab(async (browser,url)=>{
  const results = [];
  for (const scene of values.scenes.split(",")) {
    assert.ok(["district","city","merchant"].includes(scene));
    let reference;
    const screenshots = new Map();
    for (let run=0;run<runs;run++) {
      const modes = values.profiles.split(",");
      if (run%2) modes.reverse();
      for (const mode of modes) {
        const page = await browser.newPage({viewport,hasTouch:true});
        try {
          const {initial,rows} = await measure(page,url,scene,mode,run);
          reference ??= initial;
          assert.deepEqual(initial,reference);
          if (!run && profiles[mode].sea === "classic") {
            const png = readFileSync(out+"/"+scene+"-"+mode+"-0.png");
            const key = profiles[mode].cpu ?? "fast";
            const sameScene = screenshots.get(key);
            if (sameScene) assert.ok(png.equals(sameScene), "Culling changed pixels in "+scene);
            screenshots.set(key,png);
          }
          results.push(...rows);
        } finally { await page.close(); }
      }
    }
  }
  const git = (...args) => execFileSync("git",args,{encoding:"utf8"}).trim();
  json(out+"/results.json",{browser:browser.version(),viewport,count,runs,warmAudio:values["warm-audio"],
    revision:git("rev-parse","HEAD"),dirty:!!git("status","--porcelain"),results});
});
