import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Facing } from "../engine/types.ts";
import { batchArchitecture } from "./threeBatch.ts";
import {
  createDoorFittings,
  createFanRosette,
  createFlowerBox,
  createGuildSign,
  createKontorCraft,
  createShutterTrim,
} from "./threeCraft.ts";
import { harborModel } from "./threeHarbor.ts";
import { buildBuilding3D } from "./threeModels.ts";
import { collectBankMaterials, createPaintedMaterialBank, disposePaintedMaterialBank } from "./threeTextures.ts";

interface Plane {
  normal: THREE.Vector3;
  points: THREE.Vector3[];
}

function worldFaces(root: THREE.Object3D): Plane[] {
  const faces: Plane[] = [];
  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const geo = obj.geometry as THREE.BufferGeometry;
    const pos = geo.getAttribute("position");
    const count = geo.index?.count ?? pos.count;
    for (let i = 0; i < count; i += 3) {
      const points = [0, 1, 2].map((k) =>
        new THREE.Vector3().fromBufferAttribute(pos, geo.index ? geo.index.getX(i + k) : i + k).applyMatrix4(obj.matrixWorld),
      );
      const normal = new THREE.Triangle(...(points as [THREE.Vector3, THREE.Vector3, THREE.Vector3])).getNormal(new THREE.Vector3());
      faces.push({ normal, points });
    }
  });
  return faces;
}

/** Triangles on one plane, facing the same way, that overlap by more than an edge. */
function fights(a: Plane, b: Plane): boolean {
  if (a.normal.dot(b.normal) < 0.9999) return false;
  if (Math.abs(a.normal.dot(b.points[0]!) - a.normal.dot(a.points[0]!)) > 0.0004) return false;
  for (const face of [a, b]) {
    for (let i = 0; i < 3; i++) {
      const axis = face.points[(i + 1) % 3]!.clone().sub(face.points[i]!).cross(a.normal).normalize();
      const pa = a.points.map((p) => p.dot(axis));
      const pb = b.points.map((p) => p.dot(axis));
      if (Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb)) < 0.0005) return false;
    }
  }
  return true;
}

describe("handcrafted facade details", () => {
  it("builds light, finite reliefs from bank materials", () => {
    const mats = createPaintedMaterialBank();
    const bank = collectBankMaterials(mats);
    const parts: [THREE.Object3D, number][] = [
      [createShutterTrim(0.11, 0.3, mats.pennantCream), 16],
      [createFlowerBox(0.32, mats, mats.pennantRed), 60],
      [createFanRosette(0.12, mats.pennantCream), 16],
      [createDoorFittings(0.4, 0.54, mats), 28],
      [createGuildSign("crown", 0.13, mats.pennantBlue, mats), 150],
      [createGuildSign("fish", 0.085, mats.pennantCream, mats), 160],
      [createKontorCraft(mats), 600],
    ];
    for (const [part, limit] of parts) {
      const faces = worldFaces(part);
      expect(faces.length).toBeLessThanOrEqual(limit);
      for (const face of faces) expect(face.normal.length()).toBeCloseTo(1, 4);
      part.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        expect(bank.has(obj.material)).toBe(true);
        expect(obj.geometry.getAttribute("uv").count).toBe(obj.geometry.getAttribute("position").count);
      });
    }
    disposePaintedMaterialBank(mats);
  });

  it("never shares a visible plane with the Kontor facade", () => {
    const mats = createPaintedMaterialBank();
    const house = harborModel("kontor", mats);
    house.position.set(0.2, 0, 0.35);
    const walls = worldFaces(house);
    const clashes = worldFaces(createKontorCraft(mats)).filter((face) => walls.some((wall) => fights(face, wall)));
    expect(clashes.map((face) => face.points.map((p) => p.toArray()))).toEqual([]);
    disposePaintedMaterialBank(mats);
  });

  it("keeps the Kontor silhouette and bakes every fitting at each shore turn", () => {
    const mats = createPaintedMaterialBank();
    const house = harborModel("kontor", mats);
    house.position.set(0.2, 0, 0.35);
    const walls = new THREE.Box3().setFromObject(house);
    const craft = new THREE.Box3().setFromObject(createKontorCraft(mats));
    expect(craft.max.y).toBeLessThan(walls.max.y);
    expect(craft.min.x).toBeGreaterThan(walls.min.x);
    expect(craft.max.x).toBeLessThan(walls.max.x);
    for (const turn of [0, 1, 2, 3] as Facing[]) {
      const model = buildBuilding3D("kontor", 1, mats, 1, undefined, turn);
      batchArchitecture(model, { splitDetail: true });
      const loose: THREE.Object3D[] = [];
      model.group.getObjectByName("kontor-architecture")!.traverse((obj) => {
        if (obj instanceof THREE.Mesh && !obj.name && !obj.userData.ignorePick) loose.push(obj);
      });
      expect(loose).toEqual([]);
    }
    disposePaintedMaterialBank(mats);
  });

  it("keeps the front door at the same place under its new fittings", () => {
    const mats = createPaintedMaterialBank();
    for (const [tier, x, y, z] of [[1, -0.18, 0.22, 0.48], [2, -0.32, 0, 0.63], [3, 0, 0, 0.71]] as const) {
      const { group } = buildBuilding3D("house", tier, mats, 0);
      const door = group.getObjectByName("house-door")!;
      expect(door.getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3(x, y, z))).toBeLessThan(1e-5);
    }
    disposePaintedMaterialBank(mats);
  });
});
