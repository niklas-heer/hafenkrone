import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createServer } from "vite";
import { createMotion, harborModels, MOTION_KEY_BASE, rigidParts } from "./motion.mjs";
import { richGeometry, stream } from "./scene.mjs";

const WORKPLACES = ["kontor","woodcutter","fishery","sheep_farm","weaver","grain_farm","windmill","bakery",
  "iron_mine","smithy","orchard","cider_press","market","chapel","fire_station","healer","rose_garden",
  "linden","fountain","tavern","guildhall","school","library","observatory"];
let server, models, council, batch, mats, build;
before(async () => {
  server = await createServer({configFile:false, logLevel:"error", appType:"custom",
    server:{middlewareMode:true, hmr:false, ws:false}, optimizeDeps:{noDiscovery:true}});
  models = await server.ssrLoadModule("/src/render/threeModels.ts");
  council = await server.ssrLoadModule("/src/render/threeCouncil.ts");
  batch = await server.ssrLoadModule("/src/render/threeBatch.ts");
  const { buildIndustry3D } = await server.ssrLoadModule("/src/render/threeIndustries.ts");
  const { createPaintedMaterialBank } = await server.ssrLoadModule("/src/render/threeTextures.ts");
  mats = createPaintedMaterialBank();
  build = (type, id=1, tier=1) => {
    const layout = type === "fishery" ? {boatAlong:0, waterLocalY:-.2, hasWater:true} : undefined;
    const model = buildIndustry3D(type, mats, id) ?? models.buildBuilding3D(type, tier, mats, id, layout);
    batch.batchArchitecture(model, {splitDetail:true});
    model.group.traverse(obj => {
      if (!obj.userData.smokeEmitter) return;
      obj.visible = false;
      obj.userData.releaseSmoke?.();
      delete obj.userData.releaseSmoke;
    });
    new batch.VillagerBatch().registerBuilding(id, model.group);
    return model;
  };
});
after(() => server.close());

function world(list) {
  const buildingEntries = new Map(), buildings = [];
  for (const [i, {type, model, x=0, z=0, setProgress, progress=100}] of list.entries()) {
    const id = i+1;
    model.group.position.set(x,0,z);
    model.group.updateMatrixWorld(true);
    buildings.push({id, type, buildProgress:progress, paused:false, onFire:false});
    buildingEntries.set(id, {model, setProgress, isSite:Boolean(setProgress), cx:x, cz:z, groundY:0,
      boundRadius:4, facing:0, moving: setProgress ? undefined : model.group.children.filter(c=>!c.userData.architecture)});
  }
  const camera = new THREE.PerspectiveCamera(40,1.5,.35,920);
  camera.position.set(0,9,9);
  camera.lookAt(0,0,0);
  camera.updateMatrixWorld();
  const camFrustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  return {r:{camera, camFrustum, buildingEntries}, state:{buildings}};
}

function recorder() {
  const meshes = new Map();
  return {meshes, updates:0,
    upload_instanced(key,verts,indices,data){ assert(key>=MOTION_KEY_BASE); meshes.set(key,{verts,indices,data:data.slice()}); },
    update_instances(key,data){ this.updates++; meshes.get(key).data=data.slice(); },
    remove_instanced(key){ assert(meshes.delete(key)); }};
}

test("rigid parts follow every workshop, worker and flag between the sampled phases", () => {
  const inverse = new THREE.Matrix4(), expected = new THREE.Matrix4();
  for (const type of [...WORKPLACES, "house"]) {
    const model = build(type, 7, 2);
    const versions = new Map();
    const parts = rigidParts(model);
    const drawn = new Map();
    for (const part of parts) for (const [mesh, offset] of part.meshes) {
      assert(!drawn.has(mesh));
      drawn.set(mesh, {part, offset});
      versions.set(mesh.geometry, mesh.geometry.attributes.position.version);
    }
    const fixed = new Map();
    for (let t=0; t<120; t+=.73) {
      model.animate(t, t%24);
      model.group.updateMatrixWorld(true);
      inverse.copy(model.group.matrixWorld).invert();
      model.group.traverse(mesh => {
        if (!mesh.isMesh || mesh.userData.architecture || mesh.material.transparent) return;
        const item = drawn.get(mesh);
        if (item) {
          expected.multiplyMatrices(item.part.frame.matrixWorld, item.offset);
          expected.elements.forEach((v,i)=>assert(Math.abs(v-mesh.matrixWorld.elements[i])<1e-5, `${type}:${mesh.name} at ${t}`));
        } else {
          const local = expected.multiplyMatrices(inverse,mesh.matrixWorld).elements;
          const first = fixed.get(mesh) ?? fixed.set(mesh,local.slice()).get(mesh);
          first.forEach((v,i)=>assert(Math.abs(v-local[i])<1e-5, `${type}:${mesh.name} should move at ${t}`));
        }
      });
    }
    for (const [geometry, version] of versions) assert.equal(geometry.attributes.position.version, version, type);
  }
});

