import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { houseFacing, moveHouse, previewHouseMove, rotateHouse } from "../engine/housing.ts";
import { generateIsland } from "../engine/mapgen.ts";
import { buildingCenter, getTile } from "../engine/pathfinding.ts";
import { buildRoad, planRoad } from "../engine/roads.ts";
import {
  canPlaceBuilding,
  createInitialState,
  getKontor,
  placeBuilding,
} from "../engine/simulation.ts";
import type { Building, Facing, GameState } from "../engine/types.ts";
import { buildBuilding3D, facingToYaw } from "./threeModels.ts";
import {
  buildRoadNetwork,
  roadDistricts,
  roadSurfaceLift,
  createRoadMaterials,
  disposeRoadMaterials,
} from "./threeRoads.ts";
import { LAND_ELEVATION, OCEAN_OUTER_RADIUS } from "./threeTerrain.ts";
import { createPaintedMaterialBank, disposePaintedMaterialBank } from "./threeTextures.ts";

vi.mock("three", async (importOriginal) => {
  const actual = await importOriginal<typeof import("three")>();
  class MockWebGLRenderer {
    public shadowMap = { enabled: false, type: 0 };
    public toneMapping = 0;
    public toneMappingExposure = 1;
    public setPixelRatio(): void {}
    public setSize(): void {}
    public render(): void {}
    public dispose(): void {}
  }
  return { ...actual, WebGLRenderer: MockWebGLRenderer };
});

import { type Camera3D, type RenderOverlayState, ThreeIslandRenderer } from "./threeRenderer.ts";

const DUMMY_CANVAS = {} as HTMLCanvasElement;

function makeCam(targetX: number, targetZ: number, distance = 18): Camera3D {
  return { targetX, targetZ, distance, yaw: Math.PI * 0.25, pitchOffset: 0 };
}

function emptyOverlay(): RenderOverlayState {
  return { selectedTool: null, previewPos: null, selectedBuildingId: null };
}

/** Finds an open 2x2 land plot with clear land perimeter on all 4 sides within territory. */
function findClearHousePlotWithPerimeter(state: GameState): { x: number; y: number } {
  const kontor = getKontor(state)!;
  for (let dy = -12; dy <= -3; dy++) {
    for (let dx = -10; dx <= 10; dx++) {
      const x = kontor.x + dx;
      const y = kontor.y + dy;
      if (!canPlaceBuilding(state, "house", x, y).ok) continue;
      // Ensure 1-tile ring around the 2x2 plot is empty land inside territory so roads can be placed on any side
      let ringClear = true;
      for (let ry = -1; ry <= 2 && ringClear; ry++) {
        for (let rx = -1; rx <= 2; rx++) {
          if (rx >= 0 && rx < 2 && ry >= 0 && ry < 2) continue;
          const t = getTile(state, x + rx, y + ry);
          if (!t || (t.terrain !== "grass" && t.terrain !== "sand" && t.terrain !== "forest") || t.buildingId !== null) {
            ringClear = false;
            break;
          }
          if (!canPlaceBuilding(state, "road", x + rx, y + ry).ok) {
            ringClear = false;
            break;
          }
        }
      }
      if (ringClear) return { x, y };
    }
  }
  throw new Error("Could not find clear house plot with perimeter");
}

function doorWorldDirection(root: THREE.Object3D): THREE.Vector3 {
  root.updateMatrixWorld(true);
  const door = root.getObjectByName("house-door");
  expect(door, "house-door marker must exist").toBeDefined();
  return new THREE.Vector3(0, 0, 1).transformDirection(door!.matrixWorld).normalize();
}

function expectedFacingDir(facing: Facing): [number, number, number] {
  switch (facing) {
    case 0:
      return [0, 0, 1]; // south / +z
    case 1:
      return [1, 0, 0]; // east / +x
    case 2:
      return [0, 0, -1]; // north / -z
    case 3:
      return [-1, 0, 0]; // west / -x
  }
}

function countSubtreeTriangles(root: THREE.Object3D): number {
  let tris = 0;
  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    const geo = m.geometry;
    tris += geo.index ? geo.index.count / 3 : (geo.attributes.position?.count ?? 0) / 3;
  });
  return Math.round(tris);
}

