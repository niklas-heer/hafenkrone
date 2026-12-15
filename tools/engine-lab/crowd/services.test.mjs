import test from "node:test";
import assert from "node:assert/strict";
import { buildDistrict } from "../../../src/dev/city.ts";
import { stepSimulation } from "../../../src/engine/simulation.ts";
import { clock, slots, makeDay } from "./day.mjs";
import { DistrictEconomy } from "./economy.mjs";
import { FreightNetwork } from "./freight.mjs";
import { Traffic } from "./traffic.mjs";

const cart = (id,path) => ({id,path,pathIndex:0,stepProgress:0,...path[0]});
const drive = c => {
  Object.assign(c,c.path[++c.pathIndex]);
  return c.pathIndex===c.path.length-1;
};
const empty = () => ({frames:Array.from({length:slots},()=>[])});

test("district dispatch prefers the faster market while ordinary towns keep their order", () => {
  const town = buildDistrict();
  // Isolate the mill between two markets on the same street.
  for (const b of town.buildings) {
    if (b.type==="road" || b.type==="house") continue;
    b.paused = !(b.y===62 && ((b.type==="windmill" && b.x===88) ||
      (b.type==="market" && (b.x===82 || b.x===92))));
  }
  const district = structuredClone(town);
  stepSimulation(town);
  stepSimulation(district,{staffing:()=>1,shop(){},supplied:()=>true,useMeals:()=>0,routeCarts:()=>new Set()});
  for (const [state,x] of [[town,82],[district,92]]) {
    assert.equal(state.carts.length,1);
    const [c] = state.carts;
    assert.equal(c.good,"grain");
    assert.equal(state.buildings.find(b=>b.id===c.homeBuildingId).x,x);
  }
});

test("opposing carts and crossing traffic wait at the depot without losing cargo", () => {
  const horizontal = [{x:2,y:3},{x:3,y:3},{x:4,y:3}];
  const south = cart(3,[{x:3,y:2},{x:3,y:3},{x:3,y:4}]);
  const west = cart(2,[...horizontal].reverse());
  const east = cart(1,horizontal);
  const t = new Traffic(empty());
  const carts = [south,west,east];
  west.amount=2;
  for (let tick=1;tick<=6;tick++) {
    const allowed = t.route(tick,carts,drive);
    assert.deepEqual([...allowed],[Math.ceil(tick/2)]);
    if (tick===2) assert.equal(west.pathIndex,0);
    for (const c of carts) if (allowed.has(c.id)) drive(c);
  }
  assert.equal(west.amount,2);
  assert.ok(carts.every(c=>c.pathIndex===2));
});

test("carts pass pedestrians on both sidewalks without waiting, on either axis", () => {
  for (const transpose of [false,true]) {
    const day = empty();
    const point = (x,y) => transpose ? [y,x] : [x,y];
    const c = cart(1,[{x:3,y:3},transpose ? {x:3,y:4} : {x:4,y:3}]);
    for (const side of [-.375,.375]) {
      day.frames[clock(0)].push(1,...point(3.125,3+side),...point(3.375,3+side));
    }
    const traffic = new Traffic(day);
    assert.ok(traffic.route(1,[c],drive).has(1));
    assert.equal(traffic.moving[0].horizontal,!transpose);
    assert.equal(traffic.waiting,0);
  }
});

test("a blocked crossing sends freight around the block without rewriting the cached path", () => {
  const town = {mapWidth:10,mapHeight:6,
    tiles:Array.from({length:60},()=>({terrain:"grass",buildingId:null})),
    buildings:[{id:1,type:"house",x:0,y:1},{id:2,type:"house",x:7,y:1}]};
  const day = empty();
  for (let t=0; t<24; t++) day.frames[clock(0)+t]=[0,4.125,1.875,4.125,2.125];
  const direct = Array.from({length:5},(_,i)=>({x:i+2,y:2}));
  const c = {...cart(3,direct),state:"to_target",homeBuildingId:1,targetBuildingId:2,amount:2};
  for (const y of [2,3]) {
    for (let x=2; x<=6; x++) {
      const id=town.buildings.length+1;
      town.buildings.push({id,type:"road",buildProgress:100,x,y});
      town.tiles[y*10+x].buildingId=id;
    }
    const t = new Traffic(day,new Map(),new FreightNetwork(town));
    const allowed = t.route(1,[c],drive);
    // Without a bypass, the cart stays put with the full load.
    assert.equal(allowed.has(c.id),y===3);
    assert.equal(t.detours,y===3 ? 1 : 0);
    assert.equal(c.amount,2);
  }
  assert.equal(direct.length,5);
  assert.deepEqual(c.path[0],direct[0]);
  assert.deepEqual(c.path.at(-1),direct.at(-1));
  assert.ok(c.path.some(p=>p.y===3));
  assert.ok(c.path.every(p=>p.x!==4 || p.y!==2));
  for (let i=1;i<c.path.length;i++) {
    assert.equal(Math.abs(c.path[i].x-c.path[i-1].x)+Math.abs(c.path[i].y-c.path[i-1].y),1);
  }
});

test("a cart pauses for a crossing walker and resumes identically after reload", () => {
  const day = empty();
  day.frames[clock(1)]=[0,2.625,3.125,2.875,3.125];
  const c = cart(1,[{x:1,y:3},{x:2,y:3},{x:3,y:3}]);
  const t = new Traffic(day);
  assert.ok(t.route(1,[c],drive).has(1));
  drive(c);
  assert.deepEqual(t.pauses.get(1),[2]);
  const restored = new Traffic(day,structuredClone(t.pauses));
  for (const dispatcher of [t,restored]) {
    assert.equal(dispatcher.route(2,[c],drive).size,0);
    assert.ok(dispatcher.moving[0].stationary);
    assert.ok(dispatcher.route(3,[c],drive).has(1));
  }
});

test("one checkout per occupant, including after a replan and a mid-trip save", () => {
  const state = {tick:1,goods:{bread:0,fish:1},buildings:[{id:1,type:"house"},{id:3,type:"market",buildProgress:100}]};
  const day = makeDay({
    assigned:()=>2,unserved:()=>0,wait_slots:()=>0,frame:()=>[],
    routine:id=>[1,2,3,id,1000,1010,1070,1081+id,1083,1085],
  });
  const e = new DistrictEconomy(state);
  e.plan(day);
  assert.equal(e.staffing(2),0);
  e.shop(state);
  assert.equal(state.goods.fish,0);
  assert.equal(e.inspect(0,1082).bought,"fish");
  assert.equal(e.inspect(1,1082).bought,"soldOut");
  assert.equal(e.useMeals(1),0);
  state.goods.bread=3;
  const copy = new DistrictEconomy(state,JSON.parse(JSON.stringify(e.save())));
  copy.plan(day);
  copy.shop(state);
  assert.equal(state.goods.bread,3);
  state.tick=3;
  copy.shop(state);
  assert.equal(copy.inspect(0,1086).delivered,true);
  assert.equal(copy.useMeals(2),1);
  assert.equal(copy.useMeals(1),0);
  state.tick=1440;
  assert.equal(copy.staffing(2),0);
  state.tick=1420;
  assert.equal(copy.staffing(2),1);
});
