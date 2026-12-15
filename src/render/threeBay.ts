import * as THREE from "three";
import { buildingCenter, getTile, isWaterTile } from "../engine/pathfinding.ts";
import type { Building, GameState } from "../engine/types.ts";
import { KONTOR_BEACON_CANDIDATES, kontorBeaconOffset } from "./coastLayout.ts";
import { createDaylightSample, type DaylightSample, sampleDaylight } from "./threeDaylight.ts";
import { hash2D, WATER_LEVEL } from "./threeTerrain.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";
import {
  createBowFoamGeometry,
  createChannelBuoyGroup,
  createFoamCurlTexture,
  createGlimmerRibbonGeometry,
  createGlimmerTexture,
  createPorpoiseGeometry,
  createSplashRingGeometry,
  createSplashRingTexture,
  createSprayArcGeometry,
  createSprayMistTexture,
  createWakeCurlGeometry,
  createWakePlumeGeometry,
  flexPorpoiseGeometry,
  type PorpoiseGeometryData,
} from "./threeBayGeo.ts";

const POD_COUNT = 3;
const ORBIT_PERIOD_SEC = 34.0;
const CYCLE_DUR_SEC = 7.6;
const MAX_SPLASH_RINGS = 28;
const MAX_SPRAY_ARCS = 24;
const MAX_WAKE_TRAIL = 36;
const MAX_WAKE_PLUMES = 64;
const MAX_WAKE_CURLS = 52;
const MAX_BOW_SPRAY = 12;
const MAX_GLIMMER = 112;
const MAX_BUOYS = 2;

const WAKE_MAX_AGE = 4.8;
const ROLL_START = 0.6;
const ROLL_DUR = 1.7;
const LEAP_START = 3.4;
const LEAP_DUR = 1.75;
const SUBMERGED_Y = -0.46;

interface PodMemberSpec {
  scale: number;
  uLag: number;
  lateral: number;
  cycleOffset: number;
  leapHeight: number;
}

const POD_SPECS: readonly PodMemberSpec[] = [
  { scale: 1.04, uLag: 0.0, lateral: 0.0, cycleOffset: 0.0, leapHeight: 0.84 },
  { scale: 0.96, uLag: -0.042, lateral: 0.68, cycleOffset: -0.46, leapHeight: 0.74 },
  { scale: 0.8, uLag: -0.076, lateral: -0.64, cycleOffset: -0.92, leapHeight: 0.66 },
];

interface PorpoiseRig {
  mesh: THREE.Mesh;
  data: PorpoiseGeometryData;
  lastArch: number;
  lastTail: number;
}

interface OrbitPoint {
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  speed: number;
}

interface VerticalSample {
  y: number;
  vy: number;
  arch: number;
  tailBeat: number;
}

interface BayLayout {
  kontorX: number;
  kontorZ: number;
  beaconX: number;
  beaconZ: number;
  podCx: number;
  podCz: number;
  podRx: number;
  podRz: number;
  buoyCount: number;
  buoyX: Float32Array;
  buoyZ: Float32Array;
  glimmerCount: number;
  glimmerX: Float32Array;
  glimmerZ: Float32Array;
  glimmerPhase: Float32Array;
  glimmerSpeed: Float32Array;
  glimmerScale: Float32Array;
  /** 0 = open bay, 1 = near-Kontor harbor reflection, 2 = outer horizon sea */
  glimmerZone: Uint8Array;
}

const WHITE = new THREE.Color(0xffffff);
const GOLDEN_GLIMMER = new THREE.Color(0xffd07a);
const MOON_GLIMMER = new THREE.Color(0xbce0ff);
const HARBOR_LANTERN_GLIMMER = new THREE.Color(0xffb44c);
const DAY_WATER_TINT = new THREE.Color(0xdaf4fa);
const SIDES: readonly (-1 | 1)[] = [-1, 1];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Matches `animateWater` in `threeTerrain.ts` so bay effects ride the animated ocean surface cleanly. */
function sampleWaveY(x: number, z: number, timeSec: number): number {
  return (
    Math.sin(x * 0.44 + timeSec * 1.35) * 0.032 +
    Math.cos(z * 0.36 + timeSec * 1.05) * 0.024 +
    Math.sin((x + z) * 0.28 - timeSec * 0.85) * 0.014
  );
}

function makeInstancedPool(
  name: string,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  capacity: number,
  renderOrder: number,
  useInstanceColor: boolean,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, capacity);
  mesh.name = name;
  mesh.count = 0;
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = renderOrder;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (useInstanceColor) {
    mesh.setColorAt(0, WHITE);
    if (mesh.instanceColor) {
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
  }
  return mesh;
}

/** Minimum Euclidean distance from (wx, wz) to any land or building tile center, capped at maxRadius. */
function solidTileClearance(state: GameState, wx: number, wz: number, maxRadius: number): number {
  const mw = state.mapWidth;
  const mh = state.mapHeight;
  const minX = Math.max(0, Math.floor(wx - maxRadius));
  const maxX = Math.min(mw - 1, Math.ceil(wx + maxRadius));
  const minY = Math.max(0, Math.floor(wz - maxRadius));
  const maxY = Math.min(mh - 1, Math.ceil(wz + maxRadius));
  let bestSq = maxRadius * maxRadius;

  for (let ty = minY; ty <= maxY; ty++) {
    const dz = wz - ty;
    const dzSq = dz * dz;
    if (dzSq >= bestSq) continue;
    const row = ty * mw;
    for (let tx = minX; tx <= maxX; tx++) {
      const tile = state.tiles[row + tx];
      if (!tile) continue;
      if (!isWaterTile(tile) || tile.buildingId !== null) {
        const dx = wx - tx;
        const dSq = dx * dx + dzSq;
        if (dSq < bestSq) bestSq = dSq;
      }
    }
  }
  return Math.sqrt(bestSq);
}

/** Distance from (wx, wz) to the docked trader hull capsule at `(kc.x - 1.5, kc.y + 3.6)`. */
function dockedTraderClearance(wx: number, wz: number, kcX: number, kcZ: number): number {
  const dockX = kcX - 1.5;
  const dockZ = kcZ + 3.6;
  const clampedX = clamp(wx, dockX - 1.8, dockX + 2.1);
  return Math.hypot(wx - clampedX, wz - dockZ);
}

/** Distance from (wx, wz) to the Kontor Stage 5 lighthouse rock & keep-out box. */
function beaconAreaClearance(
  wx: number,
  wz: number,
  kcX: number,
  kcZ: number,
  beaconX: number,
  beaconZ: number,
): number {
  const distCenter = Math.hypot(wx - beaconX, wz - beaconZ);
  // Also stay outside the lighthouse stone foundation & causeway lane east of the quay
  const boxMinX = kcX + 1.3;
  const boxMaxX = kcX + 5.2;
  const boxMinZ = kcZ - 0.5;
  const boxMaxZ = kcZ + 3.9;
  const bx = clamp(wx, boxMinX, boxMaxX);
  const bz = clamp(wz, boxMinZ, boxMaxZ);
  const boxDist = Math.hypot(wx - bx, wz - bz);
  return Math.min(distCenter, boxDist + 1.2);
}

function evalOrbitAt(
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  u: number,
  lateral: number,
  out: OrbitPoint,
): void {
  const theta = u * Math.PI * 2;
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);
  const sin2T = Math.sin(theta * 2);
  const cos2T = Math.cos(theta * 2);

  const bx = cx + cosT * rx;
  const bz = cz + sinT * rz + sin2T * (rz * 0.14);

  const dxdt = -sinT * rx;
  const dzdt = cosT * rz + cos2T * (rz * 0.28);
  const dLen = Math.hypot(dxdt, dzdt) || 1;
  const tx = dxdt / dLen;
  const tz = dzdt / dLen;
  // Right-hand lateral normal in XZ plane
  const nx = -tz;
  const nz = tx;

  out.x = bx + nx * lateral;
  out.z = bz + nz * lateral;
  out.tx = tx;
  out.tz = tz;
  out.nx = nx;
  out.nz = nz;
  out.speed = (dLen * Math.PI * 2) / ORBIT_PERIOD_SEC;
}

