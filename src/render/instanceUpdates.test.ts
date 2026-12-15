import { InstancedBufferAttribute } from "three";
import { expect, it } from "vitest";
import { islandPixelRatio, uploadActive } from "./instanceUpdates.ts";

it("keeps a single range when the pool shrinks or a draw is skipped",()=>{
  const matrix=new InstancedBufferAttribute(new Float32Array(128*16),16);
  uploadActive(matrix,64);
  uploadActive(matrix,2);
  expect(matrix.updateRanges).toEqual([{start:0,count:32}]);
  uploadActive(matrix,0);
  expect(matrix.version).toBe(2);
});
it("caps touch rendering by area and keeps 1x and small retina screens sharp",()=>{
  expect(islandPixelRatio(1180,820,2,true)**2*1180*820).toBeCloseTo(3_000_000);
  expect(islandPixelRatio(1180,820,1,true)).toBe(1);
  expect(islandPixelRatio(390,844,3,true)).toBe(2);
  expect(islandPixelRatio(1920,1080,2,false)).toBe(2);
});
