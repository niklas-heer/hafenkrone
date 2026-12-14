import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { ALL_GOODS } from "../engine/buildings.ts";
import type { BuildingType, CitizenTier } from "../engine/types.ts";
import {
  buildBeacon3D,
  buildBuilding3D,
  buildCarrier3D,
  buildConstructionSite3D,
  buildKontorBeaconCauseway,
  buildSeagull3D,
  buildTraderShip3D,
  buildTreeCluster3D,
  createVillager3D,
} from "./threeModels.ts";
import {
  collectBankMaterials,
  createPaintedMaterialBank,
  disposePaintedMaterialBank,
} from "./threeTextures.ts";

interface MeshStats {
  meshCount: number;
  triangleCount: number;
  bankMatMeshes: number;
  customMatMeshes: number;
  geometries: Set<THREE.BufferGeometry>;
}

function inspectAndValidateSubtree(
  root: THREE.Object3D,
  bankMats: ReadonlySet<THREE.Material>,
): MeshStats {
  const stats: MeshStats = {
    meshCount: 0,
    triangleCount: 0,
    bankMatMeshes: 0,
    customMatMeshes: 0,
    geometries: new Set(),
  };

  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    stats.meshCount += 1;

    const geo = mesh.geometry;
    expect(geo).toBeDefined();
    stats.geometries.add(geo);

    const pos = geo.attributes.position as THREE.BufferAttribute | undefined;
    expect(pos).toBeDefined();
    expect(pos!.count).toBeGreaterThan(0);

    // Zero NaN/Infinity vertex coordinates
    let badPos = 0;
    for (let i = 0; i < pos!.count; i++) {
      if (
        !Number.isFinite(pos!.getX(i)) ||
        !Number.isFinite(pos!.getY(i)) ||
        !Number.isFinite(pos!.getZ(i))
      ) {
        badPos++;
      }
    }
    expect(badPos).toBe(0);

    // Normals & UVs present for clean shading and static mesh batching compatibility
    const norm = geo.attributes.normal as THREE.BufferAttribute | undefined;
    expect(norm).toBeDefined();
    expect(norm!.count).toBe(pos!.count);
    let badNorm = 0;
    for (let i = 0; i < norm!.count; i++) {
      if (
        !Number.isFinite(norm!.getX(i)) ||
        !Number.isFinite(norm!.getY(i)) ||
        !Number.isFinite(norm!.getZ(i))
      ) {
        badNorm++;
      }
    }
    expect(badNorm).toBe(0);
    const uv = geo.attributes.uv as THREE.BufferAttribute | undefined;
    expect(uv).toBeDefined();
    expect(uv!.count).toBe(pos!.count);

    // Positive world matrix determinant ensures clean winding & static batching compatibility
    expect(mesh.matrixWorld.determinant()).toBeGreaterThan(0);

    geo.computeBoundingBox();
    expect(geo.boundingBox).not.toBeNull();
    expect(Number.isFinite(geo.boundingBox!.min.x)).toBe(true);
    expect(Number.isFinite(geo.boundingBox!.max.y)).toBe(true);

    const tris = geo.index ? geo.index.count / 3 : pos!.count / 3;
    stats.triangleCount += tris;

    const mat = mesh.material as THREE.Material;
    if (bankMats.has(mat)) {
      stats.bankMatMeshes += 1;
    } else {
      stats.customMatMeshes += 1;
    }
  });

  return stats;
}

describe("PaintedMaterialBank contract & disposal", () => {
  it("preserves all 34 PaintedMaterialBank keys and disposes cleanly", () => {
    const bank = createPaintedMaterialBank();
    const expectedKeys = [
      "plasterFachwerk",
      "plasterPlain",
      "stoneMasonry",
      "stoneDark",
      "timberLog",
      "woodPlank",
      "woodDark",
      "roofTerracotta",
      "roofCrimson",
      "roofShingle",
      "roofSlate",
      "roofGreen",
      "cobble",
      "roadDirt",
      "sailCloth",
      "gold",
      "windowGlow",
      "stripeRed",
      "stripeOchre",
      "stripeBlue",
      "foliagePineDark",
      "foliagePineLight",
      "foliageOak",
      "foliageOakSun",
      "bark",
      "woolWhite",
      "skinTone",
      "copperPatina",
      "lighthouseBand",
      "ropeHemp",
      "pennantRed",
      "pennantOchre",
      "pennantBlue",
      "pennantCream",
    ].sort();

    expect(Object.keys(bank).sort()).toEqual(expectedKeys);
    expect(collectBankMaterials(bank).size).toBe(34);
    expect(() => disposePaintedMaterialBank(bank)).not.toThrow();
  });
});