function evalPorpoiseVerticalRaw(c: number, leapHeight: number): number {
  if (c >= ROLL_START && c <= ROLL_START + ROLL_DUR) {
    const u = (c - ROLL_START) / ROLL_DUR;
    return -0.34 + Math.sin(u * Math.PI) * 0.62;
  }
  if (c >= LEAP_START && c <= LEAP_START + LEAP_DUR) {
    const u = (c - LEAP_START) / LEAP_DUR;
    const s = Math.sin(u * Math.PI);
    return -0.44 + (0.44 + leapHeight) * Math.pow(s, 0.92);
  }
  // Smooth submerged glide transitions between roll and leap
  if (c > ROLL_START + ROLL_DUR && c < LEAP_START) {
    const u = (c - (ROLL_START + ROLL_DUR)) / (LEAP_START - (ROLL_START + ROLL_DUR));
    return -0.34 - Math.sin(u * Math.PI) * 0.14 - u * 0.1;
  }
  const afterLeap =
    c > LEAP_START + LEAP_DUR ? c - (LEAP_START + LEAP_DUR) : c + (CYCLE_DUR_SEC - (LEAP_START + LEAP_DUR));
  const gap = CYCLE_DUR_SEC - (LEAP_START + LEAP_DUR) + ROLL_START;
  const u = clamp(afterLeap / gap, 0, 1);
  return -0.44 - Math.sin(u * Math.PI) * 0.1 + u * 0.1;
}

function evalPorpoiseVertical(localTime: number, leapHeight: number, out: VerticalSample): void {
  const c = ((localTime % CYCLE_DUR_SEC) + CYCLE_DUR_SEC) % CYCLE_DUR_SEC;
  const eps = 0.025;
  const y = evalPorpoiseVerticalRaw(c, leapHeight);
  const yPrev = evalPorpoiseVerticalRaw((c - eps + CYCLE_DUR_SEC) % CYCLE_DUR_SEC, leapHeight);
  const yNext = evalPorpoiseVerticalRaw((c + eps) % CYCLE_DUR_SEC, leapHeight);
  out.y = y;
  out.vy = (yNext - yPrev) / (2 * eps);

  if (c >= LEAP_START && c <= LEAP_START + LEAP_DUR) {
    const u = (c - LEAP_START) / LEAP_DUR;
    // Living C-arch over the apex of the leap, flexing upward cleanly at launch/entry
    out.arch = 0.25 * Math.sin(u * Math.PI) - 0.055 * Math.cos(u * Math.PI * 2);
    out.tailBeat = Math.sin(u * Math.PI * 3.0) * 0.075;
  } else if (c >= ROLL_START && c <= ROLL_START + ROLL_DUR) {
    const u = (c - ROLL_START) / ROLL_DUR;
    out.arch = 0.16 * Math.sin(u * Math.PI);
    out.tailBeat = Math.sin(u * Math.PI * 2.5) * 0.055;
  } else {
    out.arch = 0.04;
    out.tailBeat = Math.sin(localTime * 6.5) * 0.06;
  }
}

/** Computes exact cycle crossing times for surface roll, leap breach, and leap plunge. */
function computeLeapCrossingOffsets(leapHeight: number): {
  rollBreak: number;
  leapBreach: number;
  leapPlunge: number;
} {
  const rollU = Math.asin(clamp(0.34 / 0.62, 0, 1)) / Math.PI;
  const leapRatio = clamp(0.44 / (0.44 + leapHeight), 0, 1);
  const leapU = Math.asin(Math.pow(leapRatio, 1 / 0.92)) / Math.PI;
  return {
    rollBreak: ROLL_START + rollU * ROLL_DUR,
    leapBreach: LEAP_START + leapU * LEAP_DUR,
    leapPlunge: LEAP_START + (1 - leapU) * LEAP_DUR,
  };
}

const POD_CROSSINGS = POD_SPECS.map((spec) => computeLeapCrossingOffsets(spec.leapHeight));

/**
 * Animated coastal bay life & marine atmosphere layer for Hafenkrone:
 * - Genuinely curved harbor porpoises surfacing, arching, and leaping in a pod with splash rings
 * - Hull-aligned sea-foam bow wave and twin trailing broken frothy wake with curling Kelvin tendrils
 * - Dynamic sunshine / golden-hour / moon-path water glimmer + warm Kontor lantern reflections
 * - Tasteful bobbing Hanseatic wooden channel buoys clear of shore, pier, and lighthouse beacon
 *
 * Driven purely by simulation time (`timeSec`) so pauses, speed changes, and resets are deterministic.
 * Bounded draw calls and zero per-frame heap allocations for smooth iPad Safari performance.
 */
export class LivingBay {
  readonly group = new THREE.Group();

