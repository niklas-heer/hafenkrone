import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { activeTown } from "../../../src/account/archive.ts";
import { BUILDING_DEFS, TIER_CONFIGS } from "../../../src/engine/buildings.ts";
import { getBuildingAccessTiles } from "../../../src/engine/pathfinding.ts";
import { restore, scenarioFile } from "../../../src/dev/scenarios.ts";
import { verifyEconomy } from "./verify-economy.mjs";
import { districtInput } from "./plan.mjs";
import { inspect, makeDay, slots, totals } from "./day.mjs";

const dir = ".lab/engine-lab/";
export function fixture() {
  const town = activeTown(restore(scenarioFile("district")).archive);
  const input = districtInput(town);
  writeFileSync(dir+"streets.txt",input.roads);
  writeFileSync(dir+"places.txt",input.places);
  return {town,input};
}

export async function verify({town,input}) {
  const {initSync,District} = await import("../../../.lab/engine-lab/pkg/harbor_crowd.js");
  const {memory} = initSync({module:readFileSync(dir+"pkg/harbor_crowd_bg.wasm")});
  const start = performance.now();
  const city = new District(input.roads,input.places);
  const day = makeDay(city);
  const planMs = performance.now()-start;
  city.free();
  assert.equal(day.size,10000);
  assert.equal(day.unserved,0);
  const buildings = new Map(town.buildings.map(b => [b.id,b]));
  const roads = new Set(town.buildings.filter(b => b.type === "road").map(b => b.y*256+b.x));
  const accesses = new Map();
  const homes = new Map(), jobs = new Map(), shops = new Map();
  const ids = [], expected = new Uint32Array(day.size);
  for (let id=0; id<day.size; id++) {
    const person = inspect(day,id,slots-1);
    const {home,job,market,times} = person;
    ids.push([home,job,market,home]);
    assert.equal(buildings.get(home).type,"house");
    assert.equal(BUILDING_DEFS[buildings.get(job).type].category,"production");
    assert.equal(buildings.get(market).type,"market");
    assert.ok(person.resident<buildings.get(home).residents);
    for (const [map,key] of [[homes,home],[jobs,job],[shops,market]]) map.set(key,(map.get(key)??0)+1);
    for (let j=0; j<6; j+=2) expected[id] += times[j+1]-times[j];
  }
  for (const b of buildings.values()) {
    if (b.type !== "house") continue;
    assert.equal(homes.get(b.id),b.residents);
    assert.ok(b.residents <= TIER_CONFIGS[b.tier].maxResidents);
  }
  assert.ok(Math.max(...jobs.values())<=96 && Math.max(...shops.values())<=480);
  function atDoor(building,x,z) {
    if (!accesses.has(building)) {
      accesses.set(building,new Set(getBuildingAccessTiles(town,buildings.get(building)).map(p=>p.y*256+p.x)));
    }
    assert.ok(accesses.get(building).has(Math.round(z)*256+Math.round(x)));
  }

  const bytes = readFileSync(dir+"district.bin");
  let offset = 0, peak = 0, trips = 0, steps = 0;
  function compare(array) {
    assert.ok(bytes.subarray(offset,offset+array.byteLength)
      .equals(Buffer.from(array.buffer,array.byteOffset,array.byteLength)), "native and Wasm traces differ");
    offset += array.byteLength;
  }
  compare(day.routines);
  const last = new Map();
  for (let t=0; t<slots; t++) {
    const frame = day.frames[t];
    const s = totals(day,t);
    assert.equal(s.atHome+s.walking+s.working+s.shopping,10000);
    assert.ok(Math.min(s.atHome,s.working,s.shopping)>=0);
    peak = Math.max(peak,s.walking);
    assert.equal(bytes.readUInt32LE(offset),frame.length);
    offset+=4;
    compare(frame);

    // Every segment joins neighboring quarter-grid points. Disjoint endpoints
    // rule out overlaps anywhere along two simultaneous axis-aligned steps.
    const occupied = new Set();
    for (let j=0; j<frame.length; j+=5) {
      const id=frame[j], x=frame[j+1], z=frame[j+2], nx=frame[j+3], nz=frame[j+4];
      assert.equal(Math.abs(nx-x)+Math.abs(nz-z),.25);
      assert.ok(nx===x || nz===z);
      for (let k=j+1; k<=j+3; k+=2) {
        const a=frame[k], b=frame[k+1];
        assert.ok(Number.isInteger(a*4+.5) && Number.isInteger(b*4+.5));
        assert.ok(roads.has(Math.round(b)*256+Math.round(a)));
        assert.ok(Math.abs(a-Math.round(a))===.375 || Math.abs(b-Math.round(b))===.375,
          "walker left the sidewalk or crossing");
        const cell = b*4096 + a*4;
        assert.ok(!occupied.has(cell),"Two walkers share a segment endpoint");
        occupied.add(cell);
      }
      const i = id*10 + 4;
      const leg = t < day.routines[i+1] ? 0 : t < day.routines[i+3] ? 1 : 2;
      const first = day.routines[i+2*leg], end = day.routines[i+2*leg+1];
      assert.ok(t>=first && t<end);
      if (t===first) atDoor(ids[id][leg],x,z);
      else assert.equal(last.get(id),z*4096+x*4);
      if (t+1===end) {
        atDoor(ids[id][leg+1],nx,nz);
        trips++;
      }
      last.set(id,nz*4096+nx*4);
      expected[id]--;
      steps++;
    }
  }
  assert.equal(offset,bytes.length);
  assert.ok(expected.every(n=>n===0));
  assert.equal(trips,30000);
  const final=totals(day,slots-1);
  const economy=verifyEconomy(town,day,District);
  assert.equal(final.atHome,10000);

  const result={homes:homes.size,jobs:jobs.size,markets:shops.size,roads:roads.size,peak,trips,steps,
    planMs,wasmBytes:memory.buffer.byteLength,waitMinutes:day.wait,final,economy};
  writeFileSync(dir+"district.json",JSON.stringify(result,null,2));
  console.log(result);
}
