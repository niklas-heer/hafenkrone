import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import { buildingCenter } from "../engine/pathfinding.ts";
import {
  canPlaceBuilding,
  createInitialState,
  getKontor,
  placeBuilding,
} from "../engine/simulation.ts";
import type { GameState } from "../engine/types.ts";
import { kontorBeaconOffset } from "./coastLayout.ts";
import { groundOffset, groundWorld, twistDelta } from "./cameraNavigation.ts";
import { buildBeacon3D } from "./threeModels.ts";
import { StreetSightline } from "./threeStreetLife.ts";
import { buildGroundDetails, buildInstancedForest } from "./threeNature.ts";
import {
  animateWater,
  buildThreeTerrain,
  disposeTerrainRig,
  LAND_ELEVATION,
  OCEAN_OUTER_RADIUS,
} from "./threeTerrain.ts";
import { createPaintedMaterialBank } from "./threeTextures.ts";

// Mock only WebGLRenderer so ThreeIslandRenderer runs its real Three.js scene graph & raycaster in Node.
const { capturedRendererConfig } = vi.hoisted(() => ({
  capturedRendererConfig: {
    shadowMapType: -1 as number,
    disposed: false,
    renderCalls: 0,
  },
}));

vi.mock("three", async (importOriginal) => {
  const actual = await importOriginal<typeof import("three")>();
  class MockWebGLRenderer {
    public shadowMap = {
      enabled: false,
      get type() {
        return capturedRendererConfig.shadowMapType;
      },
      set type(v: number) {
        capturedRendererConfig.shadowMapType = v;
      },
    };
    public toneMapping = 0;
    public toneMappingExposure = 1;
    public setPixelRatio(): void {}
    public setSize(): void {}
    public render(): void {
      capturedRendererConfig.renderCalls += 1;
    }
    public dispose(): void {
      capturedRendererConfig.disposed = true;
    }
  }
  return {
    ...actual,
    WebGLRenderer: MockWebGLRenderer,
  };
});

import {
  type Camera3D,
  KONTOR_BEACON_LOCAL_OFFSET,
  ThreeIslandRenderer,
} from "./threeRenderer.ts";

function makeTestCamera(targetX: number, targetZ: number, distance = 18): Camera3D {
  return {
    targetX,
    targetZ,
    distance,
    yaw: Math.PI * 0.25,
    pitchOffset: 0,
  };
}

/** Projects a 3D world point to viewport pixel coordinates using the renderer's exact camera. */
function projectWorldToScreen(
  renderer: ThreeIslandRenderer,
  worldPoint: THREE.Vector3,
  viewportW: number,
  viewportH: number,
  cam: Camera3D,
): { x: number; y: number } {
  renderer.resize(viewportW, viewportH);
  renderer.syncCamera(cam);
  const internalCam = (renderer as unknown as { camera: THREE.PerspectiveCamera }).camera;
  const projected = worldPoint.clone().project(internalCam);
  return {
    x: ((projected.x + 1) / 2) * viewportW,
    y: ((1 - projected.y) / 2) * viewportH,
  };
}

it("clears only the camera sightline without recompiling the town when a tour opens or closes", () => {
  const layer = new THREE.Group();
  const material = new THREE.MeshStandardMaterial();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(), material);
  layer.add(wall);
  const view = new StreetSightline();
  view.install(layer);
  const version = material.version;
  const shader = {fragmentShader:THREE.ShaderLib.standard.fragmentShader,uniforms:{}} as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader,{} as THREE.WebGLRenderer);
  expect(shader.fragmentShader).toContain("grain < cut");
  const focus = shader.uniforms.streetFocus!.value as THREE.Vector3;
  expect(focus.z).toBe(0);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(1,2,9);
  camera.updateMatrixWorld();
  view.aim(camera,new THREE.Vector3(1,2,3));
  expect(focus.z).toBeCloseTo(6);
  view.install(layer);
  view.aim(camera);
  expect(focus.z).toBe(0);
  expect(material.version).toBe(version);
  wall.geometry.dispose();
  material.dispose();
});

describe("Three.js terrain, seamless ocean, foam, and sparkles", () => {
  it("builds a seamless circular horizon ocean with shore foam, sparkles, and clean disposal", () => {
    const state = createInitialState(1492);
    const rig = buildThreeTerrain(state);

    const centerX = state.mapWidth / 2 - 0.5;
    const centerZ = state.mapHeight / 2 - 0.5;
    const wPos = rig.waterMesh.geometry.attributes.position as THREE.BufferAttribute;

    // Verify outer ring vertices form a circle at OCEAN_OUTER_RADIUS (no small square seam)
    const outerRadii: number[] = [];
    for (let i = 0; i < wPos.count; i++) {
      const r = Math.hypot(wPos.getX(i) - centerX, wPos.getZ(i) - centerZ);
      if (r > OCEAN_OUTER_RADIUS * 0.92) {
        outerRadii.push(r);
      }
    }
    expect(outerRadii.length).toBeGreaterThan(200);
    const minOuter = Math.min(...outerRadii);
    const maxOuter = Math.max(...outerRadii);
    expect(minOuter).toBeGreaterThan(OCEAN_OUTER_RADIUS - 2);
    expect(maxOuter).toBeLessThan(OCEAN_OUTER_RADIUS + 2);

    // Shore foam and water sparkles should be generated
    expect(rig.foamMesh).toBeDefined();
    expect(rig.sparkleMesh).toBeDefined();
    expect(rig.sparkleMesh!.count).toBeGreaterThan(40);

    // animateWater updates waves and sparkles cleanly
    const beforeY = wPos.getY(rig.waterAnimatedIndices[0]!);
    animateWater(rig, 1.37);
    const afterY = wPos.getY(rig.waterAnimatedIndices[0]!);
    expect(afterY).not.toBe(beforeY);

    const geoDisposeSpy = vi.spyOn(rig.waterMesh.geometry, "dispose");
    disposeTerrainRig(rig);
    expect(geoDisposeSpy).toHaveBeenCalledTimes(1);
  });
});

