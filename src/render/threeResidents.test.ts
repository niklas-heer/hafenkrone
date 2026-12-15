import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import { buildingById, getTile, isLandTile } from "../engine/pathfinding.ts";
import { createInitialState, pushNotice } from "../engine/simulation.ts";
import type { Building, BuildingType, CitizenTier, GameState, RoadKind } from "../engine/types.ts";
import { createResidents } from "./threeResidents.ts";
import {
  buildTownNavGrid,
  computeResidentPose,
  findWalkableRoute,
  MAX_RESIDENTS,
  type ResidentPose,
  ResidentSimulation,
} from "./threeResidentsSim.ts";
import { buildThreeTerrain, disposeTerrainRig, sculptedSurfaceY, WATER_LEVEL } from "./threeTerrain.ts";
import {
  collectBankMaterials,
  createPaintedMaterialBank,
  disposePaintedMaterialBank,
} from "./threeTextures.ts";

/** Builds a clean deterministic flat test island with a southern bay and walkable central meadow. */
function makeTestTown(size = 36, seed = 1492): GameState {
  const state = createInitialState(seed, size);
  const width = state.mapWidth;
  const height = state.mapHeight;
  state.buildings = [];
  state.carts = [];
  state.nextBuildingId = 1;
  state.tick = 100;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = state.tiles[y * width + x]!;
      const isWater = y >= height - 5 || x <= 1 || x >= width - 2 || y <= 1;
      tile.terrain = isWater ? (y >= height - 3 ? "deep_water" : "shallow_water") : "grass";
      tile.elevation = isWater ? 0 : 2;
      tile.buildingId = null;
    }
  }
  return state;
}

function addTestBuilding(
  state: GameState,
  type: BuildingType,
  x: number,
  y: number,
  opts: {
    residents?: number;
    tier?: CitizenTier;
    roadKind?: RoadKind;
    buildProgress?: number;
    onFire?: boolean;
  } = {},
): Building {
  const id = state.nextBuildingId++;
  const fp = BUILDING_DEFS[type].footprint;
  const b: Building = {
    id,
    type,
    x,
    y,
    buildProgress: opts.buildProgress ?? 100,
    inputBuffer: 0,
    outputBuffer: 0,
    productionProgress: 0,
    efficiency: 1,
    tier: opts.tier ?? 1,
    residents: opts.residents ?? (type === "house" ? 8 : 0),
    satisfaction: 85,
    upgradeProgress: 0,
    onFire: opts.onFire ?? false,
    fireTicks: 0,
    sick: false,
    sickTicks: 0,
    paused: false,
    ...(type === "road" ? { roadKind: opts.roadKind ?? "dirt" } : {}),
  };
  state.buildings.push(b);
  for (let dy = 0; dy < fp; dy++) {
    for (let dx = 0; dx < fp; dx++) {
      const tile = getTile(state, x + dx, y + dy);
      if (tile) tile.buildingId = id;
    }
  }
  return b;
}

function addRoadLine(
  state: GameState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  kind: RoadKind = "stone",
): void {
  const sx = x0 <= x1 ? 1 : -1;
  for (let x = x0; x !== x1 + sx; x += sx) {
    const t = getTile(state, x, y0);
    if (t && isLandTile(t) && t.buildingId === null) {
      addTestBuilding(state, "road", x, y0, { roadKind: kind });
    }
  }
  const sy = y0 <= y1 ? 1 : -1;
  for (let y = y0; y !== y1 + sy; y += sy) {
    const t = getTile(state, x1, y);
    if (t && isLandTile(t) && t.buildingId === null) {
      addTestBuilding(state, "road", x1, y, { roadKind: kind });
    }
  }
}

