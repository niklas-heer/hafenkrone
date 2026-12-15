import * as THREE from "three";
import { expect, it } from "vitest";
import { IslandShadowFrustum, alignShadowMap } from "./threeShadows.ts";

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
