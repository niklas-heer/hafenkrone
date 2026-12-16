import test from "node:test";
import assert from "node:assert/strict";
import { splitWorldGeometry, splitInstances } from "./scene.mjs";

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
