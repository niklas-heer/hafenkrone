import test from "node:test";
import assert from "node:assert/strict";
import { Group, Mesh, MeshBasicMaterial, PlaneGeometry, Float32BufferAttribute } from "three";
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
