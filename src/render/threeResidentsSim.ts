import { BUILDING_DEFS } from "../engine/buildings.ts";
import { houseFacing } from "../engine/housing.ts";
import { buildingById, buildingCenter, isLandTile, roadKindOf } from "../engine/pathfinding.ts";
import type { Building, BuildingType, CitizenTier, Facing, GameState, GridPos } from "../engine/types.ts";
import {
  generateResidentAppearance,
  type PropKind,
  type ResidentAppearance,
} from "./threeResidentsGeo.ts";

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
const MAX_STEP_DT = 0.25;
const MAX_CATCHUP_STEPS = 12;

export type ResidentActivity = "indoors" | "walking" | "pausing" | "dwelling" | "celebrating";
export type ResidentGesture = "none" | "chat" | "browse" | "cheer";
export type DestinationCategory = "home" | "market" | "job" | "civic" | "social" | "festival" | "stroll";

export interface ResidentAgent {
  slot: number;
  seed: number;
  active: boolean;
  homeHouseId: number;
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
const SOCIAL_TYPES = new Set<BuildingType>(["tavern", "guildhall", "market"]);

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
export function computeResidentPose(agent: ResidentAgent, out: ResidentPose): ResidentPose {
  const walkBlend = Math.min(1, agent.speed / Math.max(0.2, agent.baseSpeed * 0.72));
  const idleBlend = 1 - walkBlend;
  const g = agent.gaitPhase;
  const t = agent.idleTime;

  const sinG = Math.sin(g);
  const cosG = Math.cos(g);

  // Natural stride with subtle double-frequency vertical bounce
  const strideAmp = 0.62 * walkBlend;
  out.leftLegX = sinG * strideAmp;
  out.rightLegX = -sinG * strideAmp;

  let bobY = Math.abs(sinG) * 0.028 * walkBlend;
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
      const talk = Math.sin(t * 4.4 + agent.slot * 2.1);
      const nod = Math.sin(t * 2.7 + agent.slot);
      leftArmX = leftArmX * walkBlend + (-0.52 + talk * 0.24) * idleBlend;
      leftArmZ = leftArmZ * walkBlend + (0.18 + Math.abs(talk) * 0.1) * idleBlend;
      if (agent.prop === "none") {
        rightArmX = rightArmX * walkBlend + (-0.42 - talk * 0.2) * idleBlend;
        rightArmZ = rightArmZ * walkBlend - 0.16 * idleBlend;
      }
      torsoPitch += (0.04 + nod * 0.02) * idleBlend;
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
  return out;
}

/**
 * Complete deterministic resident town simulation: manages navigation grid,
 * road-preferring A* routes, daily schedules, day/night rhythm, festivals,
 * town growth, smooth turning, natural street pauses, and articulated motion.
 */
export class ResidentSimulation {
  readonly agents: ResidentAgent[] = [];
  nav: TownNavGrid | null = null;

  private readonly astar = new GridAStar();
  private readonly pathCache = new Map<string, GridPos[] | null>();
  private navVersion = 0;

  private lastTilesRef: GameState["tiles"] | null = null;
  private lastSeed = Number.NaN;
  private lastMapW = 0;
  private lastMapH = 0;
  private lastTick = -1;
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
      this.agents.push(this.createBlankAgent(i));
    }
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

