import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { batchArchitecture, MergedTownLayer, TownBlocks } from "./threeBatch.ts";
import { houseLook } from "./threeHouseLooks.ts";
import { buildBuilding3D } from "./threeModels.ts";
import { collectBankMaterials, createPaintedMaterialBank, disposePaintedMaterialBank } from "./threeTextures.ts";

const TIERS = [1, 2, 3] as const;

function street(mats: ReturnType<typeof createPaintedMaterialBank>, ids: readonly number[]) {
  const blocks = new TownBlocks();
  const layer = new MergedTownLayer();
  for (const [i, id] of ids.entries()) {
    const model = buildBuilding3D("house", TIERS[i % 3]!, mats, id);
    batchArchitecture(model);
    model.group.position.set((i % 10) * 3, 0, Math.floor(i / 10) * 3);
    blocks.change(model.group, true);
  }
  blocks.flush();
  layer.syncFrom(blocks);
  return { blocks, layer };
}

describe("house looks", () => {
  it("gives neighbours a different silhouette and wall, and never changes one house", () => {
    for (const tier of TIERS) {
      const seen = new Set<string>();
      for (let id = 0; id < 400; id++) {
        const look = houseLook(tier, id);
        const next = houseLook(tier, id + 1);
        expect(next.form).not.toBe(look.form);
        expect(next.wall).not.toBe(look.wall);
        expect(look.door).not.toBe(look.shutter);
        expect(houseLook(tier, id)).toEqual(look);
        seen.add(JSON.stringify(look));
      }
      expect(seen.size).toBeGreaterThan(380);
    }
  });

  it("keeps every silhouette on its plot, readable by tier and made of bank materials", () => {
    const mats = createPaintedMaterialBank();
    const bank = collectBankMaterials(mats);
    const roofs = [mats.roofShingle, mats.roofTerracotta, mats.roofCrimson];
    const heights = TIERS.map((tier) => {
      const peaks: number[] = [];
      const shapes = new Set<number>();
      for (let id = 0; id < 48; id++) {
        const { group } = buildBuilding3D("house", tier, mats, id);
        group.getObjectByName("house-resident")!.removeFromParent();
        group.updateMatrixWorld(true);
        const box = new THREE.Box3();
        let triangles = 0;
        const used = new Set<THREE.Material>();
        group.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh) || obj.userData.ignorePick) return;
          expect(bank.has(obj.material)).toBe(true);
          expect(obj.matrixWorld.determinant()).toBeGreaterThan(0);
          used.add(obj.material);
          box.expandByObject(obj, true);
          triangles += (obj.geometry.index ?? obj.geometry.getAttribute("position")).count / 3;
        });
        expect(used.has(roofs[tier - 1]!)).toBe(true);
        expect(triangles).toBeLessThan(2900);
        expect(Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z), `tier ${tier} id ${id}`).toBeLessThan(1.16);
        peaks.push(box.max.y);
        shapes.add(houseLook(tier, id).form);
      }
      expect(shapes.size).toBe(4);
      return { low: Math.min(...peaks), high: Math.max(...peaks) };
    });
    expect(heights[1]!.low).toBeGreaterThan(heights[0]!.high + 0.2);
    expect(heights[2]!.low).toBeGreaterThan(heights[1]!.high + 0.2);
    disposePaintedMaterialBank(mats);
  });

  it("paints a varied town without a draw call per colour", () => {
    const mats = createPaintedMaterialBank();
    const few = street(mats, Array.from({ length: 96 }, (_, i) => i));
    const many = street(mats, Array.from({ length: 384 }, (_, i) => i));
    expect(many.layer.group.children.length).toBe(few.layer.group.children.length);

    const walls = many.layer.group.children.find(
      (m) => m instanceof THREE.Mesh && m.material.vertexColors && m.material.color.equals(mats.plasterFachwerk.color),
    ) as THREE.Mesh;
    const color = walls.geometry.getAttribute("color");
    const shades = new Set<string>();
    for (let i = 0; i < color.count; i++) shades.add([color.getX(i), color.getY(i), color.getZ(i)].join());
    expect(shades.size).toBeGreaterThanOrEqual(12);
    // Both towns reuse one painted copy of the plaster, released with the bank.
    expect(few.layer.group.children.some((m) => (m as THREE.Mesh).material === walls.material)).toBe(true);
    let released = false;
    (walls.material as THREE.Material).addEventListener("dispose", () => (released = true));
    for (const town of [few, many]) {
      town.layer.clear();
      town.blocks.clear();
    }
    expect(released).toBe(false);
    disposePaintedMaterialBank(mats);
    expect(released).toBe(true);
  });
});
