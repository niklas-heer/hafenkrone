import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { TICK_MS } from "../engine/buildings.ts";
import { HARBOR_STAGE_COUNT } from "../engine/harbor.ts";
import { buildingCenter } from "../engine/pathfinding.ts";
import {
  canPlaceBuilding,
  createInitialState,
  getKontor,
  placeBuilding,
} from "../engine/simulation.ts";
import { pushNotice } from "../engine/common.ts";
import type { InstancedForestLayer, NatureLayer } from "./threeNature.ts";
import type { TerrainRig } from "./threeTerrain.ts";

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
  return {
    ...actual,
    WebGLRenderer: MockWebGLRenderer,
  };
});

import {
  type Camera3D,
  type RenderOverlayState,
  ThreeIslandRenderer,
} from "./threeRenderer.ts";

const DUMMY_CANVAS = {} as HTMLCanvasElement;
const EMPTY_OVERLAY: RenderOverlayState = {
  selectedTool: null,
  previewPos: null,
  selectedBuildingId: null,
};

interface RendererInternals {
  scene: THREE.Scene;
  terrainRig: TerrainRig | null;
  forestLayer: InstancedForestLayer | null;
  natureLayer: NatureLayer | null;
  fleet: { group: THREE.Group };
  festival: { mesh: THREE.InstancedMesh };
  traderShip: { group: THREE.Group };
  seagulls: Array<{ model: { group: THREE.Group } }>;
  buildingGroup: THREE.Group;
}

function internals(renderer: ThreeIslandRenderer): RendererInternals {
  return renderer as unknown as RendererInternals;
}

function makeCamera(targetX: number, targetZ: number): Camera3D {
  return {
    targetX,
    targetZ,
    distance: 20,
    yaw: Math.PI * 0.25,
    pitchOffset: 0,
  };
}

function snapshotObjectTree(root: THREE.Object3D) {
  const values: number[] = [];
  root.traverse((obj) => {
    values.push(+obj.visible, ...obj.position.toArray(), ...obj.quaternion.toArray(), ...obj.scale.toArray());
    if (obj instanceof THREE.Mesh && !Array.isArray(obj.material)) {
      values.push(obj.material.opacity, obj.material.emissiveIntensity ?? 0);
    }
  });
  return values;
}

function snapshotInstancedMatrices(mesh: THREE.InstancedMesh) {
  return { visible: mesh.visible, matrices: mesh.instanceMatrix.array.slice(0, mesh.count * 16) };
}

function snapshotAllAnimations(renderer: ThreeIslandRenderer) {
  const r = internals(renderer);
  const rig = r.terrainRig!;
  const waterPos = rig.waterMesh.geometry.attributes.position as THREE.BufferAttribute;
  const waterSampleY: number[] = [];
  for (let i = 0; i < Math.min(24, rig.waterAnimatedIndices.length); i++) {
    waterSampleY.push(waterPos.getY(rig.waterAnimatedIndices[i]!));
  }

  const fleetMatrices = [];
  for (const child of r.fleet.group.children) {
    if ((child as THREE.InstancedMesh).isInstancedMesh) {
      fleetMatrices.push(snapshotInstancedMatrices(child as THREE.InstancedMesh));
    }
  }

  const beacon = r.scene.getObjectByName("kontor-beacon-extension")!;
  const windmill = r.scene.getObjectByName("industry-windmill")!;

  return {
    waterSampleY,
    waterTexOffset: rig.waterTexture?.offset.toArray(),
    foamY: rig.foamMesh?.position.y ?? null,
    foamOpacity: rig.foamMesh ? (rig.foamMesh.material as THREE.MeshBasicMaterial).opacity : null,
    foamTexOffset: rig.foamTexture?.offset.toArray(),
    sparkles: rig.sparkleMesh ? snapshotInstancedMatrices(rig.sparkleMesh) : null,
    forestCanopy: r.forestLayer
      ? [r.forestLayer.canopyGroup.position.x, r.forestLayer.canopyGroup.position.z]
      : null,
    natureSway: r.natureLayer ? r.natureLayer.swayMeshes.map((m) => m.position.x) : null,
    beacon: snapshotObjectTree(beacon),
    windmill: snapshotObjectTree(windmill),
    buildings: snapshotObjectTree(r.buildingGroup),
    festival: snapshotInstancedMatrices(r.festival.mesh),
    fleet: fleetMatrices,
    trader: snapshotObjectTree(r.traderShip.group),
    seagulls: r.seagulls.map((s) => snapshotObjectTree(s.model.group)),
  };
}

function readCartPosition(renderer: ThreeIslandRenderer): THREE.Vector3 {
  const bed = internals(renderer).fleet.group.children[0] as THREE.InstancedMesh;
  const mat = new THREE.Matrix4();
  bed.getMatrixAt(0, mat);
  return new THREE.Vector3().setFromMatrixPosition(mat);
}

function port() {
  const renderer = new ThreeIslandRenderer(DUMMY_CANVAS);
  const state = createInitialState(1492);
  const kontor = getKontor(state)!;
  const center = buildingCenter(kontor);
  const cam = makeCamera(center.x, center.y);
  const view = internals(renderer);
  const ship = view.traderShip.group;
  state.stats.harborStage = HARBOR_STAGE_COUNT;
  state.tick = 4;
  state.trader.phase = "approaching";
  state.trader.x = center.x - 4;
  state.trader.y = center.y + 4;
  const start = { x: kontor.x + 1, y: kontor.y - 1 };
  state.carts.push({
    id: 1, role: "collect", homeBuildingId: kontor.id, targetBuildingId: kontor.id,
    good: "wood", amount: 2, state: "to_home", ...start,
    path: [start, { x: start.x, y: start.y + 1 }], pathIndex: 0, stepProgress: 0,
  });

  function frame(ms: number, overlay = EMPTY_OVERLAY) {
    renderer.render(state, cam, overlay, ms, 18.5, 18.5);
  }
  function move() {
    state.tick++;
    state.trader.x++;
    state.carts[0]!.y++;
  }
  function spot(type: "house" | "windmill") {
    return state.tiles.find(({ x, y }) => canPlaceBuilding(state, type, x, y).ok)!;
  }
  function build(type: "house" | "windmill", progress = 100) {
    const { x, y } = spot(type);
    const result = placeBuilding(state, type, x, y);
    if (!result.ok) throw new Error(result.reason);
    result.building.buildProgress = progress;
    return result.building;
  }
  return { renderer, state, view, center, ship, frame, move, spot, build };
}

