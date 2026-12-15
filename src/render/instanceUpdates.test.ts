import { InstancedBufferAttribute } from "three";
import { expect, it } from "vitest";
import { IslandResolution, islandPixelRatio, uploadActive } from "./instanceUpdates.ts";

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

it("keeps a helpful resolution step and restores detail after sustained recovery", () => {
  const scale = new IslandResolution(1.75);
  const window = (late: number) => {
    for (let i = 0; i < 90; i++) scale.sample(i < late ? 33 : 16);
  };
  window(3);
  expect(scale.ratio).toBe(1.75);
  window(60);
  expect(scale.ratio).toBe(1.375);
  window(30);
  expect(scale.ratio).toBe(1);
  for (let i = 0; i < 7; i++) window(0);
  expect(scale.ratio).toBe(1);
  window(0);
  expect(scale.ratio).toBe(1.375);
  for (let i = 0; i < 12; i++) window(0);
  expect(scale.ratio).toBe(1.75);
});

it.each([33, 100])("undoes an ineffective trial and backs off at a fixed %i ms cadence", dt => {
  const scale = new IslandResolution(1.76);
  for (let i = 0; i < 90; i++) scale.sample(dt);
  expect(scale.ratio).toBeCloseTo(1.385);
  for (let i = 0; i < 90; i++) scale.sample(dt);
  expect(scale.ratio).toBe(1.76);
  for (let i = 0; i < 20 * 90; i++) scale.sample(dt);
  expect(scale.ratio).toBeCloseTo(1.385);
  for (let i = 0; i < 90; i++) scale.sample(dt);
  // A second failed trial now waits twice as long.
  for (let i = 0; i < 30 * 90; i++) scale.sample(dt);
  expect(scale.ratio).toBe(1.76);
});

it("recognises faster frames even when every frame is still late", () => {
  const scale = new IslandResolution(1.76);
  for (let i = 0; i < 90; i++) scale.sample(100);
  for (let i = 0; i < 90; i++) scale.sample(60);
  expect(scale.ratio).toBe(1);
  for (let i = 0; i < 90; i++) scale.sample(60);
  expect(scale.ratio).toBeCloseTo(1.385);
});
