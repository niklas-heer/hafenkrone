import { getSimulationBackend } from "./backend.ts";
import { BUILDING_DEFS } from "./buildings.ts";
import type { Building, GameState, GridPos, RoadKind, Tile } from "./types.ts";

const DIRS: readonly GridPos[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

/** Cart step costs on the fine grid: paved streets are cheapest, open ground dearest. */
export const PATH_COST = { stone: 1, dirt: 2, ground: 6 } as const;
/**
 * `maxCost` arguments keep their classic units (Feldweg 1, open ground 3), so the
 * reach of every existing route search stays the same on towns without stone streets.
 */
const CLASSIC_UNIT = PATH_COST.dirt;

export function getTile(state: GameState, x: number, y: number): Tile | undefined {
  if (x < 0 || y < 0 || x >= state.mapWidth || y >= state.mapHeight) {
    return undefined;
  }
  return state.tiles[y * state.mapWidth + x];
}

export function isLandTile(tile: Tile | undefined): boolean {
  return (
    tile !== undefined &&
    (tile.terrain === "sand" || tile.terrain === "grass" || tile.terrain === "forest")
  );
}

export function isWaterTile(tile: Tile | undefined): boolean {
  return (
    tile !== undefined &&
    (tile.terrain === "deep_water" || tile.terrain === "shallow_water")
  );
}

export function buildingCenter(b: Building): { x: number; y: number } {
  const fp = BUILDING_DEFS[b.type].footprint;
  return {
    x: b.x + (fp - 1) / 2,
    y: b.y + (fp - 1) / 2,
  };
}

/** Missing or unknown kinds are the classic Feldweg. */
export function roadKindOf(b: Building): RoadKind {
  return b.roadKind === "stone" ? "stone" : "dirt";
}

// Id lookups are cached per buildings array. Ids are never reused within a town, so a
// hit stays valid; a miss (new building) or a replaced array rebuilds the map.
const lookups = new WeakMap<Building[], Map<number, Building>>();

export function buildingById(state: GameState, id: number): Building | undefined {
  let map = lookups.get(state.buildings);
  let found = map?.get(id);
  if (found?.id === id) return found;
  map = new Map(state.buildings.map((b) => [b.id, b]));
  lookups.set(state.buildings, map);
  found = map.get(id);
  return found;
}

const revisions = new WeakMap<GameState, number>();

/**
 * Bumped whenever routes change without a building being placed or demolished
 * (street upgrades, moved houses), so cached cart routes can be dropped.
 */
export function pathRevision(state: GameState): number {
  return revisions.get(state) ?? 0;
}

export function markPathsChanged(state: GameState): void {
  revisions.set(state, pathRevision(state) + 1);
}

/**
 * Returns walkable perimeter tiles immediately bordering a multi-tile building,
 * prioritizing adjacent 1x1 roads so carriers step right onto the street.
 */
export function getBuildingAccessTiles(state: GameState, b: Pick<Building, "type" | "x" | "y">): GridPos[] {
  const fp = BUILDING_DEFS[b.type].footprint;
  const roads: GridPos[] = [];
  const open: GridPos[] = [];

  for (let dy = -1; dy <= fp; dy++) {
    for (let dx = -1; dx <= fp; dx++) {
      // Perimeter only (exclude interior and corners)
      const inX = dx >= 0 && dx < fp;
      const inY = dy >= 0 && dy < fp;
      if (inX === inY) continue;
      const tx = b.x + dx;
      const ty = b.y + dy;
      const tile = getTile(state, tx, ty);
      if (!isLandTile(tile) || !tile) continue;
      if (tile.buildingId === null) {
        open.push({ x: tx, y: ty });
      } else {
        const nb = buildingById(state, tile.buildingId);
        if (nb?.type === "road" || nb?.type === "market" || nb?.type === "kontor") {
          roads.push({ x: tx, y: ty });
        }
      }
    }
  }

  return roads.length > 0 ? [...roads, ...open] : open;
}

// Reused search buffers: a generation stamp replaces clearing them on every query.
let size = 0;
let dist = new Int32Array(0);
let prev = new Int32Array(0);
let seen = new Uint32Array(0);
let goalMark = new Uint32Array(0);
let generation = 0;

function beginSearch(tiles: number): number {
  if (tiles > size) {
    size = tiles;
    dist = new Int32Array(tiles);
    prev = new Int32Array(tiles);
    seen = new Uint32Array(tiles);
    goalMark = new Uint32Array(tiles);
    generation = 0;
  }
  if (++generation >= 0xffffffff) {
    seen.fill(0);
    goalMark.fill(0);
    generation = 1;
  }
  return generation;
}

/**
 * Cheapest 4-way walk from any start tile to any goal tile. Streets and open land
 * are walkable; other buildings only as a goal. Optional per-tile penalties
 * add fine-grid cost on entry. The route budget stays in classic units
 * (Feldweg 1, ground 3, stone street ½); equal-cost ties keep discovery order.
 */
export function findTilePath(
  state: GameState,
  starts: readonly GridPos[],
  goals: readonly GridPos[],
  maxCost = 72,
  penalties?: Uint8Array,
): GridPos[] | null {
  const backend = getSimulationBackend();
  if (backend) {
    return backend.findTilePath(state, starts, goals, maxCost, penalties, pathRevision(state));
  }
  return findTilePathReference(state, starts, goals, maxCost, penalties);
}

/** Pure TypeScript reference implementation of `findTilePath`. */
export function findTilePathReference(
  state: GameState,
  starts: readonly GridPos[],
  goals: readonly GridPos[],
  maxCost = 72,
  penalties?: Uint8Array,
): GridPos[] | null {
  const width = state.mapWidth;
  const height = state.mapHeight;
  if (starts.length === 0 || goals.length === 0) return null;
  const gen = beginSearch(width * height);
  const limit = maxCost * CLASSIC_UNIT;
  const inside = (p: GridPos) => p.x >= 0 && p.y >= 0 && p.x < width && p.y < height;

  for (const g of goals) if (inside(g)) goalMark[g.y * width + g.x] = gen;
  const buckets: number[][] = [];
  for (const s of starts) {
    if (!inside(s)) continue;
    const k = s.y * width + s.x;
    if (seen[k] === gen && dist[k] === 0) continue;
    seen[k] = gen;
    dist[k] = 0;
    prev[k] = -1;
    (buckets[0] ??= []).push(k);
  }

  for (let d = 0; d < buckets.length; d++) {
    const bucket = buckets[d];
    if (!bucket) continue;
    for (const k of bucket) {
      if (dist[k] !== d) continue;
      if (goalMark[k] === gen) {
        const path: GridPos[] = [];
        for (let c = k; c >= 0; c = prev[c]!) path.push({ x: c % width, y: Math.floor(c / width) });
        return path.reverse();
      }
      if (d >= limit) continue;
      const x = k % width;
      const y = (k - x) / width;
      for (const dir of DIRS) {
        const nx = x + dir.x;
        const ny = y + dir.y;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const n = ny * width + nx;
        const tile = state.tiles[n];
        if (!isLandTile(tile) || !tile) continue;
        let step: number = PATH_COST.ground;
        if (tile.buildingId !== null) {
          const b = buildingById(state, tile.buildingId);
          if (b?.type === "road") step = PATH_COST[roadKindOf(b)];
          else if (goalMark[n] === gen) step = PATH_COST.dirt;
          else continue;
        }
        const next = d + step + (penalties?.[n] ?? 0);
        if (next > limit || (seen[n] === gen && next >= dist[n]!)) continue;
        seen[n] = gen;
        dist[n] = next;
        prev[n] = k;
        (buckets[next] ??= []).push(n);
      }
    }
  }
  return null;
}

/**
 * Finds the cheapest 4-way street path on the fine square grid between two buildings.
 * Prefers stone streets, then Feldweg, over open grass (1 : 2 : 6).
 */
export function findBuildingPath(
  state: GameState,
  from: Building,
  to: Building,
  maxCost = 72,
): GridPos[] | null {
  const path = findTilePath(
    state,
    getBuildingAccessTiles(state, from),
    getBuildingAccessTiles(state, to),
    maxCost,
  );
  if (path?.length === 1) {
    // Adjacent buildings share an access tile: add target center so carrier visibly walks across
    const tc = buildingCenter(to);
    path.push({ x: Math.round(tc.x), y: Math.round(tc.y) });
  }
  return path;
}
