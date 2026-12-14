import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { batchArchitecture } from "./threeBatch.ts";
import { harborModel } from "./threeHarbor.ts";
import { buildBuilding3D } from "./threeModels.ts";
import { createPaintedMaterialBank, disposePaintedMaterialBank } from "./threeTextures.ts";

describe("Blender harbor art", () => {
  it.each(["kontor", "cog"] as const)("loads %s with one mesh per shared paint and no external files", (name) => {
    const mats = createPaintedMaterialBank();
    const model = harborModel(name, mats);
    const paints = new Set<THREE.Material>();
    let triangles = 0;
    for (const child of model.children) {
      expect(child).toBeInstanceOf(THREE.Mesh);
      const mesh = child as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      expect(Object.values(mats)).toContain(mesh.material);
      paints.add(mesh.material);
      const geo = mesh.geometry;
      const pos = geo.getAttribute("position");
      const normal = geo.getAttribute("normal");
      expect(geo.getAttribute("uv").count).toBe(pos.count);
      expect(Array.from(geo.getAttribute("uv").array).every(Number.isFinite)).toBe(true);
      let shortest = 1;
      for (let i = 0; i < pos.count; i += 3) {
        shortest = Math.min(shortest, Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)));
      }
      expect(shortest).toBeGreaterThan(0.99);
      triangles += pos.count / 3;
    }
    expect(paints.size).toBe(model.children.length);
    expect(paints.size).toBeLessThanOrEqual(16);
    expect(triangles).toBeLessThan(3500);
    const bounds = new THREE.Box3().setFromObject(model);
    if (name === "kontor") {
      expect(bounds.min.y).toBeCloseTo(0.44, 1);
      expect(bounds.max.y).toBeGreaterThan(3);
      expect(Math.max(-bounds.min.z, -bounds.min.x, bounds.max.z, bounds.max.x)).toBeLessThan(1.46);
    } else {
      expect(bounds.min.y).toBeLessThan(0);
      expect(bounds.max.y).toBeGreaterThan(1);
      expect(bounds.max.x - bounds.min.x).toBeGreaterThan(3);
      expect(bounds.max.z - bounds.min.z).toBeLessThan(1.6);
    }
    disposePaintedMaterialBank(mats);
  });

  it("keeps the clock running on the batched facade", () => {
    const mats = createPaintedMaterialBank();
    const kontor = buildBuilding3D("kontor", 1, mats, 1);
    batchArchitecture(kontor);
    const minute = kontor.group.getObjectByName("clock-minute")!;
    const hour = kontor.group.getObjectByName("clock-hour")!;
    const initial = [minute.rotation.z, hour.rotation.z] as const;
    kontor.animate(15);
    expect(minute.rotation.z - initial[0]).toBeCloseTo(-Math.PI / 2);
    expect(hour.rotation.z - initial[1]).toBeCloseTo(-Math.PI / 24);
    disposePaintedMaterialBank(mats);
  });
});
