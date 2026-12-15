import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { createInitialState } from "../engine/simulation.ts";
import type { Building, BuildingType, GameState } from "../engine/types.ts";
import {
  CELEBRATION_DURATIONS,
  CELEBRATION_KINDS,
  HONOR_BASE_HEIGHTS,
  HONOR_KINDS,
  TownHonors,
  type CelebrationKind,
  type HonorKind,
  type HonorMark,
} from "./threeFirsts.ts";
import {
  buildAllHonorMotifs,
  createCelebrationHaloTexture,
  createCuppedPetalGeo,
  createCurvedRibbonGeo,
  createFacetedStarGeo,
  createGullBodyGeo,
  createGullWingGeo,
  createHonorGlowTexture,
  createSkyLanternGeo,
} from "./threeFirstsGeo.ts";
import { LAND_ELEVATION } from "./threeTerrain.ts";
import {
  collectBankMaterials,
  createPaintedMaterialBank,
  disposePaintedMaterialBank,
} from "./threeTextures.ts";

function countTriangles(geo: THREE.BufferGeometry): number {
  const index = geo.getIndex();
  if (index) return Math.floor(index.count / 3);
  const pos = geo.getAttribute("position");
  return pos ? Math.floor(pos.count / 3) : 0;
}

function validateGeometry(geo: THREE.BufferGeometry, label: string): number {
  const pos = geo.getAttribute("position") as THREE.BufferAttribute | undefined;
  const norm = geo.getAttribute("normal") as THREE.BufferAttribute | undefined;
  const uv = geo.getAttribute("uv") as THREE.BufferAttribute | undefined;
  expect(pos, `${label}: position`).toBeDefined();
  expect(norm, `${label}: normal`).toBeDefined();
  expect(uv, `${label}: uv`).toBeDefined();
  expect(pos!.count, `${label}: vertex count`).toBeGreaterThan(0);
  expect(norm!.count, `${label}: normal count`).toBe(pos!.count);
  expect(uv!.count, `${label}: uv count`).toBe(pos!.count);

  for (let i = 0; i < pos!.count; i++) {
    expect(Number.isFinite(pos!.getX(i)), `${label}: pos.x[${i}]`).toBe(true);
    expect(Number.isFinite(pos!.getY(i)), `${label}: pos.y[${i}]`).toBe(true);
    expect(Number.isFinite(pos!.getZ(i)), `${label}: pos.z[${i}]`).toBe(true);
    const nx = norm!.getX(i);
    const ny = norm!.getY(i);
    const nz = norm!.getZ(i);
    expect(Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz)).toBe(true);
    expect(Math.hypot(nx, ny, nz), `${label}: non-zero normal[${i}]`).toBeGreaterThan(0.5);
  }

  const index = geo.getIndex();
  if (index) {
    for (let i = 0; i < index.count; i++) {
      const idx = index.getX(i);
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(pos!.count);
    }
  }
  return countTriangles(geo);
}

function readInstancePositions(mesh: THREE.InstancedMesh): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  const mat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, mat);
    pos.setFromMatrixPosition(mat);
    out.push(pos.clone());
  }
  return out;
}

function visibleInstancedMeshes(group: THREE.Group): THREE.InstancedMesh[] {
  const list: THREE.InstancedMesh[] = [];
  group.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh && obj.visible && obj.count > 0) {
      list.push(obj);
    }
  });
  return list;
}

function makeBuildingStub(
  id: number,
  type: BuildingType,
  x: number,
  y: number,
  tier: 1 | 2 | 3 = 1,
): Building {
  return {
    id,
    type,
    x,
    y,
    buildProgress: 100,
    inputBuffer: 0,
    outputBuffer: 0,
    productionProgress: 0,
    efficiency: 1,
    tier,
    residents: 0,
    satisfaction: 1,
    upgradeProgress: 0,
    onFire: false,
    fireTicks: 0,
    sick: false,
    sickTicks: 0,
    paused: false,
  };
}

function snapshotGroupInstances(group: THREE.Group): string {
  const rows: string[] = [];
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  group.traverse((obj) => {
    if (!(obj instanceof THREE.InstancedMesh)) return;
    rows.push(`${obj.name}:${obj.visible ? 1 : 0}:${obj.count}`);
    for (let i = 0; i < obj.count; i++) {
      obj.getMatrixAt(i, m);
      rows.push(m.elements.map((v) => v.toFixed(4)).join(","));
      if (obj.instanceColor) {
        obj.getColorAt(i, c);
        rows.push(`${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)}`);
      }
    }
  });
  return rows.join("|");
}

