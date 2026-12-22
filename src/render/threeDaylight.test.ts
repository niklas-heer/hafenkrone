import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { buildingCenter } from "../engine/pathfinding.ts";
import {
  canPlaceBuilding,
  createInitialState,
  getKontor,
  placeBuilding,
} from "../engine/simulation.ts";
import type { GameState } from "../engine/types.ts";
import {
  createDaylightSample,
  getDaylightPhase,
  normalizeLightHour,
  sampleDaylight,
} from "./threeDaylight.ts";
import { LAND_ELEVATION, type TerrainRig } from "./threeTerrain.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

const { capturedRendererConfig } = vi.hoisted(() => ({
  capturedRendererConfig: {
    disposed: false,
    renderCalls: 0,
  },
}));

vi.mock("three", async (importOriginal) => {
  const actual = await importOriginal<typeof import("three")>();
  class MockWebGLRenderer {
    public shadowMap = { enabled: false, type: 0 };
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

import { type Camera3D, ThreeIslandRenderer } from "./threeRenderer.ts";

function makeTestCamera(targetX: number, targetZ: number, distance = 18): Camera3D {
  return {
    targetX,
    targetZ,
    distance,
    yaw: Math.PI * 0.25,
    pitchOffset: 0,
  };
}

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

function colorDistance(a: THREE.Color, b: THREE.Color): number {
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
}

describe("Daylight sampling, phases, and 24-hour continuity", () => {
  it("normalizes hours and classifies 05-08 dawn, 08-17 day, 17-20 dusk, and 20-05 night", () => {
    expect(normalizeLightHour(10)).toBe(10);
    expect(normalizeLightHour(24)).toBe(0);
    expect(normalizeLightHour(26.5)).toBeCloseTo(2.5, 6);
    expect(normalizeLightHour(-2)).toBeCloseTo(22, 6);
    expect(normalizeLightHour(Number.NaN)).toBe(10);
    expect(normalizeLightHour(Number.POSITIVE_INFINITY)).toBe(10);

    expect(getDaylightPhase(0)).toBe("night");
    expect(getDaylightPhase(4.99)).toBe("night");
    expect(getDaylightPhase(5)).toBe("dawn");
    expect(getDaylightPhase(7.99)).toBe("dawn");
    expect(getDaylightPhase(8)).toBe("day");
    expect(getDaylightPhase(10)).toBe("day");
    expect(getDaylightPhase(16.99)).toBe("day");
    expect(getDaylightPhase(17)).toBe("dusk");
    expect(getDaylightPhase(19.99)).toBe("dusk");
    expect(getDaylightPhase(20)).toBe("night");
    expect(getDaylightPhase(23.99)).toBe("night");
  });

  it("keeps the 10:00 baseline: clear pale haze, unlit windows and the original shadow angle", () => {
    const s = sampleDaylight(10);
    expect(s.phase).toBe("day");
    expect(s.nightFactor).toBe(0);
    expect(s.beaconGlow).toBe(0);
    expect(s.starOpacity).toBe(0);
    expect(s.exposure).toBeCloseTo(1.07, 3);
    expect(s.keyIntensity).toBeCloseTo(2.05, 3);
    expect(s.hemiIntensity).toBeCloseTo(0.96, 3);
    expect(s.fillIntensity).toBeCloseTo(0.63, 3);
    expect(s.windowEmissiveIntensity).toBeCloseTo(0.06, 3);
    expect(s.fogColor.getHex()).toBe(0xc6dce6);
    expect(s.keyOffset.x).toBeCloseTo(-18, 1);
    expect(s.keyOffset.y).toBeCloseTo(27.5, 1);
    expect(s.keyOffset.z).toBeCloseTo(-14, 1);
    expect(s.fillPosition.x).toBeCloseTo(6, 1);
    expect(s.fillPosition.y).toBeCloseTo(2, 1);
    expect(s.fillPosition.z).toBeCloseTo(10, 1);
  });

  it("is continuous across midnight and produces distinct dawn, day, dusk, and readable moonlit night palettes", () => {
    const beforeMid = sampleDaylight(23.98);
    const afterMid = sampleDaylight(0.02);
    expect(colorDistance(beforeMid.keyColor, afterMid.keyColor)).toBeLessThan(0.01);
    expect(colorDistance(beforeMid.fogColor, afterMid.fogColor)).toBeLessThan(0.01);
    expect(colorDistance(beforeMid.skyHorizon, afterMid.skyHorizon)).toBeLessThan(0.01);
    expect(beforeMid.keyOffset.distanceTo(afterMid.keyOffset)).toBeLessThan(0.35);
    expect(Math.abs(beforeMid.windowEmissiveIntensity - afterMid.windowEmissiveIntensity)).toBeLessThan(0.02);

    // Smoothness & safe shadow elevation across all 24 hours
    const prev = sampleDaylight(0, createDaylightSample());
    const cur = createDaylightSample();
    for (let step = 1; step <= 96; step++) {
      const h = (step * 0.25) % 24;
      sampleDaylight(h, cur);
      expect(cur.keyOffset.y).toBeGreaterThan(12);
      expect(Number.isFinite(cur.keyIntensity)).toBe(true);
      expect(cur.keyOffset.distanceTo(prev.keyOffset)).toBeLessThan(3.0);
      expect(Math.abs(cur.keyIntensity - prev.keyIntensity)).toBeLessThan(0.25);
      expect(colorDistance(cur.fogColor, prev.fogColor)).toBeLessThan(0.18);
      sampleDaylight(h, prev);
    }

    const dawn = sampleDaylight(6.75);
    const day = sampleDaylight(10);
    const dusk = sampleDaylight(18);
    const night = sampleDaylight(0);

    // Warm amber dawn & dusk
    expect(dawn.keyColor.r).toBeGreaterThan(dawn.keyColor.b);
    expect(dawn.skyGlowStrength).toBeGreaterThan(0.5);
    expect(dusk.keyColor.r).toBeGreaterThan(dusk.keyColor.b);
    expect(dusk.skyGlowStrength).toBeGreaterThan(0.5);

    // Cool luminous moonlit night: readable intensity, blue-silver moonlight & lunar glints, warm windows
    expect(night.keyColor.b).toBeGreaterThan(night.keyColor.r);
    expect(night.hemiSky.b).toBeGreaterThan(night.hemiSky.r);
    expect(night.sparkleColor.b).toBeGreaterThan(night.sparkleColor.r);
    expect(night.hemiIntensity).toBeGreaterThanOrEqual(0.55);
    expect(night.keyIntensity).toBeGreaterThanOrEqual(0.8);
    expect(night.windowEmissiveIntensity).toBeGreaterThan(day.windowEmissiveIntensity * 4);
    expect(night.starOpacity).toBeGreaterThan(0.5);
    expect(night.beaconGlow).toBe(1);

    // Shadow direction moves meaningfully between dawn, day, dusk, and night
    expect(dawn.keyOffset.distanceTo(day.keyOffset)).toBeGreaterThan(15);
    expect(day.keyOffset.distanceTo(dusk.keyOffset)).toBeGreaterThan(25);
    expect(dusk.keyOffset.distanceTo(night.keyOffset)).toBeGreaterThan(20);
  });
});

describe("ThreeIslandRenderer daylight integration, selection invariance, and resource safety", () => {
  const dummyCanvas = {} as HTMLCanvasElement;

  it("updates lighting, shared window glow, lunar glints, sky/stars, and Stage 5 lighthouse night illumination without per-building lights", () => {
    const renderer = new ThreeIslandRenderer(dummyCanvas);
    const state = createInitialState(1492) as GameState & {
      stats: GameState["stats"] & { harborStage?: number };
    };
    state.gold = 5000;
    state.goods.wood = 200;
    state.goods.tools = 50;
    state.stats.harborStage = 5;

    const kontor = getKontor(state)!;
    // Place multiple houses so we verify zero per-building lights are added
    let placed = 0;
    for (let dy = -7; dy <= -2 && placed < 3; dy++) {
      for (let dx = -4; dx <= 5 && placed < 3; dx++) {
        if (canPlaceBuilding(state, "house", kontor.x + dx, kontor.y + dy).ok) {
          const r = placeBuilding(state, "house", kontor.x + dx, kontor.y + dy);
          if (r.ok) {
            r.building.buildProgress = 100;
            placed++;
          }
        }
      }
    }
    expect(placed).toBeGreaterThanOrEqual(2);

    const kc = buildingCenter(kontor);
    const cam = makeTestCamera(kc.x, kc.y, 18);
    const emptyOverlay = { selectedTool: null, previewPos: null, selectedBuildingId: null };

    // Default omitted lightHour equals 10:00 day
    renderer.render(state, cam, emptyOverlay, 1000);
    const internal = renderer as unknown as {
      scene: THREE.Scene;
      sun: THREE.DirectionalLight;
      hemi: THREE.HemisphereLight;
      mats: PaintedMaterialBank;
      terrainRig: TerrainRig;
    };
    const daySunPos = internal.sun.position.clone();
    const dayWindowEmissive = internal.mats.windowGlow.emissiveIntensity;
    const beaconLight = internal.scene.getObjectByName("beacon-night-light") as THREE.PointLight | undefined;
    expect(beaconLight).toBeDefined();
    expect(beaconLight!.intensity).toBe(0);
    expect(internal.terrainRig.starsMesh?.visible).toBe(false);

    // Count all lights in scene: only global hemi, reflected, sun, plus the single Stage 5 beacon light
    let pointLightCount = 0;
    internal.scene.traverse((obj) => {
      if (obj instanceof THREE.PointLight) pointLightCount++;
    });
    expect(pointLightCount).toBe(1);

    // Render at midnight (0.0)
    renderer.render(state, cam, emptyOverlay, 1016, 0);
    expect(internal.sun.position.distanceTo(daySunPos)).toBeGreaterThan(20);
    expect(internal.mats.windowGlow.emissiveIntensity).toBeGreaterThan(dayWindowEmissive * 4);
    expect(beaconLight!.intensity).toBeGreaterThan(3);
    expect(internal.terrainRig.starsMesh?.visible).toBe(true);

    const sparkleMat = internal.terrainRig.sparkleMesh!.material as THREE.MeshBasicMaterial;
    expect(sparkleMat.color.b).toBeGreaterThan(sparkleMat.color.r);

    const waterMat = internal.terrainRig.waterMesh.material as THREE.MeshStandardMaterial;
    expect(waterMat.emissiveIntensity).toBeGreaterThan(0.2);

    // Render at amber dusk (18.0)
    renderer.render(state, cam, emptyOverlay, 1032, 18);
    expect(internal.sun.color.r).toBeGreaterThan(internal.sun.color.b);
    expect(beaconLight!.intensity).toBeGreaterThan(1);
    expect(internal.mats.windowGlow.emissiveIntensity).toBeGreaterThan(dayWindowEmissive * 2);

    // Keep the 10:00 lighting while the clock on the Kontor shows 21:15.
    renderer.render(state, cam, emptyOverlay, 1048, 10, 21.25);
    expect(internal.sun.position.distanceTo(daySunPos)).toBeCloseTo(0);
    expect(internal.scene.getObjectByName("clock-minute")?.rotation.z).toBeCloseTo(-Math.PI / 2);
    expect(internal.scene.getObjectByName("clock-hour")?.rotation.z).toBeCloseTo(-9.25 * Math.PI / 6);

    renderer.dispose();
    expect(capturedRendererConfig.disposed).toBe(true);
  });

  it("keeps 3D building/trader picking and placement overlays unchanged across dawn, day, dusk, and night", () => {
    const renderer = new ThreeIslandRenderer(dummyCanvas);
    const state = createInitialState(1492);
    const kontor = getKontor(state)!;
    const kc = buildingCenter(kontor);

    state.trader.phase = "docked";
    state.trader.x = kc.x - 1.5;
    state.trader.y = kc.y + 3.6;

    let houseSpot = { x: kontor.x, y: kontor.y - 4 };
    for (let dy = -6; dy <= -2; dy++) {
      for (let dx = -3; dx <= 4; dx++) {
        if (canPlaceBuilding(state, "house", kontor.x + dx, kontor.y + dy).ok) {
          houseSpot = { x: kontor.x + dx, y: kontor.y + dy };
          break;
        }
      }
    }

    const cam = makeTestCamera(kc.x, kc.y + 1.5, 16);
    const vw = 1280;
    const vh = 720;
    renderer.resize(vw, vh);

    const overlay = {
      selectedTool: "house" as const,
      previewPos: houseSpot,
      selectedBuildingId: kontor.id,
    };

    const kontorRoofScreen = projectWorldToScreen(
      renderer,
      new THREE.Vector3(kc.x - 0.2, LAND_ELEVATION + 1.7, kc.y - 0.35),
      vw,
      vh,
      cam,
    );
    const traderSailScreen = projectWorldToScreen(
      renderer,
      new THREE.Vector3(state.trader.x + 0.2, 1.9, state.trader.y),
      vw,
      vh,
      cam,
    );

    const scene = (renderer as unknown as { scene: THREE.Scene }).scene;
    for (const hour of [10, 18, 0, 6.5]) {
      renderer.render(state, cam, overlay, 1000 + hour * 100, hour);
      expect(renderer.screenToBuildingId(kontorRoofScreen.x, kontorRoofScreen.y, vw, vh, cam)).toBe(
        kontor.id,
      );
      expect(renderer.screenHitsTrader(traderSailScreen.x, traderSailScreen.y, vw, vh, cam)).toBe(true);
      expect(scene.getObjectByName("placement-ghost-valid")).toBeDefined();
    }

    renderer.dispose();
  });

  it("causes zero per-frame geometry or material churn while sweeping 24 hours and disposes cleanly", () => {
    const renderer = new ThreeIslandRenderer(dummyCanvas);
    const state = createInitialState(1492) as GameState & {
      stats: GameState["stats"] & { harborStage?: number };
    };
    state.stats.harborStage = 5;
    const kontor = getKontor(state)!;
    const kc = buildingCenter(kontor);
    const cam = makeTestCamera(kc.x, kc.y, 18);
    const emptyOverlay = { selectedTool: null, previewPos: null, selectedBuildingId: null };

    // Initial render builds scene resources once
    renderer.render(state, cam, emptyOverlay, 1000, 10);

    const internal = renderer as unknown as {
      scene: THREE.Scene;
      terrainRig: TerrainRig;
      mats: PaintedMaterialBank;
    };

    const snapshotResources = () => {
      const geos = new Set<THREE.BufferGeometry>();
      const mats = new Set<THREE.Material>();
      internal.scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) geos.add(mesh.geometry);
        if (mesh.material) {
          for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
            mats.add(m);
          }
        }
      });
      return { geos, mats };
    };

    // The market people arrive one per frame.
    for (let i = 1; i < 6; i++) renderer.render(state, cam, emptyOverlay, 1000 + i, 10);
    const initial = snapshotResources();
    const initialWindowMat = internal.mats.windowGlow;
    const initialSkyGeo = internal.terrainRig.skyMesh!.geometry;
    const initialWaterMat = internal.terrainRig.waterMesh.material;
    const initialStarsGeo = internal.terrainRig.starsMesh!.geometry;

    // Sweep 30 frames through the full 24h cycle including midnight wrap
    for (let i = 0; i < 30; i++) {
      const hour = (10 + i * 0.85) % 24;
      renderer.render(state, cam, emptyOverlay, 1016 + i * 16, hour);
    }

    const after = snapshotResources();
    expect(after.geos.size).toBe(initial.geos.size);
    expect(after.mats.size).toBe(initial.mats.size);
    for (const g of after.geos) expect(initial.geos.has(g)).toBe(true);
    for (const m of after.mats) expect(initial.mats.has(m)).toBe(true);
    expect(internal.mats.windowGlow).toBe(initialWindowMat);
    expect(internal.terrainRig.skyMesh!.geometry).toBe(initialSkyGeo);
    expect(internal.terrainRig.waterMesh.material).toBe(initialWaterMat);
    expect(internal.terrainRig.starsMesh!.geometry).toBe(initialStarsGeo);

    const skyDispose = vi.spyOn(initialSkyGeo, "dispose");
    const starsDispose = vi.spyOn(initialStarsGeo, "dispose");
    const beaconLight = internal.scene.getObjectByName("beacon-night-light") as THREE.PointLight;
    const beaconLightDispose = vi.spyOn(beaconLight, "dispose");

    renderer.dispose();
    expect(skyDispose).toHaveBeenCalledTimes(1);
    expect(starsDispose).toHaveBeenCalledTimes(1);
    expect(beaconLightDispose).toHaveBeenCalledTimes(1);
  });
});
