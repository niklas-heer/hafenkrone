import { TICKS_PER_HOUR, islandTime } from "../engine/calendar.ts";
import { FIRSTS, type First } from "../engine/story.ts";
import { gathering, islandDay, square, type Gathering } from "../engine/islandLife.ts";
import { OUTFITS } from "./neighborLooks.ts";
import { BUILDING_DEFS, TICK_MS } from "../engine/buildings.ts";
import { neighbors, PROJECTS, type Neighbor } from "../engine/neighbors.ts";
import { houseFacing } from "../engine/housing.ts";
import { buildingById, buildingCenter, isLandTile, roadKindOf } from "../engine/pathfinding.ts";
import type { Building, BuildingType, Cart, CitizenTier, Facing, GameState, GridPos } from "../engine/types.ts";
import {
  generateResidentAppearance,
  RESIDENT_RIG,
  type PropKind,
  type ResidentAppearance,
} from "./residentAppearance.ts";

/** Hard upper bound on simultaneous resident agents for steady 60fps on iPad Safari. */
export const MAX_RESIDENTS = 96;

/** Tile walkability costs (0 = strictly blocked: water or any non-road building). */
export const WALK_COST = {
  blocked: 0,
  stone: 2,
  dirt: 4,
  grass: 12,
  sand: 14,
  forest: 16,
} as const;

const EDGE_MARGIN = 0.28;
const MAX_ASTAR_COST = 260;
const PATH_CACHE_LIMIT = 320;
const FESTIVAL_DURATION_TICKS = 140;
const FESTIVAL_DURATION_SEC = 32;
const MAX_STEP_DT = 0.0625;
const MAX_CATCHUP_STEPS = 48;
const CART_SEG_DURATION = 0.25;

// Gentle crowd & cart avoidance parameters (in tile units, 1 tile = 1.0 world unit)
const PED_PERSONAL_RADIUS = 0.38;
const PED_SENSE_RADIUS = 1.05;
const PED_IDLE_SPACING = 0.46;
const PED_MAX_WALK_REPEL = 1.08;
const PED_MAX_IDLE_REPEL = 0.46;
const CART_CORRIDOR_HALF = 0.62;
const CART_LOOK_BEHIND = 0.84;
const CART_MAX_AVOID_SPEED = 1.85;

export type ResidentActivity = "indoors" | "walking" | "pausing" | "dwelling" | "celebrating";
export type ResidentGesture = "none" | "chat" | "browse" | "cheer";
export type DestinationCategory = "home" | "market" | "job" | "civic" | "social" | "festival" | "stroll";

export const SPEAK_SECONDS = 3.4;
/** A piece of news stays on people's lips for six island hours. */
export function streetNews(state: GameState): First | undefined {
  let latest = state.tick - 6 * TICKS_PER_HOUR;
  let event: First | undefined;
  for (const key of FIRSTS) {
    const at = state.story?.firsts[key]?.tick;
    if (at !== undefined && at > latest && at <= state.tick) {
      latest = at;
      event = key;
    }
  }
  return event;
}

export interface Encounter {
  news?: First;
  occasion?: Gathering;
  season: number;
  lantern: boolean;
  first: number;
  second: number;
  elapsed: number;
  place?: BuildingType;
  variant: number;
}

export interface ResidentAgent {
  encounter?: Encounter;
  rendezvous?: boolean;
  slot: number;
  seed: number;
  active: boolean;
  homeHouseId: number;
  /** Album index, only one walker per household plays the named role. */
  neighbor?: number;
  homeTier: CitizenTier;
  appearance: ResidentAppearance;
  activity: ResidentActivity;
  gesture: ResidentGesture;
  destCategory: DestinationCategory;
  destBuildingId: number | null;
  destFaceX: number;
  destFaceZ: number;
  prop: PropKind;

  /** Continuous world position (x = grid X, z = grid Y; tile center at integer coordinates). */
  x: number;
  z: number;
  /** Facing angle in radians (+Z = 0, +X = +PI/2, matching Three.js standard atan2(dx, dz)). */
  yaw: number;
  targetYaw: number;
  /** Current smoothed horizontal walking speed in tiles/sec. */
  speed: number;
  baseSpeed: number;
  /** Slight right-hand lane preference in tiles so opposing walkers pass side by side. */
  laneBias: number;

  /** Tile-level walkable route and index of next waypoint. */
  path: GridPos[];
  pathIndex: number;
  waypointX: number;
  waypointZ: number;
  pathNavVersion: number;

  /** Remaining dwell / pause / indoor timer in simulation seconds. */
  timerSec: number;
  /** Cooldown before another mid-route street pause can trigger. */
  pauseCooldownSec: number;
  /** Continuous gait & idle animation clocks. */
  gaitPhase: number;
  idleTime: number;
  /** Smoothly interpolated head look angles. */
  headYaw: number;
  headPitch: number;
  /** Counts completed errand segments (helpful for pacing homeward trips). */
  errandLegs: number;
  /** Deterministic per-agent PRNG state. */
  rng: number;
}

export interface ResidentPose {
  bobY: number;
  torsoPitch: number;
  torsoRoll: number;
  torsoYaw: number;
  leftLegX: number;
  rightLegX: number;
  leftArmX: number;
  leftArmZ: number;
  rightArmX: number;
  rightArmZ: number;
  headYaw: number;
  headPitch: number;
}

export interface BuildingEntryInfo {
  id: number;
  paused: boolean;
  type: BuildingType;
  tier: CitizenTier;
  residents: number;
  centerX: number;
  centerZ: number;
  /** Walkable perimeter tiles ordered by preference (front/stone/dirt/grass). */
  access: GridPos[];
  /** Facing direction for houses (null for non-houses). */
  facing: Facing | null;
}

export interface TownNavGrid {
  width: number;
  height: number;
  version: number;
  hash: string;
  /** Per-tile walk cost (0 = blocked water/building). */
  cost: Uint8Array;
  buildingsById: Map<number, BuildingEntryInfo>;
  occupiedHouses: BuildingEntryInfo[];
  markets: BuildingEntryInfo[];
  jobs: BuildingEntryInfo[];
  civic: BuildingEntryInfo[];
  social: BuildingEntryInfo[];
  totalHouseResidents: number;
}

const JOB_TYPES = new Set<BuildingType>([
  "woodcutter",
  "fishery",
  "sheep_farm",
  "weaver",
  "grain_farm",
  "windmill",
  "bakery",
  "iron_mine",
  "smithy",
  "orchard",
  "cider_press",
]);

const CIVIC_TYPES = new Set<BuildingType>([
  "chapel",
  "fire_station",
  "healer",
  "guildhall",
  "school",
  "library",
  "observatory",
]);

const MARKET_TYPES = new Set<BuildingType>(["market", "kontor"]);
const SOCIAL_TYPES = new Set<BuildingType>(["tavern", "guildhall", "market", "rose_garden", "linden", "fountain"]);

const BASKET_DESTS = new Set<BuildingType>(["market", "bakery", "orchard", "fishery"]);
const SACK_DESTS = new Set<BuildingType>([
  "kontor",
  "grain_farm",
  "windmill",
  "sheep_farm",
  "weaver",
  "cider_press",
]);
const SATCHEL_DESTS = new Set<BuildingType>([
  "guildhall",
  "school",
  "library",
  "observatory",
  "healer",
  "smithy",
  "woodcutter",
  "iron_mine",
]);

interface TrackedCart {
  id: number;
  simX: number;
  simZ: number;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  speed: number;
  /** Upcoming turn segment (if cart turns within the next tile) so corner pedestrians yield early. */
  hasTurn: boolean;
  turnX: number;
  turnZ: number;
  turnDirX: number;
  turnDirZ: number;
  moveElapsed: number;
  idleSec: number;
  /** Pre-tick segment finish before switching to the latest tick segment. */
  pendingFromX: number;
  pendingFromZ: number;
  pendingToX: number;
  pendingToZ: number;
  pendingDirX: number;
  pendingDirZ: number;
  pendingSpeed: number;
  preTickRemaining: number;
  segDtScale: number;
  hasPending: boolean;
  seen: boolean;
}

interface AgentSteerState {
  vx: number;
  vz: number;
  yieldCartId: number;
  yieldSide: -1 | 0 | 1;
  yieldHoldSec: number;
  yieldAmount: number;
  yieldLookX: number;
  yieldLookZ: number;
  stallSec: number;
  lastWaypointDist: number;
  repickCooldownSec: number;
}

interface CartAvoidanceResult {
  steerX: number;
  steerZ: number;
  speedCap: number;
  threat: number;
}

interface CrowdSteeringResult {
  steerX: number;
  steerZ: number;
  speedCap: number;
}

const CARDINAL_STEPS: readonly GridPos[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

const FACING_DELTAS: readonly GridPos[] = [
  { x: 0, y: 1 }, // 0 south (+z)
  { x: 1, y: 0 }, // 1 east (+x)
  { x: 0, y: -1 }, // 2 north (-z)
  { x: -1, y: 0 }, // 3 west (-x)
];

/** Pure deterministic 32-bit PRNG step (Mulberry32 style) — never touches state.rngState. */
function nextRand(agent: ResidentAgent): number {
  let t = (agent.rng = (agent.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function hashInt(a: number, b: number, c: number): number {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

export function normalizeHour(hour: number): number {
  if (!Number.isFinite(hour)) return 10;
  return ((hour % 24) + 24) % 24;
}

/**
 * Computes the daylight activity curve in [0.18, 1.0]:
 * quiet moonlit nights (~0.18), rising dawn (05:00-08:00), bustling day (08:00-17:00),
 * lively twilight socializing (17:00-21:00) tapering to calm night.
 */
export function dayActivityFactor(hour: number): number {
  const h = normalizeHour(hour);
  if (h >= 8 && h < 17) return 1.0;
  if (h >= 5 && h < 8) {
    const t = (h - 5) / 3;
    return 0.2 + 0.8 * (t * t * (3 - 2 * t));
  }
  if (h >= 17 && h < 21.5) {
    const t = (h - 17) / 4.5;
    return 1.0 - 0.82 * (t * t * (3 - 2 * t));
  }
  return 0.18;
}

/** True during twilight & nighttime hours when townspeople carry handheld glowing lanterns. */
export function isLanternHour(hour: number): boolean {
  const h = normalizeHour(hour);
  return h >= 18.25 || h < 6.25;
}

/**
 * Target number of visible active townspeople derived monotonically from total town
 * residents, time-of-day activity, and active town festivals (strictly bounded by MAX_RESIDENTS).
 */
export function computeTargetCrowdSize(
  totalHouseResidents: number,
  hour: number,
  festivalActive: boolean,
): number {
  if (totalHouseResidents <= 0) return 0;
  const baseDay = Math.min(
    totalHouseResidents,
    Math.min(82, Math.round(2.5 + Math.sqrt(totalHouseResidents) * 4.1)),
  );
  const activity = festivalActive
    ? Math.max(0.85, dayActivityFactor(hour)) * 1.24
    : dayActivityFactor(hour);
  const scaled = Math.round(baseDay * activity);
  const minFloor = festivalActive ? Math.min(totalHouseResidents, 3) : 1;
  return Math.max(minFloor, Math.min(MAX_RESIDENTS, Math.min(totalHouseResidents, scaled)));
}

/** Fast topology signature capturing terrain size, buildings, roads, upgrades, and occupancy. */
function computeNavHash(state: GameState): string {
  let h1 = (2166136261 ^ state.seed ^ (state.mapWidth << 12) ^ state.mapHeight) >>> 0;
  let h2 = 0x811c9dc5 >>> 0;
  let totalResidents = 0;
  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i]!;
    const done = b.buildProgress >= 100 ? 1 : 0;
    const roadBit = b.type === "road" ? (roadKindOf(b) === "stone" ? 3 : 2) : 0;
    const flags =
      (done << 0) |
      ((b.onFire ? 1 : 0) << 1) |
      ((b.paused ? 1 : 0) << 2) |
      ((b.tier & 3) << 3) |
      ((b.facing ?? 4) << 5) |
      (roadBit << 8);
    const v = ((b.id & 0xfff) << 18) ^ ((b.x & 0xff) << 10) ^ ((b.y & 0xff) << 2) ^ flags;
    h1 = Math.imul(h1 ^ v, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ (v + (b.residents << 4)), 2246822519) >>> 0;
    if (b.type === "house" && done && !b.onFire) totalResidents += b.residents;
  }
  return `${state.buildings.length}:${totalResidents}:${h1}:${h2}`;
}

export function isWalkableTile(nav: TownNavGrid, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= nav.width || ty >= nav.height) return false;
  return nav.cost[ty * nav.width + tx]! > 0;
}

/**
 * Clamps a continuous world point inside its walkable tile so it never intrudes into
 * adjacent non-road buildings or water tiles (keeps at least 0.22-tile edge clearance).
 */
export function clampToWalkableCorridor(nav: TownNavGrid, x: number, z: number): { x: number; z: number } {
  const tx = Math.round(x);
  const tz = Math.round(z);
  if (!isWalkableTile(nav, tx, tz)) {
    return { x, z };
  }
  let cx = x;
  let cz = z;
  if (!isWalkableTile(nav, tx + 1, tz)) cx = Math.min(cx, tx + EDGE_MARGIN);
  if (!isWalkableTile(nav, tx - 1, tz)) cx = Math.max(cx, tx - EDGE_MARGIN);
  if (!isWalkableTile(nav, tx, tz + 1)) cz = Math.min(cz, tz + EDGE_MARGIN);
  if (!isWalkableTile(nav, tx, tz - 1)) cz = Math.max(cz, tz - EDGE_MARGIN);

  // Diagonal corner guard: prevent grazing a corner-adjacent blocked building or water tile
  const dx = cx - tx;
  const dz = cz - tz;
  if (Math.abs(dx) > EDGE_MARGIN && Math.abs(dz) > EDGE_MARGIN) {
    const sx = dx > 0 ? 1 : -1;
    const sz = dz > 0 ? 1 : -1;
    if (!isWalkableTile(nav, tx + sx, tz + sz)) {
      if (Math.abs(dx) >= Math.abs(dz)) {
        cz = tz + sz * EDGE_MARGIN;
      } else {
        cx = tx + sx * EDGE_MARGIN;
      }
    }
  }
  return { x: cx, z: cz };
}

/** Returns true if a continuous point lies strictly on walkable land/road away from buildings & water. */
export function isPointOnWalkableSurface(nav: TownNavGrid, x: number, z: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  const tx = Math.round(x);
  const tz = Math.round(z);
  if (!isWalkableTile(nav, tx, tz)) return false;
  const dx = x - tx;
  const dz = z - tz;
  if (dx > EDGE_MARGIN + 0.04 && !isWalkableTile(nav, tx + 1, tz)) return false;
  if (dx < -(EDGE_MARGIN + 0.04) && !isWalkableTile(nav, tx - 1, tz)) return false;
  if (dz > EDGE_MARGIN + 0.04 && !isWalkableTile(nav, tx, tz + 1)) return false;
  if (dz < -(EDGE_MARGIN + 0.04) && !isWalkableTile(nav, tx, tz - 1)) return false;
  return true;
}

/**
 * Moves continuously from `(curX, curZ)` toward `(nextX, nextZ)` while strictly honoring
 * walkable tile boundaries, building/water margins, and diagonal corner guards.
 */
function moveSafely(
  nav: TownNavGrid,
  curX: number,
  curZ: number,
  nextX: number,
  nextZ: number,
): { x: number; z: number } {
  const curTx = Math.round(curX);
  const curTz = Math.round(curZ);

  const tryPoint = (x: number, z: number): { x: number; z: number } | null => {
    const tx = Math.round(x);
    const tz = Math.round(z);
    if (!isWalkableTile(nav, tx, tz)) return null;
    if (tx !== curTx && tz !== curTz) {
      if (!isWalkableTile(nav, tx, curTz) || !isWalkableTile(nav, curTx, tz)) {
        return null;
      }
    }
    const clamped = clampToWalkableCorridor(nav, x, z);
    // When rounding a blocked diagonal, first reach the inside corner.
    // Switching the clamped axis in one step would cut across the corner.
    if (tx === curTx && tz === curTz) {
      if (Math.abs(curX-tx) > EDGE_MARGIN + 1e-6 && clamped.x !== x && Math.abs(clamped.z-tz) > EDGE_MARGIN) {
        clamped.z = tz + Math.sign(clamped.z-tz) * EDGE_MARGIN;
      }
      if (Math.abs(curZ-tz) > EDGE_MARGIN + 1e-6 && clamped.z !== z && Math.abs(clamped.x-tx) > EDGE_MARGIN) {
        clamped.x = tx + Math.sign(clamped.x-tx) * EDGE_MARGIN;
      }
    }
    if (!isPointOnWalkableSurface(nav, clamped.x, clamped.z)) return null;
    return clamped;
  };

  const direct = tryPoint(nextX, nextZ);
  if (direct) return direct;

  const slideX = nextX !== curX ? tryPoint(nextX, curZ) : null;
  const slideZ = nextZ !== curZ ? tryPoint(curX, nextZ) : null;
  if (slideX && slideZ) {
    const dX = Math.hypot(slideX.x - curX, slideX.z - curZ);
    const dZ = Math.hypot(slideZ.x - curX, slideZ.z - curZ);
    return dX >= dZ ? slideX : slideZ;
  }
  if (slideX) return slideX;
  if (slideZ) return slideZ;

  return isWalkableTile(nav, curTx, curTz) ? clampToWalkableCorridor(nav, curX, curZ) : { x: curX, z: curZ };
}

/** Measures walkable lateral clearance available along unit direction `(dirX, dirZ)` up to `maxProbe`. */
function availableLateralRoom(
  nav: TownNavGrid,
  x: number,
  z: number,
  dirX: number,
  dirZ: number,
  maxProbe = 0.56,
): number {
  let best = 0;
  for (let s = 1; s <= 4; s++) {
    const dist = (maxProbe * s) / 4;
    const safe = moveSafely(nav, x, z, x + dirX * dist, z + dirZ * dist);
    const achieved = (safe.x - x) * dirX + (safe.z - z) * dirZ;
    if (achieved > best) best = achieved;
    if (achieved < dist - 0.05) break;
  }
  return best;
}

function inferCartDirection(cart: Cart): { x: number; z: number; valid: boolean } {
  const a = cart.path[cart.pathIndex];
  const b = cart.path[cart.pathIndex + 1];
  if (a && b) {
    const dx = b.x - a.x;
    const dz = b.y - a.y;
    const len = Math.hypot(dx, dz);
    if (len > 1e-4) return { x: dx / len, z: dz / len, valid: true };
  }
  if (cart.pathIndex > 0) {
    const p = cart.path[cart.pathIndex - 1];
    if (p && a) {
      const dx = a.x - p.x;
      const dz = a.y - p.y;
      const len = Math.hypot(dx, dz);
      if (len > 1e-4) return { x: dx / len, z: dz / len, valid: true };
    }
  }
  return { x: 0, z: 1, valid: false };
}

function inferCartUpcomingTurn(
  cart: Cart,
  curDirX: number,
  curDirZ: number,
): { hasTurn: boolean; x: number; z: number; dirX: number; dirZ: number } {
  for (let k = cart.pathIndex + 1; k < Math.min(cart.path.length - 1, cart.pathIndex + 3); k++) {
    const p = cart.path[k]!;
    const q = cart.path[k + 1]!;
    const dx = q.x - p.x;
    const dz = q.y - p.y;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) continue;
    const nx = dx / len;
    const nz = dz / len;
    if (nx * curDirX + nz * curDirZ < 0.7) {
      return { hasTurn: true, x: p.x, z: p.y, dirX: nx, dirZ: nz };
    }
  }
  return { hasTurn: false, x: 0, z: 0, dirX: 0, dirZ: 0 };
}

function collectWalkablePerimeter(
  nav: TownNavGrid,
  b: Building,
  frontFacing: Facing | null,
): GridPos[] {
  const fp = BUILDING_DEFS[b.type].footprint;
  const scored: Array<{ pos: GridPos; score: number }> = [];
  const frontDelta = frontFacing !== null ? FACING_DELTAS[frontFacing]! : null;

  for (let dy = -1; dy <= fp; dy++) {
    for (let dx = -1; dx <= fp; dx++) {
      const inX = dx >= 0 && dx < fp;
      const inY = dy >= 0 && dy < fp;
      if (inX === inY) continue; // orthogonal perimeter only
      const tx = b.x + dx;
      const ty = b.y + dy;
      if (!isWalkableTile(nav, tx, ty)) continue;
      const c = nav.cost[ty * nav.width + tx]!;
      let score = c; // lower is better: stone(2) < dirt(4) < grass(12)
      if (frontDelta) {
        const isFront =
          (frontDelta.x === 1 && dx === fp) ||
          (frontDelta.x === -1 && dx === -1) ||
          (frontDelta.y === 1 && dy === fp) ||
          (frontDelta.y === -1 && dy === -1);
        if (isFront) score -= 3;
      }
      scored.push({ pos: { x: tx, y: ty }, score });
    }
  }

  scored.sort((a, b2) => a.score - b2.score || a.pos.y - b2.pos.y || a.pos.x - b2.pos.x);
  // Keep deterministic unique tiles
  return scored.map((s) => s.pos);
}

/** Builds a walkable navigation grid and categorized town destinations from GameState. */
export function buildTownNavGrid(state: GameState, version: number, hash: string): TownNavGrid {
  const width = state.mapWidth;
  const height = state.mapHeight;
  const cost = new Uint8Array(width * height);

  for (let i = 0; i < state.tiles.length; i++) {
    const tile = state.tiles[i]!;
    if (!isLandTile(tile)) {
      cost[i] = WALK_COST.blocked;
      continue;
    }
    if (tile.buildingId !== null) {
      const b = buildingById(state, tile.buildingId);
      if (b?.type === "road") {
        cost[i] = roadKindOf(b) === "stone" ? WALK_COST.stone : WALK_COST.dirt;
      } else {
        cost[i] = WALK_COST.blocked;
      }
      continue;
    }
    if (tile.terrain === "grass") cost[i] = WALK_COST.grass;
    else if (tile.terrain === "sand") cost[i] = WALK_COST.sand;
    else cost[i] = WALK_COST.forest;
  }

  const nav: TownNavGrid = {
    width,
    height,
    version,
    hash,
    cost,
    buildingsById: new Map(),
    occupiedHouses: [],
    markets: [],
    jobs: [],
    civic: [],
    social: [],
    totalHouseResidents: 0,
  };

  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i]!;
    if (b.type === "road") continue;
    if (b.buildProgress < 100 || b.onFire) continue;
    const facing = b.type === "house" ? houseFacing(state, b) : null;
    const access = collectWalkablePerimeter(nav, b, facing);
    if (access.length === 0) continue;

    const c = buildingCenter(b);
    const info: BuildingEntryInfo = {
      id: b.id,
      paused: !!b.paused,
      type: b.type,
      tier: b.tier,
      residents: b.residents,
      centerX: c.x,
      centerZ: c.y,
      access,
      facing,
    };
    nav.buildingsById.set(b.id, info);

    if (b.type === "house") {
      if (b.residents > 0) {
        nav.occupiedHouses.push(info);
        nav.totalHouseResidents += b.residents;
      }
    } else if (!b.paused) {
      if (MARKET_TYPES.has(b.type)) nav.markets.push(info);
      if (JOB_TYPES.has(b.type)) nav.jobs.push(info);
      if (CIVIC_TYPES.has(b.type)) nav.civic.push(info);
      if (SOCIAL_TYPES.has(b.type)) nav.social.push(info);
    }
  }

  return nav;
}

