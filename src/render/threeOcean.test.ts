import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { createInitialState } from "../engine/simulation.ts";
import { createDaylightSample, sampleDaylight } from "./threeDaylight.ts";
import { createOcean } from "./threeOcean.ts";
import { shoreField } from "./threeOceanTextures.ts";
import { buildThreeTerrain, disposeTerrainRig } from "./threeTerrain.ts";

describe("The 1.1 coast", () => {
  it("keeps inland edits off the GPU and restores the beach when a pier goes away", () => {
    const state = createInitialState(1492,48);
    const coast = shoreField(state, x => x<10 ? .4 : -.6);
    const tower = new THREE.Vector3(-1000,-1000,0);
    const b = state.buildings[0]!;
    const original = coast.map.image.data!.slice();
    const version = coast.map.version;
    expect(coast.distance(8,20)).toBe(0);
    expect(coast.distance(13,20)).toBeCloseTo(3,0);
    coast.update([{...b,type:"house",x:4,y:20}],tower);
    expect(coast.map.version).toBe(version);
    const pier = {...b,type:"kontor" as const,x:13,y:20};
    coast.update([pier],tower);
    expect(coast.map.version).toBe(version+1);
    expect(original.some((v,i)=>v!==coast.map.image.data![i])).toBe(true);
    coast.update([pier],tower);
    expect(coast.map.version).toBe(version+1);
    coast.update([],tower);
    expect(original.every((v,i)=>v===coast.map.image.data![i])).toBe(true);
    coast.map.dispose();
  });

  it("shares the reflection across waves, skips wide views and restores the main scene even on failure", () => {
    const state = createInitialState(1492,48);
    const scene = new THREE.Scene();
    const background = new THREE.Color(0x446688);
    scene.background = background;
    const excluded = new THREE.Group(), hidden = new THREE.Group();
    hidden.visible = false;
    const sun = new THREE.DirectionalLight();
    const day = sampleDaylight(11,createDaylightSample());
    const view = new THREE.PerspectiveCamera(42,1.5,.35,920);
    const previous = new THREE.WebGLRenderTarget();
    let target = previous;
    const render = vi.fn(() => {
      expect(excluded.visible).toBe(false);
      expect(rig.waterMesh.visible).toBe(false);
      expect(target.width).toBeLessThanOrEqual(640);
      expect(target.width).toBeGreaterThan(100);
      expect(scene.background).toBeNull();
    });
    const gpu = {
      render, shadowMap: {needsUpdate:true},
      getDrawingBufferSize: (size:THREE.Vector2) => size.set(2300,1600),
      getRenderTarget: () => target,
      setRenderTarget: (next:THREE.WebGLRenderTarget) => { target = next; },
      getClearAlpha: () => 1, setClearColor() {}, getClearColor() {},
    };
    const ocean = createOcean(gpu as unknown as THREE.WebGLRenderer,scene,[hidden,excluded]);
    const rig = buildThreeTerrain(state, null, ocean);
    scene.add(rig.group);
    expect(rig.foamMesh).toBeUndefined();
    expect(rig.waterTexture).toBeUndefined();
    const harbour = state.buildings.find(b=>b.type==="kontor")!;
    view.position.set(harbour.x,9,harbour.y+7);
    view.lookAt(harbour.x,0,harbour.y);
    const frame = (t:number) => ocean.prepare(state,rig,view,sun,day,t,false,false,false);
    frame(0);
    frame(.016);
    expect(render).toHaveBeenCalledTimes(1);
    frame(.032);
    expect(render).toHaveBeenCalledTimes(2);
    view.position.y = 90;
    frame(.048);
    expect(render).toHaveBeenCalledTimes(2);
    view.position.y = 9;
    render.mockImplementationOnce(()=>{throw Error("Lost target");});
    expect(()=>frame(.064)).toThrow("Lost target");
    expect(scene.background).toBe(background);
    expect(target).toBe(previous);
    expect(gpu.shadowMap.needsUpdate).toBe(true);
    expect(hidden.visible).toBe(false);
    expect(excluded.visible).toBe(true);
    expect(rig.waterMesh.visible).toBe(true);
    const coast = (rig.waterMesh.material as THREE.ShaderMaterial).uniforms.uShore!.value;
    const dispose = vi.spyOn(coast,"dispose");
    disposeTerrainRig(rig);
    const next = buildThreeTerrain(createInitialState(1510,48),null,ocean);
    expect(dispose).toHaveBeenCalledTimes(1);
    disposeTerrainRig(next);
    ocean.dispose();
    previous.dispose();
  });
});
