import * as THREE from "three";
import { BUILDING_DEFS, TICK_MS } from "../engine/buildings.ts";
import { getHarborStage, HARBOR_STAGE_COUNT } from "../engine/harbor.ts";
import { buildingCenter, getTile, isLandTile } from "../engine/pathfinding.ts";
import { canPlaceBuilding, hasAdjacentWater, isWithinTerritory } from "../engine/simulation.ts";
import type { Building, BuildingType, GameState, GridPos } from "../engine/types.ts";
import { fisheryWaterLayout, KONTOR_BEACON_CANDIDATES, QUAY_BEACON, kontorBeaconOffset } from "./coastLayout.ts";
import {
  type AnimatedModel,
  buildBeacon3D,
  buildBuilding3D,
  buildCarrier3D,
  buildConstructionSite3D,
  buildKontorBeaconCauseway,
  buildSeagull3D,
  buildTraderShip3D,
  type Carrier3D,
} from "./threeModels.ts";
import {
  buildGroundDetails,
  buildInstancedForest,
  computeForestHash,
  computeOccupancyHash,
  type InstancedForestLayer,
  type NatureLayer,
  sculptedSurfaceY,
} from "./threeNature.ts";
import {
  animateWater,
  buildThreeTerrain,
  disposeTerrainRig,
  HORIZON_FOG_COLOR,
  LAND_ELEVATION,
  type TerrainRig,
  WATER_LEVEL,
} from "./threeTerrain.ts";
import {
  collectBankMaterials,
  createPaintedMaterialBank,
  disposePaintedMaterialBank,
  type PaintedMaterialBank,
} from "./threeTextures.ts";

export interface Camera3D {
  targetX: number;
  targetZ: number;
  /** Zoom distance from target (6.5 = street close-up, 38 = whole island overview). */
  distance: number;
  /** Orbit azimuth angle in radians (free 360° rotation). */
  yaw: number;
  /** Manual pitch offset added on top of dynamic zoom-tilt (-0.25..0.25 rad). */
  pitchOffset: number;
}

export interface RenderOverlayState {
  selectedTool: BuildingType | "demolish" | null;
  previewPos: GridPos | null;
  selectedBuildingId: number | null;
}

/**
 * Preferred offset of the Harbor Stage 5 coastal lighthouse relative to the Kontor center
 * (seaward-east, clear of the docked trader). The renderer moves it to another spot in the
 * same keep-out zone when this one would stand on land; see `kontorBeaconOffset`.
 */
export const KONTOR_BEACON_LOCAL_OFFSET = KONTOR_BEACON_CANDIDATES[0]!;

/** Height of a pier-like building's deck base (Kontor quay, fishery jetty) above the sea. */
const PIER_GROUND_Y = LAND_ELEVATION - 0.14;
/** Terrain drop under a footprint below which no foundation skirt is needed. */
const SKIRT_MIN_DROP = 0.08;

/** Adds a modest stone foundation below a building so it never floats above sloping sand. */
function addGroundSkirt(group: THREE.Object3D, footprint: number, depth: number, mat: THREE.Material): void {
  const size = footprint * 0.74;
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(size, depth, size), mat);
  skirt.name = "ground-skirt";
  skirt.position.y = 0.02 - depth / 2;
  skirt.receiveShadow = true;
  group.add(skirt);
}

interface BuildingEntry {
  signature: string;
  isSite: boolean;
  groundY: number;
  model: AnimatedModel;
  setProgress?: (pct: number) => void;
  fireMesh?: THREE.Mesh;
}

interface CarrierEntry {
  rig: Carrier3D;
  simX: number;
  simZ: number;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  displayX: number;
  displayZ: number;
  displayYaw: number;
  targetYaw: number;
  moveElapsed: number;
}

interface TraderMotionState {
  initialized: boolean;
  wasVisible: boolean;
  simX: number;
  simZ: number;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  displayX: number;
  displayZ: number;
  moveElapsed: number;
}

interface KontorBeaconEntry {
  key: string;
  wrapper: THREE.Group;
  model: AnimatedModel;
}

const ROAD_DUMMY = new THREE.Object3D();
const HINT_DUMMY = new THREE.Object3D();

/**
 * Safely disposes geometries and non-shared materials/textures in a detached Three.js subtree.
 */
export function disposeObject3D(
  root: THREE.Object3D,
  sharedMaterials: ReadonlySet<THREE.Material>,
): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();
  const disposedTex = new Set<THREE.Texture>();

  root.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) obj.dispose();
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
      disposedGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const matList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of matList) {
        if (sharedMaterials.has(mat) || disposedMats.has(mat)) continue;
        disposedMats.add(mat);
        const std = mat as THREE.MeshStandardMaterial;
        if (std.map && !disposedTex.has(std.map)) {
          disposedTex.add(std.map);
          std.map.dispose();
        }
        mat.dispose();
      }
    }
  });
}

function computeTerritoryHash(state: GameState): number {
  let h = (2166136261 ^ state.seed) >>> 0;
  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i]!;
    if (b.buildProgress >= 100 && BUILDING_DEFS[b.type].influenceRadius !== undefined) {
      h = Math.imul(h ^ ((b.id << 16) ^ (b.x << 8) ^ b.y), 16777619) >>> 0;
    }
  }
  return h;
}

function computePreviewTileMask(state: GameState, tool: BuildingType, pos: GridPos): number {
  const fp = BUILDING_DEFS[tool].footprint;
  let mask = 0;
  let bit = 1;
  for (let dy = 0; dy < fp; dy++) {
    for (let dx = 0; dx < fp; dx++) {
      const tile = getTile(state, pos.x + dx, pos.y + dy);
      if (tile && isLandTile(tile) && tile.buildingId === null) {
        mask |= bit;
      }
      bit <<= 1;
    }
  }
  return mask;
}

function canAffordTool(state: GameState, tool: BuildingType): boolean {
  const cost = BUILDING_DEFS[tool].cost;
  return (
    state.gold >= cost.gold &&
    state.goods.wood >= cost.wood &&
    state.goods.tools >= cost.tools
  );
}

function findBuildingIdOnHierarchy(obj: THREE.Object3D | null): number | null {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (typeof cur.userData?.buildingId === "number") {
      return cur.userData.buildingId;
    }
    cur = cur.parent;
  }
  return null;
}

