import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { buildingCenter } from "../engine/pathfinding.ts";
import { canPlaceBuilding, createInitialState, getKontor, placeBuilding } from "../engine/simulation.ts";
import type { BuildingType, GameState } from "../engine/types.ts";

vi.mock("three", async (importOriginal) => {
  const actual = await importOriginal<typeof import("three")>();
  class MockWebGLRenderer {
    public shadowMap = { enabled: false, type: 0, autoUpdate: true, needsUpdate: false };
    public toneMapping = 0;
    public toneMappingExposure = 1;
    public setPixelRatio(): void {}
    public setSize(): void {}
    public render(): void {}
    public dispose(): void {}
  }
  return {
    ...actual,
    WebGLRenderer: MockWebGLRenderer,
  };
});

import { type Camera3D, ThreeIslandRenderer } from "./threeRenderer.ts";

interface BucketStats {
  draws: number;
  tris: number;
  shadowDraws: number;
  shadowTris: number;
  transparentDraws: number;
}

function geoTriangles(geo: THREE.BufferGeometry): number {
  const idx = geo.getIndex();
  const total = idx ? idx.count : (geo.getAttribute("position")?.count ?? 0);
  const start = Math.max(0, geo.drawRange.start);
  const count = Math.min(total - start, geo.drawRange.count);
  return Math.max(0, count / 3);
}

function buildBusyCity(size: 128 | 160): GameState {
  const state = createInitialState(1492, size);
  state.gold = 9_999_999;
  state.goods.wood = 99_999;
  state.goods.tools = 99_999;
  state.goods.cloth = 99_999;
  state.goods.bread = 99_999;
  state.goods.cider = 99_999;
  state.goods.fish = 99_999;
  state.stats.harborStage = 5;

  const kontor = getKontor(state)!;
  const kc = buildingCenter(kontor);

  for (let wave = 0; wave < 4; wave++) {
    for (let dy = -48; dy <= 48; dy += 10) {
      for (let dx = -48; dx <= 48; dx += 10) {
        const x = Math.round(kc.x + dx);
        const y = Math.round(kc.y + dy);
        if (canPlaceBuilding(state, "market", x, y).ok) {
          const res = placeBuilding(state, "market", x, y);
          if (res.ok) res.building.buildProgress = 100;
        }
      }
    }
  }

  let roadCount = 0;
  for (let y = 10; y < size - 10; y++) {
    for (let x = 10; x < size - 10; x++) {
      if ((x % 7 === 0 || y % 7 === 0) && roadCount < 450) {
        if (canPlaceBuilding(state, "road", x, y).ok) {
          const res = placeBuilding(state, "road", x, y);
          if (res.ok) {
            res.building.buildProgress = 100;
            res.building.roadKind = (x + y) % 3 === 0 ? "dirt" : "stone";
            roadCount++;
          }
        }
      }
    }
  }

  let fisheries = 0;
  for (let y = 2; y < size - 3 && fisheries < 8; y++) {
    for (let x = 2; x < size - 3 && fisheries < 8; x++) {
      if (canPlaceBuilding(state, "fishery", x, y).ok) {
        const res = placeBuilding(state, "fishery", x, y);
        if (res.ok) {
          res.building.buildProgress = 100;
          fisheries++;
        }
      }
    }
  }

  const mix: BuildingType[] = [
    "house", "house", "house", "house", "house", "house", "house", "house",
    "bakery", "windmill", "grain_farm", "sheep_farm", "weaver",
    "woodcutter", "smithy", "orchard", "cider_press", "chapel",
    "fire_station", "healer", "rose_garden", "linden", "fountain",
    "tavern", "school", "library",
  ];

  let placed = 0;
  const maxBuildings = size === 160 ? 200 : 150;
  for (let y = 8; y < size - 8 && placed < maxBuildings; y += 2) {
    for (let x = 8; x < size - 8 && placed < maxBuildings; x += 2) {
      let type = mix[placed % mix.length]!;
      if (!canPlaceBuilding(state, type, x, y).ok) {
        type = "house";
      }
      if (canPlaceBuilding(state, type, x, y).ok) {
        const res = placeBuilding(state, type, x, y);
        if (res.ok) {
          res.building.buildProgress = 100;
          if (type === "house") {
            res.building.tier = ((placed % 3) + 1) as 1 | 2 | 3;
          }
          placed++;
        }
      }
    }
  }

  const roads = state.buildings.filter((b) => b.type === "road");
  for (let i = 0; i < Math.min(30, roads.length - 1); i++) {
    const r0 = roads[i]!;
    const r1 = roads[(i + 1) % roads.length]!;
    state.carts.push({
      id: i + 1,
      role: i % 2 === 0 ? "collect" : "supply",
      homeBuildingId: kontor.id,
      targetBuildingId: kontor.id,
      good: "wood",
      amount: 2,
      state: "to_home",
      path: [{ x: r0.x, y: r0.y }, { x: r1.x, y: r1.y }],
      pathIndex: 0,
      stepProgress: 0,
      x: r0.x,
      y: r0.y,
    });
  }

  state.trader.phase = "approaching";
  state.trader.x = kc.x - 3;
  state.trader.y = kc.y + 5;

  return state;
}