  private readonly mats: PaintedMaterialBank;
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];
  private readonly instancedPools: THREE.InstancedMesh[] = [];

  private readonly porpoiseGroup = new THREE.Group();
  private readonly porpoises: PorpoiseRig[] = [];
  private readonly porpoiseMat: THREE.MeshStandardMaterial;

  private readonly splashRingMesh: THREE.InstancedMesh;
  private readonly splashRingMat: THREE.MeshBasicMaterial;
  private readonly sprayArcMesh: THREE.InstancedMesh;
  private readonly sprayArcMat: THREE.MeshBasicMaterial;

  private readonly bowFoamMesh: THREE.Mesh;
  private readonly bowFoamMat: THREE.MeshBasicMaterial;
  private readonly wakePlumeMesh: THREE.InstancedMesh;
  private readonly wakePlumeMat: THREE.MeshBasicMaterial;
  private readonly wakeCurlMesh: THREE.InstancedMesh;
  private readonly wakeCurlMat: THREE.MeshBasicMaterial;
  private readonly bowSprayMesh: THREE.InstancedMesh;
  private readonly bowSprayMat: THREE.MeshBasicMaterial;

  private readonly glimmerMesh: THREE.InstancedMesh;
  private readonly glimmerMat: THREE.MeshBasicMaterial;

  private readonly buoyGroup = new THREE.Group();
  private readonly buoys: THREE.Group[] = [];

  // Reusable layout & simulation buffers (zero per-frame heap allocations)
  private readonly layout: BayLayout = {
    kontorX: 24,
    kontorZ: 28,
    beaconX: 26,
    beaconZ: 30,
    podCx: 25,
    podCz: 36,
    podRx: 3.0,
    podRz: 1.8,
    buoyCount: 0,
    buoyX: new Float32Array(MAX_BUOYS),
    buoyZ: new Float32Array(MAX_BUOYS),
    glimmerCount: 0,
    glimmerX: new Float32Array(MAX_GLIMMER),
    glimmerZ: new Float32Array(MAX_GLIMMER),
    glimmerPhase: new Float32Array(MAX_GLIMMER),
    glimmerSpeed: new Float32Array(MAX_GLIMMER),
    glimmerScale: new Float32Array(MAX_GLIMMER),
    glimmerZone: new Uint8Array(MAX_GLIMMER),
  };

  private worldTiles: GameState["tiles"] | null = null;
  private worldSeed = Number.NaN;
  private worldW = 0;
  private worldH = 0;
  private worldKontorX = Number.NaN;
  private worldKontorY = Number.NaN;

  private lastTimeSec = Number.NaN;
  private traderPrevValid = false;
  private traderPrevX = 0;
  private traderPrevZ = 0;
  private underwayStrength = 0;

  // Fixed ring buffer for the sailing trader's world-space wake trail
  private trailHead = 0;
  private trailCount = 0;
  private readonly trailX = new Float32Array(MAX_WAKE_TRAIL);
  private readonly trailZ = new Float32Array(MAX_WAKE_TRAIL);
  private readonly trailYaw = new Float32Array(MAX_WAKE_TRAIL);
  private readonly trailTime = new Float32Array(MAX_WAKE_TRAIL);
  private readonly trailStrength = new Float32Array(MAX_WAKE_TRAIL);
  private readonly trailSeed = new Float32Array(MAX_WAKE_TRAIL);
  private trailSeq = 0;

  // Pre-allocated scratch objects
  private readonly daylight: DaylightSample = createDaylightSample();
  private readonly dummy = new THREE.Object3D();
  private readonly colorScratch = new THREE.Color();
  private readonly foamTintScratch = new THREE.Color();
  private readonly orbitScratch: OrbitPoint = { x: 0, z: 0, tx: 1, tz: 0, nx: 0, nz: 1, speed: 1 };
  private readonly vertScratch: VerticalSample = { y: 0, vy: 0, arch: 0, tailBeat: 0 };

  private disposed = false;

  // Track the middle of the pod even between leaps, when all meshes can be hidden.
  podPosition(timeSec: number): { x: number; z: number } {
    const { podCx, podCz, podRx, podRz } = this.layout;
    const phase = timeSec / ORBIT_PERIOD_SEC + POD_SPECS[1]!.uLag;
    evalOrbitAt(podCx, podCz, podRx, podRz, phase - Math.floor(phase), 0, this.orbitScratch);
    return this.orbitScratch;
  }

  constructor(mats: PaintedMaterialBank) {
    this.mats = mats;
    this.group.name = "living-bay";

    // Procedural zero-DOM painterly marine textures
    const foamTex = createFoamCurlTexture(71);
    const splashTex = createSplashRingTexture(131);
    const glimmerTex = createGlimmerTexture();
    const sprayTex = createSprayMistTexture(211);
    this.ownedTextures.push(foamTex, splashTex, glimmerTex, sprayTex);

    // 1. Porpoise pod (3 genuinely curved lofted cetaceans sharing 1 glossy wet-skin material)
    this.porpoiseMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.24,
      metalness: 0.08,
    });
    this.ownedMats.push(this.porpoiseMat);

    this.porpoiseGroup.name = "bay-porpoises";
    for (let i = 0; i < POD_COUNT; i++) {
      const data = createPorpoiseGeometry();
      this.ownedGeos.push(data.geometry);
      const mesh = new THREE.Mesh(data.geometry, this.porpoiseMat);
      mesh.name = `bay-porpoise-${i}`;
      mesh.rotation.order = "YXZ";
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const spec = POD_SPECS[i]!;
      mesh.scale.setScalar(spec.scale);
      this.porpoiseGroup.add(mesh);
      this.porpoises.push({ mesh, data, lastArch: Number.NaN, lastTail: Number.NaN });
    }
    this.group.add(this.porpoiseGroup);

    // 2. Splash rings & spray crown arcs (2 instanced draw calls)
    const splashGeo = createSplashRingGeometry();
    this.ownedGeos.push(splashGeo);
    this.splashRingMat = new THREE.MeshBasicMaterial({
      map: splashTex,
      color: 0xf4fbff,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ownedMats.push(this.splashRingMat);
    this.splashRingMesh = makeInstancedPool(
      "bay-splash-rings",
      splashGeo,
      this.splashRingMat,
      MAX_SPLASH_RINGS,
      3,
      true,
    );
    this.instancedPools.push(this.splashRingMesh);
    this.group.add(this.splashRingMesh);

    const sprayGeo = createSprayArcGeometry();
    this.ownedGeos.push(sprayGeo);
    this.sprayArcMat = new THREE.MeshBasicMaterial({
      map: sprayTex,
      color: 0xf4fbff,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ownedMats.push(this.sprayArcMat);
    this.sprayArcMesh = makeInstancedPool(
      "bay-splash-spray",
      sprayGeo,
      this.sprayArcMat,
      MAX_SPRAY_ARCS,
      4,
      true,
    );
    this.instancedPools.push(this.sprayArcMesh);
    this.group.add(this.sprayArcMesh);

    // 3. Trader bow foam collar + twin trailing broken frothy wake + curling Kelvin tendrils
    const bowFoamGeo = createBowFoamGeometry();
    this.ownedGeos.push(bowFoamGeo);
    this.bowFoamMat = new THREE.MeshBasicMaterial({
      map: foamTex,
      vertexColors: true,
      color: 0xf4fbff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ownedMats.push(this.bowFoamMat);
    this.bowFoamMesh = new THREE.Mesh(bowFoamGeo, this.bowFoamMat);
    this.bowFoamMesh.name = "bay-trader-bow-foam";
    this.bowFoamMesh.visible = false;
    this.bowFoamMesh.renderOrder = 3;
    this.group.add(this.bowFoamMesh);

    const wakePlumeGeo = createWakePlumeGeometry();
    this.ownedGeos.push(wakePlumeGeo);
    this.wakePlumeMat = new THREE.MeshBasicMaterial({
      map: foamTex,
      color: 0xf4fbff,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ownedMats.push(this.wakePlumeMat);
    this.wakePlumeMesh = makeInstancedPool(
      "bay-trader-wake-plumes",
      wakePlumeGeo,
      this.wakePlumeMat,
      MAX_WAKE_PLUMES,
      3,
      true,
    );
    this.instancedPools.push(this.wakePlumeMesh);
    this.group.add(this.wakePlumeMesh);

    const wakeCurlGeo = createWakeCurlGeometry();
    this.ownedGeos.push(wakeCurlGeo);
    this.wakeCurlMat = new THREE.MeshBasicMaterial({
      map: foamTex,
      color: 0xf4fbff,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ownedMats.push(this.wakeCurlMat);
    this.wakeCurlMesh = makeInstancedPool(
      "bay-trader-wake-curls",
      wakeCurlGeo,
      this.wakeCurlMat,
      MAX_WAKE_CURLS,
      3,
      true,
    );
    this.instancedPools.push(this.wakeCurlMesh);
    this.group.add(this.wakeCurlMesh);

    this.bowSprayMat = new THREE.MeshBasicMaterial({
      map: sprayTex,
      color: 0xf4fbff,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ownedMats.push(this.bowSprayMat);
    this.bowSprayMesh = makeInstancedPool(
      "bay-trader-bow-spray",
      sprayGeo,
      this.bowSprayMat,
      MAX_BOW_SPRAY,
      4,
      true,
    );
    this.instancedPools.push(this.bowSprayMesh);
    this.group.add(this.bowSprayMesh);

    // 4. Sunshine / moon path & Kontor coastal water glimmer (1 additive draw call)
    const glimmerGeo = createGlimmerRibbonGeometry();
    this.ownedGeos.push(glimmerGeo);
    this.glimmerMat = new THREE.MeshBasicMaterial({
      map: glimmerTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ownedMats.push(this.glimmerMat);
    this.glimmerMesh = makeInstancedPool(
      "bay-water-glimmer",
      glimmerGeo,
      this.glimmerMat,
      MAX_GLIMMER,
      3,
      true,
    );
    this.instancedPools.push(this.glimmerMesh);
    this.group.add(this.glimmerMesh);

    // 5. Tasteful bobbing Hanseatic channel buoys (using shared PaintedMaterialBank)
    this.buoyGroup.name = "bay-channel-buoys";
    for (let i = 0; i < MAX_BUOYS; i++) {
      const accent = i === 0 ? this.mats.pennantRed : this.mats.pennantOchre;
      const buoy = createChannelBuoyGroup(this.mats, accent);
      buoy.name = `bay-channel-buoy-${i}`;
      buoy.visible = false;
      buoy.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          this.ownedGeos.push(obj.geometry);
        }
      });
      this.buoys.push(buoy);
      this.buoyGroup.add(buoy);
    }
    this.group.add(this.buoyGroup);
  }

  public update(
    state: GameState,
    timeSec: number,
    lightHour: number,
    trader: THREE.Object3D | null,
    reset: boolean,
  ): void {
    if (this.disposed) return;

    const safeTime = Number.isFinite(timeSec) ? timeSec : 0;
    const kontor = this.findKontor(state);
    const kx = kontor ? kontor.x : -1;
    const ky = kontor ? kontor.y : -1;

    const worldChanged =
      reset ||
      this.worldTiles !== state.tiles ||
      this.worldSeed !== state.seed ||
      this.worldW !== state.mapWidth ||
      this.worldH !== state.mapHeight ||
      this.worldKontorX !== kx ||
      this.worldKontorY !== ky;

    if (worldChanged) {
      this.rebuildLayout(state, kontor);
      this.worldTiles = state.tiles;
      this.worldSeed = state.seed;
      this.worldW = state.mapWidth;
      this.worldH = state.mapHeight;
      this.worldKontorX = kx;
      this.worldKontorY = ky;
    }

    const timeRewound = !Number.isNaN(this.lastTimeSec) && safeTime < this.lastTimeSec - 1e-6;
    const hardReset = worldChanged || timeRewound;
    const dt = hardReset || Number.isNaN(this.lastTimeSec) ? 0 : Math.max(0, safeTime - this.lastTimeSec);
    this.lastTimeSec = safeTime;

    // Sample daylight lighting in-place (zero allocations)
    const d = sampleDaylight(lightHour, this.daylight);

    // Harmonize foam, spray, and porpoise sheen with time of day
    this.foamTintScratch.copy(d.foamColor);
    const foamScale = d.foamOpacityScale;
    this.splashRingMat.color.copy(this.foamTintScratch);
    this.splashRingMat.opacity = 0.64 * foamScale;
    this.sprayArcMat.color.copy(this.foamTintScratch);
    this.sprayArcMat.opacity = 0.56 * foamScale;
    this.bowFoamMat.color.copy(this.foamTintScratch);
    this.wakePlumeMat.color.copy(this.foamTintScratch);
    this.wakePlumeMat.opacity = 0.62 * foamScale;
    this.wakeCurlMat.color.copy(this.foamTintScratch);
    this.wakeCurlMat.opacity = 0.56 * foamScale;
    this.bowSprayMat.color.copy(this.foamTintScratch);
    this.bowSprayMat.opacity = 0.44 * foamScale;

    // Update each living bay layer deterministically from simulation timeSec
    this.updatePorpoisesAndSplashes(safeTime, d);
    this.updateTraderFoamAndWake(state, safeTime, dt, trader, hardReset, d);
    this.updateWaterGlimmer(safeTime, d);
    this.updateChannelBuoys(safeTime);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (let i = 0; i < this.instancedPools.length; i++) {
      this.instancedPools[i]!.dispose();
    }
    const disposedGeos = new Set<THREE.BufferGeometry>();
    for (let i = 0; i < this.ownedGeos.length; i++) {
      const geo = this.ownedGeos[i]!;
      if (!disposedGeos.has(geo)) {
        disposedGeos.add(geo);
        geo.dispose();
      }
    }
    for (let i = 0; i < this.ownedMats.length; i++) {
      this.ownedMats[i]!.dispose();
    }
    for (let i = 0; i < this.ownedTextures.length; i++) {
      this.ownedTextures[i]!.dispose();
    }
    this.group.clear();
  }

  private findKontor(state: GameState): Building | undefined {
    for (let i = 0; i < state.buildings.length; i++) {
      const b = state.buildings[i]!;
      if (b.type === "kontor") return b;
    }
    return undefined;
  }

  private rebuildLayout(state: GameState, kontor: Building | undefined): void {
    const kc = kontor
      ? buildingCenter(kontor)
      : { x: (state.mapWidth - 1) * 0.5, y: (state.mapHeight - 1) * 0.62 };
    const beaconOff = kontor ? kontorBeaconOffset(state, kc, kontor.id) : KONTOR_BEACON_CANDIDATES[0]!;
    const beaconX = kc.x + beaconOff.x;
    const beaconZ = kc.y + beaconOff.z;

    this.layout.kontorX = kc.x;
    this.layout.kontorZ = kc.y;
    this.layout.beaconX = beaconX;
    this.layout.beaconZ = beaconZ;

    this.solvePodOrbit(state, kc.x, kc.y, beaconX, beaconZ);
    this.solveChannelBuoys(state, kc.x, kc.y, beaconX, beaconZ);
    this.solveGlimmerSites(state, kc.x, kc.y);
  }

  /**
   * Finds a scenic closed bay loop for the porpoise pod that is close enough to be visible
   * near the starting Kontor while maintaining strict clearance from shore, buildings,
   * the docked trader berth, and the Stage 5 lighthouse beacon.
   */
  private solvePodOrbit(
    state: GameState,
    kcX: number,
    kcZ: number,
    beaconX: number,
    beaconZ: number,
  ): void {
    // Ideal spot in the foreground bay visible from the default Kontor camera (facing N/NW)
    const idealX = kcX + 1.4;
    const idealZ = kcZ + 7.8;

    const orbitConfigs: ReadonlyArray<{ rx: number; rz: number; minLand: number }> = [
      { rx: 3.0, rz: 1.85, minLand: 2.5 },
      { rx: 2.4, rz: 1.5, minLand: 2.3 },
      { rx: 2.4, rz: 1.5, minLand: 1.85 },
    ];

    const orbitPt = this.orbitScratch;
    const isOrbitClear = (cx: number, cz: number, rx: number, rz: number, minLand: number): boolean => {
      const samples = 24;
      for (let i = 0; i < samples; i++) {
        const u = i / samples;
        for (let l = -1; l <= 1; l++) {
          evalOrbitAt(cx, cz, rx, rz, u, l * 0.85, orbitPt);
          if (solidTileClearance(state, orbitPt.x, orbitPt.z, minLand + 0.5) < minLand) return false;
          if (beaconAreaClearance(orbitPt.x, orbitPt.z, kcX, kcZ, beaconX, beaconZ) < 2.7) return false;
          if (dockedTraderClearance(orbitPt.x, orbitPt.z, kcX, kcZ) < 2.2) return false;
        }
      }
      return true;
    };

    for (let c = 0; c < orbitConfigs.length; c++) {
      const cfg = orbitConfigs[c]!;
      let bestScore = Infinity;
      let bestCx = idealX;
      let bestCz = idealZ;
      let found = false;

      for (let oz = 6.2; oz <= 15.5; oz += 1.0) {
        for (let ox = -7.5; ox <= 8.5; ox += 1.0) {
          const cx = kcX + ox;
          const cz = kcZ + oz;
          const score = Math.hypot(cx - idealX, (cz - idealZ) * 1.15);
          if (score >= bestScore) continue;
          if (isOrbitClear(cx, cz, cfg.rx, cfg.rz, cfg.minLand)) {
            bestScore = score;
            bestCx = cx;
            bestCz = cz;
            found = true;
          }
        }
      }

      if (found) {
        this.layout.podCx = bestCx;
        this.layout.podCz = bestCz;
        this.layout.podRx = cfg.rx;
        this.layout.podRz = cfg.rz;
        return;
      }
    }

    // Guaranteed open-ocean fallback well south of the island
    this.layout.podCx = kcX;
    this.layout.podCz = Math.max(kcZ + 12, state.mapHeight + 2.5);
    this.layout.podRx = 2.6;
    this.layout.podRz = 1.6;
  }

  /**
   * Places up to 2 understated Hanseatic wooden channel buoys framing the bay flanks,
   * clear of shore, Kontor, beacon, trader berth, and the porpoise pod loop.
   */
  private solveChannelBuoys(
    state: GameState,
    kcX: number,
    kcZ: number,
    beaconX: number,
    beaconZ: number,
  ): void {
    const orbitPt = this.orbitScratch;
    const minDistToPod = (wx: number, wz: number): number => {
      let best = Infinity;
      for (let i = 0; i < 24; i++) {
        evalOrbitAt(
          this.layout.podCx,
          this.layout.podCz,
          this.layout.podRx,
          this.layout.podRz,
          i / 24,
          0,
          orbitPt,
        );
        const d = Math.hypot(wx - orbitPt.x, wz - orbitPt.z);
        if (d < best) best = d;
      }
      return best;
    };

    const preferred: ReadonlyArray<{ x: number; z: number }> = [
      { x: kcX + 6.2, z: kcZ + 6.4 },
      { x: kcX - 6.0, z: kcZ + 6.8 },
    ];

    let placed = 0;
    for (let b = 0; b < preferred.length && placed < MAX_BUOYS; b++) {
      const target = preferred[b]!;
      let bestX = 0;
      let bestZ = 0;
      let bestScore = Infinity;
      let found = false;

      for (let dz = -1.5; dz <= 6.5; dz += 1.0) {
        for (let dx = -3.0; dx <= 3.0; dx += 1.0) {
          const wx = target.x + dx;
          const wz = target.z + dz;
          const score = Math.hypot(dx, dz);
          if (score >= bestScore) continue;
          if (solidTileClearance(state, wx, wz, 2.8) < 2.2) continue;
          if (beaconAreaClearance(wx, wz, kcX, kcZ, beaconX, beaconZ) < 2.8) continue;
          if (dockedTraderClearance(wx, wz, kcX, kcZ) < 3.0) continue;
          if (minDistToPod(wx, wz) < 2.0) continue;
          if (placed > 0 && Math.hypot(wx - this.layout.buoyX[0]!, wz - this.layout.buoyZ[0]!) < 5.0) continue;
          bestScore = score;
          bestX = wx;
          bestZ = wz;
          found = true;
        }
      }

      if (found) {
        this.layout.buoyX[placed] = bestX;
        this.layout.buoyZ[placed] = bestZ;
        placed++;
      }
    }
    this.layout.buoyCount = placed;
  }

  /**
   * Populates water-verified shimmer ribbon sites across the open foreground bay, near the
   * Kontor quay (catching sun by day & warm harbor lantern glow at night), and outer sea.
   */
  private solveGlimmerSites(state: GameState, kcX: number, kcZ: number): void {
    const seed = state.seed;
    let count = 0;

    const addSite = (wx: number, wz: number, zone: 0 | 1 | 2, idx: number, minLand: number): boolean => {
      if (count >= MAX_GLIMMER) return false;
      const inBounds = wx >= 0 && wx < state.mapWidth && wz >= 0 && wz < state.mapHeight;
      if (inBounds) {
        const tile = getTile(state, Math.round(wx), Math.round(wz));
        if (!tile || !isWaterTile(tile) || tile.buildingId !== null) return false;
      }
      if (solidTileClearance(state, wx, wz, minLand + 0.3) < minLand) return false;

      this.layout.glimmerX[count] = wx;
      this.layout.glimmerZ[count] = wz;
      this.layout.glimmerPhase[count] = hash2D(idx, 13, seed + 401) * Math.PI * 2;
      this.layout.glimmerSpeed[count] = (zone === 1 ? 1.45 : 1.15) + hash2D(idx, 29, seed + 509) * 1.35;
      this.layout.glimmerScale[count] = (zone === 1 ? 0.56 : zone === 2 ? 1.05 : 0.72) + hash2D(idx, 47, seed + 613) * 0.58;
      this.layout.glimmerZone[count] = zone;
      count++;
      return true;
    };

    // Zone 1: calm harbor water near the Kontor quay (daylight shimmer + warm lantern reflections at night)
    for (let i = 0; i < 96 && count < 24; i++) {
      const rx = hash2D(i * 3 + 5, 11, seed + 107) * 2 - 1;
      const rz = hash2D(i * 5 + 7, 17, seed + 211);
      const wx = kcX + rx * 6.8;
      const wz = kcZ + 1.9 + rz * 4.5;
      addSite(wx, wz, 1, i, 0.72);
    }

    // Zone 0: rich open foreground bay for directional sunshine & moon paths
    for (let i = 0; i < 240 && count < 94; i++) {
      const rx = hash2D(i * 7 + 13, 23, seed + 317) * 2 - 1;
      const rz = hash2D(i * 11 + 19, 31, seed + 421);
      const wx = kcX + rx * 16.5;
      const wz = kcZ + 3.6 + Math.pow(rz, 0.88) * 18.5;
      addSite(wx, wz, 0, i + 100, 1.05);
    }

    // Zone 2: broader seaward extension carrying the sun/moon path toward the outer bay
    for (let i = 0; i < 90 && count < MAX_GLIMMER; i++) {
      const rx = hash2D(i * 13 + 3, 37, seed + 733) * 2 - 1;
      const rz = hash2D(i * 17 + 9, 41, seed + 839);
      const wx = kcX + rx * 23.0;
      const wz = kcZ + 18.0 + rz * 16.0;
      addSite(wx, wz, 2, i + 400, 1.25);
    }

    this.layout.glimmerCount = count;
  }

  // Active per-frame instance write cursors (avoids closure allocations in update)
  private splashRingCursor = 0;
  private sprayArcCursor = 0;

  private pushSplashRing(timeSec: number, x: number, z: number, radius: number, strength: number, rotY: number): void {
    if (this.splashRingCursor >= MAX_SPLASH_RINGS || strength <= 0.02) return;
    const waveY = sampleWaveY(x, z, timeSec);
    this.dummy.position.set(x, WATER_LEVEL + 0.036 + waveY, z);
    this.dummy.rotation.set(0, rotY, 0);
    this.dummy.scale.set(radius, 0.65 + strength * 0.6, radius);
    this.dummy.updateMatrix();
    this.splashRingMesh.setMatrixAt(this.splashRingCursor, this.dummy.matrix);
    this.colorScratch.copy(DAY_WATER_TINT).lerp(WHITE, clamp(strength, 0, 1));
    this.splashRingMesh.setColorAt(this.splashRingCursor, this.colorScratch);
    this.splashRingCursor++;
  }

  private pushSprayCrown(
    timeSec: number,
    x: number,
    z: number,
    age: number,
    duration: number,
    arcCount: number,
    scaleMul: number,
    seedAngle: number,
  ): void {
    if (age < 0 || age >= duration) return;
    const u = age / duration;
    const rise = Math.sin(u * Math.PI);
    const waveY = sampleWaveY(x, z, timeSec);
    for (let k = 0; k < arcCount && this.sprayArcCursor < MAX_SPRAY_ARCS; k++) {
      const a = seedAngle + (k / arcCount) * Math.PI * 2 + u * 0.18;
      const spread = 0.12 + u * 0.42 * scaleMul;
      this.dummy.position.set(
        x + Math.cos(a) * spread,
        WATER_LEVEL + 0.02 + waveY,
        z + Math.sin(a) * spread,
      );
      this.dummy.rotation.set(0, Math.atan2(Math.cos(a), Math.sin(a)), 0);
      const s = (0.52 + rise * 0.72) * scaleMul;
      this.dummy.scale.set(s * 0.85, s * (0.45 + rise * 0.85), s);
      this.dummy.updateMatrix();
      this.sprayArcMesh.setMatrixAt(this.sprayArcCursor, this.dummy.matrix);
      this.colorScratch.setScalar(0.75 + rise * 0.25);
      this.sprayArcMesh.setColorAt(this.sprayArcCursor, this.colorScratch);
      this.sprayArcCursor++;
    }
  }

  private updatePorpoisesAndSplashes(timeSec: number, d: DaylightSample): void {
    const orbitPt = this.orbitScratch;
    const vert = this.vertScratch;

    this.splashRingCursor = 0;
    this.sprayArcCursor = 0;

    // Wet porpoise back catches crisp sun/moon specular sheen
    this.porpoiseMat.roughness = 0.22 + d.nightFactor * 0.08;

    const { podCx, podCz, podRx, podRz } = this.layout;

    for (let i = 0; i < POD_COUNT; i++) {
      const spec = POD_SPECS[i]!;
      const rig = this.porpoises[i]!;
      const uRaw = timeSec / ORBIT_PERIOD_SEC + spec.uLag;
      const u = ((uRaw % 1) + 1) % 1;

      evalOrbitAt(podCx, podCz, podRx, podRz, u, spec.lateral, orbitPt);
      const localT = timeSec + spec.cycleOffset;
      evalPorpoiseVertical(localT, spec.leapHeight, vert);

      const waveY = sampleWaveY(orbitPt.x, orbitPt.z, timeSec);
      const worldY = WATER_LEVEL + waveY + vert.y;
      const visible = vert.y > SUBMERGED_Y + 0.11;
      rig.mesh.visible = visible;

      if (visible) {
        const yaw = Math.atan2(orbitPt.tx, orbitPt.tz);
        const pitch = Math.atan2(vert.vy, Math.max(0.55, orbitPt.speed));
        // Gentle graceful banking lean into the curved bay loop
        const bank = -0.14 * Math.sin(u * Math.PI * 2) - 0.06 * Math.cos(localT * 1.4);

        rig.mesh.position.set(orbitPt.x, worldY, orbitPt.z);
        // Euler order YXZ: negative X rotation pitches local +Z snout upward
        rig.mesh.rotation.set(-pitch, yaw, bank);

        if (
          Number.isNaN(rig.lastArch) ||
          Math.abs(vert.arch - rig.lastArch) > 1e-4 ||
          Math.abs(vert.tailBeat - rig.lastTail) > 1e-4
        ) {
          flexPorpoiseGeometry(rig.data.geometry, rig.data.basePositions, vert.arch, vert.tailBeat);
          rig.lastArch = vert.arch;
          rig.lastTail = vert.tailBeat;
        }
      }

      // Deterministic analytical splash rings & spray crowns for every surface crossing
      const cross = POD_CROSSINGS[i]!;
      const cycleIdx = Math.floor(localT / CYCLE_DUR_SEC);

      for (let dc = -1; dc <= 0; dc++) {
        const baseLocal = (cycleIdx + dc) * CYCLE_DUR_SEC;

        // 1. Gentle surface breathing roll ripple
        const rollEventTime = baseLocal + cross.rollBreak - spec.cycleOffset;
        const rollAge = timeSec - rollEventTime;
        if (rollAge >= 0 && rollAge < 1.55) {
          const evU = (((rollEventTime / ORBIT_PERIOD_SEC + spec.uLag) % 1) + 1) % 1;
          evalOrbitAt(podCx, podCz, podRx, podRz, evU, spec.lateral, orbitPt);
          const p = rollAge / 1.55;
          const ease = 1 - Math.pow(1 - p, 3);
          const r = (0.24 + ease * 0.88) * spec.scale;
          const fade = (1 - p) * (1 - p) * smoothstep(0, 0.08, p);
          this.pushSplashRing(timeSec, orbitPt.x, orbitPt.z, r, fade * 0.65, i * 1.7 + p * 0.35);
        }

        // 2. Leap breach splash ring + delicate upward spray crown
        const breachTime = baseLocal + cross.leapBreach - spec.cycleOffset;
        const breachAge = timeSec - breachTime;
        if (breachAge >= 0 && breachAge < 1.85) {
          const evU = (((breachTime / ORBIT_PERIOD_SEC + spec.uLag) % 1) + 1) % 1;
          evalOrbitAt(podCx, podCz, podRx, podRz, evU, spec.lateral, orbitPt);
          const p = breachAge / 1.85;
          const ease = 1 - Math.pow(1 - p, 3);
          const r = (0.26 + ease * 1.18) * spec.scale;
          const fade = (1 - p) * (1 - p) * smoothstep(0, 0.06, p);
          this.pushSplashRing(timeSec, orbitPt.x, orbitPt.z, r, fade * 0.9, i * 2.3 + 0.6 - p * 0.3);
          this.pushSprayCrown(timeSec, orbitPt.x, orbitPt.z, breachAge, 0.48, 3, 0.78 * spec.scale, i * 2.1);
        }

        // 3. Leap re-entry plunge: fuller concentric double splash ring + spray crown
        const plungeTime = baseLocal + cross.leapPlunge - spec.cycleOffset;
        const plungeAge = timeSec - plungeTime;
        if (plungeAge >= 0 && plungeAge < 2.2) {
          const evU = (((plungeTime / ORBIT_PERIOD_SEC + spec.uLag) % 1) + 1) % 1;
          evalOrbitAt(podCx, podCz, podRx, podRz, evU, spec.lateral, orbitPt);
          const p = plungeAge / 2.2;
          const ease = 1 - Math.pow(1 - p, 3);
          const rOuter = (0.28 + ease * 1.52) * spec.scale;
          const fadeOuter = (1 - p) * (1 - p) * smoothstep(0, 0.05, p);
          this.pushSplashRing(timeSec, orbitPt.x, orbitPt.z, rOuter, fadeOuter, i * 1.9 + 1.4 + p * 0.4);

          // Delayed inner secondary concentric ripple
          const innerAge = plungeAge - 0.24;
          if (innerAge >= 0 && innerAge < 1.55) {
            const pi = innerAge / 1.55;
            const easeI = 1 - Math.pow(1 - pi, 3);
            const rInner = (0.2 + easeI * 0.96) * spec.scale;
            const fadeInner = (1 - pi) * (1 - pi) * smoothstep(0, 0.08, pi);
            this.pushSplashRing(timeSec, orbitPt.x, orbitPt.z, rInner, fadeInner * 0.72, i * 2.7 - pi * 0.45);
          }

          this.pushSprayCrown(timeSec, orbitPt.x, orbitPt.z, plungeAge, 0.58, 4, 0.96 * spec.scale, i * 2.5 + 0.9);
        }
      }
    }

    // Subtle waterline lapping collars around placed channel buoys (zero extra draw calls!)
    for (let b = 0; b < this.layout.buoyCount; b++) {
      const bx = this.layout.buoyX[b]!;
      const bz = this.layout.buoyZ[b]!;
      const lap = (((timeSec * 0.42 + b * 0.53) % 1) + 1) % 1;
      const r = 0.26 + lap * 0.34;
      const strength = Math.sin(lap * Math.PI) * 0.36;
      this.pushSplashRing(timeSec, bx, bz, r, strength, timeSec * 0.25 + b * 1.8);
    }

    const ringCount = this.splashRingCursor;
    const sprayCount = this.sprayArcCursor;
    this.splashRingMesh.count = ringCount;
    this.splashRingMesh.visible = ringCount > 0;
    if (ringCount > 0) {
      this.splashRingMesh.instanceMatrix.needsUpdate = true;
      if (this.splashRingMesh.instanceColor) this.splashRingMesh.instanceColor.needsUpdate = true;
    }

    this.sprayArcMesh.count = sprayCount;
    this.sprayArcMesh.visible = sprayCount > 0;
    if (sprayCount > 0) {
      this.sprayArcMesh.instanceMatrix.needsUpdate = true;
      if (this.sprayArcMesh.instanceColor) this.sprayArcMesh.instanceColor.needsUpdate = true;
    }
  }

  private pushTrailSample(x: number, z: number, yaw: number, timeSec: number, strength: number): void {
    const idx = this.trailHead;
    this.trailX[idx] = x;
    this.trailZ[idx] = z;
    this.trailYaw[idx] = yaw;
    this.trailTime[idx] = timeSec;
    this.trailStrength[idx] = strength;
    this.trailSeed[idx] = (this.trailSeq++ * 1.6180339) % 100;
    this.trailHead = (this.trailHead + 1) % MAX_WAKE_TRAIL;
    if (this.trailCount < MAX_WAKE_TRAIL) this.trailCount++;
  }

  private seedInitialTrail(tx: number, tz: number, yaw: number, timeSec: number): void {
    this.trailHead = 0;
    this.trailCount = 0;
    const fx = Math.cos(yaw);
    const fz = -Math.sin(yaw);
    const seedSamples = 14;
    const approxSpeed = 1.95;
    for (let i = seedSamples - 1; i >= 0; i--) {
      const age = (i / (seedSamples - 1)) * 3.8;
      const backDist = age * approxSpeed;
      this.pushTrailSample(tx - fx * backDist, tz - fz * backDist, yaw, timeSec - age, 1.0);
    }
  }

  private updateTraderFoamAndWake(
    state: GameState,
    timeSec: number,
    dt: number,
    trader: THREE.Object3D | null,
    hardReset: boolean,
    d: DaylightSample,
  ): void {
    const traderActive = Boolean(trader && trader.visible && state.trader.phase !== "away");
    if (!traderActive || !trader) {
      this.bowFoamMesh.visible = false;
      this.wakePlumeMesh.count = 0;
      this.wakePlumeMesh.visible = false;
      this.wakeCurlMesh.count = 0;
      this.wakeCurlMesh.visible = false;
      this.bowSprayMesh.count = 0;
      this.bowSprayMesh.visible = false;
      this.traderPrevValid = false;
      this.trailCount = 0;
      this.trailHead = 0;
      this.underwayStrength = 0;
      return;
    }

    const tx = trader.position.x;
    const tz = trader.position.z;
    const tyaw = trader.rotation.y;
    const phaseUnderway = state.trader.phase === "approaching" || state.trader.phase === "departing";
    const jumpDist = this.traderPrevValid ? Math.hypot(tx - this.traderPrevX, tz - this.traderPrevZ) : 0;
    const teleported = hardReset || !this.traderPrevValid || jumpDist > 4.5;

    if (teleported) {
      this.traderPrevX = tx;
      this.traderPrevZ = tz;
      this.traderPrevValid = true;
      if (phaseUnderway) {
        this.underwayStrength = 1.0;
        this.seedInitialTrail(tx, tz, tyaw, timeSec);
      } else {
        this.underwayStrength = 0.0;
        this.trailCount = 0;
        this.trailHead = 0;
      }
    } else if (dt > 0) {
      const instSpeed = jumpDist / dt;
      const targetStrength = phaseUnderway ? clamp(Math.max(0.74, instSpeed / 1.4), 0, 1) : 0.0;
      this.underwayStrength += (targetStrength - this.underwayStrength) * (1 - Math.exp(-dt * 2.4));

      if (this.underwayStrength > 0.06) {
        const lastIdx = (this.trailHead - 1 + MAX_WAKE_TRAIL) % MAX_WAKE_TRAIL;
        const needSample =
          this.trailCount === 0 ||
          Math.hypot(tx - this.trailX[lastIdx]!, tz - this.trailZ[lastIdx]!) >= 0.34 ||
          timeSec - this.trailTime[lastIdx]! >= 0.24;
        if (needSample) {
          this.pushTrailSample(tx, tz, tyaw, timeSec, this.underwayStrength);
        }
      }
      this.traderPrevX = tx;
      this.traderPrevZ = tz;
    }

    const uStr = this.underwayStrength;
    const fx = Math.cos(tyaw);
    const fz = -Math.sin(tyaw);
    const rx = Math.sin(tyaw);
    const rz = Math.cos(tyaw);
    const shipWaveY = sampleWaveY(tx, tz, timeSec);

    // 1. Hull-hugging bow wave collar (rich while sailing, whisper-soft when moored so pier stays legible)
    this.bowFoamMesh.visible = true;
    const pulse = Math.sin(timeSec * 3.8);
    this.bowFoamMesh.position.set(tx, WATER_LEVEL + shipWaveY + 0.012, tz);
    this.bowFoamMesh.rotation.set(0, tyaw, 0);
    const widthScale = 0.68 + uStr * 0.34 + pulse * (0.025 + uStr * 0.055);
    const lenScale = 0.92 + uStr * 0.1 + pulse * 0.02 * uStr;
    this.bowFoamMesh.scale.set(lenScale, 0.72 + uStr * 0.42, widthScale);
    this.bowFoamMat.opacity = (0.14 + uStr * 0.64) * d.foamOpacityScale;

    // 2. Twin trailing broken frothy wake plumes & outward-curling Kelvin tendrils
    let plumeCount = 0;
    let curlCount = 0;
    let bowSprayCount = 0;
    const dummy = this.dummy;
    const col = this.colorScratch;

    // Pair of lively bow-shoulder foam curls peeling directly off the cog's bow cheeks while underway
    if (uStr > 0.15) {
      for (let sIdx = 0; sIdx < SIDES.length; sIdx++) {
        const side = SIDES[sIdx]!;
        if (curlCount >= MAX_WAKE_CURLS) break;
        const shimmer = 0.5 + 0.5 * Math.sin(timeSec * 4.4 + side * 1.6);
        const bx = tx + fx * 0.88 + rx * (side * 0.6);
        const bz = tz + fz * 0.88 + rz * (side * 0.6);
        const wy = sampleWaveY(bx, bz, timeSec);
        dummy.position.set(bx, WATER_LEVEL + 0.036 + wy, bz);
        dummy.rotation.set(0, tyaw + side * (0.14 + shimmer * 0.1), 0);
        const sc = (0.68 + shimmer * 0.22) * uStr;
        dummy.scale.set(sc * 1.05, 1, side * sc * 0.85);
        dummy.updateMatrix();
        this.wakeCurlMesh.setMatrixAt(curlCount, dummy.matrix);
        col.copy(DAY_WATER_TINT).lerp(WHITE, 0.65 + uStr * 0.35);
        this.wakeCurlMesh.setColorAt(curlCount, col);
        curlCount++;
      }

      // Subtle bow spray mist arcs (small, translucent — never harsh confetti)
      for (let s = 0; s < 4 && bowSprayCount < MAX_BOW_SPRAY; s++) {
        const side = s % 2 === 0 ? 1 : -1;
        const cycle = ((timeSec * 1.45 + s * 0.27) % 1 + 1) % 1;
        const env = Math.sin(cycle * Math.PI);
        const fwd = 1.24 - cycle * 0.52;
        const out = 0.34 + cycle * 0.42;
        const sx = tx + fx * fwd + rx * (side * out);
        const sz = tz + fz * fwd + rz * (side * out);
        const wy = sampleWaveY(sx, sz, timeSec);
        dummy.position.set(sx, WATER_LEVEL + 0.03 + wy, sz);
        dummy.rotation.set(0, Math.atan2(rx * side - fx * 0.4, rz * side - fz * 0.4), 0);
        const sc = (0.32 + env * 0.42) * uStr;
        dummy.scale.set(sc * 0.72, sc * 0.68, sc * 0.82);
        dummy.updateMatrix();
        this.bowSprayMesh.setMatrixAt(bowSprayCount, dummy.matrix);
        col.setScalar(0.7 + env * 0.3);
        this.bowSprayMesh.setColorAt(bowSprayCount, col);
        bowSprayCount++;
      }
    }

    // Walk stored world-space wake trail from newest to oldest
    for (let k = 0; k < this.trailCount; k++) {
      const idx = (this.trailHead - 1 - k + MAX_WAKE_TRAIL) % MAX_WAKE_TRAIL;
      const nodeTime = this.trailTime[idx]!;
      const age = timeSec - nodeTime;
      if (age < -1e-4 || age > WAKE_MAX_AGE) continue;

      const nodeStr = this.trailStrength[idx]!;
      if (nodeStr <= 0.04) continue;

      const u = age / WAKE_MAX_AGE; // 0 = right behind hull, 1 = faded out astern
      const fade = (1 - u) * (1 - u) * smoothstep(0, 0.04, u + 0.03) * nodeStr;
      if (fade <= 0.03) continue;

      const nx = this.trailX[idx]!;
      const nz = this.trailZ[idx]!;
      const nyaw = this.trailYaw[idx]!;
      const nSeed = this.trailSeed[idx]!;
      const nFx = Math.cos(nyaw);
      const nFz = -Math.sin(nyaw);
      const nRx = Math.sin(nyaw);
      const nRz = Math.cos(nyaw);

      // Anchor wake arms cleanly aft of midships (-0.65) so they never overlap the bow
      const sternX = nx - nFx * 0.72;
      const sternZ = nz - nFz * 0.72;

      // Kelvin wake half-spread widens smoothly from the cog's beam (~0.56) outward
      const armHalfSpan = 0.56 + age * 0.42 + u * u * 0.48;

      for (let sIdx = 0; sIdx < SIDES.length; sIdx++) {
        const side = SIDES[sIdx]!;
        // Broken frothy modulation: organic gaps and crest swells along each twin arm
        const frothMod = 0.5 + 0.5 * Math.sin(nSeed * 4.3 + side * 2.15 + k * 0.9);
        if (plumeCount < MAX_WAKE_PLUMES && frothMod > 0.14) {
          const lateralJitter = Math.sin(nSeed * 7.1 + side) * 0.14 * (0.4 + u);
          const span = armHalfSpan + lateralJitter;
          const px = sternX + nRx * (side * span);
          const pz = sternZ + nRz * (side * span);
          const wy = sampleWaveY(px, pz, timeSec);

          const len = (0.78 + u * 0.95) * (0.72 + frothMod * 0.52) * Math.sqrt(fade);
          const wid = (0.58 + u * 1.15) * (0.68 + frothMod * 0.48) * Math.sqrt(fade);

          dummy.position.set(px, WATER_LEVEL + 0.028 + wy, pz);
          // Slight outward splay matching the Kelvin wave crest angle
          dummy.rotation.set(0, nyaw + side * (0.24 + u * 0.14), 0);
          dummy.scale.set(len, 0.8 + fade * 0.4, wid);
          dummy.updateMatrix();
          this.wakePlumeMesh.setMatrixAt(plumeCount, dummy.matrix);
          col.copy(DAY_WATER_TINT).lerp(WHITE, clamp(0.35 + fade * 0.65, 0, 1));
          this.wakePlumeMesh.setColorAt(plumeCount, col);
          plumeCount++;
        }

        // Outward-curling Kelvin foam tendrils staggered along the outer wake margins
        if (curlCount < MAX_WAKE_CURLS && (k + (side > 0 ? 1 : 0)) % 2 === 0 && u < 0.86) {
          const curlSpan = armHalfSpan + 0.24 + u * 0.32;
          const cx = sternX - nFx * 0.12 + nRx * (side * curlSpan);
          const cz = sternZ - nFz * 0.12 + nRz * (side * curlSpan);
          const wy = sampleWaveY(cx, cz, timeSec);
          const curlFade = fade * (1 - u * 0.55);
          const curlScale = (0.56 + u * 0.78) * Math.sqrt(curlFade);

          dummy.position.set(cx, WATER_LEVEL + 0.033 + wy, cz);
          dummy.rotation.set(0, nyaw + side * (0.28 + u * 0.58), 0);
          dummy.scale.set(curlScale, 0.85, side * curlScale);
          dummy.updateMatrix();
          this.wakeCurlMesh.setMatrixAt(curlCount, dummy.matrix);
          col.copy(DAY_WATER_TINT).lerp(WHITE, clamp(0.4 + curlFade * 0.6, 0, 1));
          this.wakeCurlMesh.setColorAt(curlCount, col);
          curlCount++;
        }
      }

      // Delicate broken central stern-wash froth between the twin arms
      if (plumeCount < MAX_WAKE_PLUMES && k % 2 === 1 && u < 0.68) {
        const sx = sternX - nFx * 0.52 + nRx * Math.sin(nSeed * 5.2) * 0.22;
        const sz = sternZ - nFz * 0.52 + nRz * Math.sin(nSeed * 5.2) * 0.22;
        const wy = sampleWaveY(sx, sz, timeSec);
        const sFade = fade * (1 - u * 0.6);
        dummy.position.set(sx, WATER_LEVEL + 0.025 + wy, sz);
        dummy.rotation.set(0, nyaw + Math.sin(nSeed * 3.1) * 0.22, 0);
        dummy.scale.set((0.55 + u * 0.6) * Math.sqrt(sFade), 0.7, (0.42 + u * 0.65) * Math.sqrt(sFade));
        dummy.updateMatrix();
        this.wakePlumeMesh.setMatrixAt(plumeCount, dummy.matrix);
        col.copy(DAY_WATER_TINT).lerp(WHITE, clamp(0.25 + sFade * 0.55, 0, 1));
        this.wakePlumeMesh.setColorAt(plumeCount, col);
        plumeCount++;
      }
    }

    this.wakePlumeMesh.count = plumeCount;
    this.wakePlumeMesh.visible = plumeCount > 0;
    if (plumeCount > 0) {
      this.wakePlumeMesh.instanceMatrix.needsUpdate = true;
      if (this.wakePlumeMesh.instanceColor) this.wakePlumeMesh.instanceColor.needsUpdate = true;
    }

    this.wakeCurlMesh.count = curlCount;
    this.wakeCurlMesh.visible = curlCount > 0;
    if (curlCount > 0) {
      this.wakeCurlMesh.instanceMatrix.needsUpdate = true;
      if (this.wakeCurlMesh.instanceColor) this.wakeCurlMesh.instanceColor.needsUpdate = true;
    }

    this.bowSprayMesh.count = bowSprayCount;
    this.bowSprayMesh.visible = bowSprayCount > 0;
    if (bowSprayCount > 0) {
      this.bowSprayMesh.instanceMatrix.needsUpdate = true;
      if (this.bowSprayMesh.instanceColor) this.bowSprayMesh.instanceColor.needsUpdate = true;
    }
  }

  private updateWaterGlimmer(timeSec: number, d: DaylightSample): void {
    const count = this.layout.glimmerCount;
    if (count === 0) {
      this.glimmerMesh.count = 0;
      this.glimmerMesh.visible = false;
      return;
    }

    // Horizontal sun/moon path direction from daylight keyOffset
    const lLen = Math.hypot(d.keyOffset.x, d.keyOffset.z) || 1;
    const lx = d.keyOffset.x / lLen;
    const lz = d.keyOffset.z / lLen;
    // Perpendicular wave-crest axis: specular water glints stretch horizontally across this axis
    const px = -lz;
    const pz = lx;
    const streakYaw = Math.atan2(-pz, px);

    // Bay foreground center through which the directional sunshine / moon path sweeps
    const pathOriginX = this.layout.kontorX + 1.0;
    const pathOriginZ = this.layout.kontorZ + 9.2;

    const night = d.nightFactor;
    const golden = clamp(d.skyGlowStrength * 1.35 * (1 - night * 0.72), 0, 1);
    const pathHalfWidth = 3.9 + (1 - Math.max(night, golden)) * 3.1;
    const invTwoSigmaSq = 1 / (2 * pathHalfWidth * pathHalfWidth);

    this.glimmerMat.opacity = clamp(d.sparkleOpacity * (0.76 + golden * 0.2 + night * 0.14), 0.35, 0.92);

    const dummy = this.dummy;
    const col = this.colorScratch;

    for (let i = 0; i < count; i++) {
      const gx = this.layout.glimmerX[i]!;
      const gz = this.layout.glimmerZ[i]!;
      const phase = this.layout.glimmerPhase[i]!;
      const speed = this.layout.glimmerSpeed[i]!;
      const baseScale = this.layout.glimmerScale[i]!;
      const zone = this.layout.glimmerZone[i]!;

      const dx = gx - pathOriginX;
      const dz = gz - pathOriginZ;
      const perp = dx * px + dz * pz;
      const pathBoost = Math.exp(-perp * perp * invTwoSigmaSq);

      const waveY = sampleWaveY(gx, gz, timeSec);
      // Silky wave-crest shimmer rather than binary sparkle confetti
      const wavePhase = 0.5 + 0.5 * Math.sin(timeSec * speed + phase);
      const glint = Math.pow(wavePhase, 2.5);

      let intensity: number;
      let widthMul: number;
      let depthMul: number;

      if (zone === 1) {
        // Near-Kontor harbor water: sunlit dancing ripples by day, warm amber lantern glow at dusk/night
        const harborGlow = 0.38 + night * 0.52 + golden * 0.25;
        intensity = (0.14 + glint * 0.72) * harborGlow * (0.65 + pathBoost * 0.35);
        widthMul = baseScale * (0.72 + glint * 0.65);
        depthMul = baseScale * (0.58 + glint * 0.35);
        col.copy(d.sparkleColor).lerp(HARBOR_LANTERN_GLIMMER, clamp(night * 0.88 + golden * 0.42, 0, 1));
      } else {
        // Open bay & outer sea: cohesive directional sunshine path / moon path + subtle ambient glints
        const pathFocus = 0.2 + pathBoost * (0.85 + night * 0.55 + golden * 0.45);
        intensity = (0.08 + glint * 0.86) * pathFocus * (zone === 2 ? 0.82 : 1.0);
        widthMul = baseScale * (0.65 + pathBoost * 1.15) * (0.65 + glint * 0.6);
        depthMul = baseScale * (0.48 + pathBoost * 0.38) * (0.65 + glint * 0.35);

        col.copy(d.sparkleColor);
        if (golden > 0.01) col.lerp(GOLDEN_GLIMMER, golden * (0.4 + pathBoost * 0.45));
        if (night > 0.01) col.lerp(MOON_GLIMMER, night * (0.55 + pathBoost * 0.4));
      }

      // Additive per-instance brightness scaling for smooth continuous shimmer
      col.multiplyScalar(clamp(intensity, 0.02, 1.15));

      const drift = Math.sin(timeSec * 0.65 + phase) * 0.12;
      dummy.position.set(gx + px * drift, WATER_LEVEL + 0.038 + waveY, gz + pz * drift);
      dummy.rotation.set(0, streakYaw + Math.sin(phase) * 0.14, 0);
      dummy.scale.set(widthMul, 1, depthMul);
      dummy.updateMatrix();

      this.glimmerMesh.setMatrixAt(i, dummy.matrix);
      this.glimmerMesh.setColorAt(i, col);
    }

    this.glimmerMesh.count = count;
    this.glimmerMesh.visible = true;
    this.glimmerMesh.instanceMatrix.needsUpdate = true;
    if (this.glimmerMesh.instanceColor) this.glimmerMesh.instanceColor.needsUpdate = true;
  }

  private updateChannelBuoys(timeSec: number): void {
    for (let i = 0; i < MAX_BUOYS; i++) {
      const buoy = this.buoys[i]!;
      if (i >= this.layout.buoyCount) {
        buoy.visible = false;
        continue;
      }
      const bx = this.layout.buoyX[i]!;
      const bz = this.layout.buoyZ[i]!;
      const waveY = sampleWaveY(bx, bz, timeSec);
      buoy.visible = true;
      buoy.position.set(bx, WATER_LEVEL + waveY - 0.01, bz);
      buoy.rotation.set(
        Math.sin(timeSec * 1.45 + i * 2.1) * 0.11,
        i * 1.2 + Math.sin(timeSec * 0.42 + i) * 0.18,
        Math.cos(timeSec * 1.25 + i * 1.7) * 0.1,
      );
    }
  }
}