describe("Instanced forest and natural ground details", () => {
  it("places clustered rocks, grass, wildflowers, and shrubs while keeping all building footprints clear", () => {
    const state = createInitialState(1492);
    const kontor = getKontor(state)!;
    // Place a house near the Kontor to verify exclusion around player-built structures
    let placedHouse = false;
    for (let dy = -6; dy <= -2 && !placedHouse; dy++) {
      for (let dx = -3; dx <= 4 && !placedHouse; dx++) {
        const res = placeBuilding(state, "house", kontor.x + dx, kontor.y + dy);
        if (res.ok) placedHouse = true;
      }
    }
    expect(placedHouse).toBe(true);

    const rig = buildThreeTerrain(state);
    const mats = createPaintedMaterialBank();
    const forest = buildInstancedForest(state, mats, rig.sampleHeight);
    const details = buildGroundDetails(state, rig.sampleHeight);

    expect(forest.treeCount).toBeGreaterThan(20);
    // Entire forest should use at most 8 InstancedMeshes (bark and leaves for four species)
    let forestDrawCalls = 0;
    forest.group.traverse((obj) => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) forestDrawCalls++;
    });
    expect(forestDrawCalls).toBeGreaterThan(0);
    expect(forestDrawCalls).toBeLessThanOrEqual(8);

    // Natural details should include rocks, grass, and wildflowers in <= 5 draw calls
    expect(details.rockCount).toBeGreaterThan(10);
    expect(details.grassCount).toBeGreaterThan(40);
    expect(details.flowerCount).toBeGreaterThan(15);

    let detailDrawCalls = 0;
    details.group.traverse((obj) => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) detailDrawCalls++;
    });
    expect(detailDrawCalls).toBeLessThanOrEqual(5);

    // Strictly zero ground details inside any building or road footprint
    for (const pt of details.detailPositions) {
      for (const b of state.buildings) {
        const fp = BUILDING_DEFS[b.type].footprint;
        const insideX = pt.x >= b.x - 0.5 && pt.x <= b.x + fp - 0.5;
        const insideZ = pt.z >= b.y - 0.5 && pt.z <= b.y + fp - 0.5;
        expect(insideX && insideZ).toBe(false);
      }
    }

    disposeTerrainRig(rig);
  });
});

describe("Coastal lighthouse (buildBeacon3D)", () => {
  it("builds an original animated lighthouse with rotating light beam and non-pickable beam cones", () => {
    const mats = createPaintedMaterialBank();
    const beacon = buildBeacon3D(mats);

    const pivot = beacon.group.getObjectByName("beacon-light-pivot");
    expect(pivot).toBeDefined();
    expect(pivot!.rotation.y).toBe(0);

    beacon.animate(2.0);
    expect(pivot!.rotation.y).toBeGreaterThan(1.0);

    // Volumetric light cones must be marked ignorePick so sweeping beams don't intercept clicks
    let beamConeCount = 0;
    pivot!.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        beamConeCount++;
        expect(obj.userData.ignorePick).toBe(true);
      }
    });
    expect(beamConeCount).toBeGreaterThanOrEqual(2);
  });

  it("places Kontor beacon seaward-east without obscuring or colliding with the docked trader", () => {
    // Trader docks at (kc.x - 1.5, kc.y + 3.6). Keep the hoist visible beside the tower.
    expect(KONTOR_BEACON_LOCAL_OFFSET.x).toBeGreaterThan(3);
    const dist = Math.hypot(
      KONTOR_BEACON_LOCAL_OFFSET.x - -1.5,
      KONTOR_BEACON_LOCAL_OFFSET.z - 3.6,
    );
    expect(KONTOR_BEACON_LOCAL_OFFSET.z).toBeGreaterThan(1.4); // seaward side of 3x3 Kontor
    expect(dist).toBeGreaterThan(3.5);
  });
});