/** Populates a lively village with stone/dirt streets, houses, market, bakery, chapel, tavern, and water pond. */
function makeBustlingVillage(): GameState {
  const state = makeTestTown(36, 1701);

  // Add an interior scenic pond so pathfinding & movement must route cleanly around water
  for (let y = 14; y <= 16; y++) {
    for (let x = 14; x <= 16; x++) {
      const tile = getTile(state, x, y)!;
      tile.terrain = "shallow_water";
      tile.elevation = 0;
    }
  }

  // Main cobblestone avenue + side dirt lane
  addRoadLine(state, 6, 11, 26, 11, "stone");
  addRoadLine(state, 11, 6, 11, 24, "stone");
  addRoadLine(state, 20, 11, 20, 22, "dirt");
  addRoadLine(state, 11, 20, 24, 20, "dirt");

  // Occupied houses along streets (mixed tiers)
  addTestBuilding(state, "house", 7, 8, { tier: 1, residents: 8 });
  addTestBuilding(state, "house", 13, 8, { tier: 2, residents: 14 });
  addTestBuilding(state, "house", 16, 8, { tier: 3, residents: 18 });
  addTestBuilding(state, "house", 8, 13, { tier: 1, residents: 8 });
  addTestBuilding(state, "house", 8, 17, { tier: 2, residents: 12 });
  addTestBuilding(state, "house", 13, 21, { tier: 2, residents: 14 });

  // Markets, workshops, and civic / social hubs
  addTestBuilding(state, "market", 21, 7);
  addTestBuilding(state, "bakery", 17, 13);
  addTestBuilding(state, "weaver", 22, 13);
  addTestBuilding(state, "chapel", 22, 16);
  addTestBuilding(state, "tavern", 17, 21);
  addTestBuilding(state, "guildhall", 25, 12);

  return state;
}

function getPool(group: THREE.Group, name: string): THREE.InstancedMesh {
  const found = group.getObjectByName(name);
  expect(found).toBeInstanceOf(THREE.InstancedMesh);
  return found as THREE.InstancedMesh;
}

function extractPositions(pool: THREE.InstancedMesh): Array<{ x: number; y: number; z: number }> {
  const out: Array<{ x: number; y: number; z: number }> = [];
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  for (let i = 0; i < pool.count; i++) {
    pool.getMatrixAt(i, m);
    v.setFromMatrixPosition(m);
    out.push({ x: v.x, y: v.y, z: v.z });
  }
  return out;
}

