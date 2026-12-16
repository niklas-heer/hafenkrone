import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import { createInitialState, placeBuilding } from "../engine/simulation.ts";
import { buildInstancedForest, computeForestHash, sculptedSurfaceY } from "./threeNature.ts";
import { disposeObject3D } from "./threeRenderer.ts";
import { buildThreeTerrain, disposeTerrainRig, LAND_ELEVATION } from "./threeTerrain.ts";
import {
  collectBankMaterials,
  createPaintedMaterialBank,
  disposePaintedMaterialBank,
} from "./threeTextures.ts";
import {
  createWoodlandArchetypes,
  planWoodlandPlacements,
  type WoodlandSpecies,
} from "./threeWoodland.ts";

function triangleCount(geo: THREE.BufferGeometry): number {
  const index = geo.getIndex();
  if (index) return index.count / 3;
  const pos = geo.getAttribute("position");
  return pos ? pos.count / 3 : 0;
}

function measureForestStats(group: THREE.Group): {
  drawCalls: number;
  totalTriangles: number;
  instanceCount: number;
} {
  let drawCalls = 0;
  let totalTriangles = 0;
  let instanceCount = 0;
  group.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) {
      drawCalls++;
      totalTriangles += triangleCount(obj.geometry) * obj.count;
      if (obj.name.endsWith("-bark")) {
        instanceCount += obj.count;
      }
    }
  });
  return { drawCalls, totalTriangles, instanceCount };
}

function assertValidOutwardGeometry(geo: THREE.BufferGeometry, label: string, expectColors: boolean): void {
  const pos = geo.getAttribute("position");
  const norm = geo.getAttribute("normal");
  const idx = geo.getIndex();
  expect(pos, `${label}: position attribute`).toBeDefined();
  expect(norm, `${label}: normal attribute`).toBeDefined();
  expect(idx, `${label}: index buffer`).toBeDefined();
  expect(pos.count).toBeGreaterThan(0);
  expect(norm.count).toBe(pos.count);
  expect(idx!.count % 3).toBe(0);

  if (expectColors) {
    const col = geo.getAttribute("color");
    expect(col, `${label}: vertex color attribute`).toBeDefined();
    expect(col.count).toBe(pos.count);
    let minLuma = Infinity;
    let maxLuma = -Infinity;
    for (let i = 0; i < col.count; i++) {
      const r = col.getX(i);
      const g = col.getY(i);
      const b = col.getZ(i);
      expect(Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)).toBe(true);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(g).toBeGreaterThanOrEqual(0);
      expect(b).toBeGreaterThanOrEqual(0);
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (luma < minLuma) minLuma = luma;
      if (luma > maxLuma) maxLuma = luma;
    }
    // Tonal shading should span visible shaded undersides to sunlit upper highlights
    expect(maxLuma - minLuma, `${label}: tonal contrast`).toBeGreaterThan(0.08);
  }

  for (let i = 0; i < pos.count; i++) {
    expect(Number.isFinite(pos.getX(i))).toBe(true);
    expect(Number.isFinite(pos.getY(i))).toBe(true);
    expect(Number.isFinite(pos.getZ(i))).toBe(true);
    const nLen = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
    expect(nLen, `${label}: unit normal ${i}`).toBeGreaterThan(0.95);
    expect(nLen, `${label}: unit normal ${i}`).toBeLessThan(1.05);
  }

  // Verify non-degenerate triangles and outward-facing winding aligned with vertex normals
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const faceN = new THREE.Vector3();
  const avgVertN = new THREE.Vector3();
  let alignedCount = 0;
  const triTotal = idx!.count / 3;

  for (let i = 0; i < idx!.count; i += 3) {
    const ia = idx!.getX(i);
    const ib = idx!.getX(i + 1);
    const ic = idx!.getX(i + 2);
    expect(ia).toBeGreaterThanOrEqual(0);
    expect(ia).toBeLessThan(pos.count);
    expect(ib).toBeGreaterThanOrEqual(0);
    expect(ib).toBeLessThan(pos.count);
    expect(ic).toBeGreaterThanOrEqual(0);
    expect(ic).toBeLessThan(pos.count);

    a.fromBufferAttribute(pos, ia);
    b.fromBufferAttribute(pos, ib);
    c.fromBufferAttribute(pos, ic);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    faceN.crossVectors(ab, ac);
    expect(faceN.lengthSq(), `${label}: non-degenerate tri ${i / 3}`).toBeGreaterThan(1e-10);
    faceN.normalize();

    avgVertN.set(
      norm.getX(ia) + norm.getX(ib) + norm.getX(ic),
      norm.getY(ia) + norm.getY(ib) + norm.getY(ic),
      norm.getZ(ia) + norm.getZ(ib) + norm.getZ(ic),
    );
    if (faceN.dot(avgVertN) > 0) alignedCount++;
  }

  // Almost every triangle face normal should agree with its outward vertex normals
  expect(alignedCount / triTotal, `${label}: outward winding ratio`).toBeGreaterThan(0.92);
}