describe("ThreeIslandRenderer picking, overlays, harborStage beacon, smoothing, and disposal", () => {
  const dummyCanvas = {} as HTMLCanvasElement;

  it("keeps off-centre touch anchors on the rendered ground through zoom, tilt and rotation", () => {
    const renderer = new ThreeIslandRenderer(dummyCanvas);
    for (const [w, h] of [[1180, 820], [820, 1180]] as const) {
      for (const distance of [6.2, 22, 68, 160]) {
        const cam = { ...makeTestCamera(50, 60, distance), yaw: distance, pitchOffset: -0.07 };
        const x = w * 0.63, y = h * 0.57;
        const offset = groundOffset(cam, x, y, w, h);
        const world = new THREE.Vector3(cam.targetX + offset.x, LAND_ELEVATION, cam.targetZ + offset.z);
        const projected = projectWorldToScreen(renderer, world, w, h, cam);
        expect(projected.x).toBeCloseTo(x, 6);
        expect(projected.y).toBeCloseTo(y, 6);
      }
    }
    renderer.dispose();
  });

  it("keeps street-level drags finite near the horizon and turns smoothly through the angle seam", () => {
    const renderer = new ThreeIslandRenderer(dummyCanvas);
    const cam = { ...makeTestCamera(50, 60, 6.5), pitchOffset: -0.20 };
    const offset = groundOffset(cam, 590, 0, 1180, 820);
    expect(Math.hypot(offset.x, offset.z)).toBeLessThan(2 * cam.distance);
    // Unclamped groundWorld stays exact on the upper half of the screen at close zoom (unlike pan-clamped groundOffset)
    const farGround = new THREE.Vector3(50, LAND_ELEVATION, 52.5);
    const screen = projectWorldToScreen(renderer, farGround, 1180, 820, cam);
    const exact = groundWorld(cam, screen.x, screen.y, 1180, 820);
    expect(exact.x).toBeCloseTo(farGround.x, 4);
    expect(exact.z).toBeCloseTo(farGround.z, 4);
    renderer.dispose();
    const gesture = { angle: Math.PI - 0.1, twisting: false };
    expect(twistDelta(gesture, -Math.PI + 0.02)).toBe(0);
    expect(twistDelta(gesture, -Math.PI + 0.05)).toBeCloseTo(0.01);
    expect(twistDelta(gesture, Math.PI - 0.02)).toBeCloseTo(-0.07);
  });

  it("restores yard residents and shadows after a pinch without flickering near the threshold", () => {
    const state = createInitialState(1492);
    const k = getKontor(state)!;
    const site = placeBuilding(state, "house", k.x - 3, k.y - 6);
    if (!site.ok) throw Error("Expected space for a house");
    const house = site.building;
    house.buildProgress = 100;
    const center = buildingCenter(house);
    const renderer = new ThreeIslandRenderer(dummyCanvas);
    renderer.resize(1180, 820);
    const { scene, renderer: gpu } = renderer as unknown as { scene: THREE.Scene; renderer: THREE.WebGLRenderer };
    const cam = makeTestCamera(center.x, center.y);
    const overlay = { selectedTool: null, previewPos: null, selectedBuildingId: null };
    let ms = 1000;
    const zoom = (distance: number) => {
      cam.distance = distance;
      renderer.render(state, cam, overlay, ms++);
      const workers = scene.getObjectByName("building-villagers-batch") as THREE.Mesh;
      return workers.visible ? workers.geometry.drawRange.count : 0;
    };
    const full = zoom(46);
    expect(zoom(47.9)).toBe(full);
    expect(zoom(48)).toBeLessThan(full);
    expect(gpu.shadowMap.needsUpdate).toBe(true);
    const reduced = zoom(46);
    expect(reduced).toBeLessThan(full);
    expect(renderer.screenToBuildingId(590, 410, 1180, 820, cam)).toBe(house.id);
    house.onFire = true;
    expect(zoom(46)).toBe(full);
    house.onFire = false;
    expect(zoom(44.1)).toBe(reduced);
    expect(zoom(44)).toBe(full);
    expect(gpu.shadowMap.needsUpdate).toBe(true);
    expect(zoom(46)).toBe(full);
    renderer.dispose();
  });

  it("uses PCFShadowMap (not removed PCFSoftShadowMap) and supports reliable 3D building & trader picking", () => {
    const renderer = new ThreeIslandRenderer(dummyCanvas);
    expect(capturedRendererConfig.shadowMapType).toBe(THREE.PCFShadowMap);

    const state = createInitialState(1492);
    const kontor = getKontor(state)!;
    const kc = buildingCenter(kontor);

    // Dock the trader at its normal harbor berth
    state.trader.phase = "docked";
    state.trader.x = kc.x - 1.5;
    state.trader.y = kc.y + 3.6;

    const cam = makeTestCamera(kc.x, kc.y + 1.5, 16);
    const vw = 1280;
    const vh = 720;
    renderer.resize(vw, vh);
    renderer.render(
      state,
      cam,
      { selectedTool: null, previewPos: null, selectedBuildingId: null },
      1000,
    );

    // Pick Kontor by aiming at its elevated roof (above ground plane!)
    const kontorRoofScreen = projectWorldToScreen(
      renderer,
      new THREE.Vector3(kc.x - 0.2, LAND_ELEVATION + 1.7, kc.y - 0.35),
      vw,
      vh,
      cam,
    );
    expect(renderer.screenToBuildingId(kontorRoofScreen.x, kontorRoofScreen.y, vw, vh, cam)).toBe(
      kontor.id,
    );

    // The mast remains pickable with the sails gathered in port.
    const traderSailScreen = projectWorldToScreen(
      renderer,
      new THREE.Vector3(state.trader.x + 0.2, 1.9, state.trader.y),
      vw,
      vh,
      cam,
    );
    expect(renderer.screenHitsTrader(traderSailScreen.x, traderSailScreen.y, vw, vh, cam)).toBe(
      true,
    );

    // Clicking open ocean away from buildings/trader returns null / false
    const openSeaScreen = projectWorldToScreen(
      renderer,
      new THREE.Vector3(kc.x - 7, 0.2, kc.y + 8),
      vw,
      vh,
      cam,
    );
    expect(renderer.screenToBuildingId(openSeaScreen.x, openSeaScreen.y, vw, vh, cam)).toBeNull();
    expect(renderer.screenHitsTrader(openSeaScreen.x, openSeaScreen.y, vw, vh, cam)).toBe(false);

    // When trader is away, screenHitsTrader is always false
    state.trader.phase = "away";
    renderer.render(
      state,
      cam,
      { selectedTool: null, previewPos: null, selectedBuildingId: null },
      1016,
    );
    expect(renderer.screenHitsTrader(traderSailScreen.x, traderSailScreen.y, vw, vh, cam)).toBe(
      false,
    );

    renderer.dispose();
    expect(capturedRendererConfig.disposed).toBe(true);
  });

  it("shows Kontor coastal beacon extension when harborStage >= 5 and hides/disposes it below 5", () => {
    const renderer = new ThreeIslandRenderer(dummyCanvas);
    const state = createInitialState(1492) as GameState & {
      stats: GameState["stats"] & { harborStage?: number };
    };
    const kontor = getKontor(state)!;
    const kc = buildingCenter(kontor);
    const cam = makeTestCamera(kc.x, kc.y, 18);
    const emptyOverlay = { selectedTool: null, previewPos: null, selectedBuildingId: null };

    // Missing harborStage defaults to 0 -> no beacon
    renderer.render(state, cam, emptyOverlay, 100);
    const scene = (renderer as unknown as { scene: THREE.Scene }).scene;
    expect(scene.getObjectByName("kontor-beacon-extension")).toBeUndefined();

    // Stage 4 -> still no beacon
    state.stats.harborStage = 4;
    renderer.render(state, cam, emptyOverlay, 200);
    expect(scene.getObjectByName("kontor-beacon-extension")).toBeUndefined();

    // Stage 5 -> coastal beacon appears as Kontor extension and is pickable as Kontor
    state.stats.harborStage = 5;
    renderer.render(state, cam, emptyOverlay, 300);
    const ext = scene.getObjectByName("kontor-beacon-extension");
    expect(ext).toBeDefined();

    const beaconOffset = kontorBeaconOffset(state, kc, kontor.id);
    const towerScreen = projectWorldToScreen(
      renderer,
      new THREE.Vector3(
        kc.x + beaconOffset.x,
        LAND_ELEVATION + 2.2,
        kc.y + beaconOffset.z,
      ),
      1280,
      720,
      cam,
    );
    expect(renderer.screenToBuildingId(towerScreen.x, towerScreen.y, 1280, 720, cam)).toBe(
      kontor.id,
    );

    // Drop back below 5 -> beacon removed cleanly
    state.stats.harborStage = 2;
    renderer.render(state, cam, emptyOverlay, 400);
    expect(scene.getObjectByName("kontor-beacon-extension")).toBeUndefined();

    renderer.dispose();
  });

  it("extends a paused placement grid immediately after surveying the island", () => {
    const renderer = new ThreeIslandRenderer(dummyCanvas);
    const state = createInitialState(1492);
    const kc = buildingCenter(getKontor(state)!);
    const cam = makeTestCamera(kc.x, kc.y, 18);
    const { buildGridGroup } = renderer as unknown as { buildGridGroup: THREE.Group };
    function gridSize() {
      renderer.render(state, cam, { selectedTool: "house", previewPos: null, selectedBuildingId: null }, 0);
      return (buildGridGroup.children[0] as THREE.LineSegments).geometry.getAttribute("position").count;
    }
    const before = gridSize();
    state.discoveries = ["depots", "axles", "survey"];
    expect(gridSize()).toBeGreaterThan(before);
    renderer.dispose();
  });

  it("refreshes translucent placement ghost and fishery anchor hints accurately when resources change", () => {
    const renderer = new ThreeIslandRenderer(dummyCanvas);
    const state = createInitialState(1492);
    const kontor = getKontor(state)!;
    const kc = buildingCenter(kontor);
    const cam = makeTestCamera(kc.x, kc.y, 18);
    const scene = (renderer as unknown as { scene: THREE.Scene }).scene;

    // Find a valid house spot
    let houseSpot = { x: kontor.x, y: kontor.y - 4 };
    for (let dy = -6; dy <= -2; dy++) {
      for (let dx = -3; dx <= 4; dx++) {
        if (canPlaceBuilding(state, "house", kontor.x + dx, kontor.y + dy).ok) {
          houseSpot = { x: kontor.x + dx, y: kontor.y + dy };
          break;
        }
      }
    }

    // Drain gold so house placement is currently invalid
    state.gold = 0;
    const overlay = {
      selectedTool: "house" as const,
      previewPos: houseSpot,
      selectedBuildingId: null,
    };
    renderer.render(state, cam, overlay, 100);

    const invalidGhost = scene.getObjectByName("placement-ghost-invalid");
    expect(invalidGhost).toBeDefined();
    invalidGhost!.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        expect(m.castShadow).toBe(false);
        const mat = m.material as THREE.MeshStandardMaterial;
        expect(mat.transparent).toBe(true);
        expect(mat.opacity).toBeLessThan(0.8);
      }
    });

    // Restore gold WITHOUT changing overlay object -> overlay MUST refresh to valid!
    state.gold = 500;
    renderer.render(state, cam, overlay, 200);
    expect(scene.getObjectByName("placement-ghost-invalid")).toBeUndefined();
    expect(scene.getObjectByName("placement-ghost-valid")).toBeDefined();

    // Selecting fishery displays fishery anchor hints
    renderer.render(
      state,
      cam,
      { selectedTool: "fishery", previewPos: null, selectedBuildingId: null },
      300,
    );
    const fisheryHints = scene.getObjectByName("fishery-anchor-hints") as
      | THREE.InstancedMesh
      | undefined;
    expect(fisheryHints).toBeDefined();
    expect(fisheryHints!.count).toBeGreaterThan(0);

    renderer.dispose();
  });

  it("keeps the original roads when a pending street plan arrives", () => {
    const renderer = new ThreeIslandRenderer(dummyCanvas);
    const state = createInitialState(1492);
    const road = state.buildings.find(b => b.type === "road")!;
    const cam = makeTestCamera(road.x, road.y, 7);
    const overlay = { selectedTool: null, previewPos: null, selectedBuildingId: null };
    const scene = (renderer as unknown as { scene: THREE.Scene }).scene;
    renderer.setStreetFrame(null, true);
    renderer.render(state, cam, overlay, 0);
    const curbs = scene.getObjectByName("stone-street-curbs");
    expect(curbs).toBeDefined();
    renderer.setStreetFrame({
      walkers: new Float32Array(), routines: new Uint32Array(),
      purchased: () => false, slot: 0, fraction: 0, cartFraction: 0,
    });
    renderer.render(state, cam, overlay, 16);
    expect(scene.getObjectByName("stone-street-curbs")).toBe(curbs);
    renderer.setStreetFrame(null, true);
    renderer.render(state, cam, overlay, 32);
    expect(scene.getObjectByName("stone-street-curbs")).toBe(curbs);
    renderer.dispose();
  });

  it("poses the scheduled traffic together, keeps stopped carts still and restores a loaded cart on pause", () => {
    const renderer = new ThreeIslandRenderer(dummyCanvas);
    const state = createInitialState(1492);
    const quay = getKontor(state)!;
    const {x,y:z} = state.buildings.find(b => b.type === "road")!;
    const cam = makeTestCamera(x,z,7);
    const overlay = { selectedTool: null, previewPos: null, selectedBuildingId: null };
    const frame = {
      walkers:new Float32Array([0,x-.125,z+.375,x+.125,z+.375]),
      routines:new Uint32Array([quay.id,quay.id,quay.id+1,0,10,20,30,40,50,60]),
      purchased:()=>true,
      slot:52, fraction:.5, cartFraction:.25, focus:{x,z},
    };
    const cart = {id:9,x:x-.5,z,nx:x+.5,nz:z,horizontal:true,arrived:false};
    renderer.setStreetFrame({...frame,carts:[cart]});
    renderer.render(state,cam,overlay,0);
    const actor = renderer.pedestrians.find(p => p.active && p.activity === "walking")!;
    expect(actor.x).toBe(x);
    expect(actor.z).toBe(z+.375);
    expect(actor.prop).toBe("basket");
    const clothes = actor.appearance;
    const scene = (renderer as unknown as {scene:THREE.Scene}).scene;
    expect(scene.getObjectByName("traveller-ring")!.visible).toBe(true);
    expect(scene.getObjectByName("stone-street-curbs")).toBeTruthy();
    expect(renderer.carrierPosition(cart.id)!.displayX).toBe(x-.25);
    expect(renderer.carrierPosition(cart.id)!.displayYaw).toBeCloseTo(Math.PI/2);
    renderer.setStreetFrame({...frame,carts:[{...cart,nx:cart.x,stationary:true}]});
    renderer.render(state,cam,overlay,100);
    const paused = {...renderer.carrierPosition(cart.id)!};
    renderer.render(state,cam,overlay,180);
    expect(renderer.carrierPosition(cart.id)!.moveElapsed).toBe(paused.moveElapsed);
    expect(renderer.carrierPosition(cart.id)!.displayX).toBe(cart.x);
    renderer.setStreetFrame({...frame,carts:[],purchased:()=>false,routines:frame.routines.slice()});
    renderer.render(state,cam,overlay,200);
    expect(renderer.carrierPosition(cart.id)).toBeUndefined();
    expect(actor.prop).toBe("none");
    expect(actor.appearance).toEqual(clothes);
    state.carts.push({id:9,role:"supply",homeBuildingId:quay.id,targetBuildingId:quay.id,
      good:"wood",amount:2,state:"to_target",path:[{x,y:z},{x:x+1,y:z}],pathIndex:0,
      stepProgress:.25,x:x+.25,y:z});
    renderer.setStreetFrame(frame);
    renderer.render(state,cam,overlay,200);
    expect(renderer.carrierPosition(cart.id)!.displayX).toBe(x+.25);
    renderer.setStreetFrame(null);
    renderer.render(state,cam,overlay,200);
    expect(scene.getObjectByName("stone-street-curbs")).toBeUndefined();
    expect(scene.getObjectByName("traveller-ring")!.visible).toBe(false);
    renderer.dispose();
  });

  it("updates reused building positions on new island and smoothly interpolates carts between ticks", () => {
    const renderer = new ThreeIslandRenderer(dummyCanvas);
    const stateA = createInitialState(1492);
    const kontorA = getKontor(stateA)!;
    const kcA = buildingCenter(kontorA);
    const cam = makeTestCamera(kcA.x, kcA.y, 18);
    const emptyOverlay = { selectedTool: null, previewPos: null, selectedBuildingId: null };

    // Add a carrier cart to verify smooth inter-tick motion
    stateA.carts.push({
      id: 1,
      role: "collect",
      homeBuildingId: kontorA.id,
      targetBuildingId: kontorA.id,
      good: "wood",
      amount: 2,
      state: "to_home",
      path: [
        { x: kontorA.x + 1, y: kontorA.y - 1 },
        { x: kontorA.x + 1, y: kontorA.y - 2 },
      ],
      pathIndex: 0,
      stepProgress: 0,
      x: kontorA.x + 1,
      y: kontorA.y - 1,
    });

    renderer.render(stateA, cam, emptyOverlay, 1000);

    // Advance cart simulation position by 1 tile and render half a tick later (125ms at 1x speed)
    stateA.carts[0]!.y = kontorA.y - 2;
    renderer.render(stateA, cam, emptyOverlay, 1060); // 60ms elapsed
    renderer.render(stateA, cam, emptyOverlay, 1125); // 125ms elapsed -> halfway through 250ms tick!

    const fleet = (renderer as unknown as { fleet: {group:THREE.Group} }).fleet;
    const bed = fleet.group.children[0] as THREE.InstancedMesh;
    const transform = new THREE.Matrix4();
    bed.getMatrixAt(0, transform);
    const z=new THREE.Vector3().setFromMatrixPosition(transform).z;
    expect(bed.count).toBe(1);
    // Allow for the cart bed offset as it turns halfway through a tick.
    expect(z).toBeLessThan(kontorA.y - 1.1);
    expect(z).toBeGreaterThan(kontorA.y - 1.9);

    // Switch to a brand-new island with a different seed where Kontor id=1 sits elsewhere
    let stateB = createInitialState(7777);
    for (let s = 2000; s < 2100; s++) {
      const candidate = createInitialState(s);
      const kb = getKontor(candidate)!;
      if (kb.x !== kontorA.x || kb.y !== kontorA.y) {
        stateB = candidate;
        break;
      }
    }
    const kontorB = getKontor(stateB)!;
    const kcB = buildingCenter(kontorB);
    expect(kontorB.id).toBe(kontorA.id); // Same ID (1) reused!

    renderer.render(stateB, makeTestCamera(kcB.x, kcB.y, 18), emptyOverlay, 1200);

    const buildingGroup = (renderer as unknown as { buildingGroup: THREE.Group }).buildingGroup;
    const kontorObj = buildingGroup.children.find((c) => c.userData.buildingId === kontorB.id);
    expect(kontorObj).toBeDefined();
    expect(kontorObj!.position.x).toBeCloseTo(kcB.x, 4);
    expect(kontorObj!.position.z).toBeCloseTo(kcB.y, 4);

    renderer.dispose();
  });
});

