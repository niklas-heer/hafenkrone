import assert from "node:assert/strict";
import { activeTown, decodeArchive, encodeArchive, startArchive } from "../src/account/archive.ts";
import { scenarioFile, restore } from "../src/dev/scenarios.ts";
import { stepSimulation } from "../src/engine/simulation.ts";
import { TICKS_PER_DAY } from "../src/engine/calendar.ts";
import { StreetRuntime } from "../src/mobility/runtime.ts";
import { json, runFolder } from "./runs.mjs";

const days=Number(process.argv[2] ?? 1000);
assert.ok(Number.isInteger(days) && days>0);
const dir=runFolder("streets");
const runtime=new StreetRuntime(()=>{});
let town=activeTown(restore(scenarioFile("lighthouse")).archive);
let reloads=0, moves=0, worst=0, stalled=0;
for (let d=1; d<=days; d++) {
  for (let i=0; i<TICKS_PER_DAY; i++) {
    const service=runtime.services(town);
    assert.ok(service,"missing street plan on day "+d);
    stepSimulation(town,service);
    const traffic=service.traffic;
    const moving=traffic.moving.filter(c=>!c.stationary).length;
    moves+=moving;
    stalled=traffic.waiting && !moving ? stalled+1 : 0;
    worst=Math.max(worst,stalled);
    assert.ok(stalled<TICKS_PER_DAY,"all freight stalled for a full day at tick "+town.tick);
    assert.ok(service.delivered<=service.sold[1]+service.sold[2]);
    assert.ok(Object.values(town.goods).every(x=>Number.isFinite(x) && x>=0));
    if (i===390 && d%10===0) {
      const loaded=activeTown(decodeArchive(encodeArchive(startArchive(town))));
      assert.deepEqual(loaded.mobility,town.mobility);
      assert.deepEqual(loaded.carts,town.carts);
      town=loaded;
      reloads++;
    }
  }
  if (d%100===0 || d===days) {
    const progress={days:d,seed:town.seed,reloads,moves,longestStandstill:worst,
      population:town.buildings.reduce((n,b)=>n+b.residents,0),deliveries:town.stats.deliveriesCompleted};
    json(dir+"/day-"+d+".json",progress);
    console.log(progress);
  }
}