test("equal machinery shares a draw, pauses with its workshop and disappears after demolition", () => {
  const viewer = recorder(), stats = {uploads:0};
  const {r,state} = world([{type:"windmill",model:build("windmill",1),x:-2},{type:"windmill",model:build("windmill",2),x:2}]);
  const motion = createMotion(viewer, richGeometry, ()=>0, stats);
  motion.sync(r,state);
  const rotor = r.buildingEntries.get(1).model.group.getObjectByName("windmill-rotor");
  rotor.traverse(m=>{ if(m.isMesh && !m.material.transparent) assert(motion.claims(m)); });
  motion.pose(r,1,12);
  assert([...viewer.meshes.values()].some(m=>m.data.length===40));
  const uploads = stats.uploads, updates = viewer.updates;
  motion.pose(r,1,12);
  assert.equal(viewer.updates,updates, "a paused island uploads nothing");
  const blades = rotor.matrixWorld.clone();
  motion.pose(r,1.4,12);
  assert(!rotor.matrixWorld.equals(blades));
  assert.equal(stats.uploads,uploads, "movement only changes transforms");
  state.buildings[0].paused = true;
  blades.copy(rotor.matrixWorld);
  motion.pose(r,2,12);
  assert(rotor.matrixWorld.equals(blades));
  r.buildingEntries.clear();
  state.buildings.length = 0;
  motion.sync(r,state);
  motion.pose(r,3,12);
  assert.equal(viewer.meshes.size,0);
});

test("the scaffold grows with progress and off-screen buildings keep their pose", () => {
  const viewer = recorder();
  const site = models.buildConstructionSite3D(mats,2);
  const {r,state} = world([{type:"house",model:site,setProgress:site.setProgress,progress:30},
    {type:"windmill",model:build("windmill"),x:400}]);
  const motion = createMotion(viewer, richGeometry, ()=>0, {uploads:0});
  motion.sync(r,state);
  motion.pose(r,1,12);
  const heights = () => [...viewer.meshes.values()].map(m=>m.data[5]);
  assert(heights().some(y=>Math.abs(y-.3)<1e-6));
  for (const {data} of viewer.meshes.values()) assert(data[12]<200);
  state.buildings[0].buildProgress = 60;
  site.setProgress(60);
  motion.pose(r,1,12);
  assert(heights().some(y=>Math.abs(y-.6)<1e-6));
});

test("a mixed town shares its moving meshes", t => {
  const list = WORKPLACES.map((type,i)=>({type,model:build(type,i+1),x:i%6,z:i/6}));
  for (let i=0;i<120;i++) list.push({type:"house",model:build("house",100+i,1+i%3),x:i%6,z:i%5});
  const {r,state} = world(list);
  const stats = {uploads:0};
  const viewer = recorder();
  const motion = createMotion(viewer, richGeometry, ()=>0, stats);
  let start = performance.now();
  motion.sync(r,state);
  const setup = performance.now()-start;
  motion.pose(r,1,12);
  start = performance.now();
  for(let i=0;i<60;i++) motion.pose(r,1+i/60,12);
  const frame = (performance.now()-start)/60;
  start = performance.now();
  for(let i=0;i<60;i++) for(const {model} of r.buildingEntries.values()) model.animate(2+i/60,12);
  const animate = (performance.now()-start)/60;
  start = performance.now();
  for(let i=0;i<60;i++) for(const {moving} of r.buildingEntries.values()) for(const m of moving) m.updateMatrixWorld(true);
  const matrices = (performance.now()-start)/60;
  assert(stats.motion.draws < stats.motion.instances/2);
  t.diagnostic(JSON.stringify({setup, animate, matrices, frame:frame, ...stats.motion}));
});

test("one motion upload covers all ranges, including shrinking and empty batches", () => {
  const viewer = recorder();
  const stats = {uploads:0};
  viewer.update_motion = (ranges,data) => {
    viewer.updates++;
    let offset = 0;
    for (let i=0;i<ranges.length;i+=2) {
      const row = viewer.meshes.get(ranges[i]);
      const next = offset + 20*ranges[i+1];
      row.data = data.slice(offset,next);
      offset = next;
    }
    assert.equal(offset,data.length);
  };
  const {r,state} = world([{type:"windmill",model:build("windmill")},{type:"house",model:build("house")}]);
  const motion = createMotion(viewer,richGeometry,()=>0,stats);
  for (let n=2; n>=0; n--) {
    state.buildings.length = n;
    motion.sync(r,state);
    motion.pose(r,1,12);
    motion.pose(r,1,12);
    assert.equal(viewer.updates,3-n);
    assert.equal([...viewer.meshes.values()].reduce((acc,m)=>acc+m.data.length,0),stats.motion.instances*20);
  }
  assert.equal(viewer.meshes.size,0);
});