function createSizedIslandState(seed: number, size: number): GameState {
  const base = createInitialState(seed);
  const island = generateIsland(seed, size);
  base.mapWidth = island.width;
  base.mapHeight = island.height;
  base.tiles = island.tiles;
  base.buildings = [];
  base.carts = [];
  base.nextBuildingId = 1;

  // Place Kontor cleanly at generated harbor spot
  const kontor: Building = {
    id: base.nextBuildingId++,
    type: "kontor",
    x: island.kontorPos.x,
    y: island.kontorPos.y,
    buildProgress: 100,
    inputBuffer: 0,
    outputBuffer: 0,
    productionProgress: 0,
    efficiency: 1,
    tier: 1,
    residents: 0,
    satisfaction: 100,
    upgradeProgress: 0,
    onFire: false,
    fireTicks: 0,
    sick: false,
    sickTicks: 0,
    paused: false,
  };
  base.buildings.push(kontor);
  for (let dy = 0; dy < 3; dy++) {
    for (let dx = 0; dx < 3; dx++) {
      const t = getTile(base, kontor.x + dx, kontor.y + dy);
      if (t) t.buildingId = kontor.id;
    }
  }
  base.gold = 5000;
  base.goods.wood = 200;
  base.goods.tools = 80;
  for (const pos of island.starterRoadPositions) {
    placeBuilding(base, "road", pos.x, pos.y);
  }
  return base;
}

it("points the sign away from the building and keeps it readable across camera angles and zoom", () => {
  const renderer = new ThreeIslandRenderer(DUMMY_CANVAS);
  const state = createInitialState();
  const quay = getKontor(state)!;
  const center = buildingCenter(quay);
  const { scene, camera } = renderer as unknown as { scene: THREE.Scene; camera: THREE.PerspectiveCamera };
  renderer.resize(1180, 820);
  for (const facing of [0, 1, 2, 3] as const) {
    quay.facing = facing;
    for (const distance of [8, 24, 40]) {
      const cam = { ...makeCam(center.x, center.y, distance), yaw: distance * 0.3 };
      renderer.render(state, cam, { ...emptyOverlay(), selectedBuildingId: quay.id }, 0);
      const marker = scene.getObjectByName("building-facing")!;
      const sign = marker.children[0]!;
      const project = (v: THREE.Vector3) => {
        v.project(camera);
        return new THREE.Vector2(v.x * 590, v.y * 410);
      };
      const from = project(marker.position.clone());
      const at = project(sign.localToWorld(new THREE.Vector3()));
      const top = project(sign.localToWorld(new THREE.Vector3(0, 1, 0)));
      expect(top.distanceTo(at)).toBeCloseTo(17);
      expect(top.sub(at).normalize().dot(at.sub(from).normalize())).toBeCloseTo(1);
      for (const part of sign.children) expect((part as THREE.Mesh<THREE.BufferGeometry, THREE.Material>).material.depthTest).toBe(false);
    }
  }
  renderer.dispose();
});

it("keeps the direction marker clear of the inspector without changing a clear view", () => {
  const renderer = new ThreeIslandRenderer(DUMMY_CANVAS);
  const pos = { x: 23, y: 23 };
  const cam = makeCam(24, 24, 11);
  renderer.resize(1180, 820);
  const side = { left: 735, right: 1105, top: 295 };
  const target = renderer.frameFacing(pos, 3, cam, 1180, 820, side, true)!;
  expect(target).toBeTruthy();
  const adjusted = { ...cam, targetX: target.x, targetZ: target.y };
  expect(renderer.frameFacing(pos, 3, adjusted, 1180, 820, side, true)).toBeNull();
  expect(renderer.frameFacing(pos, 3, { ...cam, distance: 25 }, 1180, 820, side, true)).toBeNull();
  renderer.resize(390, 844);
  const bottom = { left: 5, right: 385, top: 506 };
  const raised = renderer.frameFacing(pos, 3, cam, 390, 844, bottom, false)!;
  expect(raised.x).toBeGreaterThan(cam.targetX);
  expect(raised.y).toBeGreaterThan(cam.targetZ);
  renderer.dispose();
});

