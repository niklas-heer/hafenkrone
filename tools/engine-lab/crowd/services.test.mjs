import test from "node:test";
import assert from "node:assert/strict";
import { clock, slots, makeDay } from "./day.mjs";
import { DistrictEconomy } from "./economy.mjs";
import { Traffic } from "./traffic.mjs";

const cart = (id,path) => ({id,path,pathIndex:0,stepProgress:0,...path[0]});
const drive = c => {
  Object.assign(c,c.path[++c.pathIndex]);
  return c.pathIndex===c.path.length-1;
};
const empty = () => ({frames:Array.from({length:slots},()=>[])});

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
