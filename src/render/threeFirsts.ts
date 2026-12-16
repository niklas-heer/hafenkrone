import * as THREE from "#island-scene";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import { islandTime } from "../engine/calendar.ts";
import type { Building, BuildingType, GameState } from "../engine/types.ts";
import { createDaylightSample, type DaylightSample, sampleDaylight } from "./threeDaylight.ts";
import {
  buildAllHonorMotifs,
  createCelebrationHaloTexture,
  createCuppedPetalGeo,
  createCurvedRibbonGeo,
  createFacetedStarGeo,
  createGullBodyGeo,
  createGullWingGeo,
  createHonorGlowTexture,
  createSkyLanternGeo,
  type HonorAnimMode,
} from "./threeFirstsGeo.ts";
import { hash2D, LAND_ELEVATION } from "./threeTerrain.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

export type CelebrationKind =
  | "family"
  | "chain"
  | "contract"
  | "upgrade"
  | "light"
  | "sailing"
  | "festival"
  | "honor";

export type HonorKind = "garden" | "trade" | "craft" | "study" | "island";

export interface HonorMark {
  readonly kind: HonorKind;
  readonly x: number;
  readonly z: number;
}

export const CELEBRATION_KINDS: readonly CelebrationKind[] = [
  "family",
  "chain",
  "contract",
  "upgrade",
  "light",
  "sailing",
  "festival",
  "honor",
];

export const HONOR_KINDS: readonly HonorKind[] = [
  "garden",
  "trade",
  "craft",
  "study",
  "island",
];

/**
 * Default world-space floating centers (land sits around Y = 0.52) for each city ambition honor.
 * When a taller building sits directly at (x, z), TownHonors lifts the emblem smoothly to clear its ridge.
 */
export const HONOR_BASE_HEIGHTS: Readonly<Record<HonorKind, number>> = {
  garden: LAND_ELEVATION + 2.13, // 2.65 — clears rose garden, linden & fountain
  craft: LAND_ELEVATION + 2.93, // 3.45 — clears smithy, bakery, weaver & cider press
  trade: LAND_ELEVATION + 3.43, // 3.95 — clears market & Kontor harbor ridge
  study: LAND_ELEVATION + 4.03, // 4.55 — clears school & library
  island: LAND_ELEVATION + 4.63, // 5.15 — crowns civic landmarks & harbor heart
};

export const CELEBRATION_DURATIONS: Readonly<Record<CelebrationKind, number>> = {
  family: 4.4,
  chain: 4.2,
  contract: 4.4,
  upgrade: 4.6,
  light: 4.8,
  sailing: 4.8,
  festival: 5.0,
  honor: 5.4,
};

const MAX_CELEBRATIONS = 8;
const MAX_MARKS_PER_KIND = 6;
const MAX_TOTAL_MARKS = MAX_MARKS_PER_KIND * HONOR_KINDS.length;

const CAP_PETALS = 240;
const CAP_RIBBONS = 160;
const CAP_GULLS = 48;
const CAP_STARS = 180;
const CAP_RINGS = 48;
const CAP_LANTERNS = 80;
const CAP_HONOR_HALOS = MAX_TOTAL_MARKS;
const CAP_HONOR_MOTES = MAX_TOTAL_MARKS * 3;

const TAU = Math.PI * 2;
const GOLDEN_ANGLE = 2.399963229728653;

interface CelebrationSlot {
  active: boolean;
  kind: CelebrationKind;
  x: number;
  z: number;
  startTime: number;
  duration: number;
  seed: number;
}

interface HonorLayerPool {
  readonly mesh: THREE.InstancedMesh;
  readonly mode: HonorAnimMode | null;
  readonly pivotY: number;
}

interface HonorKindRig {
  readonly kind: HonorKind;
  readonly layers: readonly HonorLayerPool[];
  count: number;
}

const WHITE = new THREE.Color(0xffffff);

const HONOR_AURA_COLORS: Readonly<Record<HonorKind, number>> = {
  garden: 0xaef2a4,
  trade: 0x7fd2f2,
  craft: 0xffc668,
  study: 0xa4c8ff,
  island: 0xffe27c,
};

const HONOR_MOTE_COLORS: Readonly<Record<HonorKind, readonly [number, number]>> = {
  garden: [0xffd8a8, 0xb8f0a8],
  trade: [0xffe07d, 0x8cd8f5],
  craft: [0xffd06e, 0xf28d5e],
  study: [0xcce6ff, 0xffe89e],
  island: [0xffe680, 0x8eead0],
};

// Celebration color palettes (storybook warm Hanseatic tones)
const PAL_FAMILY = [0xfff0d8, 0xf4969e, 0xa8de94, 0xffd27a] as const;
const PAL_CHAIN = [0xf5c451, 0xe0754a, 0x6ec7ad, 0xfaf0d4] as const;
const PAL_CONTRACT = [0xf7ca54, 0x4b8ec4, 0xfff5df, 0xf2a44c] as const;
const PAL_UPGRADE = [0xfae078, 0xfff6dc, 0xe56652, 0x7ec4ea] as const;
const PAL_LIGHT = [0xffcf70, 0xffae4c, 0xfff6d6, 0xc2e2ff] as const;
const PAL_SAILING = [0xfbf8ef, 0x7fd8cf, 0x5292c6, 0xf7d26c] as const;
const PAL_FESTIVAL = [0xfad169, 0xf06856, 0x7ee2bf, 0x5da4eb, 0xfff4d2] as const;
const PAL_HONOR = [0xffe074, 0xfff9e4, 0x6ed2b4, 0xe45b4a] as const;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Smooth C1 bell curve on u in [0, 1] — guarantees peaceful fade-in and fade-out without strobing. */
function smoothBell(u: number, fadeIn: number, fadeOut: number): number {
  if (u <= 0 || u >= 1) return 0;
  return smoothstep(0, fadeIn, u) * (1 - smoothstep(1 - fadeOut, 1, u));
}

function deterministicSeed(kindIndex: number, x: number, z: number, startTime: number): number {
  const ix = Math.round(x * 16);
  const iz = Math.round(z * 16);
  const it = Math.round(startTime * 100);
  let h =
    Math.imul(kindIndex + 1, 374761393) ^
    Math.imul(ix, 668265263) ^
    Math.imul(iz, 1442695041) ^
    Math.imul(it, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) % 100000;
}

let reducedMotionQuery: MediaQueryList | null | undefined;
function prefersReducedMotion(): boolean {
  if (reducedMotionQuery === undefined) {
    reducedMotionQuery =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
  }
  return reducedMotionQuery ? reducedMotionQuery.matches : false;
}

/** Local roof ridge height above ground for each building type, used to prevent roof clipping. */
function localRoofHeight(building: Building): number {
  const type: BuildingType = building.type;
  switch (type) {
    case "road":
      return 0.1;
    case "rose_garden":
      return 1.1;
    case "orchard":
      return 1.55;
    case "iron_mine":
      return 1.65;
    case "fountain":
      return 1.7;
    case "linden":
      return 1.75;
    case "fishery":
      return 1.8;
    case "woodcutter":
    case "sheep_farm":
    case "grain_farm":
      return 1.85;
    case "weaver":
      return 2.05;
    case "healer":
      return 2.25;
    case "bakery":
    case "cider_press":
      return 2.3;
    case "smithy":
    case "fire_station":
      return 2.35;
    case "tavern":
      return 2.4;
    case "market":
      return 2.55;
    case "school":
      return 2.75;
    case "house":
      return building.tier >= 3 ? 2.9 : building.tier === 2 ? 2.35 : 1.8;
    case "windmill":
      return 3.15;
    case "kontor":
      return 3.25;
    case "library":
      return 3.7;
    case "chapel":
      return 3.85;
    case "guildhall":
      return 4.55;
    case "observatory":
      return 4.65;
  }
}

