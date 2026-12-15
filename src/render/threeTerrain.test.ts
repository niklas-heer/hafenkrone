import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import { createInitialState } from "../engine/simulation.ts";
import { applySkyDomeLighting, applyWaterDaylight, sampleDaylight } from "./threeDaylight.ts";
import { buildGroundDetails, buildInstancedForest } from "./threeNature.ts";
import {
  createBotanicalShrubGeometry,
  createCoastalRockGeometry,
  createFlowerBlossomGeometry,
  createFlowerStemGeometry,
  createGrassTuftGeometry,
} from "./threeNatureGeo.ts";
import {
  animateWater,
  buildThreeTerrain,
  disposeTerrainRig,
  LAND_ELEVATION,
  sculptedSurfaceY,
} from "./threeTerrain.ts";
import {
  collectBankMaterials,
  createPaintedMaterialBank,
  disposePaintedMaterialBank,
} from "./threeTextures.ts";
import { disposeObject3D } from "./threeRenderer.ts";

function triangleCount(geo: THREE.BufferGeometry): number {
  const index = geo.getIndex();
  if (index) return index.count / 3;
  const pos = geo.getAttribute("position");
  return pos ? pos.count / 3 : 0;
}

describe("Painterly terrain, coastal shallows, tide foam/ripples, and disposal", () => {
  it("produces varied organic meadows, graduated beaches, coastal reef water, dual surf layers, and clean time-freeze", () => {
    const state = createInitialState(1492, 48);
    const rig = buildThreeTerrain(state);

    // Terrain mesh should carry painterly detail map + subtle bump map + vertex colors
    let terrainMesh: THREE.Mesh | undefined;
    rig.group.traverse((obj) => {
      if (
        obj instanceof THREE.Mesh &&
        obj !== rig.skyMesh &&
        obj !== rig.waterMesh &&
        obj !== rig.foamMesh &&
        obj !== rig.rippleMesh &&
        obj !== rig.sparkleMesh &&
        obj.receiveShadow
      ) {
        terrainMesh = obj;
      }
    });
    expect(terrainMesh).toBeDefined();
    const terrainMat = terrainMesh!.material as THREE.MeshStandardMaterial;
    expect(terrainMat.map).toBeInstanceOf(THREE.DataTexture);
    expect(terrainMat.bumpMap).toBeInstanceOf(THREE.DataTexture);

    // Verify wet tide sand is darker than upper dry beach sand, and meadows have organic tonal variety
    const tPos = terrainMesh!.geometry.getAttribute("position") as THREE.BufferAttribute;
    const tCol = terrainMesh!.geometry.getAttribute("color") as THREE.BufferAttribute;
    let wetSandLumaSum = 0;
    let wetSandCount = 0;
    let drySandLumaSum = 0;
    let drySandCount = 0;
    let meadowMinLuma = Infinity;
    let meadowMaxLuma = -Infinity;

    for (let i = 0; i < tPos.count; i++) {
      const y = tPos.getY(i);
      const luma = 0.2126 * tCol.getX(i) + 0.7152 * tCol.getY(i) + 0.0722 * tCol.getZ(i);
      if (y > 0.02 && y < 0.09) {
        wetSandLumaSum += luma;
        wetSandCount++;
      } else if (y > 0.22 && y < 0.31) {
        drySandLumaSum += luma;
        drySandCount++;
      } else if (y >= LAND_ELEVATION - 0.01) {
        if (luma < meadowMinLuma) meadowMinLuma = luma;
        if (luma > meadowMaxLuma) meadowMaxLuma = luma;
      }
    }
    expect(wetSandCount).toBeGreaterThan(20);
    expect(drySandCount).toBeGreaterThan(20);
    expect(drySandLumaSum / drySandCount).toBeGreaterThan(wetSandLumaSum / wetSandCount + 0.08);
    expect(meadowMaxLuma - meadowMinLuma).toBeGreaterThan(0.12);

    // Coastal water should have bump ripples and brighter turquoise shallows than deep ocean
    const waterMat = rig.waterMesh.material as THREE.MeshStandardMaterial;
    expect(waterMat.map).toBeInstanceOf(THREE.DataTexture);
    expect(waterMat.bumpMap).toBeInstanceOf(THREE.DataTexture);

    const wPos = rig.waterMesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    const wCol = rig.waterMesh.geometry.getAttribute("color") as THREE.BufferAttribute;
    let shallowGreenSum = 0;
    let shallowCount = 0;
    let deepGreenSum = 0;
    let deepCount = 0;
    for (let i = 0; i < wPos.count; i++) {
      const gx = wPos.getX(i);
      const gz = wPos.getZ(i);
      if (gx < 0 || gx > state.mapWidth - 1 || gz < 0 || gz > state.mapHeight - 1) continue;
      const h = rig.sampleHeight(gx, gz);
      if (h > -0.22 && h < 0.02) {
        shallowGreenSum += wCol.getY(i);
        shallowCount++;
      } else if (h < -0.78) {
        deepGreenSum += wCol.getY(i);
        deepCount++;
      }
    }
    expect(shallowCount).toBeGreaterThan(10);
    expect(deepCount).toBeGreaterThan(10);
    expect(shallowGreenSum / shallowCount).toBeGreaterThan(deepGreenSum / deepCount + 0.12);

    // Dual-layer coastal surf: inner tide-line foam + outer receding coastal ripple contour
    expect(rig.foamMesh).toBeDefined();
    expect(rig.rippleMesh).toBeDefined();
    expect(rig.foamTexture).toBeDefined();
    expect(rig.rippleTexture).toBeDefined();
    expect(triangleCount(rig.foamMesh!.geometry)).toBeGreaterThan(50);
    expect(triangleCount(rig.rippleMesh!.geometry)).toBeGreaterThan(50);

    // Daylight integration tints both foam & outer coastal ripple cleanly across dusk/night/day
    const daySample = sampleDaylight(10);
    const duskSample = sampleDaylight(18);
    const nightSample = sampleDaylight(0);
    applySkyDomeLighting(rig, duskSample);
    applyWaterDaylight(rig, duskSample);
    const rippleMat = rig.rippleMesh!.material as THREE.MeshBasicMaterial;
    expect(rippleMat.color.r).toBeGreaterThan(rippleMat.color.b);
    applyWaterDaylight(rig, nightSample);
    expect(rippleMat.color.b).toBeGreaterThan(rippleMat.color.r);
    applyWaterDaylight(rig, daySample);

    // Time freeze determinism: identical timeSec must yield bit-for-bit identical wave/foam/ripple state
    animateWater(rig, 2.5, 0.9);
    const snapA = {
      y0: wPos.getY(rig.waterAnimatedIndices[0]!),
      foamY: rig.foamMesh!.position.y,
      foamOp: (rig.foamMesh!.material as THREE.MeshBasicMaterial).opacity,
      ripY: rig.rippleMesh!.position.y,
      ripOp: (rig.rippleMesh!.material as THREE.MeshBasicMaterial).opacity,
      wOff: rig.waterTexture!.offset.toArray(),
      bOff: rig.waterBumpTexture!.offset.toArray(),
      rOff: rig.rippleTexture!.offset.toArray(),
    };
    animateWater(rig, 2.5, 0.9);
    expect({
      y0: wPos.getY(rig.waterAnimatedIndices[0]!),
      foamY: rig.foamMesh!.position.y,
      foamOp: (rig.foamMesh!.material as THREE.MeshBasicMaterial).opacity,
      ripY: rig.rippleMesh!.position.y,
      ripOp: (rig.rippleMesh!.material as THREE.MeshBasicMaterial).opacity,
      wOff: rig.waterTexture!.offset.toArray(),
      bOff: rig.waterBumpTexture!.offset.toArray(),
      rOff: rig.rippleTexture!.offset.toArray(),
    }).toEqual(snapA);

    animateWater(rig, 3.1, 0.9);
    expect(rig.rippleMesh!.position.y).not.toBe(snapA.ripY);
    expect(rig.waterBumpTexture!.offset.x).not.toBe(snapA.bOff[0]);

    // Resource disposal releases all procedural textures cleanly
    const bumpSpy = vi.spyOn(rig.terrainBumpTexture!, "dispose");
    const waterBumpSpy = vi.spyOn(rig.waterBumpTexture!, "dispose");
    const rippleTexSpy = vi.spyOn(rig.rippleTexture!, "dispose");
    disposeTerrainRig(rig);
    expect(bumpSpy).toHaveBeenCalledTimes(1);
    expect(waterBumpSpy).toHaveBeenCalledTimes(1);
    expect(rippleTexSpy).toHaveBeenCalledTimes(1);
  });
});

