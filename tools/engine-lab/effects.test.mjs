import test from "node:test";
import assert from "node:assert/strict";
import { BufferGeometry, Frustum, Group, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Points, PointsMaterial, Float32BufferAttribute } from "three";
import { createServer } from "vite";
import { stream } from "./scene.mjs";
import { coveragePixels, islandEffects } from "./wgpu/effects.mjs";

test("wake masks preserve linear coverage through the sRGB artwork atlas", () => {
  const rgba = new Uint8Array([0,0,0,0, 0,0,0,128, 0,0,0,255]);
  assert.deepEqual([...coveragePixels(rgba)], [0,0,0,255, 188,188,188,255, 255,255,255,255]);
  assert.equal(rgba[7],128);
});

test("effects keep blend order and release geometry when an island goes away", () => {
  const uploads = [], stats = {draws:0};
  let commands, poses;
  const viewer = {
    init_effects(){},
    effect_mesh(id, vertices, indices){ uploads.push({id, vertices:vertices.slice(), indices:indices.length}); },
    effect_frame(p,d){ commands = d.slice(); poses = p.slice(); },
  };
  const group = new Group();
  const r = {bay:{group}, seagulls:[], fleetShips:{}, festival:{}, honors:{}, landmarks:new Map(),
    smokePool:{group:new Group()}, fireMat:new MeshBasicMaterial()};
  const g = new PlaneGeometry();
  g.setAttribute("color",new Float32BufferAttribute(new Array(16).fill(.25),4));
  const m = new MeshBasicMaterial({transparent:true,opacity:.5});
  for (const order of [4,2]) {
    const mesh = new Mesh(g,m);
    mesh.frustumCulled=false;
    mesh.renderOrder=order;
    mesh.position.x=order;
    group.add(mesh);
  }
  const draw = islandEffects(viewer,r,stats,()=>0);
  const frame = i => { stats.draws=i; draw({buildings:[]},1); };
  frame(1);
  assert.deepEqual([...commands],[g.id,1,0,1,0,6, g.id,1,1,1,0,6]);
  assert.deepEqual([poses[12],poses[19],poses[36]],[2,.5,4]);
  assert.equal(uploads[0].vertices[11],.25);
  frame(2);
  assert.equal(uploads.length,1);
  g.attributes.position.needsUpdate=true;
  frame(3);
  assert.equal(uploads[1].indices,0);
  group.clear();
  frame(120);
  assert.equal(uploads.length,2);
  assert.equal(commands.length,0);
  frame(240);
  assert.equal(uploads[2].vertices.length,0);
  assert.equal(uploads[2].indices,0);
});

function scene() {
  const seen = {uploads:[]};
  const viewer = {
    init_effects(){},
    effect_mesh(id, vertices, indices){ seen.uploads.push({vertices:vertices.slice(), indices:[...indices]}); },
    effect_frame(p,d){ seen.poses = p.slice(); seen.commands = d.slice(); },
  };
  const group = new Group();
  const r = {bay:{group}, seagulls:[], fleetShips:{}, festival:{}, honors:{}, landmarks:new Map(),
    smokePool:{group:new Group()}, fireMat:new MeshBasicMaterial(),
    camFrustum:new Frustum().setFromProjectionMatrix(new Matrix4()), castsIntoView:s => s.center.x < 9};
  const stats = {draws:1};
  const draw = islandEffects(viewer,r,stats,()=>0);
  return {seen, group, r, stats, draw:() => draw({buildings:[]},1)};
}

test("a caster outside the view keeps its shadow and leaves the visible passes", () => {
  const {seen, group, stats, draw} = scene();
  const g = new PlaneGeometry();
  const put = (x, castShadow, transparent=false) => {
    const mesh = new Mesh(g,new MeshBasicMaterial({transparent}));
    mesh.position.x = x;
    mesh.castShadow = castShadow;
    group.add(mesh);
  };
  put(0,false);       // visible only
  put(0,true);        // visible caster
  put(0,true,true);   // blended caster
  put(5,true);        // offscreen, shadow reaches the view
  put(5,false);       // offscreen, no shadow
  put(12,true);       // offscreen, shadow misses the view
  draw();
  const kinds = [...seen.commands].filter((_,i) => i%6 === 1);
  assert.deepEqual(kinds,[0,4,5,12]);
  assert.equal(stats.effects.shadows,3);
  group.children[1].castShadow = false;
  draw();
  assert.deepEqual([...seen.commands].filter((_,i) => i%6 === 1),[0,0,5,12]);
});