function measureRenderWorkload(renderer: ThreeIslandRenderer) {
  const internal = renderer as unknown as {
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    sun: THREE.DirectionalLight;
    terrainRig: { group: THREE.Group } | null;
    forestGroup: THREE.Group;
    natureGroup: THREE.Group;
    roadGroup: THREE.Group;
    buildingGroup: THREE.Group;
    blocks: { group: THREE.Group };
    mergedTown: { group: THREE.Group };
    villagerBatch: { group: THREE.Group };
    smokePool: { group: THREE.Group };
    crowd: { group: THREE.Group };
    fleet: { group: THREE.Group };
    bay: { group: THREE.Group };
  };

  internal.scene.updateMatrixWorld();
  internal.camera.updateMatrixWorld();
  internal.camera.matrixWorldInverse.copy(internal.camera.matrixWorld).invert();

  const camFrustum = new THREE.Frustum();
  const camProjScreen = new THREE.Matrix4().multiplyMatrices(
    internal.camera.projectionMatrix,
    internal.camera.matrixWorldInverse,
  );
  camFrustum.setFromProjectionMatrix(camProjScreen);

  const sc = internal.sun.shadow.camera;
  sc.position.copy(internal.sun.position);
  sc.lookAt(internal.sun.target.position);
  sc.updateMatrixWorld();
  sc.matrixWorldInverse.copy(sc.matrixWorld).invert();
  const shadowFrustum = new THREE.Frustum();
  const shadowProjScreen = new THREE.Matrix4().multiplyMatrices(
    sc.projectionMatrix,
    sc.matrixWorldInverse,
  );
  shadowFrustum.setFromProjectionMatrix(shadowProjScreen);

  const groupLabels = new Map<THREE.Object3D, string>([
    [internal.forestGroup, "forest"],
    [internal.natureGroup, "nature"],
    [internal.roadGroup, "roads"],
    [internal.buildingGroup, "buildings"],
    [internal.blocks.group, "blocks"],
    [internal.mergedTown.group, "blocks"],
    [internal.villagerBatch.group, "villagers"],
    [internal.smokePool.group, "smoke"],
    [internal.crowd.group, "residents"],
    [internal.fleet.group, "fleet"],
    [internal.bay.group, "bay"],
  ]);
  if (internal.terrainRig) groupLabels.set(internal.terrainRig.group, "terrain");

  const stats: Record<string, BucketStats> = {};
  const ensure = (label: string) =>
    (stats[label] ??= { draws: 0, tris: 0, shadowDraws: 0, shadowTris: 0, transparentDraws: 0 });

  let totalNodes = 0;
  let mainDraws = 0;
  let mainTris = 0;
  let shadowDraws = 0;
  let shadowTris = 0;

  const fakeRenderer = {} as THREE.WebGLRenderer;

  const visit = (obj: THREE.Object3D, bucket: string): void => {
    totalNodes++;
    if (!obj.visible) return;
    const label = groupLabels.get(obj) ?? bucket;

    if (obj instanceof THREE.Mesh && obj.layers.test(internal.camera.layers)) {
      if (obj instanceof THREE.BatchedMesh) {
        const count = obj.instanceCount;
        const m = new THREE.Matrix4();
        const s = new THREE.Sphere();
        let mainBatchedTris = 0;
        let shadowBatchedTris = 0;
        for (let k = 0; k < count; k++) {
          if (!obj.getVisibleAt(k)) continue;
          const gid = obj.getGeometryIdAt(k);
          const range = obj.getGeometryRangeAt(gid);
          if (!range) continue;
          const instTris = range.indexCount / 3;
          if (obj.perObjectFrustumCulled) {
            obj.getMatrixAt(k, m);
            obj.getBoundingSphereAt(gid, s);
            s.applyMatrix4(m);
            if (camFrustum.intersectsSphere(s)) mainBatchedTris += instTris;
            if (obj.castShadow && shadowFrustum.intersectsSphere(s)) shadowBatchedTris += instTris;
          } else {
            mainBatchedTris += instTris;
            if (obj.castShadow) shadowBatchedTris += instTris;
          }
        }
        const b = ensure(label);
        if (mainBatchedTris > 0) {
          mainDraws++;
          mainTris += mainBatchedTris;
          b.draws++;
          b.tris += mainBatchedTris;
        }
        if (shadowBatchedTris > 0) {
          shadowDraws++;
          shadowTris += shadowBatchedTris;
          b.shadowDraws++;
          b.shadowTris += shadowBatchedTris;
        }
      } else {
        const count = obj instanceof THREE.InstancedMesh ? obj.count : 1;
        const tris = count > 0 ? geoTriangles(obj.geometry) * count : 0;
        if (tris > 0) {
          const b = ensure(label);
          const inMain = !obj.frustumCulled || camFrustum.intersectsObject(obj);
          if (inMain) {
            mainDraws++;
            mainTris += tris;
            b.draws++;
            b.tris += tris;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            if (mats.some((m) => m.transparent)) {
              b.transparentDraws++;
            }
          }
          if (obj.castShadow && (!obj.frustumCulled || shadowFrustum.intersectsObject(obj))) {
            obj.onBeforeShadow(
              fakeRenderer,
              internal.scene,
              internal.camera,
              sc,
              obj.geometry,
              null as unknown as THREE.Material,
              null as unknown as THREE.Group,
            );
            const sCount = obj instanceof THREE.InstancedMesh ? obj.count : 1;
            const sTris = sCount > 0 ? geoTriangles(obj.geometry) * sCount : 0;
            obj.onAfterShadow(
              fakeRenderer,
              internal.scene,
              internal.camera,
              sc,
              obj.geometry,
              null as unknown as THREE.Material,
              null as unknown as THREE.Group,
            );
            if (sTris > 0) {
              shadowDraws++;
              shadowTris += sTris;
              b.shadowDraws++;
              b.shadowTris += sTris;
            }
          }
        }
      }
    }

    for (let i = 0; i < obj.children.length; i++) {
      visit(obj.children[i]!, label);
    }
  };

  visit(internal.scene, "other");

  return {
    totalNodes,
    mainDraws,
    mainTris,
    shadowDraws,
    shadowTris,
    totalGpuDraws: mainDraws + shadowDraws,
    totalGpuTris: mainTris + shadowTris,
    stats,
  };
}

