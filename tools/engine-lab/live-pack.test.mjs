import test from "node:test";
import assert from "node:assert/strict";
import {
  FigureBuffer, ItemsBuffer, WalkerHeightCache, packLiveCarts, packLiveWalkers, resolveCpuMode,
} from "./live-pack.mjs";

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
