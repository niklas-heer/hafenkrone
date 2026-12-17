import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BoxGeometry, Color, DirectionalLight, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Vector3 } from "three";
import { LIVE_FRAME_FLOATS, createFramePacker } from "./pack.mjs";
import { machineryGeometry, richGeometry } from "./scene.mjs";

const BUILDING = 1 << 27;

test("the street focus carries its view depth and switches off outside a tour", () => {
  const camera = new PerspectiveCamera(40,1.4,.1,300);
  camera.position.set(6,5,9);
  camera.lookAt(1,0,2);
  camera.updateMatrixWorld();
  const sun = new DirectionalLight();
  sun.position.set(20,40,10);
  const daylight = new Proxy({fillPosition:new Vector3(1,1,1)}, {
    get: (d,key) => d[key] ?? (/Intensity|Scale|Factor|Strength|exposure/.test(key) ? 1 : new Color()),
  });
  const ring = {visible:true, position:new Vector3(1,.3,2)};
  const r = {camera, sun, daylight, renderer:{toneMappingExposure:1}, followRing:ring, street:{focus:{x:1,z:2}}};
  const frame = new Float32Array(LIVE_FRAME_FLOATS);
  const fill = createFramePacker();
  const focus = () => {
    fill(frame,r,{mapWidth:32,mapHeight:32,seed:7},0,()=>0);
    return [...frame.subarray(116,120)];
  };
  const target = new Vector3(1,.49,2);
  focus();
  const expected = [...target, -target.clone().applyMatrix4(camera.matrixWorldInverse).z];
  focus().forEach((v,i) => assert.ok(Math.abs(v-expected[i]) < 1e-5, `component ${i}: ${v}`));
  assert.ok(expected[3] > 1);
  // Following a person outside a street tour shows a ring but never cuts walls.
  r.street.focus = undefined;
  assert.deepEqual(focus(),[0,0,0,0]);
  r.street = undefined;
  assert.deepEqual(focus(),[0,0,0,0]);
});

test("only building geometry opts into the cutout and keeps its other material bits", () => {
  const model = new Group();
  const wheel = new Mesh(new BoxGeometry(), new MeshStandardMaterial({roughness:.5,metalness:.8}));
  const sheep = wheel.clone();
  sheep.name = "sheep-leg";
  const villager = new Group();
  villager.userData.isVillager = true;
  const arm = wheel.clone();
  villager.add(new Group().add(arm));
  model.add(wheel,sheep,villager);
  const word = ({verts}) => new Uint32Array(verts.buffer)[11];
  const part = mesh => [mesh,mesh.geometry.index.array,{}];
  const plain = word(richGeometry([part(wheel)],()=>0));
  assert.equal(plain & BUILDING,0);
  assert.equal(word(machineryGeometry([part(wheel)],()=>0)), (plain | BUILDING) >>> 0);
  assert.equal(word(machineryGeometry([part(sheep)],()=>0)),plain);
  assert.equal(word(machineryGeometry([part(arm)],()=>0)),plain);
});

test("shadow and reflection shaders never cut the building", () => {
  const read = name => readFileSync(new URL("../../../crates/renderer/src/"+name,import.meta.url),"utf8");
  const live = read("shaders/common.wgsl") + "\n" + read("shaders/world.wgsl") + "\n" + read("shaders/crowd.wgsl");
  assert.equal(live.match(/hides_traveller\(/g).length,2);
  const world = live.slice(live.indexOf("@fragment fn fs_world"),live.indexOf("struct TerrainOut"));
  const tour = world.indexOf("@fragment fn fs_street");
  assert.ok(tour > 0);
  assert.doesNotMatch(world.slice(0, tour) + world.slice(world.indexOf("fn shade_world")), /discard;|hides_traveller\(/);
  assert.match(world.slice(tour),/0x08000000u\) != 0u && hides_traveller\(/);
  assert.doesNotMatch(read("shaders/ocean.wgsl")+read("shaders/effects.wgsl"),/street_focus|hides_traveller/);
  assert.match(read("lib.rs"),new RegExp(`LIVE_FRAME_FLOATS: usize = ${LIVE_FRAME_FLOATS};`));
});
