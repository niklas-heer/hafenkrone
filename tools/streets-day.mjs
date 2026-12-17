import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { activeTown, decodeArchive, encodeArchive, startArchive } from "../src/account/archive.ts";
import { scenarioFile, restore } from "../src/dev/scenarios.ts";
import { stepSimulation } from "../src/engine/simulation.ts";
import { TICKS_PER_DAY } from "../src/engine/calendar.ts";
import { StreetRuntime } from "../src/mobility/runtime.ts";
import { clock } from "../src/engine/traffic.ts";

// Intersect the actual relative motion of two rectangles, independent of grid reservations.
function overlaps(x, z, dx, dz, width, depth) {
  let lo = 0, hi = 1;
  for (const [pos, speed, radius] of [[x, dx, width], [z, dz, depth]]) {
    if (!speed) {
      if (Math.abs(pos) > radius) return false;
      continue;
    }
    const a = (-radius - pos) / speed, b = (radius - pos) / speed;
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
  }
  return lo <= hi;
}

function verifyMotion(e) {
  const { moving } = e.traffic;
  const start = clock(e.state.tick - 1);
  for (let i = 0; i < moving.length; i++) {
    const { x, z, nx, nz } = moving[i], dx = nx - x, dz = nz - z;
    const width = moving[i].horizontal ? 0.4 : 0.275;
    const depth = moving[i].horizontal ? 0.275 : 0.4;
    for (let j = 0; j < i; j++) {
      const b = moving[j];
      if (Math.abs(b.x - x) > 4 || Math.abs(b.z - z) > 4) continue;
      assert.ok(!overlaps(x - b.x, z - b.z, dx - (b.nx - b.x), dz - (b.nz - b.z),
        width + (b.horizontal ? 0.4 : 0.275), depth + (b.horizontal ? 0.275 : 0.4)), "cart collision");
    }
    for (let h = 0; h < 2; h++) {
      const frame = e.day.frames[start + h];
      for (let j = 0; j < frame.length; j += 5) {
        const a = frame[j + 1], b = frame[j + 2];
        if (Math.abs(a - x) > 4 || Math.abs(b - z) > 4) continue;
        assert.ok(!overlaps(x + h * dx / 2 - a, z + h * dz / 2 - b, dx / 2 - (frame[j + 3] - a),
          dz / 2 - (frame[j + 4] - b), width + 0.07, depth + 0.07), "cart hit walker");
      }
    }
  }
}

function day(scenario) {
  let s = activeTown(restore(scenarioFile(scenario)).archive);
  const streets = new StreetRuntime(()=>{});
  const initial = s.goods.bread + s.goods.fish;
  const deliveries = s.stats.deliveriesCompleted;
  let waiting = 0, stopped = 0, moves = 0, detours = 0, peak = 0, peakQueue = 0;
  let meals = 0, evening;
  for (let minute=0; minute<TICKS_PER_DAY; minute++) {
    if (minute===390) {
      // Include a reload during the rush, with travelers on the road.
      const copy = activeTown(decodeArchive(encodeArchive(startArchive(s))));
      assert.deepEqual(copy.mobility,s.mobility);
      assert.deepEqual(copy.carts,s.carts);
      s=copy;
    }
    const e=streets.services(s);
    assert.ok(e);
    const plan=streets.day;
    if ((s.tick+1)%32===0) {
      const people=s.buildings.reduce((n,b)=>n+b.residents,0);
      meals+=Math.max(1,Math.round(people/22));
    }
    stepSimulation(s,e);
    verifyMotion({state:s,traffic:e.traffic,day:plan});
    const {moving,waiting:queue}=e.traffic;
    const steps = moving.filter(c=>!c.stationary).length;
    moves+=steps;
    waiting+=queue;
    detours+=e.traffic.detours;
    peakQueue=Math.max(queue,peakQueue);
    peak=Math.max(peak,plan.frames[clock(s.tick)].length/5);
    if (!steps && queue) stopped++;
    const purchases=e.sold[1]+e.sold[2];
    assert.ok(purchases>=e.delivered && Object.values(s.goods).every(v=>v>=0));
    if (clock(s.tick)===2878) evening={scheduled:plan.size,unserved:plan.unserved,purchases,delivered:e.delivered};
    if (scenario==="district") {
      // In this fixture, only bakeries add food. Count food still in transit.
      let food = s.goods.fish+s.goods.bread+purchases-e.delivered;
      for (const n of e.pantry.values()) food+=n;
      for (const b of s.buildings) if (b.type==="bakery") food+=b.outputBuffer;
      for (const c of s.carts) if (c.good==="bread" || c.good==="fish") food+=c.amount;
      assert.equal(food,initial+(s.stats.breadProduced??0)-meals,"food balance at "+s.tick);
    }
  }
  assert.ok(moves>0);
  if (scenario==="district") {
    assert.ok(evening.purchases>=10000 && evening.delivered===evening.purchases);
    assert.ok(detours && waiting);
  }
  return {scenario,seed:s.seed,deliveredLoads:s.stats.deliveriesCompleted-deliveries,moves,
    waiting,peakQueue,stopped,detours,peak,evening};
}

const runs=[];
for (const name of ["tutorial","town","port","district"]) {
  const result=day(name);
  console.log(result);
  runs.push(result);
}
mkdirSync(".lab/streets",{recursive:true});
writeFileSync(".lab/streets/day.json",JSON.stringify(runs,null,2));