test("the houses in the bay stay in view from afar and leave when they are rebuilt", () => {
  const viewer = recorder();
  const {r,state} = world([]);
  r.camera.lookAt(0,0,-120);
  r.camera.updateMatrixWorld();
  r.camFrustum.setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(r.camera.projectionMatrix, r.camera.matrixWorldInverse));
  const place = (level, z) => {
    const model = council.buildCouncilLandmark(mats, "craft", level, 0);
    batch.batchArchitecture(model, {splitDetail:true});
    model.group.position.set(0,0,z);
    model.group.updateMatrixWorld(true);
    return {model};
  };
  r.landmarks = new Map([["craft", place(3,-120)]]);
  assert.deepEqual(harborModels(r).map(([id])=>id), ["council-craft"]);
  const motion = createMotion(viewer, richGeometry, ()=>0, {uploads:0});
  motion.sync(r,state);
  motion.pose(r,1,12);
  assert(viewer.meshes.size>0, "the wheel turns at the far end of the bay too");
  assert([...viewer.meshes.values()].every(({data})=>data[14]<-100));
  const wheel = r.landmarks.get("craft").model.group;
  let claimed = 0;
  wheel.traverse(m=>{ claimed += motion.claims(m); });
  assert(claimed>0);
  r.landmarks.set("craft", place(4,-120));
  motion.sync(r,state);
  motion.pose(r,1,12);
  r.landmarks.get("craft").model.group.traverse(m=>{ claimed -= motion.claims(m); });
  assert(claimed<=0, "the next level brings its own moving parts");
  r.landmarks.clear();
  motion.sync(r,state);
  motion.pose(r,2,12);
  assert.equal(viewer.meshes.size,0);
});

test("each house in the bay is one chunk and lights its own deck", t => {
  // The ground wear map asks for a canvas. Its content doesn't matter here.
  const context = {clearRect(){}, drawImage(){}, fillRect(){}, getImageData:()=>({data:new Uint8ClampedArray(4)})};
  globalThis.document = {createElement:()=>({width:0, height:0, getContext:()=>context})};
  t.after(() => { delete globalThis.document; });
  const worlds = new Map(), lamps = [];
  const viewer = {
    upload_world(key,verts,indices){ worlds.set(key,indices.length); }, remove_world(key){ worlds.delete(key); },
    upload_instanced(){}, remove_instanced(){}, update_instances(){}, upload_ground_wear(){}, set_season(){}, upload_texture(){},
    set_lamps(key,verts,indices){ lamps.push([key,verts.length,indices.length]); },
  };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1,1), new THREE.MeshStandardMaterial());
  const r = {terrainRig:{terrainMesh:ground, waterMesh:ground}, roadTopologyVersion:1, roadNetworks:new Map(), blocks:new Map(),
    buildingEntries:new Map(), buildingGroup:new THREE.Group(), lastBuildingLayoutHash:1, honorMask:0, hasConstructionSites:false,
    forestHash:1, forestPlanning:false, occupancyHash:1, forestLayer:{group:new THREE.Group(), canopyGroup:new THREE.Group()}, natureLayer:null,
    ...world([]).r, landmarks:new Map()};
  const add = level => {
    const model = council.buildCouncilLandmark(mats, "sail", level, 0);
    batch.batchArchitecture(model, {splitDetail:true});
    model.group.updateMatrixWorld(true);
    r.landmarks.set("sail", {model});
  };
  const state = {tick:0, tiles:[], buildings:[]};
  const {update} = stream(viewer, false, true, false);
  const show = () => update(r, state, new Float32Array(128));
  show();
  assert.deepEqual(lamps, []);
  const town = worlds.size;
  mats.windowGlow.emissiveIntensity = .05; // as at noon
  add(2); show(); show();
  mats.windowGlow.emissiveIntensity = .42;
  assert.equal(lamps.length,1, "lamps are sent once");
  assert(lamps[0][1]>0 && lamps[0][2]>0);
  assert(worlds.size>town);
  add(3); show();
  assert.equal(lamps.length,2);
  assert.equal(lamps[1][0],lamps[0][0]);
  r.landmarks.clear(); show();
  assert.deepEqual(lamps[2],[lamps[0][0],0,0], "a house that left goes dark");
  assert.equal(worlds.size,town);
});