describe("Sculpted painterly botanical & rock geometries", () => {
  it("keeps every ground-nature mesh compact, finite, and tonally shaded", () => {
    const specs = [
      { name: "rock", geo: createCoastalRockGeometry(), maxTris: 64 },
      { name: "shrub", geo: createBotanicalShrubGeometry(), maxTris: 96 },
      { name: "grass", geo: createGrassTuftGeometry(), maxTris: 32 },
      { name: "flowerStem", geo: createFlowerStemGeometry(), maxTris: 36 },
      { name: "flowerBlossom", geo: createFlowerBlossomGeometry(), maxTris: 36 },
    ];

    for (const { name, geo, maxTris } of specs) {
      const tris = triangleCount(geo);
      expect(tris, `${name} tris`).toBeGreaterThan(8);
      expect(tris, `${name} tris`).toBeLessThanOrEqual(maxTris);

      const pos = geo.getAttribute("position") as THREE.BufferAttribute;
      const norm = geo.getAttribute("normal") as THREE.BufferAttribute;
      const col = geo.getAttribute("color") as THREE.BufferAttribute;
      expect(pos).toBeDefined();
      expect(norm).toBeDefined();
      expect(col).toBeDefined();

      let minLuma = Infinity;
      let maxLuma = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        expect(Number.isFinite(pos.getY(i))).toBe(true);
        expect(Number.isFinite(pos.getZ(i))).toBe(true);
        const luma = 0.2126 * col.getX(i) + 0.7152 * col.getY(i) + 0.0722 * col.getZ(i);
        if (luma < minLuma) minLuma = luma;
        if (luma > maxLuma) maxLuma = luma;
      }
      expect(maxLuma - minLuma, `${name} tonal contrast`).toBeGreaterThan(0.1);
      geo.dispose();
    }
  });
});