describe("Woodland archetypes and procedural forest", () => {
  it("builds 4 valid, outward-wound, low-triangle tree archetypes with tonal highlights", () => {
    const mats = createPaintedMaterialBank();
    const archetypes = createWoodlandArchetypes(mats);
    const species: WoodlandSpecies[] = ["spruce", "scotsPine", "oak", "beech"];

    for (const sp of species) {
      const arch = archetypes[sp];
      assertValidOutwardGeometry(arch.barkGeo, `${sp}-bark`, false);
      assertValidOutwardGeometry(arch.foliageGeo, `${sp}-foliage`, true);

      const totalTris = triangleCount(arch.barkGeo) + triangleCount(arch.foliageGeo);
      // Every new archetype is significantly leaner than the old 568-600 triangle trees
      expect(totalTris, `${sp} total triangles`).toBeLessThan(460);
      expect(arch.baseCrownRadius).toBeGreaterThan(0.45);
      expect(arch.baseCrownRadius).toBeLessThan(1.05);

      arch.barkGeo.dispose();
      arch.foliageGeo.dispose();
    }

    disposePaintedMaterialBank(mats);
  });

  it("stays within <=8 draw calls and lowers overall triangle complexity on 96x96 maps", () => {
    const mats = createPaintedMaterialBank();
    const seeds = [1492, 2025, 777];

    for (const seed of seeds) {
      const state = createInitialState(seed, 96);
      const rig = buildThreeTerrain(state);
      const forest = buildInstancedForest(state, mats, rig.sampleHeight);
      const stats = measureForestStats(forest.group);

      let freeForestTiles = 0;
      for (const t of state.tiles) {
        if (t.terrain === "forest" && t.buildingId === null) freeForestTiles++;
      }

      expect(freeForestTiles).toBeGreaterThan(400);
      expect(stats.drawCalls).toBeGreaterThan(0);
      expect(stats.drawCalls).toBeLessThanOrEqual(8);
      expect(forest.treeCount).toBe(stats.instanceCount);

      // Baseline forest averaged ~256.5 triangles per free forest tile (600/pine, 568/oak)
      const trisPerForestTile = stats.totalTriangles / freeForestTiles;
      expect(trisPerForestTile, `seed=${seed} tris/forest-tile`).toBeLessThan(245);

      // Denser, richer woodland than the old 0.4375 trees/tile checkerboard
      const treesPerForestTile = forest.treeCount / freeForestTiles;
      expect(treesPerForestTile, `seed=${seed} trees/forest-tile`).toBeGreaterThan(0.48);

      disposeObject3D(forest.group, collectBankMaterials(mats));
      disposeTerrainRig(rig);
    }

    disposePaintedMaterialBank(mats);
  });

  it("avoids grid rows, grounds every tree on terrain, and mixes all 4 species", () => {
    const state = createInitialState(1492);
    const rig = buildThreeTerrain(state);
    const mats = createPaintedMaterialBank();
    const archetypes = createWoodlandArchetypes(mats);
    const placements = planWoodlandPlacements(state, rig.sampleHeight, {
      spruce: archetypes.spruce.baseCrownRadius,
      scotsPine: archetypes.scotsPine.baseCrownRadius,
      oak: archetypes.oak.baseCrownRadius,
      beech: archetypes.beech.baseCrownRadius,
    });

    expect(placements.length).toBeGreaterThan(40);

    const speciesCounts: Record<WoodlandSpecies, number> = {
      spruce: 0,
      scotsPine: 0,
      oak: 0,
      beech: 0,
    };
    let evenSumTiles = 0;
    let oddSumTiles = 0;
    let nonIntegerPositions = 0;
    const uniqueYawBuckets = new Set<number>();

    for (const p of placements) {
      speciesCounts[p.species]++;
      const tx = Math.round(p.x);
      const ty = Math.round(p.z);
      if ((tx + ty) % 2 === 0) evenSumTiles++;
      else oddSumTiles++;
      if (Math.hypot(p.x - tx, p.z - ty) > 0.04) nonIntegerPositions++;
      uniqueYawBuckets.add(Math.floor((p.rotY / (Math.PI * 2)) * 16));

      // Verify accurate terrain grounding at the exact jittered XZ coordinate
      const expectedY = Math.max(LAND_ELEVATION, sculptedSurfaceY(rig.sampleHeight(p.x, p.z)));
      expect(p.y).toBeCloseTo(expectedY, 5);
    }

    // All 4 woodland species should appear across an island
    for (const sp of Object.keys(speciesCounts) as WoodlandSpecies[]) {
      expect(speciesCounts[sp], `${sp} count`).toBeGreaterThan(0);
    }
    // No checkerboard parity lock (both parities populated organically)
    expect(evenSumTiles).toBeGreaterThan(placements.length * 0.3);
    expect(oddSumTiles).toBeGreaterThan(placements.length * 0.3);
    // Trees are genuinely jittered off integer tile centers and freely rotated
    expect(nonIntegerPositions / placements.length).toBeGreaterThan(0.85);
    expect(uniqueYawBuckets.size).toBeGreaterThanOrEqual(12);

    for (const arch of Object.values(archetypes)) {
      arch.barkGeo.dispose();
      arch.foliageGeo.dispose();
    }
    disposePaintedMaterialBank(mats);
    disposeTerrainRig(rig);
  });

  it("never overlaps building plots or roads and invalidates forest hash near forest edges", () => {
    const state = createInitialState(1492);
    const hashBefore = computeForestHash(state);

    // Find grass tiles immediately adjacent to unoccupied forest and place roads & a house
    const mw = state.mapWidth;
    const mh = state.mapHeight;
    let roadsPlaced = 0;
    let housePlaced = false;

    for (let y = 2; y < mh - 2 && (roadsPlaced < 4 || !housePlaced); y++) {
      for (let x = 2; x < mw - 2 && (roadsPlaced < 4 || !housePlaced); x++) {
        const tile = state.tiles[y * mw + x];
        if (!tile || tile.terrain !== "grass" || tile.buildingId !== null) continue;
        const adjForest =
          state.tiles[y * mw + (x + 1)]?.terrain === "forest" ||
          state.tiles[y * mw + (x - 1)]?.terrain === "forest" ||
          state.tiles[(y + 1) * mw + x]?.terrain === "forest" ||
          state.tiles[(y - 1) * mw + x]?.terrain === "forest";
        if (!adjForest) continue;

        if (!housePlaced) {
          const res = placeBuilding(state, "house", x, y);
          if (res.ok) {
            housePlaced = true;
            continue;
          }
        }
        if (roadsPlaced < 4) {
          const res = placeBuilding(state, "road", x, y);
          if (res.ok) roadsPlaced++;
        }
      }
    }

    expect(roadsPlaced).toBeGreaterThan(0);
    expect(computeForestHash(state)).not.toBe(hashBefore);

    const rig = buildThreeTerrain(state);
    const mats = createPaintedMaterialBank();
    const archetypes = createWoodlandArchetypes(mats);
    const placements = planWoodlandPlacements(state, rig.sampleHeight, {
      spruce: archetypes.spruce.baseCrownRadius,
      scotsPine: archetypes.scotsPine.baseCrownRadius,
      oak: archetypes.oak.baseCrownRadius,
      beech: archetypes.beech.baseCrownRadius,
    });

    for (const p of placements) {
      for (const b of state.buildings) {
        const fp = BUILDING_DEFS[b.type].footprint;
        const minX = b.x - 0.5;
        const maxX = b.x + fp - 0.5;
        const minZ = b.y - 0.5;
        const maxZ = b.y + fp - 0.5;
        const dx = p.x < minX ? minX - p.x : p.x > maxX ? p.x - maxX : 0;
        const dz = p.z < minZ ? minZ - p.z : p.z > maxZ ? p.z - maxZ : 0;
        const dist = Math.hypot(dx, dz);

        // Neither trunk nor overhanging crown radius may overlap any building plot or road
        expect(dist, `tree (${p.x.toFixed(2)},${p.z.toFixed(2)}) clears ${b.type}`).toBeGreaterThanOrEqual(
          p.crownRadius,
        );
      }
    }

    for (const arch of Object.values(archetypes)) {
      arch.barkGeo.dispose();
      arch.foliageGeo.dispose();
    }
    disposePaintedMaterialBank(mats);
    disposeTerrainRig(rig);
  });

  it("preserves shadows, planning-mode miniaturization, and safe material disposal", () => {
    const state = createInitialState(1492);
    const rig = buildThreeTerrain(state);
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);
    const forest = buildInstancedForest(state, mats, rig.sampleHeight);

    const meshes: THREE.InstancedMesh[] = [];
    forest.group.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) meshes.push(obj);
    });
    expect(meshes.length).toBeGreaterThan(0);
    expect(meshes.length).toBeLessThanOrEqual(8);

    // Shadows enabled on every bark and foliage instanced mesh; bark reuses mats.bark directly
    // and foliage meshes share a per-tree wind customDepthMaterial for synced shadows.
    const depthMats = new Set<THREE.Material>();
    for (const mesh of meshes) {
      expect(mesh.castShadow).toBe(true);
      expect(mesh.receiveShadow).toBe(true);
      if (mesh.name.endsWith("-bark")) {
        expect(mesh.material).toBe(mats.bark);
        expect(mesh.customDepthMaterial).toBeUndefined();
      } else {
        const std = mesh.material as THREE.MeshStandardMaterial;
        expect(std.vertexColors).toBe(true);
        expect(std.map).toBeNull();
        expect(std.customProgramCacheKey()).toContain("canopy-wind-v1");
        expect(mesh.customDepthMaterial).toBeInstanceOf(THREE.MeshDepthMaterial);
        const depth = mesh.customDepthMaterial as THREE.MeshDepthMaterial;
        expect(depth.depthPacking).toBe(THREE.RGBADepthPacking);
        expect(depth.customProgramCacheKey()).toContain("canopy-wind-v1");
        depthMats.add(depth);
      }
    }
    expect(depthMats.size).toBe(1);

    // Wind clock advances cleanly with simulation time and freezes identically on pause.
    expect(forest.windTime).toBe(0);
    forest.setWindTime(4.75);
    expect(forest.windTime).toBeCloseTo(4.75, 6);
    forest.setWindTime(4.75);
    expect(forest.windTime).toBeCloseTo(4.75, 6);
    expect(forest.canopyGroup.position.lengthSq()).toBe(0);

    // Survey/planning mode miniaturizes in place at root coordinates and restores exact transforms
    const sampleMesh = meshes[0]!;
    const beforeMat = new THREE.Matrix4();
    const planMat = new THREE.Matrix4();
    const afterMat = new THREE.Matrix4();
    sampleMesh.getMatrixAt(0, beforeMat);

    const beforePos = new THREE.Vector3();
    const beforeScale = new THREE.Vector3();
    const planPos = new THREE.Vector3();
    const planScale = new THREE.Vector3();
    const q = new THREE.Quaternion();

    beforeMat.decompose(beforePos, q, beforeScale);
    forest.setPlanningMode(true);
    sampleMesh.getMatrixAt(0, planMat);
    planMat.decompose(planPos, q, planScale);

    expect(planPos.distanceTo(beforePos)).toBeLessThan(1e-5);
    expect(planScale.x / beforeScale.x).toBeCloseTo(0.43, 3);
    expect(planScale.y / beforeScale.y).toBeCloseTo(0.43, 3);
    expect(planScale.z / beforeScale.z).toBeCloseTo(0.43, 3);

    forest.setPlanningMode(false);
    sampleMesh.getMatrixAt(0, afterMat);
    expect(afterMat.equals(beforeMat)).toBe(true);

    // Disposing the forest layer must dispose the canopy depth material while preserving PaintedMaterialBank
    const depthDisposed = vi.fn();
    for (const depth of depthMats) depth.addEventListener("dispose", depthDisposed);
    const bankDisposed = vi.fn();
    mats.bark.addEventListener("dispose", bankDisposed);

    disposeObject3D(forest.group, bankSet);
    expect(depthDisposed).toHaveBeenCalledTimes(1);
    expect(bankDisposed).not.toHaveBeenCalled();
    expect(mats.bark).toBeDefined();
    disposePaintedMaterialBank(mats);
    disposeTerrainRig(rig);
  });
});