describe("ThreeIslandRenderer large busy city rendering budgets", () => {
  it("culls off-camera and off-shadow geometry and batches town architecture, villagers, smoke, and carts on a busy 160x160 island", () => {
    const state = buildBusyCity(160);
    const kontor = getKontor(state)!;
    const kc = buildingCenter(kontor);
    const renderer = new ThreeIslandRenderer({} as HTMLCanvasElement);
    renderer.resize(1280, 720);

    const emptyOverlay = { selectedTool: null, previewPos: null, selectedBuildingId: null };
    const camRegular: Camera3D = { targetX: kc.x, targetZ: kc.y - 6, distance: 22, yaw: Math.PI * 0.25, pitchOffset: 0 };
    const camOverview: Camera3D = { targetX: kc.x, targetZ: kc.y - 8, distance: 56, yaw: Math.PI * 0.25, pitchOffset: 0 };

    // Warmup & render regular zoom
    renderer.render(state, camRegular, emptyOverlay, 1000, 10, 10);
    renderer.render(state, camRegular, emptyOverlay, 1016, 10, 10);

    const regular = measureRenderWorkload(renderer);
    expect(regular.totalGpuDraws).toBeLessThan(360);
    expect(regular.mainDraws).toBeLessThan(280);
    expect(regular.totalGpuTris).toBeLessThan(520_000);
    expect(regular.shadowTris).toBeLessThan(110_000);
    expect(regular.stats.forest!.shadowTris).toBeLessThan(15_000);
    expect(regular.stats.blocks!.draws).toBeLessThanOrEqual(60);
    expect(regular.stats.villagers!.draws).toBeLessThanOrEqual(1);
    expect(regular.stats.smoke!.draws).toBeLessThanOrEqual(1);

    // Overview zoom remains tightly batched even with 240+ buildings on screen
    renderer.render(state, camOverview, emptyOverlay, 2000, 10, 10);
    const overview = measureRenderWorkload(renderer);
    expect(overview.totalGpuDraws).toBeLessThan(900);
    expect(overview.stats.blocks!.draws).toBeLessThanOrEqual(60);
    expect(overview.stats.villagers!.draws).toBeLessThanOrEqual(1);
    expect(overview.stats.smoke!.draws).toBeLessThanOrEqual(1);

    // Pan away to far corner and verify dynamic panning, planning mode, picking, and demolition stay clean
    const camFar: Camera3D = { targetX: kc.x + 28, targetZ: kc.y - 28, distance: 22, yaw: Math.PI * 0.65, pitchOffset: 0 };
    renderer.render(state, camFar, { selectedTool: "house", previewPos: null, selectedBuildingId: null }, 2100, 10, 10);
    renderer.render(state, camRegular, emptyOverlay, 2200, 10, 10);

    // Picking a building still resolves reliably after frustum culling
    const internalCam = (renderer as unknown as { camera: THREE.PerspectiveCamera }).camera;
    const roofScreen = new THREE.Vector3(kc.x - 0.2, 2.2, kc.y - 0.35).project(internalCam);
    const sx = ((roofScreen.x + 1) / 2) * 1280;
    const sy = ((1 - roofScreen.y) / 2) * 720;
    expect(renderer.screenToBuildingId(sx, sy, 1280, 720, camRegular)).toBe(kontor.id);

    // Demolishing a house cleanly updates MergedTownLayer & VillagerBatch without stale references
    const houseIdx = state.buildings.findIndex((b) => b.type === "house");
    expect(houseIdx).toBeGreaterThan(-1);
    state.buildings.splice(houseIdx, 1);
    renderer.render(state, camRegular, emptyOverlay, 2300, 10, 10);

    renderer.dispose();
  });
});
