import test from "node:test";
import assert from "node:assert/strict";
import { BufferAttribute, Group, InstancedMesh, Mesh, MeshStandardMaterial, PlaneGeometry, Texture } from "three";
import { DAYS_PER_SEASON, TICKS_PER_DAY } from "../../engine/calendar.ts";
import { richGeometry, splitWorldGeometry, splitInstances, stream } from "./scene.mjs";

test("splitting a mesh preserves winding, shared corners and packed material bits", () => {
  const vertices = new Float32Array(6 * 12).subarray(12);
  const words = new Uint32Array(vertices.buffer, vertices.byteOffset, vertices.length);
  for (const [i, x] of [-60,-55,0,55,60].entries()) {
    vertices[i*12] = x;
    vertices[i*12+2] = i % 2;
    words[i*12+11] = 0x7f800001 + i; // NaN payload if copied as a JS float
  }
  const indices = Uint32Array.from({length: 300*3}, (_,i)=>[0,1,2,2,4,3][i%6]);
  const cells = splitWorldGeometry(vertices, indices);
  assert.equal(cells.length, 2);
  for (const [i,cell] of cells.entries()) {
    const bits = new Uint32Array(cell.verts.buffer);
    const order = i ? [2,4,3] : [0,1,2];
    assert.equal(cell.verts.length, 36);
    assert.equal(cell.indices.length, 450);
    cell.indices.forEach((v,j)=>assert.equal(bits[v*12+11], words[order[j%3]*12+11]));
  }
  assert.deepEqual(splitWorldGeometry(vertices,new Uint32Array()),[]);
});

test("woodland cells keep the entire transform and tint for each tree", () => {
  const trees = Float32Array.from({length:40*20},(_,i)=>i);
  for (let i=0;i<40;i++) {
    trees[i*20+12] = i%2 ? 40 : -40;
    trees[i*20+14] = 4;
  }
  const cells = splitInstances(trees);
  assert.equal(cells.length,2);
  for (const [cell,data] of cells.entries()) {
    assert.equal(data.length,400);
    for (let i=0;i<20;i++) {
      const start = (i*2+cell)*20;
      assert.deepEqual(data.subarray(i*20,i*20+20),trees.subarray(start,start+20));
    }
  }
  assert.deepEqual(splitInstances(new Float32Array()),[]);
});

test("stone relief shares the material word without changing metalness or transparent masks", t => {
  class Canvas {}
  const previous = globalThis.HTMLCanvasElement;
  globalThis.HTMLCanvasElement = Canvas;
  t.after(() => {
    if (previous === undefined) delete globalThis.HTMLCanvasElement;
    else globalThis.HTMLCanvasElement = previous;
  });
  const bump = new Texture(new Canvas());
  const material = new MeshStandardMaterial({bumpMap:bump, bumpScale:.036, metalness:.8});
  const mesh = new Mesh(new PlaneGeometry(), material);
  function pack(layer) {
    const {verts} = richGeometry([[mesh,mesh.geometry.index.array]], layer);
    return { flags:new Uint32Array(verts.buffer)[11] >>> 28, v:verts[7] };
  }
  assert.deepEqual(pack((colour,height)=>{
    assert.equal(colour,null);
    assert.equal(height,bump);
    return 17;
  }), {flags:15,v:0});
  assert.equal(pack(()=>0).flags,1);
  material.transparent = true;
  assert.equal(pack((_,height)=>{ assert.equal(height,null); return 5; }).flags,1);
  material.transparent = false;
  mesh.geometry.deleteAttribute("uv");
  assert.equal(pack(()=>5).flags,1);
});