export class ThreeIslandRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private mats: PaintedMaterialBank;
  private sharedMaterials: Set<THREE.Material>;
  private sun: THREE.DirectionalLight;

  private ghostValidMat: THREE.MeshStandardMaterial;
  private ghostInvalidMat: THREE.MeshStandardMaterial;
  private gridLineMat: THREE.LineBasicMaterial;
  private fisheryHintMat: THREE.MeshBasicMaterial;
  private fireMat: THREE.MeshBasicMaterial;

  private terrainSeed: number | null = null;
  private terrainTiles: GameState["tiles"] | null = null;
  private terrainMapW = 0;
  private terrainMapH = 0;
  private terrainRig: TerrainRig | null = null;
  private lastRenderedTick = -1;
  private lastRenderTimeMs: number | null = null;

  private forestHash = -1;
  private forestGroup = new THREE.Group();
  private forestLayer: InstancedForestLayer | null = null;

  private natureHash = -1;
  private natureGroup = new THREE.Group();
  private natureLayer: NatureLayer | null = null;

  private roadHash = "";
  private roadGroup = new THREE.Group();

  private buildingEntries = new Map<number, BuildingEntry>();
  private buildingGroup = new THREE.Group();
  private kontorBeacon: KontorBeaconEntry | null = null;
  private lastKontorCenterKey = "";

  private carrierEntries = new Map<number, CarrierEntry>();
  private carrierGroup = new THREE.Group();

  private traderShip: AnimatedModel;
  private traderMotion: TraderMotionState = {
    initialized: false,
    wasVisible: false,
    simX: 0,
    simZ: 0,
    fromX: 0,
    fromZ: 0,
    toX: 0,
    toZ: 0,
    displayX: 0,
    displayZ: 0,
    moveElapsed: 0,
  };
  private seagulls: Array<{ model: AnimatedModel; baseX: number; baseZ: number; r: number; speed: number }> = [];

  private buildGridGroup = new THREE.Group();
  private lastBuildGridSig = "";

  private fisheryHintGroup = new THREE.Group();
  private lastFisheryHintSig = "";

  private overlayGroup = new THREE.Group();
  private lastOverlaySig = "";

  private raycaster = new THREE.Raycaster();
  private ndcVec = new THREE.Vector2();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -LAND_ELEVATION);

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(
      typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1,
    );
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.07;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(HORIZON_FOG_COLOR);
    this.scene.fog = new THREE.FogExp2(HORIZON_FOG_COLOR, 0.0064);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.3, 360);

    // Warm golden afternoon European coastal sunlight
    const hemi = new THREE.HemisphereLight(0xeef7ff, 0x7c914f, 0.96);
    this.scene.add(hemi);

    this.sun = new THREE.DirectionalLight(0xfff0d2, 2.05);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 2.2;
    this.sun.shadow.camera.near = 2;
    this.sun.shadow.camera.far = 110;
    const d = 26;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    this.mats = createPaintedMaterialBank();
    this.ghostValidMat = new THREE.MeshStandardMaterial({
      color: 0x7df0a2,
      emissive: 0x227842,
      emissiveIntensity: 0.42,
      roughness: 0.52,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    this.ghostInvalidMat = new THREE.MeshStandardMaterial({
      color: 0xf46d5e,
      emissive: 0x8f2218,
      emissiveIntensity: 0.46,
      roughness: 0.56,
      transparent: true,
      opacity: 0.54,
      depthWrite: false,
    });
    this.gridLineMat = new THREE.LineBasicMaterial({
      color: 0xfff8e4,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    this.fisheryHintMat = new THREE.MeshBasicMaterial({
      color: 0x45e8c8,
      transparent: true,
      opacity: 0.46,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.fireMat = new THREE.MeshBasicMaterial({ color: 0xff621a });

    this.sharedMaterials = collectBankMaterials(this.mats);
    this.sharedMaterials.add(this.ghostValidMat);
    this.sharedMaterials.add(this.ghostInvalidMat);
    this.sharedMaterials.add(this.gridLineMat);
    this.sharedMaterials.add(this.fisheryHintMat);
    this.sharedMaterials.add(this.fireMat);

    this.scene.add(this.forestGroup);
    this.scene.add(this.natureGroup);
    this.scene.add(this.roadGroup);
    this.scene.add(this.buildingGroup);
    this.scene.add(this.carrierGroup);
    this.scene.add(this.buildGridGroup);
    this.scene.add(this.fisheryHintGroup);
    this.scene.add(this.overlayGroup);

    this.traderShip = buildTraderShip3D(this.mats);
    this.scene.add(this.traderShip.group);

    for (let i = 0; i < 4; i++) {
      const bird = buildSeagull3D(this.mats);
      this.scene.add(bird.group);
      this.seagulls.push({
        model: bird,
        baseX: 14 + i * 7,
        baseZ: 28 + (i % 2) * 8,
        r: 4.5 + i * 1.1,
        speed: 0.35 + i * 0.06,
      });
    }
  }

  public resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = Math.max(0.1, width / Math.max(1, height));
    this.camera.updateProjectionMatrix();
  }

  public syncCamera(cam: Camera3D): void {
    // Dynamic pitch: high tactical overview when zoomed out, cozy street angle when zoomed in
    const zoomFrac = Math.max(0, Math.min(1, (cam.distance - 6.5) / 28));
    const basePitch = 0.34 + zoomFrac * 0.5;
    const pitch = Math.max(0.22, Math.min(1.22, basePitch + cam.pitchOffset));

    const horiz = Math.cos(pitch) * cam.distance;
    const vert = Math.sin(pitch) * cam.distance;

    this.camera.position.set(
      cam.targetX + Math.sin(cam.yaw) * horiz,
      LAND_ELEVATION + vert,
      cam.targetZ + Math.cos(cam.yaw) * horiz,
    );
    this.camera.lookAt(cam.targetX, LAND_ELEVATION + 0.35, cam.targetZ);
    this.camera.updateMatrixWorld();

    // Keep shadow frustum centered around the player's current view target for sharp shadows
    this.sun.target.position.set(cam.targetX, LAND_ELEVATION, cam.targetZ);
    this.sun.position.set(cam.targetX - 18, 28, cam.targetZ - 14);
  }

  public screenToGrid(
    clientX: number,
    clientY: number,
    viewportW: number,
    viewportH: number,
    cam: Camera3D,
  ): GridPos {
    if (viewportW <= 0 || viewportH <= 0) {
      return { x: -1, y: -1 };
    }
    this.syncCamera(cam);
    this.setRayFromScreen(clientX, clientY, viewportW, viewportH);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.groundPlane, hit)) {
      return { x: Math.round(hit.x), y: Math.round(hit.z) };
    }
    return { x: -1, y: -1 };
  }

  /**
   * Reliable 3D model raycast picking for placed buildings (including tall roofs,
   * construction sites, and the Kontor's coastal lighthouse extension).
   */
  public screenToBuildingId(
    clientX: number,
    clientY: number,
    viewportW: number,
    viewportH: number,
    cam: Camera3D,
  ): number | null {
    if (viewportW <= 0 || viewportH <= 0) return null;
    this.syncCamera(cam);
    this.buildingGroup.updateMatrixWorld(true);
    this.setRayFromScreen(clientX, clientY, viewportW, viewportH);

    const hits = this.raycaster.intersectObjects(this.buildingGroup.children, true);
    for (let i = 0; i < hits.length; i++) {
      const hitObj = hits[i]!.object;
      if (!hitObj.visible || hitObj.userData?.ignorePick) continue;
      const buildingId = findBuildingIdOnHierarchy(hitObj);
      if (buildingId !== null) {
        return buildingId;
      }
    }
    return null;
  }

  /**
   * Reliable 3D model raycast hit test against the merchant ship (hull, stern, mast, and sail).
   */
  public screenHitsTrader(
    clientX: number,
    clientY: number,
    viewportW: number,
    viewportH: number,
    cam: Camera3D,
  ): boolean {
    if (!this.traderShip.group.visible || viewportW <= 0 || viewportH <= 0) {
      return false;
    }
    this.syncCamera(cam);
    this.traderShip.group.updateMatrixWorld(true);
    this.setRayFromScreen(clientX, clientY, viewportW, viewportH);

    const hits = this.raycaster.intersectObject(this.traderShip.group, true);
    return hits.length > 0;
  }

  public render(
    state: GameState,
    cam: Camera3D,
    overlay: RenderOverlayState,
    timeMs: number,
  ): void {
    const timeSec = timeMs * 0.001;
    const dtSec =
      this.lastRenderTimeMs === null
        ? 0
        : Math.min(0.1, Math.max(0, (timeMs - this.lastRenderTimeMs) * 0.001));
    this.lastRenderTimeMs = timeMs;

    const worldReset =
      this.terrainTiles !== state.tiles ||
      this.terrainSeed !== state.seed ||
      this.terrainMapW !== state.mapWidth ||
      this.terrainMapH !== state.mapHeight ||
      state.tick < this.lastRenderedTick;
    this.lastRenderedTick = state.tick;

    if (worldReset) {
      this.resetDynamicWorldState();
    }

    this.ensureTerrain(state);
    this.ensureForest(state);
    this.ensureGroundDetails(state);
    this.ensureRoads(state);
    this.syncBuildings(state, timeSec);
    this.syncKontorBeacon(state, timeSec);
    this.syncCarriers(state, timeSec, dtSec, worldReset);
    this.syncTraderAndBirds(state, timeSec, dtSec, worldReset);
    this.syncBuildHelpers(state, overlay, timeSec);
    this.syncOverlay(state, overlay);

    if (this.terrainRig) {
      animateWater(this.terrainRig, timeSec);
    }

    if (this.forestLayer) {
      this.forestLayer.canopyGroup.position.x = Math.sin(timeSec * 1.15) * 0.022;
      this.forestLayer.canopyGroup.position.z = Math.cos(timeSec * 0.9) * 0.014;
    }

    if (this.natureLayer) {
      const swayX = Math.sin(timeSec * 1.75) * 0.012;
      for (let i = 0; i < this.natureLayer.swayMeshes.length; i++) {
        this.natureLayer.swayMeshes[i]!.position.x = swayX;
      }
    }

    this.syncCamera(cam);
    this.renderer.render(this.scene, this.camera);
  }

  /** Releases all GPU geometries, materials, textures, and renderer resources. */
  public dispose(): void {
    if (this.terrainRig) {
      this.scene.remove(this.terrainRig.group);
      disposeTerrainRig(this.terrainRig);
      this.terrainRig = null;
    }
    this.clearAndDisposeGroup(this.forestGroup);
    this.forestLayer = null;
    this.clearAndDisposeGroup(this.natureGroup);
    this.natureLayer = null;
    this.clearAndDisposeGroup(this.roadGroup);
    this.clearAndDisposeGroup(this.buildingGroup);
    this.buildingEntries.clear();
    this.kontorBeacon = null;
    this.clearAndDisposeGroup(this.carrierGroup);
    this.carrierEntries.clear();
    this.clearAndDisposeGroup(this.buildGridGroup);
    this.clearAndDisposeGroup(this.fisheryHintGroup);
    this.clearAndDisposeGroup(this.overlayGroup);

    this.scene.remove(this.traderShip.group);
    disposeObject3D(this.traderShip.group, this.sharedMaterials);
    for (const bird of this.seagulls) {
      this.scene.remove(bird.model.group);
      disposeObject3D(bird.model.group, this.sharedMaterials);
    }
    this.seagulls = [];

    disposePaintedMaterialBank(this.mats);
    this.ghostValidMat.dispose();
    this.ghostInvalidMat.dispose();
    this.gridLineMat.dispose();
    this.fisheryHintMat.dispose();
    this.fireMat.dispose();
    this.renderer.dispose();
  }

  private setRayFromScreen(
    clientX: number,
    clientY: number,
    viewportW: number,
    viewportH: number,
  ): void {
    const aspect = Math.max(0.1, viewportW / Math.max(1, viewportH));
    if (Math.abs(this.camera.aspect - aspect) > 1e-4) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    const ndcX = (clientX / viewportW) * 2 - 1;
    const ndcY = -(clientY / viewportH) * 2 + 1;
    this.ndcVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndcVec, this.camera);
  }

  private sampleOverlayY(wx: number, wz: number, lift: number): number {
    if (!this.terrainRig) return LAND_ELEVATION + lift;
    const surf = sculptedSurfaceY(this.terrainRig.sampleHeight(wx, wz));
    return Math.max(WATER_LEVEL + 0.08, surf) + lift;
  }

  /**
   * Base height for a building anchored at (x, y) and the depth of the foundation skirt
   * that hides any gap to lower ground (sand slopes). Shared by built models, construction
   * sites and the placement ghost so the preview matches the result.
   */
  private placementGround(
    type: BuildingType,
    x: number,
    y: number,
  ): { groundY: number; skirtDepth: number } {
    if (type === "kontor" || type === "fishery" || !this.terrainRig) {
      return { groundY: PIER_GROUND_Y, skirtDepth: 0 };
    }
    const fp = BUILDING_DEFS[type].footprint;
    const half = fp / 2 - 0.15;
    const cx = x + (fp - 1) / 2;
    const cz = y + (fp - 1) / 2;
    const n = fp * 2;
    let top = Number.NEGATIVE_INFINITY;
    let bottom = Number.POSITIVE_INFINITY;
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= n; j++) {
        const h = this.sampleOverlayY(cx - half + (i / n) * half * 2, cz - half + (j / n) * half * 2, 0);
        if (h > top) top = h;
        if (h < bottom) bottom = h;
      }
    }
    const drop = top - bottom;
    return { groundY: top, skirtDepth: drop > SKIRT_MIN_DROP ? drop + 0.05 : 0 };
  }

  /** Builds a finished building model; fisheries turn their jetty and boat toward real water. */
  private buildPlacedModel(
    state: GameState,
    type: BuildingType,
    tier: Building["tier"],
    seedId: number,
    x: number,
    y: number,
    groundY: number,
  ): AnimatedModel {
    if (type !== "fishery") return buildBuilding3D(type, tier, this.mats, seedId);
    const layout = fisheryWaterLayout(state, x, y);
    const model = buildBuilding3D(type, tier, this.mats, seedId, {
      boatAlong: layout.boatAlong,
      waterLocalY: WATER_LEVEL - groundY,
      hasWater: layout.hasWater,
    });
    model.group.rotation.y = layout.yaw;
    return model;
  }

  private clearAndDisposeGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children[group.children.length - 1]!;
      group.remove(child);
      disposeObject3D(child, this.sharedMaterials);
    }
  }

  private resetDynamicWorldState(): void {
    this.clearAndDisposeGroup(this.buildGridGroup);
    this.clearAndDisposeGroup(this.fisheryHintGroup);
    // Tear down cached entries so reused IDs on a new island or imported save never retain stale transforms
    for (const entry of this.buildingEntries.values()) {
      this.buildingGroup.remove(entry.model.group);
      disposeObject3D(entry.model.group, this.sharedMaterials);
    }
    this.buildingEntries.clear();

    if (this.kontorBeacon) {
      this.buildingGroup.remove(this.kontorBeacon.wrapper);
      disposeObject3D(this.kontorBeacon.wrapper, this.sharedMaterials);
      this.kontorBeacon = null;
    }

    for (const entry of this.carrierEntries.values()) {
      this.carrierGroup.remove(entry.rig.group);
      disposeObject3D(entry.rig.group, this.sharedMaterials);
    }
    this.carrierEntries.clear();

    this.traderMotion.initialized = false;
    this.traderMotion.wasVisible = false;
    this.lastKontorCenterKey = "";
    this.forestHash = -1;
    this.natureHash = -1;
    this.roadHash = "";
    this.lastBuildGridSig = "";
    this.lastFisheryHintSig = "";
    this.lastOverlaySig = "";
  }

  private ensureTerrain(state: GameState): void {
    if (
      this.terrainTiles === state.tiles &&
      this.terrainSeed === state.seed &&
      this.terrainMapW === state.mapWidth &&
      this.terrainMapH === state.mapHeight &&
      this.terrainRig
    ) {
      return;
    }
    if (this.terrainRig) {
      this.scene.remove(this.terrainRig.group);
      disposeTerrainRig(this.terrainRig);
      this.terrainRig = null;
    }
    this.terrainRig = buildThreeTerrain(state);
    this.terrainTiles = state.tiles;
    this.scene.add(this.terrainRig.group);
    this.terrainSeed = state.seed;
    this.terrainMapW = state.mapWidth;
    this.terrainMapH = state.mapHeight;
    this.forestHash = -1;
    this.natureHash = -1;
    this.roadHash = "";
    this.lastBuildGridSig = "";
    this.lastFisheryHintSig = "";
    this.lastOverlaySig = "";
  }

  private ensureForest(state: GameState): void {
    const hash = computeForestHash(state);
    if (hash === this.forestHash) return;
    this.forestHash = hash;

    this.clearAndDisposeGroup(this.forestGroup);
    const sampleHeight = this.terrainRig
      ? this.terrainRig.sampleHeight
      : () => LAND_ELEVATION;
    this.forestLayer = buildInstancedForest(state, this.mats, sampleHeight);
    this.forestGroup.add(this.forestLayer.group);
  }

  private ensureGroundDetails(state: GameState): void {
    const hash = computeOccupancyHash(state);
    if (hash === this.natureHash) return;
    this.natureHash = hash;

    this.clearAndDisposeGroup(this.natureGroup);
    const sampleHeight = this.terrainRig
      ? this.terrainRig.sampleHeight
      : () => LAND_ELEVATION;
    this.natureLayer = buildGroundDetails(state, sampleHeight);
    this.natureGroup.add(this.natureLayer.group);
  }

  private ensureRoads(state: GameState): void {
    const roads = state.buildings.filter((b) => b.type === "road");
    const hash = `${state.seed}:${roads.map((r) => `${r.x},${r.y}`).join("|")}:${state.buildings.length}`;
    if (hash === this.roadHash) return;
    this.roadHash = hash;

    this.clearAndDisposeGroup(this.roadGroup);
    if (roads.length === 0) return;

    const buildingById = new Map(state.buildings.map((b) => [b.id, b]));
    const armXPositions: Array<{ x: number; z: number }> = [];
    const armZPositions: Array<{ x: number; z: number }> = [];

    const dirs: Array<[number, number, boolean]> = [
      [1, 0, true],
      [-1, 0, true],
      [0, 1, false],
      [0, -1, false],
    ];

    const centerGeo = new THREE.BoxGeometry(0.68, 0.06, 0.68);
    const centers = new THREE.InstancedMesh(centerGeo, this.mats.roadDirt, roads.length);
    centers.receiveShadow = true;

    for (let i = 0; i < roads.length; i++) {
      const r = roads[i]!;
      ROAD_DUMMY.position.set(r.x, LAND_ELEVATION + 0.025, r.y);
      ROAD_DUMMY.rotation.set(0, 0, 0);
      ROAD_DUMMY.scale.setScalar(1);
      ROAD_DUMMY.updateMatrix();
      centers.setMatrixAt(i, ROAD_DUMMY.matrix);

      for (const [dx, dy, isX] of dirs) {
        const nt = getTile(state, r.x + dx, r.y + dy);
        if (nt && nt.buildingId !== null && buildingById.has(nt.buildingId)) {
          const target = isX ? armXPositions : armZPositions;
          target.push({ x: r.x + dx * 0.3, z: r.y + dy * 0.3 });
        }
      }
    }
    centers.instanceMatrix.needsUpdate = true;
    this.roadGroup.add(centers);

    if (armXPositions.length > 0) {
      const armGeoX = new THREE.BoxGeometry(0.55, 0.055, 0.56);
      const armsX = new THREE.InstancedMesh(armGeoX, this.mats.roadDirt, armXPositions.length);
      armsX.receiveShadow = true;
      for (let i = 0; i < armXPositions.length; i++) {
        const p = armXPositions[i]!;
        ROAD_DUMMY.position.set(p.x, LAND_ELEVATION + 0.022, p.z);
        ROAD_DUMMY.updateMatrix();
        armsX.setMatrixAt(i, ROAD_DUMMY.matrix);
      }
      armsX.instanceMatrix.needsUpdate = true;
      this.roadGroup.add(armsX);
    }

    if (armZPositions.length > 0) {
      const armGeoZ = new THREE.BoxGeometry(0.56, 0.055, 0.55);
      const armsZ = new THREE.InstancedMesh(armGeoZ, this.mats.roadDirt, armZPositions.length);
      armsZ.receiveShadow = true;
      for (let i = 0; i < armZPositions.length; i++) {
        const p = armZPositions[i]!;
        ROAD_DUMMY.position.set(p.x, LAND_ELEVATION + 0.022, p.z);
        ROAD_DUMMY.updateMatrix();
        armsZ.setMatrixAt(i, ROAD_DUMMY.matrix);
      }
      armsZ.instanceMatrix.needsUpdate = true;
      this.roadGroup.add(armsZ);
    }
  }

  private syncBuildings(state: GameState, timeSec: number): void {
    const activeIds = new Set<number>();

    for (const b of state.buildings) {
      if (b.type === "road") continue;
      activeIds.add(b.id);

      const isSite = b.buildProgress < 100;
      const sig = `${b.type}:${b.tier}:${isSite ? "site" : "done"}:${b.x},${b.y}`;
      const bc = buildingCenter(b);

      let entry = this.buildingEntries.get(b.id);

      if (!entry || entry.signature !== sig) {
        if (entry) {
          this.buildingGroup.remove(entry.model.group);
          disposeObject3D(entry.model.group, this.sharedMaterials);
        }
        const fp = BUILDING_DEFS[b.type].footprint;
        const { groundY, skirtDepth } = this.placementGround(b.type, b.x, b.y);

        if (isSite) {
          const site = buildConstructionSite3D(this.mats, fp);
          if (skirtDepth > 0) addGroundSkirt(site.group, fp, skirtDepth, this.mats.stoneMasonry);
          site.group.position.set(bc.x, groundY, bc.y);
          site.group.userData.buildingId = b.id;
          this.buildingGroup.add(site.group);
          entry = {
            signature: sig,
            isSite: true,
            groundY,
            model: { group: site.group, animate: site.animate },
            setProgress: site.setProgress,
          };
        } else {
          const model = this.buildPlacedModel(state, b.type, b.tier, b.id, b.x, b.y, groundY);
          if (skirtDepth > 0) addGroundSkirt(model.group, fp, skirtDepth, this.mats.stoneMasonry);
          model.group.position.set(bc.x, groundY, bc.y);
          model.group.userData.buildingId = b.id;
          this.buildingGroup.add(model.group);
          entry = { signature: sig, isSite: false, groundY, model };
        }
        this.buildingEntries.set(b.id, entry);
      } else {
        entry.model.group.position.set(bc.x, entry.groundY, bc.y);
      }

      if (entry.isSite && entry.setProgress) {
        entry.setProgress(b.buildProgress);
      }

      if (!b.paused && !b.onFire) {
        entry.model.animate(timeSec);
      }

      // Fire visual indicator
      if (b.onFire) {
        if (!entry.fireMesh) {
          const fm = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.1, 7), this.fireMat);
          fm.position.y = 1.65;
          entry.model.group.add(fm);
          entry.fireMesh = fm;
        }
        entry.fireMesh.scale.y = 0.85 + Math.sin(timeSec * 15 + b.id) * 0.25;
      } else if (entry.fireMesh) {
        entry.model.group.remove(entry.fireMesh);
        disposeObject3D(entry.fireMesh, this.sharedMaterials);
        entry.fireMesh = undefined;
      }
    }

    for (const [id, entry] of this.buildingEntries) {
      if (!activeIds.has(id)) {
        this.buildingGroup.remove(entry.model.group);
        disposeObject3D(entry.model.group, this.sharedMaterials);
        this.buildingEntries.delete(id);
      }
    }
  }

  private syncKontorBeacon(state: GameState, timeSec: number): void {
    const kontor: Building | undefined = state.buildings.find((b) => b.type === "kontor");
    const stage = getHarborStage(state);
    const desiredKey = kontor && stage >= HARBOR_STAGE_COUNT
      ? `${kontor.id}:${kontor.x},${kontor.y}` : "";

    if (this.kontorBeacon && this.kontorBeacon.key !== desiredKey) {
      this.buildingGroup.remove(this.kontorBeacon.wrapper);
      disposeObject3D(this.kontorBeacon.wrapper, this.sharedMaterials);
      this.kontorBeacon = null;
    }

    if (!this.kontorBeacon && desiredKey && kontor) {
      const bc = buildingCenter(kontor);
      const offset = kontorBeaconOffset(state, bc, kontor.id);
      const wrapper = new THREE.Group();
      wrapper.name = "kontor-beacon-extension";
      wrapper.userData.buildingId = kontor.id;
      wrapper.position.set(bc.x, PIER_GROUND_Y, bc.y);

      // Causeway from the nearest quay edge into the lighthouse plinth
      const startX = Math.max(-1.2, Math.min(1.2, offset.x));
      const startZ = Math.max(-1.2, Math.min(1.2, offset.z));
      const dx = offset.x - startX;
      const dz = offset.z - startZ;
      const span = Math.hypot(dx, dz);
      if (span > 0.6) {
        const endX = offset.x - (dx / span) * 0.5;
        const endZ = offset.z - (dz / span) * 0.5;
        const causeway = buildKontorBeaconCauseway(this.mats);
        causeway.position.set((startX + endX) / 2, 0, (startZ + endZ) / 2);
        causeway.rotation.y = -Math.atan2(dz, dx);
        causeway.scale.x = Math.max(0.5, Math.hypot(endX - startX, endZ - startZ) / 1.15);
        wrapper.add(causeway);
      }

      const model = buildBeacon3D(this.mats);
      if (offset === QUAY_BEACON) model.group.scale.set(0.5, 0.8, 0.5);
      model.group.position.set(offset.x, 0, offset.z);
      wrapper.add(model.group);

      this.buildingGroup.add(wrapper);
      this.kontorBeacon = { key: desiredKey, wrapper, model };
    }

    if (this.kontorBeacon) {
      this.kontorBeacon.model.animate(timeSec);
    }
  }

  private syncCarriers(
    state: GameState,
    timeSec: number,
    dtSec: number,
    worldReset: boolean,
  ): void {
    const activeIds = new Set<number>();
    const segDuration = (TICK_MS * 0.001) / Math.max(1, state.speed || 1);

    for (const cart of state.carts) {
      activeIds.add(cart.id);
      let entry = this.carrierEntries.get(cart.id);
      if (!entry) {
        const rig = buildCarrier3D(this.mats);
        rig.group.position.set(cart.x, LAND_ELEVATION + 0.04, cart.y);
        this.carrierGroup.add(rig.group);
        entry = {
          rig,
          simX: cart.x,
          simZ: cart.y,
          fromX: cart.x,
          fromZ: cart.y,
          toX: cart.x,
          toZ: cart.y,
          displayX: cart.x,
          displayZ: cart.y,
          displayYaw: 0,
          targetYaw: 0,
          moveElapsed: segDuration,
        };
        this.carrierEntries.set(cart.id, entry);
      }

      const simChanged =
        Math.abs(cart.x - entry.simX) > 1e-4 || Math.abs(cart.y - entry.simZ) > 1e-4;
      const jumpDist = Math.hypot(cart.x - entry.displayX, cart.y - entry.displayZ);

      if (worldReset || jumpDist > 3.5) {
        entry.fromX = entry.toX = entry.simX = entry.displayX = cart.x;
        entry.fromZ = entry.toZ = entry.simZ = entry.displayZ = cart.y;
        entry.moveElapsed = segDuration;
      } else if (simChanged) {
        const dx = cart.x - entry.displayX;
        const dz = cart.y - entry.displayZ;
        if (Math.hypot(dx, dz) > 0.002) {
          entry.targetYaw = Math.atan2(dx, dz);
        }
        entry.fromX = entry.displayX;
        entry.fromZ = entry.displayZ;
        entry.toX = cart.x;
        entry.toZ = cart.y;
        entry.simX = cart.x;
        entry.simZ = cart.y;
        entry.moveElapsed = 0;
      }

      if (state.speed > 0 && dtSec > 0) {
        entry.moveElapsed += dtSec;
        const t = Math.min(1, entry.moveElapsed / segDuration);
        entry.displayX = entry.fromX + (entry.toX - entry.fromX) * t;
        entry.displayZ = entry.fromZ + (entry.toZ - entry.fromZ) * t;

        const yawDiff = Math.atan2(
          Math.sin(entry.targetYaw - entry.displayYaw),
          Math.cos(entry.targetYaw - entry.displayYaw),
        );
        entry.displayYaw += yawDiff * (1 - Math.exp(-dtSec * 14));
      } else if (dtSec === 0 && simChanged) {
        entry.displayX = cart.x;
        entry.displayZ = cart.y;
        entry.displayYaw = entry.targetYaw;
      }

      entry.rig.group.position.set(entry.displayX, LAND_ELEVATION + 0.04, entry.displayZ);
      entry.rig.group.rotation.y = entry.displayYaw;

      const carrying =
        (cart.role === "collect" && cart.state === "to_home" && cart.amount > 0) ||
        (cart.role !== "collect" && cart.state === "to_target" && cart.amount > 0);
      entry.rig.setCargo(carrying ? cart.good : null);
      entry.rig.animate(timeSec + cart.id, state.speed > 0);
    }

    for (const [id, entry] of this.carrierEntries) {
      if (!activeIds.has(id)) {
        this.carrierGroup.remove(entry.rig.group);
        disposeObject3D(entry.rig.group, this.sharedMaterials);
        this.carrierEntries.delete(id);
      }
    }
  }

  private syncTraderAndBirds(
    state: GameState,
    timeSec: number,
    dtSec: number,
    worldReset: boolean,
  ): void {
    const visible = state.trader.phase !== "away";
    this.traderShip.group.visible = visible;

    if (visible) {
      const segDuration = (TICK_MS * 0.001) / Math.max(1, state.speed || 1);
      const tm = this.traderMotion;
      const jumpDist = Math.hypot(state.trader.x - tm.displayX, state.trader.y - tm.displayZ);

      if (!tm.initialized || !tm.wasVisible || worldReset || jumpDist > 5.0) {
        tm.fromX = tm.toX = tm.simX = tm.displayX = state.trader.x;
        tm.fromZ = tm.toZ = tm.simZ = tm.displayZ = state.trader.y;
        tm.moveElapsed = segDuration;
        tm.initialized = true;
      } else if (
        Math.abs(state.trader.x - tm.simX) > 1e-4 ||
        Math.abs(state.trader.y - tm.simZ) > 1e-4
      ) {
        tm.fromX = tm.displayX;
        tm.fromZ = tm.displayZ;
        tm.toX = state.trader.x;
        tm.toZ = state.trader.y;
        tm.simX = state.trader.x;
        tm.simZ = state.trader.y;
        tm.moveElapsed = 0;
      }

      if (state.speed > 0 && dtSec > 0) {
        tm.moveElapsed += dtSec;
        const t = Math.min(1, tm.moveElapsed / segDuration);
        tm.displayX = tm.fromX + (tm.toX - tm.fromX) * t;
        tm.displayZ = tm.fromZ + (tm.toZ - tm.fromZ) * t;
      } else if (dtSec === 0) {
        tm.displayX = state.trader.x;
        tm.displayZ = state.trader.y;
      }

      this.traderShip.group.position.x = tm.displayX;
      this.traderShip.group.position.z = tm.displayZ;
      // The bow points along local +X. Follow bends by turning through the shorter arc.
      const rotation = this.traderShip.group.rotation;
      const heading = state.trader.phase === "docked" ? 0 : Math.atan2(tm.fromZ - tm.toZ, tm.toX - tm.fromX);
      const turn = heading - rotation.y;
      if (worldReset || !tm.wasVisible) rotation.y = heading;
      else if (state.speed > 0) {
        rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dtSec * 9));
      }
      this.traderShip.animate(timeSec);
    }
    this.traderMotion.wasVisible = visible;

    // Anchor wheeling seagulls near the actual Kontor harbor bay
    const kontor = state.buildings.find((b) => b.type === "kontor");
    if (kontor) {
      const kKey = `${state.seed}:${kontor.x},${kontor.y}`;
      if (kKey !== this.lastKontorCenterKey) {
        this.lastKontorCenterKey = kKey;
        const kc = buildingCenter(kontor);
        for (let i = 0; i < this.seagulls.length; i++) {
          const b = this.seagulls[i]!;
          b.baseX = kc.x - 6 + i * 4.5;
          b.baseZ = kc.y + 3 + (i % 2) * 5.5;
        }
      }
    }

    for (let i = 0; i < this.seagulls.length; i++) {
      const b = this.seagulls[i]!;
      const a = timeSec * b.speed + i * 1.5;
      b.model.group.position.set(
        b.baseX + Math.cos(a) * b.r,
        5.2 + Math.sin(a * 2) * 0.4,
        b.baseZ + Math.sin(a) * b.r * 0.75,
      );
      b.model.group.rotation.y = -a;
      b.model.animate(timeSec + i);
    }
  }

  /**
   * Maintains subtle territory build grid (when any tool is active) and
   * glowing valid fishery anchor tile highlights (when fishery tool is active).
   */
  private syncBuildHelpers(
    state: GameState,
    overlay: RenderOverlayState,
    timeSec: number,
  ): void {
    const buildingActive = overlay.selectedTool !== null;
    const territoryHash = computeTerritoryHash(state);
    const gridSig = buildingActive ? `${state.seed}:${territoryHash}` : "";

    if (gridSig !== this.lastBuildGridSig) {
      this.lastBuildGridSig = gridSig;
      this.clearAndDisposeGroup(this.buildGridGroup);

      if (buildingActive) {
        const linePositions: number[] = [];
        const mw = state.mapWidth;
        const mh = state.mapHeight;

        const tileInGrid = (tx: number, ty: number): boolean => {
          const t = getTile(state, tx, ty);
          return Boolean(t && isLandTile(t) && isWithinTerritory(state, tx, ty, 1));
        };

        for (let ty = 0; ty < mh; ty++) {
          for (let tx = 0; tx < mw; tx++) {
            if (!tileInGrid(tx, ty)) continue;
            const x0 = tx - 0.5;
            const x1 = tx + 0.5;
            const z0 = ty - 0.5;
            const z1 = ty + 0.5;
            const yNW = this.sampleOverlayY(x0, z0, 0.036);
            const yNE = this.sampleOverlayY(x1, z0, 0.036);
            const ySW = this.sampleOverlayY(x0, z1, 0.036);
            const ySE = this.sampleOverlayY(x1, z1, 0.036);

            // Emit north & west edges for every grid cell, plus south/east boundary edges
            linePositions.push(x0, yNW, z0, x1, yNE, z0);
            linePositions.push(x0, yNW, z0, x0, ySW, z1);
            if (!tileInGrid(tx + 1, ty)) {
              linePositions.push(x1, yNE, z0, x1, ySE, z1);
            }
            if (!tileInGrid(tx, ty + 1)) {
              linePositions.push(x0, ySW, z1, x1, ySE, z1);
            }
          }
        }

        if (linePositions.length > 0) {
          const gridGeo = new THREE.BufferGeometry();
          gridGeo.setAttribute(
            "position",
            new THREE.Float32BufferAttribute(linePositions, 3),
          );
          const gridLines = new THREE.LineSegments(gridGeo, this.gridLineMat);
          gridLines.renderOrder = 2;
          this.buildGridGroup.add(gridLines);
        }
      }
    }

    // Highlight valid 2x2 fishery anchor tiles whenever the fishery tool is selected
    const showFisheryHints = overlay.selectedTool === "fishery";
    const fisheryAffordable = showFisheryHints && canAffordTool(state, "fishery");
    const occHash = computeOccupancyHash(state);
    const fisherySig = showFisheryHints
      ? `${state.seed}:${territoryHash}:${occHash}:${fisheryAffordable ? 1 : 0}`
      : "";

    if (fisherySig !== this.lastFisheryHintSig) {
      this.lastFisheryHintSig = fisherySig;
      this.clearAndDisposeGroup(this.fisheryHintGroup);

      if (showFisheryHints) {
        const validAnchors: GridPos[] = [];
        const mw = state.mapWidth;
        const mh = state.mapHeight;

        for (let ty = 0; ty < mh - 1; ty++) {
          for (let tx = 0; tx < mw - 1; tx++) {
            let footprintOpen = true;
            for (let dy = 0; dy < 2 && footprintOpen; dy++) {
              for (let dx = 0; dx < 2; dx++) {
                const tile = getTile(state, tx + dx, ty + dy);
                if (!tile || !isLandTile(tile) || tile.buildingId !== null) {
                  footprintOpen = false;
                  break;
                }
              }
            }
            if (!footprintOpen) continue;
            if (!hasAdjacentWater(state, tx, ty, 2)) continue;
            if (!isWithinTerritory(state, tx, ty, 2)) continue;
            validAnchors.push({ x: tx, y: ty });
          }
        }

        this.fisheryHintMat.color.setHex(fisheryAffordable ? 0x45e8c8 : 0xf0be54);

        if (validAnchors.length > 0) {
          const padGeo = new THREE.PlaneGeometry(0.84, 0.84);
          padGeo.rotateX(-Math.PI / 2);
          const hintMesh = new THREE.InstancedMesh(
            padGeo,
            this.fisheryHintMat,
            validAnchors.length,
          );
          hintMesh.name = "fishery-anchor-hints";
          hintMesh.renderOrder = 3;

          for (let i = 0; i < validAnchors.length; i++) {
            const p = validAnchors[i]!;
            HINT_DUMMY.position.set(p.x, this.sampleOverlayY(p.x, p.y, 0.055), p.y);
            HINT_DUMMY.rotation.set(0, 0, 0);
            HINT_DUMMY.scale.setScalar(1);
            HINT_DUMMY.updateMatrix();
            hintMesh.setMatrixAt(i, HINT_DUMMY.matrix);
          }
          hintMesh.instanceMatrix.needsUpdate = true;
          this.fisheryHintGroup.add(hintMesh);
        }
      }
    }

    if (showFisheryHints) {
      this.fisheryHintMat.opacity = 0.36 + (0.5 + 0.5 * Math.sin(timeSec * 3.4)) * 0.24;
    }
  }

  private syncOverlay(state: GameState, overlay: RenderOverlayState): void {
    const territoryHash = computeTerritoryHash(state);
    const selBuilding =
      overlay.selectedBuildingId !== null
        ? state.buildings.find((item) => item.id === overlay.selectedBuildingId)
        : undefined;

    let previewSig = "";
    if (overlay.previewPos && overlay.selectedTool) {
      const pos = overlay.previewPos;
      if (overlay.selectedTool === "demolish") {
        const tile = getTile(state, pos.x, pos.y);
        const b =
          tile && tile.buildingId !== null
            ? state.buildings.find((i) => i.id === tile.buildingId)
            : undefined;
        previewSig = `dem:${pos.x},${pos.y}:${b ? `${b.id}:${b.type}:${b.x},${b.y}` : "none"}`;
      } else {
        const check = canPlaceBuilding(state, overlay.selectedTool, pos.x, pos.y);
        const tileMask = computePreviewTileMask(state, overlay.selectedTool, pos);
        previewSig = `bld:${overlay.selectedTool}:${pos.x},${pos.y}:${check.ok ? "ok" : check.reason}:${tileMask}`;
      }
    }

    const selSig = selBuilding
      ? `sel:${selBuilding.id}:${selBuilding.type}:${selBuilding.x},${selBuilding.y}`
      : "sel:none";
    const sig = `${state.seed}|${territoryHash}|${selSig}|${previewSig}`;

    if (sig === this.lastOverlaySig) return;
    this.lastOverlaySig = sig;
    this.clearAndDisposeGroup(this.overlayGroup);

    const addRing = (cx: number, cz: number, radius: number, color: number): void => {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(radius - 0.14, radius, 56),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(cx, LAND_ELEVATION + 0.08, cz);
      ring.renderOrder = 3;
      this.overlayGroup.add(ring);
    };

    const addBorderFrame = (
      cx: number,
      cz: number,
      size: number,
      color: number,
      yOffset = 0.105,
    ): void => {
      const h = size / 2;
      const y = LAND_ELEVATION + yOffset;
      const pts = [
        cx - h,
        y,
        cz - h,
        cx + h,
        y,
        cz - h,
        cx + h,
        y,
        cz - h,
        cx + h,
        y,
        cz + h,
        cx + h,
        y,
        cz + h,
        cx - h,
        y,
        cz + h,
        cx - h,
        y,
        cz + h,
        cx - h,
        y,
        cz - h,
      ];
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      const frame = new THREE.LineSegments(
        geo,
        new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.92, depthWrite: false }),
      );
      frame.renderOrder = 4;
      this.overlayGroup.add(frame);
    };

    if (selBuilding) {
      const def = BUILDING_DEFS[selBuilding.type];
      const bc = buildingCenter(selBuilding);
      const pad = new THREE.Mesh(
        new THREE.PlaneGeometry(def.footprint, def.footprint),
        new THREE.MeshBasicMaterial({
          color: 0xffe07a,
          transparent: true,
          opacity: 0.28,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(bc.x, LAND_ELEVATION + 0.072, bc.y);
      pad.renderOrder = 3;
      this.overlayGroup.add(pad);
      addBorderFrame(bc.x, bc.y, def.footprint, 0xffe88c, 0.095);

      const r = def.serviceRadius ?? def.workRadius ?? def.influenceRadius;
      if (r) addRing(bc.x, bc.y, r, 0xffe07a);
    }

    if (overlay.previewPos && overlay.selectedTool) {
      const pos = overlay.previewPos;
      if (overlay.selectedTool === "demolish") {
        const tile = getTile(state, pos.x, pos.y);
        const b =
          tile && tile.buildingId !== null
            ? state.buildings.find((i) => i.id === tile.buildingId)
            : undefined;
        const fp = b ? BUILDING_DEFS[b.type].footprint : 1;
        const c = b ? buildingCenter(b) : pos;
        const canDemolish = Boolean(b && b.type !== "kontor");
        const color = canDemolish ? 0xe64838 : 0x8b8b8b;
        const pad = new THREE.Mesh(
          new THREE.PlaneGeometry(fp, fp),
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.44,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        pad.rotation.x = -Math.PI / 2;
        pad.position.set(c.x, LAND_ELEVATION + 0.09, c.y);
        pad.renderOrder = 3;
        this.overlayGroup.add(pad);
        addBorderFrame(c.x, c.y, fp, canDemolish ? 0xff7062 : 0xb5b5b5);
      } else {
        const def = BUILDING_DEFS[overlay.selectedTool];
        const valid = canPlaceBuilding(state, overlay.selectedTool, pos.x, pos.y).ok;
        const off = (def.footprint - 1) / 2;
        const cx = pos.x + off;
        const cz = pos.y + off;

        // Per-tile readable footprint pads showing exactly which cells are clear vs blocked
        for (let dy = 0; dy < def.footprint; dy++) {
          for (let dx = 0; dx < def.footprint; dx++) {
            const tx = pos.x + dx;
            const ty = pos.y + dy;
            const tile = getTile(state, tx, ty);
            const tileClear = Boolean(tile && isLandTile(tile) && tile.buildingId === null);

            const cellColor = valid ? 0x4cd977 : tileClear ? 0xf28d57 : 0xe64234;
            const cellOpacity = valid ? 0.36 : tileClear ? 0.34 : 0.56;
            const cellPad = new THREE.Mesh(
              new THREE.PlaneGeometry(0.92, 0.92),
              new THREE.MeshBasicMaterial({
                color: cellColor,
                transparent: true,
                opacity: cellOpacity,
                side: THREE.DoubleSide,
                depthWrite: false,
              }),
            );
            cellPad.rotation.x = -Math.PI / 2;
            cellPad.position.set(tx, this.sampleOverlayY(tx, ty, 0.075), ty);
            cellPad.renderOrder = 3;
            this.overlayGroup.add(cellPad);
          }
        }

        addBorderFrame(cx, cz, def.footprint, valid ? 0x6dff9c : 0xff6254);

        const r = def.serviceRadius ?? def.workRadius ?? def.influenceRadius;
        if (r) addRing(cx, cz, r, valid ? 0x88f2a2 : 0xff8070);

        // Translucent valid/invalid 3D building ghost preview
        if (overlay.selectedTool !== "road") {
          const { groundY: ghostY, skirtDepth } = this.placementGround(
            overlay.selectedTool,
            pos.x,
            pos.y,
          );
          const ghost = this.buildPlacedModel(state, overlay.selectedTool, 1, 0, pos.x, pos.y, ghostY);
          if (skirtDepth > 0) {
            addGroundSkirt(ghost.group, def.footprint, skirtDepth, this.mats.stoneMasonry);
          }
          ghost.group.name = valid ? "placement-ghost-valid" : "placement-ghost-invalid";
          const ghostMat = valid ? this.ghostValidMat : this.ghostInvalidMat;

          const obsoleteMats = new Set<THREE.Material>();
          ghost.group.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (!mesh.isMesh) return;
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) {
              if (!this.sharedMaterials.has(m)) {
                obsoleteMats.add(m);
              }
            }
            mesh.material = ghostMat;
            mesh.castShadow = false;
            mesh.receiveShadow = false;
            mesh.renderOrder = 4;
          });
          for (const m of obsoleteMats) {
            m.dispose();
          }

          ghost.group.position.set(cx, ghostY, cz);
          this.overlayGroup.add(ghost.group);
        }
      }
    }
  }
}