describe("ThreeIslandRenderer simulation time", () => {
  it("holds the entire scene during pause and dialogs while placement stays interactive", () => {
    const { renderer, state, view, ship, center, frame, move, build, spot } = port();
    build("windmill");
    const house = build("house");
    build("house").onFire = true;
    build("house", 45);
    frame(1200);
    move();
    state.trader.y -= 0.5;
    pushNotice(state, "info", "festival", undefined, center);
    frame(1300);
    expect(view.festival.mesh.visible).toBe(true);
    // The target changed 50 ms into the 100 ms frame. Only 20% of the new leg has elapsed.
    expect(ship.position.x).toBeCloseTo(center.x - 3.8);
    const held = snapshotAllAnimations(renderer);
    for (const speed of [0, 3] as const) {
      // A dialog stops the clock without changing the speed button.
      state.speed = speed;
      frame(1300);
      frame(1300);
      expect(snapshotAllAnimations(renderer)).toEqual(held);
    }
    const { x, y } = spot("house");
    frame(1300, { selectedTool: "house", movingHouseId: house.id, selectedBuildingId: house.id, previewPos: { x, y } });
    expect(view.scene.getObjectByName("placement-ghost-valid")).toBeDefined();
    expect(snapshotAllAnimations(renderer)).toEqual(held);
    frame(1350);
    expect(ship.position.x).toBeCloseTo(center.x - 3.6);
    expect(snapshotAllAnimations(renderer)).not.toEqual(held);
    renderer.dispose();
  });

  it("applies the speed multiplier once to rotors, the beacon, carts and ship", () => {
    const frames = ([1, 2, 3] as const).map((speed) => {
      const { renderer, state, view, ship, frame, move, build } = port();
      state.speed = speed;
      build("windmill");
      frame(1250);
      const beacon = view.scene.getObjectByName("beacon-light-pivot")!;
      const rotor = view.scene.getObjectByName("windmill-rotor")!;
      const yaw = beacon.rotation.y;
      const angle = rotor.rotation.z;
      const origin = ship.position.x;
      const cartZ = readCartPosition(renderer).z;
      move();
      frame(1250 + 60 * speed);
      const fraction = (60 * speed) / TICK_MS;
      expect(ship.position.x - origin).toBeCloseTo(fraction, 5);
      expect(readCartPosition(renderer).z - cartZ).toBeCloseTo(fraction, 5);
      const result = { yaw: beacon.rotation.y - yaw, angle: rotor.rotation.z - angle, gull: view.seagulls[0]!.model.group.position.x };
      renderer.dispose();
      return result;
    });
    const first = frames[0]!;
    expect(first.angle).not.toBe(0);
    expect(first.yaw).not.toBe(0);
    for (const speed of [2, 3]) {
      const current = frames[speed - 1]!;
      expect(current.yaw).toBeCloseTo(first.yaw * speed, 6);
      expect(current.angle).toBeCloseTo(first.angle * speed, 6);
      expect(current.gull).not.toBeCloseTo(first.gull, 4);
    }
  });

  it("changes speed mid-crossing and handles a full 300 ms frame at 3×", () => {
    const { renderer, state, frame, move, ship } = port();
    frame(1200);
    const origin = ship.position.x;
    const cartZ = readCartPosition(renderer).z;
    move();
    for (const [speed, elapsed] of [[1, 50], [3, 125], [2, 175], [1, 250]] as const) {
      state.speed = speed;
      frame(1250 + elapsed);
      expect(ship.position.x).toBeCloseTo(origin + elapsed / TICK_MS, 5);
      expect(readCartPosition(renderer).z - cartZ).toBeCloseTo(elapsed / TICK_MS, 5);
    }
    state.speed = 3;
    move();
    frame(1700);
    expect(ship.position.x).toBeCloseTo(origin + 1.8);
    expect(readCartPosition(renderer).z - cartZ).toBeCloseTo(1.8, 5);
    frame(1750);
    move();
    frame(2050);
    expect(ship.position.x).toBeCloseTo(origin + 3);
    expect(readCartPosition(renderer).z - cartZ).toBeCloseTo(3, 5);
    renderer.dispose();
  });

  it("resets interpolation when switching to another island mid-turn", () => {
    const { renderer, state, frame, move, ship } = port();
    frame(1200);
    move();
    state.trader.y -= 0.5;
    frame(1250);
    expect(ship.rotation.y).not.toBe(0);
    const next = createInitialState(7777);
    const center = buildingCenter(getKontor(next)!);
    next.trader.phase = "approaching";
    next.trader.x = center.x - 4;
    next.trader.y = center.y + 4;
    renderer.render(next, makeCamera(center.x, center.y), EMPTY_OVERLAY, 250000);
    expect(ship.position.x).toBe(next.trader.x);
    expect(ship.position.z).toBe(next.trader.y);
    expect(ship.rotation.y).toBeCloseTo(0);
    renderer.dispose();
  });
});