it.each(["chapel", "windmill", "observatory"] as const)(
  "keeps the %s and its direction marker aligned through preview, construction and later turns",
  (type) => {
    const state = createInitialState();
    const pos = findClearHousePlotWithPerimeter(state);
    const renderer = new ThreeIslandRenderer(DUMMY_CANVAS);
    const { scene, buildingGroup } = renderer as unknown as { scene: THREE.Scene; buildingGroup: THREE.Group };
    const cam = makeCam(pos.x, pos.y);
    const arrow = () => scene.getObjectByName("building-facing")!;
    renderer.render(state, cam, { ...emptyOverlay(), selectedTool: type, previewPos: pos, facing: 1 }, 0);
    const ghost = scene.getObjectByName("placement-ghost-valid") ?? scene.getObjectByName("placement-ghost-invalid");
    expect(ghost!.rotation.y).toBeCloseTo(facingToYaw(1));
    expect(arrow().rotation.y).toBeCloseTo(facingToYaw(1));

    const site: Building = { ...getKontor(state)!, ...pos, type, id: state.nextBuildingId++, buildProgress: 10, facing: 1 };
    state.buildings.push(site);
    const selected = { ...emptyOverlay(), selectedBuildingId: site.id };
    for (const progress of [10, 100]) {
      site.buildProgress = progress;
      for (const facing of [1, 2, 3, 0] as const) {
        site.facing = facing;
        renderer.render(state, cam, selected, 0);
        const root = buildingGroup.children.find((b) => b.userData.buildingId === site.id)!;
        expect(root.rotation.y).toBeCloseTo(facingToYaw(facing));
        expect(arrow().rotation.y).toBeCloseTo(facingToYaw(facing));
      }
    }
    renderer.dispose();
  },
);

