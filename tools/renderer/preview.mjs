// Build an admitted game with ordinary controls and isolated, optional demo saves.
// The developer lab and its globals must never reach this origin.
import { build } from "vite";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { generate } from "../../src/dev/scenarios.ts";
import { decodeArchive, encodeArchive, startArchive } from "../../src/account/archive.ts";
import { stepSimulation } from "../../src/engine/simulation.ts";
import { StreetRuntime } from "../../src/mobility/runtime.ts";
import { buildRenderer } from "../build-renderer.mjs";
buildRenderer();
const outDir = ".lab/rust-preview";
await build({
  mode:"rust",
  build:{outDir, emptyOutDir:true, sourcemap:false},
  plugins:[{
    name:"rust-islands",
    generateBundle() {
      for (const [name,scenario] of [["harbour","merchant"],["town","town"],["rush","district"]]) {
        const state = generate(scenario);
        if (name === "rush") {
          const streets = new StreetRuntime(()=>{});
          while (state.tick < 390) stepSimulation(state, streets.services(state));
        }
        state.speed = 0;
        const source = encodeArchive(startArchive(state));
        assert.ok(decodeArchive(source));
        this.emitFile({type:"asset",fileName:"islands/"+name+".json",source});
      }
    },
  }],
});
for (const path of readdirSync(outDir,{recursive:true}).filter(p=>p.endsWith(".js"))) {
  const script = readFileSync(outDir+"/"+path,"utf8");
  assert.ok(!/__hk|__setCamera|hafenkrone\.lab|Scenario generation in progress|window\.engineLab/.test(script), 'Lab hook in '+path);
}
const sw = readFileSync(outDir+"/sw.js","utf8");
assert.match(sw,/renderer_webgpu_bg-[\w-]+\.wasm/);
assert.match(sw,/renderer_webgl_bg-[\w-]+\.wasm/);
for (const name of ["harbour","town","rush"]) assert.ok(sw.includes("islands/"+name+".json"));