describe("threeFirstsGeo", () => {
  it("builds 5 distinct, tightly-budgeted honor motifs exclusively from PaintedMaterialBank materials", () => {
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);
    const motifs = buildAllHonorMotifs(mats);

    try {
      const signatures = new Set<string>();
      for (const kind of HONOR_KINDS) {
        const spec = motifs[kind];
        expect(spec.bodyParts.length).toBeGreaterThanOrEqual(2);
        expect(spec.animParts.length).toBeGreaterThanOrEqual(1);
        expect(spec.bodyParts.length + spec.animParts.length).toBeLessThanOrEqual(8);

        let totalTris = 0;
        const partKeys: string[] = [];
        for (const part of [...spec.bodyParts, ...spec.animParts]) {
          expect(bankSet.has(part.material), `${kind}:${part.name} uses bank material`).toBe(true);
          const tris = validateGeometry(part.geometry, `${kind}:${part.name}`);
          totalTris += tris;
          const std = part.material as THREE.MeshStandardMaterial;
          partKeys.push(`${std.color.getHexString()}:${tris}`);
          part.geometry.dispose();
        }
        expect(totalTris, `${kind} sculpted detail`).toBeGreaterThan(80);
        expect(totalTris, `${kind} tight mobile triangle budget`).toBeLessThan(2600);
        signatures.add(`${partKeys.sort().join("+")}|${spec.animParts[0]!.mode}`);
      }
      // Every ambition honor motif has a distinct sculptural geometry & animation signature
      expect(signatures.size).toBe(HONOR_KINDS.length);
    } finally {
      disposePaintedMaterialBank(mats);
    }
  });

  it("builds valid celebration particle geometries and edge-feathered halo textures", () => {
    const geos = [
      ["petal", createCuppedPetalGeo()],
      ["ribbon", createCurvedRibbonGeo()],
      ["star", createFacetedStarGeo()],
      ["lantern", createSkyLanternGeo()],
      ["gull-body", createGullBodyGeo()],
      ["gull-wing-left", createGullWingGeo(-1)],
      ["gull-wing-right", createGullWingGeo(1)],
    ] as const;

    for (const [label, geo] of geos) {
      const tris = validateGeometry(geo, label);
      expect(tris).toBeGreaterThanOrEqual(6);
      expect(tris).toBeLessThan(200);
      geo.dispose();
    }

    for (const tex of [createCelebrationHaloTexture(), createHonorGlowTexture()]) {
      const data = tex.image.data as Uint8Array;
      // Corners must have zero alpha so billboard quads never show hard square edges
      expect(data[3]).toBe(0);
      // Interior must contain luminous alpha
      let maxAlpha = 0;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i]! > maxAlpha) maxAlpha = data[i]!;
      }
      expect(maxAlpha).toBeGreaterThan(150);
      tex.dispose();
    }
  });
});