describe("Dirt roads vs dressed stone streets (threeRoads & ThreeIslandRenderer)", () => {
  it("updates curb joins across district boundaries without invalidating distant streets", () => {
    const state = createInitialState(1492);
    state.buildings = [15, 16, 34].map((x, id) => ({
      ...getKontor(state)!, id, x, y: 7, type: "road", roadKind: "stone",
    }));
    for (const road of state.buildings) getTile(state, road.x, road.y)!.buildingId = road.id;
    const signatures = () => Array.from(roadDistricts(state).districts.values(), d => d.signature);
    const before = signatures();
    const mats = createRoadMaterials();
    const height = (_x: number, _y: number, lift: number) => LAND_ELEVATION + lift;
    const original = buildRoadNetwork(state, state.buildings, height, mats);
    state.buildings[1]!.roadKind = "dirt";
    const after = signatures();
    expect(after[0]).not.toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
    expect(after[2]).toBe(before[2]);
    const tile = getTile(state, 16, 8)!;
    tile.buildingId = tile.buildingId === null ? 42 : null;
    expect(signatures()[0]).not.toBe(after[0]);

    // The remaining original streets and both replacements must draw
    // the same indices as a complete rebuild, including cross-border joins.
    const { districts, roads } = roadDistricts(state);
    const edited = [original];
    for (const [key, district] of districts) {
      if (district.members[0]!.x === 34) continue;
      original.retireDistrict!(key);
      edited.push(buildRoadNetwork(state, district.members, height, mats, roads));
    }
    const rebuilt = buildRoadNetwork(state, state.buildings, height, mats);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().makeScale(0.01, 0.01, 0.01));
    const drawn = (networks: typeof edited) => {
      const counts: Record<string, number> = {};
      for (const net of networks) {
        net.cullToFrusta!(frustum, frustum);
        for (const mesh of net.group.children as THREE.Mesh[]) {
          counts[mesh.name] = (counts[mesh.name] ?? 0) + mesh.geometry.drawRange.count;
          mesh.geometry.dispose();
        }
      }
      return counts;
    };
    expect(drawn(edited)).toEqual(drawn([rebuilt]));
    disposeRoadMaterials(mats);
  });

  it("batches dirt roads with wheel ruts and stone streets with curbstones into <= 4 meshes and invalidates on roadKind change", () => {
    const state = createInitialState(1492);
    state.gold = 5000;
    const roadMats = createRoadMaterials();
    const flatHeight = (_x: number, _z: number, lift: number) => LAND_ELEVATION + lift;

    // Build a mixed network: dirt crossroads + stone T-junction meeting dirt + 2x2 stone plaza
    const kontor = getKontor(state)!;
    const placed: Building[] = [];
    const addRoad = (x: number, y: number, kind?: "dirt" | "stone"): void => {
      const res = placeBuilding(state, "road", x, y);
      if (res.ok) {
        if (kind) res.building.roadKind = kind;
        placed.push(res.building);
      }
    };
    const bx = kontor.x - 2;
    const by = kontor.y - 5;
    // Dirt 4-way cross
    addRoad(bx, by);
    addRoad(bx + 1, by, "dirt");
    addRoad(bx - 1, by);
    addRoad(bx, by - 1);
    addRoad(bx, by + 1);
    // Stone street extending east from dirt cross + 2x2 stone plaza
    addRoad(bx + 2, by, "stone");
    addRoad(bx + 3, by, "stone");
    addRoad(bx + 2, by - 1, "stone");
    addRoad(bx + 3, by - 1, "stone");

    const roads = state.buildings.filter((b) => b.type === "road");
    const net = buildRoadNetwork(state, roads, flatHeight, roadMats);

    expect(net.dirtCount).toBeGreaterThanOrEqual(4);
    expect(net.stoneCount).toBe(4);
    expect(net.group.children.length).toBeLessThanOrEqual(4);

    const dirtMesh = net.group.getObjectByName("dirt-roads") as THREE.Mesh | undefined;
    const rutsMesh = net.group.getObjectByName("dirt-road-ruts") as THREE.Mesh | undefined;
    const stoneMesh = net.group.getObjectByName("stone-streets") as THREE.Mesh | undefined;
    const curbMesh = net.group.getObjectByName("stone-street-curbs") as THREE.Mesh | undefined;

    expect(dirtMesh).toBeDefined();
    expect(rutsMesh).toBeDefined();
    expect(stoneMesh).toBeDefined();
    expect(curbMesh).toBeDefined();

    // Verify finite positions/normals/UVs/colors and distinct elevation/material roughness
    for (const m of [dirtMesh!, rutsMesh!, stoneMesh!, curbMesh!]) {
      const pos = m.geometry.getAttribute("position") as THREE.BufferAttribute;
      const norm = m.geometry.getAttribute("normal") as THREE.BufferAttribute;
      const col = m.geometry.getAttribute("color") as THREE.BufferAttribute;
      expect(pos.count).toBeGreaterThan(0);
      expect(norm.count).toBe(pos.count);
      expect(col.count).toBe(pos.count);
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        expect(Number.isFinite(pos.getY(i))).toBe(true);
        expect(Number.isFinite(pos.getZ(i))).toBe(true);
      }
    }

    // Dirt is warmer & rougher than dressed stone
    expect(roadMats.dirtSurface.roughness).toBeGreaterThan(roadMats.stoneSurface.roughness);
    const dirtBox = new THREE.Box3().setFromObject(dirtMesh!);
    const stoneBox = new THREE.Box3().setFromObject(stoneMesh!);
    const curbBox = new THREE.Box3().setFromObject(curbMesh!);
    expect(stoneBox.max.y).toBeGreaterThan(dirtBox.max.y);
    expect(curbBox.max.y).toBeGreaterThan(stoneBox.max.y);

    // Renderer cache MUST invalidate when a dirt road tile is upgraded to stone in place
    const renderer = new ThreeIslandRenderer(DUMMY_CANVAS);
    const cam = makeCam(kontor.x, kontor.y - 3);
    const scene = (renderer as unknown as { scene: THREE.Scene }).scene;

    // Start with all roads dirt
    for (const r of roads) delete r.roadKind;
    renderer.render(state, cam, emptyOverlay(), 100);
    expect(scene.getObjectByName("dirt-roads")).toBeDefined();
    expect(scene.getObjectByName("dirt-road-ruts")).toBeDefined();
    expect(scene.getObjectByName("stone-streets")).toBeUndefined();
    expect(scene.getObjectByName("stone-street-curbs")).toBeUndefined();

    // Upgrade one road tile in place (same building count, same coordinates!)
    const targetRoad = roads[0]!;
    targetRoad.roadKind = "stone";
    renderer.render(state, cam, emptyOverlay(), 200);
    expect(scene.getObjectByName("stone-streets")).toBeDefined();
    expect(scene.getObjectByName("stone-street-curbs")).toBeDefined();

    // Road plan preview with stone upgrades renders upgrade cap markers
    const dirtTarget = roads[1]!;
    const plan = planRoad(state, { x: dirtTarget.x, y: dirtTarget.y }, { x: dirtTarget.x, y: dirtTarget.y }, "stone");
    expect(plan.upgrades.length).toBeGreaterThan(0);
    renderer.render(
      state,
      cam,
      {
        selectedTool: "road",
        roadKind: "stone",
        roadPlan: plan,
        previewPos: { x: dirtTarget.x, y: dirtTarget.y },
        selectedBuildingId: null,
      },
      300,
    );
    const upgradeCaps = scene.getObjectByName("planned-road-upgrades") as THREE.InstancedMesh | undefined;
    expect(upgradeCaps).toBeDefined();
    expect(upgradeCaps!.count).toBe(plan.upgrades.length);

    // Execute buildRoad upgrade and confirm renderer updates immediately
    expect(buildRoad(state, plan)).toBe(true);
    renderer.render(state, cam, emptyOverlay(), 400);
    expect(scene.getObjectByName("stone-streets")).toBeDefined();

    renderer.dispose();
    disposeRoadMaterials(roadMats);
  });

  it("matches roadSurfaceLift to the generated road and footway mesh profiles", () => {
    // Straight N-S stone road with footways: centerline crown, curb bevel, sidewalk plateau
    expect(roadSurfaceLift(0, 0, "stone", true, false, true, false, true)).toBeCloseTo(0.058, 4);
    expect(roadSurfaceLift(0.36, 0, "stone", true, false, true, false, true)).toBeCloseTo(0.072, 4);
    const bevel = roadSurfaceLift(0.280, 0, "stone", true, false, true, false, true);
    expect(bevel).toBeGreaterThan(0.055);
    expect(bevel).toBeLessThan(0.072);
    // 4-way junction crossing stepping stones (lift 0.061) & convex corner flag (lift 0.072)
    expect(roadSurfaceLift(0, 0.37, "stone", true, true, true, true, true)).toBeCloseTo(0.061, 4);
    expect(roadSurfaceLift(0.37, 0.37, "stone", true, true, true, true, true)).toBeCloseTo(0.072, 4);
    // Dirt road crown without footways
    expect(roadSurfaceLift(0, 0, "dirt", true, false, true, false, false)).toBeCloseTo(0.045, 4);
  });
});

