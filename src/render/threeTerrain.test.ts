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
  updateGroundWear,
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
    const wear = rig.groundWear;
    const vacant = state.tiles.findIndex((tile, i) => tile.buildingId === null && wear.image.data![i] === 0);
    expect(vacant).toBeGreaterThanOrEqual(0);
    const neighbour = vacant % state.mapWidth ? vacant - 1 : vacant + 1;
    const original = wear.image.data![neighbour]!;
    state.tiles[vacant]!.buildingId = 42;
    updateGroundWear(wear, state);
    expect(wear.image.data![vacant]).toBe(255);
    expect(wear.image.data![neighbour]).toBe(original + 37);
    state.tiles[vacant]!.buildingId = null;
    updateGroundWear(wear, state);
    expect(wear.image.data![vacant]).toBe(0);
    expect(wear.image.data![neighbour]).toBe(original);
    const wearSpy = vi.spyOn(wear, "dispose");
    const bumpSpy = vi.spyOn(rig.terrainBumpTexture!, "dispose");
    const waterBumpSpy = vi.spyOn(rig.waterBumpTexture!, "dispose");
    const rippleTexSpy = vi.spyOn(rig.rippleTexture!, "dispose");
    disposeTerrainRig(rig);
    expect(wearSpy).toHaveBeenCalledTimes(1);
    expect(bumpSpy).toHaveBeenCalledTimes(1);
    expect(waterBumpSpy).toHaveBeenCalledTimes(1);
    expect(rippleTexSpy).toHaveBeenCalledTimes(1);
  });

  it("sculpts C1 continuous rolling meadows, per-vertex biome masks, chained asynchronous shorelines, and deterministic builds", () => {
    // 1. sculptedSurfaceY must be strictly monotonic and free of the old 0.36 cliff discontinuity
    let prevY = sculptedSurfaceY(-0.8);
    let maxStep = 0;
    for (let h = -0.795; h <= 0.78; h += 0.005) {
      const y = sculptedSurfaceY(h);
      expect(y).toBeGreaterThanOrEqual(prevY);
      maxStep = Math.max(maxStep, y - prevY);
      prevY = y;
    }
    expect(maxStep).toBeLessThan(0.015);
    expect(sculptedSurfaceY(0.52)).toBeGreaterThan(LAND_ELEVATION);
    expect(sculptedSurfaceY(0.59)).toBeLessThan(LAND_ELEVATION + 0.068);

    const state = createInitialState(1492, 64);
    const rigA = buildThreeTerrain(state);
    const rigB = buildThreeTerrain(state);

    // 2. Deterministic bit-for-bit identical terrain, masks, and chained shoreline geometry
    const posA = rigA.terrainMesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    const posB = rigB.terrainMesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    const maskA = rigA.terrainMesh.geometry.getAttribute("aTerrainMask") as THREE.BufferAttribute;
    const maskB = rigB.terrainMesh.geometry.getAttribute("aTerrainMask") as THREE.BufferAttribute;
    const normA = rigA.terrainMesh.geometry.getAttribute("normal") as THREE.BufferAttribute;
    expect(maskA).toBeDefined();
    expect(maskA.itemSize).toBe(4);
    expect(Array.from(posA.array)).toEqual(Array.from(posB.array));
    expect(Array.from(maskA.array)).toEqual(Array.from(maskB.array));

    // 3. Rolling meadow surface relief & biome masks (wet tide line, dry meadow, sand, bluff rock, woodland)
    let tideWetSum = 0;
    let tideWetCount = 0;
    let meadowWetMax = 0;
    let sandMaskCount = 0;
    let rockMaskCount = 0;
    let forestMaskCount = 0;
    let meadowYMin = Infinity;
    let meadowYMax = -Infinity;
    let tiltedMeadowVerts = 0;

    for (let i = 0; i < posA.count; i++) {
      const y = posA.getY(i);
      const wet = maskA.getX(i);
      const sand = maskA.getY(i);
      const rock = maskA.getZ(i);
      const forest = maskA.getW(i);
      expect(wet).toBeGreaterThanOrEqual(0);
      expect(wet).toBeLessThanOrEqual(1);
      if (y > 0.0 && y < 0.09) {
        tideWetSum += wet;
        tideWetCount++;
      }
      if (y >= LAND_ELEVATION - 0.01 && forest < 0.05 && rock < 0.05 && sand < 0.05) {
        if (wet > meadowWetMax) meadowWetMax = wet;
        if (y < meadowYMin) meadowYMin = y;
        if (y > meadowYMax) meadowYMax = y;
        if (normA.getY(i) < 0.9992) tiltedMeadowVerts++;
      }
      if (sand > 0.5) sandMaskCount++;
      if (rock > 0.35) rockMaskCount++;
      if (forest > 0.5) forestMaskCount++;
    }
    expect(tideWetCount).toBeGreaterThan(20);
    expect(tideWetSum / tideWetCount).toBeGreaterThan(0.5);
    expect(meadowWetMax).toBeLessThan(0.05);
    expect(sandMaskCount).toBeGreaterThan(30);
    expect(rockMaskCount).toBeGreaterThan(15);
    expect(forestMaskCount).toBeGreaterThan(30);
    expect(meadowYMax - meadowYMin).toBeGreaterThan(0.025);
    expect(tiltedMeadowVerts).toBeGreaterThan(40);

    // 4. Chained shore ribbons share vertices cleanly (far fewer vertices than detached 4-vert quads)
    //    and carry spatially varying wave phases and coastal exposure
    for (const ribbon of [rigA.foamMesh!, rigA.rippleMesh!]) {
      const rPos = ribbon.geometry.getAttribute("position") as THREE.BufferAttribute;
      const rPhase = ribbon.geometry.getAttribute("aWavePhase") as THREE.BufferAttribute;
      const rExp = ribbon.geometry.getAttribute("aCoastExposure") as THREE.BufferAttribute;
      const tris = triangleCount(ribbon.geometry);
      expect(rPos.count).toBeLessThan(tris * 1.18);
      expect(rPhase).toBeDefined();
      expect(rExp).toBeDefined();
      let minPhase = Infinity;
      let maxPhase = -Infinity;
      let minExp = Infinity;
      let maxExp = -Infinity;
      for (let i = 0; i < rPhase.count; i++) {
        const p = rPhase.getX(i);
        const e = rExp.getX(i);
        if (p < minPhase) minPhase = p;
        if (p > maxPhase) maxPhase = p;
        if (e < minExp) minExp = e;
        if (e > maxExp) maxExp = e;
      }
      expect(maxPhase - minPhase).toBeGreaterThan(2.5);
      expect(maxExp - minExp).toBeGreaterThan(0.2);
    }

    // 5. Foam and ripple textures feather strictly to 0 alpha along both v=0 and v=1 edges
    for (const tex of [rigA.foamTexture!, rigA.rippleTexture!]) {
      const img = tex.image as { width: number; height: number; data: Uint8Array };
      expect(img.width).toBe(512);
      expect(img.height).toBe(64);
      for (let x = 0; x < img.width; x++) {
        expect(img.data[x * 4 + 3]).toBe(0);
        expect(img.data[((img.height - 1) * img.width + x) * 4 + 3]).toBe(0);
      }
    }

    // 6. Shader time uniforms update deterministically in animateWater
    animateWater(rigA, 4.25, 1.0);
    expect(rigA.waterTimeUniform?.value).toBe(4.25);
    expect(rigA.foamTimeUniform?.value).toBe(4.25);
    expect(rigA.rippleTimeUniform?.value).toBe(4.25);

    // 7. Verify all custom onBeforeCompile shader hooks patch Three.js r187 templates cleanly
    const mockRenderer = {} as THREE.WebGLRenderer;
    const terrainShader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    };
    (rigA.terrainMesh.material as THREE.MeshStandardMaterial).onBeforeCompile(
      terrainShader as unknown as THREE.WebGLProgramParametersWithUniforms,
      mockRenderer,
    );
    expect(terrainShader.vertexShader).toContain("attribute vec4 aTerrainMask;");
    expect(terrainShader.fragmentShader).toContain("hkTileMix");
    expect(terrainShader.fragmentShader).toContain("hkRoughWet");

    const waterShader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    };
    (rigA.waterMesh.material as THREE.MeshStandardMaterial).onBeforeCompile(
      waterShader as unknown as THREE.WebGLProgramParametersWithUniforms,
      mockRenderer,
    );
    expect(waterShader.fragmentShader).toContain("uWaterTime");
    expect(waterShader.fragmentShader).toContain("calmWater");

    const foamShader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.basic.vertexShader,
      fragmentShader: THREE.ShaderLib.basic.fragmentShader,
    };
    (rigA.foamMesh!.material as THREE.MeshBasicMaterial).onBeforeCompile(
      foamShader as unknown as THREE.WebGLProgramParametersWithUniforms,
      mockRenderer,
    );
    expect(foamShader.vertexShader).toContain("attribute float aWavePhase;");
    expect(foamShader.fragmentShader).toContain("hkEdgeFade");

    disposeTerrainRig(rigA);
    disposeTerrainRig(rigB);
  });
});

describe("Sculpted painterly botanical & rock geometries", () => {
  it("keeps every ground-nature mesh compact, finite, and tonally shaded", () => {
    const specs = [
      { name: "rock", geo: createCoastalRockGeometry(), maxTris: 180 },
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
      for (let f = 0; f < 30; f++) {
        animateWater(rig, 1 + f * 0.016, 1);
      }

      // Woodland forest stays within <=8 draw calls, bounded tris, and reversible planning-mode toggles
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

      for (let k = 0; k < 10; k++) {
        forest.setPlanningMode(true);
        forest.setPlanningMode(false);
      }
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
      // Rounded field stones use 180 triangles each.
      expect(natureTris).toBeLessThan(210_000);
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
