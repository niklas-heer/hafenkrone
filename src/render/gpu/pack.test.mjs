import test from "node:test";
import assert from "node:assert/strict";
import {
  FigureBuffer, ItemsBuffer, WalkerHeightCache, packLiveCarts, packLiveWalkers, resolveCpuMode,
} from "./pack.mjs";

test("only the production-street lab opts out of Three.js animation work", () => {
  assert.equal(resolveCpuMode("",true).cpuBypass,true);
  assert.equal(resolveCpuMode("?cpu=legacy",true).cpuBypass,false);
  assert.equal(resolveCpuMode("?cpu=direct",false).cpuBypass,false);
});

test("cached walkers match the uncached poses across growth, movement and terrain changes", () => {
  const appearance = {garmentColor:0xaa1177, legColor:0x554433, skinColor:0xccaa77,
    hatStyle:null, hairColor:0x996633, buildScale:1, heightScale:1};
  const walker = {active:true, activity:"walking", appearance, x:1,z:2, speed:1, yaw:0, gaitPhase:2, prop:"basket"};
  const pedestrians = [walker, {...walker,x:5}, {...walker,activity:"indoors"}];
  let samples = 0;
  const r = {pedestrians,terrainRig:{offset:1},walkingHeight(x,z) {
    samples++;
    return x+z+this.terrainRig.offset;
  }};
  const heights = new WalkerHeightCache(1);
  const buffer = new FigureBuffer(1);
  function check(expected) {
    samples = 0;
    buffer.reset();
    packLiveWalkers(r,buffer,heights);
    assert.equal(samples,expected);
    assert.equal(buffer.view().byteLength,96);
    const raw = new FigureBuffer();
    packLiveWalkers(r,raw);
    assert.deepEqual(buffer.view(),raw.view());
  }
  check(2);
  walker.gaitPhase++;
  check(0);
  walker.z++;
  check(1);
  r.terrainRig = {offset:3};
  check(2);
});

test("stationary carts stop their wheels and arrivals disappear after interpolation", () => {
  const street = {cartFraction:.5,carts:[
    {id:1,cargo:"bread",stationary:true},{id:2,arrived:true},
  ]};
  const entry = {displayX:1,displayZ:2,displayYaw:0,moveElapsed:3};
  const carrierEntries = new Map([[1,entry],[2,entry]]);
  const r = {street,carrierEntries,walkingHeight:()=>0};
  const carts = new FigureBuffer(1);
  packLiveCarts(r,{},0,carts,new Map());
  assert.equal(carts.count,2);
  assert.equal(carts.view()[6],0);
  assert.equal(carts.view()[18],1);
  street.cartFraction = 1;
  carts.reset();
  packLiveCarts(r,{},0,carts,new Map());
  assert.equal(carts.count,1);
});

test("temporary placement pads leave the cached fixtures unchanged", () => {
  const items = new ItemsBuffer(1);
  const fixtures = [1,2,3,4];
  const base = items.pack(fixtures,[]);
  const pad = {geometry:{type:"PlaneGeometry"},position:{x:5,y:6,z:7},material:{color:{r:0,g:1}}};
  assert.deepEqual([...items.pack(fixtures,[pad])],[...fixtures,5,6,7,3]);
  assert.equal(items.pack(fixtures,[]),base);
  assert.deepEqual([...base],fixtures);
});

test("walker wardrobe packing encodes clothes, hair and beards without NaN bit patterns", () => {
  const buf = new FigureBuffer(8);
  const hair = [0x2a201a, 0x8a4526, 0xb98a48, 0xb4ada2];
  const people = [];
  for (let torso = 0; torso < 8; torso++) for (let hat = 0; hat < 6; hat++) for (let tone = 0; tone < 4; tone++) people.push([torso, hat, tone, torso % 2]);
  for (const [torso, hat, tone, beard] of people) {
    buf.pushWalker(1, 2, 3, 0.5, 1, 1, 0.2, 1, 0xffffff, 0xffffff, 0xffffff, 0xffffff, 4, 1, 0.45, 0x7e, torso, hat, hair[tone], !!beard);
  }
  const view = buf.view();
  const u32 = new Uint32Array(view.buffer, view.byteOffset, view.length);
  for (let i = 0; i < view.length; i++) {
    assert.ok(Number.isFinite(view[i]), `word ${i} produced non-finite float`);
  }
  for (const [k, [torso, hat, tone, beard]] of people.entries()) {
    const x = u32[k * 12 + 8], z = u32[k * 12 + 10];
    assert.equal(((x >>> 28) & 3) | (((z >>> 27) & 1) << 2), torso);
    assert.equal((z >>> 24) & 7, hat);
    assert.equal((z >>> 28) & 1, beard);
    assert.equal(((z >>> 29) & 1) | ((z >>> 31) << 1), tone);
  }
});

test("near walkers and focused traveller route to detail rigs while distant crowds stay in FigureBuffer", () => {
  const appearance = {
    garmentColor: 0x3b658c, legColor: 0x4c3a2c, skinColor: 0xf2ccb0,
    collarColor: 0xf5ecda, hairColor: 0x4b3322, hatColor: 0xd9b974, propColor: 0xc89d60,
    torsoStyle: 1, hairStyle: 1, hatStyle: 0, buildScale: 1, heightScale: 1,
  };
  const makeAgent = (slot, x, z) => ({
    slot, seed: slot + 7, active: true, activity: "walking", appearance,
    x, z, yaw: 0.4, speed: 1.5, baseSpeed: 1.5, gaitPhase: 1.2, idleTime: 0,
    headYaw: 0, headPitch: 0, prop: "basket", gesture: "none",
  });
  const pedestrians = new Array(99);
  for (let i = 0; i < 96; i++) pedestrians[i] = { active: false, activity: "indoors" };
  pedestrians[0] = makeAgent(0, 2, 2); // near local
  pedestrians[96] = makeAgent(96 + 5, 50, 50); // far scheduled, but focused!
  pedestrians[97] = makeAgent(96 + 6, 48, 48); // far scheduled -> FigureBuffer
  pedestrians[98] = makeAgent(96 + 7, 3, 2); // near scheduled -> detail

  const detailed = [];
  const detail = {
    walkerRangeSq: () => 22 * 22,
    canAddWalker: () => detailed.length < 96,
    addWalker(agent, y, scheduled) {
      detailed.push({ slot: agent.slot, y, scheduled });
      return true;
    },
  };
  const r = {
    pedestrians,
    camera: { position: { x: 0, y: 5, z: 0 } },
    street: { focus: { walkerId: 5 } },
    walkingHeight: () => 1,
  };
  const walkers = new FigureBuffer(8);
  packLiveWalkers(r, walkers, null, detail);

  // Focused walker arrives first, then near local and near scheduled; far non-focused stays in FigureBuffer.
  assert.deepEqual(detailed.map(d => d.slot), [101, 0, 103]);
  assert.equal(detailed[0].scheduled, true);
  assert.equal(detailed[1].scheduled, false);
  assert.equal(walkers.count, 1);
  assert.equal(walkers.view()[0], 48);
});