describe("House auto-facing, door orientation, instant updates, and deterministic variants", () => {
  it("orients the actual front door along 0=south/+z, 1=east/+x, 2=north/-z, 3=west/-x for all 3 tiers", () => {
    const mats = createPaintedMaterialBank();
    for (const tier of [1, 2, 3] as const) {
      for (const facing of [0, 1, 2, 3] as const) {
        const model = buildBuilding3D("house", tier, mats, 4);
        model.group.rotation.y = facingToYaw(facing);
        const dir = doorWorldDirection(model.group);
        const [ex, ey, ez] = expectedFacingDir(facing);
        expect(dir.x).toBeCloseTo(ex, 4);
        expect(dir.y).toBeCloseTo(ey, 4);
        expect(dir.z).toBeCloseTo(ez, 4);

        // Door must also sit on the corresponding facade side relative to house center
        const door = model.group.getObjectByName("house-door")!;
        const doorPos = door.getWorldPosition(new THREE.Vector3());
        if (facing === 0) expect(doorPos.z).toBeGreaterThan(0.4);
        if (facing === 1) expect(doorPos.x).toBeGreaterThan(0.4);
        if (facing === 2) expect(doorPos.z).toBeLessThan(-0.4);
        if (facing === 3) expect(doorPos.x).toBeLessThan(-0.4);
      }
    }
    disposePaintedMaterialBank(mats);
  });

  it("auto-faces completed houses toward streets and updates instantly on rotation and road changes", () => {
    const renderer = new ThreeIslandRenderer(DUMMY_CANVAS);
    const state = createInitialState(1492);
    state.gold = 5000;
    state.goods.wood = 200;
    state.goods.tools = 50;

    const plot = findClearHousePlotWithPerimeter(state);
    const placed = placeBuilding(state, "house", plot.x, plot.y);
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const house = placed.building;
    house.buildProgress = 100;

    // Build a dirt road on the EAST side (x + 2, y) -> house should auto-face 1 (east / +x)
    const eastRoadRes = placeBuilding(state, "road", plot.x + 2, plot.y);
    expect(eastRoadRes.ok).toBe(true);
    expect(houseFacing(state, house)).toBe(1);

    const cam = makeCam(plot.x + 0.5, plot.y + 0.5);
    renderer.render(state, cam, emptyOverlay(), 100);

    const buildingGroup = (renderer as unknown as { buildingGroup: THREE.Group }).buildingGroup;
    const getHouseGroup = () => buildingGroup.children.find((c) => c.userData.buildingId === house.id)!;

    let houseGroup = getHouseGroup();
    expect(houseGroup).toBeDefined();
    let dir = doorWorldDirection(houseGroup);
    expect(dir.x).toBeCloseTo(1, 4);
    expect(dir.z).toBeCloseTo(0, 4);

    // Instant update when a STONE road is built on the NORTH side (x, y - 1) -> stone beats dirt -> facing 2 (north / -z)
    const northRoadRes = placeBuilding(state, "road", plot.x, plot.y - 1);
    expect(northRoadRes.ok).toBe(true);
    if (northRoadRes.ok) northRoadRes.building.roadKind = "stone";
    expect(houseFacing(state, house)).toBe(2);

    renderer.render(state, cam, emptyOverlay(), 200);
    houseGroup = getHouseGroup();
    dir = doorWorldDirection(houseGroup);
    expect(dir.x).toBeCloseTo(0, 4);
    expect(dir.z).toBeCloseTo(-1, 4);

    // Instant update when player manually rotates house via rotateHouse -> facing 3 (west / -x)
    expect(rotateHouse(state, house.id, 3)).toBe(true);
    renderer.render(state, cam, emptyOverlay(), 300);
    dir = doorWorldDirection(getHouseGroup());
    expect(dir.x).toBeCloseTo(-1, 4);
    expect(dir.z).toBeCloseTo(0, 4);

    // Returning to auto-facing (undefined) immediately turns back toward north stone street (facing 2)
    expect(rotateHouse(state, house.id)).toBe(true);
    renderer.render(state, cam, emptyOverlay(), 400);
    dir = doorWorldDirection(getHouseGroup());
    expect(dir.x).toBeCloseTo(0, 4);
    expect(dir.z).toBeCloseTo(-1, 4);

    renderer.dispose();
  });

  it("preserves deterministic house variants across facings and house moves", () => {
    const mats = createPaintedMaterialBank();
    // Same seedId always yields same triangle count regardless of facing
    const v0 = buildBuilding3D("house", 2, mats, 0);
    const v1 = buildBuilding3D("house", 2, mats, 4);
    const tris0 = countSubtreeTriangles(v0.group);
    const tris1 = countSubtreeTriangles(v1.group);
    expect(tris0).not.toBe(tris1);

    const v1Again = buildBuilding3D("house", 2, mats, 4);
    v1Again.group.rotation.y = facingToYaw(3);
    expect(countSubtreeTriangles(v1Again.group)).toBe(tris1);
    disposePaintedMaterialBank(mats);
  });
});

