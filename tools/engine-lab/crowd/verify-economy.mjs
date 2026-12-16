import assert from "node:assert/strict";
import { stepSimulation } from "../../../src/engine/simulation.ts";
import { clock, makeDay } from "./day.mjs";
import { districtInput, planKey } from "./plan.mjs";
import { DistrictEconomy } from "./economy.mjs";

// Intersect the actual relative motion of the two rectangles. This is
// independent of the dispatcher's grid and conservative reservation bounds.
function overlaps(x,z,dx,dz,width,depth) {
  let lo=0, hi=1;
  for (const [pos,speed,radius] of [[x,dx,width],[z,dz,depth]]) {
    if (!speed) {
      if (Math.abs(pos)>radius) return false;
      continue;
    }
    const a=(-radius-pos)/speed, b=(radius-pos)/speed;
    lo=Math.max(lo,Math.min(a,b));
    hi=Math.min(hi,Math.max(a,b));
  }
  return lo<=hi;
}

export function verifyMotion(e) {
  const {moving} = e.traffic;
  const start = clock(e.state.tick-1);
  for (let i=0; i<moving.length; i++) {
    const {x,z,nx,nz} = moving[i], dx=nx-x, dz=nz-z;
    const width = moving[i].horizontal ? .4 : .275;
    const depth = moving[i].horizontal ? .275 : .4;
    for (let j=0; j<i; j++) {
      const b = moving[j];
      if (Math.abs(b.x-x)>4 || Math.abs(b.z-z)>4) continue;
      assert.ok(!overlaps(x-b.x,z-b.z,dx-(b.nx-b.x),dz-(b.nz-b.z),
        width+(b.horizontal ? .4 : .275),depth+(b.horizontal ? .275 : .4)),"cart collision");
    }
    for (let h=0; h<2; h++) {
      const frame = e.day.frames[start+h];
      for (let j=0; j<frame.length; j+=5) {
        const a=frame[j+1], b=frame[j+2];
        if (Math.abs(a-x)>4 || Math.abs(b-z)>4) continue;
        assert.ok(!overlaps(x+h*dx/2-a,z+h*dz/2-b,dx/2-(frame[j+3]-a),
          dz/2-(frame[j+4]-b),width+.07,depth+.07),"cart hit walker");
      }
    }
  }
}

export function verifyEconomy(s,day,District) {
  const e = new DistrictEconomy(s);
  e.plan(day);
  let key = planKey(s);
  const initial = s.goods.fish+s.goods.bread;
  let queuedMinutes=0, stalled=0, detours=0, rushSteps=0;
  let pauses=0, peakQueue=0, offStreet=0;
  let demand=0, cartSteps=0, legs=0, pedestrianWaits=0, cartWaits=0, peakCarts=0, last;
  for (let i=0; i<1440; i++) {
    if (key!==planKey(s)) {
      key=planKey(s);
      const input = districtInput(s);
      const city = new District(input.roads,input.places);
      e.plan(makeDay(city));
      city.free();
    }
    if ((s.tick+1)%32===0) {
      const residents = s.buildings.reduce((n,b)=>n+b.residents,0);
      demand+=Math.max(1,Math.round(residents/22));
    }
    stepSimulation(s,e);
    verifyMotion(e);
    const {moving,yieldToPeople,yieldToCarts} = e.traffic;
    const visible = new Set(moving.map(c=>c.id));
    for (const c of s.carts) {
      if ((c.pathIndex>0 || c.stepProgress>0) && !visible.has(c.id)) offStreet++;
    }
    const stopped=moving.filter(c=>c.stationary).length;
    pauses+=stopped;
    queuedMinutes+=e.traffic.waiting;
    if (e.traffic.waiting && moving.length===stopped) stalled++;
    if (s.tick>=360 && s.tick<480) rushSteps+=moving.length-stopped;
    detours+=e.traffic.detours;
    peakQueue=Math.max(peakQueue,e.traffic.waiting);
    cartSteps+=moving.length-stopped;
    legs+=moving.filter(c=>c.arrived).length;
    pedestrianWaits+=yieldToPeople;
    cartWaits+=yieldToCarts;
    peakCarts=Math.max(peakCarts,moving.length-stopped);
    const now=clock(s.tick);
    const t=e.totals(now);
    assert.ok(t.bread>=0 && t.fish>=0 && t.delivered<=t.purchases);
    // No other bread or fish sources or sinks on this island. Include
    // workshops, carts, shoppers and homes in the conservation check.
    let stock=t.bread+t.fish+t.pantry+t.purchases-t.delivered;
    for (const b of s.buildings) if (b.type==="bakery") stock+=b.outputBuffer;
    for (const c of s.carts) if (c.good==="bread") stock+=c.amount;
    assert.equal(stock,initial+(s.stats.breadProduced??0)-demand,"food balance at tick "+s.tick);
    if (now===2878) last=t;
    if (now===0) assert.equal(t.purchases,0);
  }
  assert.ok(cartWaits>0 && pedestrianWaits>0 && legs>0);
  assert.ok(last.breadBought>60 && last.fishBought>0 && last.delivered===last.purchases);
  assert.ok(s.stats.breadProduced>0 && s.stats.deliveriesCompleted>0);
  assert.ok(pauses>0 && detours>0 && rushSteps>0);
  return {queuedMinutes,stalled,detours,rushSteps,demand,cartSteps,legs,peakCarts,peakQueue,pauses,offStreet,pedestrianWaits,cartWaits,
    breadProduced:s.stats.breadProduced,deliveries:s.stats.deliveriesCompleted,last};
}