describe("TownHonors", () => {
  it("uses zero draw calls when idle and adds zero THREE.Light objects", () => {
    const state = createInitialState(42);
    const mats = createPaintedMaterialBank();
    const honors = new TownHonors(mats);

    try {
      let lightCount = 0;
      honors.group.traverse((obj) => {
        if (obj instanceof THREE.Light) lightCount++;
      });
      expect(lightCount).toBe(0);

      honors.update(state, 1.2, [], false);
      expect(visibleInstancedMeshes(honors.group)).toHaveLength(0);
    } finally {
      honors.dispose();
      disposePaintedMaterialBank(mats);
    }
  });

  it("renders distinct, few-second elevated arcs for all 8 celebration kinds and fades cleanly to idle", () => {
    const state = createInitialState(42);
    const mats = createPaintedMaterialBank();
    const honors = new TownHonors(mats);

    try {
      const activeLayerSets = new Map<CelebrationKind, Set<string>>();

      for (const kind of CELEBRATION_KINDS) {
        const dur = CELEBRATION_DURATIONS[kind];
        expect(dur).toBeGreaterThanOrEqual(3.5);
        expect(dur).toBeLessThanOrEqual(6.0);

        honors.update(state, 10, [], true);
        honors.celebrate(kind, 18.5, 22.5, 10);

        const seenLayers = new Set<string>();
        let peakVisibleInstances = 0;
        let maxWorldY = -Infinity;
        let maxSpread = 0;

        for (let step = 0; step <= 20; step++) {
          const t = 10 + (step / 20) * (dur - 0.1);
          honors.update(state, t, [], false);
          let frameTotal = 0;
          for (const mesh of visibleInstancedMeshes(honors.group)) {
            seenLayers.add(mesh.name);
            frameTotal += mesh.count;
            for (const p of readInstancePositions(mesh)) {
              expect(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)).toBe(true);
              if (p.y > maxWorldY) maxWorldY = p.y;
              const spread = Math.hypot(p.x - 18.5, p.z - 22.5);
              if (spread > maxSpread) maxSpread = spread;
            }
          }
          if (frameTotal > peakVisibleInstances) peakVisibleInstances = frameTotal;
        }

        expect(peakVisibleInstances, `${kind} peak instances`).toBeGreaterThanOrEqual(15);
        // Must rise clearly above land/rooftops and spread wide enough to read from normal zoom
        expect(maxWorldY, `${kind} apex height`).toBeGreaterThan(LAND_ELEVATION + 3.6);
        expect(maxSpread, `${kind} readable spread`).toBeGreaterThan(1.0);
        activeLayerSets.set(kind, seenLayers);

        // Clean expiry once duration passes
        honors.update(state, 10 + dur + 0.1, [], false);
        expect(visibleInstancedMeshes(honors.group), `${kind} idle after expiry`).toHaveLength(0);
      }

      // Verify themed visual variety across celebration kinds
      expect(activeLayerSets.get("sailing")!.has("firsts-gull-bodies")).toBe(true);
      expect(activeLayerSets.get("sailing")!.has("firsts-gull-wings-left")).toBe(true);
      expect(activeLayerSets.get("light")!.has("firsts-lanterns")).toBe(true);
      expect(activeLayerSets.get("family")!.has("firsts-petals")).toBe(true);
      expect(activeLayerSets.get("chain")!.has("firsts-ribbons")).toBe(true);
      expect(activeLayerSets.get("contract")!.has("firsts-stars")).toBe(true);
      expect(activeLayerSets.get("upgrade")!.has("firsts-rings")).toBe(true);
      expect(activeLayerSets.get("festival")!.has("firsts-petals")).toBe(true);
      expect(activeLayerSets.get("festival")!.has("firsts-lanterns")).toBe(true);
      expect(activeLayerSets.get("honor")!.has("firsts-gull-bodies")).toBe(true);
      expect(activeLayerSets.get("honor")!.has("firsts-stars")).toBe(true);
      expect(activeLayerSets.get("honor")!.has("firsts-petals")).toBe(true);
    } finally {
      honors.dispose();
      disposePaintedMaterialBank(mats);
    }
  });

  it("maintains smooth non-strobing envelopes throughout celebration lifecycles", () => {
    const state = createInitialState(42);
    const mats = createPaintedMaterialBank();
    const honors = new TownHonors(mats);

    try {
      const rings = honors.group.getObjectByName("firsts-rings") as THREE.InstancedMesh;
      const col = new THREE.Color();

      for (const kind of ["light", "upgrade", "honor"] as const) {
        honors.update(state, 0, [], true);
        honors.celebrate(kind, 12, 14, 0);

        let prevLum = 0;
        let maxJump = 0;
        let signChanges = 0;
        let prevDelta = 0;
        const dt = 0.05;
        const steps = Math.ceil(CELEBRATION_DURATIONS[kind] / dt);

        for (let s = 0; s <= steps; s++) {
          honors.update(state, s * dt, [], false);
          let lum = 0;
          if (rings.visible && rings.count > 0 && rings.instanceColor) {
            for (let idx = 0; idx < rings.count; idx++) {
              rings.getColorAt(idx, col);
              const ringLum = (col.r + col.g + col.b) / 3;
              if (ringLum > lum) lum = ringLum;
            }
          }
          const delta = lum - prevLum;
          if (Math.abs(delta) > maxJump) maxJump = Math.abs(delta);
          if (Math.abs(delta) > 0.015 && Math.abs(prevDelta) > 0.015 && delta * prevDelta < 0) {
            signChanges++;
          }
          if (Math.abs(delta) > 0.015) prevDelta = delta;
          prevLum = lum;
        }

        // Smooth single rise & fall — never flickering or strobing
        expect(maxJump, `${kind} smooth frame step`).toBeLessThan(0.22);
        expect(signChanges, `${kind} no rapid oscillation`).toBeLessThanOrEqual(2);
      }
    } finally {
      honors.dispose();
      disposePaintedMaterialBank(mats);
    }
  });

  it("places all 5 lasting city honors at kind-appropriate heights and auto-clears tall rooftops", () => {
    const state = createInitialState(42);
    // Add a tall observatory and guildhall far from existing buildings to test automatic roof lift
    const obsBuilding = makeBuildingStub(9001, "observatory", 40, 40);
    const guildBuilding = makeBuildingStub(9002, "guildhall", 50, 50);
    const testState: GameState = {
      ...state,
      buildings: [...state.buildings, obsBuilding, guildBuilding],
    };

    const mats = createPaintedMaterialBank();
    const honors = new TownHonors(mats);

    try {
      // Open-ground placements for all 5 honors (ordered by expected base height)
      const marks: HonorMark[] = [
        { kind: "garden", x: 10, z: 10 },
        { kind: "craft", x: 16, z: 10 },
        { kind: "trade", x: 22, z: 10 },
        { kind: "study", x: 28, z: 10 },
        { kind: "island", x: 34, z: 10 },
      ];

      honors.update(testState, 2.0, marks, false);

      const yByKind = {} as Record<HonorKind, number>;
      for (const kind of HONOR_KINDS) {
        const body = honors.group.getObjectByName(`honor-${kind}-body-0`) as THREE.InstancedMesh;
        expect(body, `${kind} body instanced mesh`).toBeInstanceOf(THREE.InstancedMesh);
        expect(body.visible).toBe(true);
        expect(body.count).toBe(1);
        const [pos] = readInstancePositions(body);
        yByKind[kind] = pos!.y;
        expect(Math.abs(pos!.y - HONOR_BASE_HEIGHTS[kind])).toBeLessThan(0.1);
      }

      // Height hierarchy matches building scale (garden < craft < trade < study < island)
      expect(yByKind.garden).toBeLessThan(yByKind.craft);
      expect(yByKind.craft).toBeLessThan(yByKind.trade);
      expect(yByKind.trade).toBeLessThan(yByKind.study);
      expect(yByKind.study).toBeLessThan(yByKind.island);

      // Honors animate smoothly between frames
      const snapA = snapshotGroupInstances(honors.group);
      honors.update(testState, 3.4, marks, false);
      const snapB = snapshotGroupInstances(honors.group);
      expect(snapB).not.toBe(snapA);

      // Placing study over the 3x3 observatory (center 41, 41) lifts cleanly above the dome (~5.17)
      honors.update(
        testState,
        2.0,
        [
          { kind: "study", x: 41, z: 41 },
          { kind: "craft", x: 51, z: 51 },
        ],
        false,
      );
      const studyMesh = honors.group.getObjectByName("honor-study-body-0") as THREE.InstancedMesh;
      const craftMesh = honors.group.getObjectByName("honor-craft-body-0") as THREE.InstancedMesh;
      const [studyPos] = readInstancePositions(studyMesh);
      const [craftPos] = readInstancePositions(craftMesh);
      expect(studyPos!.y).toBeGreaterThan(LAND_ELEVATION + 4.65 + 0.65);
      expect(craftPos!.y).toBeGreaterThan(LAND_ELEVATION + 4.55 + 0.65);

      // Removing marks hides all honor meshes cleanly
      honors.update(testState, 2.5, [], false);
      expect(visibleInstancedMeshes(honors.group)).toHaveLength(0);
    } finally {
      honors.dispose();
      disposePaintedMaterialBank(mats);
    }
  });

  it("is strictly deterministic, never touches state.rngState, handles reset and concurrent bursts tightly", () => {
    const state = createInitialState(77);
    const initialRngState = state.rngState;
    const matsA = createPaintedMaterialBank();
    const matsB = createPaintedMaterialBank();
    const a = new TownHonors(matsA);
    const b = new TownHonors(matsB);

    const marks: HonorMark[] = [
      { kind: "garden", x: 14, z: 18 },
      { kind: "trade", x: 20, z: 24 },
      { kind: "craft", x: 26, z: 16 },
      { kind: "study", x: 18, z: 30 },
      { kind: "island", x: 22, z: 22 },
    ];

    try {
      // Trigger all 8 celebration types simultaneously + extra overflow to verify safe slot recycling
      for (let i = 0; i < CELEBRATION_KINDS.length; i++) {
        const kind = CELEBRATION_KINDS[i]!;
        a.celebrate(kind, 12 + i * 2, 16 + i, 5.0 + i * 0.12);
        b.celebrate(kind, 12 + i * 2, 16 + i, 5.0 + i * 0.12);
      }
      // Non-finite inputs are ignored gracefully
      a.celebrate("honor", Number.NaN, 10, 5.5);
      b.celebrate("honor", Number.POSITIVE_INFINITY, 10, 5.5);

      a.update(state, 6.8, marks, false);
      b.update(state, 6.8, marks, false);

      expect(state.rngState).toBe(initialRngState);
      expect(snapshotGroupInstances(a.group)).toBe(snapshotGroupInstances(b.group));

      // Tight draw call budget even when ALL 5 honors AND ALL 8 celebrations are live simultaneously
      const activeDraws = visibleInstancedMeshes(a.group).length;
      expect(activeDraws).toBeGreaterThan(10);
      expect(activeDraws).toBeLessThanOrEqual(30);

      // reset=true clears all active celebrations while retaining current marks
      a.update(state, 7.0, marks, true);
      const petals = a.group.getObjectByName("firsts-petals") as THREE.InstancedMesh;
      const stars = a.group.getObjectByName("firsts-stars") as THREE.InstancedMesh;
      const gulls = a.group.getObjectByName("firsts-gull-bodies") as THREE.InstancedMesh;
      const islandBody = a.group.getObjectByName("honor-island-body-0") as THREE.InstancedMesh;
      expect(petals.visible).toBe(false);
      expect(stars.visible).toBe(false);
      expect(gulls.visible).toBe(false);
      expect(islandBody.visible).toBe(true);
    } finally {
      a.dispose();
      b.dispose();
      disposePaintedMaterialBank(matsA);
      disposePaintedMaterialBank(matsB);
    }
  });

  it("disposes all owned geometries, custom materials, and textures without disposing shared bank materials", () => {
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);
    const honors = new TownHonors(mats);

    const bankDisposers = [...bankSet].map((m) => vi.spyOn(m, "dispose"));
    const ownedGeoDisposers: ReturnType<typeof vi.spyOn>[] = [];
    const ownedMatDisposers: ReturnType<typeof vi.spyOn>[] = [];
    const ownedTexDisposers: ReturnType<typeof vi.spyOn>[] = [];

    const seenGeo = new Set<THREE.BufferGeometry>();
    const seenMat = new Set<THREE.Material>();
    const seenTex = new Set<THREE.Texture>();

    honors.group.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (!seenGeo.has(obj.geometry)) {
        seenGeo.add(obj.geometry);
        ownedGeoDisposers.push(vi.spyOn(obj.geometry, "dispose"));
      }
      const mat = obj.material as THREE.Material;
      if (!bankSet.has(mat) && !seenMat.has(mat)) {
        seenMat.add(mat);
        ownedMatDisposers.push(vi.spyOn(mat, "dispose"));
        const basic = mat as THREE.MeshBasicMaterial;
        if (basic.map && !seenTex.has(basic.map)) {
          seenTex.add(basic.map);
          ownedTexDisposers.push(vi.spyOn(basic.map, "dispose"));
        }
      }
    });

    expect(ownedGeoDisposers.length).toBeGreaterThan(15);
    expect(ownedMatDisposers.length).toBeGreaterThanOrEqual(8);
    expect(ownedTexDisposers.length).toBe(2);

    honors.dispose();
    // Second dispose is a safe no-op
    honors.dispose();

    for (const spy of bankDisposers) expect(spy).not.toHaveBeenCalled();
    for (const spy of ownedGeoDisposers) expect(spy).toHaveBeenCalledTimes(1);
    for (const spy of ownedMatDisposers) expect(spy).toHaveBeenCalledTimes(1);
    for (const spy of ownedTexDisposers) expect(spy).toHaveBeenCalledTimes(1);
    expect(honors.group.children).toHaveLength(0);

    disposePaintedMaterialBank(mats);
  });
});