describe("Fishery coast orientation", () => {
  const dummyCanvas = {} as HTMLCanvasElement;

  it("floats the built and previewed fishery boat on an adjacent water tile", () => {
    const renderer = new ThreeIslandRenderer(dummyCanvas);
    const state = createInitialState(1492);
    state.gold = 5000;
    state.goods.wood = 200;
    state.goods.tools = 50;
    const kontor = getKontor(state)!;
    const kc = buildingCenter(kontor);
    const cam = makeTestCamera(kc.x, kc.y, 18);
    const scene = (renderer as unknown as { scene: THREE.Scene }).scene;

    let spot: { x: number; y: number } | null = null;
    for (let y = 0; y < state.mapHeight - 1 && !spot; y++) {
      for (let x = 0; x < state.mapWidth - 1; x++) {
        if (canPlaceBuilding(state, "fishery", x, y).ok) {
          spot = { x, y };
          break;
        }
      }
    }
    expect(spot).not.toBeNull();

    const boatWorld = (root: THREE.Object3D): THREE.Vector3 => {
      const boat = root.getObjectByName("fishery-boat");
      expect(boat).toBeDefined();
      expect(boat!.visible).toBe(true);
      root.updateMatrixWorld(true);
      return boat!.getWorldPosition(new THREE.Vector3());
    };
    const expectOnWater = (p: THREE.Vector3): void => {
      const tile = state.tiles[Math.round(p.z) * state.mapWidth + Math.round(p.x)];
      expect(tile?.terrain === "shallow_water" || tile?.terrain === "deep_water").toBe(true);
      expect(Math.abs(p.y)).toBeLessThan(0.15);
    };

    // Translucent preview first
    renderer.render(
      state,
      cam,
      { selectedTool: "fishery", previewPos: spot, selectedBuildingId: null },
      100,
    );
    const ghost = scene.getObjectByName("placement-ghost-valid");
    expect(ghost).toBeDefined();
    const ghostBoat = boatWorld(ghost!);
    expectOnWater(ghostBoat);

    // Built fishery matches the preview
    const res = placeBuilding(state, "fishery", spot!.x, spot!.y);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    res.building.buildProgress = 100;
    const emptyOverlay = { selectedTool: null, previewPos: null, selectedBuildingId: null };
    renderer.render(state, cam, emptyOverlay, 200);
    let built: THREE.Object3D | undefined;
    scene.traverse((o) => {
      if (o.userData.buildingId === res.building.id && !built) built = o;
    });
    expect(built).toBeDefined();
    const builtBoat = boatWorld(built!);
    expectOnWater(builtBoat);
    expect(builtBoat.x).toBeCloseTo(ghostBoat.x, 1);
    expect(builtBoat.z).toBeCloseTo(ghostBoat.z, 1);

    // All four manual directions must leave the skiff at its mooring.
    for (const facing of [1, 2, 3, 0, undefined] as const) {
      res.building.facing = facing;
      renderer.render(state, cam, { ...emptyOverlay, selectedBuildingId: res.building.id }, 200);
      const mooring = boatWorld(scene);
      expect(mooring.distanceTo(builtBoat)).toBeCloseTo(0);
      if (facing !== undefined) {
        expect(scene.getObjectByName("building-facing")!.rotation.y).toBeCloseTo(facing * Math.PI / 2);
      }
    }

    renderer.dispose();
  });
});