/** Allocation-free typed-array binary-heap A* on the 4-way walkable grid. */
class GridAStar {
  private capacity = 0;
  private gScore = new Int32Array(0);
  private prev = new Int32Array(0);
  private seen = new Uint32Array(0);
  private goalStamp = new Uint32Array(0);
  private heapNode = new Int32Array(0);
  private heapF = new Int32Array(0);
  private gen = 0;

  private ensure(tileCount: number): number {
    if (tileCount > this.capacity) {
      this.capacity = tileCount;
      this.gScore = new Int32Array(tileCount);
      this.prev = new Int32Array(tileCount);
      this.seen = new Uint32Array(tileCount);
      this.goalStamp = new Uint32Array(tileCount);
      const heapCap = Math.max(256, tileCount * 2);
      this.heapNode = new Int32Array(heapCap);
      this.heapF = new Int32Array(heapCap);
      this.gen = 0;
    }
    if (++this.gen >= 0xffffffff) {
      this.seen.fill(0);
      this.goalStamp.fill(0);
      this.gen = 1;
    }
    return this.gen;
  }

  findPath(
    nav: TownNavGrid,
    starts: readonly GridPos[],
    goals: readonly GridPos[],
    maxCost = MAX_ASTAR_COST,
  ): GridPos[] | null {
    if (starts.length === 0 || goals.length === 0) return null;
    const w = nav.width;
    const h = nav.height;
    const gen = this.ensure(w * h);

    let minGX = w;
    let maxGX = -1;
    let minGY = h;
    let maxGY = -1;
    let validGoals = 0;

    for (let i = 0; i < goals.length; i++) {
      const g = goals[i]!;
      if (!isWalkableTile(nav, g.x, g.y)) continue;
      this.goalStamp[g.y * w + g.x] = gen;
      if (g.x < minGX) minGX = g.x;
      if (g.x > maxGX) maxGX = g.x;
      if (g.y < minGY) minGY = g.y;
      if (g.y > maxGY) maxGY = g.y;
      validGoals++;
    }
    if (validGoals === 0) return null;

    // Admissible Manhattan distance to goal AABB multiplied by minimum step cost (stone=2)
    const heuristic = (x: number, y: number): number => {
      const dx = x < minGX ? minGX - x : x > maxGX ? x - maxGX : 0;
      const dy = y < minGY ? minGY - y : y > maxGY ? y - maxGY : 0;
      return (dx + dy) * WALK_COST.stone;
    };

    let heapSize = 0;
    const heapNode = this.heapNode;
    const heapF = this.heapF;

    const push = (node: number, f: number): void => {
      if (heapSize >= heapNode.length) return;
      let idx = heapSize++;
      while (idx > 0) {
        const parent = (idx - 1) >> 1;
        if (heapF[parent]! <= f) break;
        heapNode[idx] = heapNode[parent]!;
        heapF[idx] = heapF[parent]!;
        idx = parent;
      }
      heapNode[idx] = node;
      heapF[idx] = f;
    };

    let poppedF = 0;
    const pop = (): number => {
      const top = heapNode[0]!;
      poppedF = heapF[0]!;
      heapSize--;
      if (heapSize > 0) {
        const lastNode = heapNode[heapSize]!;
        const lastF = heapF[heapSize]!;
        let idx = 0;
        const half = heapSize >> 1;
        while (idx < half) {
          let child = (idx << 1) + 1;
          const right = child + 1;
          if (right < heapSize && heapF[right]! < heapF[child]!) {
            child = right;
          }
          if (lastF <= heapF[child]!) break;
          heapNode[idx] = heapNode[child]!;
          heapF[idx] = heapF[child]!;
          idx = child;
        }
        heapNode[idx] = lastNode;
        heapF[idx] = lastF;
      }
      return top;
    };

    for (let i = 0; i < starts.length; i++) {
      const s = starts[i]!;
      if (!isWalkableTile(nav, s.x, s.y)) continue;
      const k = s.y * w + s.x;
      if (this.seen[k] === gen && this.gScore[k] === 0) continue;
      this.seen[k] = gen;
      this.gScore[k] = 0;
      this.prev[k] = -1;
      push(k, heuristic(s.x, s.y));
    }

    const costGrid = nav.cost;

    while (heapSize > 0) {
      const cur = pop();
      const curG = this.gScore[cur]!;
      const cx = cur % w;
      const cy = (cur - cx) / w;
      if (poppedF > curG + heuristic(cx, cy)) continue;

      if (this.goalStamp[cur] === gen) {
        const out: GridPos[] = [];
        for (let c = cur; c >= 0; c = this.prev[c]!) {
          out.push({ x: c % w, y: (c - (c % w)) / w });
        }
        out.reverse();
        return out;
      }

      if (curG >= maxCost) continue;

      for (let d = 0; d < 4; d++) {
        const step = CARDINAL_STEPS[d]!;
        const nx = cx + step.x;
        const ny = cy + step.y;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nk = ny * w + nx;
        const tileCost = costGrid[nk]!;
        if (tileCost === WALK_COST.blocked) continue;
        const nextG = curG + tileCost;
        if (nextG > maxCost) continue;
        if (this.seen[nk] === gen && nextG >= this.gScore[nk]!) continue;
        this.seen[nk] = gen;
        this.gScore[nk] = nextG;
        this.prev[nk] = cur;
        push(nk, nextG + heuristic(nx, ny));
      }
    }

    return null;
  }
}

const SHARED_ASTAR = new GridAStar();

/** Finds an optimal 4-way walkable route preferring stone > dirt > open land, avoiding buildings & water. */
export function findWalkableRoute(
  nav: TownNavGrid,
  starts: readonly GridPos[],
  goals: readonly GridPos[],
  maxCost = MAX_ASTAR_COST,
): GridPos[] | null {
  return SHARED_ASTAR.findPath(nav, starts, goals, maxCost);
}