describe("threeResidents — instanced Hanseatic population", () => {
  it("builds valid bounded instanced geometry with diverse silhouettes and disposes cleanly without harming shared materials", () => {
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);
    const state = makeBustlingVillage();
    const crowd = createResidents(mats);

    const sampleHeight = (x: number, z: number) => 0.57 + Math.sin(x * 0.2) * 0.04 + Math.cos(z * 0.2) * 0.03;
    crowd.update(state, 1.0, sampleHeight, 11);

    // All children are InstancedMeshes within an iPad-friendly draw-call ceiling
    const pools: THREE.InstancedMesh[] = [];
    crowd.group.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) pools.push(obj);
    });
    expect(pools.length).toBeGreaterThan(10);
    expect(pools.length).toBeLessThanOrEqual(21);

    // Validate geometry attributes, normals, UVs, triangle budget, and instance matrix determinants
    const m = new THREE.Matrix4();
    const ownedGeos = new Set<THREE.BufferGeometry>();
    const ownedMats = new Set<THREE.Material>();
    let totalPrototypeTris = 0;

    for (const pool of pools) {
      const geo = pool.geometry;
      ownedGeos.add(geo);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const norm = geo.attributes.normal as THREE.BufferAttribute;
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      expect(pos.count).toBeGreaterThan(0);
      expect(norm.count).toBe(pos.count);
      expect(uv.count).toBe(pos.count);
      totalPrototypeTris += geo.index ? geo.index.count / 3 : pos.count / 3;
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        expect(Number.isFinite(pos.getY(i))).toBe(true);
        expect(Number.isFinite(pos.getZ(i))).toBe(true);
        expect(Number.isFinite(norm.getX(i))).toBe(true);
        expect(Number.isFinite(norm.getY(i))).toBe(true);
        expect(Number.isFinite(norm.getZ(i))).toBe(true);
      }

      if (!Array.isArray(pool.material) && !bankSet.has(pool.material)) {
        ownedMats.add(pool.material);
      }

      for (let i = 0; i < pool.count; i++) {
        pool.getMatrixAt(i, m);
        expect(m.elements.every(Number.isFinite)).toBe(true);
        expect(m.determinant()).toBeGreaterThan(0);
      }
    }
    // Lean combined prototype triangle budget across all 21 part geometries for iPad Safari
    expect(totalPrototypeTris).toBeLessThan(4000);

    // Confirm diverse silhouettes, hair, hats, and bundles appear in a bustling village
    const heads = getPool(crowd.group, "residents-heads");
    expect(heads.count).toBeGreaterThanOrEqual(16);
    expect(heads.count).toBeLessThanOrEqual(MAX_RESIDENTS);

    const activeTorsos = [0, 1, 2, 3].filter((i) => getPool(crowd.group, `residents-torso-${i}`).count > 0);
    expect(activeTorsos.length).toBeGreaterThanOrEqual(3);

    const activeHairs = [0, 1, 2].filter((i) => getPool(crowd.group, `residents-hair-${i}`).count > 0);
    expect(activeHairs.length).toBeGreaterThanOrEqual(2);

    const activeHats = [0, 1, 2, 3].filter((i) => getPool(crowd.group, `residents-hat-${i}`).count > 0);
    expect(activeHats.length).toBeGreaterThanOrEqual(2);

    const propCount =
      getPool(crowd.group, "residents-baskets").count +
      getPool(crowd.group, "residents-sacks").count +
      getPool(crowd.group, "residents-satchels").count;
    expect(propCount).toBeGreaterThan(0);

    // Verify disposal frees owned geometries & materials while preserving PaintedMaterialBank
    const geoDisposed = vi.fn();
    const ownedMatDisposed = vi.fn();
    const bankMatDisposed = vi.fn();
    for (const g of ownedGeos) g.addEventListener("dispose", geoDisposed);
    for (const mat of ownedMats) mat.addEventListener("dispose", ownedMatDisposed);
    mats.windowGlow.addEventListener("dispose", bankMatDisposed);

    crowd.dispose();
    expect(geoDisposed).toHaveBeenCalledTimes(ownedGeos.size);
    expect(ownedMatDisposed).toHaveBeenCalledTimes(ownedMats.size);
    expect(bankMatDisposed).not.toHaveBeenCalled();
    expect(crowd.group.children).toHaveLength(0);

    // Post-dispose update is a safe no-op
    expect(() => crowd.update(state, 2.0, sampleHeight, 12)).not.toThrow();

    disposePaintedMaterialBank(mats);
  });

  it("prefers stone streets over dirt roads and open grass while strictly avoiding water and buildings", () => {
    const state = makeTestTown(24, 42);

    // Place a blocking wall of buildings + pond directly between (4, 12) and (16, 12)
    addTestBuilding(state, "market", 9, 11); // occupies 9..11 x 11..13
    for (let y = 9; y <= 10; y++) {
      const tile = getTile(state, 10, y)!;
      tile.terrain = "shallow_water";
      tile.elevation = 0;
    }

    // Northern detour: stone road via y = 7 (longer in tiles, cheapest in cost)
    addRoadLine(state, 4, 12, 4, 7, "stone");
    addRoadLine(state, 4, 7, 16, 7, "stone");
    addRoadLine(state, 16, 7, 16, 12, "stone");

    // Southern shortcut: open grass via y = 15 (fewer tiles, much higher grass cost)
    const nav = buildTownNavGrid(state, 1, "test");
    const route = findWalkableRoute(nav, [{ x: 4, y: 12 }], [{ x: 16, y: 12 }]);
    expect(route).not.toBeNull();
    expect(route!.length).toBeGreaterThan(10);

    // Route must never step on water or non-road buildings
    let roadSteps = 0;
    for (const p of route!) {
      const tile = getTile(state, p.x, p.y)!;
      expect(isLandTile(tile)).toBe(true);
      if (tile.buildingId !== null) {
        const b = buildingById(state, tile.buildingId)!;
        expect(b.type).toBe("road");
        roadSteps++;
      }
    }
    // Strongly prefers the stone road corridor over cutting across grass
    expect(roadSteps / route!.length).toBeGreaterThan(0.8);
  });

  it("keeps all townspeople strictly on walkable tiles across long simulated walks, honoring sampleHeight and dynamic obstacles", () => {
    const mats = createPaintedMaterialBank();
    const state = makeBustlingVillage();
    const crowd = createResidents(mats);

    const sampleHeight = (x: number, z: number) => 0.55 + (x + z) * 0.005;
    const shadows = getPool(crowd.group, "residents-shadows");

    // Simulate 45 seconds of busy midday errands
    for (let step = 0; step <= 180; step++) {
      const t = step * 0.25;
      if (step === 90) {
        // Dynamically build a new workshop mid-simulation to test live obstacle avoidance/replanning
        addTestBuilding(state, "smithy", 14, 11);
      }
      crowd.update(state, t, sampleHeight, 10.5);

      const positions = extractPositions(shadows);
      expect(positions.length).toBeGreaterThan(0);

      for (const pos of positions) {
        const tx = Math.round(pos.x);
        const tz = Math.round(pos.z);
        const tile = getTile(state, tx, tz);
        expect(tile).toBeDefined();
        expect(isLandTile(tile)).toBe(true);
        if (tile!.buildingId !== null) {
          const b = buildingById(state, tile!.buildingId);
          expect(b?.type).toBe("road");
        }
        // Feet grounded at sampleHeight(x, z)
        expect(pos.y).toBeCloseTo(sampleHeight(pos.x, pos.z), 4);
      }
    }

    crowd.dispose();
    disposePaintedMaterialBank(mats);
  });

  it("responds to day/night cycles with quieter moonlit streets and glowing handheld lanterns", () => {
    const mats = createPaintedMaterialBank();
    const state = makeBustlingVillage();
    const sampleHeight = () => 0.57;

    const dayCrowd = createResidents(mats);
    dayCrowd.update(state, 1.0, sampleHeight, 11.0);
    const dayCount = getPool(dayCrowd.group, "residents-heads").count;
    const dayLanterns = getPool(dayCrowd.group, "residents-lanterns").count;

    const nightCrowd = createResidents(mats);
    nightCrowd.update(state, 1.0, sampleHeight, 2.0);
    const nightCount = getPool(nightCrowd.group, "residents-heads").count;
    const nightLanterns = getPool(nightCrowd.group, "residents-lanterns").count;

    expect(dayCount).toBeGreaterThan(nightCount * 2);
    expect(nightCount).toBeGreaterThanOrEqual(1);
    expect(dayLanterns).toBe(0);
    expect(nightLanterns).toBeGreaterThan(0);

    dayCrowd.dispose();
    nightCrowd.dispose();
    disposePaintedMaterialBank(mats);
  });

  it("scales monotonically with town growth, stays bounded on huge cities, and shows 0 residents with no occupied houses", () => {
    const mats = createPaintedMaterialBank();
    const sampleHeight = () => 0.57;
    const crowd = createResidents(mats);

    // 0 occupied houses -> 0 visible residents
    const emptyTown = makeTestTown(36, 99);
    addTestBuilding(emptyTown, "kontor", 12, 26);
    crowd.update(emptyTown, 0.5, sampleHeight, 11);
    expect(getPool(crowd.group, "residents-heads").count).toBe(0);
    expect(getPool(crowd.group, "residents-heads").visible).toBe(false);

    // Grow town: small hamlet -> medium village -> dense city
    addRoadLine(emptyTown, 6, 12, 28, 12, "stone");
    addTestBuilding(emptyTown, "house", 8, 9, { residents: 6, tier: 1 });
    crowd.update(emptyTown, 1.0, sampleHeight, 11);
    const smallCount = getPool(crowd.group, "residents-heads").count;
    expect(smallCount).toBeGreaterThanOrEqual(3);

    for (let i = 0; i < 6; i++) {
      addTestBuilding(emptyTown, "house", 11 + i * 3, 9, { residents: 14, tier: 2 });
    }
    crowd.update(emptyTown, 1.5, sampleHeight, 11);
    const mediumCount = getPool(crowd.group, "residents-heads").count;
    expect(mediumCount).toBeGreaterThan(smallCount);

    // Massive city with 600+ house residents still respects bounded iPad pool
    const megaCity = makeTestTown(48, 777);
    addRoadLine(megaCity, 4, 24, 44, 24, "stone");
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 10; col++) {
        addTestBuilding(megaCity, "house", 5 + col * 3, 6 + row * 4, { residents: 20, tier: 3 });
      }
    }
    crowd.update(megaCity, 2.0, sampleHeight, 11);
    const megaCount = getPool(crowd.group, "residents-heads").count;
    expect(megaCount).toBeGreaterThan(mediumCount);
    expect(megaCount).toBeLessThanOrEqual(MAX_RESIDENTS);

    crowd.dispose();
    disposePaintedMaterialBank(mats);
  });

  it("rallies townspeople toward the festival square with celebratory cheering poses during festivals", () => {
    const state = makeBustlingVillage();
    const sim = new ResidentSimulation();

    // Start in quiet evening (20:30)
    sim.update(state, 1.0, 20.5);
    const preFestivalCount = sim.activeVisibleCount;
    expect(sim.isFestivalActive).toBe(false);

    // Trigger town festival centered at the tavern (17, 21)
    state.stats.festivals = 1;
    pushNotice(state, "success", "festival", { gold: 80 }, { x: 18, y: 22 });

    for (let s = 1; s <= 120; s++) {
      sim.update(state, 1.0 + s * 0.25, 20.5);
    }

    expect(sim.isFestivalActive).toBe(true);
    expect(sim.activeVisibleCount).toBeGreaterThan(preFestivalCount);

    // Verify residents either head to the festival hub or celebrate with cheering gestures
    const festivalEngaged = sim.agents.filter(
      (a) => a.active && a.activity !== "indoors" && (a.activity === "celebrating" || a.destCategory === "festival"),
    );
    expect(festivalEngaged.length).toBeGreaterThan(0);

    const cheering = sim.agents.find((a) => a.active && a.gesture === "cheer");
    if (cheering) {
      const pose: ResidentPose = {
        bobY: 0,
        torsoPitch: 0,
        torsoRoll: 0,
        torsoYaw: 0,
        leftLegX: 0,
        rightLegX: 0,
        leftArmX: 0,
        leftArmZ: 0,
        rightArmX: 0,
        rightArmZ: 0,
        headYaw: 0,
        headPitch: 0,
      };
      computeResidentPose(cheering, pose);
      // Raised celebratory arms (negative pitch lifts arms above shoulders)
      expect(pose.leftArmX).toBeLessThan(-1.2);
    }
  });

  it("articulates gait, smooth turning, and destination pausing deterministically without mutating GameState RNG", () => {
    const mats = createPaintedMaterialBank();
    const stateA = makeBustlingVillage();
    const stateB = makeBustlingVillage();
    const initialRng = stateA.rngState;
    const sampleHeight = () => 0.57;

    const crowdA = createResidents(mats);
    const crowdB = createResidents(mats);

    // Run identical sequences on two separate instances
    for (let i = 0; i <= 40; i++) {
      const t = i * 0.2;
      crowdA.update(stateA, t, sampleHeight, 10);
      crowdB.update(stateB, t, sampleHeight, 10);
    }

    // Must never mutate engine simulation RNG
    expect(stateA.rngState).toBe(initialRng);

    // Bit-for-bit determinism across independent runs
    const legsA = getPool(crowdA.group, "residents-legs");
    const legsB = getPool(crowdB.group, "residents-legs");
    expect(legsA.count).toBe(legsB.count);
    expect(Array.from(legsA.instanceMatrix.array)).toEqual(Array.from(legsB.instanceMatrix.array));

    // Paused simulation (same timeSec) freezes transforms cleanly
    const frozenBefore = Float32Array.from(legsA.instanceMatrix.array);
    crowdA.update(stateA, 8.0, sampleHeight, 10);
    expect(Array.from(legsA.instanceMatrix.array)).toEqual(Array.from(frozenBefore));

    // Advancing time articulates legs (stride motion visibly changes leg matrices)
    crowdA.update(stateA, 8.25, sampleHeight, 10);
    expect(Array.from(legsA.instanceMatrix.array)).not.toEqual(Array.from(frozenBefore));

    // Verify turning and pausing states actually occur over a real errand sequence
    const sim = new ResidentSimulation();
    sim.update(stateA, 0, 10);
    let sawWalking = false;
    let sawPausedOrDwelling = false;
    let sawTurn = false;
    const prevYaws = sim.agents.map((a) => a.yaw);

    for (let i = 1; i <= 120; i++) {
      sim.update(stateA, i * 0.25, 10);
      for (const a of sim.agents) {
        if (!a.active || a.activity === "indoors") continue;
        if (a.activity === "walking") sawWalking = true;
        if (a.activity === "pausing" || a.activity === "dwelling") sawPausedOrDwelling = true;
        if (Math.abs(a.yaw - prevYaws[a.slot]!) > 0.2) sawTurn = true;
      }
    }
    expect(sawWalking).toBe(true);
    expect(sawPausedOrDwelling).toBe(true);
    expect(sawTurn).toBe(true);

    crowdA.dispose();
    crowdB.dispose();
    disposePaintedMaterialBank(mats);
  });

  it("handles isolated single houses, tier upgrades, and real procedural island terrain height sampling", () => {
    const mats = createPaintedMaterialBank();
    const state = createInitialState(1492, 48);
    const terrain = buildThreeTerrain(state);
    const sampleOverlay = (x: number, z: number) =>
      Math.max(WATER_LEVEL + 0.08, sculptedSurfaceY(terrain.sampleHeight(x, z))) + 0.05;

    // Find a valid 2x2 grass patch near island center for an isolated house
    let placedHouse: Building | null = null;
    for (let y = 14; y < 34 && !placedHouse; y++) {
      for (let x = 14; x < 34 && !placedHouse; x++) {
        let clear = true;
        for (let dy = -1; dy <= 2 && clear; dy++) {
          for (let dx = -1; dx <= 2; dx++) {
            const t = getTile(state, x + dx, y + dy);
            if (!t || !isLandTile(t) || t.buildingId !== null) clear = false;
          }
        }
        if (clear) {
          placedHouse = addTestBuilding(state, "house", x, y, { tier: 1, residents: 6 });
        }
      }
    }
    expect(placedHouse).not.toBeNull();

    const crowd = createResidents(mats);
    const shadows = getPool(crowd.group, "residents-shadows");

    for (let i = 0; i < 40; i++) {
      if (i === 20) {
        // Upgrade house from Tier 1 to Tier 3 mid-simulation
        placedHouse!.tier = 3;
        placedHouse!.residents = 16;
      }
      crowd.update(state, i * 0.25, sampleOverlay, 13.5);
      const positions = extractPositions(shadows);
      expect(positions.length).toBeGreaterThan(0);
      for (const p of positions) {
        const tile = getTile(state, Math.round(p.x), Math.round(p.z));
        expect(tile).toBeDefined();
        expect(isLandTile(tile)).toBe(true);
        expect(p.y).toBeCloseTo(sampleOverlay(p.x, p.z), 4);
      }
    }

    crowd.dispose();
    disposeTerrainRig(terrain);
    disposePaintedMaterialBank(mats);
  });
});