describe("House placement & move ghost preview", () => {
  it("renders placement ghost with explicit or auto-street rotation and refreshes on facing change", () => {
    const renderer = new ThreeIslandRenderer(DUMMY_CANVAS);
    const state = createInitialState(1492);
    state.gold = 5000;
    state.goods.wood = 200;
    const plot = findClearHousePlotWithPerimeter(state);
    // Place road on west side (plot.x - 1, plot.y)
    expect(placeBuilding(state, "road", plot.x - 1, plot.y).ok).toBe(true);

    const cam = makeCam(plot.x + 0.5, plot.y + 0.5);
    const scene = (renderer as unknown as { scene: THREE.Scene }).scene;

    // Auto-facing placement ghost -> should face west (3 / -x)
    renderer.render(
      state,
      cam,
      { selectedTool: "house", previewPos: plot, selectedBuildingId: null },
      100,
    );
    const autoGhost = scene.getObjectByName("placement-ghost-valid");
    expect(autoGhost).toBeDefined();
    expect(autoGhost!.position.x).toBeCloseTo(plot.x + 0.5, 4);
    expect(autoGhost!.position.z).toBeCloseTo(plot.y + 0.5, 4);
    expect(doorWorldDirection(autoGhost!).x).toBeCloseTo(-1, 4);

    // Explicit overlay facing -> should immediately rotate ghost to south (0 / +z)
    renderer.render(
      state,
      cam,
      { selectedTool: "house", previewPos: plot, selectedBuildingId: null, facing: 0 },
      200,
    );
    const explicitGhost = scene.getObjectByName("placement-ghost-valid");
    expect(explicitGhost).toBeDefined();
    expect(doorWorldDirection(explicitGhost!).z).toBeCloseTo(1, 4);

    renderer.dispose();
  });

  it("renders house move ghost with moving house tier, deterministic variant, rotation, location, and previewHouseMove validity", () => {
    const renderer = new ThreeIslandRenderer(DUMMY_CANVAS);
    const state = createInitialState(1492);
    state.gold = 5000;
    state.goods.wood = 200;
    state.goods.tools = 50;

    // Advance nextBuildingId to a unique variant-1 house ID (Math.floor(id / 4) % 2 === 1)
    while (Math.floor(state.nextBuildingId / 4) % 2 !== 1) {
      state.nextBuildingId += 1;
    }
    const plot = findClearHousePlotWithPerimeter(state);
    const placed = placeBuilding(state, "house", plot.x, plot.y);
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const house = placed.building;
    house.buildProgress = 100;
    house.tier = 3; // Patrician townhouse (distinctly taller than Tier 1)

    const cam = makeCam(plot.x + 0.5, plot.y + 0.5);
    const scene = (renderer as unknown as { scene: THREE.Scene }).scene;
    renderer.render(state, cam, emptyOverlay(), 100);

    const architectureHeight = (root: THREE.Object3D): number => {
      root.updateMatrixWorld(true);
      const box = new THREE.Box3();
      root.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh && !m.userData.ignorePick) {
          box.expandByObject(m);
        }
      });
      return box.max.y - root.position.y;
    };

    const buildingGroup = (renderer as unknown as { buildingGroup: THREE.Group }).buildingGroup;
    const realHouse = buildingGroup.children.find((c) => c.userData.buildingId === house.id)!;
    const realTris = countSubtreeTriangles(realHouse);
    const realHeight = architectureHeight(realHouse);

    // Move by 1 tile east (overlaps own footprint!) with a road on its new north side
    const dest = { x: plot.x + 1, y: plot.y };
    expect(previewHouseMove(state, house.id, dest.x, dest.y)).toBeNull();
    expect(placeBuilding(state, "road", dest.x, dest.y - 1).ok).toBe(true);

    renderer.render(
      state,
      cam,
      {
        selectedTool: null,
        movingHouseId: house.id,
        previewPos: dest,
        selectedBuildingId: house.id,
      },
      200,
    );

    const validGhost = scene.getObjectByName("placement-ghost-valid");
    expect(validGhost).toBeDefined();
    expect(scene.getObjectByName("placement-ghost-invalid")).toBeUndefined();
    expect(validGhost!.position.x).toBeCloseTo(dest.x + 0.5, 4);
    expect(validGhost!.position.z).toBeCloseTo(dest.y + 0.5, 4);
    // Auto-faces the road on the north side (2 / -z)
    expect(doorWorldDirection(validGhost!).z).toBeCloseTo(-1, 4);
    // Matches the moving house's exact Tier 3 height and deterministic variant triangle count
    const ghostHeight = architectureHeight(validGhost!);
    expect(ghostHeight).toBeCloseTo(realHeight, 4);
    expect(ghostHeight).toBeGreaterThan(2.5);
    expect(countSubtreeTriangles(validGhost!)).toBe(realTris);

    // Explicit rotation during move -> facing 1 (east / +x)
    renderer.render(
      state,
      cam,
      {
        selectedTool: null,
        movingHouseId: house.id,
        previewPos: dest,
        facing: 1,
        selectedBuildingId: house.id,
      },
      300,
    );
    const rotatedGhost = scene.getObjectByName("placement-ghost-valid");
    expect(rotatedGhost).toBeDefined();
    expect(doorWorldDirection(rotatedGhost!).x).toBeCloseTo(1, 4);

    // Invalid destination (on water at 0,0) -> previewHouseMove returns error -> invalid ghost
    expect(previewHouseMove(state, house.id, 0, 0)).not.toBeNull();
    renderer.render(
      state,
      cam,
      {
        selectedTool: null,
        movingHouseId: house.id,
        previewPos: { x: 0, y: 0 },
        selectedBuildingId: house.id,
      },
      400,
    );
    expect(scene.getObjectByName("placement-ghost-valid")).toBeUndefined();
    expect(scene.getObjectByName("placement-ghost-invalid")).toBeDefined();

    // Completing moveHouse preserves id/tier/variant and lands at destination with new facing
    expect(moveHouse(state, house.id, dest.x, dest.y, 1)).toBe(true);
    renderer.render(state, cam, emptyOverlay(), 500);
    const movedHouse = buildingGroup.children.find((c) => c.userData.buildingId === house.id)!;
    expect(movedHouse.position.x).toBeCloseTo(dest.x + 0.5, 4);
    expect(movedHouse.position.z).toBeCloseTo(dest.y + 0.5, 4);
    expect(doorWorldDirection(movedHouse).x).toBeCloseTo(1, 4);

    renderer.dispose();
  });
});

