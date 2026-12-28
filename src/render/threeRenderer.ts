import type { Ocean } from "./threeOcean.ts";
import { cameraPitch, CAMERA_FOV, CAMERA_AIM_HEIGHT } from "./cameraNavigation.ts";
import {
  alignShadowMap,
  cameraNearForHeight,
  IslandShadowFrustum,
  quantizeShadowHour,
  selectShadowHalf,
  SHADOW_FRUSTUM_BANDS,
  SHADOW_SUN_REF_HALF,
  shadowTuningForHalf,
} from "./threeShadows.ts";
import { IslandResolution, islandPixelRatio, scenePixelRatio, type QualityProfile } from "./instanceUpdates.ts";

import { chapter, chapterCount, THREADS, type Thread } from "../engine/neighborhood.ts";
import { addBoardwalk } from "./threeBoardwalk.ts";
import { councilQuay } from "./councilQuay.ts";
import { buildCouncilLandmark } from "./threeCouncil.ts";
import { gardenImpact, isGarden, fitsGardenPlan } from "../engine/gardens.ts";
import { LanternPools } from "./threeLanterns.ts";
import { colourSeasons } from "./threeSeasons.ts";
import { LivingBay } from "./threeBay.ts";
import { createResidents, type ResidentCrowd } from "./threeResidents.ts";
import { StreetSightline, travellerRing } from "./threeStreetLife.ts";
import type { Motion, StreetFrame } from "../mobility/types.ts";
import { buildExhibition } from "./threeExhibition.ts";
import { MerchantFleet } from "./threeMerchantFleet.ts";
import { CAMPAIGN_BASE } from "../engine/destinations.ts";
import { TownHonors, type HonorMark } from "./threeFirsts.ts";
import { workshopRoute } from "../engine/townCare.ts";
import { AMBITIONS } from "../engine/story.ts";
import { honorSite } from "../engine/ambitions.ts";
import { FestivalStreamers } from "./threeFestival.ts";
import { CarrierFleet } from "./threeFleet.ts";
import {
  batchArchitecture,
  MergedTownLayer,
  type SmokeEmitterSpec,
  SmokePool,
  TownBlocks,
  VillagerBatch,
} from "./threeBatch.ts";
import {
  buildRoadNetwork,
  roadDistricts,
  roadSurfaceLift,
  createRoadMaterials,
  disposeRoadMaterials,
  type RoadMaterialSet,
  type RoadNetworkMeshes,
} from "./threeRoads.ts";
import { surveySites } from "../engine/sites.ts";
import type { RoadPlan } from "../engine/roads.ts";
import { deliveryTrail, gardenPins, siteMarkers, previewRoad, FacingMarker, type RoadHandles } from "./threePlanning.ts";
import { buildIndustry3D } from "./threeIndustries.ts";
import * as THREE from "#island-scene";
import { IslandLife } from "./threeIslandLife.ts";
import { Machinery } from "./threeMachinery.ts";
import { Flock } from "./threeFlock.ts";
import { BUILDING_DEFS, TICK_MS } from "../engine/buildings.ts";
import { islandTime } from "../engine/calendar.ts";
import { islandDay, weather } from "../engine/islandLife.ts";
import { getHarborStage, HARBOR_STAGE_COUNT } from "../engine/harbor.ts";
import { facingFromYaw } from "../engine/coast.ts";
import { buildingFacing, previewHouseMove } from "../engine/housing.ts";
import { buildingCenter, getTile, isLandTile } from "../engine/pathfinding.ts";
import { canPlaceBuilding, territoryRadius } from "../engine/simulation.ts";
import type { Building, BuildingType, Facing, GameState, GridPos, RoadKind } from "../engine/types.ts";
import { fisheryWaterLayout, KONTOR_BEACON_CANDIDATES, QUAY_BEACON, kontorBeaconOffset } from "./coastLayout.ts";
import {
  type AnimatedModel,
  buildBeacon3D,
  buildBuilding3D,
  buildConstructionSite3D,
  buildKontorBeaconCauseway,
  buildSeagull3D,
  buildTraderShip3D,
  facingToYaw,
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
  applySkyDomeLighting,
  applyWaterDaylight,
  createDaylightSample,
  type DaylightSample,
  sampleDaylight,
  sampleSunOffset,
} from "./threeDaylight.ts";
import {
  animateWater,
  buildThreeTerrain,
  updateGroundWear,
  cullTerrainToFrustum,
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
  following?: {mode:string;id:number};
  movingHouseId?: number | null;
  gardenHome?: number;
  facing?: Facing;
  roadKind?: RoadKind;
  roadPlan?: RoadPlan | null;
  roadPick?: "from" | "to" | null;
  showSites?: boolean;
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
/** Max per-frame simulation delta (500ms real frame clamp × 3x speed). */
const MAX_RENDER_DT_SEC = 1.5;
const WALKER_SHADOW_DISTANCE = 42;

/**
 * Explicit monotonic draw order for transparent scene layers.
 * Water writes depth at 1.0, so above-water transparent effects must draw after
 * it, and distinct surface/bay/atmospheric layers need unique orders so Three.js
 * never flips them by camera-relative bounding-sphere depth during orbit or pan.
 */
const TRANSPARENT_ORDER = {
  water: 1.0,
  shoreRipple: 2.0,
  shoreFoam: 2.1,
  bayWakePlumes: 2.2,
  bayWakeCurls: 2.3,
  baySplashRings: 2.4,
  bayBowFoam: 2.5,
  bayGlimmer: 2.6,
  waterSparkles: 2.7,
  baySplashSpray: 2.8,
  bayBowSpray: 2.9,
  residentShadows: 3.05,
  yardShadows: 3.1,
  rainPuddles: 3.2,
  puddleGlints: 3.3,
  lanternPools: 3.4,
  followRing: 3.5,
  buildGrid: 3.6,
  selectionPad: 3.75,
  previewCellPad: 3.8,
  radiusRing: 3.9,
  borderFrame: 4.1,
  buildingGhost: 4.2,
  beaconLantern: 4.5,
  beaconHalo: 4.6,
  beaconBeams: 4.7,
  chimneySmoke: 4.8,
  rainbow: 4.85,
  rain: 4.9,
} as const;

const BAY_TRANSPARENT_ORDER: Readonly<Record<string, number>> = {
  "bay-trader-wake-plumes": TRANSPARENT_ORDER.bayWakePlumes,
  "bay-trader-wake-curls": TRANSPARENT_ORDER.bayWakeCurls,
  "bay-splash-rings": TRANSPARENT_ORDER.baySplashRings,
  "bay-trader-bow-foam": TRANSPARENT_ORDER.bayBowFoam,
  "bay-water-glimmer": TRANSPARENT_ORDER.bayGlimmer,
  "bay-splash-spray": TRANSPARENT_ORDER.baySplashSpray,
  "bay-trader-bow-spray": TRANSPARENT_ORDER.bayBowSpray,
};

// Only the part of this frame after a tick boundary belongs to the new
// segment. Counting the whole frame makes fast carts arrive too early.
function segmentDelta(timeSec: number, tick: number, dtSec: number): number {
  return Math.min(dtSec, Math.max(0, timeSec - tick * TICK_MS * 0.001));
}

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
  building: Building;
  type: BuildingType;
  tier: Building["tier"];
  isSite: boolean;
  x: number;
  y: number;
  quayFacing?: Facing;
  cx: number;
  cz: number;
  groundY: number;
  boundRadius: number;
  model: AnimatedModel;
  facing?: Facing;
  rawFacing?: Facing;
  roadTopologyVersion?: number;
  setProgress?: (pct: number) => void;
  fireMesh?: THREE.Mesh;
  smokeEmitters: SmokeEmitterSpec[];
  hasVillagers: boolean;
  poseVisible: boolean;
  lastPose?: number;
  moving?: THREE.Object3D[];
  seenFrame: number;
}

interface CarrierEntry {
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
  seenFrame: number;
  /** Tiles rolled since leaving a doorway, and the size drawn for it, 0 to 1. */
  rolled?: number;
  size?: number;
}

/** Tiles a cart needs to come out of a doorway. */
const DOORWAY = 0.34;
/** How sharply a cart swings into a new street, per tile rolled. */
const CART_TURN = 7;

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

interface BeaconNightRig {
  light: THREE.PointLight;
  lanternMats: Array<{ mat: THREE.MeshStandardMaterial; baseEmissive: number }>;
  haloMats: THREE.MeshBasicMaterial[];
  beamMats: Array<{ mat: THREE.MeshBasicMaterial; baseOpacity: number }>;
}

interface KontorBeaconEntry {
  key: string;
  wrapper: THREE.Group;
  model: AnimatedModel;
  nightRig: BeaconNightRig;
}

function collectBeaconNightRig(modelRoot: THREE.Object3D, light: THREE.PointLight): BeaconNightRig {
  const beamPivot = modelRoot.getObjectByName("beacon-light-pivot");
  const beamMatSet = new Set<THREE.MeshBasicMaterial>();
  const haloMatSet = new Set<THREE.MeshBasicMaterial>();
  const lanternMatSet = new Set<THREE.MeshStandardMaterial>();

  if (beamPivot) {
    beamPivot.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const mat = mesh.material;
      if (mat instanceof THREE.MeshBasicMaterial && mat.blending === THREE.AdditiveBlending) {
        mesh.renderOrder = TRANSPARENT_ORDER.beaconBeams;
        beamMatSet.add(mat);
      }
    });
  }

  modelRoot.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const mat = mesh.material;
    if (mat instanceof THREE.MeshStandardMaterial && mat.transparent && mat.emissiveIntensity > 0.5) {
      mesh.renderOrder = TRANSPARENT_ORDER.beaconLantern;
      lanternMatSet.add(mat);
    } else if (
      mat instanceof THREE.MeshBasicMaterial &&
      mat.blending === THREE.AdditiveBlending &&
      !beamMatSet.has(mat)
    ) {
      mesh.renderOrder = TRANSPARENT_ORDER.beaconHalo;
      haloMatSet.add(mat);
    }
  });

  return {
    light,
    lanternMats: Array.from(lanternMatSet, (mat) => ({ mat, baseEmissive: mat.emissiveIntensity })),
    haloMats: Array.from(haloMatSet),
    beamMats: Array.from(beamMatSet, (mat) => ({ mat, baseOpacity: mat.opacity })),
  };
}

/**
 * Safely disposes geometries and non-shared materials/textures in a detached Three.js subtree.
 */
export function disposeObject3D(root: THREE.Object3D, sharedMaterials: ReadonlySet<THREE.Material>): void {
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
  let h = (2166136261 ^ state.seed ^ territoryRadius(state,"kontor")) >>> 0;
  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i]!;
    if (b.buildProgress >= 100 && BUILDING_DEFS[b.type].influenceRadius !== undefined) {
      h = Math.imul(h ^ ((b.id << 16) ^ (b.x << 8) ^ b.y), 16777619) >>> 0;
    }
  }
  return h;
}