/** Finds the tallest building roof covering (x, z), if any. Zero allocations. */
function findSiteRoofHeight(state: GameState, x: number, z: number): number | null {
  const buildings = state.buildings;
  let tallest = -1;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!;
    if (b.type === "road") continue;
    const fp = BUILDING_DEFS[b.type]?.footprint ?? 2;
    const cx = b.x + (fp - 1) * 0.5;
    const cz = b.y + (fp - 1) * 0.5;
    const half = fp * 0.5 + 0.35;
    if (Math.abs(x - cx) <= half && Math.abs(z - cz) <= half) {
      const h = localRoofHeight(b);
      if (h > tallest) tallest = h;
    }
  }
  return tallest >= 0 ? tallest : null;
}

function makeInstancedMesh(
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
  mesh.castShadow = false;
  mesh.receiveShadow = false;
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

/**
 * Renders peaceful, originally crafted in-world milestone celebrations and lasting
 * city-ambition honors anchored above relevant island buildings.
 *
 * - Strictly instanced & batched (0 draw calls when idle, 0 dynamic lights).
 * - Deterministic clock (pure function of simulation time, never touches state.rngState).
 * - Zero per-frame allocations or geometry churn.
 */
export class TownHonors {
  public readonly group: THREE.Group;

  private readonly honorRigs: Record<HonorKind, HonorKindRig>;
  private readonly honorHalosMesh: THREE.InstancedMesh;
  private readonly honorMotesMesh: THREE.InstancedMesh;

  private readonly petalsMesh: THREE.InstancedMesh;
  private readonly ribbonsMesh: THREE.InstancedMesh;
  private readonly gullBodiesMesh: THREE.InstancedMesh;
  private readonly gullLeftWingsMesh: THREE.InstancedMesh;
  private readonly gullRightWingsMesh: THREE.InstancedMesh;
  private readonly starsMesh: THREE.InstancedMesh;
  private readonly ringsMesh: THREE.InstancedMesh;
  private readonly lanternsMesh: THREE.InstancedMesh;

  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];
  private readonly instancedPools: THREE.InstancedMesh[] = [];

  private readonly celebrations: CelebrationSlot[];

  // Pre-allocated scratch objects (zero per-frame heap churn)
  private readonly daylight: DaylightSample = createDaylightSample();
  private readonly dummy = new THREE.Object3D();
  private readonly gullDummy = new THREE.Object3D();
  private readonly subDummy = new THREE.Object3D();
  private readonly matA = new THREE.Matrix4();
  private readonly matB = new THREE.Matrix4();
  private readonly tmpColor = new THREE.Color();

  private petalCount = 0;
  private ribbonCount = 0;
  private gullCount = 0;
  private starCount = 0;
  private ringCount = 0;
  private lanternCount = 0;

  private disposed = false;

  public constructor(mats: PaintedMaterialBank) {
    this.group = new THREE.Group();
    this.group.name = "town-honors";

    this.celebrations = Array.from({ length: MAX_CELEBRATIONS }, () => ({
      active: false,
      kind: "family" as CelebrationKind,
      x: 0,
      z: 0,
      startTime: 0,
      duration: 4.4,
      seed: 0,
    }));

    // 1. Build the 5 sculpted Hanseatic city ambition honor motifs using shared bank materials
    const motifs = buildAllHonorMotifs(mats);
    const rigs = {} as Record<HonorKind, HonorKindRig>;
    for (const kind of HONOR_KINDS) {
      const spec = motifs[kind];
      const layers: HonorLayerPool[] = [];
      for (const part of spec.bodyParts) {
        this.ownedGeos.push(part.geometry);
        const mesh = makeInstancedMesh(part.name, part.geometry, part.material, MAX_MARKS_PER_KIND, 2, false);
        this.instancedPools.push(mesh);
        this.group.add(mesh);
        layers.push({ mesh, mode: null, pivotY: 0 });
      }
      for (const part of spec.animParts) {
        this.ownedGeos.push(part.geometry);
        const mesh = makeInstancedMesh(part.name, part.geometry, part.material, MAX_MARKS_PER_KIND, 2, false);
        this.instancedPools.push(mesh);
        this.group.add(mesh);
        layers.push({ mesh, mode: part.mode, pivotY: part.pivotY });
      }
      rigs[kind] = { kind, layers, count: 0 };
    }
    this.honorRigs = rigs;

    // 2. Shared soft radiance halos & orbiting shimmer motes for active honors
    const honorGlowTex = createHonorGlowTexture();
    this.ownedTextures.push(honorGlowTex);
    const honorHaloGeo = new THREE.PlaneGeometry(1.55, 1.55);
    honorHaloGeo.rotateX(-Math.PI / 2);
    this.ownedGeos.push(honorHaloGeo);
    const honorHaloMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: honorGlowTex,
      transparent: true,
      opacity: 0.56,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.ownedMats.push(honorHaloMat);
    this.honorHalosMesh = makeInstancedMesh(
      "honor-halos",
      honorHaloGeo,
      honorHaloMat,
      CAP_HONOR_HALOS,
      4,
      true,
    );
    this.instancedPools.push(this.honorHalosMesh);
    this.group.add(this.honorHalosMesh);

    const honorMoteGeo = createFacetedStarGeo(4, 0.085, 0.032, 0.024);
    this.ownedGeos.push(honorMoteGeo);
    const honorMoteMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.ownedMats.push(honorMoteMat);
    this.honorMotesMesh = makeInstancedMesh(
      "honor-motes",
      honorMoteGeo,
      honorMoteMat,
      CAP_HONOR_MOTES,
      5,
      true,
    );
    this.instancedPools.push(this.honorMotesMesh);
    this.group.add(this.honorMotesMesh);

    // 3. Shared instanced pools for all 8 milestone celebration choreographies
    const petalGeo = createCuppedPetalGeo();
    this.ownedGeos.push(petalGeo);
    const petalMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
    });
    this.ownedMats.push(petalMat);
    this.petalsMesh = makeInstancedMesh("firsts-petals", petalGeo, petalMat, CAP_PETALS, 4, true);
    this.instancedPools.push(this.petalsMesh);
    this.group.add(this.petalsMesh);

    const ribbonGeo = createCurvedRibbonGeo();
    this.ownedGeos.push(ribbonGeo);
    const ribbonMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
    });
    this.ownedMats.push(ribbonMat);
    this.ribbonsMesh = makeInstancedMesh("firsts-ribbons", ribbonGeo, ribbonMat, CAP_RIBBONS, 4, true);
    this.instancedPools.push(this.ribbonsMesh);
    this.group.add(this.ribbonsMesh);

    const gullBodyGeo = createGullBodyGeo();
    const gullLeftGeo = createGullWingGeo(-1);
    const gullRightGeo = createGullWingGeo(1);
    this.ownedGeos.push(gullBodyGeo, gullLeftGeo, gullRightGeo);
    const gullBodyMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const gullWingMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
    });
    this.ownedMats.push(gullBodyMat, gullWingMat);
    this.gullBodiesMesh = makeInstancedMesh("firsts-gull-bodies", gullBodyGeo, gullBodyMat, CAP_GULLS, 4, true);
    this.gullLeftWingsMesh = makeInstancedMesh(
      "firsts-gull-wings-left",
      gullLeftGeo,
      gullWingMat,
      CAP_GULLS,
      4,
      true,
    );
    this.gullRightWingsMesh = makeInstancedMesh(
      "firsts-gull-wings-right",
      gullRightGeo,
      gullWingMat,
      CAP_GULLS,
      4,
      true,
    );
    this.instancedPools.push(this.gullBodiesMesh, this.gullLeftWingsMesh, this.gullRightWingsMesh);
    this.group.add(this.gullBodiesMesh, this.gullLeftWingsMesh, this.gullRightWingsMesh);

    const starGeo = createFacetedStarGeo(4, 0.145, 0.052, 0.04);
    this.ownedGeos.push(starGeo);
    const starMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.ownedMats.push(starMat);
    this.starsMesh = makeInstancedMesh("firsts-stars", starGeo, starMat, CAP_STARS, 5, true);
    this.instancedPools.push(this.starsMesh);
    this.group.add(this.starsMesh);

    const haloTex = createCelebrationHaloTexture();
    this.ownedTextures.push(haloTex);
    const ringGeo = new THREE.PlaneGeometry(1, 1);
    ringGeo.rotateX(-Math.PI / 2);
    this.ownedGeos.push(ringGeo);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: haloTex,
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.ownedMats.push(ringMat);
    this.ringsMesh = makeInstancedMesh("firsts-rings", ringGeo, ringMat, CAP_RINGS, 5, true);
    this.instancedPools.push(this.ringsMesh);
    this.group.add(this.ringsMesh);

    const lanternGeo = createSkyLanternGeo();
    this.ownedGeos.push(lanternGeo);
    const lanternMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.ownedMats.push(lanternMat);
    this.lanternsMesh = makeInstancedMesh("firsts-lanterns", lanternGeo, lanternMat, CAP_LANTERNS, 5, true);
    this.instancedPools.push(this.lanternsMesh);
    this.group.add(this.lanternsMesh);
  }

  /**
   * Queues a brief, deterministic in-world celebration anchored above (x, z) starting at `timeSec`.
   */
  public celebrate(kind: CelebrationKind, x: number, z: number, timeSec: number): void {
    if (this.disposed) return;
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(timeSec)) return;

    const kindIndex = CELEBRATION_KINDS.indexOf(kind);
    if (kindIndex < 0) return;

    // Pick first inactive slot, or recycle the oldest active slot
    let slot = this.celebrations[0]!;
    let chosen = false;
    for (let i = 0; i < this.celebrations.length; i++) {
      const candidate = this.celebrations[i]!;
      if (!candidate.active) {
        slot = candidate;
        chosen = true;
        break;
      }
      if (candidate.startTime < slot.startTime) {
        slot = candidate;
      }
    }
    if (!chosen) {
      // Recycled oldest slot cleanly
    }

    slot.active = true;
    slot.kind = kind;
    slot.x = x;
    slot.z = z;
    slot.startTime = timeSec;
    slot.duration = CELEBRATION_DURATIONS[kind];
    slot.seed = deterministicSeed(kindIndex, x, z, timeSec);
  }

  /**
   * Advances all active celebrations and lasting city ambition honor emblems deterministically.
   */
  private hadHonors = true;
  private hadCelebrations = true;
  private roofCacheState: GameState | null = null;
  private roofCacheCount = -1;
  private roofCache = new Map<string, number | null>();

  private cachedRoofHeight(state: GameState, x: number, z: number): number | null {
    if (this.roofCacheState !== state || this.roofCacheCount !== state.buildings.length) {
      this.roofCacheState = state;
      this.roofCacheCount = state.buildings.length;
      this.roofCache.clear();
    }
    const key = `${Math.round(x * 16)},${Math.round(z * 16)}`;
    if (this.roofCache.has(key)) return this.roofCache.get(key)!;
    const h = findSiteRoofHeight(state, x, z);
    this.roofCache.set(key, h);
    return h;
  }

  public update(
    state: GameState,
    timeSec: number,
    marks: readonly HonorMark[],
    reset: boolean,
  ): void {
    if (this.disposed) return;
    const t = Number.isFinite(timeSec) ? timeSec : 0;

    if (reset) {
      for (let i = 0; i < this.celebrations.length; i++) {
        this.celebrations[i]!.active = false;
      }
      this.roofCache.clear();
      this.hadHonors = true;
      this.hadCelebrations = true;
    }

    let hasCelebrations = false;
    for (let i = 0; i < this.celebrations.length; i++) {
      if (this.celebrations[i]!.active) {
        hasCelebrations = true;
        break;
      }
    }
    const runHonors = marks.length > 0 || this.hadHonors;
    const runCelebrations = hasCelebrations || this.hadCelebrations;
    if (!runHonors && !runCelebrations) return;

    const { hour } = islandTime(state.tick);
    sampleDaylight(hour, this.daylight);
    const night = this.daylight.nightFactor;
    const reducedMotion = prefersReducedMotion();

    if (runHonors) {
      this.updateHonors(state, t, marks, night, reducedMotion);
      this.hadHonors = marks.length > 0;
    }
    if (runCelebrations) {
      this.updateCelebrations(state, t, night, reducedMotion);
      this.hadCelebrations = this.celebrations.some((c) => c.active);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (let i = 0; i < this.celebrations.length; i++) {
      this.celebrations[i]!.active = false;
    }
    for (let i = 0; i < this.instancedPools.length; i++) {
      this.instancedPools[i]!.dispose();
    }
    for (let i = 0; i < this.ownedGeos.length; i++) {
      this.ownedGeos[i]!.dispose();
    }
    for (let i = 0; i < this.ownedMats.length; i++) {
      this.ownedMats[i]!.dispose();
    }
    for (let i = 0; i < this.ownedTextures.length; i++) {
      this.ownedTextures[i]!.dispose();
    }

    this.instancedPools.length = 0;
    this.ownedGeos.length = 0;
    this.ownedMats.length = 0;
    this.ownedTextures.length = 0;
    this.group.clear();
  }

  // ==========================================================================
  // Lasting City Ambition Honors
  // ==========================================================================

  private updateHonors(
    state: GameState,
    timeSec: number,
    marks: readonly HonorMark[],
    night: number,
    reducedMotion: boolean,
  ): void {
    for (const kind of HONOR_KINDS) {
      this.honorRigs[kind].count = 0;
    }

    let haloCount = 0;
    let moteCount = 0;
    const motion = reducedMotion ? 0.15 : 1;
    const nightGlowBoost = 0.68 + night * 0.42;

    for (let i = 0; i < marks.length; i++) {
      const mark = marks[i]!;
      if (!Number.isFinite(mark.x) || !Number.isFinite(mark.z)) continue;
      const rig = this.honorRigs[mark.kind];
      if (!rig || rig.count >= MAX_MARKS_PER_KIND) continue;

      const slotIdx = rig.count++;
      const kindIdx = HONOR_KINDS.indexOf(mark.kind);
      const phase = hash2D(Math.round(mark.x * 8), Math.round(mark.z * 8), 31 + kindIdx * 17) * TAU;

      const roof = this.cachedRoofHeight(state, mark.x, mark.z);
      const baseHeight = HONOR_BASE_HEIGHTS[mark.kind];
      const anchorY = roof !== null ? Math.max(baseHeight, LAND_ELEVATION + roof + 0.78) : baseHeight;

      const bob = Math.sin(timeSec * 1.15 + phase) * 0.055 * motion;
      const centerY = anchorY + bob;

      // Per-kind stately orientation
      let yaw = 0;
      let tiltZ = 0;
      switch (mark.kind) {
        case "garden":
          yaw = Math.sin(timeSec * 0.62 + phase) * 0.28 * motion;
          tiltZ = Math.sin(timeSec * 0.85 + phase) * 0.045 * motion;
          break;
        case "trade":
          yaw = Math.sin(timeSec * 0.44 + phase) * 0.24 * motion;
          tiltZ = Math.cos(timeSec * 0.75 + phase) * 0.035 * motion;
          break;
        case "craft":
          yaw = Math.sin(timeSec * 0.48 + phase) * 0.2 * motion;
          tiltZ = Math.sin(timeSec * 0.68 + phase) * 0.03 * motion;
          break;
        case "study":
          yaw = (timeSec * 0.18 * motion + phase) % TAU;
          break;
        case "island":
          yaw = (timeSec * 0.22 * motion + phase) % TAU;
          break;
      }

      this.dummy.position.set(mark.x, centerY, mark.z);
      this.dummy.rotation.set(0, yaw, tiltZ);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.matA.copy(this.dummy.matrix);

      for (let l = 0; l < rig.layers.length; l++) {
        const layer = rig.layers[l]!;
        if (layer.mode === null) {
          layer.mesh.setMatrixAt(slotIdx, this.matA);
        } else {
          this.subDummy.position.set(0, layer.pivotY, 0);
          this.subDummy.scale.setScalar(1);
          switch (layer.mode) {
            case "sway_ribbons":
              this.subDummy.rotation.set(
                Math.sin(timeSec * 1.55 + phase) * 0.14 * motion,
                0,
                Math.cos(timeSec * 1.15 + phase) * 0.12 * motion,
              );
              break;
            case "spin_compass":
              this.subDummy.rotation.set(0, 0, timeSec * 0.42 * motion + phase);
              break;
            case "spin_wheel":
              this.subDummy.rotation.set(0, 0, -timeSec * 0.36 * motion + phase);
              break;
            case "precess_ring":
              this.subDummy.rotation.set(
                Math.sin(timeSec * 0.31 + phase) * 0.22 * motion,
                timeSec * 0.46 * motion + phase,
                Math.cos(timeSec * 0.27 + phase) * 0.16 * motion,
              );
              break;
            case "orbit_halo":
              this.subDummy.rotation.set(
                Math.sin(timeSec * 0.45 + phase) * 0.09 * motion,
                -timeSec * 0.36 * motion + phase,
                Math.cos(timeSec * 0.38 + phase) * 0.08 * motion,
              );
              break;
          }
          this.subDummy.updateMatrix();
          this.matB.multiplyMatrices(this.matA, this.subDummy.matrix);
          layer.mesh.setMatrixAt(slotIdx, this.matB);
        }
      }

      // Soft horizontal aura halo floating gently beneath the emblem
      if (haloCount < CAP_HONOR_HALOS) {
        const breathe = 1 + Math.sin(timeSec * 1.1 + phase) * 0.07 * motion;
        this.dummy.position.set(mark.x, centerY - 0.34, mark.z);
        this.dummy.rotation.set(0, timeSec * 0.14 * motion + phase, 0);
        this.dummy.scale.setScalar(breathe * (mark.kind === "island" ? 1.2 : 0.96));
        this.dummy.updateMatrix();
        this.honorHalosMesh.setMatrixAt(haloCount, this.dummy.matrix);

        this.tmpColor
          .setHex(HONOR_AURA_COLORS[mark.kind])
          .multiplyScalar(nightGlowBoost * (0.86 + Math.sin(timeSec * 1.1 + phase) * 0.08));
        this.honorHalosMesh.setColorAt(haloCount, this.tmpColor);
        haloCount++;
      }

      // 3 calm orbiting shimmer stars around each active honor
      const moteColors = HONOR_MOTE_COLORS[mark.kind];
      for (let m = 0; m < 3 && moteCount < CAP_HONOR_MOTES; m++) {
        const orbitAngle = timeSec * (0.48 + m * 0.09) * motion + phase + (m * TAU) / 3;
        const r = (mark.kind === "island" ? 0.68 : 0.56) + Math.sin(timeSec * 0.7 + m * 2.1) * 0.05;
        const my = centerY + 0.04 + Math.sin(timeSec * 0.95 + phase + m * 2.09) * 0.24;
        const gentleShimmer = 0.76 + Math.sin(timeSec * 1.35 + phase + m * 1.7) * 0.14;

        this.dummy.position.set(
          mark.x + Math.cos(orbitAngle) * r,
          my,
          mark.z + Math.sin(orbitAngle) * r,
        );
        this.dummy.rotation.set(0, -orbitAngle, timeSec * 0.5 * motion + m);
        this.dummy.scale.setScalar(0.82 + 0.18 * gentleShimmer);
        this.dummy.updateMatrix();
        this.honorMotesMesh.setMatrixAt(moteCount, this.dummy.matrix);

        this.tmpColor
          .setHex(moteColors[m % 2]!)
          .multiplyScalar(gentleShimmer * (0.72 + night * 0.38));
        this.honorMotesMesh.setColorAt(moteCount, this.tmpColor);
        moteCount++;
      }
    }

    // Finalize all honor instanced meshes (hide unused kinds for 0 draw calls)
    for (const kind of HONOR_KINDS) {
      const rig = this.honorRigs[kind];
      for (let l = 0; l < rig.layers.length; l++) {
        const mesh = rig.layers[l]!.mesh;
        mesh.count = rig.count;
        mesh.visible = rig.count > 0;
        if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
      }
    }

    this.finalizePool(this.honorHalosMesh, haloCount, true);
    this.finalizePool(this.honorMotesMesh, moteCount, true);
  }

  // ==========================================================================
  // Brief In-World Milestone Celebrations
  // ==========================================================================

  private updateCelebrations(
    state: GameState,
    timeSec: number,
    night: number,
    reducedMotion: boolean,
  ): void {
    this.petalCount = 0;
    this.ribbonCount = 0;
    this.gullCount = 0;
    this.starCount = 0;
    this.ringCount = 0;
    this.lanternCount = 0;

    // Slight daylight/night balance so opaque petals remain vivid and luminous elements softly warm at dusk
    const opaqueTone = 0.86 + (1 - night) * 0.14;
    const glowBoost = 0.86 + night * 0.28;

    for (let i = 0; i < this.celebrations.length; i++) {
      const slot = this.celebrations[i]!;
      if (!slot.active) continue;

      const age = timeSec - slot.startTime;
      if (age >= slot.duration) {
        slot.active = false;
        continue;
      }
      if (age < 0) continue;

      const roof = this.cachedRoofHeight(state, slot.x, slot.z);
      const baseY = LAND_ELEVATION + (roof !== null ? roof : 1.85);
      const u = age / slot.duration;

      if (reducedMotion) {
        this.renderReducedMotionCelebration(slot, u, baseY, glowBoost);
        continue;
      }

      switch (slot.kind) {
        case "family":
          this.renderFamily(slot, age, u, baseY, opaqueTone, glowBoost);
          break;
        case "chain":
          this.renderChain(slot, age, u, baseY, opaqueTone, glowBoost);
          break;
        case "contract":
          this.renderContract(slot, age, u, baseY, opaqueTone, glowBoost);
          break;
        case "upgrade":
          this.renderUpgrade(slot, age, baseY, opaqueTone, glowBoost);
          break;
        case "light":
          this.renderLight(slot, age, u, baseY, glowBoost);
          break;
        case "sailing":
          this.renderSailing(slot, age, baseY, opaqueTone, glowBoost);
          break;
        case "festival":
          this.renderFestival(slot, age, u, baseY, opaqueTone, glowBoost);
          break;
        case "honor":
          this.renderHonor(slot, age, baseY, opaqueTone, glowBoost);
          break;
      }
    }

    this.finalizePool(this.petalsMesh, this.petalCount, true);
    this.finalizePool(this.ribbonsMesh, this.ribbonCount, true);
    this.finalizePool(this.gullBodiesMesh, this.gullCount, true);
    this.finalizePool(this.gullLeftWingsMesh, this.gullCount, true);
    this.finalizePool(this.gullRightWingsMesh, this.gullCount, true);
    this.finalizePool(this.starsMesh, this.starCount, true);
    this.finalizePool(this.ringsMesh, this.ringCount, true);
    this.finalizePool(this.lanternsMesh, this.lanternCount, true);
  }

  /** Calm, slow-breathing sunlit halo & crown for reduced-motion preference. */
  private renderReducedMotionCelebration(
    slot: CelebrationSlot,
    u: number,
    baseY: number,
    glowBoost: number,
  ): void {
    const env = smoothBell(u, 0.25, 0.35);
    if (env <= 0.005) return;
    const color =
      slot.kind === "sailing"
        ? 0x7fd8cf
        : slot.kind === "family"
          ? 0xffd28a
          : slot.kind === "contract"
            ? 0x7ab4e6
            : 0xffe078;
    this.emitRing(slot.x, baseY + 0.35, slot.z, 2.4 + u * 0.6, 0, color, env * 0.72 * glowBoost);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + slot.seed * 0.01;
      this.emitStar(
        slot.x + Math.cos(a) * 0.95,
        baseY + 0.95,
        slot.z + Math.sin(a) * 0.95,
        0,
        a,
        0,
        0.95 * env,
        color,
        env * 0.85 * glowBoost,
      );
    }
  }

  /**
   * 1. FAMILY: Warm cottage apple-blossom petal double-helix + cozy hearth motes + 2 welcoming gulls.
   */
  private renderFamily(
    slot: CelebrationSlot,
    age: number,
    u: number,
    baseY: number,
    opaqueTone: number,
    glowBoost: number,
  ): void {
    // Soft hearth-amber welcome ring
    const ringEnv = smoothBell(u, 0.16, 0.42);
    if (ringEnv > 0.005) {
      this.emitRing(
        slot.x,
        baseY + 0.18 + u * 0.65,
        slot.z,
        1.7 + smoothstep(0, 0.8, u) * 1.4,
        age * 0.28,
        0xffd486,
        ringEnv * 0.72 * glowBoost,
      );
    }

    // 24 cupped apple-blossom petals drifting up in a warm double helix
    for (let i = 0; i < 24; i++) {
      const delay = (i / 24) * 1.15;
      const localU = (age - delay) / (slot.duration - 1.15);
      const env = smoothBell(localU, 0.16, 0.32);
      if (env <= 0.005) continue;

      const strand = i % 2 === 0 ? 1 : -1;
      const h1 = hash2D(i, 3, slot.seed);
      const h2 = hash2D(i, 11, slot.seed);
      const angle = strand * localU * 4.4 + i * GOLDEN_ANGLE;
      const radius = 0.42 + localU * (1.15 + h1 * 0.65) + Math.sin(localU * 5 + i) * 0.12;
      const y = baseY + 0.15 + localU * (2.55 + h2 * 0.7) - Math.max(0, localU - 0.68) * 0.55;

      this.emitPetal(
        slot.x + Math.cos(angle) * radius,
        y,
        slot.z + Math.sin(angle) * radius,
        localU * 3.8 + h1 * 4,
        angle + localU * 1.7,
        Math.sin(localU * 4.2 + i) * 0.75,
        (0.9 + h2 * 0.55) * env,
        PAL_FAMILY[i % PAL_FAMILY.length]!,
        opaqueTone,
      );
    }

    // 6 soft hearth-glow lanterns lifting gently like warm chimney warmth
    for (let i = 0; i < 6; i++) {
      const delay = i * 0.22;
      const localU = (age - delay) / (slot.duration - 1.2);
      const env = smoothBell(localU, 0.2, 0.34);
      if (env <= 0.005) continue;

      const a = (i / 6) * TAU + localU * 1.1 + slot.seed * 0.01;
      const r = 0.36 + Math.sin(localU * Math.PI) * 0.52;
      this.emitLantern(
        slot.x + Math.cos(a) * r,
        baseY + 0.3 + localU * 2.6,
        slot.z + Math.sin(a) * r,
        a,
        (0.76 + (i % 2) * 0.18) * env,
        i % 2 === 0 ? 0xffd57e : 0xfff0c8,
        env * 0.84 * glowBoost,
      );
    }

    // 2 gentle white doves/gulls banking in a single calm welcoming sweep overhead
    for (let i = 0; i < 2; i++) {
      const localU = (age - i * 0.35) / (slot.duration - 0.55);
      const env = smoothBell(localU, 0.18, 0.26);
      if (env <= 0.005) continue;

      const theta = i * Math.PI + localU * TAU * 0.92 + slot.seed * 0.02;
      const radius = 1.35 + Math.sin(localU * Math.PI) * 0.55;
      const climb = baseY + 1.35 + Math.sin(localU * Math.PI) * 1.1 + localU * 0.55;
      const flap = Math.sin(age * 5.2 + i * 2.4) * 0.42;
      this.emitGull(
        slot.x + Math.cos(theta) * radius,
        climb,
        slot.z + Math.sin(theta) * radius,
        -theta,
        -0.12 + Math.cos(localU * Math.PI) * 0.18,
        0.24,
        flap,
        0.92 * env,
        0xfbf8f0,
        opaqueTone,
      );
    }
  }

  /**
   * 2. CHAIN: Interlocked counter-rotating artisan ribbons + figure-eight golden gear stars.
   */
  private renderChain(
    slot: CelebrationSlot,
    age: number,
    u: number,
    baseY: number,
    opaqueTone: number,
    glowBoost: number,
  ): void {
    const ringEnv = smoothBell(u, 0.14, 0.38);
    if (ringEnv > 0.005) {
      this.emitRing(
        slot.x,
        baseY + 0.3 + u * 0.55,
        slot.z,
        1.8 + smoothstep(0, 0.78, u) * 1.65,
        -age * 0.55,
        0x78d4b8,
        ringEnv * 0.76 * glowBoost,
      );
    }

    // 18 counter-rotating artisan loom ribbons in two braided bands
    for (let i = 0; i < 18; i++) {
      const band = i % 2 === 0 ? 1 : -1;
      const delay = (i % 9) * 0.09;
      const localU = (age - delay) / (slot.duration - 0.85);
      const env = smoothBell(localU, 0.14, 0.3);
      if (env <= 0.005) continue;

      const theta = ((i / 18) * TAU) + band * localU * 3.8;
      const r = 0.55 + Math.sin(localU * Math.PI * 0.85) * (1.25 + (band > 0 ? 0.25 : 0));
      const weaveY = Math.sin(theta * 2 + localU * 4) * 0.28;
      const y = baseY + 0.4 + localU * 2.15 + weaveY;

      this.emitRibbon(
        slot.x + Math.cos(theta) * r,
        y,
        slot.z + Math.sin(theta) * r,
        0.45 * band,
        -theta + Math.PI * 0.5,
        0.35 + localU * 1.4 * band,
        0.92 * env,
        PAL_CHAIN[i % PAL_CHAIN.length]!,
        opaqueTone,
      );
    }

    // 20 golden artisan stars tracing a smooth interlocking lemniscate / gear crown
    for (let i = 0; i < 20; i++) {
      const delay = (i / 20) * 0.9;
      const localU = (age - delay) / (slot.duration - 0.95);
      const env = smoothBell(localU, 0.15, 0.32);
      if (env <= 0.005) continue;

      const p = (i / 20) * TAU + localU * 3.2;
      const r = 0.82 + 0.38 * Math.cos(p * 2) + localU * 0.42;
      const y = baseY + 0.55 + localU * 2.4 + Math.sin(p * 3) * 0.18;
      this.emitStar(
        slot.x + Math.cos(p) * r,
        y,
        slot.z + Math.sin(p) * r,
        0.2,
        -p,
        localU * 2.6,
        (0.82 + 0.25 * (i % 3 === 0 ? 1 : 0)) * env,
        i % 3 === 0 ? 0xffe484 : 0x8ae0c4,
        env * 0.92 * glowBoost,
      );
    }
  }

  /**
   * 3. CONTRACT: 6-way parabolic trade-route golden star fountain + sea-blue compass ribbon wreath.
   */
  private renderContract(
    slot: CelebrationSlot,
    age: number,
    u: number,
    baseY: number,
    opaqueTone: number,
    glowBoost: number,
  ): void {
    const ringEnv = smoothBell(u, 0.14, 0.38);
    if (ringEnv > 0.005) {
      this.emitRing(
        slot.x,
        baseY + 0.25 + u * 0.4,
        slot.z,
        2.0 + smoothstep(0, 0.85, u) * 1.9,
        age * 0.32,
        0xf7ca54,
        ringEnv * 0.8 * glowBoost,
      );
    }

    // 24 golden stars arcing along 6 symmetric parabolic trade-route rays
    const arms = 6;
    for (let i = 0; i < 24; i++) {
      const arm = i % arms;
      const rank = Math.floor(i / arms);
      const delay = rank * 0.24 + arm * 0.04;
      const localU = (age - delay) / (slot.duration - 1.0);
      const env = smoothBell(localU, 0.14, 0.28);
      if (env <= 0.005) continue;

      const angle = (arm / arms) * TAU + slot.seed * 0.01 + localU * 0.32;
      const dist = 0.28 + localU * (2.15 + rank * 0.18);
      // Graceful parabolic arc peaking around localU = 0.45
      const arcY = 2.75 * localU * (1 - 0.62 * localU) * 1.45;

      this.emitStar(
        slot.x + Math.cos(angle) * dist,
        baseY + 0.25 + arcY,
        slot.z + Math.sin(angle) * dist,
        0,
        -angle,
        localU * 3.1,
        (0.95 - rank * 0.08) * env,
        PAL_CONTRACT[i % PAL_CONTRACT.length]!,
        env * 0.94 * glowBoost,
      );
    }

    // 14 Hanseatic blue & gold ribbons unfurling in a calm horizontal compass wreath
    for (let i = 0; i < 14; i++) {
      const delay = (i / 14) * 0.65;
      const localU = (age - delay) / (slot.duration - 0.75);
      const env = smoothBell(localU, 0.16, 0.32);
      if (env <= 0.005) continue;

      const theta = (i / 14) * TAU + localU * 2.1;
      const r = 0.75 + smoothstep(0, 0.65, localU) * 1.25;
      const y = baseY + 0.6 + Math.sin(localU * Math.PI) * 1.05;

      this.emitRibbon(
        slot.x + Math.cos(theta) * r,
        y,
        slot.z + Math.sin(theta) * r,
        Math.PI * 0.32,
        -theta,
        Math.sin(localU * 3.6 + i) * 0.5,
        0.96 * env,
        i % 2 === 0 ? 0x4b8ec4 : 0xf7ca54,
        opaqueTone,
      );
    }
  }

  /**
   * 4. UPGRADE: Ascending double-helix architectural spire ribbons + 3 lifting tier rings + apex star crown.
   */
  private renderUpgrade(
    slot: CelebrationSlot,
    age: number,
    baseY: number,
    opaqueTone: number,
    glowBoost: number,
  ): void {
    // 3 ascending golden tier rings lifting progressively like rising timber-framed stories
    for (let k = 0; k < 3; k++) {
      const delay = k * 0.42;
      const localU = (age - delay) / (slot.duration - 0.95);
      const env = smoothBell(localU, 0.16, 0.36);
      if (env <= 0.005) continue;

      this.emitRing(
        slot.x,
        baseY + 0.15 + localU * (2.5 + k * 0.38),
        slot.z,
        1.55 + (1 - k * 0.16) * 0.95 + localU * 0.65,
        age * (0.35 + k * 0.12),
        k === 1 ? 0xfff0c2 : 0xfae078,
        env * 0.72 * glowBoost,
      );
    }

    // 20 ascending spiral filigree ribbons wrapping cleanly upward around the building
    for (let i = 0; i < 20; i++) {
      const delay = (i / 20) * 0.95;
      const localU = (age - delay) / (slot.duration - 1.0);
      const env = smoothBell(localU, 0.14, 0.3);
      if (env <= 0.005) continue;

      const helix = i % 2 === 0 ? 0 : Math.PI;
      const theta = helix + localU * 5.6 + i * 0.45;
      // Narrows slightly toward an architectural spire peak
      const radius = (1.28 - localU * 0.58) + Math.sin(localU * 4 + i) * 0.08;
      const y = baseY + 0.05 + smoothstep(0, 0.92, localU) * 3.35;

      this.emitRibbon(
        slot.x + Math.cos(theta) * radius,
        y,
        slot.z + Math.sin(theta) * radius,
        0.25,
        -theta,
        0.18 + Math.sin(localU * 4 + i) * 0.25,
        0.95 * env,
        PAL_UPGRADE[i % PAL_UPGRADE.length]!,
        opaqueTone,
      );
    }

    // 20 sunlit stars blossoming into an elevated crown near the spire apex
    for (let i = 0; i < 20; i++) {
      const delay = 0.55 + (i / 20) * 0.75;
      const localU = (age - delay) / (slot.duration - 1.25);
      const env = smoothBell(localU, 0.18, 0.34);
      if (env <= 0.005) continue;

      const a = (i / 20) * TAU + localU * 1.45;
      const spread = 0.3 + smoothstep(0, 0.72, localU) * 1.15;
      const y = baseY + 1.85 + smoothstep(0, 0.85, localU) * 1.65 + (i % 2) * 0.22;

      this.emitStar(
        slot.x + Math.cos(a) * spread,
        y,
        slot.z + Math.sin(a) * spread,
        0,
        -a,
        localU * 2.2,
        (0.85 + (i % 3 === 0 ? 0.28 : 0)) * env,
        i % 2 === 0 ? 0xffe47c : 0xfff7dc,
        env * 0.95 * glowBoost,
      );
    }
  }

  /**
   * 5. LIGHT: Serene rising waves of warm paper sky-lanterns + wide beacon halo + drifting starlight.
   */
  private renderLight(
    slot: CelebrationSlot,
    age: number,
    u: number,
    baseY: number,
    glowBoost: number,
  ): void {
    // Wide serene lighthouse/lantern aura (calm smooth fade, zero flicker)
    const haloEnv = smoothBell(u, 0.2, 0.36);
    if (haloEnv > 0.005) {
      this.emitRing(
        slot.x,
        baseY + 0.32 + u * 0.5,
        slot.z,
        2.1 + smoothstep(0, 0.9, u) * 2.2,
        age * 0.18,
        0xffd27a,
        haloEnv * 0.82 * glowBoost,
      );
    }

    // 14 warm sculpted sky-lanterns drifting skyward on a lazy coastal breeze
    for (let i = 0; i < 14; i++) {
      const delay = (i / 14) * 1.4;
      const localU = (age - delay) / (slot.duration - 1.45);
      const env = smoothBell(localU, 0.18, 0.34);
      if (env <= 0.005) continue;

      const h1 = hash2D(i, 5, slot.seed);
      const h2 = hash2D(i, 13, slot.seed);
      const baseAngle = i * GOLDEN_ANGLE;
      const radial = 0.35 + h1 * 1.15 + localU * 0.55;
      const breezeX = localU * 0.55 + Math.sin(localU * 3.1 + i) * 0.18;
      const breezeZ = localU * 0.25 + Math.cos(localU * 2.7 + i) * 0.16;
      const y = baseY + 0.25 + localU * (3.1 + h2 * 0.95);
      const warmth = 0.86 + Math.sin(age * 1.5 + i * 1.9) * 0.1;

      this.emitLantern(
        slot.x + Math.cos(baseAngle) * radial + breezeX,
        y,
        slot.z + Math.sin(baseAngle) * radial + breezeZ,
        baseAngle + localU * 0.6,
        (0.86 + h2 * 0.34) * env,
        PAL_LIGHT[i % 3]!,
        env * warmth * glowBoost,
      );
    }

    // 16 quiet drifting starlight motes framing the rising lanterns
    for (let i = 0; i < 16; i++) {
      const delay = (i / 16) * 1.1;
      const localU = (age - delay) / (slot.duration - 1.15);
      const env = smoothBell(localU, 0.22, 0.35);
      if (env <= 0.005) continue;

      const a = i * GOLDEN_ANGLE + localU * 0.85;
      const r = 0.6 + hash2D(i, 19, slot.seed) * 1.45;
      const y = baseY + 0.7 + localU * 2.95;
      this.emitStar(
        slot.x + Math.cos(a) * r,
        y,
        slot.z + Math.sin(a) * r,
        0,
        a,
        localU * 1.4,
        0.74 * env,
        PAL_LIGHT[i % PAL_LIGHT.length]!,
        env * 0.85 * glowBoost,
      );
    }
  }

  /**
   * 6. SAILING: Joyful 6-gull flapping spiral escort + turquoise sea-breeze ribbons & halos.
   */
  private renderSailing(
    slot: CelebrationSlot,
    age: number,
    baseY: number,
    opaqueTone: number,
    glowBoost: number,
  ): void {
    // Twin expanding turquoise-and-gold sea halos
    for (let k = 0; k < 2; k++) {
      const localU = (age - k * 0.55) / (slot.duration - 0.6);
      const env = smoothBell(localU, 0.16, 0.38);
      if (env <= 0.005) continue;

      this.emitRing(
        slot.x,
        baseY + 0.12 + k * 0.3 + localU * 0.45,
        slot.z,
        1.9 + smoothstep(0, 0.85, localU) * 2.1,
        age * 0.25 * (k === 0 ? 1 : -1),
        k === 0 ? 0x7fd8cf : 0xf7d26c,
        env * 0.74 * glowBoost,
      );
    }

    // 6 graceful flapping coastal gulls climbing in a joyful wide harbor spiral
    for (let i = 0; i < 6; i++) {
      const delay = i * 0.16;
      const localU = (age - delay) / (slot.duration - 0.9);
      const env = smoothBell(localU, 0.14, 0.24);
      if (env <= 0.005) continue;

      const theta = (i / 6) * TAU + localU * TAU * 1.12 + slot.seed * 0.01;
      const radius = 0.95 + smoothstep(0, 0.82, localU) * 2.05 + (i % 2) * 0.25;
      const climb = baseY + 0.7 + smoothstep(0, 0.95, localU) * 3.15 + Math.sin(localU * Math.PI * 2 + i) * 0.16;
      // Natural wingbeat that glides slightly at apex
      const beatAmp = 0.48 * (1 - 0.35 * smoothstep(0.45, 0.8, localU));
      const flap = Math.sin(age * 5.6 + i * 1.45) * beatAmp;

      this.emitGull(
        slot.x + Math.cos(theta) * radius,
        climb,
        slot.z + Math.sin(theta) * radius,
        -theta,
        -0.18 * (1 - localU),
        0.3,
        flap,
        (0.96 + (i % 2) * 0.12) * env,
        0xfbf8ef,
        opaqueTone,
      );
    }

    // 18 seafoam & maritime-blue wind ribbons streaming in the gulls' wake
    for (let i = 0; i < 18; i++) {
      const delay = (i / 18) * 0.9;
      const localU = (age - delay) / (slot.duration - 0.95);
      const env = smoothBell(localU, 0.16, 0.34);
      if (env <= 0.005) continue;

      const theta = (i / 18) * TAU + localU * 4.2;
      const r = 0.85 + localU * 1.85;
      const y = baseY + 0.55 + localU * 2.75 + Math.sin(theta * 2) * 0.18;

      this.emitRibbon(
        slot.x + Math.cos(theta) * r,
        y,
        slot.z + Math.sin(theta) * r,
        0.35,
        -theta,
        0.4,
        0.88 * env,
        PAL_SAILING[i % PAL_SAILING.length]!,
        opaqueTone,
      );
    }
  }

  /**
   * 7. FESTIVAL: Lush midsummer petal & silk-ribbon dome canopy + swaying floating lantern ring.
   */
  private renderFestival(
    slot: CelebrationSlot,
    age: number,
    u: number,
    baseY: number,
    opaqueTone: number,
    glowBoost: number,
  ): void {
    const ringEnv = smoothBell(u, 0.16, 0.38);
    if (ringEnv > 0.005) {
      this.emitRing(
        slot.x,
        baseY + 0.25 + u * 0.35,
        slot.z,
        2.2 + smoothstep(0, 0.8, u) * 1.9,
        age * 0.22,
        0xfad169,
        ringEnv * 0.74 * glowBoost,
      );
    }

    // 28 vibrant storybook blossom petals rising in a buoyant dome and drifting lazily down
    for (let i = 0; i < 28; i++) {
      const delay = (i / 28) * 1.25;
      const localU = (age - delay) / (slot.duration - 1.25);
      const env = smoothBell(localU, 0.12, 0.3);
      if (env <= 0.005) continue;

      const h1 = hash2D(i, 7, slot.seed);
      const h2 = hash2D(i, 23, slot.seed);
      const angle = i * GOLDEN_ANGLE + localU * 0.9;
      const radius = (0.65 + h1 * 1.95) * (1 - Math.exp(-3.1 * localU));
      // Buoyant fountain dome: rises swiftly, crests smoothly, drifts lazily down
      const lift = (2.8 + h2 * 1.1) * (1 - Math.exp(-3.4 * localU)) - 1.35 * localU * localU;

      this.emitPetal(
        slot.x + Math.cos(angle) * radius + Math.sin(localU * 5 + i) * 0.18,
        baseY + 0.3 + Math.max(-0.2, lift),
        slot.z + Math.sin(angle) * radius + Math.cos(localU * 4.4 + i) * 0.16,
        localU * 4.5 + i,
        angle + localU * 2.1,
        Math.sin(localU * 3.8 + i) * 0.9,
        (0.95 + h2 * 0.5) * env,
        PAL_FESTIVAL[i % PAL_FESTIVAL.length]!,
        opaqueTone,
      );
    }

    // 18 flowing festive silk ribbons arcing outward through the canopy
    for (let i = 0; i < 18; i++) {
      const delay = (i / 18) * 1.0;
      const localU = (age - delay) / (slot.duration - 1.05);
      const env = smoothBell(localU, 0.14, 0.32);
      if (env <= 0.005) continue;

      const h1 = hash2D(i, 15, slot.seed);
      const angle = i * GOLDEN_ANGLE + 0.6 + localU * 1.35;
      const radius = (0.85 + h1 * 1.55) * smoothstep(0, 0.65, localU);
      const y = baseY + 0.55 + Math.sin(localU * Math.PI * 0.92) * (2.25 + h1 * 0.85);

      this.emitRibbon(
        slot.x + Math.cos(angle) * radius,
        y,
        slot.z + Math.sin(angle) * radius,
        localU * 3.1 + i,
        angle,
        Math.cos(localU * 3.2 + i) * 0.6,
        0.92 * env,
        PAL_FESTIVAL[(i + 1) % PAL_FESTIVAL.length]!,
        opaqueTone,
      );
    }

    // 10 warm swaying festival lanterns hovering in a joyful overhead garland ring
    for (let i = 0; i < 10; i++) {
      const delay = i * 0.12;
      const localU = (age - delay) / (slot.duration - 1.05);
      const env = smoothBell(localU, 0.2, 0.32);
      if (env <= 0.005) continue;

      const a = (i / 10) * TAU + localU * 1.15;
      const r = 1.15 + Math.sin(localU * Math.PI) * 0.55;
      const y = baseY + 1.0 + localU * 1.85 + Math.sin(a * 5) * 0.12;

      this.emitLantern(
        slot.x + Math.cos(a) * r,
        y,
        slot.z + Math.sin(a) * r,
        a,
        0.88 * env,
        i % 2 === 0 ? 0xffd169 : 0xffb35c,
        env * 0.9 * glowBoost,
      );
    }
  }

  /**
   * 8. HONOR: Grand sovereign crowning — twin golden halos, rotating 5-point star crown,
   * radial laurel petals, ascending lanterns, and 4 high circling gulls.
   */
  private renderHonor(
    slot: CelebrationSlot,
    age: number,
    baseY: number,
    opaqueTone: number,
    glowBoost: number,
  ): void {
    // Twin sovereign golden & emerald-verdigris halos ascending gracefully
    for (let k = 0; k < 2; k++) {
      const localU = (age - k * 0.45) / (slot.duration - 0.5);
      const env = smoothBell(localU, 0.16, 0.36);
      if (env <= 0.005) continue;

      this.emitRing(
        slot.x,
        baseY + 0.25 + localU * (1.75 + k * 0.7),
        slot.z,
        2.1 + smoothstep(0, 0.85, localU) * (2.3 - k * 0.4),
        age * (k === 0 ? 0.32 : -0.26),
        k === 0 ? 0xffe074 : 0x74d8ba,
        env * 0.84 * glowBoost,
      );
    }

    // 25 faceted golden stars forming a rising, slowly rotating 5-pointed sovereign crown wreath
    for (let i = 0; i < 25; i++) {
      const delay = (i / 25) * 0.75;
      const localU = (age - delay) / (slot.duration - 0.8);
      const env = smoothBell(localU, 0.16, 0.32);
      if (env <= 0.005) continue;

      const a = (i / 25) * TAU + localU * 1.65;
      const crownWave = 0.35 * Math.cos(a * 5);
      const r = 1.05 + crownWave + smoothstep(0, 0.8, localU) * 0.75;
      const y = baseY + 0.8 + smoothstep(0, 0.9, localU) * 2.75 + crownWave * 0.45;

      this.emitStar(
        slot.x + Math.cos(a) * r,
        y,
        slot.z + Math.sin(a) * r,
        0,
        -a,
        localU * 2.4,
        (0.95 + (i % 5 === 0 ? 0.32 : 0)) * env,
        PAL_HONOR[i % PAL_HONOR.length]!,
        env * 0.96 * glowBoost,
      );
    }

    // 22 golden-green laurel petals fanning outward in a peaceful radial blessing
    for (let i = 0; i < 22; i++) {
      const delay = (i / 22) * 0.95;
      const localU = (age - delay) / (slot.duration - 1.0);
      const env = smoothBell(localU, 0.14, 0.32);
      if (env <= 0.005) continue;

      const h1 = hash2D(i, 29, slot.seed);
      const a = i * GOLDEN_ANGLE + localU * 0.8;
      const r = 0.6 + smoothstep(0, 0.85, localU) * (1.85 + h1 * 0.7);
      const y = baseY + 0.45 + Math.sin(localU * Math.PI * 0.88) * (2.45 + h1 * 0.65);

      this.emitPetal(
        slot.x + Math.cos(a) * r,
        y,
        slot.z + Math.sin(a) * r,
        localU * 3.4 + i,
        a,
        Math.sin(localU * 3.5 + i) * 0.65,
        (0.95 + h1 * 0.4) * env,
        PAL_HONOR[i % PAL_HONOR.length]!,
        opaqueTone,
      );
    }

    // 6 warm sky-lanterns ascending calmly up the central axis
    for (let i = 0; i < 6; i++) {
      const delay = i * 0.25;
      const localU = (age - delay) / (slot.duration - 1.4);
      const env = smoothBell(localU, 0.18, 0.32);
      if (env <= 0.005) continue;

      const a = (i / 6) * TAU + localU * 1.4;
      const r = 0.42 + Math.sin(localU * Math.PI) * 0.48;
      this.emitLantern(
        slot.x + Math.cos(a) * r,
        baseY + 0.55 + localU * 3.4,
        slot.z + Math.sin(a) * r,
        a,
        0.92 * env,
        0xffe488,
        env * 0.92 * glowBoost,
      );
    }

    // 4 graceful coastal gulls circling high overhead in a sovereign ring
    for (let i = 0; i < 4; i++) {
      const localU = (age - i * 0.2) / (slot.duration - 0.75);
      const env = smoothBell(localU, 0.16, 0.26);
      if (env <= 0.005) continue;

      const theta = (i / 4) * TAU + localU * TAU * 0.95 + slot.seed * 0.01;
      const radius = 1.65 + smoothstep(0, 0.85, localU) * 1.15;
      const y = baseY + 1.9 + smoothstep(0, 0.9, localU) * 1.85;
      const flap = Math.sin(age * 4.8 + i * 1.57) * 0.4;

      this.emitGull(
        slot.x + Math.cos(theta) * radius,
        y,
        slot.z + Math.sin(theta) * radius,
        -theta,
        -0.12 * (1 - localU),
        0.26,
        flap,
        1.04 * env,
        0xfffcf2,
        opaqueTone,
      );
    }
  }

  // ==========================================================================
  // Zero-Allocation Instanced Emitters
  // ==========================================================================

  private emitPetal(
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    scale: number,
    hexColor: number,
    tone: number,
  ): void {
    if (this.petalCount >= CAP_PETALS || scale <= 0.005) return;
    const idx = this.petalCount++;
    this.dummy.position.set(x, y, z);
    this.dummy.rotation.set(rx, ry, rz);
    this.dummy.scale.setScalar(scale);
    this.dummy.updateMatrix();
    this.petalsMesh.setMatrixAt(idx, this.dummy.matrix);
    this.tmpColor.setHex(hexColor).multiplyScalar(tone);
    this.petalsMesh.setColorAt(idx, this.tmpColor);
  }

  private emitRibbon(
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    scale: number,
    hexColor: number,
    tone: number,
  ): void {
    if (this.ribbonCount >= CAP_RIBBONS || scale <= 0.005) return;
    const idx = this.ribbonCount++;
    this.dummy.position.set(x, y, z);
    this.dummy.rotation.set(rx, ry, rz);
    this.dummy.scale.setScalar(scale);
    this.dummy.updateMatrix();
    this.ribbonsMesh.setMatrixAt(idx, this.dummy.matrix);
    this.tmpColor.setHex(hexColor).multiplyScalar(tone);
    this.ribbonsMesh.setColorAt(idx, this.tmpColor);
  }

  private emitGull(
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    bank: number,
    flapAngle: number,
    scale: number,
    hexColor: number,
    tone: number,
  ): void {
    if (this.gullCount >= CAP_GULLS || scale <= 0.005) return;
    const idx = this.gullCount++;

    this.gullDummy.position.set(x, y, z);
    this.gullDummy.rotation.set(pitch, yaw, bank, "YXZ");
    this.gullDummy.scale.setScalar(scale);
    this.gullDummy.updateMatrix();
    this.matA.copy(this.gullDummy.matrix);

    this.gullBodiesMesh.setMatrixAt(idx, this.matA);

    // Left wing hinged at shoulder
    this.subDummy.position.set(0, 0.01, 0.01);
    this.subDummy.rotation.set(0, 0, flapAngle);
    this.subDummy.scale.setScalar(1);
    this.subDummy.updateMatrix();
    this.matB.multiplyMatrices(this.matA, this.subDummy.matrix);
    this.gullLeftWingsMesh.setMatrixAt(idx, this.matB);

    // Right wing hinged symmetrically at shoulder
    this.subDummy.rotation.set(0, 0, -flapAngle);
    this.subDummy.updateMatrix();
    this.matB.multiplyMatrices(this.matA, this.subDummy.matrix);
    this.gullRightWingsMesh.setMatrixAt(idx, this.matB);

    this.tmpColor.setHex(hexColor).multiplyScalar(tone);
    this.gullBodiesMesh.setColorAt(idx, this.tmpColor);
    this.gullLeftWingsMesh.setColorAt(idx, this.tmpColor);
    this.gullRightWingsMesh.setColorAt(idx, this.tmpColor);
  }

  private emitStar(
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    scale: number,
    hexColor: number,
    intensity: number,
  ): void {
    if (this.starCount >= CAP_STARS || scale <= 0.005 || intensity <= 0.005) return;
    const idx = this.starCount++;
    this.dummy.position.set(x, y, z);
    this.dummy.rotation.set(rx, ry, rz);
    this.dummy.scale.setScalar(scale);
    this.dummy.updateMatrix();
    this.starsMesh.setMatrixAt(idx, this.dummy.matrix);
    this.tmpColor.setHex(hexColor).multiplyScalar(clamp(intensity, 0, 1.3));
    this.starsMesh.setColorAt(idx, this.tmpColor);
  }

  private emitRing(
    x: number,
    y: number,
    z: number,
    diameter: number,
    yaw: number,
    hexColor: number,
    intensity: number,
  ): void {
    if (this.ringCount >= CAP_RINGS || diameter <= 0.01 || intensity <= 0.005) return;
    const idx = this.ringCount++;
    this.dummy.position.set(x, y, z);
    this.dummy.rotation.set(0, yaw, 0);
    this.dummy.scale.setScalar(diameter);
    this.dummy.updateMatrix();
    this.ringsMesh.setMatrixAt(idx, this.dummy.matrix);
    this.tmpColor.setHex(hexColor).multiplyScalar(clamp(intensity, 0, 1.2));
    this.ringsMesh.setColorAt(idx, this.tmpColor);
  }

  private emitLantern(
    x: number,
    y: number,
    z: number,
    yaw: number,
    scale: number,
    hexColor: number,
    intensity: number,
  ): void {
    if (this.lanternCount >= CAP_LANTERNS || scale <= 0.005 || intensity <= 0.005) return;
    const idx = this.lanternCount++;
    this.dummy.position.set(x, y, z);
    this.dummy.rotation.set(0, yaw, 0);
    this.dummy.scale.setScalar(scale);
    this.dummy.updateMatrix();
    this.lanternsMesh.setMatrixAt(idx, this.dummy.matrix);
    this.tmpColor.setHex(hexColor).multiplyScalar(clamp(intensity, 0, 1.3));
    this.lanternsMesh.setColorAt(idx, this.tmpColor);
  }

  private finalizePool(mesh: THREE.InstancedMesh, count: number, hasColor: boolean): void {
    mesh.count = count;
    mesh.visible = count > 0;
    if (count > 0) {
      mesh.instanceMatrix.needsUpdate = true;
      if (hasColor && mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
      }
    }
  }
}
