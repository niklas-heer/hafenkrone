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
  expect(islandPixelRatio(1376,1032,2)**2*1376*1032).toBeCloseTo(4_500_000);
  expect(islandPixelRatio(1180,820,2)).toBe(2);
  expect(islandPixelRatio(1180,820,1)).toBe(1);
  expect(islandPixelRatio(390,844,3)).toBe(2);
  expect(islandPixelRatio(1920,1080,2)**2*1920*1080).toBeCloseTo(4_500_000);
  // A plain 4K monitor keeps its own pixels.
  expect(islandPixelRatio(3840,2160,1)).toBe(1);
});

it("draws small canvases in full and large ones with fewer pixels", () => {
  expect(scenePixelRatio(1180, 820, 1)).toBe(1);
  expect(scenePixelRatio(1920, 1080, 1)).toBeCloseTo(0.761, 3);
  expect(scenePixelRatio(3840, 2160, 1)).toBe(0.7);
  expect(scenePixelRatio(1180, 820, 2)).toBeCloseTo(1.2);
  expect(scenePixelRatio(390, 700, 2)).toBe(2);
});

it("lowers expensive effects first, then resolution, and restores detail after sustained recovery", () => {
  const scale = new IslandResolution(1.5);
  const feedWindow = (dt: number, lateCount = 0) => {
    let elapsed = 0;
    let frames = 0;
    while (!(elapsed >= 1800 && frames >= 4)) {
      const sampleDt = frames < lateCount ? 33 : dt;
      scale.sample(sampleDt);
      elapsed += sampleDt;
      frames++;
    }
  };
  // Occasional slow frames do not trigger adaptation.
  feedWindow(16, 2);
  expect(scale.level).toBe(0);
  expect(scale.ratio).toBe(1.5);

  // Moderate slowness (40 ms -> 32 ms -> 27 ms): trims effects first at full resolution.
  feedWindow(40);
  expect(scale.level).toBe(1);
  expect(scale.profile.ao).toBe(false);
  expect(scale.profile.bloom).toBe(false);
  expect(scale.profile.mirror).toBe(false);
  expect(scale.ratio).toBe(1.5);

  feedWindow(32);
  expect(scale.level).toBe(2);
  expect(scale.profile.grassScale).toBe(0);
  expect(scale.profile.edges).toBe(false);
  expect(scale.ratio).toBe(1.5);

  // Still slow after effect cuts: now lowers resolution.
  feedWindow(27);
  expect(scale.level).toBe(3);
  expect(scale.ratio).toBeCloseTo(1.2);

  // Confirm resolution step helped, then hold steady 16 ms frames to restore without flicker.
  feedWindow(16);
  for (let i = 0; i < 4; i++) feedWindow(16);
  expect(scale.level).toBe(3);
  feedWindow(16);
  expect(scale.level).toBe(2);
  for (let i = 0; i < 12; i++) feedWindow(16);
  expect(scale.level).toBe(0);
  expect(scale.ratio).toBe(1.5);
});

it.each([33, 100])("undoes an ineffective trial and backs off at a fixed %i ms cadence", dt => {
  const scale = new IslandResolution(1.5);
  const feedWindow = () => {
    let elapsed = 0;
    let frames = 0;
    while (!(elapsed >= 1800 && frames >= 4)) {
      scale.sample(dt);
      elapsed += dt;
      frames++;
    }
  };
  feedWindow();
  expect(scale.level).toBeGreaterThan(0);
  // At 100 ms (severe slowness) it tries resolution too before concluding nothing helps.
  feedWindow();
  if (dt >= 50) feedWindow();
  expect(scale.level).toBe(0);
  expect(scale.ratio).toBe(1.5);
  // Stays backed off across the retry wait, then tries again on window 15.
  for (let w = 0; w < 14; w++) feedWindow();
  expect(scale.level).toBe(0);
  feedWindow();
  expect(scale.level).toBeGreaterThan(0);
});

it("recognises faster frames even when every frame is still late", () => {
  const scale = new IslandResolution(1.2);
  // 6 fps (166 ms): reacts within ~2 seconds by dropping expensive effects first.
  for (let i = 0; i < 12; i++) scale.sample(166);
  expect(scale.level).toBe(2);
  expect(scale.ratio).toBe(1.2);

  // Effects cut frame time to 115 ms (still > 100 ms, 31% faster): keeps going into resolution.
  for (let i = 0; i < 17; i++) scale.sample(115);
  expect(scale.level).toBe(3);
  expect(scale.ratio).toBeCloseTo(1.2 * 0.8);

  // Resolution cuts frame time further to 75 ms -> level 4 -> 50 ms -> level 5.
  for (let i = 0; i < 25; i++) scale.sample(75);
  expect(scale.level).toBe(4);
  expect(scale.ratio).toBeCloseTo(1.2 * 0.64);
  expect(scale.profile.canvasMode).toBe("scene");
  expect(scale.profile.detailCharacters).toBe(0);

  for (let i = 0; i < 38; i++) scale.sample(50);
  expect(scale.level).toBe(5);
  expect(scale.ratio).toBeCloseTo(1.2 * 0.5);
});

it("holds a fast display to its pace, and leaves a 60 Hz one alone", () => {
  const run = (pace: number, slow: number, slowShare: number) => {
    const scale = new IslandResolution(1.5);
    // Warm up two windows at nominal pace.
    for (let i = 0; i < Math.ceil(4000 / pace); i++) scale.sample(pace);
    const n = Math.ceil(2000 / pace);
    const lateCount = Math.round(n * slowShare);
    for (let i = 0; i < n; i++) scale.sample(i < lateCount ? slow : pace);
    return scale.level;
  };
  expect(run(8.3, 16.7, 0.55)).toBeGreaterThan(0);
  expect(run(8.3, 16.7, 0.1)).toBe(0);
  expect(run(16.7, 16.7, 1.0)).toBe(0);
});

it("waits longer each time full detail turns out to be too much", () => {
  const scale = new IslandResolution(1.5);
  const feed = (dt: number, ms: number) => { for (let t = 0; t < ms; t += dt) scale.sample(dt); };
  const recoverMs = () => {
    let ms = 0;
    while (scale.level > 0 && ms < 200_000) {
      scale.sample(16);
      ms += 16;
    }
    return ms;
  };
  feed(40, 2000);
  expect(scale.level).toBe(1);
  // Confirm reduction helped.
  feed(16, 2000);
  const first = recoverMs();
  // Immediately too slow again after restoring to level 0.
  feed(40, 2000);
  expect(scale.level).toBe(1);
  feed(16, 2000);
  expect(recoverMs()).toBeGreaterThan(first * 1.5);
});

it("reacts within a few seconds at 6 fps and keeps stepping down as frames improve from 166 ms", () => {
  const scale = new IslandResolution(1.2);
  // 15 frames at 166 ms = 2.49 seconds: slow tablet must already start adapting.
  for (let i = 0; i < 15; i++) scale.sample(166);
  expect(scale.level).toBeGreaterThan(0);
  // Reducing effects brings frames from 166 ms down to 115 ms (still > 100 ms,
  // which previously failed trial detection under the 100 ms clamp).
  const afterFirst = scale.level;
  for (let i = 0; i < 20; i++) scale.sample(115);
  expect(scale.level).toBeGreaterThan(afterFirst);
  expect(scale.ratio).toBeLessThan(1.2);
});