describe("Existing Hafenkrone 3D models art pass", () => {
  const existingTypes: BuildingType[] = [
    "kontor",
    "house",
    "woodcutter",
    "fishery",
    "sheep_farm",
    "weaver",
    "market",
    "chapel",
    "fire_station",
    "healer",
  ];

  it("builds every existing building with finite geometry, UVs, shared bank materials, and iPad-safe triangle budgets", () => {
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);

    for (const type of existingTypes) {
      const model = buildBuilding3D(type, 1, mats, 4);
      const stats = inspectAndValidateSubtree(model.group, bankSet);
      expect(stats.meshCount).toBeGreaterThan(5);
      // Vast majority of architectural meshes use shared PaintedMaterialBank for static batching
      expect(stats.bankMatMeshes).toBeGreaterThan(stats.customMatMeshes);
      // Keep every building lean enough for smooth iPad rendering even in large towns
      expect(stats.triangleCount).toBeLessThan(7000);

      // Animation runs smoothly across multiple timestamps without NaN transforms
      for (const t of [0, 1.25, 4.7]) {
        model.animate(t);
        model.group.updateMatrixWorld(true);
        expect(Number.isFinite(model.group.position.y)).toBe(true);
      }
    }

    // Unknown/externally-wired industry types fall back cleanly to placeholder
    const fallback = buildBuilding3D("bakery" as BuildingType, 1, mats, 1);
    const fbStats = inspectAndValidateSubtree(fallback.group, bankSet);
    expect(fbStats.meshCount).toBeGreaterThanOrEqual(3);

    disposePaintedMaterialBank(mats);
  });

  it("differentiates houses cleanly by citizen tier (height progression) and deterministic variant", () => {
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);

    const heights: Record<CitizenTier, number> = { 1: 0, 2: 0, 3: 0 };
    for (const tier of [1, 2, 3] as const) {
      const a = buildBuilding3D("house", tier, mats, 0);
      const b = buildBuilding3D("house", tier, mats, 4);
      const statsA = inspectAndValidateSubtree(a.group, bankSet);
      const statsB = inspectAndValidateSubtree(b.group, bankSet);

      // Variants should produce distinct structural mesh counts/geometries
      expect(statsA.triangleCount).not.toBe(statsB.triangleCount);

      // No shared BufferGeometry instances between separate house instances (safe disposal!)
      for (const geo of statsA.geometries) {
        expect(statsB.geometries.has(geo)).toBe(false);
      }

      const box = new THREE.Box3().setFromObject(a.group);
      heights[tier] = box.max.y;
    }

    expect(heights[2]).toBeGreaterThan(heights[1] + 0.35);
    expect(heights[3]).toBeGreaterThan(heights[2] + 0.35);

    disposePaintedMaterialBank(mats);
  });

  it("builds sculpted ships, beacon, causeway, trees, construction site, villagers, seagulls, and all 11 carrier cargoes", () => {
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);

    // Trader Cog
    const ship = buildTraderShip3D(mats);
    const shipStats = inspectAndValidateSubtree(ship.group, bankSet);
    expect(shipStats.meshCount).toBeGreaterThan(15);
    expect(shipStats.customMatMeshes).toBe(0);
    ship.animate(2.5);

    // Beacon & Causeway
    const beacon = buildBeacon3D(mats);
    inspectAndValidateSubtree(beacon.group, bankSet);
    beacon.animate(1.8);
    const causeway = buildKontorBeaconCauseway(mats);
    inspectAndValidateSubtree(causeway, bankSet);

    // Trees
    for (const variant of [0, 1]) {
      const tree = buildTreeCluster3D(mats, variant);
      inspectAndValidateSubtree(tree.group, bankSet);
      tree.animate(1.1);
    }

    // Construction sites
    for (const fp of [2, 3]) {
      const site = buildConstructionSite3D(mats, fp);
      inspectAndValidateSubtree(site.group, bankSet);
      site.setProgress(65);
      site.animate(2.0);
    }

    // Seagull & Villager
    const gull = buildSeagull3D(mats);
    inspectAndValidateSubtree(gull.group, bankSet);
    gull.animate(0.9);

    const villager = createVillager3D(mats, 0x3b6e9e);
    inspectAndValidateSubtree(villager.group, bankSet);
    expect(villager.leftLeg.isMesh).toBe(true);
    expect(villager.rightLeg.isMesh).toBe(true);

    // Handcart carrier supports every GoodType
    const carrier = buildCarrier3D(mats);
    inspectAndValidateSubtree(carrier.group, bankSet);
    for (const good of ALL_GOODS) {
      carrier.setCargo(good);
      carrier.animate(1.5, true);
    }
    carrier.setCargo(null);

    disposePaintedMaterialBank(mats);
  });
});