describe("Building grounding on sand", () => {
  const dummyCanvas = {} as HTMLCanvasElement;

  it("seats houses on sloping sand with a foundation skirt, and the preview matches", () => {
    const renderer = new ThreeIslandRenderer(dummyCanvas);
    const state = createInitialState(1492);
    state.gold = 5000;
    state.goods.wood = 200;
    state.goods.tools = 50;
    const kontor = getKontor(state)!;
    const kc = buildingCenter(kontor);
    const cam = makeTestCamera(kc.x, kc.y, 18);
    const scene = (renderer as unknown as { scene: THREE.Scene }).scene;
    const emptyOverlay = { selectedTool: null, previewPos: null, selectedBuildingId: null };
    renderer.render(state, cam, emptyOverlay, 50);

    let spot: { x: number; y: number } | null = null;
    for (let y = 0; y < state.mapHeight - 1 && !spot; y++) {
      for (let x = 0; x < state.mapWidth - 1; x++) {
        const sandy = [0, 1, 2, 3].some(
          (i) => state.tiles[(y + (i >> 1)) * state.mapWidth + x + (i & 1)]?.terrain === "sand",
        );
        if (sandy && canPlaceBuilding(state, "house", x, y).ok) {
          spot = { x, y };
          break;
        }
      }
    }
    expect(spot).not.toBeNull();

    renderer.render(
      state,
      cam,
      { selectedTool: "house", previewPos: spot, selectedBuildingId: null },
      100,
    );
    const ghost = scene.getObjectByName("placement-ghost-valid")!;
    const ghostY = ghost.position.y;
    const ghostSkirt = ghost.getObjectByName("ground-skirt");

    const res = placeBuilding(state, "house", spot!.x, spot!.y);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    res.building.buildProgress = 100;
    renderer.render(state, cam, emptyOverlay, 200);
    let built: THREE.Object3D | undefined;
    scene.traverse((o) => {
      if (o.userData.buildingId === res.building.id && !built) built = o;
    });
    expect(built).toBeDefined();
    expect(built!.position.y).toBeCloseTo(ghostY, 5);
    // Sand sits well below the meadow plateau, so the house no longer floats at meadow height
    expect(built!.position.y).toBeLessThan(LAND_ELEVATION + 0.1);

    const skirt = built!.getObjectByName("ground-skirt") as THREE.Mesh | undefined;
    expect(Boolean(skirt)).toBe(Boolean(ghostSkirt));
    if (skirt) {
      skirt.geometry.computeBoundingBox();
      const skirtBottom = built!.position.y + skirt.position.y + skirt.geometry.boundingBox!.min.y;
      expect(skirtBottom).toBeLessThan(built!.position.y - 0.08);
    }

    renderer.dispose();
  });
});

