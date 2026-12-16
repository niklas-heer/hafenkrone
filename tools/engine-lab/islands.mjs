import { parseArgs } from "node:util";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { frames, withLab } from "../browser-kit.mjs";
import { runFolder, json } from "../runs.mjs";
import { monitor } from "./replay.mjs";
import { viewport } from "./extract.mjs";
import { buildWasm } from "./build.mjs";
import { report } from "./report.mjs";

const modes = ["three", "grove", "ocean", "three-gpu", "wgpu", "wgpu-streets"];
const scenes = ["city", "merchant", "district"];
const { values } = parseArgs({options:{
  modes:{type:"string", default:modes.join(",")},
  scenes:{type:"string", default:scenes.join(",")},
  frames:{type:"string", default:"180"},
}});
const count = Number(values.frames);
assert.ok(Number.isInteger(count) && count >= 10 && count <= 900);
const out = runFolder("render-lab");

// Read the composited screenshot. A successful draw can still leave the island
// black if the backend loaded different light classes or discarded a pipeline.
async function daylight(page, png) {
  const {mean, spread} = await page.evaluate(async data => {
    const bytes = Uint8Array.fromBase64(data);
    const bitmap = await createImageBitmap(new Blob([bytes], {type:"image/png"}));
    const context = new OffscreenCanvas(64,48).getContext("2d");
    context.drawImage(bitmap,0,0,64,48);
    bitmap.close();
    const pixels = context.getImageData(0,0,64,48).data;
    let total = 0, squares = 0;
    for (let i=0; i<pixels.length; i+=4) {
      const light = (pixels[i]+2*pixels[i+1]+pixels[i+2])/4;
      total += light;
      squares += light*light;
    }
    const mean = total/(64*48);
    return {mean, spread:Math.sqrt(squares/(64*48)-mean*mean)};
  }, png.toString("base64"));
  assert.ok(mean>35 && mean<225 && spread>10, "Check daylight exposure and contrast in "+out+" ("+mean+", "+spread+")");
  return {mean, spread};
}