function computePreviewTileMask(
  state: GameState,
  tool: BuildingType,
  pos: GridPos,
  ignoreBuildingId: number | null = null,
): number {
  const fp = BUILDING_DEFS[tool].footprint;
  let mask = 0;
  let bit = 1;
  for (let dy = 0; dy < fp; dy++) {
    for (let dx = 0; dx < fp; dx++) {
      const tile = getTile(state, pos.x + dx, pos.y + dy);
      if (tile && isLandTile(tile) && (tile.buildingId === null || tile.buildingId === ignoreBuildingId)) {
        mask |= bit;
      }
      bit <<= 1;
    }
  }
  return mask;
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

const devWebGL = import.meta.env?.DEV && !THREE.nativeScene ? await import("./webgl.ts") : undefined;

export interface RenderTelemetry {
  draws: number;
  shadowDraws: number;
  triangles: number;
  walkers: number;
  carts: number;
  submitMs: number;
}

interface Presenter {
  townBlockSize?: 6 | 12;
  pickBuilding?: ThreeIslandRenderer["screenToBuildingId"];
  screenToGrid?: ThreeIslandRenderer["screenToGrid"];
  framePoint?: ThreeIslandRenderer["framePoint"];
  frameFacing?: ThreeIslandRenderer["frameFacing"];
  pickLandmark?: ThreeIslandRenderer["pickLandmark"];
  screenHitsTrader?: ThreeIslandRenderer["screenHitsTrader"];
  telemetry?: () => RenderTelemetry;
  /** Uploads what `prepare` has built, one part per step. Yields the share done. */
  prepare?(state: GameState): Iterable<number>;
  /** Resolves once the browser has compiled every shader. */
  settled?(): Promise<void>;
  draw(islandMs: number, startMs: number, frameMs: number, paused: boolean): void;
  dispose(): void;
}

export class ThreeIslandRenderer {
  private renderer?: import("three").WebGLRenderer;
  private ocean?: Ocean;
  private presenter?: Presenter;
  public readonly canvas: HTMLCanvasElement;
  public exposure = 1.07;

  public setPresenter(presenter?: Presenter): void {
    this.presenter = presenter;
  }

  public getTelemetry(): RenderTelemetry | null {
    return this.presenter?.telemetry?.() ?? null;
  }

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private mats: PaintedMaterialBank;
  private sharedMaterials: Set<THREE.Material>;
  private hemi: THREE.HemisphereLight;
  private reflected: THREE.DirectionalLight;
  private sun: THREE.DirectionalLight;
  private baseFogDensity = 0.0064;
  private daylight: DaylightSample = createDaylightSample();
  private sunOffset = this.daylight.keyOffset.clone();
  private lastDaylightHour = Number.NaN;
  private lastSunHour = Number.NaN;
  private lastDaylightTerrainRig: TerrainRig | null = null;
  private lastSkyAppliedHour = Number.NaN;
  private lastSkyTerrainRig: TerrainRig | null = null;
  private windowBaseColor: THREE.Color;

  private ghostValidMat: THREE.MeshStandardMaterial;
  private ghostInvalidMat: THREE.MeshStandardMaterial;
  private roadMats: RoadMaterialSet;
  private gridLineMat: THREE.LineBasicMaterial;
  private fireMat: THREE.MeshBasicMaterial;

  private terrainSeed: number | null = null;
  private terrainTiles: GameState["tiles"] | null = null;
  private terrainMapW = 0;
  private terrainMapH = 0;
  private terrainRig: TerrainRig | null = null;
  private lastRenderedTick = -1;
  private lastRenderTimeMs: number | null = null;
  private frameId = 0;
  private lastBuildingLayoutHash = -1;
  private cachedTerritoryHash = 0;
  private cachedTerritoryLayoutHash = -1;
  private cachedTerritoryRadius = -1;
  private cachedTerritorySeed = -1;

  private forestHash = -1;
  private forestGroup = new THREE.Group();
  private forestLayer: InstancedForestLayer | null = null;

  private natureHash = -1;
  private natureGroup = new THREE.Group();
  private natureLayer: NatureLayer | null = null;

  private roadTopologyVersion = 0;
  private roadSurfaceGrid = new Uint8Array(0);
  private roadSurfaceW = 0;
  private roadSurfaceH = 0;
  private roadGroup = new THREE.Group();
  private originalRoads?: RoadNetworkMeshes;
  private roadNetworks = new Map<number, { signature: string; network: RoadNetworkMeshes }>();

  public hasConstructionSites = false;
  private buildingEntries = new Map<number, BuildingEntry>();
  private blocks = new TownBlocks();
  private mergedTown = new MergedTownLayer();
  private townOverview = false;
  private life = new IslandLife();
  private flock = new Flock();
  private machinery = new Machinery();
  private shadowFrameMs = -Infinity;
  private shadowIslandMs = -Infinity;
  private shadowSunHour = Number.NaN;
  private shadowHalf: number = SHADOW_FRUSTUM_BANDS[0];
  private readonly sunAnchor = { x: 0, y: LAND_ELEVATION, z: 0 };
  private shadowView?: Camera3D;
  private smokePool = new SmokePool();
  private villagerBatch: VillagerBatch;
  private lanterns = new LanternPools();
  // syncBuildings and syncKontorBeacon pose the visible parts before the
  // instance buffers are filled. A scene-wide pass would repeat that work
  // and visit every off-screen roof, even under an invisible parent.
  private buildingGroup = new class extends THREE.Group {
    override updateMatrixWorld() { /* Identity root, children updated explicitly. */ }
  }();
  private kontorBeacon: KontorBeaconEntry | null = null;
  private lastKontorCenterKey = "";

  private carrierEntries = new Map<number, CarrierEntry>();
  private readonly bay: LivingBay;
  private readonly followRing = travellerRing();
  private readonly sightline = new StreetSightline();
  private readonly landmarks = new Map<Thread, { model: AnimatedModel; stage: number; neighbor: boolean }>();
  private readonly crowd: ResidentCrowd;
  private street: StreetFrame | null = null;
  private showFootways = false;
  private hasFootways = false;
  private externalRender = false;
  // Keep the input canvas in CSS pixels. Only the active GPU needs a full-size
  // drawing buffer during a resolution change or an iPad rotation.
  public externalViewport?: { width: number; height: number; ratio: number; canvasWidth: number; canvasHeight: number };
  private viewportWidth = 0;
  private externalEffects = false;
  private forestPlanning = false;
  private crowdCacheState: GameState | null = null;
  private crowdCacheTick = -1;
  private crowdCacheTimeSec = Number.NaN;
  private crowdCacheHour = Number.NaN;
  private crowdCacheLayout = -1;
  private crowdCacheHasStreet = false;
  private crowdCacheWalkers: Float32Array | null = null;
  private crowdCacheFraction = Number.NaN;
  private crowdCacheSlot = -1;
  private crowdCacheRoutines: Uint32Array | null = null;
  private crowdCacheCarts: StreetFrame["carts"] = undefined;
  private crowdCacheFocusId = -1;
  private crowdCacheCamX = Number.NaN;
  private crowdCacheCamY = Number.NaN;
  private crowdCacheCamZ = Number.NaN;
  private crowdCacheYaw = Number.NaN;
  private crowdCachePitch = Number.NaN;
  private readonly streetCullPlanes = {
    cam: [] as THREE.Plane[],
    shd: [] as THREE.Plane[],
  };
  private effectCells: Array<{ cx: number; cy: number; cz: number; radius: number; entries: BuildingEntry[] }> = [];
  private effectCellsLayout = -1;
  private effectCellsSeed: number | null = null;
  private effectCellsCount = -1;
  public setStreetFrame(frame: StreetFrame | null, showFootways = !!frame) {
    this.street = frame;
    this.showFootways = showFootways;
  }
  /** The Rust presenter handles its own culling, particles and GPU matrices. */
  public setExternalRender(enabled: boolean, effects = false): void {
    if (!THREE.nativeScene && import.meta.env.MODE !== "lab") return;
    if (this.externalRender && !enabled) {
      this.externalViewport = undefined;
      // A replacement presenter owns fresh GPU resources. Rebuild the island on its first draw.
      this.terrainTiles = null;
      this.invalidateShadows();
    }
    if (enabled && THREE.nativeScene) {
      this.externalViewport = { width: 0, height: 0, ratio: 1, canvasWidth: 0, canvasHeight: 0 };
      this.syncExternalViewport();
    }
    this.externalRender = enabled;
    this.externalEffects = enabled && effects;
    this.crowdCacheState = null;
    if (enabled) {
      for (const entry of this.buildingEntries.values()) {
        entry.model.group.visible = true;
      }
    }
  }
  public podPosition(timeSec: number) { return this.bay.podPosition(timeSec); }
  public get pedestrians() { return this.crowd.agents; }
  public carrierPosition(id: number) { return this.carrierEntries.get(id); }
  private readonly fleetShips: MerchantFleet;
  private readonly walkerInView = (x: number, ground: number, z: number) => {
    this.cullSphere.center.set(x, ground + 0.4, z);
    this.cullSphere.radius = 0.95; // include raised arms, lantern and contact shadow
    return this.camFrustum.intersectsSphere(this.cullSphere) || this.castsIntoView(this.cullSphere);
  };

  private readonly walkingHeight = (x: number, z: number) => this.sampleOverlayY(x, z, this.surfaceLiftAt(x, z));
  private exhibition: AnimatedModel | null = null;
  private hallStage = 0;
  private festival = new FestivalStreamers();
  readonly honors: TownHonors;
  private marks: HonorMark[] = [];
  private honorTick = -1;
  private honorMask = 0;
  private honorBuildings = -1;
  private readonly delivery = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({vertexColors:true, side:THREE.DoubleSide, transparent:true, depthWrite:false, depthTest:false, toneMapped:false}),
  );
  private deliveryPath?: readonly { x:number; y:number }[];
  private fleet: CarrierFleet;

  private traderShip: ReturnType<typeof buildTraderShip3D>;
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

  private siteGroup = new THREE.Group();
  private lastSurvey = "";

  private overlayGroup = new THREE.Group();
  private facingMarker?: FacingMarker | RoadHandles;
  private viewportHeight = 820;
  private resolution = new IslandResolution(1);
  private canvasRatio = 1;
  private lastOverlaySig = "";

  private readonly groundElevation = LAND_ELEVATION;
  private raycaster?: import("three").Raycaster;
  private ndcVec?: THREE.Vector2;
  private groundPlane?: THREE.Plane;
  private camFrustum = new THREE.Frustum();
  private shadowFrustum = new IslandShadowFrustum(this.camFrustum, this.sunOffset);
  private frustumMat = new THREE.Matrix4();
  private cullSphere = new THREE.Sphere();
  private raySphere?: THREE.Sphere;

  constructor(canvas: HTMLCanvasElement, { classicSea = false } = {}) {
    this.canvas = canvas;
    this.renderer = devWebGL?.createWebGL(canvas);
    this.villagerBatch = new VillagerBatch(this.renderer?.extensions?.has("WEBGL_multi_draw") ?? false);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(HORIZON_FOG_COLOR);
    this.scene.fog = new THREE.FogExp2(HORIZON_FOG_COLOR, 0.0064);

    // Far plane cleanly encloses the 328-radius sky dome even from zoomed-out corners on 160x160 islands
    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.35, 920);

    // Warm golden afternoon European coastal sunlight (modulated dynamically by lightHour)
    this.hemi = new THREE.HemisphereLight(0xeef7ff, 0x7c914f, 0.96);
    this.scene.add(this.hemi);

    // Low light reflected off the bay keeps shadowed wharf fronts legible.
    this.reflected = new THREE.DirectionalLight(0xfff6df, 0.63);
    this.reflected.position.set(6, 2, 10);
    this.scene.add(this.reflected);

    this.sun = new THREE.DirectionalLight(0xfff0d2, 2.05);
    this.sun.castShadow = true;
    const d = SHADOW_FRUSTUM_BANDS[0];
    const shadowTuning = shadowTuningForHalf(d, 2048);
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = shadowTuning.radius;
    this.sun.shadow.camera.near = 2;
    this.sun.shadow.camera.far = shadowTuning.far;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.bias = shadowTuning.bias;
    this.sun.shadow.normalBias = shadowTuning.normalBias;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    this.mats = createPaintedMaterialBank();
    this.windowBaseColor = this.mats.windowGlow.color.clone();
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
    this.fireMat = new THREE.MeshBasicMaterial({ color: 0xff621a });

    this.sharedMaterials = collectBankMaterials(this.mats);
    this.sharedMaterials.add(this.ghostValidMat);
    this.sharedMaterials.add(this.ghostInvalidMat);
    this.sharedMaterials.add(this.gridLineMat);
    this.roadMats = createRoadMaterials();
    this.sharedMaterials.add(this.roadMats.dirtSurface);
    this.sharedMaterials.add(this.roadMats.dirtRuts);
    this.sharedMaterials.add(this.roadMats.stoneSurface);
    this.sharedMaterials.add(this.roadMats.stoneCurb);
    this.sharedMaterials.add(this.fireMat);

    this.scene.add(this.forestGroup);
    this.scene.add(this.natureGroup);
    this.scene.add(this.roadGroup);
    this.scene.add(
      this.buildingGroup,
      this.machinery,
      this.mergedTown.group,
      this.villagerBatch.group,
      this.smokePool.group,
      this.flock, this.life,
      this.lanterns,
    );
    this.bay = new LivingBay(this.mats);
    this.followRing.rotation.x = -Math.PI / 2;
    this.followRing.name = "traveller-ring";
    this.followRing.visible = false;
    this.scene.add(this.bay.group, this.followRing);
    this.crowd = createResidents(this.mats, !!this.renderer);
    this.orderSceneTransparency();
    this.fleetShips = new MerchantFleet(this.mats, group => this.clearAndDisposeGroup(group));
    this.scene.add(this.crowd.group, this.fleetShips.group);
    this.fleet = new CarrierFleet(this.mats);
    this.honors = new TownHonors(this.mats);
    this.delivery.name = "selected-delivery";
    this.delivery.renderOrder = 7;
    this.delivery.visible = false;
    this.scene.add(this.fleet.group, this.festival.mesh, this.honors.group, this.delivery);
    this.scene.add(this.buildGridGroup);
    this.scene.add(this.siteGroup);
    this.scene.add(this.overlayGroup);

    this.traderShip = buildTraderShip3D(this.mats);
    batchArchitecture(this.traderShip);
    this.scene.add(this.traderShip.group);

    if (!classicSea && devWebGL) this.createSea(devWebGL);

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

  private createSea(backend: typeof import("./webgl.ts")): void {
    if (this.renderer && typeof this.renderer.setRenderTarget === "function") {
      this.renderer.info.autoReset = false;
      this.ocean = backend.createOcean(this.renderer, this.scene, [
        this.overlayGroup, this.buildGridGroup, this.siteGroup, this.roadGroup, this.natureGroup,
        this.bay.group, this.followRing, this.delivery, this.life, this.smokePool.group, this.flock,
        this.crowd.group, this.fleet.group, this.villagerBatch.group, this.lanterns, this.festival.mesh,
      ]);
    }
  }

  public get qualityLevel(): number {
    return this.resolution.level;
  }

  public get qualityProfile(): QualityProfile {
    return this.resolution.profile;
  }

  public sampleFrame(dt: number) {
    const ratio = this.resolution.sample(dt);
    if (ratio === undefined) return;
    if (this.externalViewport) this.syncExternalViewport();
    else this.renderer?.setPixelRatio(ratio);
  }

  private syncExternalViewport(): void {
    const view = this.externalViewport;
    if (!view) return;
    const profile = this.resolution.profile;
    const sceneRatio = this.resolution.ratio;
    const outRatio =
      profile.canvasMode === "css"
        ? Math.max(sceneRatio, Math.min(this.canvasRatio, 1))
        : this.canvasRatio;
    view.ratio = sceneRatio;
    view.width = Math.max(1, Math.floor(this.viewportWidth * sceneRatio));
    view.height = Math.max(1, Math.floor(this.viewportHeight * sceneRatio));
    view.canvasWidth = Math.max(1, Math.floor(this.viewportWidth * outRatio));
    view.canvasHeight = Math.max(1, Math.floor(this.viewportHeight * outRatio));
  }

  private orderSceneTransparency(): void {
    this.lanterns.renderOrder = TRANSPARENT_ORDER.lanternPools;
    this.followRing.renderOrder = TRANSPARENT_ORDER.followRing;
    const smokeMesh = this.smokePool.group.children[0];
    if (smokeMesh) smokeMesh.renderOrder = TRANSPARENT_ORDER.chimneySmoke;
    this.bay.group.traverse((obj) => {
      const order = BAY_TRANSPARENT_ORDER[obj.name];
      if (order !== undefined) obj.renderOrder = order;
    });
    const shadows = this.crowd.group.getObjectByName("residents-shadows");
    if (shadows) shadows.renderOrder = TRANSPARENT_ORDER.residentShadows;
    this.life.traverse((obj) => {
      const renderable = obj as THREE.Mesh | THREE.Line | THREE.Points;
      const mat = renderable.material;
      if (!mat || Array.isArray(mat) || !mat.transparent) return;
      if (obj.name === "fine-rain") obj.renderOrder = TRANSPARENT_ORDER.rain;
      else if (obj.name === "rainbow") obj.renderOrder = TRANSPARENT_ORDER.rainbow;
      else if (obj.name === "puddles") obj.renderOrder = TRANSPARENT_ORDER.rainPuddles;
      else if (obj.parent?.name === "harbor-weather") obj.renderOrder = TRANSPARENT_ORDER.puddleGlints;
      else if (obj.parent?.name === "island-miniatures") obj.renderOrder = TRANSPARENT_ORDER.yardShadows;
    });
  }

  /** WebGL has lost its palette textures. Re-submit every visible pose
   * on the first frame back, even when the island clock is paused. */
  public restoreView(): void {
    this.ocean?.invalidate();
    this.invalidateShadows();
    for (const entry of this.buildingEntries.values()) entry.lastPose = undefined;
  }

  public invalidateShadows(): void {
    this.shadowView = undefined;
  }

  public resize(width: number, height: number): void {
    this.invalidateShadows();
    this.viewportWidth = Math.max(1, width);
    this.ocean?.invalidate();
    this.viewportHeight = Math.max(1, height);
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio : 1;
    this.canvasRatio = islandPixelRatio(width, height, dpr);
    const ceiling = this.externalViewport ? scenePixelRatio(width, height, this.canvasRatio) : this.canvasRatio;
    if (ceiling !== this.resolution.ceiling) this.resolution = new IslandResolution(ceiling);
    if (this.externalViewport) this.syncExternalViewport();
    else if (this.renderer) {
      this.renderer.setPixelRatio(this.resolution.ratio);
      this.renderer.setSize(width, height, false);
    }
    this.camera.aspect = Math.max(0.1, width / Math.max(1, height));
    this.camera.updateProjectionMatrix();
  }

  public syncCamera(cam: Camera3D): void {
    const pitch = cameraPitch(cam);
    const horiz = Math.cos(pitch) * cam.distance;
    const vert = Math.sin(pitch) * cam.distance;

    this.camera.position.set(
      cam.targetX + Math.sin(cam.yaw) * horiz,
      LAND_ELEVATION + vert,
      cam.targetZ + Math.cos(cam.yaw) * horiz,
    );
    const nextNear = cameraNearForHeight(vert);
    if (Math.abs(this.camera.near - nextNear) > 0.05) {
      this.camera.near = nextNear;
      this.camera.updateProjectionMatrix();
    }
    this.camera.lookAt(cam.targetX, LAND_ELEVATION + CAMERA_AIM_HEIGHT, cam.targetZ);
    this.camera.updateMatrixWorld();

    // Band shadow frustum by zoom with hysteresis so texel scale stays constant across pans/pinches
    const nextHalf = selectShadowHalf(cam.distance, this.shadowHalf);
    if (nextHalf !== this.shadowHalf) {
      this.shadowHalf = nextHalf;
      const sc = this.sun.shadow.camera;
      const tuning = shadowTuningForHalf(nextHalf, this.sun.shadow.mapSize.x);
      sc.left = -nextHalf;
      sc.right = nextHalf;
      sc.top = nextHalf;
      sc.bottom = -nextHalf;
      sc.near = 2;
      sc.far = tuning.far;
      sc.updateProjectionMatrix();
      this.sun.shadow.bias = tuning.bias;
      this.sun.shadow.normalBias = tuning.normalBias;
      this.sun.shadow.radius = tuning.radius;
      this.invalidateShadows();
    }
    const sunScale = Math.max(1, this.shadowHalf / SHADOW_SUN_REF_HALF);
    this.sun.target.position.set(cam.targetX, LAND_ELEVATION, cam.targetZ);
    this.sun.position.set(
      cam.targetX + this.sunOffset.x * sunScale,
      LAND_ELEVATION + this.sunOffset.y * sunScale,
      cam.targetZ + this.sunOffset.z * sunScale,
    );
  }

  /** Shift the camera just far enough to keep all four possible front edges in view. */
  public frameFacing(
    pos: GridPos,
    footprint: number,
    cam: Camera3D,
    width: number,
    height: number,
    panel: Pick<DOMRect, "left" | "right" | "top">,
    sidePanel: boolean,
  ): GridPos | null {
    if (this.presenter?.frameFacing) {
      return this.presenter.frameFacing(pos, footprint, cam, width, height, panel, sidePanel);
    }
    if (!devWebGL) return null;
    this.syncCamera(cam);
    const offset = (footprint - 1) / 2;
    const center = new THREE.Vector3(pos.x + offset, 0.6, pos.y + offset);
    const ndc = center.clone().project(this.camera);
    const x = (1 + ndc.x) * width / 2;
    const y = (1 - ndc.y) * height / 2;
    const view = this.camera.getViewSize(center.distanceTo(this.camera.position), new THREE.Vector2());
    const radius = (footprint / 2 + 0.65) * height / view.y + 32;
    if (x + radius < panel.left || x - radius > panel.right || y + radius < panel.top) return null;
    const aimX = sidePanel ? Math.max(panel.left / 2, panel.left - radius) : x;
    const aimY = sidePanel ? y : Math.max(panel.top / 2, panel.top - radius);
    if (aimX >= x && aimY >= y) return null;
    return this.framePoint({ x: center.x, y: center.z }, cam, width, height, aimX, aimY);
  }

  /** Put a ground point in the unobstructed part of the screen. */
  public framePoint(
    pos: GridPos,
    cam: Camera3D,
    width: number,
    height: number,
    aimX: number,
    aimY: number,
  ): GridPos | null {
    if (this.presenter?.framePoint) {
      return this.presenter.framePoint(pos, cam, width, height, aimX, aimY);
    }
    if (!devWebGL) return null;
    this.syncCamera(cam);
    const center = new THREE.Vector3(pos.x, 0.6, pos.y);
    // Unproject on the same horizontal plane. The result accounts for zoom, pitch and yaw.
    const raycaster = this.setRayFromScreen(aimX, aimY, width, height);
    const markerPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -center.y);
    const hit = raycaster.ray.intersectPlane(markerPlane, new THREE.Vector3());
    return hit && { x: cam.targetX + center.x - hit.x, y: cam.targetZ + center.z - hit.z };
  }

  public screenToGrid(clientX: number, clientY: number, viewportW: number, viewportH: number, cam: Camera3D): GridPos {
    if (viewportW <= 0 || viewportH <= 0) {
      return { x: -1, y: -1 };
    }
    if (this.presenter?.screenToGrid) {
      return this.presenter.screenToGrid(clientX, clientY, viewportW, viewportH, cam);
    }
    if (!devWebGL) return { x: -1, y: -1 };
    this.syncCamera(cam);
    const raycaster = this.setRayFromScreen(clientX, clientY, viewportW, viewportH);
    const groundPlane = (this.groundPlane ??= new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.groundElevation));
    const hit = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(groundPlane, hit)) {
      return { x: Math.round(hit.x), y: Math.round(hit.z) };
    }
    return { x: -1, y: -1 };
  }

  // Light rays are parallel. A caster can only matter if its shadow
  // enters the view before falling below the lowest receiver.
  private castsIntoView(sphere: THREE.Sphere): boolean {
    if (!this.shadowFrustum.intersectsSphere(sphere)) return false;
    const sun = this.sunOffset;
    if (sun.y <= 0) return true;
    const reach = (sphere.center.y + sphere.radius + 1) / sun.y;
    for (const plane of this.camFrustum.planes) {
      const n = plane.normal;
      const towardsSun = n.x * sun.x + n.y * sun.y + n.z * sun.z;
      if (plane.distanceToPoint(sphere.center) + sphere.radius + 0.3 < Math.min(0, towardsSun * reach)) return false;
    }
    return true;
  }

  private updateFrusta(): void {
    this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();
    this.frustumMat.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.camFrustum.setFromProjectionMatrix(this.frustumMat);

    const sc = this.sun.shadow.camera;
    sc.position.copy(this.sun.position);
    sc.lookAt(this.sun.target.position);
    sc.updateMatrixWorld();
    alignShadowMap(this.sun, this.sunAnchor);
    sc.position.copy(this.sun.position);
    sc.updateMatrixWorld();
    sc.matrixWorldInverse.copy(sc.matrixWorld).invert();
    this.frustumMat.multiplyMatrices(sc.projectionMatrix, sc.matrixWorldInverse);
    this.shadowFrustum.setFromProjectionMatrix(this.frustumMat);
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
    if (this.presenter?.pickBuilding) {
      return this.presenter.pickBuilding(clientX, clientY, viewportW, viewportH, cam);
    }
    if (!devWebGL) return null;
    this.syncCamera(cam);
    const raycaster = this.setRayFromScreen(clientX, clientY, viewportW, viewportH);
    const raySphere = (this.raySphere ??= new THREE.Sphere());

    const candidates: THREE.Object3D[] = [];
    const restored: Array<{ obj: THREE.Object3D; prev: boolean }> = [];
    for (const entry of this.buildingEntries.values()) {
      raySphere.center.set(entry.cx, entry.groundY + 1.4, entry.cz);
      raySphere.radius = entry.boundRadius + 1.2;
      if (!raycaster.ray.intersectsSphere(raySphere)) continue;
      const g = entry.model.group;
      if (!g.visible) {
        restored.push({ obj: g, prev: g.visible });
        g.visible = true;
      }
      g.updateMatrixWorld(true);
      candidates.push(g);
    }
    if (this.kontorBeacon) {
      this.kontorBeacon.wrapper.updateMatrixWorld(true);
      candidates.push(this.kontorBeacon.wrapper);
    }

    let picked: number | null = null;
    if (candidates.length > 0) {
      const hits = raycaster.intersectObjects(candidates, true);
      for (let i = 0; i < hits.length; i++) {
        const hitObj = hits[i]!.object;
        if (!hitObj.visible || hitObj.userData?.ignorePick) continue;
        const buildingId = findBuildingIdOnHierarchy(hitObj);
        if (buildingId !== null) {
          picked = buildingId;
          break;
        }
      }
    }
    for (let i = 0; i < restored.length; i++) {
      restored[i]!.obj.visible = restored[i]!.prev;
    }
    return picked;
  }

  public pickLandmark(x: number, y: number, w: number, h: number, cam: Camera3D): Thread | null {
    if (!this.landmarks.size || w <= 0 || h <= 0) return null;
    if (this.presenter?.pickLandmark) {
      return this.presenter.pickLandmark(x, y, w, h, cam);
    }
    if (!devWebGL) return null;
    this.syncCamera(cam);
    const raycaster = this.setRayFromScreen(x, y, w, h);
    let distance = Infinity;
    let hit: Thread | null = null;
    for (const [thread, {model}] of this.landmarks) {
      const first = raycaster.intersectObject(model.group, true)[0];
      if (first && first.distance < distance) {
        hit = thread;
        distance = first.distance;
      }
    }
    return hit;
  }

  private clearLandmarks() {
    for (const {model} of this.landmarks.values()) {
      this.scene.remove(model.group);
      disposeObject3D(model.group, this.sharedMaterials);
    }
    this.landmarks.clear();
  }

  private syncLandmarks(state: GameState, t: number, reset: boolean) {
    if (reset) this.clearLandmarks();
    if (!state.neighborhood) return;
    for (const thread of THREADS) {
      const stage = chapter(state, thread);
      if (!stage) continue;
      let entry = this.landmarks.get(thread);
      const prev = THREADS[THREADS.indexOf(thread)-1];
      const neighbor = !!prev && chapter(state,prev)>0;
      if (entry?.stage !== stage || entry.neighbor !== neighbor) {
        if (entry) {
          this.scene.remove(entry.model.group);
          disposeObject3D(entry.model.group, this.sharedMaterials);
        }
        const {x,y} = councilQuay(state, thread);
        const choice = state.neighborhood.picks[thread][stage - 1]!.option;
        const level = stage === chapterCount(thread) ? 4 : stage;
        const model = buildCouncilLandmark(this.mats, thread, level, choice);
        addBoardwalk(model.group, this.mats, state, thread, level, x, y, (wx,wz) => this.sampleOverlayY(wx,wz,0));
        model.group.position.set(x, WATER_LEVEL, y);
        model.group.updateMatrixWorld(true);
        this.scene.add(model.group);
        entry = {model, stage, neighbor};
        this.landmarks.set(thread, entry);
      }
      if (!this.externalRender || this.externalEffects) entry.model.animate(t);
    }
  }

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
    if (this.presenter?.screenHitsTrader) {
      return this.presenter.screenHitsTrader(clientX, clientY, viewportW, viewportH, cam);
    }
    if (!devWebGL) return false;
    this.syncCamera(cam);
    this.traderShip.group.updateMatrixWorld(true);
    const raycaster = this.setRayFromScreen(clientX, clientY, viewportW, viewportH);

    const hits = raycaster.intersectObject(this.traderShip.group, true);
    // Raycaster visits hidden children too. The stowed gangplank and
    // mooring lines must not turn open water into a trade button.
    return hits.some(({ object }) => {
      for (let part: THREE.Object3D | null = object; part; part = part.parent) {
        if (!part.visible) return false;
      }
      return true;
    });
  }

  private computeBuildingLayoutHash(state: GameState): number {
    let h = (2166136261 ^ state.seed ^ state.buildings.length) >>> 0;
    const list = state.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      const done = b.buildProgress >= 100 ? 1 : 0;
      const rk = b.roadKind === "stone" ? 2 : 1;
      const v =
        ((b.id & 0x3fff) << 18) ^
        ((b.x & 0x1ff) << 9) ^
        (b.y & 0x1ff) ^
        (done << 31) ^
        (rk << 29);
      // A paused edit can turn or upgrade a building without advancing a tick.
      // The external renderer uses this hash to skip the building scan.
      if (this.externalRender) h = Math.imul(h ^ ((b.facing ?? 4) + 8 * b.tier), 16777619);
      h = Math.imul(h ^ v, 16777619) >>> 0;
    }
    return h;
  }

  private getTerritoryHash(state: GameState, layoutHash: number): number {
    const radius = territoryRadius(state, "kontor");
    if (this.cachedTerritoryLayoutHash === layoutHash && this.cachedTerritorySeed === state.seed &&
        this.cachedTerritoryRadius === radius) {
      return this.cachedTerritoryHash;
    }
    this.cachedTerritoryRadius = radius;
    this.cachedTerritoryLayoutHash = layoutHash;
    this.cachedTerritorySeed = state.seed;
    this.cachedTerritoryHash = computeTerritoryHash(state);
    return this.cachedTerritoryHash;
  }

  private prepared = false;

  /** Drawing earlier works too, but then the browser stops to compile. */
  public async settled(): Promise<void> {
    await this.presenter?.settled?.();
  }

  /** Builds an island before its first frame. The caller can let the browser
   * paint after every step, so the launch screen stays alive. Yields the
   * share that is done. `render` works without it and then builds everything. */
  public *prepare(state: GameState): Generator<number> {
    if (!this.externalRender) return;
    this.resetDynamicWorldState();
    this.ensureTerrain(state);
    this.prepared = true;
    yield 0.25;
    this.ensureForest(state, true);
    this.ensureGroundDetails(state, true);
    yield 0.32;
    this.ensureRoads(state, true);
    yield 0.36;
    const total = state.buildings.length;
    for (let built = 0, start = performance.now(); built < total;) {
      built += 4;
      this.syncBuildings(state, 0, 12, null, false, built);
      if (performance.now() - start < 40) continue;
      yield 0.36 + 0.24 * Math.min(1, built / total);
      start = performance.now();
    }
    while (this.blocks.flush(6)) yield 0.62;
    for (const share of this.presenter?.prepare?.(state) ?? []) yield 0.65 + 0.3 * share;
  }

  public render(
    state: GameState,
    cam: Camera3D,
    overlay: RenderOverlayState,
    timeMs: number,
    lightHour = 10,
    islandHour = lightHour,
    { frameMs = timeMs, paused = false } = {},
  ): void {
    if (!this.renderer && !this.presenter) return;
    const started = this.presenter ? performance.now() : 0;
    const otherIsland =
      this.terrainTiles !== state.tiles ||
      this.terrainSeed !== state.seed ||
      this.terrainMapW !== state.mapWidth ||
      this.terrainMapH !== state.mapHeight;
    const prepared = this.prepared && !otherIsland;
    this.prepared = false;
    const worldReset = prepared || otherIsland || state.tick < this.lastRenderedTick;
    const tickChanged = worldReset || state.tick !== this.lastRenderedTick;
    this.lastRenderedTick = state.tick;
    this.frameId += 1;

    if (worldReset && !prepared) {
      this.resetDynamicWorldState();
    }

    const timeSec = timeMs * 0.001;
    const dtSec =
      this.lastRenderTimeMs === null
        ? 0
        : Math.min(MAX_RENDER_DT_SEC, Math.max(0, (timeMs - this.lastRenderTimeMs) * 0.001));
    this.lastRenderTimeMs = timeMs;

    const external = this.externalRender;

    this.ensureTerrain(state);
    this.applyDaylight(lightHour);
    this.syncCamera(cam);
    this.updateFrusta();

    const layoutHash = this.computeBuildingLayoutHash(state);
    const layoutChanged = worldReset || layoutHash !== this.lastBuildingLayoutHash;
    this.lastBuildingLayoutHash = layoutHash;
    // Tile terrain only changes on mapgen, building placement or house moves (all trigger worldReset/layoutChanged).
    const shouldScanTiles = worldReset || layoutChanged;

    this.ensureForest(state, shouldScanTiles);
    if (this.forestLayer && this.terrainRig) colourSeasons(state.tick, this.terrainRig, this.forestLayer, !external);
    if (!external) {
      this.forestLayer?.cullToFrusta?.(this.camFrustum, this.shadowFrustum);
    }
    if (!external || this.externalEffects) this.syncBuildHelpers(state, overlay, layoutHash);

    this.ensureGroundDetails(state, shouldScanTiles);
    if (!external) {
      this.natureLayer?.cullToFrusta?.(this.camFrustum, this.shadowFrustum);
    }

    this.ensureRoads(state, layoutChanged);
    if (!external) {
      this.originalRoads?.cullToFrusta?.(this.camFrustum, this.shadowFrustum);
      for (const { network } of this.roadNetworks.values()) {
        if (network !== this.originalRoads) network.cullToFrusta?.(this.camFrustum, this.shadowFrustum);
      }

      if (this.terrainRig) {
        cullTerrainToFrustum(this.terrainRig, this.camFrustum);
      }
    }

    const effects = !external || this.externalEffects;
    let rain: number;
    if (!effects) {
      const clock = (timeSec * 1000) / TICK_MS;
      rain = weather(state.seed, islandDay(clock), islandTime(clock).hour).rain;
    } else {
      this.lanterns.begin(this.daylight.nightFactor);
      rain = this.life.begin(state, timeSec, cam, this.camera, this.walkingHeight, layoutChanged, this.lanterns);
    }
    this.sun.intensity = this.daylight.keyIntensity * (1 - 0.42 * rain);
    this.exposure = this.daylight.exposure * (1 - 0.09 * rain);
    if (this.renderer) this.renderer.toneMappingExposure = this.exposure;
    let walkerShadows = false;
    let refresh = false;
    let prev = this.shadowView;
    if (external) {
      if (worldReset || layoutChanged || (tickChanged && this.hasConstructionSites)) {
        this.syncBuildings(state, timeSec, islandHour, cam, false);
      }
    } else {
      // Leave room for small pinch reversals before restoring the fine detail.
      const overview = !worldReset && this.townOverview ? cam.distance > 44 : cam.distance >= 48;
      if (overview !== this.townOverview) {
        this.townOverview = overview;
        this.invalidateShadows();
      }
      // Pace animated shadows in display time at every game speed. On pause,
      // catch up to the final pose once, then reuse it through small camera moves.
      prev = this.shadowView;
      walkerShadows = cam.distance < WALKER_SHADOW_DISTANCE;
      const baseInterval = cam.distance < 14 ? 32 : walkerShadows ? 48 : 64;
      const interval = Math.max(baseInterval, this.resolution.profile.shadowIntervalMs);
      const due = paused ? timeMs !== this.shadowIslandMs : frameMs < this.shadowFrameMs || frameMs - this.shadowFrameMs >= interval;
      refresh = layoutChanged || !prev || due || this.lastSunHour !== this.shadowSunHour ||
        (prev.distance < WALKER_SHADOW_DISTANCE) !== walkerShadows ||
        Math.abs(prev.targetX - cam.targetX) + Math.abs(prev.targetZ - cam.targetZ) > 0.5 ||
        Math.abs(prev.distance - cam.distance) > 0.5 || Math.abs(prev.yaw - cam.yaw) * cam.distance > 0.9 ||
        Math.abs(prev.pitchOffset - cam.pitchOffset) * cam.distance > 0.6;
      this.changedPoses.clear();
      this.syncBuildings(state, timeSec, islandHour, cam, refresh);
    }
    if (effects) {
      if (external) this.collectVisibleEffects(timeSec, cam);
      this.life.finish();
      this.festival.update(state, timeSec, worldReset);
    }
    let mask = 0;
    for (let i = 0; i < AMBITIONS.length; i++) {
      if (state.story?.honors[AMBITIONS[i]!] !== undefined) mask |= 1 << i;
    }
    // A landmark may finish construction without changing the building count.
    if (worldReset || mask !== this.honorMask || (mask && (this.honorTick !== state.tick || this.honorBuildings !== state.buildings.length))) {
      this.honorMask = mask;
      this.honorTick = state.tick;
      this.honorBuildings = state.buildings.length;
      this.marks.length = 0;
      for (const kind of AMBITIONS) {
        if (state.story?.honors[kind] === undefined) continue;
        const b = honorSite(state, kind);
        if (!b) continue;
        const {x,y} = buildingCenter(b);
        this.marks.push({kind,x,z:y});
      }
    }
    this.honors.update(state, timeSec, this.marks, worldReset);
    const crowdVisible = cam.distance < 94;
    if (external) {
      const st = this.street;
      const focusId = st?.focus?.walkerId ?? -1;
      const camPos = this.camera.position;
      const crowdSame =
        !worldReset &&
        this.crowdCacheState === state &&
        this.crowdCacheTick === state.tick &&
        this.crowdCacheTimeSec === timeSec &&
        this.crowdCacheHour === islandHour &&
        this.crowdCacheLayout === layoutHash &&
        this.crowdCacheHasStreet === Boolean(st) &&
        this.crowdCacheCamX === camPos.x &&
        this.crowdCacheCamY === camPos.y &&
        this.crowdCacheCamZ === camPos.z &&
        this.crowdCacheYaw === cam.yaw &&
        this.crowdCachePitch === cam.pitchOffset &&
        (!st || (
          this.crowdCacheWalkers === st.walkers &&
          this.crowdCacheFraction === st.fraction &&
          this.crowdCacheSlot === (st.slot ?? -1) &&
          this.crowdCacheRoutines === (st.routines ?? null) &&
          this.crowdCacheCarts === st.carts &&
          this.crowdCacheFocusId === focusId
        ));
      if (!crowdSame) {
        this.crowd.group.visible = false;
        this.streetCullPlanes.cam = this.camFrustum.planes;
        this.streetCullPlanes.shd = this.shadowFrustum.planes;
        this.crowd.update(state, timeSec, this.walkingHeight, islandHour, this.walkerInView, false,
          st, camPos, this.streetCullPlanes);
        this.crowdCacheState = state;
        this.crowdCacheTick = state.tick;
        this.crowdCacheTimeSec = timeSec;
        this.crowdCacheHour = islandHour;
        this.crowdCacheLayout = layoutHash;
        this.crowdCacheHasStreet = Boolean(st);
        this.crowdCacheCamX = camPos.x;
        this.crowdCacheCamY = camPos.y;
        this.crowdCacheCamZ = camPos.z;
        this.crowdCacheYaw = cam.yaw;
        this.crowdCachePitch = cam.pitchOffset;
        this.crowdCacheWalkers = st?.walkers ?? null;
        this.crowdCacheFraction = st ? st.fraction : Number.NaN;
        this.crowdCacheSlot = st?.slot ?? -1;
        this.crowdCacheRoutines = st?.routines ?? null;
        this.crowdCacheCarts = st?.carts;
        this.crowdCacheFocusId = focusId;
      }
      this.crowd.group.visible = crowdVisible;
    } else {
      this.crowd.group.visible = crowdVisible;
      this.crowd.update(state, timeSec, this.walkingHeight, islandHour, this.walkerInView, walkerShadows,
        this.street, this.camera.position);
    }
    if (effects) {
      this.fleetShips.update(state,timeSec,worldReset);
      const stage = state.expedition?.stage ?? 0;
      if (worldReset || stage !== this.hallStage) {
        this.removeExhibition();
        if (stage) {
          const k = state.buildings.find(b => b.type === "kontor")!;
          this.exhibition = buildExhibition(this.mats,stage,Math.floor((state.seed-CAMPAIGN_BASE)/10));
          this.exhibition.group.position.set(k.x+10, WATER_LEVEL, k.y+16);
          this.scene.add(this.exhibition.group);
          this.hallStage = stage;
        }
      }
      this.exhibition?.animate(timeSec);
    }
    if (effects || worldReset || layoutChanged || tickChanged) {
      this.syncKontorBeacon(state, timeSec);
    } else if (this.terrainRig) {
      this.terrainRig.harbourLight.z = this.daylight.nightFactor;
    }
    this.syncCarriers(state, timeSec, dtSec, worldReset);
    if (effects) {
      this.followRing.visible = false;
      const follow = overlay.following;
      if (this.street?.focus) {
        const {x,z} = this.street.focus;
        // On coastal slopes the opposite curb can stand above the middle
        // of the road. Clear the highest point under the ring's four tips.
        let ground = this.sampleOverlayY(x,z,.104);
        for (let k=0; k<8; k++) {
          const a = k*Math.PI/4;
          ground = Math.max(ground, this.sampleOverlayY(x+.55*Math.cos(a),z+.55*Math.sin(a),.104));
        }
        this.followRing.position.set(x,ground,z);
        this.followRing.scale.setScalar(1.76 + .055*Math.sin(timeSec*3));
        this.followRing.visible = true;
      } else if (follow) {
        const walker = follow.mode === "walk" ? this.pedestrians.find(p => p.slot === follow.id) : undefined;
        const cart = follow.mode === "cart" ? this.carrierPosition(follow.id) : undefined;
        if ((walker?.active && walker.activity !== "indoors") || cart) {
          const x = walker?.x ?? cart!.displayX;
          const z = walker?.z ?? cart!.displayZ;
          this.followRing.position.set(x, this.sampleOverlayY(x,z,0.083), z);
          this.followRing.scale.setScalar(cart ? 1.65 : 1);
          this.followRing.visible = true;
        }
      }
      this.sightline.aim(this.camera,this.street?.focus ? this.followRing.position : undefined);
    }
    this.syncTraderAndBirds(state, timeSec, dtSec, worldReset);
    this.syncLandmarks(state, timeSec, worldReset);
    if (effects) {
      this.bay.update(state, timeSec, lightHour, this.traderShip.group.visible ? this.traderShip.group : null, worldReset, Boolean(this.ocean || this.externalEffects));
    }
    this.syncOverlay(state, overlay, layoutHash);
    if (this.externalEffects && this.terrainRig) {
      this.facingMarker?.align(this.camera, this.viewportHeight);
      const stars = this.terrainRig.starsMesh;
      if (stars) {
        stars.visible = this.daylight.starOpacity > 0.005;
        (stars.material as THREE.PointsMaterial).opacity = this.daylight.starOpacity;
      }
    }

    if (!external && this.renderer) {
      if (this.terrainRig) {
        const water = this.terrainRig.waterMesh.material as THREE.MeshStandardMaterial;
        if (!this.ocean) water.bumpScale = 0.052 * (1 - THREE.MathUtils.smoothstep(cam.distance, 36, 115));
        animateWater(this.terrainRig, timeSec, this.daylight.foamOpacityScale);
      }

      this.forestLayer?.setWindTime(timeSec);

      if (this.natureLayer) {
        const swayX = Math.sin(timeSec * 1.75) * 0.012;
        for (let i = 0; i < this.natureLayer.swayMeshes.length; i++) {
          this.natureLayer.swayMeshes[i]!.position.x = swayX;
        }
      }

      this.facingMarker?.align(this.camera, this.viewportHeight);
      // A block flush may have invalidated the map during syncBuildings.
      this.renderer.shadowMap.needsUpdate = refresh || !this.shadowView;
      if (this.renderer.shadowMap.needsUpdate) {
        this.shadowFrameMs = frameMs;
        this.shadowIslandMs = timeMs;
        this.shadowSunHour = this.lastSunHour;
        this.shadowView = Object.assign(prev ?? {}, cam);
      }
    }
    if (!external && this.renderer && this.ocean && this.terrainRig) {
      this.renderer.info.reset();
      this.ocean.prepare(state, this.terrainRig, this.camera, this.sun, this.daylight, timeSec,
        layoutChanged, paused, this.resolution.level > 0, this.resolution.profile.mirror);
    }
    if (this.presenter) this.presenter.draw(timeMs, started, frameMs, paused);
    else this.renderer?.render(this.scene, this.camera);
  }

  // The external path can reuse a building snapshot while the camera moves.
  // Emit from visible buildings every frame, independent of geometry rebuilds.
  private rebuildEffectCells(): void {
    const CELL = 10;
    const map = new Map<string, BuildingEntry[]>();
    for (const e of this.buildingEntries.values()) {
      if (e.isSite) continue;
      const key = `${Math.floor(e.cx / CELL)},${Math.floor(e.cz / CELL)}`;
      let list = map.get(key);
      if (!list) {
        list = [];
        map.set(key, list);
      }
      list.push(e);
    }
    const cells: Array<{ cx: number; cy: number; cz: number; radius: number; entries: BuildingEntry[] }> = [];
    for (const entries of map.values()) {
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i]!;
        const r = e.boundRadius;
        const y = e.groundY + 1.4;
        if (e.cx - r < minX) minX = e.cx - r;
        if (e.cx + r > maxX) maxX = e.cx + r;
        if (y - r < minY) minY = y - r;
        if (y + r > maxY) maxY = y + r;
        if (e.cz - r < minZ) minZ = e.cz - r;
        if (e.cz + r > maxZ) maxZ = e.cz + r;
      }
      const hx = (maxX - minX) * 0.5;
      const hy = (maxY - minY) * 0.5;
      const hz = (maxZ - minZ) * 0.5;
      cells.push({
        cx: (minX + maxX) * 0.5,
        cy: (minY + maxY) * 0.5,
        cz: (minZ + maxZ) * 0.5,
        radius: Math.sqrt(hx * hx + hy * hy + hz * hz),
        entries,
      });
    }
    this.effectCells = cells;
    this.effectCellsLayout = this.lastBuildingLayoutHash;
    this.effectCellsSeed = this.terrainSeed;
    this.effectCellsCount = this.buildingEntries.size;
  }

  private collectVisibleEffects(time: number, cam: Camera3D) {
    this.smokePool.begin();
    if (
      this.effectCellsLayout !== this.lastBuildingLayoutHash ||
      this.effectCellsSeed !== this.terrainSeed ||
      this.effectCellsCount !== this.buildingEntries.size
    ) {
      this.rebuildEffectCells();
    }
    const sphere = this.cullSphere;
    const frustum = this.camFrustum;
    const litNight = this.daylight.nightFactor > 0.01;
    const camX = this.camera.position.x;
    const camZ = this.camera.position.z;
    const cells = this.effectCells;
    for (let c = 0; c < cells.length; c++) {
      const cell = cells[c]!;
      sphere.center.set(cell.cx, cell.cy, cell.cz);
      sphere.radius = cell.radius;
      if (!frustum.intersectsSphere(sphere)) continue;
      const entries = cell.entries;
      for (let j = 0; j < entries.length; j++) {
        const e = entries[j]!;
        if (e.isSite) continue;
        sphere.center.set(e.cx, e.groundY + 1.4, e.cz);
        sphere.radius = e.boundRadius;
        if (!frustum.intersectsSphere(sphere)) continue;
        const b = e.building;
        if (b.type === "house") this.life.yard(b, e.groundY, e.model.group.rotation.y, cam);
        if (b.onFire || b.paused) continue;
        if (litNight) this.lanterns.illuminate(e.model);
        const emitters = e.smokeEmitters;
        if (emitters.length > 0) {
          const dx = e.cx - camX;
          const dz = e.cz - camZ;
          if (dx * dx + dz * dz <= 2304) {
            for (let i = 0; i < emitters.length; i++) this.smokePool.emit(emitters[i]!, time);
          }
        }
      }
    }
    this.smokePool.end();
    this.lanterns.finish();
  }

  private removeExhibition() {
    if (!this.exhibition) return;
    this.scene.remove(this.exhibition.group);
    disposeObject3D(this.exhibition.group, this.sharedMaterials);
    this.exhibition=null;
    this.hallStage=0;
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
    this.originalRoads = undefined;
    this.roadNetworks.clear();
    this.machinery.release();
    this.blocks.clear();
    this.mergedTown.clear();
    this.villagerBatch.dispose();
    this.smokePool.dispose();
    this.life.dispose();
    this.scene.remove(this.life);
    this.flock.dispose();
    this.scene.remove(this.flock);
    this.scene.remove(this.mergedTown.group, this.villagerBatch.group, this.smokePool.group);
    if (this.kontorBeacon) {
      this.kontorBeacon.nightRig.light.dispose();
    }
    this.clearAndDisposeGroup(this.buildingGroup);
    this.buildingEntries.clear();
    this.kontorBeacon = null;
    this.lastDaylightHour = Number.NaN;
    this.lastSunHour = Number.NaN;
    this.lastDaylightTerrainRig = null;
    this.lastSkyTerrainRig = null;
    this.lastSkyAppliedHour = Number.NaN;
    this.removeExhibition();
    this.clearAndDisposeGroup(this.fleetShips.group);
    this.clearLandmarks();
    this.scene.remove(this.bay.group, this.followRing, this.lanterns);
    disposeObject3D(this.lanterns, this.sharedMaterials);
    disposeObject3D(this.followRing, this.sharedMaterials);
    this.bay.dispose();
    this.crowd.dispose();
    disposeObject3D(this.fleet.group, this.sharedMaterials);
    this.honors.dispose();
    this.delivery.geometry.dispose();
    this.delivery.material.dispose();
    disposeObject3D(this.festival.mesh, this.sharedMaterials);
    this.carrierEntries.clear();
    this.crowdCacheState = null;
    this.lastRenderTimeMs = null;
    this.clearAndDisposeGroup(this.buildGridGroup);
    this.clearAndDisposeGroup(this.siteGroup);
    this.facingMarker = undefined;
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
    disposeRoadMaterials(this.roadMats);
    this.fireMat.dispose();
    this.sun.dispose();
    this.hemi.dispose();
    this.reflected.dispose();
    this.ocean?.dispose();
    this.presenter?.dispose();
    this.renderer?.dispose();
  }

  private applyDaylight(lightHour: number): void {
    if (
      this.lastDaylightTerrainRig === this.terrainRig &&
      !Number.isNaN(this.lastDaylightHour) &&
      Math.abs(lightHour - this.lastDaylightHour) < 1e-6
    ) {
      return;
    }
    this.lastDaylightHour = lightHour;
    this.lastDaylightTerrainRig = this.terrainRig;
    const d = sampleDaylight(lightHour, this.daylight);
    const sunHour = quantizeShadowHour(lightHour);
    if (sunHour !== this.lastSunHour) {
      this.lastSunHour = sunHour;
      sampleSunOffset(sunHour, this.sunOffset);
    }

    this.exposure = d.exposure;
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.copy(d.fogColor);
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(d.fogColor);
      this.scene.fog.density = this.baseFogDensity * d.fogDensityScale;
    }

    this.sun.color.copy(d.keyColor);
    this.sun.intensity = d.keyIntensity;
    this.hemi.color.copy(d.hemiSky);
    this.hemi.groundColor.copy(d.hemiGround);
    this.hemi.intensity = d.hemiIntensity;
    this.reflected.color.copy(d.fillColor);
    this.reflected.intensity = d.fillIntensity;
    this.reflected.position.copy(d.fillPosition);

    // Warm glowing windows and harbor lanterns via the existing shared material
    this.mats.windowGlow.color.copy(this.windowBaseColor).multiply(d.windowColor);
    this.mats.windowGlow.emissive.copy(d.windowEmissive);
    this.mats.windowGlow.emissiveIntensity = d.windowEmissiveIntensity;

    // Keep placement ghosts and territory build grid clear and readable at night
    this.ghostValidMat.emissiveIntensity = 0.42 + d.nightFactor * 0.24;
    this.ghostInvalidMat.emissiveIntensity = 0.46 + d.nightFactor * 0.24;
    this.gridLineMat.opacity = 0.24 + d.nightFactor * 0.08;

    if (this.terrainRig) {
      if (!this.ocean || this.externalRender) applyWaterDaylight(this.terrainRig, d);
      if (!this.externalRender) {
        const skyChanged =
          this.lastSkyTerrainRig !== this.terrainRig ||
          Number.isNaN(this.lastSkyAppliedHour) ||
          Math.abs(d.hour - this.lastSkyAppliedHour) >= 1 / 60;
        if (skyChanged) {
          applySkyDomeLighting(this.terrainRig, d);
          this.lastSkyAppliedHour = d.hour;
          this.lastSkyTerrainRig = this.terrainRig;
        }
      }
    }
  }

  private getRaycaster(): import("three").Raycaster {
    if (!this.raycaster) {
      if (!devWebGL) throw new Error("Picking requires an active island renderer");
      this.raycaster = new devWebGL.Raycaster();
      this.raycaster.layers.enable(1);
    }
    return this.raycaster;
  }

  private setRayFromScreen(clientX: number, clientY: number, viewportW: number, viewportH: number): import("three").Raycaster {
    const aspect = Math.max(0.1, viewportW / Math.max(1, viewportH));
    if (Math.abs(this.camera.aspect - aspect) > 1e-4) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    const ndcX = (clientX / viewportW) * 2 - 1;
    const ndcY = -(clientY / viewportH) * 2 + 1;
    const ndc = (this.ndcVec ??= new THREE.Vector2());
    ndc.set(ndcX, ndcY);
    const raycaster = this.getRaycaster();
    raycaster.setFromCamera(ndc, this.camera);
    return raycaster;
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
  private placementGround(type: BuildingType, x: number, y: number): { groundY: number; skirtDepth: number } {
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

  /** Builds a finished building model; fisheries turn toward real water and houses orient to their street. */
  private buildPlacedModel(
    state: GameState,
    type: BuildingType,
    tier: Building["tier"],
    seedId: number,
    x: number,
    y: number,
    groundY: number,
    facing?: Facing,
  ): AnimatedModel {
    // Waterfront buildings turn on their platforms. Keep the boats and piers
    // aligned with the actual coast even when the facade faces inland.
    if (type === "kontor") return buildBuilding3D(type, tier, this.mats, seedId, undefined, facing);
    if (type === "fishery") {
      const layout = fisheryWaterLayout(state, x, y);
      const coast = facingFromYaw(layout.yaw);
      const turn = (((facing ?? coast) - coast + 4) % 4) as Facing;
      const model = buildBuilding3D(type, tier, this.mats, seedId, {
        boatAlong: layout.boatAlong,
        waterLocalY: WATER_LEVEL - groundY,
        hasWater: layout.hasWater,
      }, turn);
      model.group.rotation.y = layout.yaw;
      return model;
    }
    const model = buildIndustry3D(type, this.mats, seedId) ?? buildBuilding3D(type, tier, this.mats, seedId);
    model.group.rotation.y = facingToYaw(facing ?? 0);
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
    this.machinery.release();
    this.blocks.clear(this.presenter?.townBlockSize);
    this.mergedTown.clear();
    this.villagerBatch.clear();
    this.smokePool.begin();
    this.smokePool.end();
    this.clearAndDisposeGroup(this.roadGroup);
    this.originalRoads = undefined;
    this.roadNetworks.clear();
    this.lastBuildingLayoutHash = -1;
    this.cachedTerritoryLayoutHash = -1;
    this.clearAndDisposeGroup(this.buildGridGroup);
    this.clearAndDisposeGroup(this.siteGroup);
    // Tear down cached entries so reused IDs on a new island or imported save never retain stale transforms
    for (const entry of this.buildingEntries.values()) {
      this.buildingGroup.remove(entry.model.group);
      disposeObject3D(entry.model.group, this.sharedMaterials);
    }
    this.buildingEntries.clear();

    if (this.kontorBeacon) {
      this.kontorBeacon.nightRig.light.dispose();
      this.buildingGroup.remove(this.kontorBeacon.wrapper);
      disposeObject3D(this.kontorBeacon.wrapper, this.sharedMaterials);
      this.kontorBeacon = null;
    }

    this.carrierEntries.clear();
    this.crowdCacheState = null;
    this.lastRenderTimeMs = null;

    this.traderMotion.initialized = false;
    this.traderMotion.wasVisible = false;
    this.lastKontorCenterKey = "";
    this.forestHash = -1;
    this.natureHash = -1;
    this.roadTopologyVersion += 1;
    this.lastBuildGridSig = "";
    this.lastSurvey = "";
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
    this.terrainRig = buildThreeTerrain(state, this.mats.cobble.map, this.externalRender ? undefined : this.ocean);
    this.terrainRig.waterMesh.renderOrder = TRANSPARENT_ORDER.water;
    if (this.terrainRig.rippleMesh) this.terrainRig.rippleMesh.renderOrder = TRANSPARENT_ORDER.shoreRipple;
    if (this.terrainRig.foamMesh) this.terrainRig.foamMesh.renderOrder = TRANSPARENT_ORDER.shoreFoam;
    if (this.terrainRig.sparkleMesh) this.terrainRig.sparkleMesh.renderOrder = TRANSPARENT_ORDER.waterSparkles;
    this.terrainTiles = state.tiles;
    this.scene.add(this.terrainRig.group);

    this.terrainSeed = state.seed;
    this.terrainMapW = state.mapWidth;
    this.terrainMapH = state.mapHeight;
    this.sunAnchor.x = state.mapWidth * 0.5;
    this.sunAnchor.y = LAND_ELEVATION;
    this.sunAnchor.z = state.mapHeight * 0.5;

    // Ease horizon fog density smoothly on wider 72x72 and 96x96 islands so far coasts stay crisp
    const mapSpan = Math.max(48, state.mapWidth, state.mapHeight);
    this.baseFogDensity = Math.min(0.0064, 0.31 / mapSpan);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.density = this.baseFogDensity;
    }
    this.lastSkyTerrainRig = null;

    this.forestHash = -1;
    this.natureHash = -1;
    this.roadTopologyVersion += 1;
    this.lastBuildGridSig = "";
    this.lastSurvey = "";
    this.lastOverlaySig = "";
  }

  private ensureForest(state: GameState, shouldScanTiles: boolean): void {
    if (this.forestLayer && !shouldScanTiles) return;
    const hash = computeForestHash(state);
    if (hash === this.forestHash) return;
    this.forestHash = hash;
    this.invalidateShadows();

    this.clearAndDisposeGroup(this.forestGroup);
    const sampleHeight = this.terrainRig ? this.terrainRig.sampleHeight : () => LAND_ELEVATION;
    this.forestLayer = buildInstancedForest(state, this.mats, sampleHeight);
    this.forestGroup.add(this.forestLayer.group);
  }

  private ensureGroundDetails(state: GameState, shouldScanTiles: boolean): void {
    if (this.natureLayer && !shouldScanTiles) return;
    const hash = computeOccupancyHash(state);
    if (hash === this.natureHash) return;
    this.natureHash = hash;
    if (this.terrainRig) updateGroundWear(this.terrainRig.groundWear, state);

    this.clearAndDisposeGroup(this.natureGroup);
    const sampleHeight = this.terrainRig ? this.terrainRig.sampleHeight : () => LAND_ELEVATION;
    this.natureLayer = buildGroundDetails(state, sampleHeight);
    this.natureGroup.add(this.natureLayer.group);
  }

  /** Exact physical road/footway lift above sculpted terrain at world (x, z), matching `threeRoads.ts`.
   * Returns 0 on grass and painted courtyard cobbles so feet and wheels never float above meadow ground. */
  private surfaceLiftAt(wx: number, wz: number): number {
    const w = this.roadSurfaceW;
    const h = this.roadSurfaceH;
    if (w <= 0 || h <= 0) return 0;
    const gx = Math.round(wx);
    const gz = Math.round(wz);
    if (gx < 0 || gz < 0 || gx >= w || gz >= h) return 0;
    const cell = this.roadSurfaceGrid[gz * w + gx]!;
    if (cell === 0) return 0;

    const dx = wx - gx;
    const dz = wz - gz;
    const hasN = gz > 0 && this.roadSurfaceGrid[(gz - 1) * w + gx]! !== 0;
    const hasE = gx + 1 < w && this.roadSurfaceGrid[gz * w + gx + 1]! !== 0;
    const hasS = gz + 1 < h && this.roadSurfaceGrid[(gz + 1) * w + gx]! !== 0;
    const hasW = gx > 0 && this.roadSurfaceGrid[gz * w + gx - 1]! !== 0;
    return roadSurfaceLift(dx, dz, cell === 2 ? "stone" : "dirt", hasN, hasE, hasS, hasW, this.hasFootways);
  }

  private syncRoadSurfaceGrid(state: GameState, roads: ReadonlyMap<number, RoadKind>): void {
    const size = state.mapWidth * state.mapHeight;
    if (this.roadSurfaceGrid.length !== size) {
      this.roadSurfaceGrid = new Uint8Array(size);
    } else {
      this.roadSurfaceGrid.fill(0);
    }
    this.roadSurfaceW = state.mapWidth;
    this.roadSurfaceH = state.mapHeight;
    for (const [idx, kind] of roads) {
      if (idx >= 0 && idx < size) {
        this.roadSurfaceGrid[idx] = kind === "stone" ? 2 : 1;
      }
    }
  }

  private ensureRoads(state: GameState, layoutChanged: boolean): void {
    if (this.hasFootways !== this.showFootways) {
      this.hasFootways = this.showFootways;
      this.roadNetworks.clear();
      layoutChanged = true;
    }
    if (!layoutChanged) return;
    const { districts, roads } = roadDistricts(state);
    this.syncRoadSurfaceGrid(state, roads);
    // Load the island as one street mesh per material. On edits, retire
    // just the changed districts from those meshes and draw replacements.
    let retained = false;
    for (const [key, { signature, network }] of this.roadNetworks) {
      if (districts.get(key)?.signature === signature) {
        if (network === this.originalRoads) retained = true;
        continue;
      }
      if (network === this.originalRoads) {
        network.retireDistrict?.(key);
      } else {
        this.roadGroup.remove(network.group);
        disposeObject3D(network.group, this.sharedMaterials);
      }
      this.roadNetworks.delete(key);
      this.roadTopologyVersion++;
    }
    if (!retained) {
      this.clearAndDisposeGroup(this.roadGroup);
      this.roadNetworks.clear();
      this.originalRoads = undefined;
      if (!roads.size) return;
      const all = state.buildings.filter(b => b.type === "road");
      const network = buildRoadNetwork(state, all, this.sampleOverlayY.bind(this), this.roadMats, roads, this.hasFootways);
      this.originalRoads = network;
      this.roadGroup.add(network.group);
      for (const [key, { signature }] of districts) this.roadNetworks.set(key, { signature, network });
      this.roadTopologyVersion++;
      return;
    }
    for (const [key, { signature, members }] of districts) {
      if (this.roadNetworks.has(key)) continue;
      const network = buildRoadNetwork(state, members, this.sampleOverlayY.bind(this), this.roadMats, roads, this.hasFootways);
      this.roadNetworks.set(key, { signature, network });
      this.roadGroup.add(network.group);
      this.roadTopologyVersion++;
    }
  }

  private extractSmokeEmitters(root: THREE.Object3D): SmokeEmitterSpec[] {
    const specs: SmokeEmitterSpec[] = [];
    root.traverse((obj) => {
      const meta = obj.userData?.smokeEmitter as Omit<SmokeEmitterSpec, "host"> | undefined;
      if (!meta) return;
      obj.visible = false;
      // Standalone models use local puffs. The island uses one shared pool.
      obj.userData.releaseSmoke?.();
      delete obj.userData.releaseSmoke;
      specs.push({
        ...meta,
        host: obj.parent ?? root,
      });
    });
    return specs;
  }

  private readonly townView = new THREE.Matrix4();
  private readonly changedPoses = new Set<THREE.Group>();

  /** With a limit it only builds the models of the first buildings in the list. */
  private syncBuildings(
    state: GameState, timeSec: number, islandHour: number, cam: Camera3D | null, refresh: boolean,
    limit = state.buildings.length,
  ): void {
    const external = this.externalRender;
    if (!external) {
      this.flock.begin();
      this.smokePool.begin();
    }
    const frame = this.frameId;
    const buildings = state.buildings;
    let nonRoadCount = 0;
    let hasSites = false;

    for (let i = 0; i < Math.min(limit, buildings.length); i++) {
      const b = buildings[i]!;
      if (b.type === "road") continue;
      nonRoadCount++;

      const isSite = b.buildProgress < 100;
      if (isSite) hasSites = true;
      // Only a waterfront turn changes the geometry baked into a model.
      const quay = !isSite && (b.type === "kontor" || b.type === "fishery");
      const quayFacing = quay ? b.facing : undefined;

      let entry = this.buildingEntries.get(b.id);
      let freshlyCreated = false;

      if (
        !entry ||
        entry.type !== b.type ||
        entry.tier !== b.tier ||
        entry.isSite !== isSite ||
        entry.x !== b.x ||
        entry.y !== b.y ||
        entry.quayFacing !== quayFacing
      ) {
        if (entry) {
          if (!entry.isSite) {
            this.blocks.change(entry.model.group, false);
            if (entry.hasVillagers) this.villagerBatch.unregisterBuilding(b.id);
          }
          this.buildingGroup.remove(entry.model.group);
          disposeObject3D(entry.model.group, this.sharedMaterials);
        }
        const fp = BUILDING_DEFS[b.type].footprint;
        const cx = b.x + (fp - 1) * 0.5;
        const cz = b.y + (fp - 1) * 0.5;
        const { groundY, skirtDepth } = this.placementGround(b.type, b.x, b.y);
        const boundRadius = fp * 0.85 + 2.8;

        const resolvedFacing = buildingFacing(state, b.type, b, b.facing);
        if (isSite) {
          const site = buildConstructionSite3D(this.mats, fp);
          site.group.rotation.y = facingToYaw(resolvedFacing);
          if (skirtDepth > 0) addGroundSkirt(site.group, fp, skirtDepth, this.mats.stoneMasonry);
          site.group.position.set(cx, groundY, cz);
          site.group.userData.buildingId = b.id;
          site.group.updateMatrixWorld(true);
          this.buildingGroup.add(site.group);
          entry = {
            building: b,
            type: b.type,
            tier: b.tier,
            isSite: true,
            x: b.x,
            y: b.y,
            quayFacing,
            cx,
            cz,
            groundY,
            boundRadius,
            model: { group: site.group, animate: site.animate },
            setProgress: site.setProgress,
            facing: resolvedFacing,
            rawFacing: b.facing,
            roadTopologyVersion: this.roadTopologyVersion,
            smokeEmitters: [],
            hasVillagers: false,
            poseVisible: true,
            seenFrame: frame,
          };
        } else {
          const model = this.buildPlacedModel(state, b.type, b.tier, b.id, b.x, b.y, groundY, resolvedFacing);
          if (skirtDepth > 0) addGroundSkirt(model.group, fp, skirtDepth, this.mats.stoneMasonry);
          batchArchitecture(model, { splitDetail: true });
          model.group.position.set(cx, groundY, cz);
          model.group.userData.buildingId = b.id;
          model.group.updateMatrixWorld(true);
          this.buildingGroup.add(model.group);
          this.blocks.change(model.group, true);
          const smokeEmitters = this.extractSmokeEmitters(model.group);
          const hasVillagers = this.villagerBatch.registerBuilding(b.id, model.group);
          entry = {
            building: b,
            type: b.type,
            tier: b.tier,
            isSite: false,
            x: b.x,
            y: b.y,
            quayFacing,
            cx,
            cz,
            groundY,
            boundRadius,
            model,
            facing: resolvedFacing,
            rawFacing: b.facing,
            roadTopologyVersion: this.roadTopologyVersion,
            smokeEmitters,
            hasVillagers,
            moving: model.group.children.filter(child => !child.userData.architecture),
            poseVisible: true,
            seenFrame: frame,
          };
        }
        this.buildingEntries.set(b.id, entry);
        freshlyCreated = true;
      } else {
        entry.building = b;
        entry.seenFrame = frame;
        const streetsChanged = b.type === "house" && entry.roadTopologyVersion !== this.roadTopologyVersion;
        if (entry.rawFacing !== b.facing || streetsChanged) {
          entry.rawFacing = b.facing;
          entry.roadTopologyVersion = this.roadTopologyVersion;
          const nextFacing = buildingFacing(state, b.type, b, b.facing);
          if (nextFacing !== entry.facing) {
            entry.facing = nextFacing;
            entry.lastPose = undefined;
            entry.model.group.rotation.y = facingToYaw(nextFacing);
            entry.model.group.updateMatrixWorld(true);
            if (!entry.isSite) this.blocks.change(entry.model.group, true);
          }
        }
      }

      if (entry.isSite && entry.setProgress) {
        entry.setProgress(b.buildProgress);
        if (external) entry.model.group.updateMatrixWorld(true);
      }
      if (external) continue;

      // Frustum cull off-camera / off-shadow buildings to avoid traversing & animating hidden subtrees
      this.cullSphere.center.set(entry.cx, entry.groundY + 1.4, entry.cz);
      this.cullSphere.radius = entry.boundRadius;
      const inView = this.camFrustum.intersectsSphere(this.cullSphere);
      const visible = inView || this.castsIntoView(this.cullSphere);
      // Distant workshops occupy a few pixels. Stagger their poses across
      // frames, leaving navigation, particles and nearby action at full rate.
      const distance = this.camera.position.distanceToSquared(this.cullSphere.center);
      const hz = distance > 32 ** 2 ? 20 : distance > 14 ** 2 ? 30 : 0;
      const phase = (b.id * 0.61803398875) % 1;
      // House smoke has its own pool. Only the yard resident needs this pose.
      const hideResident = this.townOverview && b.type === "house" && !entry.isSite && !b.onFire;
      const poseVisible = visible && !hideResident;
      const pose = !hideResident && (
        !entry.poseVisible || entry.lastPose === undefined || entry.isSite || b.onFire || !!entry.fireMesh ||
        ((inView || refresh) && (!hz || Math.floor(timeSec * hz + phase) !== Math.floor(entry.lastPose * hz + phase)))
      );
      if (poseVisible !== entry.poseVisible || (poseVisible && pose)) this.changedPoses.add(entry.model.group);
      entry.poseVisible = poseVisible;
      entry.model.group.visible = visible;

      const working = !b.paused && !b.onFire;
      if (pose && (visible || freshlyCreated)) {
        if (working) entry.model.animate(timeSec, islandHour);
        entry.lastPose = timeSec;
      }

      // Fire visual indicator
      if (b.onFire) {
        if (!entry.fireMesh) {
          const fm = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.1, 7), this.fireMat);
          fm.userData.transient = true;
          fm.position.y = 1.65;
          entry.model.group.add(fm);
          entry.fireMesh = fm;
        }
        if (visible) {
          entry.fireMesh.scale.y = 0.85 + Math.sin(timeSec * 15 + b.id) * 0.25;
        }
      } else if (entry.fireMesh) {
        entry.model.group.remove(entry.fireMesh);
        disposeObject3D(entry.fireMesh, this.sharedMaterials);
        entry.fireMesh = undefined;
      }

      if (visible) {
        const root = entry.model.group;
        if (pose) {
          root.updateWorldMatrix(false, false);
          for (const piece of entry.moving ?? root.children) piece.updateMatrixWorld(true);
          if (entry.moving) entry.fireMesh?.updateMatrixWorld(true);
        }
        if (b.type === "sheep_farm" && !entry.isSite) this.flock.submit(root);
        if (inView && b.type === "house") this.life.yard(b, entry.groundY, root.rotation.y, cam!);
        if (inView && working) {
          this.lanterns.illuminate(entry.model);
          for (const emitter of entry.smokeEmitters) this.smokePool.emit(emitter, timeSec);
        }
      }
    }

    if (limit < buildings.length) return;
    this.hasConstructionSites = hasSites;
    if (this.buildingEntries.size > nonRoadCount) {
      for (const [id, entry] of this.buildingEntries) {
        if (entry.seenFrame !== frame) {
          if (!entry.isSite) {
            this.blocks.change(entry.model.group, false);
            if (entry.hasVillagers) this.villagerBatch.unregisterBuilding(id);
          }
          this.buildingGroup.remove(entry.model.group);
          disposeObject3D(entry.model.group, this.sharedMaterials);
          this.buildingEntries.delete(id);
        }
      }
    }

    if (external) {
      this.blocks.flush();
      return;
    }

    this.villagerBatch.rebuildIfDirty();
    for (const [id, entry] of this.buildingEntries) {
      if (entry.hasVillagers) {
        this.villagerBatch.syncBuilding(id, entry.poseVisible, this.changedPoses.has(entry.model.group));
      }
    }

    this.villagerBatch.finish();
    this.smokePool.end();
    const smokeMesh = this.smokePool.group.children[0];
    if (smokeMesh) smokeMesh.renderOrder = TRANSPARENT_ORDER.chimneySmoke;
    this.flock.finish();
    this.lanterns.finish();
    if (this.blocks.flush()) {
      this.invalidateShadows();
      this.mergedTown.syncFrom(this.blocks);
      const roots: THREE.Group[] = [];
      for (const { members } of this.blocks.entries()) roots.push(...members);
      this.machinery.rebuild(roots);
      this.sightline.install(this.mergedTown.group);
      this.sightline.install(this.machinery);
    }
    this.machinery.pose(this.changedPoses);
    this.machinery.hideBatchedSources();
    const reuseShadow = !refresh && !!this.shadowView;
    if (!reuseShadow || !this.townView.equals(this.camera.matrixWorld)) {
      this.mergedTown.cull(this.camFrustum, this.shadowFrustum, reuseShadow, this.townOverview);
      this.townView.copy(this.camera.matrixWorld);
    }
  }

  private syncKontorBeacon(state: GameState, timeSec: number): void {
    const kontor: Building | undefined = state.buildings.find((b) => b.type === "kontor");
    const stage = getHarborStage(state);
    const desiredKey = kontor && stage >= HARBOR_STAGE_COUNT ? `${kontor.id}:${kontor.x},${kontor.y}` : "";

    if (this.kontorBeacon && this.kontorBeacon.key !== desiredKey) {
      this.kontorBeacon.nightRig.light.dispose();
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
        const causeway = buildKontorBeaconCauseway(this.mats, Math.hypot(endX - startX, endZ - startZ));
        causeway.position.set((startX + endX) / 2, 0, (startZ + endZ) / 2);
        causeway.rotation.y = -Math.atan2(dz, dx);
        batchArchitecture({ group: causeway, animate() {} });
        wrapper.add(causeway);
      }

      const model = buildBeacon3D(this.mats);
      batchArchitecture(model);
      const scaleY = offset === QUAY_BEACON ? .75 : .84;
      const width = offset === QUAY_BEACON ? .5 : .89;
      model.group.scale.set(width, scaleY, width);
      model.group.position.set(offset.x, 0, offset.z);
      wrapper.add(model.group);

      // Single lightweight unshadowed PointLight for warm lighthouse night illumination
      const beaconLight = new THREE.PointLight(0xffcb6b, 0, 15, 1.7);
      beaconLight.name = "beacon-night-light";
      // Cast the existing warm light from the landing lantern. The beacon
      // above has its own emissive glass, halo and rotating beam.
      beaconLight.position.set(startX - .65, 1.65, startZ + .42);
      wrapper.add(beaconLight);
      const nightRig = collectBeaconNightRig(model.group, beaconLight);

      this.buildingGroup.add(wrapper);
      wrapper.updateMatrixWorld(true);
      this.kontorBeacon = { key: desiredKey, wrapper, model, nightRig };
    }

    if (this.terrainRig) {
      const tower = this.kontorBeacon?.model.group.position;
      this.terrainRig.harbourLight.set(tower?.x ?? -1000, tower?.z ?? -1000, this.daylight.nightFactor);
    }
    if (this.kontorBeacon && (!this.externalRender || this.externalEffects)) {
      this.kontorBeacon.model.animate(timeSec);
      this.kontorBeacon.wrapper.updateMatrixWorld(true);
      const glow = this.daylight.beaconGlow;
      const rig = this.kontorBeacon.nightRig;
      rig.light.intensity = glow * 4.2;
      for (let i = 0; i < rig.lanternMats.length; i++) {
        const entry = rig.lanternMats[i]!;
        entry.mat.emissiveIntensity = entry.baseEmissive * (1 + glow * 0.85);
      }
      for (let i = 0; i < rig.haloMats.length; i++) {
        const mat = rig.haloMats[i]!;
        // Keep lantern halo subtle in bright daylight and radiant after dusk
        mat.opacity = Math.min(0.65, mat.opacity * (0.06 + glow * 1.45));
      }
      for (let i = 0; i < rig.beamMats.length; i++) {
        const entry = rig.beamMats[i]!;
        entry.mat.opacity = entry.baseOpacity * (.15 + glow * 3.5);
      }
    }
  }

  private syncStreetCarriers(state: GameState, street: StreetFrame): void {
    // On a paused reload there is no previous tick to interpolate. Only
    // carts that have left the depot occupy space on the street.
    let moving = street.carts;
    if (!moving) {
      const restored: Motion[] = [];
      for (const c of state.carts) {
        if (!c.pathIndex && !c.stepProgress) continue;
        const next = c.path[c.pathIndex+1];
        if (!next) continue;
        restored.push({id:c.id, x:c.x, z:c.y, nx:next.x, nz:next.y, arrived:false,
          stationary:true, horizontal:next.y===c.y, cargo:c.amount>0 ? c.good : null});
      }
      moving = restored;
    }

    const external = this.externalRender;
    // A restored street shows its carts whole, later ones come out of a door.
    const underway = this.carrierEntries.size > 0;
    if (!external) this.fleet.begin(moving.length);
    for (const c of moving) {
      if (c.arrived && street.cartFraction >= 1) continue;
      const dx = c.nx-c.x, dz = c.nz-c.z;
      const f = c.stationary ? 0 : street.cartFraction;
      const x = c.x + f*dx, z = c.z + f*dz;
      let entry = this.carrierEntries.get(c.id);
      if (!entry) {
        entry = {
          simX:c.nx, simZ:c.nz, fromX:c.x, fromZ:c.z, toX:c.nx, toZ:c.nz,
          displayX:x, displayZ:z, displayYaw:c.horizontal ? Math.PI/2 : 0,
          targetYaw:0, moveElapsed:c.id, seenFrame:this.frameId,
          rolled:underway && !c.stationary ? 0 : DOORWAY,
        };
        if (dx || dz) entry.displayYaw = Math.atan2(dx,dz);
        this.carrierEntries.set(c.id,entry);
      }
      entry.seenFrame = this.frameId;
      // The cart rig rolls around a .15 radius wheel at 7.2 radians per
      // second. Derive the pose from distance to freeze it at crossings.
      const rolled = c.stationary ? 0 : Math.hypot(x-entry.displayX,z-entry.displayZ);
      entry.moveElapsed += rolled / (.15*.78*7.2);
      entry.rolled = (entry.rolled ?? DOORWAY) + rolled;
      const leaving = c.arrived ? (1-street.cartFraction)/.8 : 1;
      entry.size = Math.max(.02,THREE.MathUtils.smoothstep(Math.min(entry.rolled/DOORWAY,leaving),0,1));
      entry.displayX = x;
      entry.displayZ = z;
      if (dx || dz) {
        const turn = (c.horizontal ? Math.sign(dx)*Math.PI/2 : dz>0 ? 0 : Math.PI) - entry.displayYaw;
        entry.displayYaw += Math.atan2(Math.sin(turn),Math.cos(turn)) * (1-Math.exp(-rolled*CART_TURN));
      }
      if (external) continue;
      const y = this.walkingHeight(x, z);
      this.cullSphere.center.set(x,y+.24,z);
      this.cullSphere.radius = .76;
      if (!this.camFrustum.intersectsSphere(this.cullSphere) && !this.castsIntoView(this.cullSphere)) continue;
      // Centre the reservation on the handcart and its pusher together.
      const yaw = entry.displayYaw;
      this.fleet.add(x+Math.sin(yaw)*.075,y,z+Math.cos(yaw)*.075,yaw,
        c.cargo ?? null,entry.moveElapsed,.78*entry.size,!c.stationary);
    }
    if (!external) this.fleet.end();
    for (const [id,entry] of this.carrierEntries) {
      if (entry.seenFrame!==this.frameId) this.carrierEntries.delete(id);
    }
  }

  private syncCarriers(state: GameState, timeSec: number, dtSec: number, worldReset: boolean): void {
    if (this.street) {
      this.syncStreetCarriers(state,this.street);
      return;
    }
    const external = this.externalRender;
    const frame = this.frameId;
    // timeMs / dtSec already advance in island simulation time, so one tick is always TICK_MS.
    const segDuration = TICK_MS * 0.001;

    if (!external) this.fleet.begin(state.carts.length);
    for (let i = 0; i < state.carts.length; i++) {
      const cart = state.carts[i]!;
      let entry = this.carrierEntries.get(cart.id);
      if (!entry) {
        entry = {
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
          seenFrame: frame,
        };
        this.carrierEntries.set(cart.id, entry);
      } else {
        entry.seenFrame = frame;
      }

      const simChanged = Math.abs(cart.x - entry.simX) > 1e-4 || Math.abs(cart.y - entry.simZ) > 1e-4;
      const jumpDist = Math.hypot(cart.x - entry.displayX, cart.y - entry.displayZ);
      const snapped = worldReset || jumpDist > 3.5;

      if (snapped) {
        entry.fromX = entry.toX = entry.simX = entry.displayX = cart.x;
        entry.fromZ = entry.toZ = entry.simZ = entry.displayZ = cart.y;
        entry.moveElapsed = segDuration;
      } else if (simChanged) {
        const dx = cart.x - entry.simX;
        const dz = cart.y - entry.simZ;
        if (Math.hypot(dx, dz) > 0.002) {
          entry.targetYaw = Math.atan2(dx, dz);
        }
        entry.fromX = entry.simX;
        entry.fromZ = entry.simZ;
        entry.toX = cart.x;
        entry.toZ = cart.y;
        entry.simX = cart.x;
        entry.simZ = cart.y;
        entry.moveElapsed = 0;
      }

      if (dtSec > 0) {
        entry.moveElapsed += simChanged ? segmentDelta(timeSec, state.tick, dtSec) : dtSec;
        const t = Math.min(1, entry.moveElapsed / segDuration);
        entry.displayX = entry.fromX + (entry.toX - entry.fromX) * t;
        entry.displayZ = entry.fromZ + (entry.toZ - entry.fromZ) * t;

        const yawDiff = Math.atan2(
          Math.sin(entry.targetYaw - entry.displayYaw),
          Math.cos(entry.targetYaw - entry.displayYaw),
        );
        entry.displayYaw += yawDiff * (1 - Math.exp(-dtSec * 14));
      } else if (!snapped && simChanged) {
        entry.displayX = cart.x;
        entry.displayZ = cart.y;
        entry.displayYaw = entry.targetYaw;
        entry.moveElapsed = segDuration;
      }

      if (external) continue;

      // Cull off-camera/off-shadow carts from GPU instance uploads while preserving exact motion state
      const cartY = this.walkingHeight(entry.displayX, entry.displayZ);
      this.cullSphere.center.set(entry.displayX, cartY + 0.45, entry.displayZ);
      this.cullSphere.radius = 1.4;
      if (!this.camFrustum.intersectsSphere(this.cullSphere) && !this.castsIntoView(this.cullSphere)) continue;

      const carrying =
        (cart.role === "collect" && cart.state === "to_home" && cart.amount > 0) ||
        (cart.role !== "collect" && cart.state === "to_target" && cart.amount > 0);
      this.fleet.add(
        entry.displayX,
        cartY,
        entry.displayZ,
        entry.displayYaw,
        carrying ? cart.good : null,
        timeSec + cart.id,
      );
    }
    if (!external) this.fleet.end();
    for (const [id, entry] of this.carrierEntries) {
      if (entry.seenFrame !== frame) this.carrierEntries.delete(id);
    }
  }

  private syncTraderAndBirds(state: GameState, timeSec: number, dtSec: number, worldReset: boolean): void {
    const visible = state.trader.phase !== "away";
    this.traderShip.group.visible = visible;
    if (!visible && this.externalRender && !this.externalEffects) {
      this.traderMotion.wasVisible = false;
      return;
    }
    const kontor = state.buildings.find((b) => b.type === "kontor");

    if (visible) {
      const segDuration = TICK_MS * 0.001;
      const tm = this.traderMotion;
      const simChanged = Math.abs(state.trader.x - tm.simX) > 1e-4 || Math.abs(state.trader.y - tm.simZ) > 1e-4;
      const jumpDist = Math.hypot(state.trader.x - tm.displayX, state.trader.y - tm.displayZ);
      const snapped = !tm.initialized || !tm.wasVisible || worldReset || jumpDist > 5.0;

      if (snapped) {
        tm.fromX = tm.toX = tm.simX = tm.displayX = state.trader.x;
        tm.fromZ = tm.toZ = tm.simZ = tm.displayZ = state.trader.y;
        tm.moveElapsed = segDuration;
        tm.initialized = true;
      } else if (simChanged) {
        tm.fromX = tm.simX;
        tm.fromZ = tm.simZ;
        tm.toX = state.trader.x;
        tm.toZ = state.trader.y;
        tm.simX = state.trader.x;
        tm.simZ = state.trader.y;
        tm.moveElapsed = 0;
      }

      if (dtSec > 0) {
        tm.moveElapsed += simChanged ? segmentDelta(timeSec, state.tick, dtSec) : dtSec;
        const t = Math.min(1, tm.moveElapsed / segDuration);
        tm.displayX = tm.fromX + (tm.toX - tm.fromX) * t;
        tm.displayZ = tm.fromZ + (tm.toZ - tm.fromZ) * t;
      } else if (!snapped && simChanged) {
        tm.displayX = state.trader.x;
        tm.displayZ = state.trader.y;
        tm.moveElapsed = segDuration;
      }

      this.traderShip.group.position.x = tm.displayX;
      this.traderShip.group.position.z = tm.displayZ;
      // The bow points along local +X. Follow bends by turning through the shorter arc.
      const rotation = this.traderShip.group.rotation;
      const heading = state.trader.phase === "docked" ? 0 : Math.atan2(tm.fromZ - tm.toZ, tm.toX - tm.fromX);
      const turn = heading - rotation.y;
      if (worldReset || !tm.wasVisible) rotation.y = heading;
      else if (dtSec > 0) {
        rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dtSec * 9));
      } else if (!snapped && simChanged) {
        rotation.y = heading;
      }
      const skipped = simChanged && (state.speed === 0 || dtSec === 0);
      const docked = state.trader.phase === "docked";
      // Keep the sail bundled until the bow clears the loading crane.
      const leaving = state.trader.phase === "departing" && state.trader.phaseTicks < 4;
      this.traderShip.trimSails(docked || leaving, dtSec, snapped || skipped);
      this.traderShip.animate(timeSec);
      this.traderShip.moor(docked && !!kontor && tm.moveElapsed >= segDuration,
        (kontor?.x ?? 0) + 1, (kontor?.y ?? 0) + 1, PIER_GROUND_Y);
    }
    this.traderMotion.wasVisible = visible;
    if (this.externalRender && !this.externalEffects) return;

    // Anchor wheeling seagulls near the actual Kontor harbor bay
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
   * per-building suitability at the grid square the player would tap.
   */
  private syncBuildHelpers(state: GameState, overlay: RenderOverlayState, layoutHash: number): void {
    const movingActive = overlay.movingHouseId != null;
    const buildingActive = overlay.selectedTool !== null || movingActive;
    if (!buildingActive && this.lastBuildGridSig === "" && this.lastSurvey === "") {
      return;
    }
    const territoryHash = buildingActive ? this.getTerritoryHash(state, layoutHash) : 0;
    const gridSig = buildingActive ? `${state.seed}:${state.mapWidth}x${state.mapHeight}:${territoryHash}` : "";

    if (gridSig !== this.lastBuildGridSig) {
      this.lastBuildGridSig = gridSig;
      this.clearAndDisposeGroup(this.buildGridGroup);

      if (buildingActive) {
        const linePositions: number[] = [];
        const mw = state.mapWidth;
        const mh = state.mapHeight;

        // Precompute territory land mask from influence sources (fast on 72x72 and 96x96 maps)
        const inGrid = new Uint8Array(mw * mh);
        for (let i = 0; i < state.buildings.length; i++) {
          const b = state.buildings[i]!;
          const radius = territoryRadius(state,b.type);
          if (!radius || b.buildProgress < 100) continue;
          const bc = buildingCenter(b);
          const minX = Math.max(0, Math.floor(bc.x - radius));
          const maxX = Math.min(mw - 1, Math.ceil(bc.x + radius));
          const minY = Math.max(0, Math.floor(bc.y - radius));
          const maxY = Math.min(mh - 1, Math.ceil(bc.y + radius));
          const rSq = radius * radius;
          for (let ty = minY; ty <= maxY; ty++) {
            const dy = ty - bc.y;
            const dySq = dy * dy;
            const rowOff = ty * mw;
            for (let tx = minX; tx <= maxX; tx++) {
              const idx = rowOff + tx;
              if (inGrid[idx]) continue;
              const dx = tx - bc.x;
              if (dx * dx + dySq <= rSq && isLandTile(state.tiles[idx])) {
                inGrid[idx] = 1;
              }
            }
          }
        }

        // Sample each shared grid corner height at most once
        const cornerStride = mw + 1;
        const cornerY = new Float32Array((mw + 1) * (mh + 1));
        cornerY.fill(Number.NaN);
        const getCornerY = (cx: number, cz: number): number => {
          const ci = cz * cornerStride + cx;
          let y = cornerY[ci]!;
          if (Number.isNaN(y)) {
            y = this.sampleOverlayY(cx - 0.5, cz - 0.5, 0.036);
            cornerY[ci] = y;
          }
          return y;
        };

        for (let ty = 0; ty < mh; ty++) {
          const rowOff = ty * mw;
          for (let tx = 0; tx < mw; tx++) {
            if (!inGrid[rowOff + tx]) continue;
            const x0 = tx - 0.5;
            const x1 = tx + 0.5;
            const z0 = ty - 0.5;
            const z1 = ty + 0.5;
            const yNW = getCornerY(tx, ty);
            const yNE = getCornerY(tx + 1, ty);
            const ySW = getCornerY(tx, ty + 1);
            const ySE = getCornerY(tx + 1, ty + 1);

            // Emit north & west edges for every grid cell, plus south/east boundary edges
            linePositions.push(x0, yNW, z0, x1, yNE, z0);
            linePositions.push(x0, yNW, z0, x0, ySW, z1);
            if (tx + 1 >= mw || !inGrid[rowOff + tx + 1]) {
              linePositions.push(x1, yNE, z0, x1, ySE, z1);
            }
            if (ty + 1 >= mh || !inGrid[rowOff + mw + tx]) {
              linePositions.push(x0, ySW, z1, x1, ySE, z1);
            }
          }
        }

        if (linePositions.length > 0) {
          const gridGeo = new THREE.BufferGeometry();
          gridGeo.setAttribute("position", new THREE.Float32BufferAttribute(linePositions, 3));
          const gridLines = new THREE.LineSegments(gridGeo, this.gridLineMat);
          gridLines.renderOrder = TRANSPARENT_ORDER.buildGrid;
          this.buildGridGroup.add(gridLines);
        }
      }
    }

    const tool = movingActive ? "house" : overlay.selectedTool;
    const show = tool && tool !== "demolish" && tool !== "road" && overlay.showSites !== false;
    const survey = show ? surveySites(state, tool, overlay.movingHouseId, overlay.gardenHome) : null;
    const sig = survey?.key ?? "";
    this.forestPlanning = Boolean(show || tool === "road");
    if (this.forestLayer?.setPlanningMode(this.forestPlanning)) this.invalidateShadows();
    if (sig !== this.lastSurvey) {
      this.lastSurvey = sig;
      this.clearAndDisposeGroup(this.siteGroup);
      if (show && survey) this.siteGroup.add(siteMarkers(tool, survey.sites.values(), this.sampleOverlayY.bind(this)));
    }
  }

  private syncOverlay(state: GameState, overlay: RenderOverlayState, layoutHash: number): void {
    const idleOverlay =
      overlay.selectedBuildingId === null &&
      overlay.selectedTool === null &&
      overlay.movingHouseId == null &&
      !overlay.roadPlan &&
      overlay.previewPos === null;
    if (idleOverlay) {
      if (this.deliveryPath) {
        this.deliveryPath = undefined;
        this.delivery.visible = false;
      }
      if (this.lastOverlaySig !== "") {
        this.lastOverlaySig = "";
        this.facingMarker = undefined;
        this.clearAndDisposeGroup(this.overlayGroup);
      }
      return;
    }
    const territoryHash = this.getTerritoryHash(state, layoutHash);
    const selBuilding =
      overlay.selectedBuildingId !== null
        ? state.buildings.find((item) => item.id === overlay.selectedBuildingId)
        : undefined;
    // Only the inspected workshop draws a route. Reuse its geometry until the cart turns back.
    const path = selBuilding && BUILDING_DEFS[selBuilding.type].produces
      ? workshopRoute(state, selBuilding)
      : undefined;
    if (path !== this.deliveryPath) {
      this.deliveryPath = path;
      this.delivery.visible = !!path;
      if (path) {
        this.delivery.geometry.dispose();
        this.delivery.geometry = deliveryTrail(path, this.sampleOverlayY.bind(this));
      }
    }
    const movingHouse =
      overlay.movingHouseId != null
        ? state.buildings.find((item) => item.id === overlay.movingHouseId && item.type === "house")
        : undefined;

    let previewSig = "";
    let resolvedMoveErr: ReturnType<typeof previewHouseMove> = null;
    let resolvedGhostFacing: Facing | undefined;

    if (movingHouse && overlay.previewPos) {
      const pos = overlay.previewPos;
      resolvedMoveErr = previewHouseMove(state, movingHouse.id, pos.x, pos.y);
      resolvedGhostFacing = buildingFacing(state, "house", pos, overlay.facing);
      const tileMask = computePreviewTileMask(state, "house", pos, movingHouse.id);
      previewSig = `move:${movingHouse.id}:${movingHouse.tier}:${movingHouse.x},${movingHouse.y}:${pos.x},${pos.y}:${resolvedMoveErr ?? "ok"}:${resolvedGhostFacing}:${tileMask}`;
    } else if (overlay.previewPos && overlay.selectedTool) {
      const pos = overlay.previewPos;
      if (overlay.selectedTool === "demolish") {
        const tile = getTile(state, pos.x, pos.y);
        const b = tile && tile.buildingId !== null ? state.buildings.find((i) => i.id === tile.buildingId) : undefined;
        previewSig = `dem:${pos.x},${pos.y}:${b ? `${b.id}:${b.type}:${b.x},${b.y}` : "none"}`;
      } else {
        const check = canPlaceBuilding(state, overlay.selectedTool, pos.x, pos.y);
        const tileMask = computePreviewTileMask(state, overlay.selectedTool, pos);
        resolvedGhostFacing = buildingFacing(state, overlay.selectedTool, pos, overlay.facing);
        const extra = overlay.selectedTool === "road"
          ? `:rk${overlay.roadKind ?? "dirt"}`
          : `:f${resolvedGhostFacing}:id${state.nextBuildingId}`;
        previewSig = `bld:${overlay.selectedTool}:${pos.x},${pos.y}:${check.ok ? "ok" : check.reason}:${tileMask}${extra}`;
      }
    }

    if (overlay.roadPlan) {
      const p = overlay.roadPlan;
      const upgrades = p.upgrades ?? [];
      const kind = p.kind ?? overlay.roadKind ?? "dirt";
      previewSig = `way:${kind}:${p.from.x},${p.from.y}:${p.to?.x},${p.to?.y}:${p.path.length}:${p.fresh.length}:${upgrades.length}:${p.gold}:${Number(state.gold >= p.gold)}:${overlay.roadPick}`;
    }
    const selectedFacing = selBuilding ? this.buildingEntries.get(selBuilding.id)?.facing : undefined;
    const selSig = selBuilding
      ? `sel:${selBuilding.id}:${selBuilding.type}:${selBuilding.x},${selBuilding.y}:${selectedFacing}`
      : "sel:none";
    const garden = overlay.selectedTool && isGarden(overlay.selectedTool) ? overlay.selectedTool :
      selBuilding && isGarden(selBuilding.type) ? selBuilding.type : null;
    // A house may finish construction while its neighboring park is being previewed.
    if (garden) for (const b of state.buildings) {
      if ((b.type === "house" || b.type === garden) && b.buildProgress >= 100 && !b.paused && !b.onFire)
        previewSig += `:${b.id},${b.x},${b.y}`;
    }
    const sig = `${state.seed}|${territoryHash}|${selSig}|${previewSig}|${overlay.gardenHome ?? ""}`;

    if (sig === this.lastOverlaySig) return;
    this.lastOverlaySig = sig;
    this.facingMarker = undefined;
    this.clearAndDisposeGroup(this.overlayGroup);
    let flowers: THREE.Points | undefined;
    const gardenPos = overlay.previewPos ?? selBuilding;
    const placement = garden && gardenPos && !selBuilding
      ? canPlaceBuilding(state, garden, gardenPos.x, gardenPos.y) : null;
    if (garden && gardenPos && fitsGardenPlan(state, garden, gardenPos, overlay.gardenHome) && (!placement || placement.ok || placement.reason.startsWith("not_enough_"))) {
      const { ids } = gardenImpact(state, garden, gardenPos, selBuilding?.id);
      if (ids.length) {
        flowers = gardenPins(state.buildings.filter(b => ids.includes(b.id)).map(buildingCenter));
        this.overlayGroup.add(flowers);
      }
    }
    const markFront = (x: number, z: number, footprint: number, facing: Facing) => {
      this.facingMarker = new FacingMarker(x, z, footprint, facingToYaw(facing), flowers);
      this.overlayGroup.add(this.facingMarker);
    };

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
      ring.renderOrder = TRANSPARENT_ORDER.radiusRing;
      this.overlayGroup.add(ring);
    };

    const addBorderFrame = (cx: number, cz: number, size: number, color: number, yOffset = 0.105): void => {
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
      frame.renderOrder = TRANSPARENT_ORDER.borderFrame;
      this.overlayGroup.add(frame);
    };

    const renderBuildingGhost = (
      type: BuildingType,
      tier: Building["tier"],
      seedId: number,
      pos: GridPos,
      valid: boolean,
      facing?: Facing,
      ignoreBuildingId: number | null = null,
    ): void => {
      const def = BUILDING_DEFS[type];
      const off = (def.footprint - 1) / 2;
      const cx = pos.x + off;
      const cz = pos.y + off;

      // Per-tile readable footprint pads showing exactly which cells are clear vs blocked
      for (let dy = 0; dy < def.footprint; dy++) {
        for (let dx = 0; dx < def.footprint; dx++) {
          const tx = pos.x + dx;
          const ty = pos.y + dy;
          const tile = getTile(state, tx, ty);
          const tileClear = Boolean(
            tile && isLandTile(tile) && (tile.buildingId === null || tile.buildingId === ignoreBuildingId),
          );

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
          cellPad.renderOrder = TRANSPARENT_ORDER.previewCellPad;
          this.overlayGroup.add(cellPad);
        }
      }

      addBorderFrame(cx, cz, def.footprint, valid ? 0x6dff9c : 0xff6254);

      const r = def.serviceRadius ?? def.workRadius ?? def.influenceRadius;
      if (r) addRing(cx, cz, r, valid ? 0x88f2a2 : 0xff8070);

      // Translucent valid/invalid 3D building ghost preview
      if (type !== "road") {
        const { groundY: ghostY, skirtDepth } = this.placementGround(type, pos.x, pos.y);
        const ghost = this.buildPlacedModel(state, type, tier, seedId, pos.x, pos.y, ghostY, facing);
        if (skirtDepth > 0) {
          addGroundSkirt(ghost.group, def.footprint, skirtDepth, this.mats.stoneMasonry);
        }
        batchArchitecture(ghost);
        this.extractSmokeEmitters(ghost.group);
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
          mesh.renderOrder = TRANSPARENT_ORDER.buildingGhost;
        });
        for (const m of obsoleteMats) {
          m.dispose();
        }

        ghost.group.position.set(cx, ghostY, cz);
        this.overlayGroup.add(ghost.group);
        if (facing !== undefined) markFront(cx, cz, def.footprint, facing);
      }
    };

    if (overlay.roadPlan) {
      const affordable = state.gold >= overlay.roadPlan.gold;
      this.facingMarker = previewRoad(this.overlayGroup, overlay.roadPlan, affordable, this.sampleOverlayY.bind(this), overlay.roadPick);
      const upgrades = overlay.roadPlan.upgrades ?? [];
      if (upgrades.length > 0) {
        const capGeo = new THREE.BoxGeometry(0.66, 0.055, 0.66);
        const capMat = new THREE.MeshBasicMaterial({
          color: affordable ? 0xffdc75 : 0xff5d3e,
          transparent: true,
          opacity: 0.96,
          depthTest: false,
          depthWrite: false,
        });
        const upgradeCaps = new THREE.InstancedMesh(capGeo, capMat, upgrades.length);
        upgradeCaps.name = "planned-road-upgrades";
        upgradeCaps.renderOrder = 6;
        const m = new THREE.Matrix4();
        for (let i = 0; i < upgrades.length; i++) {
          const p = upgrades[i]!;
          m.makeTranslation(p.x, this.sampleOverlayY(p.x, p.y, 0.16), p.y);
          upgradeCaps.setMatrixAt(i, m);
        }
        this.overlayGroup.add(upgradeCaps);
      }
      return;
    }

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
      pad.renderOrder = TRANSPARENT_ORDER.selectionPad;
      this.overlayGroup.add(pad);
      addBorderFrame(bc.x, bc.y, def.footprint, 0xffe88c, 0.095);
      if (selectedFacing !== undefined && !overlay.previewPos) {
        markFront(bc.x, bc.y, def.footprint, selectedFacing);
      }

      const r = def.serviceRadius ?? def.workRadius ?? def.influenceRadius;
      if (r) addRing(bc.x, bc.y, r, 0xffe07a);
    }

    if (movingHouse && overlay.previewPos) {
      renderBuildingGhost(
        "house",
        movingHouse.tier,
        movingHouse.id,
        overlay.previewPos,
        resolvedMoveErr === null,
        resolvedGhostFacing,
        movingHouse.id,
      );
      return;
    }

    if (overlay.previewPos && overlay.selectedTool) {
      const pos = overlay.previewPos;
      if (overlay.selectedTool === "demolish") {
        const tile = getTile(state, pos.x, pos.y);
        const b = tile && tile.buildingId !== null ? state.buildings.find((i) => i.id === tile.buildingId) : undefined;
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
        pad.renderOrder = TRANSPARENT_ORDER.selectionPad;
        this.overlayGroup.add(pad);
        addBorderFrame(c.x, c.y, fp, canDemolish ? 0xff7062 : 0xb5b5b5);
      } else {
        const valid = canPlaceBuilding(state, overlay.selectedTool, pos.x, pos.y).ok &&
          fitsGardenPlan(state, overlay.selectedTool, pos, overlay.gardenHome);
        renderBuildingGhost(
          overlay.selectedTool,
          1,
          state.nextBuildingId,
          pos,
          valid,
          resolvedGhostFacing,
        );
      }
    }
  }
}