  private createBlankAgent(slot: number): ResidentAgent {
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
  update(state: GameState, timeSec: number, hour: number): void {
    const safeTime = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
    const normHour = normalizeHour(hour);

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
    this.lastTick = state.tick;

    const hash = computeNavHash(state);
    const navChanged = !this.nav || this.nav.hash !== hash || worldReset;
    if (navChanged) {
      this.navVersion += 1;
      this.nav = buildTownNavGrid(state, this.navVersion, hash);
      this.pathCache.clear();
    }

    const nav = this.nav!;
    this.syncFestivalState(state, safeTime, worldReset);

    if (worldReset) {
      this.resetAllAgents(state, nav, normHour);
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

    this.syncPopulationBounds(state, nav, normHour, hourJump > 0.65);

    const rawDt = Math.max(0, safeTime - this.lastTimeSec);
    this.lastTimeSec = safeTime;

    if (rawDt <= 0) return;

    // Step in bounded increments so smooth turning, gait, and corner checks never overshoot
    let remaining = Math.min(rawDt, MAX_STEP_DT * MAX_CATCHUP_STEPS);
    while (remaining > 1e-6) {
      const dt = Math.min(MAX_STEP_DT, remaining);
      this.stepAgents(nav, dt, normHour);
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
      a.activity = "indoors";
      a.homeHouseId = -1;
      a.path = [];
      a.speed = 0;
    }

    const desired = computeTargetCrowdSize(nav.totalHouseResidents, hour, this.festivalActiveNow);
    if (desired <= 0 || nav.occupiedHouses.length === 0) return;

    const assignedHouses = this.pickHousesForCount(state.seed, nav, desired);
    for (let i = 0; i < assignedHouses.length; i++) {
      const house = assignedHouses[i]!;
      const agent = this.agents[i]!;
      this.initAgentAtHouse(agent, state.seed, house, nav, hour, true);
    }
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
    agent.baseSpeed = 0.72 + nextRand(agent) * 0.24; // 0.72..0.96 tiles/sec
    agent.laneBias = 0.08 + nextRand(agent) * 0.13;
    agent.gaitPhase = nextRand(agent) * Math.PI * 2;
    agent.idleTime = nextRand(agent) * 10;
    agent.pauseCooldownSec = 4 + nextRand(agent) * 10;
    agent.errandLegs = 0;
    agent.headYaw = 0;
    agent.headPitch = 0;

    const startTile = house.access[agent.slot % house.access.length]!;
    const clamped = clampToWalkableCorridor(
      nav,
      startTile.x + (nextRand(agent) - 0.5) * 0.22,
      startTile.y + (nextRand(agent) - 0.5) * 0.22,
    );
    agent.x = clamped.x;
    agent.z = clamped.z;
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
      const wx = prev.x + (cur.x - prev.x) * frac;
      const wz = prev.y + (cur.y - prev.y) * frac;
      const safe = clampToWalkableCorridor(nav, wx, wz);
      agent.x = safe.x;
      agent.z = safe.z;
      agent.pathIndex = idx;
      this.refreshCurrentWaypoint(agent, nav);
      const dx = agent.waypointX - agent.x;
      const dz = agent.waypointZ - agent.z;
      if (dx * dx + dz * dz > 1e-5) {
        agent.yaw = Math.atan2(dx, dz);
        agent.targetYaw = agent.yaw;
      }
      agent.speed = agent.baseSpeed;
    }
  }

  private reconcileTopology(state: GameState, nav: TownNavGrid, hour: number): void {
    for (let i = 0; i < this.agents.length; i++) {
      const agent = this.agents[i]!;
      if (!agent.active) continue;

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
      }

      if (agent.activity === "indoors") continue;

      // If a new building or water edit covered this resident's tile, rescue them cleanly
      if (!isPointOnWalkableSurface(nav, agent.x, agent.z)) {
        const safeTile = findNearestWalkableTile(nav, agent.x, agent.z);
        if (safeTile) {
          const safePt = clampToWalkableCorridor(nav, safeTile.x, safeTile.y);
          agent.x = safePt.x;
          agent.z = safePt.z;
          this.assignNextErrand(agent, nav, hour, false);
        } else {
          agent.activity = "indoors";
          agent.speed = 0;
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
        this.agents[i]!.active = false;
        this.agents[i]!.activity = "indoors";
      }
      return;
    }

    // Count currently outdoor residents
    let outdoorCount = 0;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i]!;
      if (a.active && a.activity !== "indoors") outdoorCount++;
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
      let excess = outdoorCount - desired;
      if (immediateHourShift) {
        // Sudden jump to night: immediately tuck excess residents indoors at home
        for (let i = this.agents.length - 1; i >= 0 && excess > 0; i--) {
          const a = this.agents[i]!;
          if (a.active && a.activity !== "indoors") {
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
  ): { target: BuildingEntryInfo | null; category: DestinationCategory } {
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

    // After 1-2 errands away from home, head back home with groceries/parcels
    const awayFromHome = agent.destBuildingId !== null && agent.destBuildingId !== home?.id;
    if (awayFromHome && home && (agent.errandLegs >= 2 || nextRand(agent) < 0.56)) {
      return { target: home, category: "home" };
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

  private assignNextErrand(
    agent: ResidentAgent,
    nav: TownNavGrid,
    hour: number,
    forceHome: boolean,
  ): void {
    const startTile = findNearestWalkableTile(nav, agent.x, agent.z);
    if (!startTile) {
      agent.activity = "indoors";
      agent.speed = 0;
      return;
    }

    const { target, category } = this.chooseDestination(agent, nav, hour, forceHome);
    let path: GridPos[] | null = null;

    if (target) {
      const curBuilding = agent.destBuildingId !== null ? nav.buildingsById.get(agent.destBuildingId) : undefined;
      const canUseBuildingCache =
        curBuilding !== undefined &&
        Math.hypot(agent.x - curBuilding.centerX, agent.z - curBuilding.centerZ) < 3.5;

      if (canUseBuildingCache) {
        const cached = this.getCachedPath(nav, curBuilding.id, [startTile], target.id, target.access);
        if (cached && cached.length > 0 && Math.abs(cached[0]!.x - startTile.x) + Math.abs(cached[0]!.y - startTile.y) <= 2) {
          path = cached;
        }
      }
      if (!path) {
        path = this.astar.findPath(nav, [startTile], target.access);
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
      agent.prop = propForErrand(propSourceType, category, hour, this.festivalActiveNow, agent);
    }

    agent.path = path;
    agent.pathIndex = 1;
    agent.pathNavVersion = nav.version;
    agent.activity = "walking";
    agent.gesture = "none";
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

    let wx = targetTile.x;
    let wz = targetTile.y;

    if (idx === agent.path.length - 1) {
      // Spread out naturally around a destination stall/doorway tile
      const spreadAngle = hashInt(agent.seed, idx, agent.errandLegs) * 0.001;
      wx += Math.cos(spreadAngle) * 0.2;
      wz += Math.sin(spreadAngle) * 0.2;
    } else if (dx !== 0 || dz !== 0) {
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

  private stepAgents(nav: TownNavGrid, dt: number, hour: number): void {
    const desiredOutdoor = computeTargetCrowdSize(nav.totalHouseResidents, hour, this.festivalActiveNow);
    let currentOutdoor = this.activeVisibleCount;

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i]!;
      if (!a.active || a.activity === "indoors") continue;

      a.idleTime += dt;
      if (a.pauseCooldownSec > 0) a.pauseCooldownSec -= dt;

      if (a.activity === "walking") {
        this.stepWalking(a, nav, dt, hour);
      } else if (a.activity === "pausing") {
        this.stepPausing(a, dt);
      } else {
        // dwelling or celebrating at destination
        const wentIndoors = this.stepDwelling(a, nav, dt, hour, currentOutdoor > desiredOutdoor);
        if (wentIndoors) currentOutdoor--;
      }
    }
  }

  private stepWalking(a: ResidentAgent, nav: TownNavGrid, dt: number, hour: number): void {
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

    const dx = a.waypointX - a.x;
    const dz = a.waypointZ - a.z;
    const dist = Math.hypot(dx, dz);

    if (dist < 0.08) {
      if (a.pathIndex + 1 < a.path.length) {
        a.pathIndex++;
        this.refreshCurrentWaypoint(a, nav);

        // Occasional natural mid-route pause to greet a neighbor or glance at a crossroad
        if (a.pauseCooldownSec <= 0 && a.pathIndex > 1 && a.pathIndex < a.path.length - 1) {
          const neighbor = this.findNearbyResident(a, 0.95);
          if (neighbor || nextRand(a) < 0.045) {
            a.activity = "pausing";
            a.gesture = neighbor ? "chat" : "browse";
            a.timerSec = neighbor ? 2.2 + nextRand(a) * 2.4 : 1.4 + nextRand(a) * 1.8;
            a.pauseCooldownSec = 10 + nextRand(a) * 12;
            if (neighbor) {
              a.targetYaw = Math.atan2(neighbor.x - a.x, neighbor.z - a.z);
            }
            return;
          }
        }
        return;
      }

      // Arrived at destination!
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

      const neighbor = this.findNearbyResident(a, 1.35);
      if (a.activity === "celebrating") {
        a.gesture = "cheer";
      } else if (neighbor) {
        a.gesture = "chat";
      } else if (a.destCategory === "market" || a.destCategory === "civic" || a.destCategory === "social") {
        a.gesture = "browse";
      } else {
        a.gesture = "none";
      }

      if (neighbor) {
        a.targetYaw = Math.atan2(neighbor.x - a.x, neighbor.z - a.z);
      } else {
        a.targetYaw = Math.atan2(a.destFaceX - a.x, a.destFaceZ - a.z);
      }
      return;
    }

    // Smooth turning toward next waypoint
    a.targetYaw = Math.atan2(dx, dz);
    const turnErr = shortestAngleDiff(a.targetYaw, a.yaw);
    const turnRate = 9.5;
    a.yaw += turnErr * (1 - Math.exp(-dt * turnRate));

    // Surface speed modifier (brisk on dressed stone, unhurried on grass or carrying sack)
    const tx = Math.round(a.x);
    const tz = Math.round(a.z);
    const tileCost = isWalkableTile(nav, tx, tz) ? nav.cost[tz * nav.width + tx]! : WALK_COST.grass;
    const surfaceMul = tileCost <= WALK_COST.stone ? 1.12 : tileCost <= WALK_COST.dirt ? 1.0 : 0.86;
    const loadMul = a.prop === "sack" ? 0.9 : isLanternHour(hour) ? 0.92 : 1.0;
    // Slow naturally around sharp turns
    const cornerMul = Math.max(0.45, Math.cos(Math.min(Math.PI * 0.48, Math.abs(turnErr))));
    const targetSpeed = a.baseSpeed * surfaceMul * loadMul * cornerMul;

    a.speed += (targetSpeed - a.speed) * (1 - Math.exp(-dt * 8));
    const stepLen = Math.min(dist, a.speed * dt);
    const nextX = a.x + (dx / dist) * stepLen;
    const nextZ = a.z + (dz / dist) * stepLen;

    // Enforce walkable corridor invariant on every step
    const safe = clampToWalkableCorridor(nav, nextX, nextZ);
    if (isWalkableTile(nav, Math.round(safe.x), Math.round(safe.z))) {
      a.x = safe.x;
      a.z = safe.z;
    }

    // Advance stride phase proportional to actual ground speed
    a.gaitPhase += a.speed * 7.8 * dt;

    // Gentle natural head anticipation toward turns
    const desiredHeadYaw = Math.max(-0.42, Math.min(0.42, turnErr * 0.45));
    a.headYaw += (desiredHeadYaw - a.headYaw) * (1 - Math.exp(-dt * 6));
    a.headPitch += (0 - a.headPitch) * (1 - Math.exp(-dt * 6));
  }

  private stepPausing(a: ResidentAgent, dt: number): void {
    a.speed *= Math.exp(-dt * 12);
    if (a.speed < 0.01) a.speed = 0;

    const turnErr = shortestAngleDiff(a.targetYaw, a.yaw);
    a.yaw += turnErr * (1 - Math.exp(-dt * 6));

    const lookYaw = Math.sin(a.idleTime * 1.45 + a.slot) * 0.34;
    const lookPitch = a.gesture === "chat" ? Math.sin(a.idleTime * 3.1 + a.slot) * 0.1 : 0.04;
    a.headYaw += (lookYaw - a.headYaw) * (1 - Math.exp(-dt * 5));
    a.headPitch += (lookPitch - a.headPitch) * (1 - Math.exp(-dt * 5));

    a.timerSec -= dt;
    if (a.timerSec <= 0) {
      a.activity = "walking";
      a.gesture = "none";
    }
  }

  private stepDwelling(
    a: ResidentAgent,
    nav: TownNavGrid,
    dt: number,
    hour: number,
    overCrowdTarget: boolean,
  ): boolean {
    a.speed *= Math.exp(-dt * 11);
    if (a.speed < 0.01) a.speed = 0;

    const turnErr = shortestAngleDiff(a.targetYaw, a.yaw);
    a.yaw += turnErr * (1 - Math.exp(-dt * 5.5));

    // Expressive idle head movement (glancing around stall, nodding in chat, looking up cheering)
    let lookYaw = Math.sin(a.idleTime * 1.15 + a.slot * 1.9) * 0.38;
    let lookPitch = 0;
    if (a.gesture === "cheer") {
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
        return true;
      }
      this.assignNextErrand(a, nav, hour, overCrowdTarget);
    }
    return false;
  }

  private findNearbyResident(me: ResidentAgent, maxDist: number): ResidentAgent | null {
    const maxSq = maxDist * maxDist;
    for (let i = 0; i < this.agents.length; i++) {
      const other = this.agents[i]!;
      if (other === me || !other.active || other.activity === "indoors") continue;
      const dx = other.x - me.x;
      const dz = other.z - me.z;
      const dSq = dx * dx + dz * dz;
      if (dSq > 0.04 && dSq <= maxSq) return other;
    }
    return null;
  }
}
