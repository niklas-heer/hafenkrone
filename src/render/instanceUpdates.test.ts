import { InstancedBufferAttribute } from "three";
import { expect, it } from "vitest";
import { IslandResolution, islandPixelRatio, scenePixelRatio, uploadActive } from "./instanceUpdates.ts";

it("keeps a single range when the pool shrinks or a draw is skipped",()=>{
  const matrix=new InstancedBufferAttribute(new Float32Array(128*16),16);
  uploadActive(matrix,64);
  uploadActive(matrix,2);
  expect(matrix.updateRanges).toEqual([{start:0,count:32}]);
  uploadActive(matrix,0);
  expect(matrix.version).toBe(2);
});
it("caps touch rendering by area and keeps 1x and small retina screens sharp",()=>{
  expect(islandPixelRatio(1376,1032,2,true)**2*1376*1032).toBeCloseTo(4_500_000);
  expect(islandPixelRatio(1180,820,2,true)).toBe(2);
  expect(islandPixelRatio(1180,820,1,true)).toBe(1);
  expect(islandPixelRatio(390,844,3,true)).toBe(2);
  expect(islandPixelRatio(1920,1080,2,false)).toBe(2);
});

it("draws small canvases in full and large ones with fewer pixels", () => {
  expect(scenePixelRatio(1180, 820, 1)).toBe(1);
  expect(scenePixelRatio(1920, 1080, 1)).toBeCloseTo(0.761, 3);
  expect(scenePixelRatio(3840, 2160, 1)).toBe(0.7);
  expect(scenePixelRatio(1180, 820, 2)).toBeCloseTo(1.2);
  expect(scenePixelRatio(390, 700, 2)).toBe(2);
});

it("keeps a helpful resolution step and restores detail after sustained recovery", () => {
  const scale = new IslandResolution(1.5);
  const window = (late: number) => {
    for (let i = 0; i < 90; i++) scale.sample(i < late ? 33 : 16);
  };
  window(3);
  expect(scale.ratio).toBe(1.5);
  window(60);
  expect(scale.ratio).toBeCloseTo(1.2);
  window(30);
  expect(scale.ratio).toBeCloseTo(0.96);
  for (let i = 0; i < 7; i++) window(0);
  expect(scale.ratio).toBeCloseTo(0.96);
  window(0);
  expect(scale.ratio).toBeCloseTo(1.2);
  for (let i = 0; i < 12; i++) window(0);
  expect(scale.ratio).toBe(1.5);
});

it.each([33, 100])("undoes an ineffective trial and backs off at a fixed %i ms cadence", dt => {
  const scale = new IslandResolution(1.5);
  for (let i = 0; i < 90; i++) scale.sample(dt);
  expect(scale.ratio).toBeCloseTo(1.2);
  for (let i = 0; i < 90; i++) scale.sample(dt);
  expect(scale.ratio).toBe(1.5);
  for (let i = 0; i < 20 * 90; i++) scale.sample(dt);
  expect(scale.ratio).toBeCloseTo(1.2);
  for (let i = 0; i < 90; i++) scale.sample(dt);
  // A second failed trial now waits twice as long.
  for (let i = 0; i < 30 * 90; i++) scale.sample(dt);
  expect(scale.ratio).toBe(1.5);
});

it("recognises faster frames even when every frame is still late", () => {
  const scale = new IslandResolution(1.5);
  for (let i = 0; i < 90; i++) scale.sample(100);
  for (let i = 0; i < 90; i++) scale.sample(60);
  expect(scale.ratio).toBeCloseTo(0.96);
  for (let i = 0; i < 90; i++) scale.sample(60);
  expect(scale.ratio).toBeCloseTo(1.2);
});
