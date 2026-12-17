import * as THREE from "three";
import { expect, it } from "vitest";
import {
  IslandShadowFrustum,
  SHADOW_FRUSTUM_BANDS,
  alignShadowMap,
  cameraNearForHeight,
  quantizeShadowHour,
  selectShadowHalf,
  shadowTuningForHalf,
} from "./threeShadows.ts";
import { sampleSunOffset } from "./threeDaylight.ts";

it("retains off-screen trees casting into the picture but rejects the opposite bank", () => {
  const view = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4());
  const volume = new IslandShadowFrustum(view, new THREE.Vector3(1, 1, 0));
  volume.setFromProjectionMatrix(new THREE.Matrix4().makeScale(0.01, 0.01, 0.01));
  const tree = new THREE.Box3(new THREE.Vector3(5, 0, 0), new THREE.Vector3(6, 6, 1));
  expect(view.intersectsBox(tree)).toBe(false);
  expect(volume.intersectsBox(tree)).toBe(true);
  tree.translate(new THREE.Vector3(-12, 0, 0));
  expect(volume.intersectsBox(tree)).toBe(false);
});

it("aligns shadows to light-space texels without turning the sun", () => {
  const light = new THREE.DirectionalLight();
  light.position.set(-5.4, 20, -8.7);
  const direction = light.position.clone().sub(light.target.position);
  const camera = light.shadow.camera;
  camera.position.copy(light.position);
  camera.lookAt(light.target.position);
  camera.updateMatrixWorld();
  alignShadowMap(light);
  expect(direction.distanceTo(light.position.clone().sub(light.target.position))).toBeLessThan(1e-10);
  const size = (camera.right - camera.left) / light.shadow.mapSize.x;
  for (const i of [0, 1]) {
    const pixels = light.position.dot(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, i)) / size;
    expect(pixels).toBeCloseTo(Math.round(pixels));
  }
});

it("anchoring shadow alignment at island center stabilizes town crates during panning and sun rotation", () => {
  const light = new THREE.DirectionalLight();
  light.shadow.mapSize.set(2048, 2048);
  const sc = light.shadow.camera;
  sc.left = -26;
  sc.right = 26;
  sc.top = 26;
  sc.bottom = -26;
  sc.near = 2;
  sc.far = 110;
  sc.updateProjectionMatrix();

  const anchor = { x: 64, y: 0.45, z: 64 };
  const crate = new THREE.Vector3(64, 0.5, 64);
  const project = (hour: number, targetX: number, targetZ: number, useAnchor: boolean) => {
    const offset = sampleSunOffset(hour);
    light.target.position.set(targetX, 0.45, targetZ);
    light.position.set(targetX + offset.x, 0.45 + offset.y, targetZ + offset.z);
    sc.position.copy(light.position);
    sc.lookAt(light.target.position);
    sc.updateMatrixWorld();
    alignShadowMap(light, useAnchor ? anchor : undefined);
    light.updateMatrixWorld();
    light.target.updateMatrixWorld();
    light.shadow.updateMatrices(light);
    const p = crate.clone().applyMatrix4(light.shadow.matrix);
    return { u: p.x * 2048, v: p.y * 2048 };
  };
  const fracDiff = (a: number, b: number) => Math.abs((((b - a) % 1) + 1.5) % 1 - 0.5);

  // Pure camera pan preserves exact fractional texel coordinates
  const panA = project(10, 64, 64, true);
  const panB = project(10, 64.37, 63.81, true);
  expect(fracDiff(panA.u, panB.u)).toBeLessThan(1e-6);
  expect(fracDiff(panA.v, panB.v)).toBeLessThan(1e-6);

  // When the sun advances by one island minute, anchoring at island center prevents world-origin grid sweep
  const unanchoredA = project(10, 64, 64, false);
  const unanchoredB = project(10 + 1 / 60, 64, 64, false);
  const anchoredA = project(10, 64, 64, true);
  const anchoredB = project(10 + 1 / 60, 64, 64, true);
  const unanchoredDrift = Math.hypot(fracDiff(unanchoredA.u, unanchoredB.u), fracDiff(unanchoredA.v, unanchoredB.v));
  const anchoredDrift = Math.hypot(fracDiff(anchoredA.u, anchoredB.u), fracDiff(anchoredA.v, anchoredB.v));
  expect(anchoredDrift).toBeLessThan(0.01);
  expect(anchoredDrift).toBeLessThan(unanchoredDrift * 0.1);
});

it("quantizes shadow sun hours per island minute and wraps smoothly across midnight", () => {
  expect(quantizeShadowHour(10)).toBe(10);
  expect(quantizeShadowHour(10.002)).toBe(10);
  expect(quantizeShadowHour(10.007)).toBe(10);
  expect(quantizeShadowHour(10 + 1 / 60)).toBeCloseTo(10 + 1 / 60, 8);
  expect(quantizeShadowHour(6.75)).toBeCloseTo(6.75, 8);
  expect(quantizeShadowHour(18.5)).toBeCloseTo(18.5, 8);
  expect(quantizeShadowHour(23.998)).toBe(0);
  expect(quantizeShadowHour(24)).toBe(0);
  expect(quantizeShadowHour(-0.002)).toBe(0);
  expect(quantizeShadowHour(Number.NaN)).toBe(10);
});

it("bands shadow frustum half-extents with hysteresis so zooming does not thrash texel scale", () => {
  // Close street zoom picks the tightest 10 and 16 bands for crisp walker/cart shadows
  let half = selectShadowHalf(9);
  expect(half).toBe(10);
  half = selectShadowHalf(14, half);
  expect(half).toBe(16);
  expect(selectShadowHalf(10.5, half)).toBe(16); // hysteresis holds 16 near boundary
  expect(selectShadowHalf(9.2, half)).toBe(10);

  half = selectShadowHalf(18, 26);
  expect(half).toBe(26);
  expect(selectShadowHalf(28, half)).toBe(26);
  half = selectShadowHalf(30, half);
  expect(half).toBe(40);
  // Small zoom reversal near the 28.26 boundary holds band 40 instead of flapping
  expect(selectShadowHalf(28, half)).toBe(40);
  expect(selectShadowHalf(26.5, half)).toBe(40);
  half = selectShadowHalf(25.5, half);
  expect(half).toBe(26);
  // Overview distances step up cleanly to 54 and 68
  expect(selectShadowHalf(56.16, 26)).toBe(54);
  expect(selectShadowHalf(75, 54)).toBe(68);
});

it("scales shadow normalBias above the PCF radius across every frustum band and tightens depth bias", () => {
  for (const half of SHADOW_FRUSTUM_BANDS) {
    const tuning = shadowTuningForHalf(half, 2048);
    const texel = (half * 2) / 2048;
    expect(tuning.radius).toBeLessThanOrEqual(1.2);
    expect(tuning.normalBias).toBeGreaterThan(tuning.radius * texel);
    expect(Math.abs(tuning.bias) * (tuning.far - 2)).toBeLessThan(texel * 1.1);
  }
});

it("raises perspective near plane at high zoom without risking foreground roof clipping", () => {
  expect(cameraNearForHeight(2.5)).toBe(0.35);
  expect(cameraNearForHeight(5.5)).toBe(0.35);
  const mid = cameraNearForHeight(10);
  const high = cameraNearForHeight(30);
  expect(mid).toBeGreaterThan(1.5);
  expect(mid).toBeLessThan(10 - 5.5);
  expect(high).toBe(8);
  expect(high).toBeLessThan(30 - 5.5);
});