test("seasons tint the meadow through the shader and re-upload only the repainted canopy", () => {
  const worldUploads = [];
  const instancedUploads = [];
  const seasons = [];
  const viewer = {
    upload_world(key, verts, indices, role) { worldUploads.push({ key, verts: verts.slice(), indices, role }); },
    remove_world() {},
    upload_instanced(key, verts, indices, data) { instancedUploads.push({ key, verts: verts.slice(), indices, data }); },
    remove_instanced() {},
    upload_ground_wear() {},
    set_season(...tint) { seasons.push(tint); },
    upload_texture() {},
  };

  const terrainGeo = new PlaneGeometry(1, 1);
  const terrainColors = new BufferAttribute(new Float32Array(terrainGeo.attributes.position.count * 3).fill(0.4), 3);
  terrainGeo.setAttribute("color", terrainColors);
  const terrainMesh = new Mesh(terrainGeo, new MeshStandardMaterial({ vertexColors: true }));
  const waterMesh = new Mesh(new PlaneGeometry(1, 1), new MeshStandardMaterial());

  const canopyGeo = new PlaneGeometry(1, 1);
  const canopyColors = new BufferAttribute(new Float32Array(canopyGeo.attributes.position.count * 3).fill(0.3), 3);
  canopyGeo.setAttribute("color", canopyColors);
  const canopy = new InstancedMesh(canopyGeo, new MeshStandardMaterial({ vertexColors: true }), 1);
  canopy.name = "tree-oak-foliage";
  const canopyGroup = new Group();
  canopyGroup.add(canopy);
  const forestGroup = new Group();

  const r = {
    terrainRig: { terrainMesh, waterMesh },
    roadTopologyVersion: 1,
    roadNetworks: new Map(),
    blocks: new Map(),
    buildingEntries: new Map(),
    buildingGroup: new Group(),
    lastBuildingLayoutHash: 1,
    honorMask: 0,
    hasConstructionSites: false,
    forestHash: 1,
    forestPlanning: false,
    occupancyHash: 1,
    forestLayer: { group: forestGroup, canopyGroup },
    natureLayer: null,
  };
  const state = { tick: 0, tiles: [], buildings: [] };

  const previousDoc = globalThis.document;
  globalThis.document = {
    createElement() {
      return {
        width: 0,
        height: 0,
        getContext() {
          return {
            clearRect() {},
            drawImage() {},
            fillRect() {},
            getImageData: () => ({ data: new Uint8ClampedArray(4) }),
          };
        },
      };
    },
  };
  try {
    const { update } = stream(viewer, false, false, false);
    const frame = new Float32Array(128);

    update(r, state, frame, false);
    const initialTerrainUploads = worldUploads.filter(u => u.role === 1).length;
    const initialForestUploads = instancedUploads.length;
    assert.equal(initialTerrainUploads, 1);
    // Each canopy uploads its solid core and its leaf cards.
    assert.equal(initialForestUploads, 2);

    // Unchanged frame performs zero redundant uploads and zero redundant set_season writes.
    const seasonsAfterFirst = seasons.length;
    update(r, state, frame, false);
    assert.equal(worldUploads.filter(u => u.role === 1).length, 1);
    assert.equal(instancedUploads.length, 2);
    assert.equal(seasons.length, seasonsAfterFirst);

    // A new season repaints the oak canopy; the meadow mesh stays as it is.
    canopyColors.setXYZ(0, 0.91, 0.42, 0.18);
    canopyColors.needsUpdate = true;
    const spring = seasons.at(-1);
    state.tick = 3 * DAYS_PER_SEASON * TICKS_PER_DAY;

    update(r, state, frame, false);
    assert.equal(seasons.at(-1).length, 4);
    assert.ok(seasons.at(-1)[3] > spring[3] + 0.1);
    assert.equal(worldUploads.filter(u => u.role === 1).length, 1);
    assert.equal(instancedUploads.length, 4);
    assert.ok(Math.abs(instancedUploads[3].verts[8] - 0.91) < 1e-4);

    // Subsequent frame at same season step stays cached without resending season or rescanning blocks.
    const seasonsAfterWinter = seasons.length;
    const origEntries = r.blocks.entries.bind(r.blocks);
    let blockScans = 0;
    r.blocks.entries = () => { blockScans++; return origEntries(); };
    update(r, state, frame, false);
    assert.equal(worldUploads.filter(u => u.role === 1).length, 1);
    assert.equal(instancedUploads.length, 4);
    assert.equal(seasons.length, seasonsAfterWinter);
    assert.equal(blockScans, 0);

    // A rebuilt town block is read again, even when the number of blocks stays the same.
    r.blocks.revision = 1;
    update(r, state, frame, false);
    assert.ok(blockScans > 0);
    blockScans = 0;
    update(r, state, frame, false);
    assert.equal(blockScans, 0);
  } finally {
    if (previousDoc === undefined) delete globalThis.document;
    else globalThis.document = previousDoc;
  }
});
