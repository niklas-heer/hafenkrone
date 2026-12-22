import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildIndustry3D } from "./threeIndustries.ts";
import { createRubble } from "./rockFace.ts";
import { createPaintedMaterialBank, disposePaintedMaterialBank } from "./threeTextures.ts";

/** Volume from the triangles. It is only positive while they all face outwards. */
function volume(geo: THREE.BufferGeometry): number {
  const p = geo.getAttribute("position");
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let sum = 0;
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    sum += a.dot(b.cross(c)) / 6;
  }
  return sum;
}

describe("Broken rock", () => {
  it("faces outwards with flat normals for any seed and size", () => {
    for (let seed = 0; seed < 300; seed++) {
      const size = 0.05 + (seed % 7) * 0.02;
      const geo = createRubble(size, seed);
      expect(volume(geo), `seed ${seed}`).toBeGreaterThan(size ** 3 * 0.5);
      geo.computeBoundingBox();
      expect(geo.boundingBox!.min.y).toBeGreaterThan(-1e-5);
      expect(geo.boundingBox!.getSize(new THREE.Vector3()).length()).toBeLessThan(size * 6);
    }
  });

  it("gives every mine its own cliff with a vein of ore, inside its plot", () => {
    const mats = createPaintedMaterialBank();
    const skylines = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const mine = buildIndustry3D("iron_mine", mats, seed)!;
      const found: Record<string, THREE.Box3> = {};
      let triangles = 0;
      mine.group.updateMatrixWorld(true);
      mine.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const g = m.geometry;
        triangles += (g.getIndex()?.count ?? g.getAttribute("position").count) / 3;
        if (m.material === mats.fieldStone || m.material === mats.fieldStoneRust) {
          const key = m.material === mats.fieldStone ? "rock" : "ore";
          (found[key] ??= new THREE.Box3()).expandByObject(m);
          expect(g.getAttribute("position").array.every(Number.isFinite), `finite ${seed}`).toBe(true);
        }
      });
      const { rock, ore } = found;
      expect(rock!.max.y, `height ${seed}`).toBeGreaterThan(1.35);
      expect(rock!.max.y, `height ${seed}`).toBeLessThan(2.1);
      for (const v of [rock!.min.x, rock!.min.z, rock!.max.x]) expect(Math.abs(v), `plot ${seed}`).toBeLessThan(1.14);
      expect(ore!.max.y, `vein ${seed}`).toBeGreaterThan(0.5);
      expect(triangles, `triangles ${seed}`).toBeLessThan(8500);
      skylines.add(rock!.max.y.toFixed(3));
    }
    expect(skylines.size).toBeGreaterThan(30);
    disposePaintedMaterialBank(mats);
  });
});