test("stars keep their CSS pixel size at every display scale", () => {
  const {seen, group, r, draw} = scene();
  const g = new BufferGeometry();
  g.setAttribute("position",new Float32BufferAttribute([0,0,0, .5,.5,0],3));
  const stars = new Points(g,new PointsMaterial({size:2.1,sizeAttenuation:false,transparent:true}));
  stars.castShadow = true;
  group.add(stars);
  let ratio = 2;
  r.renderer = {domElement:{width:2000,height:1000}, getPixelRatio:() => ratio};
  draw();
  assert.deepEqual([...seen.commands],[g.id,3,0,1,0,12]);
  const [{vertices, indices}] = seen.uploads;
  assert.equal(vertices.length,2*4*12);
  assert.deepEqual(indices,[0,1,2,2,1,3, 4,5,6,6,5,7]);
  const corners = [0,1,2,3].map(v => [...vertices.slice(v*12+3,v*12+8)]);
  assert.deepEqual(corners,[[-1,-1,0,0,0],[1,-1,0,1,0],[-1,1,0,0,1],[1,1,0,1,1]]);
  assert.deepEqual([...seen.poses.slice(21,23)],[Math.fround(4.2/2000),Math.fround(4.2/1000)]);
  ratio = 1;
  draw();
  assert.deepEqual([...seen.poses.slice(21,23)],[Math.fround(2.1/2000),Math.fround(2.1/1000)]);
  assert.equal(seen.uploads.length,1);
  stars.material.depthTest = false;
  draw();
  assert.equal(seen.poses[21],Math.fround(-2.1/2000));
  r.externalViewport = {width:1200, height:1800, ratio:1.5};
  draw();
  assert.deepEqual([...seen.poses.slice(21,23)],[Math.fround(-3.15/1200),Math.fround(3.15/1800)]);
  assert.equal(seen.uploads.length,1);
});

test("fires share one native effect mesh and disappear as each building recovers", () => {
  const uploads = [];
  let poses, commands;
  const viewer = {
    init_effects(){},
    effect_mesh(id, vertices, indices){ uploads.push({id,vertices,indices}); },
    effect_frame(p,d){ poses=p.slice(); commands=d.slice(); },
  };
  const buildings = Array.from({length:35},(_,id)=>({id,onFire:true}));
  const r = {bay:{}, seagulls:[], fleetShips:{}, festival:{}, honors:{}, landmarks:new Map(),
    smokePool:{group:new Group()}, fireMat:{color:{r:1,g:.2,b:.1}},
    buildingEntries:new Map(buildings.map(({id})=>[id,{cx:id,cz:11,groundY:.35}]))};
  const draw = islandEffects(viewer,r,{draws:1},()=>0);
  draw({buildings},0);
  assert.equal(uploads.length,1);
  assert.ok(uploads[0].indices.every(i=>i<uploads[0].vertices.length/12));
  assert.deepEqual([...commands],[uploads[0].id,0,0,35,0,42]);
  assert.deepEqual([...poses.slice(12,15)],[0,2,11]);
  assert.equal(poses[5],Math.fround(.85));
  draw({buildings:buildings.slice(34)},1);
  assert.equal(poses[12],34);
  assert.equal(poses.length,24);
  draw({buildings:[]},2);
  assert.equal(commands.length,0);
  assert.equal(uploads.length,1);
});

test("garden previews and island switches reuse their atlas layers", async t => {
  class Canvas {
    getContext() {
      return new Proxy({}, {
        get: (_, name) => name === "getImageData"
          ? (x,y,w,h) => ({data:new Uint8ClampedArray(w*h*4)})
          : () => ({addColorStop(){}}),
        set: () => true,
      });
    }
  }
  const globals = {HTMLCanvasElement:Canvas, ImageData:class {}, document:{createElement:() => new Canvas()}};
  for (const [name,value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
    t.after(() => previous ? Object.defineProperty(globalThis,name,previous) : delete globalThis[name]);
  }
  const server = await createServer({configFile:false, logLevel:"error", appType:"custom",
    server:{middlewareMode:true, hmr:false, ws:false}, optimizeDeps:{noDiscovery:true}});
  t.after(() => server.close());
  const { gardenPins } = await server.ssrLoadModule("/src/render/threePlanning.ts");
  const { createSparkleTexture } = await server.ssrLoadModule("/src/render/threeTextures.ts");

  const uploaded = [];
  let poses;
  const viewer = {init_effects(){}, effect_mesh(){}, effect_frame(p){ poses = p.slice(); },
    upload_texture(layer){ uploaded.push(layer); }};
  const overlayGroup = new Group(), bay = new Group();
  const r = {bay:{group:bay}, overlayGroup, seagulls:[], fleetShips:{}, festival:{}, honors:{}, landmarks:new Map(),
    smokePool:{group:new Group()}, externalViewport:{width:800,height:600,ratio:1},
    camFrustum:new Frustum().setFromProjectionMatrix(new Matrix4()), castsIntoView:() => false};
  // Use the real allocator, which stops at layer 63.
  const { textureLayer, stats } = stream(viewer);
  const draw = islandEffects(viewer,r,stats,textureLayer);
  const seen = new Set();
  for (let i=0; i<100; i++) {
    for (const group of [overlayGroup,bay]) {
      group.traverse(obj => { obj.material?.map?.dispose(); });
      group.clear();
    }
    const pins = gardenPins([{x:0,y:0}]);
    pins.frustumCulled = false;
    overlayGroup.add(pins);
    const sparkles = new Mesh(new PlaneGeometry(),new MeshBasicMaterial({map:createSparkleTexture(),transparent:true}));
    sparkles.frustumCulled = false;
    bay.add(sparkles);
    stats.draws++;
    draw({buildings:[]},i);
    seen.add(`${poses[20]},${poses[44]}`);
  }
  assert.deepEqual(uploaded,[1,2]);
  assert.deepEqual([...seen],["-1,2"]); // a negative layer marks a coverage mask
});
