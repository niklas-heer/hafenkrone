import { buildWasm, cargo, run } from "./build.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { buildBusyCity } from "../../src/dev/city.ts";
import { withLab } from "../browser-kit.mjs";
import { extract, out } from "./extract.mjs";
import { compare } from "./replay.mjs";
import { play } from "./play.mjs";
import { fixture, verify } from "./crowd/check.mjs";
import { playDistrict } from "./crowd/browser.mjs";

const root = "tools/engine-lab/";

const modes = ["three","wgpu","bevy","cpu","indexed","gpu","cpu-wide","indexed-wide","gpu-wide"];
const live = ["three","wgpu","wgpu-streets","crowd","three-gpu","ocean","grove"].map(mode => "live-"+mode);
const only = process.argv.slice(2);
mkdirSync(out,{recursive:true});
if (only.length === 0 || only.includes("district")) {
  mkdirSync(out+"pkg",{recursive:true});
  const roads = buildBusyCity(160,350).buildings.filter(b => b.type === "road");
  writeFileSync(out+"roads.txt",roads.map(b => b.x+" "+b.y+"\n").join(""));
  cargo("crowd","test");
  run(process.execPath,"--test",root+"crowd/services.test.mjs");
  cargo("crowd","run");
  run(process.execPath,root+"crowd/wasm.mjs");
  const district = fixture();
  cargo("crowd","run","--bin","district");
  await verify(district);
  for (const [name,module] of [["wgpu","harbor_probe"],["bevy","harbor_bevy"]]) {
    if (name==="bevy" && only.length && !only.includes("bevy")) continue;
    buildWasm(name,module);
  }
  if (!only.length || only.some(m => m.startsWith("gpu"))) run(process.execPath,root+"gpu/check.mjs");
}
await withLab(async (browser,url) => {
  if (!only.length || only.includes("extract")) await extract(browser,url);
  const runs = only.length ? only.filter(m => m !== "extract") : [...modes,"live-three","live-wgpu","live-crowd","district"];
  const reports = new Map();
  for (const mode of runs) {
    if (mode === "district" || mode === "live-district") {
      await playDistrict(browser,url);
      continue;
    }
    if (live.includes(mode)) {
      await play(browser,url,mode.slice(5));
      continue;
    }
    assert.ok(modes.includes(mode),"Unknown mode "+mode);
    reports.set(mode, await compare(browser,url,mode));
  }
  for (const suffix of ["","-wide"]) {
    const checks = ["cpu","indexed","gpu"].map(m => reports.get(m+suffix)?.check).filter(Boolean);
    for (const check of checks) assert.deepEqual(check.counts,checks[0].counts);
  }
});