describe("Opening harbour transparent draw order", () => {
  const dummyCanvas = {} as HTMLCanvasElement;

  it("keeps all above-water transparent layers after water and prevents camera-relative order flips during orbit", () => {
    const renderer = new ThreeIslandRenderer(dummyCanvas);
    const state = createInitialState(1492);
    const kontor = getKontor(state)!;
    const kc = buildingCenter(kontor);
    state.stats.harborStage = 5;
    state.trader.phase = "docked";
    state.trader.x = kc.x - 1.5;
    state.trader.y = kc.y + 3.6;

    const cam = makeTestCamera(kc.x, kc.y, 23);
    const overlay = { selectedTool: null, previewPos: null, selectedBuildingId: null };
    renderer.resize(1180, 820);
    renderer.render(state, cam, overlay, 1000);

    const internal = renderer as unknown as {
      scene: THREE.Scene;
      camera: THREE.PerspectiveCamera;
      terrainRig: {
        waterMesh: THREE.Mesh;
        rippleMesh?: THREE.Mesh;
        foamMesh?: THREE.Mesh;
        sparkleMesh?: THREE.InstancedMesh;
      };
    };
    const { scene, terrainRig } = internal;
    const waterOrder = terrainRig.waterMesh.renderOrder;
    expect(waterOrder).toBe(1);

    // Every transparent renderable (except sky stars and water itself) must draw strictly after waterMesh
    // because waterMesh writes depth at renderOrder 1.
    const transparents: Array<{ obj: THREE.Object3D; mat: THREE.Material }> = [];
    scene.updateMatrixWorld(true);
    scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points)) return;
      if (obj.layers.mask === 2) return;
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (!mat || !mat.transparent) return;
      // Ignore retired per-building local smoke puffs hidden under Kontor (replaced by SmokePool)
      if (obj.parent?.name === "kontor-smoke") return;
      transparents.push({ obj, mat });
    });

    expect(transparents.length).toBeGreaterThan(10);
    for (const { obj } of transparents) {
      if (obj === terrainRig.waterMesh) continue;
      if (obj.name === "night-stars") {
        expect(obj.renderOrder).toBeLessThan(waterOrder);
      } else {
        expect(obj.renderOrder).toBeGreaterThan(waterOrder);
      }
    }

    // Coastal foam must always draw above outer coastal ripples, and chimney smoke above water/bay
    if (terrainRig.rippleMesh && terrainRig.foamMesh) {
      expect(terrainRig.foamMesh.renderOrder).toBeGreaterThan(terrainRig.rippleMesh.renderOrder);
    }
    const smoke = scene.getObjectByName("chimney-smoke-puffs");
    expect(smoke).toBeDefined();
    expect(smoke!.renderOrder).toBeGreaterThan(waterOrder);

    // Verify no non-commutative transparent layer pair (any pair where at least one is non-additive)
    // shares a renderOrder with distinct bounding-sphere centers that would flip during a 360° orbit.
    const worldCenter = (obj: THREE.Object3D): THREE.Vector3 => {
      const target = new THREE.Vector3();
      const inst = obj as THREE.InstancedMesh;
      const mesh = obj as THREE.Mesh;
      if (inst.boundingSphere !== undefined) {
        if (inst.boundingSphere === null) inst.computeBoundingSphere();
        target.copy(inst.boundingSphere!.center);
      } else {
        if (mesh.geometry.boundingSphere === null) mesh.geometry.computeBoundingSphere();
        target.copy(mesh.geometry.boundingSphere!.center);
      }
      return target.applyMatrix4(obj.matrixWorld);
    };

    const proj = new THREE.Matrix4();
    const prevSign = new Map<string, number>();
    let flips = 0;
    for (let step = 0; step < 72; step++) {
      cam.yaw = (step / 72) * Math.PI * 2;
      renderer.syncCamera(cam);
      internal.camera.matrixWorldInverse.copy(internal.camera.matrixWorld).invert();
      proj.multiplyMatrices(internal.camera.projectionMatrix, internal.camera.matrixWorldInverse);

      const zs = transparents.map(({ obj }) => worldCenter(obj).applyMatrix4(proj).z);
      for (let i = 0; i < transparents.length; i++) {
        for (let j = i + 1; j < transparents.length; j++) {
          const a = transparents[i]!;
          const b = transparents[j]!;
          if (a.obj.renderOrder !== b.obj.renderOrder) continue;
          // Additive meshes sharing a tier (e.g. twin lighthouse beam cones) commute mathematically.
          if (a.mat.blending === THREE.AdditiveBlending && b.mat.blending === THREE.AdditiveBlending) continue;
          const diff = zs[j]! - zs[i]!;
          const s = diff > 1e-7 ? 1 : diff < -1e-7 ? -1 : 0;
          const key = `${i}:${j}`;
          if (prevSign.has(key) && s !== 0 && prevSign.get(key) !== s) flips++;
          if (s !== 0) prevSign.set(key, s);
        }
      }
    }
    expect(flips).toBe(0);

    renderer.dispose();
  });
});