describe("Discovery 3D model wiring in threeModels.ts", () => {
  it("delegates school, library, and observatory to buildDiscovery3D", () => {
    const mats = createPaintedMaterialBank();
    for (const type of ["school", "library", "observatory"] as const) {
      const model = buildBuilding3D(type, 1, mats, 7);
      expect(model.group.name).toBe(`discovery-${type}`);
      expect(countSubtreeTriangles(model.group)).toBeGreaterThan(200);
      expect(() => model.animate(1.5)).not.toThrow();
    }
    disposePaintedMaterialBank(mats);
  });
});

describe("72x72 and 96x96 large island rendering without clipping", () => {
  for (const size of [72, 96] as const) {
    it(`renders a ${size}x${size} island cleanly with no camera/shadow clipping and a cached build-grid overlay`, () => {
      const state = createSizedIslandState(1492, size);
      const kontor = getKontor(state)!;
      const kc = buildingCenter(kontor);

      // Add a handful of houses and stone/dirt roads across the island
      let builtHouses = 0;
      for (let dy = -12; dy <= -3 && builtHouses < 6; dy += 3) {
        for (let dx = -9; dx <= 9 && builtHouses < 6; dx += 3) {
          const res = placeBuilding(state, "house", kontor.x + dx, kontor.y + dy);
          if (res.ok) {
            res.building.buildProgress = 100;
            builtHouses++;
          }
        }
      }
      expect(builtHouses).toBeGreaterThan(0);

      const renderer = new ThreeIslandRenderer(DUMMY_CANVAS);
      renderer.resize(1280, 720);

      // Zoomed-out overview near the far corner of the island
      const overviewDist = size * 0.78;
      const cornerCam = makeCam(size - 4, size - 4, overviewDist);

      renderer.render(
        state,
        cornerCam,
        { selectedTool: "house", previewPos: null, selectedBuildingId: null },
        100,
      );

      // Verify camera far plane cleanly encloses the entire sky dome from the far corner
      const internalCam = (renderer as unknown as { camera: THREE.PerspectiveCamera }).camera;
      const centerX = size / 2 - 0.5;
      const centerZ = size / 2 - 0.5;
      const camDistFromCenter = Math.hypot(
        internalCam.position.x - centerX,
        internalCam.position.y,
        internalCam.position.z - centerZ,
      );
      const skyRadius = OCEAN_OUTER_RADIUS + 8;
      expect(internalCam.far).toBeGreaterThan(camDistFromCenter + skyRadius);

      // Verify fog density eases for wider islands so far coasts stay crisp
      const scene = (renderer as unknown as { scene: THREE.Scene }).scene;
      expect((scene.fog as THREE.FogExp2).density).toBeLessThan(0.005);

      // Verify sun shadow frustum expands dynamically to avoid shadow-box clipping at overview zoom
      const sun = (renderer as unknown as { sun: THREE.DirectionalLight }).sun;
      expect(sun.shadow.camera.right).toBeGreaterThanOrEqual(50);
      expect(sun.shadow.camera.far).toBeGreaterThan(200);

      const grid = (renderer as unknown as { buildGridGroup: THREE.Group }).buildGridGroup;
      const lines = grid.children[0];
      expect(lines).toBeDefined();
      renderer.render(
        state,
        makeCam(kc.x, kc.y, 24),
        { selectedTool: "house", previewPos: null, selectedBuildingId: null },
        116,
      );
      expect(grid.children[0]).toBe(lines);

      renderer.dispose();
    });
  }
});