describe("Large 128x128 and 160x160 island workloads and planning mode", () => {
  for (const size of [128, 160] as const) {
    it(`bounds terrain/tree/nature triangles, wave CPU, and planning toggles on ${size}x${size} islands`, () => {
      const state = createInitialState(1492, size);
      const mats = createPaintedMaterialBank();
      const bankSet = collectBankMaterials(mats);

      const rig = buildThreeTerrain(state);
      let terrainTris = 0;
      rig.group.traverse((obj) => {
        if (
          obj instanceof THREE.Mesh &&
          obj !== rig.skyMesh &&
          obj !== rig.waterMesh &&
          obj !== rig.foamMesh &&
          obj !== rig.rippleMesh &&
          obj !== rig.sparkleMesh
        ) {
          terrainTris += triangleCount(obj.geometry);
        }
      });

      // Terrain triangles stay well bounded (vs 295k / 461k unbounded at 3x subdivision)
      expect(terrainTris).toBeLessThan(120_000);
      // Animated water vertices stay strictly bounded and skip buried inland vertices
      expect(rig.waterAnimatedIndices.length).toBeGreaterThan(200);
      expect(rig.waterAnimatedIndices.length).toBeLessThanOrEqual(2600);

      // Wave animation remains smooth and deterministic
      const tWave0 = performance.now();
      for (let f = 0; f < 30; f++) {
        animateWater(rig, 1 + f * 0.016, 1);
      }
      const avgWaveMs = (performance.now() - tWave0) / 30;
      expect(avgWaveMs).toBeLessThan(8);

      // Woodland forest stays within <=8 draw calls, bounded tris, and fast planning-mode toggles
      const forest = buildInstancedForest(state, mats, rig.sampleHeight);
      let forestDrawCalls = 0;
      let forestTris = 0;
      const forestMeshes: THREE.InstancedMesh[] = [];
      forest.group.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) {
          forestDrawCalls++;
          forestTris += triangleCount(obj.geometry) * obj.count;
          forestMeshes.push(obj);
        }
      });
      expect(forestDrawCalls).toBeLessThanOrEqual(8);
      expect(forest.treeCount).toBeGreaterThan(300);
      expect(forestTris).toBeLessThan(550_000);

      // Precomputed bounding spheres survive planning-mode toggles without invalidation stalls
      const sampleMesh = forestMeshes[0]!;
      expect(sampleMesh.boundingSphere).not.toBeNull();
      const beforeMat = new THREE.Matrix4();
      const afterMat = new THREE.Matrix4();
      sampleMesh.getMatrixAt(0, beforeMat);

      const tPlan0 = performance.now();
      for (let k = 0; k < 10; k++) {
        forest.setPlanningMode(true);
        forest.setPlanningMode(false);
      }
      const avgPlanMs = (performance.now() - tPlan0) / 20;
      expect(avgPlanMs).toBeLessThan(10);
      expect(sampleMesh.boundingSphere).not.toBeNull();
      sampleMesh.getMatrixAt(0, afterMat);
      expect(afterMat.equals(beforeMat)).toBe(true);

      // Ground nature stays <=5 draw calls, bounded tris, and clears all building/road footprints
      const nature = buildGroundDetails(state, rig.sampleHeight);
      let natureDrawCalls = 0;
      let natureTris = 0;
      nature.group.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) {
          natureDrawCalls++;
          natureTris += triangleCount(obj.geometry) * obj.count;
        }
      });
      expect(natureDrawCalls).toBeLessThanOrEqual(5);
      expect(natureTris).toBeLessThan(180_000);
      expect(nature.rockCount).toBeGreaterThan(50);
      expect(nature.shrubCount).toBeGreaterThan(20);
      expect(nature.grassCount).toBeGreaterThan(100);
      expect(nature.flowerCount).toBeGreaterThan(40);

      for (const pt of nature.detailPositions) {
        for (const b of state.buildings) {
          const fp = BUILDING_DEFS[b.type].footprint;
          const insideX = pt.x >= b.x - 0.5 && pt.x <= b.x + fp - 0.5;
          const insideZ = pt.z >= b.y - 0.5 && pt.z <= b.y + fp - 0.5;
          expect(insideX && insideZ).toBe(false);
        }
      }

      // Grounding check on flat meadow remains anchored at LAND_ELEVATION
      const midGrass = state.tiles.find((t) => t.terrain === "grass" && t.buildingId === null)!;
      const gY = sculptedSurfaceY(rig.sampleHeight(midGrass.x, midGrass.y));
      expect(gY).toBeGreaterThanOrEqual(LAND_ELEVATION - 0.05);
      expect(gY).toBeLessThan(LAND_ELEVATION + 0.16);

      disposeObject3D(forest.group, bankSet);
      disposeObject3D(nature.group, bankSet);
      disposeTerrainRig(rig);
      disposePaintedMaterialBank(mats);
    });
  }
});
