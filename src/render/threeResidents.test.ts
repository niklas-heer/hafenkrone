import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { BUILDING_DEFS, TICK_MS } from "../engine/buildings.ts";
import { buildingById, getTile, isLandTile } from "../engine/pathfinding.ts";
import { createInitialState, pushNotice, stepSimulation } from "../engine/simulation.ts";
import type { Building, BuildingType, Cart, CitizenTier, GameState, RoadKind } from "../engine/types.ts";
import { createResidents } from "./threeResidents.ts";
import { DISTANT_WALKER_STRIDE, DistantWalkers, StreetLife } from "./threeStreetLife.ts";
import {
  buildTownNavGrid,
  computeResidentPose,
  findWalkableRoute,
  isPointOnWalkableSurface,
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

const poolsOf = (group: THREE.Group, prefix: string): THREE.InstancedMesh[] =>
  group.children.filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh && c.name.startsWith(prefix));
/** Everyone has exactly one head, and one lot of its geometry is dyed like their skin. */
const countPeople = (group: THREE.Group): number =>
  poolsOf(group, "residents-head-").filter((p) => p.name.endsWith("-skin")).reduce((sum, p) => sum + p.count, 0);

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
  it("allocates WebGL bodies once on fallback and keeps the same people", () => {
    const mats = createPaintedMaterialBank();
    const crowd = createResidents(mats, false);
    const state = makeBustlingVillage();
    crowd.update(state, 1, () => 0, 11);
    const people = crowd.agents;
    expect(people.some(a => a.active)).toBe(true);
    expect(crowd.group.children).toHaveLength(0);
    crowd.enableWebGL();
    const count = crowd.group.children.length;
    expect(count).toBeGreaterThan(0);
    crowd.enableWebGL();
    crowd.update(state, 1, () => 0, 11);
    expect(crowd.agents).toBe(people);
    expect(crowd.group.children).toHaveLength(count);
    expect(countPeople(crowd.group)).toBeGreaterThan(0);
    const head = getPool(crowd.group, "residents-head-0-skin");
    expect(head.geometry.getAttribute("position")).toBe(crowd.art.geos.heads[0]!.getAttribute("position"));
    crowd.dispose();
    crowd.enableWebGL();
    expect(crowd.group.children).toHaveLength(0);
    disposePaintedMaterialBank(mats);
  });

  it("draws every scheduled walker, including overflow and distant silhouettes, without duplicate rigs", () => {
    const mats = createPaintedMaterialBank();
    const crowd = createResidents(mats);
    const state = makeTestTown();
    const walkers = new Float32Array(400*5);
    for (let i=0; i<400; i++) {
      const x = 5+i%20, z = 5+Math.floor(i/20);
      walkers.set([i,x,z,x+.25,z],i*5);
    }
    const frame = {walkers, fraction:.5, cartFraction:0, carts:[]};
    const camera = new THREE.Vector3(14,8,14);
    const getDistant = () => {
      const found = crowd.group.getObjectByName("street-walkers");
      expect(found).toBeInstanceOf(THREE.Mesh);
      const mesh = found as THREE.Mesh;
      expect(mesh.geometry).toBeInstanceOf(THREE.InstancedBufferGeometry);
      return mesh as THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshLambertMaterial>;
    };
    crowd.update(state,5,()=>0,11,undefined,true,frame,camera);
    const heads = { get count() { return countPeople(crowd.group); } };
    let distant = getDistant();
    expect(heads.count).toBe(MAX_RESIDENTS);
    expect(heads.count+distant.geometry.instanceCount).toBe(400);
    // The last commuter would otherwise be reduced to the GPU distant walker draw.
    crowd.update(state,5,()=>0,11,undefined,true,{...frame,focus:{x:24.125,z:24,walkerId:399}},camera);
    const pose = new THREE.Matrix4();
    // One resident is left, so only one of the heads is in use.
    const followed = poolsOf(crowd.group,"residents-head-").find(p=>p.count>0)!;
    followed.getMatrixAt(0,pose);
    expect(pose.elements[12]).toBeCloseTo(24.125,1);
    expect(pose.elements[14]).toBeCloseTo(24,1);
    expect(heads.count).toBe(MAX_RESIDENTS);
    expect(heads.count+distant.geometry.instanceCount).toBe(400);
    // At street level the far end of an avenue can fill the background.
    // Only the followed person should keep a full pose beyond 14 tiles.
    const avenue = {...frame, walkers:new Float32Array([0,14,14,14,14, 1,29,14,29,14, 2,30,14,30,14])};
    crowd.update(state,5,()=>0,11,undefined,true,avenue,camera);
    expect(heads.count).toBe(3);
    crowd.update(state,5,()=>0,11,undefined,true,{...avenue,focus:{x:30,z:14,walkerId:2}},camera);
    expect(heads.count).toBe(2);
    expect(distant.geometry.instanceCount).toBe(1);
    camera.y = 42;
    crowd.update(state,6,()=>0,11,undefined,true,frame,camera);
    distant = getDistant();
    expect(heads.count).toBe(0);
    expect(distant.geometry.instanceCount).toBe(400);
    // A paused repeat frame at the exact same simulation time freezes buffer data and skips redundant GPU upload.
    const originAttr = distant.geometry.getAttribute("originYaw") as THREE.InterleavedBufferAttribute;
    const buffer = originAttr.data as THREE.InstancedInterleavedBuffer;
    const versionAfterMove = buffer.version;
    const frozenSnapshot = new Float32Array((buffer.array as Float32Array).subarray(0, 400 * DISTANT_WALKER_STRIDE));
    crowd.update(state,6,()=>0,11,undefined,true,frame,camera);
    expect(buffer.version).toBe(versionAfterMove);
    expect((buffer.array as Float32Array).subarray(0, 400 * DISTANT_WALKER_STRIDE)).toEqual(frozenSnapshot);
    crowd.update(state,7,()=>0,11,(x)=>x<10,true,frame,camera);
    expect(distant.geometry.instanceCount).toBe(100);
    expect(buffer.updateRanges).toEqual([{start:0, count:100 * DISTANT_WALKER_STRIDE}]);
    crowd.update(state,8,()=>0,11);
    expect(distant.visible).toBe(false);
    expect(distant.geometry.instanceCount).toBe(0);
    crowd.dispose();
    disposePaintedMaterialBank(mats);
  });

  it("packs GPU distant walkers with yaw, gait, wardrobe tint, dynamic growth, shader hooks, and clean disposal", () => {
    const group = new THREE.Group();
    const walkers = new DistantWalkers(group);

    const makePerson = (id: number, x: number, z: number, yaw: number, speed: number, hatStyle: 0 | null) => {
      const a = ResidentSimulation.createBlankAgent(id);
      a.x = x;
      a.z = z;
      a.yaw = yaw;
      a.speed = speed;
      a.gaitPhase = 1.25 + id * 0.3;
      a.appearance = {
        ...a.appearance,
        buildScale: 0.94,
        heightScale: 1.07,
        garmentColor: 0x3b6e8c,
        skinColor: 0xf2ccb0,
        hairColor: 0x4b3322,
        hatColor: 0xc89b52,
        hatStyle,
        legColor: 0x3a2d24,
      };
      return a;
    };

    const hatted = makePerson(0, 14.3, 9.7, Math.PI * 0.5, 2, 0);
    const bareheaded = makePerson(1, 18.1, 11.4, -0.75, 0.4, null);

    walkers.begin();
    walkers.add(hatted, 0.52);
    walkers.add(bareheaded, 0.64);
    walkers.end();

    expect(walkers.count).toBe(2);
    const mesh = group.getObjectByName("street-walkers") as THREE.Mesh<
      THREE.InstancedBufferGeometry,
      THREE.MeshLambertMaterial
    >;
    expect(mesh).toBeInstanceOf(THREE.Mesh);
    expect(mesh.visible).toBe(true);
    expect(mesh.frustumCulled).toBe(false);
    expect(mesh.receiveShadow).toBe(true);
    expect(mesh.geometry.instanceCount).toBe(2);

    // Validate outward-wound geometry, normals, and joint metadata.
    const pos = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    const norm = mesh.geometry.getAttribute("normal") as THREE.BufferAttribute;
    const joint = mesh.geometry.getAttribute("joint") as THREE.BufferAttribute;
    const index = mesh.geometry.getIndex()!;
    expect(pos.count).toBeGreaterThan(20);
    expect(norm.count).toBe(pos.count);
    expect(joint.count).toBe(pos.count);
    expect(index.count % 3).toBe(0);
    for (let i = 0; i < joint.count; i++) {
      expect(joint.getX(i)).toBeGreaterThan(0.1);
      expect(Math.abs(joint.getY(i))).toBeLessThanOrEqual(1);
      expect([0, 1, 2, 3]).toContain(joint.getZ(i));
    }

    // Validate packed 12-float (48-byte) attributes for both walkers.
    const originYaw = mesh.geometry.getAttribute("originYaw") as THREE.InterleavedBufferAttribute;
    const shapePhase = mesh.geometry.getAttribute("shapePhase") as THREE.InterleavedBufferAttribute;
    const wardrobe = mesh.geometry.getAttribute("wardrobe") as THREE.InterleavedBufferAttribute;
    const buffer = originYaw.data as THREE.InstancedInterleavedBuffer;
    expect(buffer.stride).toBe(DISTANT_WALKER_STRIDE);
    expect(buffer.usage).toBe(THREE.DynamicDrawUsage);
    expect(buffer.updateRanges).toEqual([{ start: 0, count: 2 * DISTANT_WALKER_STRIDE }]);

    expect(originYaw.getX(0)).toBeCloseTo(14.3, 5);
    expect(originYaw.getY(0)).toBeCloseTo(0.52, 5);
    expect(originYaw.getZ(0)).toBeCloseTo(9.7, 5);
    expect(originYaw.getW(0)).toBeCloseTo(Math.PI * 0.5, 5);
    expect(shapePhase.getX(0)).toBeCloseTo(0.94, 5);
    expect(shapePhase.getY(0)).toBeCloseTo(1.07, 5);
    expect(shapePhase.getZ(0)).toBeCloseTo(hatted.gaitPhase, 5);
    expect(shapePhase.getW(0)).toBeCloseTo(1, 5);
    expect(wardrobe.getX(0)).toBe(0x3b6e8c);
    expect(wardrobe.getY(0)).toBe(0xf2ccb0);
    expect(wardrobe.getZ(0)).toBe(0xc89b52); // hatColor when hatted
    expect(wardrobe.getW(0)).toBe(0x3a2d24);

    expect(shapePhase.getW(1)).toBeCloseTo(0.3, 5);
    expect(wardrobe.getZ(1)).toBe(0x4b3322); // hairColor when bareheaded

    // Verify shader compile hook injects pose, yaw, and cloth color cleanly into Three's Lambert shader.
    expect(mesh.material.flatShading).toBe(true);
    expect(mesh.material.customProgramCacheKey()).toBe("hafenkrone-distant-walkers-v1");
    const lambertShader = {
      vertexShader: THREE.ShaderLib.lambert.vertexShader,
      fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
      uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.lambert.uniforms),
    } as THREE.WebGLProgramParametersWithUniforms;
    mesh.material.onBeforeCompile(lambertShader, {} as THREE.WebGLRenderer);
    expect(lambertShader.vertexShader).toContain("attribute vec4 originYaw;");
    expect(lambertShader.vertexShader).toContain("vWalkerCloth = walkerDye(");
    expect(lambertShader.fragmentShader).toContain("diffuseColor.rgb *= vWalkerCloth;");

    // Growth beyond initial 128 capacity preserves prior data and disposes replaced geometry.
    const oldGeoDisposed = vi.fn();
    mesh.geometry.addEventListener("dispose", oldGeoDisposed);
    walkers.begin();
    for (let i = 0; i < 140; i++) {
      walkers.add(makePerson(i, i * 0.5, i * 0.25, i * 0.1, 1.5, i % 2 === 0 ? 0 : null), 0.5);
    }
    walkers.end();
    expect(oldGeoDisposed).toHaveBeenCalledTimes(1);
    const grownMesh = group.getObjectByName("street-walkers") as THREE.Mesh<
      THREE.InstancedBufferGeometry,
      THREE.MeshLambertMaterial
    >;
    expect(grownMesh.geometry.instanceCount).toBe(140);
    const grownOrigin = grownMesh.geometry.getAttribute("originYaw") as THREE.InterleavedBufferAttribute;
    expect(grownOrigin.getX(0)).toBeCloseTo(0, 5);
    expect(grownOrigin.getX(139)).toBeCloseTo(69.5, 5);

    // Clean disposal releases geometry and material and removes mesh from group.
    const geoDisposed = vi.fn();
    const matDisposed = vi.fn();
    grownMesh.geometry.addEventListener("dispose", geoDisposed);
    grownMesh.material.addEventListener("dispose", matDisposed);
    walkers.dispose();
    expect(group.getObjectByName("street-walkers")).toBeUndefined();
    expect(geoDisposed).toHaveBeenCalledTimes(1);
    expect(matDisposed).toHaveBeenCalledTimes(1);
  });

  it("builds valid bounded instanced geometry with diverse silhouettes and disposes cleanly without harming shared materials", () => {
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);
    const state = makeBustlingVillage();
    const crowd = createResidents(mats);

    const sampleHeight = (x: number, z: number) => 0.57 + Math.sin(x * 0.2) * 0.04 + Math.cos(z * 0.2) * 0.03;
    crowd.update(state, 1.0, sampleHeight, 11);

    // One pool for each part and dye. Only the development view draws them, the game itself batches people in Rust.
    const pools: THREE.InstancedMesh[] = [];
    crowd.group.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) pools.push(obj);
    });
    expect(pools.length).toBeGreaterThan(10);
    expect(pools.length).toBeLessThanOrEqual(110);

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
    // The rough figures share these limits, so all parts together stay small
    expect(totalPrototypeTris).toBeLessThan(60_000);

    // Confirm diverse silhouettes, hair, hats, and bundles appear in a bustling village
    expect(countPeople(crowd.group)).toBeGreaterThanOrEqual(16);
    expect(countPeople(crowd.group)).toBeLessThanOrEqual(MAX_RESIDENTS);
    const worn = (part: string, styles: number): number =>
      Array.from({ length: styles }, (_, i) => i).filter((i) => poolsOf(crowd.group, `residents-${part}-${i}-`).some((p) => p.count > 0)).length;

    expect(worn("torso", 8)).toBeGreaterThanOrEqual(5);

    expect(worn("hair", 7)).toBeGreaterThanOrEqual(4);

    expect(worn("hat", 6)).toBeGreaterThanOrEqual(3);

    const propCount =
      getPool(crowd.group, "residents-basket-prop").count +
      getPool(crowd.group, "residents-sack-prop").count +
      getPool(crowd.group, "residents-satchel-prop").count;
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
    const dayCount = countPeople(dayCrowd.group);
    const dayLanterns = getPool(dayCrowd.group, "residents-lantern-own").count;

    const nightCrowd = createResidents(mats);
    nightCrowd.update(state, 1.0, sampleHeight, 2.0);
    const nightCount = countPeople(nightCrowd.group);
    const nightLanterns = getPool(nightCrowd.group, "residents-lantern-own").count;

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
    expect(countPeople(crowd.group)).toBe(0);
    expect(poolsOf(crowd.group, "residents-").every((p) => !p.visible)).toBe(true);

    // Grow town: small hamlet -> medium village -> dense city
    addRoadLine(emptyTown, 6, 12, 28, 12, "stone");
    addTestBuilding(emptyTown, "house", 8, 9, { residents: 6, tier: 1 });
    crowd.update(emptyTown, 1.0, sampleHeight, 11);
    const smallCount = countPeople(crowd.group);
    expect(smallCount).toBeGreaterThanOrEqual(3);

    for (let i = 0; i < 6; i++) {
      addTestBuilding(emptyTown, "house", 11 + i * 3, 9, { residents: 14, tier: 2 });
    }
    crowd.update(emptyTown, 1.5, sampleHeight, 11);
    const mediumCount = countPeople(crowd.group);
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
    const megaCount = countPeople(crowd.group);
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

  it("keeps off-screen walkers on their routes and restores the same poses on a paused pan", () => {
    const mats = createPaintedMaterialBank();
    const town = makeBustlingVillage();
    const visible = createResidents(mats);
    const hidden = createResidents(mats);
    const ground = () => 0.57;
    for (let i = 0; i <= 80; i++) {
      visible.update(town, i / 10, ground, 10);
      hidden.update(town, i / 10, ground, 10, () => false);
    }
    const before = getPool(visible.group, "residents-leg-0-legs");
    const after = getPool(hidden.group, "residents-leg-0-legs");
    expect(before.count).toBeGreaterThan(0);
    expect(after.count).toBe(0);
    hidden.update(town, 8, ground, 10, () => true);
    expect(after.count).toBe(before.count);
    expect(after.instanceMatrix.array.slice(0, after.count * 16))
      .toEqual(before.instanceMatrix.array.slice(0, before.count * 16));
    visible.dispose();
    hidden.dispose();
    disposePaintedMaterialBank(mats);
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
    const legsA = getPool(crowdA.group, "residents-leg-0-legs");
    const legsB = getPool(crowdB.group, "residents-leg-0-legs");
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

  it("spreads shoppers around a busy market into distinct idle spots without clumping or jitter", () => {
    const state = makeTestTown(32, 2026);

    // Central 3x3 market ringed by cobblestones, surrounded by dense housing so dozens converge on it
    addRoadLine(state, 13, 12, 18, 12, "stone");
    addRoadLine(state, 13, 16, 18, 16, "stone");
    addRoadLine(state, 13, 12, 13, 16, "stone");
    addRoadLine(state, 17, 12, 17, 16, "stone");
    addRoadLine(state, 7, 14, 13, 14, "stone");
    addRoadLine(state, 17, 14, 24, 14, "stone");
    addRoadLine(state, 15, 7, 15, 12, "stone");
    addRoadLine(state, 15, 16, 15, 22, "stone");

    const market = addTestBuilding(state, "market", 14, 13); // occupies 14..16 x 13..15

    const houseCoords: Array<[number, number]> = [
      [8, 11],
      [10, 11],
      [8, 15],
      [10, 15],
      [19, 11],
      [21, 11],
      [19, 15],
      [21, 15],
      [12, 8],
      [16, 8],
      [12, 18],
      [16, 18],
    ];
    for (const [hx, hy] of houseCoords) {
      addTestBuilding(state, "house", hx, hy, { tier: 2, residents: 16 });
    }

    const sim = new ResidentSimulation();
    const dt = 1 / 20;
    const marketTilesSeen = new Set<string>();
    let totalStationaryMarketPairs = 0;
    let tightStationaryMarketOverlaps = 0;
    let maxStationaryJitter = 0;
    let stationarySamples = 0;

    const prevPos = new Map<number, { x: number; z: number; wasDwelling: boolean }>();
    const totalWalked = new Float64Array(MAX_RESIDENTS);

    // Run 45 simulated seconds of midday market traffic
    for (let step = 0; step <= 900; step++) {
      sim.update(state, step * dt, 10.5);
      const nav = sim.nav!;

      const marketDwellers = [];
      for (const a of sim.agents) {
        if (!a.active || a.activity === "indoors") continue;
        expect(isPointOnWalkableSurface(nav, a.x, a.z)).toBe(true);

        const prev = prevPos.get(a.slot);
        if (prev) {
          const moved = Math.hypot(a.x - prev.x, a.z - prev.z);
          totalWalked[a.slot]! += moved;
          if (prev.wasDwelling && a.activity === "dwelling" && a.speed < 0.02) {
            stationarySamples++;
            if (moved > maxStationaryJitter) maxStationaryJitter = moved;
          }
        }
        prevPos.set(a.slot, { x: a.x, z: a.z, wasDwelling: a.activity === "dwelling" });

        if (a.activity === "dwelling" && a.destBuildingId === market.id) {
          marketDwellers.push(a);
          marketTilesSeen.add(`${Math.round(a.x)},${Math.round(a.z)}`);
        }
      }

      for (let i = 0; i < marketDwellers.length; i++) {
        for (let j = i + 1; j < marketDwellers.length; j++) {
          const a = marketDwellers[i]!;
          const b = marketDwellers[j]!;
          const d = Math.hypot(a.x - b.x, a.z - b.z);
          totalStationaryMarketPairs++;
          if (d < 0.28) tightStationaryMarketOverlaps++;
        }
      }
    }

    // Shoppers should spread around multiple perimeter tiles of the market instead of piling on one
    expect(marketTilesSeen.size).toBeGreaterThanOrEqual(6);
    expect(totalStationaryMarketPairs).toBeGreaterThan(100);
    // Virtually zero overlapping stationary shoppers at the market
    expect(tightStationaryMarketOverlaps / totalStationaryMarketPairs).toBeLessThan(0.01);
    // Settled idle shoppers stay steady (no micro-jitter)
    expect(stationarySamples).toBeGreaterThan(200);
    expect(maxStationaryJitter).toBeLessThan(0.01);

    // No frozen queues: active residents keep completing errands across the town
    const activeWalkers = sim.agents.filter((a) => a.active && a.activity !== "indoors");
    const mobileCount = activeWalkers.filter((a) => totalWalked[a.slot]! > 6.0).length;
    expect(mobileCount / activeWalkers.length).toBeGreaterThan(0.8);
  });

  it("lets oncoming walkers and overtaking pedestrians pass naturally without deadlock or overlap", () => {
    const state = makeTestTown(28, 303);
    // Single east-west cobblestone street with buildings on north side and open grass curb on south
    addRoadLine(state, 5, 12, 22, 12, "stone");
    addTestBuilding(state, "house", 6, 10, { tier: 1, residents: 8 });
    addTestBuilding(state, "house", 20, 10, { tier: 1, residents: 8 });
    addTestBuilding(state, "market", 12, 9);

    const sim = new ResidentSimulation();
    sim.update(state, 0, 11);
    const nav = sim.nav!;

    // Set up two oncoming walkers on the exact same straight road segment, plus a slower walker to overtake
    for (const a of sim.agents) {
      a.active = false;
      a.activity = "indoors";
    }

    const eastWalker = sim.agents[0]!;
    const westWalker = sim.agents[1]!;
    const slowWalker = sim.agents[2]!;

    const eastPath = Array.from({ length: 13 }, (_, i) => ({ x: 7 + i, y: 12 }));
    const westPath = [...eastPath].reverse();

    Object.assign(eastWalker, {
      active: true,
      activity: "walking",
      x: 8.0,
      z: 12.0,
      yaw: Math.PI / 2,
      targetYaw: Math.PI / 2,
      baseSpeed: 0.94,
      speed: 0.94,
      laneBias: 0.16,
      path: eastPath,
      pathIndex: 2,
      waypointX: 9.0,
      waypointZ: 12.16,
      pathNavVersion: nav.version,
      pauseCooldownSec: 99,
      timerSec: 0,
    });
    Object.assign(westWalker, {
      active: true,
      activity: "walking",
      x: 15.0,
      z: 12.0,
      yaw: -Math.PI / 2,
      targetYaw: -Math.PI / 2,
      baseSpeed: 0.9,
      speed: 0.9,
      laneBias: 0.16,
      path: westPath,
      pathIndex: 5,
      waypointX: 14.0,
      waypointZ: 11.84,
      pathNavVersion: nav.version,
      pauseCooldownSec: 99,
      timerSec: 0,
    });
    Object.assign(slowWalker, {
      active: true,
      activity: "walking",
      x: 10.2,
      z: 12.16,
      yaw: Math.PI / 2,
      targetYaw: Math.PI / 2,
      baseSpeed: 0.45,
      speed: 0.45,
      laneBias: 0.16,
      path: eastPath,
      pathIndex: 4,
      waypointX: 11.0,
      waypointZ: 12.16,
      pathNavVersion: nav.version,
      pauseCooldownSec: 99,
      timerSec: 0,
    });

    let minOncomingDist = Infinity;
    let minOvertakeDist = Infinity;
    let eastPassedSlow = false;
    let eastPassedWest = false;

    const dt = 1 / 30;
    for (let step = 1; step <= 450; step++) {
      sim.update(state, step * dt, 11);
      for (const a of [eastWalker, westWalker, slowWalker]) {
        expect(isPointOnWalkableSurface(sim.nav!, a.x, a.z)).toBe(true);
      }

      const dOncoming = Math.hypot(eastWalker.x - westWalker.x, eastWalker.z - westWalker.z);
      const dOvertake = Math.hypot(eastWalker.x - slowWalker.x, eastWalker.z - slowWalker.z);
      if (dOncoming < minOncomingDist) minOncomingDist = dOncoming;
      if (dOvertake < minOvertakeDist) minOvertakeDist = dOvertake;

      if (eastWalker.x > westWalker.x + 0.8) eastPassedWest = true;
      if (eastWalker.x > slowWalker.x + 0.8) eastPassedSlow = true;
    }

    expect(eastPassedWest).toBe(true);
    expect(eastPassedSlow).toBe(true);
    expect(minOncomingDist).toBeGreaterThanOrEqual(0.28);
    expect(minOvertakeDist).toBeGreaterThanOrEqual(0.27);
  });

  it("steers both walking and stationary pedestrians clear of moving carriers and stays grounded", () => {
    const state = makeTestTown(32, 404);
    addRoadLine(state, 5, 14, 26, 14, "stone");
    addTestBuilding(state, "house", 6, 11, { tier: 1, residents: 8 });
    addTestBuilding(state, "market", 14, 10);

    const cartPath = Array.from({ length: 22 }, (_, i) => ({ x: 5 + i, y: 14 }));
    const cart: Cart = {
      id: 77,
      role: "supply",
      homeBuildingId: 1,
      targetBuildingId: 2,
      good: "bread",
      amount: 2,
      state: "to_target",
      path: cartPath,
      pathIndex: 1,
      stepProgress: 0,
      x: 6.0,
      y: 14.0,
    };
    state.carts = [cart];
    state.tick = 40;

    const sim = new ResidentSimulation();
    sim.update(state, state.tick * (TICK_MS / 1000), 11);
    const nav = sim.nav!;

    for (const a of sim.agents) {
      a.active = false;
      a.activity = "indoors";
    }

    // 1) Oncoming walker dead-center on the cobblestone road
    const oncoming = sim.agents[0]!;
    Object.assign(oncoming, {
      active: true,
      activity: "walking",
      x: 15.0,
      z: 14.0,
      yaw: -Math.PI / 2,
      targetYaw: -Math.PI / 2,
      baseSpeed: 0.85,
      speed: 0.85,
      laneBias: 0.14,
      path: [...cartPath].reverse(),
      pathIndex: 12,
      waypointX: 14.0,
      waypointZ: 14.0,
      pathNavVersion: nav.version,
      pauseCooldownSec: 99,
      timerSec: 0,
    });

    // 2) Stationary resident pausing right on the road centerline ahead of the cart
    const stationary = sim.agents[1]!;
    Object.assign(stationary, {
      active: true,
      activity: "pausing",
      gesture: "browse",
      x: 11.5,
      z: 14.0,
      yaw: 0,
      targetYaw: 0,
      baseSpeed: 0.8,
      speed: 0,
      path: cartPath,
      pathIndex: 6,
      waypointX: 12.0,
      waypointZ: 14.0,
      pathNavVersion: nav.version,
      timerSec: 12,
      pauseCooldownSec: 99,
    });

    // Mirror ThreeIslandRenderer.syncCarriers interpolation to verify exact visual clearance
    let visualCartX = cart.x;
    let visualCartZ = cart.y;
    let segFromX = cart.x;
    let segToX = cart.x;
    let segElapsed = TICK_MS / 1000;

    const dt = 1 / 60;
    const startTime = state.tick * (TICK_MS / 1000);
    let oncomingCoreHits = 0;
    let stationaryCoreHits = 0;
    let oncomingMaxAside = 0;
    let stationaryMaxAside = 0;

    for (let frame = 1; frame <= 360; frame++) {
      const t = startTime + frame * dt;
      const targetTick = Math.floor(t / (TICK_MS / 1000));
      let tickMoved = false;
      while (state.tick < targetTick) {
        state.tick += 1;
        cart.stepProgress += 0.8; // CART_STEP_PAVED
        while (cart.stepProgress >= 1 && cart.pathIndex < cart.path.length - 1) {
          cart.stepProgress -= 1;
          cart.pathIndex += 1;
        }
        const pa = cart.path[cart.pathIndex]!;
        const pb = cart.path[cart.pathIndex + 1];
        const prevSimX = cart.x;
        if (pb) {
          cart.x = pa.x + (pb.x - pa.x) * cart.stepProgress;
          cart.y = pa.y + (pb.y - pa.y) * cart.stepProgress;
        }
        segFromX = prevSimX;
        segToX = cart.x;
        segElapsed = Math.min(dt, Math.max(0, t - state.tick * (TICK_MS / 1000)));
        tickMoved = true;
      }
      if (!tickMoved) {
        segElapsed = Math.min(TICK_MS / 1000, segElapsed + dt);
      }
      visualCartX = segFromX + (segToX - segFromX) * Math.min(1, segElapsed / (TICK_MS / 1000));
      visualCartZ = cart.y;

      sim.update(state, t, 11);

      for (const a of [oncoming, stationary]) {
        expect(isPointOnWalkableSurface(sim.nav!, a.x, a.z)).toBe(true);
        const along = a.x - visualCartX;
        const across = Math.abs(a.z - visualCartZ);
        // Cart + pusher physical footprint: along in [-0.54, +0.38], half-width ~0.24 (+ person radius ~0.12 -> 0.34)
        if (along >= -0.54 && along <= 0.38 && across < 0.34) {
          if (a === oncoming) oncomingCoreHits++;
          else stationaryCoreHits++;
        }
      }
      oncomingMaxAside = Math.max(oncomingMaxAside, Math.abs(oncoming.z - 14.0));
      stationaryMaxAside = Math.max(stationaryMaxAside, Math.abs(stationary.z - 14.0));
    }

    // Both pedestrians visibly step aside and never clip through the moving carrier or handcart
    expect(oncomingMaxAside).toBeGreaterThan(0.35);
    expect(stationaryMaxAside).toBeGreaterThan(0.35);
    expect(oncomingCoreHits).toBe(0);
    expect(stationaryCoreHits).toBe(0);
  });

  it("yields cleanly at a cart crossroads and stays off walls in a narrow building canyon", () => {
    const state = makeTestTown(28, 505);
    // East-west main road at y = 14 flanked by buildings on BOTH sides (1-tile canyon at x = 9..17)
    addRoadLine(state, 5, 14, 22, 14, "stone");
    // North-south crossing lane at x = 14
    addRoadLine(state, 14, 9, 14, 19, "stone");
    addTestBuilding(state, "house", 9, 12, { tier: 1, residents: 8 });
    addTestBuilding(state, "house", 11, 12, { tier: 1, residents: 8 });
    addTestBuilding(state, "house", 9, 15, { tier: 1, residents: 8 });
    addTestBuilding(state, "house", 11, 15, { tier: 1, residents: 8 });
    addTestBuilding(state, "house", 15, 12, { tier: 1, residents: 8 });
    addTestBuilding(state, "house", 15, 15, { tier: 1, residents: 8 });

    const cartPath = Array.from({ length: 17 }, (_, i) => ({ x: 6 + i, y: 14 }));
    const cart: Cart = {
      id: 88,
      role: "supply",
      homeBuildingId: 1,
      targetBuildingId: 2,
      good: "flour",
      amount: 2,
      state: "to_target",
      path: cartPath,
      pathIndex: 0,
      stepProgress: 0,
      x: 6.0,
      y: 14.0,
    };
    state.carts = [cart];
    state.tick = 40;

    const sim = new ResidentSimulation();
    const startTime = state.tick * (TICK_MS / 1000);
    sim.update(state, startTime, 11);
    const nav = sim.nav!;

    for (const a of sim.agents) {
      a.active = false;
      a.activity = "indoors";
    }

    // Walker 1: inside narrow 1-tile building canyon (y=14, x=10.5) walking west toward cart
    const canyonWalker = sim.agents[0]!;
    Object.assign(canyonWalker, {
      active: true,
      activity: "walking",
      x: 11.2,
      z: 14.0,
      yaw: -Math.PI / 2,
      targetYaw: -Math.PI / 2,
      baseSpeed: 0.84,
      speed: 0.84,
      laneBias: 0.16,
      path: [...cartPath].reverse(),
      pathIndex: 11,
      waypointX: 10.0,
      waypointZ: 13.84,
      pathNavVersion: nav.version,
      pauseCooldownSec: 99,
      timerSec: 0,
    });

    // Walker 2: crossing north-to-south at x = 14 right as the cart rolls east across x = 14
    const crosser = sim.agents[1]!;
    const crossPath = Array.from({ length: 11 }, (_, i) => ({ x: 14, y: 9 + i }));
    Object.assign(crosser, {
      active: true,
      activity: "walking",
      x: 14.0,
      z: 12.1,
      yaw: 0,
      targetYaw: 0,
      baseSpeed: 0.86,
      speed: 0.86,
      laneBias: 0.14,
      path: crossPath,
      pathIndex: 4,
      waypointX: 13.86,
      waypointZ: 13.0,
      pathNavVersion: nav.version,
      pauseCooldownSec: 99,
      timerSec: 0,
    });

    let visualCartX = cart.x;
    let segFromX = cart.x;
    let segToX = cart.x;
    let segElapsed = TICK_MS / 1000;
    const dt = 1 / 60;
    let canyonCurbClear = 0;
    let crosserCoreHits = 0;
    let crosserYielded = false;
    let prevCanyonYaw = canyonWalker.yaw;
    let prevYawDelta = 0;
    let yawFlipFlops = 0;

    for (let frame = 1; frame <= 420; frame++) {
      const t = startTime + frame * dt;
      const targetTick = Math.floor(t / (TICK_MS / 1000));
      let moved = false;
      while (state.tick < targetTick) {
        state.tick += 1;
        cart.stepProgress += 0.8;
        while (cart.stepProgress >= 1 && cart.pathIndex < cart.path.length - 1) {
          cart.stepProgress -= 1;
          cart.pathIndex += 1;
        }
        const pa = cart.path[cart.pathIndex]!;
        const pb = cart.path[cart.pathIndex + 1];
        const prevX = cart.x;
        if (pb) {
          cart.x = pa.x + (pb.x - pa.x) * cart.stepProgress;
          cart.y = pa.y + (pb.y - pa.y) * cart.stepProgress;
        }
        segFromX = prevX;
        segToX = cart.x;
        segElapsed = Math.min(dt, Math.max(0, t - state.tick * (TICK_MS / 1000)));
        moved = true;
      }
      if (!moved) segElapsed = Math.min(TICK_MS / 1000, segElapsed + dt);
      visualCartX = segFromX + (segToX - segFromX) * Math.min(1, segElapsed / (TICK_MS / 1000));

      sim.update(state, t, 11);

      expect(isPointOnWalkableSurface(sim.nav!, canyonWalker.x, canyonWalker.z)).toBe(true);
      expect(isPointOnWalkableSurface(sim.nav!, crosser.x, crosser.z)).toBe(true);

      // In narrow canyon, walker hugs the curb (~0.28) as cart passes alongside
      if (Math.abs(canyonWalker.x - visualCartX) < 0.4) {
        canyonCurbClear = Math.max(canyonCurbClear, Math.abs(canyonWalker.z - 14.0));
      }
      // Crosser yields instead of walking into the cart's core
      const cAlong = crosser.x - visualCartX;
      const cAcross = Math.abs(crosser.z - 14.0);
      if (cAlong >= -0.52 && cAlong <= 0.38 && cAcross < 0.34) {
        crosserCoreHits++;
      }
      if (Math.abs(visualCartX - 14.0) < 1.8 && crosser.z < 14.0 && crosser.speed < 0.45) {
        crosserYielded = true;
      }

      const yd = Math.atan2(Math.sin(canyonWalker.yaw - prevCanyonYaw), Math.cos(canyonWalker.yaw - prevCanyonYaw));
      if (Math.abs(yd) > 0.08 && Math.abs(prevYawDelta) > 0.08 && Math.sign(yd) !== Math.sign(prevYawDelta)) {
        yawFlipFlops++;
      }
      prevCanyonYaw = canyonWalker.yaw;
      prevYawDelta = yd;
    }

    expect(canyonCurbClear).toBeGreaterThanOrEqual(0.24);
    expect(crosserCoreHits).toBe(0);
    expect(crosserYielded).toBe(true);
    expect(yawFlipFlops).toBe(0);
    // Both walkers resume and finish crossing/passing after the cart clears (no freeze)
    expect(canyonWalker.x).toBeLessThan(9.5);
    expect(crosser.z).toBeGreaterThan(15.0);
  });

  it("keeps dense real-street towns with engine-driven carts clear, smooth, grounded, and synced with follow coordinates", () => {
    const mats = createPaintedMaterialBank();
    const state = makeBustlingVillage();

    // Add extra housing, workshops, and a Kontor with goods so stepSimulation spawns active multi-cart traffic
    addRoadLine(state, 6, 17, 24, 17, "stone");
    addTestBuilding(state, "kontor", 7, 24);
    addRoadLine(state, 9, 20, 9, 24, "stone");
    addTestBuilding(state, "woodcutter", 5, 19);
    addTestBuilding(state, "grain_farm", 25, 16);
    addTestBuilding(state, "windmill", 25, 19);
    addTestBuilding(state, "house", 18, 8, { tier: 2, residents: 16 });
    addTestBuilding(state, "house", 6, 13, { tier: 2, residents: 14 });
    addTestBuilding(state, "house", 14, 18, { tier: 2, residents: 14 });

    // Prime buffers so carriers immediately roll between workshops, market, kontor, and houses
    state.goods.wood = 24;
    state.goods.fish = 24;
    state.goods.bread = 16;
    state.goods.cloth = 12;
    for (const b of state.buildings) {
      if (b.type === "woodcutter" || b.type === "grain_farm" || b.type === "bakery" || b.type === "weaver") {
        b.outputBuffer = 4;
      }
    }

    const crowd = createResidents(mats);
    const shadows = getPool(crowd.group, "residents-shadows");
    const sampleHeight = (x: number, z: number) => 0.56 + Math.sin(x * 0.15) * 0.03 + Math.cos(z * 0.15) * 0.02;

    // Track visual cart interpolation matching ThreeIslandRenderer.syncCarriers
    const cartVis = new Map<
      number,
      { simX: number; simZ: number; fromX: number; fromZ: number; toX: number; toZ: number; x: number; z: number; dirX: number; dirZ: number; elapsed: number }
    >();

    const dt = 1 / 20;
    const startTick = state.tick;
    const startTime = startTick * (TICK_MS / 1000);
    let sawActiveCarts = 0;
    let totalPedPairs = 0;
    let severePedOverlaps = 0;
    let totalCartChecks = 0;
    let cartCorePenetrations = 0;
    let maxStepSpeed = 0;
    const prevCoords = new Map<number, { x: number; z: number }>();
    const distWalked = new Float64Array(MAX_RESIDENTS);

    // Simulate 35 seconds of live town simulation + pedestrian crowd updates
    for (let step = 0; step <= 700; step++) {
      const timeSec = startTime + step * dt;
      const targetTick = Math.floor(timeSec / (TICK_MS / 1000));
      while (state.tick < targetTick) {
        stepSimulation(state);
      }

      // Sync visual cart tracker matching ThreeIslandRenderer
      const activeCartIds = new Set<number>();
      for (const c of state.carts) {
        activeCartIds.add(c.id);
        let v = cartVis.get(c.id);
        if (!v) {
          const p0 = c.path[c.pathIndex];
          const p1 = c.path[c.pathIndex + 1];
          const ddx = p0 && p1 ? p1.x - p0.x : 0;
          const ddz = p0 && p1 ? p1.y - p0.y : 1;
          const dl = Math.hypot(ddx, ddz) || 1;
          v = {
            simX: c.x,
            simZ: c.y,
            fromX: c.x,
            fromZ: c.y,
            toX: c.x,
            toZ: c.y,
            x: c.x,
            z: c.y,
            dirX: ddx / dl,
            dirZ: ddz / dl,
            elapsed: TICK_MS / 1000,
          };
          cartVis.set(c.id, v);
        } else {
          const changed = Math.abs(c.x - v.simX) > 1e-4 || Math.abs(c.y - v.simZ) > 1e-4;
          if (changed) {
            const dx = c.x - v.simX;
            const dz = c.y - v.simZ;
            const l = Math.hypot(dx, dz);
            if (l > 0.002) {
              v.dirX = dx / l;
              v.dirZ = dz / l;
            }
            v.fromX = v.simX;
            v.fromZ = v.simZ;
            v.toX = c.x;
            v.toZ = c.y;
            v.simX = c.x;
            v.simZ = c.y;
            v.elapsed = Math.min(dt, Math.max(0, timeSec - state.tick * (TICK_MS / 1000)));
          } else {
            v.elapsed = Math.min(TICK_MS / 1000, v.elapsed + dt);
          }
          const u = Math.min(1, v.elapsed / (TICK_MS / 1000));
          v.x = v.fromX + (v.toX - v.fromX) * u;
          v.z = v.fromZ + (v.toZ - v.fromZ) * u;
        }
      }
      for (const id of cartVis.keys()) {
        if (!activeCartIds.has(id)) cartVis.delete(id);
      }
      if (state.carts.length > 0) sawActiveCarts = Math.max(sawActiveCarts, state.carts.length);

      crowd.update(state, timeSec, sampleHeight, 11.0);

      // Verify visible follow-subject coordinates match rendered instanced meshes exactly
      const visibleAgents = crowd.agents.filter((a) => a.active && a.activity !== "indoors");
      const shadowPositions = extractPositions(shadows);
      expect(shadowPositions.length).toBe(visibleAgents.length);

      for (let i = 0; i < visibleAgents.length; i++) {
        const a = visibleAgents[i]!;
        const sp = shadowPositions[i]!;
        expect(sp.x).toBeCloseTo(a.x, 5);
        expect(sp.z).toBeCloseTo(a.z, 5);
        expect(sp.y).toBeCloseTo(sampleHeight(a.x, a.z), 4);

        const tile = getTile(state, Math.round(a.x), Math.round(a.z));
        expect(tile).toBeDefined();
        expect(isLandTile(tile)).toBe(true);
        if (tile!.buildingId !== null) {
          expect(buildingById(state, tile!.buildingId)?.type).toBe("road");
        }

        const prev = prevCoords.get(a.slot);
        if (prev && step > 0) {
          const moved = Math.hypot(a.x - prev.x, a.z - prev.z);
          distWalked[a.slot]! += moved;
          const speed = moved / dt;
          if (speed > maxStepSpeed) maxStepSpeed = speed;
        }
        prevCoords.set(a.slot, { x: a.x, z: a.z });
      }

      // Skip initial 0.5s settling window for steady-state overlap & cart metrics
      if (step >= 10) {
        for (let i = 0; i < visibleAgents.length; i++) {
          const a = visibleAgents[i]!;
          for (let j = i + 1; j < visibleAgents.length; j++) {
            const b = visibleAgents[j]!;
            const d = Math.hypot(a.x - b.x, a.z - b.z);
            totalPedPairs++;
            if (d < 0.22) severePedOverlaps++;
          }
          for (const cv of cartVis.values()) {
            const relX = a.x - cv.x;
            const relZ = a.z - cv.z;
            if (Math.abs(relX) > 1.0 || Math.abs(relZ) > 1.0) continue;
            const along = relX * cv.dirX + relZ * cv.dirZ;
            const across = Math.abs(relX * -cv.dirZ + relZ * cv.dirX);
            if (along >= -0.50 && along <= 0.36) {
              totalCartChecks++;
              // Strict core penetration check (narrow 1-tile canyons still clear to +/-0.28)
              if (across < 0.22) cartCorePenetrations++;
            }
          }
        }
      }
    }

    expect(sawActiveCarts).toBeGreaterThanOrEqual(2);
    expect(totalPedPairs).toBeGreaterThan(5000);
    // Virtually zero severe pedestrian overlaps across 35 seconds of busy town traffic
    expect(severePedOverlaps / totalPedPairs).toBeLessThan(0.002);
    // Pedestrians stay clear of carrier/cart cores
    if (totalCartChecks > 0) {
      expect(cartCorePenetrations / totalCartChecks).toBeLessThan(0.05);
    }
    // Bounded, calm movement speeds (no teleporting/jitter spikes)
    expect(maxStepSpeed).toBeLessThan(2.5);

    // No frozen queues: vast majority of townspeople steadily complete walks
    const activeNow = crowd.agents.filter((a) => a.active && a.activity !== "indoors");
    const progressed = activeNow.filter((a) => distWalked[a.slot]! > 4.0).length;
    expect(progressed / activeNow.length).toBeGreaterThan(0.75);

    crowd.dispose();
    disposePaintedMaterialBank(mats);
  });

  it("does not send more walkers home when a dusk frame is repeated during pause", () => {
    const town = makeBustlingVillage();
    const sim = new ResidentSimulation();
    sim.update(town, 0, 17);
    sim.update(town, 0.25, 18.5);
    const paused = JSON.stringify(sim.agents);
    for (let i = 0; i < 10; i++) sim.update(town, 0.25, 18.5);
    expect(JSON.stringify(sim.agents) === paused).toBe(true);
    const destinations = sim.agents.map(a => a.destBuildingId);
    town.buildings.find(b => b.type === "road" && b.roadKind === "dirt")!.roadKind = "stone";
    sim.update(town, 0.25, 18.5);
    expect(sim.agents.map(a => a.destBuildingId)).toEqual(destinations);
  });

  it("preserves determinism, pause freeze, 1x/2x/3x speed stability, and clean world reset with active carts", () => {
    const stateA = makeBustlingVillage();
    const stateB = makeBustlingVillage();

    const makeCart = (): Cart => ({
      id: 9,
      role: "collect",
      homeBuildingId: 1,
      targetBuildingId: 2,
      good: "wood",
      amount: 2,
      state: "to_home",
      path: Array.from({ length: 16 }, (_, i) => ({ x: 8 + i, y: 11 })),
      pathIndex: 1,
      stepProgress: 0,
      x: 9,
      y: 11,
    });
    stateA.carts = [makeCart()];
    stateB.carts = [makeCart()];

    const rngBefore = stateA.rngState;
    const simA = new ResidentSimulation();
    const simB = new ResidentSimulation();

    // Exercise 1x, 2x, 3x speeds plus pause ticks
    const stepDts = [0, 1 / 60, 1 / 60, 2 / 60, 3 / 60, 0, 0, 3 / 60, 2 / 60, 1 / 60];
    let t = stateA.tick * (TICK_MS / 1000);
    for (let rep = 0; rep < 12; rep++) {
      for (const dt of stepDts) {
        t += dt;
        const nextTick = Math.floor(t / (TICK_MS / 1000));
        while (stateA.tick < nextTick) {
          stateA.tick++;
          stateB.tick++;
          for (const st of [stateA, stateB]) {
            const c = st.carts[0]!;
            c.x = Math.min(22, c.x + 0.8);
          }
        }
        const beforePause =
          dt === 0 ? simA.agents.map((a) => ({ x: a.x, z: a.z, yaw: a.yaw, speed: a.speed })) : null;
        simA.update(stateA, t, 11);
        simB.update(stateB, t, 11);
        if (beforePause && rep > 0) {
          // Pause freezes every single coordinate, yaw, and speed cleanly
          expect(simA.agents.map((a) => ({ x: a.x, z: a.z, yaw: a.yaw, speed: a.speed }))).toEqual(beforePause);
        }
      }
    }

    // Never mutates engine RNG
    expect(stateA.rngState).toBe(rngBefore);

    // Bit-for-bit identical between independent instances
    expect(simA.agents.map((a) => [a.active, a.activity, a.x, a.z, a.yaw, a.speed])).toEqual(
      simB.agents.map((a) => [a.active, a.activity, a.x, a.z, a.yaw, a.speed]),
    );

    // World reset (e.g. loading a fresh island) matches a brand-new simulation bit-for-bit
    const freshState = makeBustlingVillage();
    freshState.carts = [makeCart()];
    const freshSim = new ResidentSimulation();
    const resetTime = freshState.tick * (TICK_MS / 1000);
    simA.update(freshState, resetTime, 11);
    freshSim.update(freshState, resetTime, 11);
    simA.update(freshState, resetTime + 0.5, 11);
    freshSim.update(freshState, resetTime + 0.5, 11);

    expect(simA.agents.map((a) => [a.active, a.activity, a.x, a.z, a.yaw, a.speed])).toEqual(
      freshSim.agents.map((a) => [a.active, a.activity, a.x, a.z, a.yaw, a.speed]),
    );
  });
});