/** Finds nearest walkable tile around (x, z) using expanding ring search (radius <= 6). */
function findNearestWalkableTile(nav: TownNavGrid, x: number, z: number): GridPos | null {
  const cx = Math.round(x);
  const cz = Math.round(z);
  if (isWalkableTile(nav, cx, cz)) return { x: cx, y: cz };
  for (let r = 1; r <= 6; r++) {
    let best: GridPos | null = null;
    let bestCost = 999;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = cx + dx;
        const ty = cz + dy;
        if (!isWalkableTile(nav, tx, ty)) continue;
        const c = nav.cost[ty * nav.width + tx]!;
        if (c < bestCost) {
          bestCost = c;
          best = { x: tx, y: ty };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

function shortestAngleDiff(target: number, current: number): number {
  return Math.atan2(Math.sin(target - current), Math.cos(target - current));
}

function propForErrand(
  destType: BuildingType | null,
  destCategory: DestinationCategory,
  hour: number,
  festivalActive: boolean,
  agent: ResidentAgent,
): PropKind {
  if (isLanternHour(hour)) {
    // Most dusk/night walkers carry a warm glowing lantern (except indoor-bound bare hands)
    if (festivalActive || nextRand(agent) < 0.78) return "lantern";
  }
  if (festivalActive || destCategory === "festival") return "none";
  if (!destType) return "none";
  if (BASKET_DESTS.has(destType)) return nextRand(agent) < 0.72 ? "basket" : "none";
  if (SACK_DESTS.has(destType)) return nextRand(agent) < 0.62 ? "sack" : "none";
  if (SATCHEL_DESTS.has(destType)) return nextRand(agent) < 0.58 ? "satchel" : "none";
  return "none";
}

/**
 * Pure articulated pose solver driven by resident speed, gait phase, idle timer,
 * carried prop, and social/festival gesture. Zero allocations.
 */
export function computeResidentPose(agent: ResidentAgent, out: ResidentPose, trader?: GameState["trader"]): ResidentPose {
  const walkBlend = Math.min(1, agent.speed / Math.max(0.2, agent.baseSpeed * 0.72));
  const idleBlend = 1 - walkBlend;
  const g = agent.gaitPhase;
  const t = agent.idleTime;

  const sinG = Math.sin(g);
  const cosG = Math.cos(g);

  // Grounded stride: drop hips as legs swing apart so the planted sole stays flush on the surface.
  // Keep ankle-length dresses (torsoStyle === 1) at a gentler stride swing so boots peek naturally beneath the hem instead of piercing cloth.
  const strideAmp = (agent.appearance.torsoStyle === 1 ? 0.30 : 0.62) * walkBlend;
  out.leftLegX = sinG * strideAmp;
  out.rightLegX = -sinG * strideAmp;

  const strideDrop = RESIDENT_RIG.hipY * (1 - Math.cos(out.leftLegX)) * 0.9;
  let bobY = -strideDrop;
  let torsoPitch = 0.065 * walkBlend;
  let torsoRoll = sinG * 0.042 * walkBlend + Math.sin(t * 1.35 + agent.slot) * 0.018 * idleBlend;
  let torsoYaw = -sinG * 0.085 * walkBlend;

  // Base counter-swing arms while walking, relaxed gentle breathing while standing
  let leftArmX = -sinG * 0.48 * walkBlend + Math.sin(t * 1.6 + agent.slot) * 0.03 * idleBlend;
  let rightArmX = sinG * 0.48 * walkBlend + Math.cos(t * 1.5 + agent.slot) * 0.03 * idleBlend;
  let leftArmZ = 0.08 + 0.03 * walkBlend;
  let rightArmZ = -0.08 - 0.03 * walkBlend;

  // Carried prop arm poses (blend cleanly with walking & standing)
  if (agent.prop === "lantern") {
    // Right arm held forward-up carrying the warm glowing lantern
    rightArmX = -0.78 + cosG * 0.06 * walkBlend + Math.sin(t * 2.1) * 0.03 * idleBlend;
    rightArmZ = -0.14;
  } else if (agent.prop === "basket") {
    // Right forearm bent slightly forward holding market basket handle
    rightArmX = -0.44 + cosG * 0.08 * walkBlend;
    rightArmZ = -0.22;
  } else if (agent.prop === "sack") {
    // Right arm tucked up steadying cloth bundle against shoulder/chest, slight lean
    rightArmX = -1.08 + cosG * 0.05 * walkBlend;
    rightArmZ = -0.18;
    torsoPitch += 0.055;
  } else if (agent.prop === "satchel") {
    // Right arm carries artisan satchel close to hip with minimal swing
    rightArmX = -0.14 + sinG * 0.14 * walkBlend;
    rightArmZ = -0.15;
  }

  // Idle / social / festival gestures when slowed or paused
  if (idleBlend > 0.15) {
    if (agent.gesture === "cheer") {
      const wave = Math.sin(t * 6.8 + agent.slot * 1.7);
      const hop = Math.max(0, Math.sin(t * 6.8 + agent.slot * 1.7));
      bobY += hop * 0.038 * idleBlend;
      leftArmX = leftArmX * walkBlend + (-2.35 + wave * 0.32) * idleBlend;
      leftArmZ = leftArmZ * walkBlend + (0.42 + wave * 0.14) * idleBlend;
      if (agent.prop === "none") {
        rightArmX = rightArmX * walkBlend + (-2.25 - wave * 0.34) * idleBlend;
        rightArmZ = rightArmZ * walkBlend + (-0.42 - wave * 0.14) * idleBlend;
      }
      torsoPitch -= 0.05 * idleBlend;
    } else if (agent.gesture === "chat") {
      const pair = agent.encounter;
      const speaking = pair && (pair.elapsed < SPEAK_SECONDS ? pair.first : pair.second) === agent.slot;
      const talk = Math.sin(t * 4.4 + agent.slot * 2.1) * (speaking ? 1 : 0.24);
      const nod = Math.sin(t * 2.7 + agent.slot);
      leftArmX = leftArmX * walkBlend + (-0.52 + talk * 0.24) * idleBlend;
      leftArmZ = leftArmZ * walkBlend + (0.18 + Math.abs(talk) * 0.1) * idleBlend;
      if (agent.prop === "none") {
        rightArmX = rightArmX * walkBlend + (-0.42 - talk * 0.2) * idleBlend;
        rightArmZ = rightArmZ * walkBlend - 0.16 * idleBlend;
      }
      if (!speaking) {
        leftArmX *= 0.38;
        leftArmZ *= 0.55;
        if (agent.prop === "none") rightArmX *= 0.38;
      }
      torsoPitch += (0.04 + nod * (speaking ? 0.01 : 0.045)) * idleBlend;
    } else if (agent.gesture === "browse") {
      // Looking over a market stall or workshop porch
      const inspect = Math.sin(t * 2.2 + agent.slot * 1.3);
      leftArmX = leftArmX * walkBlend + (-0.36 + inspect * 0.14) * idleBlend;
      torsoPitch += 0.045 * idleBlend;
    }
  }

  out.bobY = bobY;
  out.torsoPitch = torsoPitch;
  out.torsoRoll = torsoRoll;
  out.torsoYaw = torsoYaw;
  out.leftLegX = out.leftLegX;
  out.rightLegX = out.rightLegX;
  out.leftArmX = leftArmX;
  out.leftArmZ = leftArmZ;
  out.rightArmX = rightArmX;
  out.rightArmZ = rightArmZ;
  out.headYaw = agent.headYaw;
  out.headPitch = agent.headPitch;

  // Wave with the free hand only when the moving ship is in sight. Stagger
  // the greetings by household and ease the arm back into its normal swing.
  if (trader && (trader.phase === "approaching" || trader.phase === "departing") &&
      !agent.encounter && agent.gesture !== "cheer" && agent.slot % 3 !== 2) {
    const dx = trader.x - agent.x, dz = trader.y - agent.z;
    const distanceSq = dx * dx + dz * dz;
    if (distanceSq < 64) {
      const turn = shortestAngleDiff(Math.atan2(dx, dz), agent.yaw);
      const age = trader.phaseTicks * TICK_MS / 1000 - (trader.phase === "approaching" ? 6 : 0) - (agent.slot % 7) * 0.38;
      const weight = Math.max(0, Math.min(1, age * 2, (3.4 - age) * 2, (64 - distanceSq) / 18,
        (1.55 - Math.abs(turn)) * 2));
      out.headYaw += (turn * 0.53 - out.headYaw) * weight;
      out.torsoYaw += turn * 0.22 * weight;
      out.leftArmX += (-2.46 - out.leftArmX) * weight;
      out.leftArmZ += (0.53 + 0.3 * Math.sin(t * 8) - out.leftArmZ) * weight;
    }
  }
  return out;
}

/**
 * Complete deterministic resident town simulation: manages navigation grid,
 * road-preferring A* routes, daily schedules, day/night rhythm, festivals,
 * town growth, smooth turning, natural street pauses, and articulated motion.
 */
export class ResidentSimulation {
  readonly agents: ResidentAgent[] = [];
  private households: Neighbor[] = [];
  private letters?: Neighbor[];

  private dressResident(agent:ResidentAgent) {
    const index=agent.neighbor;
    if(index===undefined) return;
    const appearance=generateResidentAppearance(1492+index*73,agent.homeTier);
    const [coat,hat,hair,skin,style,torso] = OUTFITS[index]!;
    Object.assign(appearance,{garmentColor:coat,hatColor:hat,hairColor:hair,skinColor:skin,hatStyle:style,torsoStyle:torso,hairStyle:index%2===0?1:0});
    agent.appearance=appearance;
  }

  private bindHouseholds() {
    let used=0;
    for(const a of this.agents) {
      if(!a.active) continue;
      const i=this.households.findIndex(n=>n.home===a.homeHouseId);
      const role=i>=0 && !(used & (1<<i)) ? i : undefined;
      if(role!==undefined) used|=1<<role;
      if(a.neighbor===role) continue;
      a.neighbor=role;
      if(role===undefined) a.appearance=generateResidentAppearance(a.seed,a.homeTier);
      else this.dressResident(a);
    }
  }
  nav: TownNavGrid | null = null;

  private readonly astar = new GridAStar();
  private readonly pathCache = new Map<string, GridPos[] | null>();
  private readonly steer: AgentSteerState[] = [];
  private readonly cartTrackers = new Map<number, TrackedCart>();
  private readonly outdoorAgents: ResidentAgent[] = [];
  private readonly activeCarts: TrackedCart[] = [];
  private readonly cartAvoidOut: CartAvoidanceResult = { steerX: 0, steerZ: 0, speedCap: 1, threat: 0 };
  private readonly crowdSteerOut: CrowdSteeringResult = { steerX: 0, steerZ: 0, speedCap: 1 };
  private navVersion = 0;

  private lastTilesRef: GameState["tiles"] | null = null;
  private lastSeed = Number.NaN;
  private lastMapW = 0;
  private lastMapH = 0;
  private lastTick = -1;
  private lastBuildingsLen = -1;
  private outing?: number;
  private occasion?: Gathering;
  private news?: First;
  private lastTimeSec = Number.NaN;
  private lastHour = 10;

  // Festival tracking
  private lastFestivalCount = 0;
  private lastFestivalNoticeId = 0;
  private festivalUntilSec = -1;
  private festivalFocusX: number | null = null;
  private festivalFocusZ: number | null = null;
  private festivalActiveNow = false;

  constructor() {
    for (let i = 0; i < MAX_RESIDENTS; i++) {
      this.agents.push(ResidentSimulation.createBlankAgent(i));
      this.steer.push(this.createBlankSteerState());
    }
  }

  private createBlankSteerState(): AgentSteerState {
    return {
      vx: 0,
      vz: 0,
      yieldCartId: -1,
      yieldSide: 0,
      yieldHoldSec: 0,
      yieldAmount: 0,
      yieldLookX: 0,
      yieldLookZ: 0,
      stallSec: 0,
      lastWaypointDist: Infinity,
      repickCooldownSec: 0,
    };
  }

  private resetSteerState(slot: number, keepVelocity = false): void {
    const st = this.steer[slot]!;
    if (!keepVelocity) {
      st.vx = 0;
      st.vz = 0;
    }
    st.yieldCartId = -1;
    st.yieldSide = 0;
    st.yieldHoldSec = 0;
    st.yieldAmount = 0;
    st.stallSec = 0;
    st.lastWaypointDist = Infinity;
    st.repickCooldownSec = 0;
  }

  get isFestivalActive(): boolean {
    return this.festivalActiveNow;
  }

  get activeVisibleCount(): number {
    let n = 0;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i]!;
      if (a.active && a.activity !== "indoors") n++;
    }
    return n;
  }

  static createBlankAgent(slot: number): ResidentAgent {
    const seed = hashInt(slot + 1, 73, 1492);
    return {
      slot,
      seed,
      active: false,
      homeHouseId: -1,
      homeTier: 1,
      appearance: generateResidentAppearance(seed, 1),
      activity: "indoors",
      gesture: "none",
      destCategory: "home",
      destBuildingId: null,
      destFaceX: 0,
      destFaceZ: 0,
      prop: "none",
      x: 0,
      z: 0,
      yaw: 0,
      targetYaw: 0,
      speed: 0,
      baseSpeed: 0.78,
      laneBias: 0.14,
      path: [],
      pathIndex: 0,
      waypointX: 0,
      waypointZ: 0,
      pathNavVersion: 0,
      timerSec: 0,
      pauseCooldownSec: 8,
      gaitPhase: 0,
      idleTime: 0,
      headYaw: 0,
      headPitch: 0,
      errandLegs: 0,
      rng: seed | 1,
    };
  }

  /**
   * Advances the resident simulation to `(state, timeSec, hour)` deterministically.
   */
  update(state: GameState, timeSec: number, hour: number, plannedHomes?: ReadonlySet<number>): void {
    const safeTime = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
    const normHour = normalizeHour(hour);

    const prevTick = this.lastTick;
    const worldReset =
      this.lastTilesRef !== state.tiles ||
      this.lastSeed !== state.seed ||
      this.lastMapW !== state.mapWidth ||
      this.lastMapH !== state.mapHeight ||
      state.tick < this.lastTick ||
      Number.isNaN(this.lastTimeSec) ||
      safeTime < this.lastTimeSec - 0.05;

    this.lastTilesRef = state.tiles;
    this.lastSeed = state.seed;
    this.lastMapW = state.mapWidth;
    this.lastMapH = state.mapHeight;
    if (worldReset || prevTick !== state.tick) this.news = streetNews(state);
    this.lastTick = state.tick;

    const checkNav =
      worldReset ||
      !this.nav ||
      prevTick !== state.tick ||
      state.buildings.length !== this.lastBuildingsLen ||
      safeTime === this.lastTimeSec;
    this.lastBuildingsLen = state.buildings.length;
    const hash = checkNav ? computeNavHash(state) : this.nav!.hash;
    const navChanged = !this.nav || this.nav.hash !== hash || worldReset;
    if (navChanged || prevTick !== state.tick) {
      const occasion = gathering(islandDay(state.tick), normHour);
      this.occasion = occasion;
      this.outing = occasion ? square(state, occasion)?.id : undefined;
    }
    if (navChanged) {
      this.navVersion = worldReset ? 1 : this.navVersion + 1;
      this.nav = buildTownNavGrid(state, this.navVersion, hash);
      this.pathCache.clear();
    }

    const nav = this.nav!;
    const changedLetters=this.letters!==state.story?.neighbors;
    if(navChanged || changedLetters){
      this.letters=state.story?.neighbors;
      this.households=neighbors(state);
    }
    const wasCelebrating = this.festivalActiveNow;
    this.syncFestivalState(state, safeTime, worldReset);
    // Repainting a paused dusk must not dispatch another group home on every frame.
    if (!navChanged && safeTime === this.lastTimeSec && normHour === this.lastHour &&
        prevTick === state.tick && wasCelebrating === this.festivalActiveNow) return;

    if (worldReset) {
      this.syncCartTrackers(state, nav, safeTime, 0, false, true);
      this.resetAllAgents(state, nav, normHour);
      this.bindHouseholds();
      this.lastTimeSec = safeTime;
      this.lastHour = normHour;
      return;
    }

    // Reconcile town growth, house upgrades, demolition, and newly-blocked tiles
    if (navChanged) {
      this.reconcileTopology(state, nav, normHour);
    }

    // Detect sudden hour jumps (e.g. player or test jumping from day to night)
    const hourJump = Math.abs(shortestAngleDiff((normHour / 24) * Math.PI * 2, (this.lastHour / 24) * Math.PI * 2));
    this.lastHour = normHour;

    const rawDt = Math.max(0, safeTime - this.lastTimeSec);
    this.lastTimeSec = safeTime;

    if (rawDt > 0 || navChanged || hourJump > 0.65) {
      this.syncPopulationBounds(state, nav, normHour, hourJump > 0.65);
    }

    if(navChanged || changedLetters || hourJump>0.65 || state.tick!==prevTick) this.bindHouseholds();
    if (rawDt <= 0) return;

    if (plannedHomes && plannedHomes.size > 0 && !this.festivalActiveNow) {
      let hasExtra = false;
      for (let i = 0; i < this.agents.length; i++) {
        const a = this.agents[i]!;
        if (a.active && a.activity !== "indoors" &&
            (a.encounter || a.neighbor !== undefined || a.activity === "celebrating" || !plannedHomes.has(a.homeHouseId))) {
          hasExtra = true;
          break;
        }
      }
      if (!hasExtra) return;
    }

    // Step in bounded increments so smooth turning, cart avoidance, and corner checks never overshoot
    const effectiveDt = Math.min(rawDt, MAX_STEP_DT * MAX_CATCHUP_STEPS);
    this.syncCartTrackers(state, nav, safeTime, effectiveDt, state.tick > prevTick, false);

    let remaining = effectiveDt;
    while (remaining > 1e-6) {
      const dt = Math.min(MAX_STEP_DT, remaining);
      this.advanceCartTrackers(dt);
      this.stepAgents(nav, dt, normHour, plannedHomes);
      remaining -= dt;
    }
  }

  private syncFestivalState(state: GameState, timeSec: number, worldReset: boolean): void {
    const festCount = state.stats.festivals ?? 0;
    let latestFestNotice: GameState["notices"][number] | undefined;
    for (let i = 0; i < state.notices.length; i++) {
      const n = state.notices[i]!;
      if (n.code === "festival") {
        if (!latestFestNotice || n.id > latestFestNotice.id) {
          latestFestNotice = n;
        }
      }
    }

    const noticeIsRecent =
      latestFestNotice !== undefined &&
      state.tick >= latestFestNotice.tick &&
      state.tick - latestFestNotice.tick <= FESTIVAL_DURATION_TICKS;

    if (worldReset) {
      this.lastFestivalCount = festCount;
      this.lastFestivalNoticeId = latestFestNotice?.id ?? 0;
      if (noticeIsRecent && latestFestNotice) {
        this.festivalUntilSec = timeSec + FESTIVAL_DURATION_SEC;
        this.festivalFocusX = latestFestNotice.focusPos?.x ?? null;
        this.festivalFocusZ = latestFestNotice.focusPos?.y ?? null;
      } else {
        this.festivalUntilSec = -1;
        this.festivalFocusX = null;
        this.festivalFocusZ = null;
      }
    } else {
      const freshNotice = latestFestNotice && latestFestNotice.id > this.lastFestivalNoticeId;
      const freshCount = festCount > this.lastFestivalCount;
      if (freshNotice || freshCount) {
        this.lastFestivalCount = festCount;
        if (latestFestNotice) {
          this.lastFestivalNoticeId = latestFestNotice.id;
          this.festivalFocusX = latestFestNotice.focusPos?.x ?? null;
          this.festivalFocusZ = latestFestNotice.focusPos?.y ?? null;
        }
        this.festivalUntilSec = timeSec + FESTIVAL_DURATION_SEC;
      }
    }

    this.festivalActiveNow = timeSec < this.festivalUntilSec || noticeIsRecent;
  }

  private resetAllAgents(state: GameState, nav: TownNavGrid, hour: number): void {
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i]!;
      a.active = false;
      a.encounter = undefined;
      a.rendezvous = false;
      a.activity = "indoors";
      a.gesture = "none";
      a.destCategory = "home";
      a.destBuildingId = null;
      a.destFaceX = 0;
      a.destFaceZ = 0;
      a.prop = "none";
      a.homeHouseId = -1;
      a.neighbor = undefined;
      a.homeTier = 1;
      a.x = 0;
      a.z = 0;
      a.yaw = 0;
      a.targetYaw = 0;
      a.speed = 0;
      a.path = [];
      a.pathIndex = 0;
      a.waypointX = 0;
      a.waypointZ = 0;
      a.pathNavVersion = 0;
      a.timerSec = 0;
      a.errandLegs = 0;
      a.headYaw = 0;
      a.headPitch = 0;
      this.resetSteerState(i);
    }

    const desired = computeTargetCrowdSize(nav.totalHouseResidents, hour, this.festivalActiveNow);
    if (desired <= 0 || nav.occupiedHouses.length === 0) return;

    const assignedHouses = this.pickHousesForCount(state.seed, nav, desired);
    for (let i = 0; i < assignedHouses.length; i++) {
      const house = assignedHouses[i]!;
      const agent = this.agents[i]!;
      this.initAgentAtHouse(agent, state.seed, house, nav, hour, true);
    }

    this.relaxInitialCrowd(nav);
  }

  /**
   * Deterministically assigns houses proportionally to their resident counts so larger
   * neighborhoods naturally host more townspeople.
   */
  private pickHousesForCount(seed: number, nav: TownNavGrid, count: number): BuildingEntryInfo[] {
    const houses = nav.occupiedHouses;
    if (houses.length === 0 || count <= 0) return [];
    const result: BuildingEntryInfo[] = [];
    // Weighted round-robin proportional to each house's resident count
    const quotas = houses.map((h) => ({ house: h, rem: h.residents }));
    let cursor = hashInt(seed, houses.length, 31) % houses.length;
    while (result.length < count) {
      let pickedAny = false;
      for (let step = 0; step < quotas.length && result.length < count; step++) {
        const entry = quotas[(cursor + step) % quotas.length]!;
        if (entry.rem > 0) {
          result.push(entry.house);
          entry.rem -= 1;
          pickedAny = true;
        }
      }
      if (!pickedAny) break;
      cursor = (cursor + 1) % quotas.length;
    }
    return result;
  }

  private initAgentAtHouse(
    agent: ResidentAgent,
    worldSeed: number,
    house: BuildingEntryInfo,
    nav: TownNavGrid,
    hour: number,
    warmStart: boolean,
  ): void {
    const seed = hashInt(worldSeed, house.id, agent.slot * 17 + 13);
    agent.seed = seed;
    agent.rng = seed | 1;
    agent.active = true;
    agent.homeHouseId = house.id;
    agent.homeTier = house.tier;
    agent.appearance = generateResidentAppearance(seed, house.tier);
    if(agent.neighbor!==undefined && this.households[agent.neighbor]?.home!==house.id) agent.neighbor=undefined;
    this.dressResident(agent);
    agent.baseSpeed = 0.72 + nextRand(agent) * 0.24; // 0.72..0.96 tiles/sec
    agent.laneBias = 0.14 + nextRand(agent) * 0.09;
    agent.gaitPhase = nextRand(agent) * Math.PI * 2;
    agent.idleTime = nextRand(agent) * 10;
    agent.pauseCooldownSec = 4 + nextRand(agent) * 10;
    agent.errandLegs = 0;
    agent.headYaw = 0;
    agent.headPitch = 0;
    this.resetSteerState(agent.slot);

    const startTile = this.pickLeastCrowdedAccessTile(agent, house);
    const startSpot = this.pickDistinctIdleSpot(agent, nav, startTile, house);
    agent.x = startSpot.x;
    agent.z = startSpot.z;
    agent.yaw = Math.atan2(agent.x - house.centerX, agent.z - house.centerZ);
    agent.targetYaw = agent.yaw;
    agent.speed = 0;
    agent.path = [];
    agent.pathIndex = 0;
    agent.pathNavVersion = nav.version;

    // Immediately assign a realistic errand
    this.assignNextErrand(agent, nav, hour, false);

    // On initial load / reset, scatter agents naturally along their routes so the town
    // already feels alive from frame 1 instead of everyone emerging simultaneously.
    if (warmStart && agent.activity === "walking" && agent.path.length > 1) {
      const progress = 0.12 + nextRand(agent) * 0.76;
      const idx = Math.min(agent.path.length - 1, Math.max(1, Math.floor(progress * (agent.path.length - 1))));
      const prev = agent.path[idx - 1]!;
      const cur = agent.path[idx]!;
      const frac = nextRand(agent);
      const segDx = cur.x - prev.x;
      const segDz = cur.y - prev.y;
      const segLen = Math.hypot(segDx, segDz);
      let wx = prev.x + segDx * frac;
      let wz = prev.y + segDz * frac;
      if (segLen > 1e-4) {
        wx += (-segDz / segLen) * agent.laneBias;
        wz += (segDx / segLen) * agent.laneBias;
      }
      const safe = clampToWalkableCorridor(nav, wx, wz);
      agent.x = safe.x;
      agent.z = safe.z;
      agent.pathIndex = idx;
      this.refreshCurrentWaypoint(agent, nav);
      const dx = agent.waypointX - agent.x;
      const dz = agent.waypointZ - agent.z;
      const d = Math.hypot(dx, dz);
      if (d > 1e-4) {
        agent.yaw = Math.atan2(dx, dz);
        agent.targetYaw = agent.yaw;
        const st = this.steer[agent.slot]!;
        st.vx = (dx / d) * agent.baseSpeed;
        st.vz = (dz / d) * agent.baseSpeed;
      }
      agent.speed = agent.baseSpeed;
    }
  }

  private reconcileTopology(state: GameState, nav: TownNavGrid, hour: number): void {
    for (let i = 0; i < this.agents.length; i++) {
      const agent = this.agents[i]!;
      if (!agent.active) continue;

      // A growing household elsewhere needn't interrupt a conversation.
      if (agent.encounter && (!isPointOnWalkableSurface(nav, agent.x, agent.z) ||
          !nav.buildingsById.get(agent.homeHouseId)?.residents ||
          (agent.destBuildingId !== null && !nav.buildingsById.has(agent.destBuildingId)) ||
          (agent.activity === "pausing" && agent.path.some(p => !isWalkableTile(nav, p.x, p.y))))) {
        this.endEncounter(agent.encounter);
      }

      // Verify home house still exists and is occupied
      const home = nav.buildingsById.get(agent.homeHouseId);
      if (!home || home.type !== "house" || home.residents <= 0) {
        if (nav.occupiedHouses.length === 0) {
          agent.active = false;
          agent.activity = "indoors";
          continue;
        }
        const replacement = nav.occupiedHouses[hashInt(state.seed, agent.slot, nav.version) % nav.occupiedHouses.length]!;
        agent.homeHouseId = replacement.id;
        agent.homeTier = replacement.tier;
        agent.appearance = generateResidentAppearance(agent.seed, replacement.tier);
      } else if (home.tier !== agent.homeTier) {
        // House upgraded! Update citizen attire smoothly
        agent.homeTier = home.tier;
        agent.appearance = generateResidentAppearance(agent.seed, home.tier);
        this.dressResident(agent);
      }

      if (agent.activity === "indoors") continue;

      // If a new building or water edit covered this resident's tile, rescue them cleanly
      if (!isPointOnWalkableSurface(nav, agent.x, agent.z)) {
        const safeTile = findNearestWalkableTile(nav, agent.x, agent.z);
        if (safeTile) {
          const safePt = clampToWalkableCorridor(nav, safeTile.x, safeTile.y);
          agent.x = safePt.x;
          agent.z = safePt.z;
          this.resetSteerState(agent.slot);
          this.assignNextErrand(agent, nav, hour, false);
        } else {
          agent.activity = "indoors";
          agent.speed = 0;
          this.resetSteerState(agent.slot);
        }
        continue;
      }

      // If remaining path crosses any newly-blocked tile or destination vanished, replan
      if (agent.activity === "walking" && agent.pathNavVersion !== nav.version) {
        let blocked = false;
        for (let k = Math.max(0, agent.pathIndex - 1); k < agent.path.length; k++) {
          const p = agent.path[k]!;
          if (!isWalkableTile(nav, p.x, p.y)) {
            blocked = true;
            break;
          }
        }
        const destGone = agent.destBuildingId !== null && !nav.buildingsById.has(agent.destBuildingId);
        if (blocked || destGone) {
          this.assignNextErrand(agent, nav, hour, false);
        } else {
          agent.pathNavVersion = nav.version;
        }
      }
    }
  }

  private syncPopulationBounds(
    state: GameState,
    nav: TownNavGrid,
    hour: number,
    immediateHourShift: boolean,
  ): void {
    const desired = computeTargetCrowdSize(nav.totalHouseResidents, hour, this.festivalActiveNow);

    if (desired === 0 || nav.occupiedHouses.length === 0) {
      for (let i = 0; i < this.agents.length; i++) {
        const pair = this.agents[i]!.encounter;
        if (pair) this.endEncounter(pair);
        this.agents[i]!.active = false;
        this.agents[i]!.activity = "indoors";
      }
      return;
    }

    // Residents who are already returning home will go indoors on arrival.
    // Don't recall another group for them on every frame or street edit.
    let outdoorCount = 0;
    let returning = 0;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i]!;
      if (!a.active || a.activity === "indoors") continue;
      outdoorCount++;
      if (a.destCategory === "home") returning++;
    }

    // Grow crowd smoothly if below desired target (town growth, dawn, or festival start!)
    if (outdoorCount < desired) {
      let needed = desired - outdoorCount;
      // First wake indoor residents
      for (let i = 0; i < this.agents.length && needed > 0; i++) {
        const a = this.agents[i]!;
        if (a.active && a.activity === "indoors") {
          const home = nav.buildingsById.get(a.homeHouseId);
          if (home) {
            this.initAgentAtHouse(a, state.seed, home, nav, hour, immediateHourShift);
            needed--;
          }
        }
      }
      // Then activate fresh slots bound to occupied houses
      if (needed > 0) {
        const houses = this.pickHousesForCount(state.seed + nav.version * 13, nav, desired);
        // Give a newly occupied house a walker before duplicating another family.
        for (const n of this.households) {
          if (!n.home || this.agents.some(a => a.active && a.homeHouseId===n.home)) continue;
          const house=nav.buildingsById.get(n.home);
          if(house && !houses.slice(0,needed).includes(house)) houses.unshift(house);
        }
        let houseIdx = 0;
        for (let i = 0; i < this.agents.length && needed > 0; i++) {
          const a = this.agents[i]!;
          if (a.active) continue;
          const house = houses[houseIdx % houses.length]!;
          houseIdx++;
          this.initAgentAtHouse(a, state.seed, house, nav, hour, immediateHourShift);
          needed--;
        }
      }
    } else if (outdoorCount > desired) {
      let excess = outdoorCount - desired - (immediateHourShift ? 0 : returning);
      if (immediateHourShift) {
        // Sudden jump to night: immediately tuck excess residents indoors at home
        for (let i = this.agents.length - 1; i >= 0 && excess > 0; i--) {
          const a = this.agents[i]!;
          if (a.active && a.activity !== "indoors") {
            if (a.encounter) this.endEncounter(a.encounter);
            a.activity = "indoors";
            a.speed = 0;
            excess--;
          }
        }
      } else {
        // Gradual twilight: steer excess outdoor residents to head home gracefully
        for (let i = this.agents.length - 1; i >= 0 && excess > 0; i--) {
          const a = this.agents[i]!;
          if (a.active && a.activity !== "indoors" && a.destCategory !== "home") {
            this.assignNextErrand(a, nav, hour, true);
            excess--;
          }
        }
      }
    }
  }

  private getCachedPath(
    nav: TownNavGrid,
    fromId: number | null,
    starts: readonly GridPos[],
    toId: number | null,
    goals: readonly GridPos[],
  ): GridPos[] | null {
    if (fromId !== null && toId !== null) {
      const key = `${fromId}->${toId}`;
      const hit = this.pathCache.get(key);
      if (hit !== undefined) return hit;
      const found = this.astar.findPath(nav, starts, goals);
      if (this.pathCache.size >= PATH_CACHE_LIMIT) {
        this.pathCache.clear();
      }
      this.pathCache.set(key, found);
      return found;
    }
    return this.astar.findPath(nav, starts, goals);
  }

  private pickFestivalHub(nav: TownNavGrid): BuildingEntryInfo | null {
    const candidates = nav.social.length > 0 ? nav.social : nav.markets;
    if (candidates.length === 0) return null;
    if (this.festivalFocusX !== null && this.festivalFocusZ !== null) {
      let best = candidates[0]!;
      let bestD = Infinity;
      for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i]!;
        const d = Math.hypot(c.centerX - this.festivalFocusX, c.centerZ - this.festivalFocusZ);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      return best;
    }
    // Prefer tavern/guildhall over market if present
    const tavern = candidates.find((b) => b.type === "tavern" || b.type === "guildhall");
    return tavern ?? candidates[0]!;
  }

  private chooseDestination(
    agent: ResidentAgent,
    nav: TownNavGrid,
    hour: number,
    forceHome: boolean,
  ): { target: BuildingEntryInfo | null; category: DestinationCategory; rendezvous?: boolean } {
    const home = nav.buildingsById.get(agent.homeHouseId) ?? nav.occupiedHouses[0] ?? null;

    if (forceHome && home) {
      return { target: home, category: "home" };
    }

    // Festival draws townspeople to the celebration square!
    if (this.festivalActiveNow) {
      const hub = this.pickFestivalHub(nav);
      if (hub && hub.id !== agent.destBuildingId && nextRand(agent) < 0.72) {
        return { target: hub, category: "festival" };
      }
    }

    // Friends who exchanged letters know the same meeting place. They
    // finish their current errand first and use a real path to the door.
    if (!this.festivalActiveNow && agent.neighbor !== undefined && hour >= 16 && hour < 18) {
      const host = agent.neighbor & ~1;
      const note = this.households[host];
      const friend = this.households[host + 1];
      if (note?.opened !== undefined && friend?.opened !== undefined && note.home && friend.home &&
          note.path !== undefined && !agent.rendezvous) {
        const house = nav.buildingsById.get(note.home);
        const place = PROJECTS[host]![note.path];
        let meeting: BuildingEntryInfo | undefined;
        let best = Infinity;
        if (house) for (const b of nav.buildingsById.values()) {
          if (b.type !== place || b.paused || !b.access.length) continue;
          const d = (b.centerX - house.centerX) ** 2 + (b.centerZ - house.centerZ) ** 2;
          if (d < best) { best = d; meeting = b; }
        }
        // A fallback stroll can outlast an errand. Once outside, a
        // neighbor is free to meet even if the last trip had two legs.
        if (meeting && meeting.id !== agent.destBuildingId && (agent.destBuildingId === null || agent.errandLegs < 2))
          return { target: meeting, category: "social", rendezvous: true };
      }
    }

    // After 1-2 errands away from home, head back home with groceries/parcels
    const awayFromHome = agent.destBuildingId !== null && agent.destBuildingId !== home?.id;
    if (awayFromHome && home && (agent.errandLegs >= 2 || nextRand(agent) < 0.56)) {
      return { target: home, category: "home" };
    }

    // When both letters have been read, the two neighbors visit each other.
    const friend=agent.neighbor===undefined?undefined:this.households[agent.neighbor^1];
    if(!awayFromHome && friend?.home && friend.opened!==undefined && agent.neighbor!==undefined &&
       this.households[agent.neighbor]?.opened!==undefined && hour>=7 && hour<20 && nextRand(agent)<.32){
      const target=nav.buildingsById.get(friend.home);
      if(target)return {target,category:"social"};
    }

    if (this.outing && !awayFromHome && !this.festivalActiveNow && nextRand(agent) < (this.occasion === "market" ? 0.58 : 0.36)) {
      const hub = nav.buildingsById.get(this.outing);
      if (hub?.access.length) return { target: hub, category: hub.type === "market" ? "market" : "social" };
    }

    // A personal project gives some daytime errands a specific destination.
    // Use the ordinary path search, including its blocked-route fallback.
    const index=agent.neighbor;
    const path=index===undefined?undefined:this.households[index]?.path;
    if(index!==undefined && path!==undefined && !awayFromHome && hour>=7 && hour<18 && nextRand(agent)<0.55){
      const type=PROJECTS[index]![path];
      let target:BuildingEntryInfo|null=null;
      let distance=Infinity;
      for(const b of nav.buildingsById.values()){
        if(b.type!==type || b.paused || !b.access.length || b.id===agent.destBuildingId)continue;
        const d=Math.hypot(b.centerX-agent.x,b.centerZ-agent.z);
        if(d<distance){target=b;distance=d;}
      }
      if(target) return {target,category:MARKET_TYPES.has(type)?"market":JOB_TYPES.has(type)?"job":"civic"};
    }

    // A few households take their evening walk to the nearest public green.
    // Spread the rest across their usual errands so a path stays passable.
    if (!awayFromHome && hour >= 16 && hour < 20 && nextRand(agent) < 0.38) {
      let park: BuildingEntryInfo | undefined;
      let best = 14 * 14;
      for (const b of nav.social) {
        if (!b.access.length || (b.type !== "rose_garden" && b.type !== "linden" && b.type !== "fountain")) continue;
        const distance = (b.centerX - agent.x) ** 2 + (b.centerZ - agent.z) ** 2;
        if (distance < best) { best = distance; park = b; }
      }
      if (park) return { target: park, category: "social" };
    }

    // Choose category based on island hour
    const roll = nextRand(agent);
    let desiredOrder: DestinationCategory[];
    if (hour >= 5 && hour < 7.5) {
      desiredOrder = roll < 0.5 ? ["job", "market", "civic", "home"] : roll < 0.8 ? ["market", "job", "civic", "home"] : ["civic", "market", "job", "home"];
    } else if (hour >= 7.5 && hour < 12) {
      desiredOrder = roll < 0.4 ? ["market", "job", "civic", "home"] : roll < 0.75 ? ["job", "market", "civic", "home"] : ["civic", "market", "job", "home"];
    } else if (hour >= 12 && hour < 17) {
      desiredOrder = roll < 0.34 ? ["market", "civic", "job", "social"] : roll < 0.62 ? ["civic", "market", "job", "social"] : roll < 0.84 ? ["job", "market", "civic", "social"] : ["social", "market", "civic", "job"];
    } else if (hour >= 17 && hour < 21.5) {
      desiredOrder = roll < 0.48 ? ["social", "civic", "market", "home"] : roll < 0.74 ? ["civic", "social", "market", "home"] : ["market", "social", "home", "civic"];
    } else {
      // Quiet night: tavern/observatory/watch patrol or returning home
      desiredOrder = roll < 0.45 ? ["social", "civic", "market", "home"] : ["civic", "market", "home", "social"];
    }

    for (let i = 0; i < desiredOrder.length; i++) {
      const cat = desiredOrder[i]!;
      let pool: BuildingEntryInfo[];
      if (cat === "market") pool = nav.markets;
      else if (cat === "job") pool = nav.jobs;
      else if (cat === "civic") pool = nav.civic;
      else if (cat === "social") pool = nav.social;
      else pool = nav.occupiedHouses;

      if (pool.length === 0) continue;
      const picked = this.pickWeightedNearby(agent, pool, agent.destBuildingId);
      if (picked) {
        return {
          target: picked,
          category: picked.id === home?.id ? "home" : cat,
        };
      }
    }

    // Neighbor visit fallback
    if (nav.occupiedHouses.length > 1) {
      const neighbor = this.pickWeightedNearby(agent, nav.occupiedHouses, agent.destBuildingId);
      if (neighbor) return { target: neighbor, category: "social" };
    }

    return { target: null, category: "stroll" };
  }

  private pickWeightedNearby(
    agent: ResidentAgent,
    pool: readonly BuildingEntryInfo[],
    excludeId: number | null,
  ): BuildingEntryInfo | null {
    let totalW = 0;
    let firstValid: BuildingEntryInfo | null = null;
    for (let i = 0; i < pool.length; i++) {
      const b = pool[i]!;
      if (b.id === excludeId) continue;
      if (!firstValid) firstValid = b;
      const d = Math.hypot(b.centerX - agent.x, b.centerZ - agent.z);
      totalW += 1 / (1 + d * 0.09);
    }
    if (!firstValid || totalW <= 0) return null;
    let pickRoll = nextRand(agent) * totalW;
    for (let i = 0; i < pool.length; i++) {
      const b = pool[i]!;
      if (b.id === excludeId) continue;
      const d = Math.hypot(b.centerX - agent.x, b.centerZ - agent.z);
      pickRoll -= 1 / (1 + d * 0.09);
      if (pickRoll <= 0) return b;
    }
    return firstValid;
  }

  private syncCartTrackers(
    state: GameState,
    nav: TownNavGrid,
    safeTime: number,
    effectiveDt: number,
    tickAdvanced: boolean,
    worldReset: boolean,
  ): void {
    if (worldReset) {
      this.cartTrackers.clear();
    }
    for (const tr of this.cartTrackers.values()) {
      tr.seen = false;
    }

    const carts = state.carts;
    for (let i = 0; i < carts.length; i++) {
      const cart = carts[i]!;
      let tr = this.cartTrackers.get(cart.id);
      if (!tr) {
        const dir = inferCartDirection(cart);
        const tx = Math.round(cart.x);
        const tz = Math.round(cart.y);
        const cost = isWalkableTile(nav, tx, tz) ? nav.cost[tz * nav.width + tx]! : WALK_COST.dirt;
        const estSpeed = dir.valid
          ? cost <= WALK_COST.stone
            ? 3.2
            : cost <= WALK_COST.dirt
              ? 2.72
              : 1.28
          : 0;
        const turn = inferCartUpcomingTurn(cart, dir.x, dir.z);
        tr = {
          id: cart.id,
          simX: cart.x,
          simZ: cart.y,
          fromX: cart.x,
          fromZ: cart.y,
          toX: cart.x,
          toZ: cart.y,
          x: cart.x,
          z: cart.y,
          dirX: dir.x,
          dirZ: dir.z,
          speed: estSpeed,
          hasTurn: turn.hasTurn,
          turnX: turn.x,
          turnZ: turn.z,
          turnDirX: turn.dirX,
          turnDirZ: turn.dirZ,
          moveElapsed: CART_SEG_DURATION,
          idleSec: 0,
          pendingFromX: cart.x,
          pendingFromZ: cart.y,
          pendingToX: cart.x,
          pendingToZ: cart.y,
          pendingDirX: dir.x,
          pendingDirZ: dir.z,
          pendingSpeed: estSpeed,
          preTickRemaining: 0,
          segDtScale: 1,
          hasPending: false,
          seen: true,
        };
        this.cartTrackers.set(cart.id, tr);
        continue;
      }

      tr.seen = true;
      const simChanged = Math.abs(cart.x - tr.simX) > 1e-4 || Math.abs(cart.y - tr.simZ) > 1e-4;
      const jumpDist = Math.hypot(cart.x - tr.x, cart.y - tr.z);

      if (worldReset || jumpDist > 3.5) {
        const dir = inferCartDirection(cart);
        const turn = inferCartUpcomingTurn(cart, dir.x, dir.z);
        tr.simX = tr.fromX = tr.toX = tr.x = cart.x;
        tr.simZ = tr.fromZ = tr.toZ = tr.z = cart.y;
        tr.dirX = dir.x;
        tr.dirZ = dir.z;
        tr.hasTurn = turn.hasTurn;
        tr.turnX = turn.x;
        tr.turnZ = turn.z;
        tr.turnDirX = turn.dirX;
        tr.turnDirZ = turn.dirZ;
        tr.moveElapsed = CART_SEG_DURATION;
        tr.idleSec = 0;
        tr.hasPending = false;
        tr.preTickRemaining = 0;
        tr.segDtScale = 1;
        continue;
      }

      if (simChanged) {
        const prevSimX = tr.simX;
        const prevSimZ = tr.simZ;
        const dx = cart.x - prevSimX;
        const dz = cart.y - prevSimZ;
        const segLen = Math.hypot(dx, dz);
        const dirX = segLen > 0.002 ? dx / segLen : tr.dirX;
        const dirZ = segLen > 0.002 ? dz / segLen : tr.dirZ;
        const nextSpeed = Math.min(5.0, segLen / CART_SEG_DURATION);
        const turn = inferCartUpcomingTurn(cart, dirX, dirZ);
        tr.hasTurn = turn.hasTurn;
        tr.turnX = turn.x;
        tr.turnZ = turn.z;
        tr.turnDirX = turn.dirX;
        tr.turnDirZ = turn.dirZ;

        tr.simX = cart.x;
        tr.simZ = cart.y;

        if (tickAdvanced && effectiveDt > 1e-6) {
          // Match ThreeIslandRenderer.segmentDelta so visual cart & avoidance stay synchronized
          const segDt = Math.min(effectiveDt, Math.max(0, safeTime - state.tick * CART_SEG_DURATION));
          const preTickDt = Math.max(0, effectiveDt - segDt);

          if (preTickDt > 1e-5 && tr.moveElapsed < CART_SEG_DURATION - 1e-5) {
            // Finish sweeping the previous segment during preTickDt, then start the new one
            tr.pendingFromX = prevSimX;
            tr.pendingFromZ = prevSimZ;
            tr.pendingToX = cart.x;
            tr.pendingToZ = cart.y;
            tr.pendingDirX = dirX;
            tr.pendingDirZ = dirZ;
            tr.pendingSpeed = nextSpeed;
            tr.preTickRemaining = preTickDt;
            tr.hasPending = true;
            tr.segDtScale = 1;
          } else {
            tr.fromX = prevSimX;
            tr.fromZ = prevSimZ;
            tr.toX = cart.x;
            tr.toZ = cart.y;
            tr.dirX = dirX;
            tr.dirZ = dirZ;
            tr.speed = nextSpeed;
            tr.moveElapsed = 0;
            tr.idleSec = 0;
            tr.hasPending = false;
            tr.preTickRemaining = 0;
            tr.segDtScale = segDt / effectiveDt;
          }
        } else {
          tr.fromX = prevSimX;
          tr.fromZ = prevSimZ;
          tr.toX = cart.x;
          tr.toZ = cart.y;
          tr.dirX = dirX;
          tr.dirZ = dirZ;
          tr.speed = nextSpeed;
          tr.moveElapsed = 0;
          tr.idleSec = 0;
          tr.hasPending = false;
          tr.preTickRemaining = 0;
          tr.segDtScale = 1;
        }
      } else {
        tr.segDtScale = 1;
        const dir = inferCartDirection(cart);
        if (dir.valid && tr.speed <= 0.05) {
          tr.dirX = dir.x;
          tr.dirZ = dir.z;
        }
      }
    }

    for (const [id, tr] of this.cartTrackers) {
      if (!tr.seen) this.cartTrackers.delete(id);
    }
  }

  private advanceCartTrackers(dt: number): void {
    this.activeCarts.length = 0;
    for (const tr of this.cartTrackers.values()) {
      if (tr.hasPending) {
        const consumePre = Math.min(dt, tr.preTickRemaining);
        tr.moveElapsed = Math.min(CART_SEG_DURATION, tr.moveElapsed + consumePre);
        const uPre = tr.moveElapsed / CART_SEG_DURATION;
        tr.x = tr.fromX + (tr.toX - tr.fromX) * uPre;
        tr.z = tr.fromZ + (tr.toZ - tr.fromZ) * uPre;
        tr.preTickRemaining -= consumePre;

        if (tr.preTickRemaining <= 1e-6) {
          tr.fromX = tr.pendingFromX;
          tr.fromZ = tr.pendingFromZ;
          tr.toX = tr.pendingToX;
          tr.toZ = tr.pendingToZ;
          tr.dirX = tr.pendingDirX;
          tr.dirZ = tr.pendingDirZ;
          tr.speed = tr.pendingSpeed;
          tr.hasPending = false;
          tr.idleSec = 0;

          const postDt = dt - consumePre;
          tr.moveElapsed = Math.min(CART_SEG_DURATION, Math.max(0, postDt));
          const uPost = tr.moveElapsed / CART_SEG_DURATION;
          tr.x = tr.fromX + (tr.toX - tr.fromX) * uPost;
          tr.z = tr.fromZ + (tr.toZ - tr.fromZ) * uPost;
        }
      } else if (tr.moveElapsed < CART_SEG_DURATION) {
        tr.moveElapsed = Math.min(CART_SEG_DURATION, tr.moveElapsed + dt * tr.segDtScale);
        const u = tr.moveElapsed / CART_SEG_DURATION;
        tr.x = tr.fromX + (tr.toX - tr.fromX) * u;
        tr.z = tr.fromZ + (tr.toZ - tr.fromZ) * u;
        tr.idleSec = 0;
      } else {
        tr.x = tr.toX;
        tr.z = tr.toZ;
        tr.idleSec += dt;
        if (tr.idleSec > 0.35) {
          tr.speed = 0;
        }
      }
      this.activeCarts.push(tr);
    }
  }

  private relaxInitialCrowd(nav: TownNavGrid): void {
    this.outdoorAgents.length = 0;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i]!;
      if (a.active && a.activity !== "indoors") this.outdoorAgents.push(a);
    }
    this.activeCarts.length = 0;
    for (const tr of this.cartTrackers.values()) {
      this.activeCarts.push(tr);
    }
    const n = this.outdoorAgents.length;
    if (n === 0) return;

    for (let iter = 0; iter < 5; iter++) {
      for (let i = 0; i < n; i++) {
        const a = this.outdoorAgents[i]!;
        let pushX = 0;
        let pushZ = 0;

        for (let j = 0; j < n; j++) {
          if (i === j) continue;
          const b = this.outdoorAgents[j]!;
          const dx = a.x - b.x;
          const dz = a.z - b.z;
          if (Math.abs(dx) > PED_PERSONAL_RADIUS || Math.abs(dz) > PED_PERSONAL_RADIUS) continue;
          const dSq = dx * dx + dz * dz;
          if (dSq >= PED_PERSONAL_RADIUS * PED_PERSONAL_RADIUS) continue;
          const d = Math.sqrt(dSq);
          let nx: number;
          let nz: number;
          if (d > 1e-4) {
            nx = dx / d;
            nz = dz / d;
          } else {
            const ang = ((a.slot * 2.39996 + b.slot * 0.7) % (Math.PI * 2));
            nx = Math.cos(ang);
            nz = Math.sin(ang);
          }
          const overlap = (PED_PERSONAL_RADIUS - d) * 0.52;
          pushX += nx * overlap;
          pushZ += nz * overlap;
        }

        // Clear initial cart footprints on frame 1 as well
        for (let cIdx = 0; cIdx < this.activeCarts.length; cIdx++) {
          const c = this.activeCarts[cIdx]!;
          const relX = a.x - c.x;
          const relZ = a.z - c.z;
          const along = relX * c.dirX + relZ * c.dirZ;
          if (along < -CART_LOOK_BEHIND || along > 1.1) continue;
          const rx = -c.dirZ;
          const rz = c.dirX;
          const across = relX * rx + relZ * rz;
          if (Math.abs(across) >= CART_CORRIDOR_HALF) continue;
          const side = across >= 0 ? 1 : -1;
          const shift = (CART_CORRIDOR_HALF - Math.abs(across)) * 0.65;
          pushX += side * rx * shift;
          pushZ += side * rz * shift;
        }

        const mag = Math.hypot(pushX, pushZ);
        if (mag > 1e-4) {
          const step = Math.min(0.14, mag);
          const safe = moveSafely(nav, a.x, a.z, a.x + (pushX / mag) * step, a.z + (pushZ / mag) * step);
          a.x = safe.x;
          a.z = safe.z;
        }
      }
    }
  }

  private pickLeastCrowdedAccessTile(agent: ResidentAgent, building: BuildingEntryInfo): GridPos {
    const access = building.access;
    if (access.length <= 1) return access[0]!;
    let best = access[0]!;
    let bestScore = Infinity;
    for (let i = 0; i < access.length; i++) {
      const tile = access[i]!;
      let occ = 0;
      for (let j = 0; j < this.agents.length; j++) {
        const other = this.agents[j]!;
        if (other === agent || !other.active || other.activity === "indoors") continue;
        if (Math.round(other.x) === tile.x && Math.round(other.z) === tile.y) occ++;
      }
      const tie = (hashInt(agent.seed, building.id, i) % 1000) * 0.0005;
      const score = occ * 2.0 + i * 0.15 + tie;
      if (score < bestScore) {
        bestScore = score;
        best = tile;
      }
    }
    return best;
  }

  private pickBuildingGoals(agent: ResidentAgent, nav: TownNavGrid, target: BuildingEntryInfo): GridPos[] {
    const access = target.access;
    if (access.length <= 1) return access;

    // Count how many active residents already dwell on or head toward each perimeter tile
    const scored: Array<{ pos: GridPos; score: number; occ: number }> = [];
    for (let k = 0; k < access.length; k++) {
      const tile = access[k]!;
      let occ = 0;
      for (let i = 0; i < this.agents.length; i++) {
        const other = this.agents[i]!;
        if (other === agent || !other.active || other.activity === "indoors") continue;
        if (other.activity === "walking" && other.path.length > 0) {
          const last = other.path[other.path.length - 1]!;
          if (last.x === tile.x && last.y === tile.y) occ++;
        } else if (other.destBuildingId === target.id) {
          if (Math.round(other.x) === tile.x && Math.round(other.z) === tile.y) occ++;
        }
      }
      const c = nav.cost[tile.y * nav.width + tile.x]!;
      const roadPen = c <= WALK_COST.dirt ? 0 : 1.5;
      const distPen = Math.hypot(tile.x - agent.x, tile.y - agent.z) * 0.07;
      const tie = (hashInt(agent.seed, target.id, k + agent.errandLegs * 17) % 1000) * 0.0008;
      scored.push({ pos: tile, score: occ * 1.9 + roadPen + distPen + tie, occ });
    }
    scored.sort((a, b) => a.score - b.score);

    const limit = Math.min(3, scored.length);
    const out: GridPos[] = [];
    for (let i = 0; i < limit; i++) out.push(scored[i]!.pos);
    return out;
  }

  private isTileOccupiedForDestination(agent: ResidentAgent, tile: GridPos, targetId: number): boolean {
    for (let i = 0; i < this.agents.length; i++) {
      const other = this.agents[i]!;
      if (other === agent || !other.active || other.activity === "indoors") continue;
      if (other.activity === "walking" && other.path.length > 0) {
        const last = other.path[other.path.length - 1]!;
        if (last.x === tile.x && last.y === tile.y) return true;
      } else if (other.destBuildingId === targetId) {
        if (Math.round(other.x) === tile.x && Math.round(other.z) === tile.y) return true;
      }
    }
    return false;
  }

  /**
   * Picks a distinct, walkable sub-tile spot around `tile` (preferring building-side stall curbs
   * away from road centerlines and at least `PED_IDLE_SPACING` from other residents).
   */
  private pickDistinctIdleSpot(
    agent: ResidentAgent,
    nav: TownNavGrid,
    tile: GridPos,
    building: BuildingEntryInfo | null,
  ): { x: number; z: number } {
    const tx = tile.x;
    const tz = tile.y;
    const isRoad = isWalkableTile(nav, tx, tz) && nav.cost[tz * nav.width + tx]! <= WALK_COST.dirt;

    // Direction toward the destination building face (keeps market browsers off the cart centerline!)
    let towardX = 0;
    let towardZ = -1;
    if (building) {
      const bx = building.centerX - tx;
      const bz = building.centerZ - tz;
      if (Math.abs(bx) >= Math.abs(bz)) {
        towardX = bx >= 0 ? 1 : -1;
        towardZ = 0;
      } else {
        towardX = 0;
        towardZ = bz >= 0 ? 1 : -1;
      }
    }
    const tanX = -towardZ;
    const tanZ = towardX;

    let bestX = tx;
    let bestZ = tz;
    let bestScore = -Infinity;

    const evalCandidate = (rawX: number, rawZ: number, curbBonus: number, idx: number): void => {
      const safe = moveSafely(nav, tx, tz, rawX, rawZ);
      if (!isPointOnWalkableSurface(nav, safe.x, safe.z)) return;

      let minOtherDist = 1.6;
      for (let i = 0; i < this.agents.length; i++) {
        const other = this.agents[i]!;
        if (other === agent || !other.active || other.activity === "indoors") continue;
        // Consider both stationary residents and walkers already claiming a final spot nearby
        const ox =
          other.activity === "walking" && other.path.length > 0 && other.pathIndex >= other.path.length - 1
            ? other.waypointX
            : other.x;
        const oz =
          other.activity === "walking" && other.path.length > 0 && other.pathIndex >= other.path.length - 1
            ? other.waypointZ
            : other.z;
        const dx = safe.x - ox;
        const dz = safe.z - oz;
        if (Math.abs(dx) > 1.3 || Math.abs(dz) > 1.3) continue;
        const d = Math.hypot(dx, dz);
        if (d < minOtherDist) minOtherDist = d;
      }

      // Discourage settling directly on top of a cart centerline
      let cartPen = 0;
      for (const c of this.cartTrackers.values()) {
        const d = Math.hypot(safe.x - c.x, safe.z - c.z);
        if (d < 0.85) cartPen += (0.85 - d) * 2.0;
      }

      // On roads, gently favor standing near the curb rather than dead-center
      let centerPen = 0;
      if (isRoad) {
        const offCenter = Math.abs((safe.x - tx) * towardX + (safe.z - tz) * towardZ);
        if (offCenter < 0.14) centerPen = 0.28;
      }

      const tie = (hashInt(agent.seed, agent.errandLegs + 1, idx * 31 + tx * 7 + tz * 13) % 1000) * 0.0001;
      const clearanceScore = Math.min(minOtherDist, PED_IDLE_SPACING + 0.08) * 6.5;
      const score = clearanceScore + curbBonus - cartPen - centerPen + tie;
      if (score > bestScore) {
        bestScore = score;
        bestX = safe.x;
        bestZ = safe.z;
      }
    };

    // Primary spots along building-facing curb
    const primaryTan = [-0.34, -0.14, 0.14, 0.34];
    for (let i = 0; i < primaryTan.length; i++) {
      const tOff = primaryTan[i]!;
      evalCandidate(tx + towardX * 0.25 + tanX * tOff, tz + towardZ * 0.25 + tanZ * tOff, 0.36, i);
    }

    // Secondary spots along opposite curb & tile flanks
    const secondaryTan = [-0.28, 0, 0.28];
    for (let i = 0; i < secondaryTan.length; i++) {
      const tOff = secondaryTan[i]!;
      evalCandidate(tx - towardX * 0.24 + tanX * tOff, tz - towardZ * 0.24 + tanZ * tOff, 0.08, 10 + i);
    }
    evalCandidate(tx + tanX * 0.36, tz + tanZ * 0.36, 0.12, 20);
    evalCandidate(tx - tanX * 0.36, tz - tanZ * 0.36, 0.12, 21);

    // If this perimeter tile is already crowded, also offer walkable neighbor perimeter tiles of the same building
    if (building && building.access.length > 1 && bestScore < PED_IDLE_SPACING * 6.0) {
      for (let i = 0; i < building.access.length; i++) {
        const nb = building.access[i]!;
        const manhattan = Math.abs(nb.x - tx) + Math.abs(nb.y - tz);
        if (manhattan !== 1) continue;
        evalCandidate(nb.x + towardX * 0.24, nb.y + towardZ * 0.24, 0.18, 30 + i * 2);
        evalCandidate(nb.x - towardX * 0.22, nb.y - towardZ * 0.22, 0.04, 31 + i * 2);
      }
    }

    return clampToWalkableCorridor(nav, bestX, bestZ);
  }

  private isSpotCrowded(agent: ResidentAgent, x: number, z: number, minDist: number): boolean {
    const minSq = minDist * minDist;
    for (let i = 0; i < this.outdoorAgents.length; i++) {
      const other = this.outdoorAgents[i]!;
      if (other === agent) continue;
      const dx = other.x - x;
      const dz = other.z - z;
      if (dx * dx + dz * dz < minSq) return true;
    }
    return false;
  }

  private isNearAnyCart(x: number, z: number, radius: number): boolean {
    const rSq = radius * radius;
    for (let i = 0; i < this.activeCarts.length; i++) {
      const c = this.activeCarts[i]!;
      const dx = c.x - x;
      const dz = c.z - z;
      if (dx * dx + dz * dz <= rSq) return true;
    }
    return false;
  }

  private countNearbyResidents(me: ResidentAgent, radius: number): number {
    const rSq = radius * radius;
    let count = 0;
    for (let i = 0; i < this.outdoorAgents.length; i++) {
      const other = this.outdoorAgents[i]!;
      if (other === me) continue;
      const dx = other.x - me.x;
      const dz = other.z - me.z;
      if (dx * dx + dz * dz <= rSq) count++;
    }
    return count;
  }

  private assignNextErrand(
    agent: ResidentAgent,
    nav: TownNavGrid,
    hour: number,
    forceHome: boolean,
  ): void {
    if (agent.encounter) this.endEncounter(agent.encounter);
    const startTile = findNearestWalkableTile(nav, agent.x, agent.z);
    if (!startTile) {
      agent.activity = "indoors";
      agent.speed = 0;
      this.resetSteerState(agent.slot);
      return;
    }

    const { target, category, rendezvous } = this.chooseDestination(agent, nav, hour, forceHome);
    agent.rendezvous = false;
    let path: GridPos[] | null = null;

    if (target) {
      const curBuilding = agent.destBuildingId !== null ? nav.buildingsById.get(agent.destBuildingId) : undefined;
      const canUseBuildingCache =
        curBuilding !== undefined &&
        Math.hypot(agent.x - curBuilding.centerX, agent.z - curBuilding.centerZ) < 3.5;

      if (rendezvous && target.access[0]) {
        path = this.astar.findPath(nav, [startTile], [target.access[0]]);
        agent.rendezvous = !!path && path.length > 1;
      }
      if (!path && canUseBuildingCache) {
        const cached = this.getCachedPath(nav, curBuilding.id, [startTile], target.id, target.access);
        if (
          cached &&
          cached.length > 0 &&
          Math.abs(cached[0]!.x - startTile.x) + Math.abs(cached[0]!.y - startTile.y) <= 2
        ) {
          const lastTile = cached[cached.length - 1]!;
          if (target.access.length <= 1 || !this.isTileOccupiedForDestination(agent, lastTile, target.id)) {
            path = cached;
          }
        }
      }
      if (!path) {
        const preferredGoals = this.pickBuildingGoals(agent, nav, target);
        path = this.astar.findPath(nav, [startTile], preferredGoals);
        if (!path && preferredGoals !== target.access) {
          path = this.astar.findPath(nav, [startTile], target.access);
        }
      }
    }

    // Fallback: local walkable road/neighborhood stroll when isolated
    if (!path || path.length < 2) {
      const strollGoal = this.pickLocalStrollTile(agent, nav, startTile);
      if (strollGoal) {
        path = this.astar.findPath(nav, [startTile], [strollGoal], 80);
      }
      if (!path || path.length < 2) {
        // Stay peacefully dwelling at current walkable spot
        agent.activity = this.festivalActiveNow ? "celebrating" : "dwelling";
        agent.gesture = this.festivalActiveNow ? "cheer" : "browse";
        agent.timerSec = 3 + nextRand(agent) * 4;
        agent.path = [];
        agent.pathIndex = 0;
        agent.speed = 0;
        return;
      }
      agent.destCategory = "stroll";
      agent.destBuildingId = null;
      agent.destFaceX = strollGoal!.x;
      agent.destFaceZ = strollGoal!.y;
      agent.prop = isLanternHour(hour) ? "lantern" : "none";
    } else {
      const prevDestType =
        agent.destBuildingId !== null ? nav.buildingsById.get(agent.destBuildingId)?.type ?? null : null;
      agent.destCategory = category;
      agent.destBuildingId = target!.id;
      agent.destFaceX = target!.centerX;
      agent.destFaceZ = target!.centerZ;
      agent.errandLegs = category === "home" ? 0 : agent.errandLegs + 1;

      // Returning home from market/bakery carries groceries; going to work/guild carries satchel/sack
      const propSourceType = category === "home" ? prevDestType : target!.type;
      agent.prop = this.occasion === "market" && target!.id === this.outing && nextRand(agent) < .75
        ? "basket" : propForErrand(propSourceType, category, hour, this.festivalActiveNow, agent);
    }

    agent.path = path;
    agent.pathIndex = 1;
    agent.pathNavVersion = nav.version;
    agent.activity = "walking";
    agent.gesture = "none";
    this.resetSteerState(agent.slot, true);
    this.refreshCurrentWaypoint(agent, nav);
  }

  private pickLocalStrollTile(agent: ResidentAgent, nav: TownNavGrid, origin: GridPos): GridPos | null {
    let best: GridPos | null = null;
    let bestScore = -1;
    for (let attempt = 0; attempt < 12; attempt++) {
      const dx = Math.round((nextRand(agent) * 2 - 1) * 5);
      const dy = Math.round((nextRand(agent) * 2 - 1) * 5);
      if (Math.abs(dx) + Math.abs(dy) < 2) continue;
      const tx = origin.x + dx;
      const ty = origin.y + dy;
      if (!isWalkableTile(nav, tx, ty)) continue;
      const c = nav.cost[ty * nav.width + tx]!;
      const roadBonus = c <= WALK_COST.dirt ? 10 : 1;
      const score = roadBonus + nextRand(agent) * 3;
      if (score > bestScore) {
        bestScore = score;
        best = { x: tx, y: ty };
      }
    }
    return best;
  }

  private refreshCurrentWaypoint(agent: ResidentAgent, nav: TownNavGrid): void {
    const idx = Math.min(agent.pathIndex, agent.path.length - 1);
    const targetTile = agent.path[idx]!;
    const prevTile = agent.path[Math.max(0, idx - 1)]!;
    const dx = targetTile.x - prevTile.x;
    const dz = targetTile.y - prevTile.y;

    if (idx === agent.path.length - 1) {
      const destBuilding =
        agent.destBuildingId !== null ? nav.buildingsById.get(agent.destBuildingId) ?? null : null;
      const spot = this.pickDistinctIdleSpot(agent, nav, targetTile, destBuilding);
      agent.waypointX = spot.x;
      agent.waypointZ = spot.z;
      return;
    }

    let wx = targetTile.x;
    let wz = targetTile.y;
    if (dx !== 0 || dz !== 0) {
      // Right-hand side lane offset perpendicular to travel direction so oncoming walkers pass cleanly
      const len = Math.hypot(dx, dz);
      const rx = -dz / len;
      const rz = dx / len;
      wx += rx * agent.laneBias;
      wz += rz * agent.laneBias;
    }

    const clamped = clampToWalkableCorridor(nav, wx, wz);
    agent.waypointX = clamped.x;
    agent.waypointZ = clamped.z;
  }

  private computeCartAvoidance(
    a: ResidentAgent,
    st: AgentSteerState,
    nav: TownNavGrid,
    wishDirX: number,
    wishDirZ: number,
    isWalking: boolean,
    dt: number,
  ): CartAvoidanceResult {
    const out = this.cartAvoidOut;
    out.steerX = 0;
    out.steerZ = 0;
    out.speedCap = 1;
    out.threat = 0;

    if (this.activeCarts.length === 0) {
      if (st.yieldHoldSec <= 0) {
        st.yieldCartId = -1;
        st.yieldSide = 0;
      }
      st.yieldAmount *= Math.exp(-dt * 6);
      return out;
    }

    let bestThreat = 0;
    let bestCartId = -1;
    let bestLookX = 0;
    let bestLookZ = 0;
    let bestSide: -1 | 0 | 1 = 0;

    const evalCorridor = (
      c: TrackedCart,
      originX: number,
      originZ: number,
      dirX: number,
      dirZ: number,
      lookAhead: number,
      lookBehind: number,
      urgencyScale: number,
    ): void => {
      const relX = a.x - originX;
      const relZ = a.z - originZ;
      if (Math.abs(relX) > 3.2 || Math.abs(relZ) > 3.2) return;

      const along = relX * dirX + relZ * dirZ;
      const rx = -dirZ;
      const rz = dirX;
      const across = relX * rx + relZ * rz;
      const absAcross = Math.abs(across);

      if (along < -lookBehind || along > lookAhead) return;
      if (absAcross > CART_CORRIDOR_HALF + 0.36) return;

      // Longitudinal urgency: 1.0 along the cart+pusher body, smooth ramp ahead and behind
      let longFactor = 1.0;
      if (along > 0.72) {
        longFactor = Math.max(0, 1 - (along - 0.72) / Math.max(0.2, lookAhead - 0.72));
      } else if (along < -0.68) {
        longFactor = Math.max(0, 1 - (-0.68 - along) / Math.max(0.12, lookBehind - 0.68));
      }
      longFactor *= urgencyScale;
      if (longFactor <= 0) return;

      // Choose lateral escape side with total corridor-clearance awareness and hysteresis
      const roomPos = availableLateralRoom(nav, a.x, a.z, rx, rz, 0.58);
      const roomNeg = availableLateralRoom(nav, a.x, a.z, -rx, -rz, 0.58);
      const totalClearPos = across + roomPos;
      const totalClearNeg = -across + roomNeg;

      let side: -1 | 1;
      if (st.yieldCartId === c.id && st.yieldHoldSec > 0 && st.yieldSide !== 0) {
        side = st.yieldSide;
        const myClear = side > 0 ? totalClearPos : totalClearNeg;
        const oppClear = side > 0 ? totalClearNeg : totalClearPos;
        if (myClear < 0.34 && oppClear > myClear + 0.16 && along > 0.85) {
          side = (side === 1 ? -1 : 1) as -1 | 1;
        }
      } else if (absAcross > 0.10) {
        side = across > 0 ? 1 : -1;
        const myClear = side > 0 ? totalClearPos : totalClearNeg;
        const oppClear = side > 0 ? totalClearNeg : totalClearPos;
        if (myClear < 0.36 && oppClear > myClear + 0.14 && along > 0.9) {
          side = (side === 1 ? -1 : 1) as -1 | 1;
        }
      } else if (totalClearPos > totalClearNeg + 0.10) {
        side = 1;
      } else if (totalClearNeg > totalClearPos + 0.10) {
        side = -1;
      } else if (isWalking) {
        // Keep to pedestrian's own right-hand side relative to the cart
        const pedRightDot = -wishDirZ * rx + wishDirX * rz;
        if (Math.abs(pedRightDot) > 0.25) {
          side = pedRightDot > 0 ? 1 : -1;
        } else {
          side = (a.slot & 1) === 0 ? 1 : -1;
        }
      } else {
        side = (a.slot & 1) === 0 ? 1 : -1;
      }

      // If walking across the cart's nose, yield politely until it rolls past
      if (isWalking && absAcross < CART_CORRIDOR_HALF + 0.24 && along > -0.68 && along < Math.min(lookAhead, 1.95)) {
        const intoSign = absAcross > 0.04 ? Math.sign(across) : side;
        const wishTowardCenter = -(wishDirX * rx + wishDirZ * rz) * intoSign;
        if (wishTowardCenter > 0.22 && along < 1.65) {
          out.speedCap = Math.min(out.speedCap, 0.10);
        } else if (absAcross < 0.48 && along < 1.2) {
          out.speedCap = Math.min(out.speedCap, 0.25);
        }
      }

      if (absAcross < CART_CORRIDOR_HALF) {
        const latFactor = (CART_CORRIDOR_HALF - absAcross) / CART_CORRIDOR_HALF;
        const threat = longFactor * latFactor;
        const urgentBoost = absAcross < 0.42 && along > -0.68 && along < 0.78 ? 1.48 : 1.0;
        const pushSpeed = Math.min(CART_MAX_AVOID_SPEED, (0.64 + 1.38 * threat) * urgentBoost);
        out.steerX += side * rx * pushSpeed;
        out.steerZ += side * rz * pushSpeed;

        if (threat > bestThreat) {
          bestThreat = threat;
          bestCartId = c.id;
          bestLookX = c.x;
          bestLookZ = c.z;
          bestSide = side;
        }
      } else if (longFactor > 0.45 && absAcross < CART_CORRIDOR_HALF + 0.16 && st.yieldCartId === c.id) {
        // Already clear alongside passing cart: maintain gentle look & hold commitment
        if (0.2 > bestThreat) {
          bestThreat = 0.2;
          bestCartId = c.id;
          bestLookX = c.x;
          bestLookZ = c.z;
          bestSide = side;
        }
      }
    };

    for (let i = 0; i < this.activeCarts.length; i++) {
      const c = this.activeCarts[i]!;
      const lookAhead = c.speed > 0.12 ? Math.min(2.85, 1.0 + c.speed * 0.58) : 0.78;
      evalCorridor(c, c.x, c.z, c.dirX, c.dirZ, lookAhead, CART_LOOK_BEHIND, 1.0);
      if (c.hasTurn && c.speed > 0.15) {
        const distToTurn = Math.hypot(c.turnX - c.x, c.turnZ - c.z);
        if (distToTurn < 1.85) {
          // Anticipate the cart's upcoming turned lane so pedestrians round the corner clear in time
          const turnScale = Math.max(0.35, 1 - distToTurn / 2.2);
          evalCorridor(c, c.turnX, c.turnZ, c.turnDirX, c.turnDirZ, 1.65, 0.45, turnScale);
        }
      }
    }

    const mag = Math.hypot(out.steerX, out.steerZ);
    if (mag > CART_MAX_AVOID_SPEED) {
      const k = CART_MAX_AVOID_SPEED / mag;
      out.steerX *= k;
      out.steerZ *= k;
    }

    if (bestCartId !== -1 && bestThreat > 0.04) {
      st.yieldCartId = bestCartId;
      st.yieldSide = bestSide;
      st.yieldHoldSec = 0.55;
      st.yieldAmount = Math.min(1, Math.max(st.yieldAmount * Math.exp(-dt * 4), bestThreat * 1.35));
      st.yieldLookX = bestLookX;
      st.yieldLookZ = bestLookZ;
    } else {
      if (st.yieldHoldSec <= 0) {
        st.yieldCartId = -1;
        st.yieldSide = 0;
      }
      st.yieldAmount *= Math.exp(-dt * 6);
    }

    out.threat = bestThreat;
    return out;
  }

  private computeCrowdSteering(
    a: ResidentAgent,
    nav: TownNavGrid,
    wishDirX: number,
    wishDirZ: number,
    isWalking: boolean,
  ): CrowdSteeringResult {
    const out = this.crowdSteerOut;
    out.steerX = 0;
    out.steerZ = 0;
    out.speedCap = 1;

    const rightX = -wishDirZ;
    const rightZ = wishDirX;
    const senseSq = PED_SENSE_RADIUS * PED_SENSE_RADIUS;
    const personalSq = PED_PERSONAL_RADIUS * PED_PERSONAL_RADIUS;

    // Quick lane occupancy scan for walking agents so overtaking never swings into oncoming walkers
    let leftLaneBusy = false;
    let rightLaneBusy = false;
    if (isWalking) {
      for (let i = 0; i < this.outdoorAgents.length; i++) {
        const nb = this.outdoorAgents[i]!;
        if (nb === a) continue;
        const dx = nb.x - a.x;
        const dz = nb.z - a.z;
        if (Math.abs(dx) > 1.65 || Math.abs(dz) > 1.65) continue;
        const fwd = dx * wishDirX + dz * wishDirZ;
        if (fwd < -0.15 || fwd > 1.6) continue;
        const lat = dx * rightX + dz * rightZ;
        if (lat < -0.08 && lat > -0.68) leftLaneBusy = true;
        else if (lat > 0.08 && lat < 0.68) rightLaneBusy = true;
      }
    }

    for (let i = 0; i < this.outdoorAgents.length; i++) {
      const other = this.outdoorAgents[i]!;
      if (other === a) continue;
      const rx = other.x - a.x;
      const rz = other.z - a.z;
      if (Math.abs(rx) > PED_SENSE_RADIUS || Math.abs(rz) > PED_SENSE_RADIUS) continue;
      const dSq = rx * rx + rz * rz;
      if (dSq > senseSq) continue;

      const d = Math.sqrt(dSq);
      const otherWalking = other.activity === "walking";

      // 1) Gentle personal-space separation (firm when close, smoothly damped by velocity filter)
      if (dSq < personalSq) {
        let nx: number;
        let nz: number;
        if (d > 1e-4) {
          nx = -rx / d;
          nz = -rz / d;
        } else {
          const ang = (a.slot * 2.39996 + other.slot * 1.1) % (Math.PI * 2);
          nx = Math.cos(ang);
          nz = Math.sin(ang);
        }
        const pen = (PED_PERSONAL_RADIUS - d) / PED_PERSONAL_RADIUS;
        let weight: number;
        if (isWalking && !otherWalking) {
          weight = 1.1; // walkers curve cleanly around calm stationary shoppers
        } else if (!isWalking && otherWalking) {
          weight = 0.24; // shoppers stay mostly planted while walkers pass
        } else if (!isWalking && !otherWalking) {
          weight = 0.6; // overlapping idle residents gently separate to distinct spots
        } else {
          weight = 0.88;
        }
        const strength = pen * (0.55 + 1.15 * pen) * 1.12 * weight;
        out.steerX += nx * strength;
        out.steerZ += nz * strength;
      }

      // 2) Proactive natural passing for oncoming, slower, or stationary pedestrians ahead
      if (!isWalking) continue;

      const fwd = rx * wishDirX + rz * wishDirZ;
      if (fwd <= 0.02 || fwd >= PED_SENSE_RADIUS) continue;
      const lat = rx * rightX + rz * rightZ;
      const absLat = Math.abs(lat);
      if (absLat >= 0.46) continue;

      const otherSt = this.steer[other.slot]!;
      const otherSpeed = otherWalking ? Math.hypot(otherSt.vx, otherSt.vz) : 0;
      const dotHeading =
        otherWalking && otherSpeed > 0.06 ? (otherSt.vx * wishDirX + otherSt.vz * wishDirZ) / otherSpeed : 0;
      const overtaking = otherWalking && dotHeading > 0.5 && a.baseSpeed > otherSpeed + 0.06;

      let passSide: -1 | 1;
      if (dotHeading < -0.35) {
        // Oncoming walker: keep right unless they are already far to our right
        passSide = lat > 0.16 ? -1 : 1;
      } else if (overtaking && absLat <= 0.14) {
        // When overtaking directly behind a slower walker, avoid swinging into an occupied oncoming lane
        const roomLeft = availableLateralRoom(nav, a.x, a.z, -rightX, -rightZ, 0.45);
        const roomRight = availableLateralRoom(nav, a.x, a.z, rightX, rightZ, 0.45);
        if (leftLaneBusy && !rightLaneBusy && roomRight >= 0.22) passSide = 1;
        else if (rightLaneBusy && !leftLaneBusy && roomLeft >= 0.22) passSide = -1;
        else if (roomRight > roomLeft + 0.12) passSide = 1;
        else if (roomLeft > roomRight + 0.12) passSide = -1;
        else passSide = -1;
      } else if (lat > 0.06) {
        passSide = -1;
      } else if (lat < -0.06) {
        passSide = 1;
      } else {
        const roomLeft = availableLateralRoom(nav, a.x, a.z, -rightX, -rightZ, 0.42);
        const roomRight = availableLateralRoom(nav, a.x, a.z, rightX, rightZ, 0.42);
        if (roomLeft > roomRight + 0.08) passSide = -1;
        else if (roomRight > roomLeft + 0.08) passSide = 1;
        else passSide = -1;
      }

      // Flip if preferred passing side hits a wall/water and opposite side is clear
      const chosenRoom = availableLateralRoom(nav, a.x, a.z, passSide * rightX, passSide * rightZ, 0.42);
      const altRoom = availableLateralRoom(nav, a.x, a.z, -passSide * rightX, -passSide * rightZ, 0.42);
      const chosenBusy = passSide < 0 ? leftLaneBusy : rightLaneBusy;
      const altBusy = passSide < 0 ? rightLaneBusy : leftLaneBusy;
      if ((chosenRoom < 0.14 || (overtaking && chosenBusy && !altBusy)) && altRoom > 0.20) {
        passSide = (passSide === 1 ? -1 : 1) as -1 | 1;
      }

      const finalRoom = availableLateralRoom(nav, a.x, a.z, passSide * rightX, passSide * rightZ, 0.42);
      const finalBusy = passSide < 0 ? leftLaneBusy : rightLaneBusy;
      const fwdFade = 1 - fwd / PED_SENSE_RADIUS;
      const latFade = 1 - absLat / 0.46;
      const passGain = overtaking ? 0.86 : dotHeading < -0.35 ? 0.72 : 0.56;
      const passStrength = fwdFade * latFade * passGain;
      out.steerX += passSide * rightX * passStrength;
      out.steerZ += passSide * rightZ * passStrength;

      // Gentle courtesy slowdown when pinched ahead, while keeping brisk passing speed when overtaking cleanly
      if (fwd > 0.06 && fwd < 0.56 && absLat < 0.28) {
        if (overtaking && finalRoom >= 0.18 && !finalBusy) {
          out.speedCap = Math.min(out.speedCap, 0.92);
        } else if (otherWalking && dotHeading > 0.5) {
          const matchCap = Math.max(0.55, (otherSpeed / Math.max(0.2, a.baseSpeed)) * 0.92);
          out.speedCap = Math.min(out.speedCap, matchCap);
        } else {
          out.speedCap = Math.min(out.speedCap, 0.65);
        }
      }
    }

    const maxRepel = isWalking ? PED_MAX_WALK_REPEL : PED_MAX_IDLE_REPEL;
    const mag = Math.hypot(out.steerX, out.steerZ);
    if (mag > maxRepel) {
      const k = maxRepel / mag;
      out.steerX *= k;
      out.steerZ *= k;
    }

    return out;
  }

  private stepAgents(nav: TownNavGrid, dt: number, hour: number, plannedHomes?: ReadonlySet<number>): void {
    const desiredOutdoor = computeTargetCrowdSize(nav.totalHouseResidents, hour, this.festivalActiveNow);

    this.outdoorAgents.length = 0;
    const skipPlanned = Boolean(plannedHomes && plannedHomes.size > 0 && !this.festivalActiveNow);
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i]!;
      if (!a.active || a.activity === "indoors") continue;
      if (skipPlanned && !a.encounter && a.neighbor === undefined && a.activity !== "celebrating" && plannedHomes!.has(a.homeHouseId)) {
        continue;
      }
      this.outdoorAgents.push(a);
    }
    let currentOutdoor = this.outdoorAgents.length;

    for (let i = 0; i < this.outdoorAgents.length; i++) {
      const a = this.outdoorAgents[i]!;
      const st = this.steer[a.slot]!;

      a.idleTime += dt;
      if (a.pauseCooldownSec > 0) a.pauseCooldownSec = Math.max(0, a.pauseCooldownSec - dt);
      if (st.yieldHoldSec > 0) st.yieldHoldSec = Math.max(0, st.yieldHoldSec - dt);
      if (st.repickCooldownSec > 0) st.repickCooldownSec = Math.max(0, st.repickCooldownSec - dt);

      if (a.activity === "walking") {
        this.stepWalking(a, st, nav, dt, hour);
      } else if (a.activity === "pausing") {
        this.stepPausing(a, st, nav, dt);
      } else {
        // dwelling or celebrating at destination
        const wentIndoors = this.stepDwelling(a, st, nav, dt, hour, currentOutdoor > desiredOutdoor);
        if (wentIndoors) currentOutdoor--;
      }
    }

    // Each pair shares one clock. Let the usual steering move both people
    // out of a cart's way, and break off the chat if they have to separate.
    for (const a of this.outdoorAgents) {
      const pair = a.encounter;
      if (!pair || pair.first !== a.slot) continue;
      const b = this.agents[pair.second]!;
      pair.elapsed += dt;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      if (pair.elapsed >= SPEAK_SECONDS * 2 || this.festivalActiveNow ||
          dx * dx + dz * dz > 1.5 || this.steer[a.slot]!.yieldAmount > 0.25 ||
          this.steer[b.slot]!.yieldAmount > 0.25) {
        this.endEncounter(pair);
      } else {
        a.targetYaw = Math.atan2(dx, dz);
        b.targetYaw = Math.atan2(-dx, -dz);
      }
    }
  }

  private arriveAtDestination(a: ResidentAgent, st: AgentSteerState, nav: TownNavGrid): void {
    a.activity =
      this.festivalActiveNow && (a.destCategory === "festival" || a.destCategory === "social" || a.destCategory === "market")
        ? "celebrating"
        : "dwelling";
    a.timerSec =
      a.activity === "celebrating"
        ? 7 + nextRand(a) * 6
        : a.destCategory === "market" || a.destCategory === "social"
          ? 4.5 + nextRand(a) * 4.5
          : 2.8 + nextRand(a) * 3.5;

    a.targetYaw = Math.atan2(a.destFaceX - a.x, a.destFaceZ - a.z);
    a.gesture = a.activity === "celebrating" ? "cheer" : "browse";
    if (a.rendezvous) a.timerSec += 5;
    this.greet(a, nav, 1.15);
    st.stallSec = 0;
    st.lastWaypointDist = Infinity;
  }

  private stepWalking(a: ResidentAgent, st: AgentSteerState, nav: TownNavGrid, dt: number, hour: number): void {
    // Redirect wandering residents toward the festival when one breaks out
    if (this.festivalActiveNow && a.destCategory !== "festival" && a.timerSec <= 0) {
      a.timerSec = 3; // check once per few seconds
      if (nextRand(a) < 0.45) {
        this.assignNextErrand(a, nav, hour, false);
        return;
      }
    } else if (a.timerSec > 0) {
      a.timerSec = Math.max(0, a.timerSec - dt);
    }

    let dx = a.waypointX - a.x;
    let dz = a.waypointZ - a.z;
    let dist = Math.hypot(dx, dz);

    const isFinalLeg = a.pathIndex + 1 >= a.path.length;

    if (!isFinalLeg) {
      const targetTile = a.path[a.pathIndex]!;
      const prevTile = a.path[Math.max(0, a.pathIndex - 1)]!;
      const segDx = targetTile.x - prevTile.x;
      const segDz = targetTile.y - prevTile.y;
      const segLen = Math.hypot(segDx, segDz);
      const passedWaypoint =
        dist < 0.42 &&
        segLen > 1e-4 &&
        ((a.x - a.waypointX) * segDx + (a.z - a.waypointZ) * segDz) / segLen >= -0.02;
      const nextTile = a.path[a.pathIndex + 1]!;
      const closerToNext =
        dist < 0.56 &&
        Math.hypot(a.x - nextTile.x, a.z - nextTile.y) < Math.hypot(a.x - targetTile.x, a.z - targetTile.y);

      if (dist < 0.14 || passedWaypoint || closerToNext) {
        a.pathIndex++;
        st.stallSec = 0;
        st.lastWaypointDist = Infinity;
        this.refreshCurrentWaypoint(a, nav);

        // Occasional natural mid-route pause to greet a neighbor or glance at a crossroad
        // (only when clear of carts and not inside a crowded bottleneck)
        if (
          a.pauseCooldownSec <= 0 &&
          a.pathIndex > 1 &&
          a.pathIndex < a.path.length - 1 &&
          st.yieldAmount < 0.1 &&
          !this.isNearAnyCart(a.x, a.z, 2.2) &&
          this.countNearbyResidents(a, 0.48) === 0
        ) {
          if (this.greet(a, nav, 0.97)) return;
          if (nextRand(a) < 0.045) {
            a.activity = "pausing";
            a.gesture = "browse";
            a.timerSec = 1.4 + nextRand(a) * 1.8;
            a.pauseCooldownSec = 10 + nextRand(a) * 12;
            return;
          }
        }

        dx = a.waypointX - a.x;
        dz = a.waypointZ - a.z;
        dist = Math.hypot(dx, dz);
      }
    } else {
      // If another resident settled on our target idle spot while we approached, quietly pick a fresh spot
      if (dist < 1.35 && st.repickCooldownSec <= 0 && this.isSpotCrowded(a, a.waypointX, a.waypointZ, 0.36)) {
        const finalTile = a.path[a.path.length - 1]!;
        const destBuilding = a.destBuildingId !== null ? nav.buildingsById.get(a.destBuildingId) ?? null : null;
        const spot = this.pickDistinctIdleSpot(a, nav, finalTile, destBuilding);
        a.waypointX = spot.x;
        a.waypointZ = spot.z;
        st.repickCooldownSec = 1.4;
        dx = a.waypointX - a.x;
        dz = a.waypointZ - a.z;
        dist = Math.hypot(dx, dz);
      }

      if (dist < 0.12 || (dist < 0.56 && st.stallSec > 0.65 && st.yieldAmount < 0.25)) {
        this.arriveAtDestination(a, st, nav);
        return;
      }
    }

    const wishDirX = dist > 1e-4 ? dx / dist : Math.sin(a.yaw);
    const wishDirZ = dist > 1e-4 ? dz / dist : Math.cos(a.yaw);

    // Compute deterministic cart avoidance & gentle crowd steering
    const cartAvoid = this.computeCartAvoidance(a, st, nav, wishDirX, wishDirZ, true, dt);
    const crowdSteer = this.computeCrowdSteering(a, nav, wishDirX, wishDirZ, true);

    // Surface speed modifier (brisk on dressed stone, unhurried on grass or carrying sack)
    const tx = Math.round(a.x);
    const tz = Math.round(a.z);
    const tileCost = isWalkableTile(nav, tx, tz) ? nav.cost[tz * nav.width + tx]! : WALK_COST.grass;
    const surfaceMul = tileCost <= WALK_COST.stone ? 1.12 : tileCost <= WALK_COST.dirt ? 1.0 : 0.86;
    const loadMul = a.prop === "sack" ? 0.9 : isLanternHour(hour) ? 0.92 : 1.0;

    const waypointYaw = Math.atan2(wishDirX, wishDirZ);
    const headingErr = shortestAngleDiff(waypointYaw, a.yaw);
    const cornerMul = Math.max(0.48, Math.cos(Math.min(Math.PI * 0.48, Math.abs(headingErr))));
    const speedCap = Math.min(cartAvoid.speedCap, crowdSteer.speedCap);
    const targetSpeed = a.baseSpeed * surfaceMul * loadMul * cornerMul * speedCap;

    // Combine waypoint pursuit with gentle passing separation & cart sidestep
    // Cart safety takes priority: project out any crowd nudge pushing back into an approaching cart
    let crowdX = crowdSteer.steerX;
    let crowdZ = crowdSteer.steerZ;
    const cartMag = Math.hypot(cartAvoid.steerX, cartAvoid.steerZ);
    if (cartMag > 0.1) {
      const cnx = cartAvoid.steerX / cartMag;
      const cnz = cartAvoid.steerZ / cartMag;
      const oppDot = crowdX * cnx + crowdZ * cnz;
      if (oppDot < 0) {
        crowdX -= cnx * oppDot;
        crowdZ -= cnz * oppDot;
      }
    }
    let desVx = wishDirX * targetSpeed + crowdX + cartAvoid.steerX;
    let desVz = wishDirZ * targetSpeed + crowdZ + cartAvoid.steerZ;

    // Cap total desired speed so crowds stay calm and cart sidesteps remain believable
    const maxSpeed = cartAvoid.threat > 0.08 ? Math.max(a.baseSpeed * 1.55, 1.75) : a.baseSpeed * surfaceMul * 1.22;
    const desMag = Math.hypot(desVx, desVz);
    if (desMag > maxSpeed) {
      const k = maxSpeed / desMag;
      desVx *= k;
      desVz *= k;
    }

    // Smooth velocity filtering prevents micro-jitter in dense crowds
    const velRate = cartAvoid.threat > 0.3 ? 17.5 : 9.5;
    const velBlend = 1 - Math.exp(-dt * velRate);
    st.vx += (desVx - st.vx) * velBlend;
    st.vz += (desVz - st.vz) * velBlend;

    // Enforce walkable corridor & obstacle/water clearance on every step
    const safe = moveSafely(nav, a.x, a.z, a.x + st.vx * dt, a.z + st.vz * dt);
    const actualDx = safe.x - a.x;
    const actualDz = safe.z - a.z;
    const actualDist = Math.hypot(actualDx, actualDz);
    a.x = safe.x;
    a.z = safe.z;

    const actualSpeed = dt > 1e-5 ? actualDist / dt : 0;
    a.speed += (actualSpeed - a.speed) * (1 - Math.exp(-dt * 11));
    if (a.speed < 0.015 && actualSpeed < 0.015) a.speed = 0;

    // Advance stride phase proportional to actual ground speed (zero foot-sliding when yielding!)
    a.gaitPhase += a.speed * 7.8 * dt;

    // Smooth facing toward actual smoothed movement direction (steady when slowed/yielding)
    if (actualSpeed > 0.14) {
      // Blend in the intended heading so that following two curb edges
      // doesn't turn the whole body twice within a single stride.
      a.targetYaw = Math.atan2(actualDx + st.vx*dt*0.45, actualDz + st.vz*dt*0.45);
    } else if (cartAvoid.threat <= 0.1) {
      a.targetYaw = waypointYaw;
    }
    const turnErr = shortestAngleDiff(a.targetYaw, a.yaw);
    a.yaw += turnErr * (1 - Math.exp(-dt * 8.8));

    // Gentle head anticipation toward turns or passing carts
    let desiredHeadYaw = Math.max(-0.42, Math.min(0.42, turnErr * 0.45));
    if (st.yieldAmount > 0.2) {
      const lookCartYaw = Math.atan2(st.yieldLookX - a.x, st.yieldLookZ - a.z);
      const relLook = shortestAngleDiff(lookCartYaw, a.yaw);
      desiredHeadYaw = Math.max(-0.55, Math.min(0.55, relLook * 0.72));
    }
    a.headYaw += (desiredHeadYaw - a.headYaw) * (1 - Math.exp(-dt * 6));
    a.headPitch += (0 - a.headPitch) * (1 - Math.exp(-dt * 6));

    // Anti-freeze progress guard (don't penalize temporary cart yielding)
    const newDist = Math.hypot(a.waypointX - a.x, a.waypointZ - a.z);
    if (st.yieldAmount > 0.2) {
      st.stallSec = Math.max(0, st.stallSec - dt * 0.5);
    } else if (newDist >= st.lastWaypointDist - 0.035 * dt) {
      st.stallSec += dt;
      if (st.stallSec > 2.0) {
        if (a.pathIndex + 1 < a.path.length) {
          a.pathIndex++;
          st.stallSec = 0;
          st.lastWaypointDist = Infinity;
          this.refreshCurrentWaypoint(a, nav);
        } else {
          this.arriveAtDestination(a, st, nav);
        }
        return;
      }
    } else {
      st.stallSec = Math.max(0, st.stallSec - dt * 2.0);
    }
    st.lastWaypointDist = newDist;
  }

  private stepStationaryAvoidance(a: ResidentAgent, st: AgentSteerState, nav: TownNavGrid, dt: number): void {
    const faceX = Math.sin(a.yaw);
    const faceZ = Math.cos(a.yaw);
    const cartAvoid = this.computeCartAvoidance(a, st, nav, faceX, faceZ, false, dt);
    const crowdSteer = this.computeCrowdSteering(a, nav, faceX, faceZ, false);

    let crowdX = crowdSteer.steerX;
    let crowdZ = crowdSteer.steerZ;
    const cartMag = Math.hypot(cartAvoid.steerX, cartAvoid.steerZ);
    if (cartMag > 0.1) {
      const cnx = cartAvoid.steerX / cartMag;
      const cnz = cartAvoid.steerZ / cartMag;
      const oppDot = crowdX * cnx + crowdZ * cnz;
      if (oppDot < 0) {
        crowdX -= cnx * oppDot;
        crowdZ -= cnz * oppDot;
      }
    }
    let desVx = crowdX + cartAvoid.steerX;
    let desVz = crowdZ + cartAvoid.steerZ;
    const desMag = Math.hypot(desVx, desVz);

    // Deadband tiny forces so idle residents stay rock-steady without micro-drift
    if (desMag < 0.045) {
      desVx = 0;
      desVz = 0;
    } else {
      const cap = cartAvoid.threat > 0.08 ? 1.65 : PED_MAX_IDLE_REPEL;
      if (desMag > cap) {
        const k = cap / desMag;
        desVx *= k;
        desVz *= k;
      }
    }

    const blend = 1 - Math.exp(-dt * (cartAvoid.threat > 0.25 ? 16 : 10));
    st.vx += (desVx - st.vx) * blend;
    st.vz += (desVz - st.vz) * blend;

    const velMag = Math.hypot(st.vx, st.vz);
    if (velMag > 0.02) {
      const safe = moveSafely(nav, a.x, a.z, a.x + st.vx * dt, a.z + st.vz * dt);
      const actualDist = Math.hypot(safe.x - a.x, safe.z - a.z);
      a.x = safe.x;
      a.z = safe.z;
      const actualSpeed = dt > 1e-5 ? actualDist / dt : 0;
      a.speed += (actualSpeed - a.speed) * (1 - Math.exp(-dt * 12));
      if (a.speed < 0.012 && actualSpeed < 0.012) a.speed = 0;
      a.gaitPhase += a.speed * 7.8 * dt;
    } else {
      st.vx = 0;
      st.vz = 0;
      a.speed *= Math.exp(-dt * 12);
      if (a.speed < 0.01) a.speed = 0;
    }
  }

  private stepPausing(a: ResidentAgent, st: AgentSteerState, nav: TownNavGrid, dt: number): void {
    this.stepStationaryAvoidance(a, st, nav, dt);

    const turnErr = shortestAngleDiff(a.targetYaw, a.yaw);
    a.yaw += turnErr * (1 - Math.exp(-dt * 6));

    let lookYaw = Math.sin(a.idleTime * 1.45 + a.slot) * 0.34;
    let lookPitch = a.gesture === "chat" ? Math.sin(a.idleTime * 3.1 + a.slot) * 0.1 : 0.04;
    if (st.yieldAmount > 0.2) {
      const cartYaw = Math.atan2(st.yieldLookX - a.x, st.yieldLookZ - a.z);
      lookYaw = Math.max(-0.55, Math.min(0.55, shortestAngleDiff(cartYaw, a.yaw) * 0.72));
      lookPitch = 0;
    }
    a.headYaw += (lookYaw - a.headYaw) * (1 - Math.exp(-dt * 5));
    a.headPitch += (lookPitch - a.headPitch) * (1 - Math.exp(-dt * 5));

    a.timerSec -= dt;
    if (a.timerSec <= 0) {
      a.activity = "walking";
      a.gesture = "none";
      st.stallSec = 0;
      st.lastWaypointDist = Infinity;
    }
  }

  private stepDwelling(
    a: ResidentAgent,
    st: AgentSteerState,
    nav: TownNavGrid,
    dt: number,
    hour: number,
    overCrowdTarget: boolean,
  ): boolean {
    this.stepStationaryAvoidance(a, st, nav, dt);

    const turnErr = shortestAngleDiff(a.targetYaw, a.yaw);
    a.yaw += turnErr * (1 - Math.exp(-dt * 5.5));

    // Expressive idle head movement (glancing around stall, nodding in chat, looking up cheering)
    let lookYaw = Math.sin(a.idleTime * 1.15 + a.slot * 1.9) * 0.38;
    let lookPitch = 0;
    if (st.yieldAmount > 0.2) {
      const cartYaw = Math.atan2(st.yieldLookX - a.x, st.yieldLookZ - a.z);
      lookYaw = Math.max(-0.55, Math.min(0.55, shortestAngleDiff(cartYaw, a.yaw) * 0.72));
    } else if (a.gesture === "cheer") {
      lookYaw = Math.sin(a.idleTime * 2.8 + a.slot) * 0.25;
      lookPitch = -0.14 + Math.sin(a.idleTime * 4.5) * 0.06;
    } else if (a.gesture === "chat") {
      lookYaw = Math.sin(a.idleTime * 1.7 + a.slot) * 0.16;
      lookPitch = Math.sin(a.idleTime * 3.3 + a.slot) * 0.11;
    } else if (a.gesture === "browse") {
      lookPitch = 0.08 + Math.sin(a.idleTime * 1.5) * 0.06;
    }
    a.headYaw += (lookYaw - a.headYaw) * (1 - Math.exp(-dt * 5));
    a.headPitch += (lookPitch - a.headPitch) * (1 - Math.exp(-dt * 5));

    a.timerSec -= dt;
    if (a.timerSec <= 0) {
      // If back at home and night/over-target, step peacefully indoors
      if (a.destCategory === "home" && overCrowdTarget) {
        a.activity = "indoors";
        a.speed = 0;
        this.resetSteerState(a.slot);
        return true;
      }
      this.assignNextErrand(a, nav, hour, overCrowdTarget);
    }
    return false;
  }

  private endEncounter(pair: Encounter): void {
    this.releaseSpeaker(this.agents[pair.first]!);
    this.releaseSpeaker(this.agents[pair.second]!);
  }

  private releaseSpeaker(a: ResidentAgent): void {
    a.encounter = undefined;
    a.gesture = "none";
    if (a.activity === "pausing") {
      a.activity = "walking";
      a.timerSec = 0;
    } else {
      a.targetYaw = Math.atan2(a.destFaceX - a.x, a.destFaceZ - a.z);
      a.timerSec = Math.min(a.timerSec, 0.7);
    }
  }

  private greet(me: ResidentAgent, nav: TownNavGrid, maxDist: number): boolean {
    const arrived = me.rendezvous && me.activity === "dwelling";
    if (this.festivalActiveNow || (!arrived && me.pauseCooldownSec > 0) || me.encounter ||
        this.isNearAnyCart(me.x, me.z, 1.8)) return false;
    const maxSq = maxDist * maxDist;
    let best: ResidentAgent | null = null;
    let bestSq = Infinity;
    for (let i = 0; i < this.agents.length; i++) {
      const other = this.agents[i]!;
      if (other === me || !other.active || other.activity === "indoors" || other.activity === "celebrating" ||
          other.encounter || this.steer[other.slot]!.yieldAmount > 0.1) continue;
      const meeting = arrived && other.rendezvous && other.activity === "dwelling" &&
          me.destBuildingId === other.destBuildingId;
      if (!meeting && (me.pauseCooldownSec > 0 || other.pauseCooldownSec > 0)) continue;
      if ((me.rendezvous || other.rendezvous) &&
          (me.neighbor === undefined || other.neighbor !== (me.neighbor ^ 1))) continue;
      const dx = other.x - me.x;
      const dz = other.z - me.z;
      const dSq = dx * dx + dz * dz;
      // Prefer conversational range (not overlapping inside personal bubble)
      if (dSq >= 0.22 && dSq <= maxSq && dSq < bestSq &&
          isPointOnWalkableSurface(nav, me.x + dx / 2, me.z + dz / 2) &&
          !this.isNearAnyCart(other.x, other.z, 1.8)) {
        bestSq = dSq;
        best = other;
      }
    }
    if (!best) return false;
    const host = me.activity === "dwelling" ? me : best.activity === "dwelling" ? best : undefined;
    const pair: Encounter = {
      first: me.slot, second: best.slot, elapsed: 0,
      // Freeze the topic at hello, even when dusk or a milestone falls between lines.
      news: this.news,
      occasion: this.occasion,
      season: islandTime(this.lastTick).season,
      lantern: me.prop === "lantern" || best.prop === "lantern",
      place: nav.buildingsById.get(host?.destBuildingId ?? -1)?.type,
      variant: Math.floor(nextRand(me) * 65536),
    };
    this.joinEncounter(me, pair);
    this.joinEncounter(best, pair);
    return true;
  }

  private joinEncounter(a: ResidentAgent, pair: Encounter): void {
    a.encounter = pair;
    if (a.activity === "walking") a.activity = "pausing";
    a.timerSec = SPEAK_SECONDS * 2 + 0.25;
    a.pauseCooldownSec = 20 + nextRand(a) * 14;
    a.gesture = "chat";
  }
}