// Use the same town, fixed island clock and camera poses. Keep cold setup,
// screenshots and the interactive touch check outside the timed interval.
async function measure(page, url, mode, scene) {
  const clean = monitor(page);
  page.setDefaultTimeout(90000);
  const started = performance.now();
  await page.goto(url + "?" + new URLSearchParams({scenario:scene, panel:"0",engine:mode}));
  await page.waitForFunction(() => window.__hk?.error || (window.__hk?.ready && !__hk.planning));
  assert.equal(await page.evaluate(() => __hk.error), "");
  await page.evaluate(scene => {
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
  },scene);
  await frames(page, 5);
  clean();
  const readyMs = performance.now()-started;
  const shot = suffix => page.screenshot({path:out+"/"+mode+"-"+scene+suffix+".png"});
  const exposure = await daylight(page, await shot(""));
  const raw = await page.evaluate(async count => {
    const {camera:pose} = JSON.parse(__hk.export()).lab;
    const frame = () => new Promise(requestAnimationFrame);
    const draws = () => window.engineLab?.draws ?? 0;
    for (let i = 0; i < 30; i++) {
      __hk.camera({yaw:pose.yaw+(i-30)*.009});
      await frame();
    }
    const before = draws(), startTick = __hk.state().tick;
    __hk.samples.length = 0;
    for (let i = 0; i < count; i++) {
      __hk.camera({yaw:pose.yaw+i*.009, distance:pose.distance*(1-.18*Math.sin(Math.PI*i/count))});
      await frame();
    }
    const samples = __hk.samples.slice();
    const {seed, tick, buildings} = __hk.state();
    const {backend,adapter,walkers,carts,trees,characters,uploadBytes,textures,mirrors,mirrorSize} = window.engineLab ?? {};
    return {startTick,tick,seed,buildings:buildings.length,pose,samples,backend,adapter,walkers,carts,trees,
      characters,uploadBytes,textures,mirrors,mirrorSize,
      draws:draws()-before, traffic:__hk.streetStats()};
  }, count);
  clean();
  assert.equal(raw.startTick,raw.tick);
  if (mode === "three-gpu") assert.equal(raw.backend, "webgpu", "WebGL fallback cannot time WebGPU");
  if (mode === "wgpu" || mode === "wgpu-streets") assert.ok(raw.textures > 0, "Rust texture atlas is empty");
  if (mode === "ocean" && scene === "merchant") assert.ok(raw.mirrors > 0, "Missing harbour reflection");
  assert.equal(raw.samples.length,count);
  assert.ok(raw.samples.every(s=>s.drawn), "Missing redraw during orbit");
  if (mode !== "three") assert.ok(raw.draws >= count, mode + " did not submit every frame");
  if (mode === "grove" && scene === "district") {
    assert.ok(raw.walkers > 0 && raw.trees > 0 && raw.traffic.assigned >= 10000);
    assert.equal(raw.uploadBytes,raw.walkers*48);
  }
  if (mode === "wgpu-streets" && scene === "district") {
    assert.ok(raw.walkers > 0 && raw.traffic.assigned >= 10000, "wgpu-streets missing district shoppers");
    const detail = raw.characters ?? {walkers:0, carts:0, uploadBytes:0};
    const compact = raw.walkers + raw.carts - detail.walkers - detail.carts;
    assert.equal(raw.uploadBytes, compact * 48 + detail.uploadBytes);
  }
  if (scene === "merchant") {
    for (const hour of [18.5,22]) {
      await page.evaluate(h => {__hk.lightHour = h; __hk.preset("harbor");__hk.camera({distance:12,yaw:.44,pitchOffset:.08});},hour);
      await frames(page,4);
      await shot("-"+hour);
    }
  }
  await page.evaluate(() => {document.getElementById("hud-root").style.visibility = "";});
  await page.locator('.camera-quick [data-action="zoom"][data-direction="-1"]').tap();
  await frames(page,4);
  const zoom = await page.evaluate(()=>JSON.parse(__hk.export()).lab.camera.distance);
  assert.ok(zoom < raw.pose.distance,"Touch zoom failed");
  clean();
  const {samples, ...settings} = raw;
  const dt = samples.map(s => s.dt).sort((a,b) => a-b);
  const mean = name => samples.reduce((sum,s)=>sum+s[name],0)/samples.length;
  const summary = {mode,scene,readyMs,exposure,cpuMs:mean("cpu"),p95Ms:dt[Math.ceil(dt.length*.95)-1],
    over25:dt.filter(t=>t>25).length, ...settings};
  json(out+"/"+mode+"-"+scene+".json",{...summary,samples});
  console.log(mode,scene,"mean CPU",summary.cpuMs.toFixed(2),"ms, p95 frame interval",summary.p95Ms.toFixed(2),"ms",raw.backend ?? "");
  return summary;
}

const selected = values.modes.split(",");
if (selected.includes("wgpu")) {
  buildWasm("crowd","harbor_crowd");
  buildWasm("wgpu","harbor_probe");
} else if (selected.includes("wgpu-streets")) {
  buildWasm("wgpu","harbor_probe");
}
await withLab(async (browser,url) => {
  const results=[];
  const stripTiming = t => {
    if (!t) return t;
    const { planMs: _planMs, ...rest } = t;
    return rest;
  };
  for (const scene of values.scenes.split(",")) {
    assert.ok(scenes.includes(scene), "Unknown scene "+scene);
    let reference, streetReference;
    for (const mode of selected) {
      assert.ok(modes.includes(mode), "Unknown mode "+mode);
      // The legacy Rust district uses an experimental economy with a different
      // timetable. Use wgpu-streets for production street-planner parity.
      if (mode === "wgpu" && scene === "district") continue;
      const page = await browser.newPage({viewport, hasTouch:true});
      try {
        const row = await measure(page,url,mode,scene);
        const identity = [row.tick,row.seed,row.buildings,row.pose];
        reference ??= identity;
        assert.deepEqual(identity, reference);
        if (mode !== "wgpu") {
          const streetCounts = stripTiming(row.traffic);
          streetReference ??= streetCounts;
          assert.deepEqual(streetCounts, streetReference, `${mode} diverged from production street stats on ${scene}`);
        }
        results.push(row);
      } finally { await page.close(); }
    }
  }
  assert.ok(results.length, "No comparable scenes selected");
  const data = {browser:browser.version(),viewport,count,
    revision:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),
    dirty:!!execFileSync("git",["status","--porcelain"],{encoding:"utf8"}).trim(),results};
  json(out+"/results.json",data);
  report(out,data);
});