describe("commuters on the streets", () => {
  it("swing round a corner within a few frames and face their way when they come into view", () => {
    const street = new StreetLife();
    const state = makeTestTown();
    const east = Float32Array.of(0, 5, 5, 6, 5);
    const south = Float32Array.of(0, 6, 5, 6, 6);
    const yaw = (walkers: Float32Array, time: number) =>
      street.update(state, { walkers, fraction: 0, cartFraction: 0, carts: [] }, time, 12, [])[MAX_RESIDENTS]!.yaw;
    expect(yaw(east, 1)).toBeCloseTo(Math.PI / 2);
    let last = Math.PI / 2;
    for (let frame = 1; frame <= 30; frame++) {
      const now = yaw(south, 1 + frame / 60);
      expect(now).toBeLessThan(last);
      expect(last - now).toBeLessThan(0.3);
      last = now;
    }
    expect(last).toBeCloseTo(0, 1);
    expect(yaw(east, 9)).toBeCloseTo(Math.PI / 2);
  });

  it("step out of a door and in through one instead of blinking on and off", () => {
    const street = new StreetLife();
    const state = makeTestTown();
    const one = Float32Array.of(0, 5, 5, 6, 5);
    const both = Float32Array.of(0, 6, 5, 7, 5, 1, 9, 9, 9, 10);
    const sizes = (walkers: Float32Array, time: number) =>
      street.update(state, { walkers, fraction: 1, cartFraction: 0, carts: [] }, time, 12, [])
        .slice(MAX_RESIDENTS).map((a) => [a.slot - MAX_RESIDENTS, a.appearance.heightScale] as const);
    const [[, full]] = sizes(one, 1) as [readonly [number, number]];
    expect(full).toBeGreaterThan(0.9);
    const heights: number[] = [];
    for (let i = 1; i <= 20; i++) heights.push(sizes(both, 1 + i / 60).find(([id]) => id === 1)![1]);
    expect(heights[0]).toBeLessThan(0.05);
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
    expect(heights.at(-1)).toBeGreaterThan(0.9);
    const leaving: number[] = [];
    for (let i = 21; i <= 45; i++) leaving.push(sizes(one, 1 + i / 60).find(([id]) => id === 1)?.[1] ?? 0);
    expect(leaving[0]).toBeGreaterThan(0.9);
    expect(leaving).toEqual([...leaving].sort((a, b) => b - a));
    expect(leaving.at(-1)).toBe(0);
    // Coming back to the view after a while shows everyone at once.
    expect(sizes(both, 30).every(([, height]) => height > 0.9)).toBe(true);
  });
});
