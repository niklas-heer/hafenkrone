import * as THREE from "three";
import { expect, it } from "vitest";
import { FacingMarker, gardenPins, previewRoad, RoadHandles } from "./threePlanning.ts";
import { disposeObject3D } from "./threeRenderer.ts";

it("keeps a flower clear of the compass and restores its exact roof position on rotation", () => {
  const view = new THREE.PerspectiveCamera(42, 320 / 568, 0.1, 200);
  view.position.set(0, 20, 0);
  view.up.set(0, 0, -1);
  view.lookAt(0, 0, 0);
  view.updateMatrixWorld();
  const pins = gardenPins([{ x: 0, y: 1.36 }, { x: 3, y: 4 }]);
  const marker = new FacingMarker(0, 0, 2, 0, pins);
  const positions = pins.geometry.getAttribute("position") as THREE.BufferAttribute;
  const original = positions.array.slice();
  marker.align(view, 568);
  const sign = new THREE.Vector3(0, 0.6, 1.36).project(view);
  const pin = new THREE.Vector3().fromBufferAttribute(positions, 0).project(view);
  expect(Math.abs(pin.y - sign.y) * 284).toBeCloseTo(32);
  expect(positions.array.slice(3)).toEqual(original.slice(3));
  const version = positions.version;
  marker.align(view, 568);
  expect(positions.version).toBe(version);
  marker.rotation.y = Math.PI;
  marker.align(view, 568);
  expect(positions.array).toEqual(original);
  disposeObject3D(marker, new Set());
  disposeObject3D(pins, new Set());
});

it("shares the flower pixels between previews that dispose their own textures", () => {
  const [first, second] = [gardenPins([{ x: 0, y: 0 }]), gardenPins([{ x: 1, y: 1 }])]
    .map(pins => (pins.material as THREE.PointsMaterial).map as THREE.DataTexture);
  expect(second).not.toBe(first);
  expect(second!.image.data).toBe(first!.image.data);
});

it("draws both ends of a free route at 40 px on every zoom and leaves a suggested connection alone", () => {
  const tiles = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }];
  const plan = { from: tiles[0]!, to: tiles[2]!, kind: "dirt" as const, path: tiles, fresh: tiles, upgrades: [], gold: 12 };
  const handles = previewRoad(new THREE.Group(), plan, true, (_x, _y, lift) => lift, "to")!;
  expect(handles).toBeInstanceOf(RoadHandles);
  for (const distance of [8, 40, 120]) {
    const view = new THREE.PerspectiveCamera(42, 1180 / 820, 0.1, 400);
    view.position.set(0, distance, distance / 2);
    view.lookAt(0, 0, 0);
    view.updateMatrixWorld();
    handles.align(view, 820);
    for (const name of ["road-start", "road-end"]) {
      const sign = handles.getObjectByName(name)!;
      sign.updateMatrixWorld(true);
      const rim = (y: number) => new THREE.Vector3(0, y, 0).applyMatrix4(sign.matrixWorld).project(view).y * 410;
      expect(rim(1) - rim(-1)).toBeCloseTo(40, 1);
    }
  }
  expect(previewRoad(new THREE.Group(), { ...plan, connection: true }, true, (_x, _y, lift) => lift)).toBeUndefined();
  expect(previewRoad(new THREE.Group(), { ...plan, to: null }, true, (_x, _y, lift) => lift)).toBeUndefined();
});
