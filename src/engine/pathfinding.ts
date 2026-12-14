import { BUILDING_DEFS } from "./buildings.ts";
import type { Building, GameState, GridPos, Tile } from "./types.ts";

const DIRS: readonly GridPos[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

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

/**
 * Returns walkable perimeter tiles immediately bordering a multi-tile building,
 * prioritizing adjacent 1x1 Feldweg roads so carriers step right onto the street.
 */
export function getBuildingAccessTiles(state: GameState, b: Building): GridPos[] {
  const fp = BUILDING_DEFS[b.type].footprint;
  const buildingById = new Map(state.buildings.map((item) => [item.id, item]));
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
        const nb = buildingById.get(tile.buildingId);
        if (nb?.type === "road" || nb?.type === "market" || nb?.type === "kontor") {
          roads.push({ x: tx, y: ty });
        }
      }
    }
  }

  return roads.length > 0 ? [...roads, ...open] : open;
}

/**
 * Finds the shortest 4-way street path on the fine square grid between two multi-tile buildings.
 * Strongly prefers 1x1 Feldweg roads (cost 1) over open grass (cost 3).
 */
export function findBuildingPath(
  state: GameState,
  from: Building,
  to: Building,
  maxCost = 72,
): GridPos[] | null {
  const width = state.mapWidth;
  const key = (x: number, y: number): number => y * width + x;

  const buildingById = new Map(state.buildings.map((b) => [b.id, b]));
  const starts = getBuildingAccessTiles(state, from);
  const goals = new Set(getBuildingAccessTiles(state, to).map((p) => key(p.x, p.y)));
  if (starts.length === 0 || goals.size === 0) return null;

  const dist = new Map<number, number>();
  const prev = new Map<number, number>();
  const queue: Array<{ x: number; y: number; cost: number }> = [];

  for (const s of starts) {
    const k = key(s.x, s.y);
    dist.set(k, 0);
    queue.push({ x: s.x, y: s.y, cost: 0 });
  }

  while (queue.length > 0) {
    let bestIdx = 0;
    for (let i = 1; i < queue.length; i++) {
      if ((queue[i]?.cost ?? Infinity) < (queue[bestIdx]?.cost ?? Infinity)) {
        bestIdx = i;
      }
    }
    const current = queue.splice(bestIdx, 1)[0];
    if (!current) break;

    const currentKey = key(current.x, current.y);
    if (goals.has(currentKey)) {
      const path: GridPos[] = [];
      let cursor: number | undefined = currentKey;
      while (cursor !== undefined) {
        path.push({ x: cursor % width, y: Math.floor(cursor / width) });
        cursor = prev.get(cursor);
      }
      path.reverse();
      if (path.length === 1) {
        // Adjacent buildings share an access tile: add target center so carrier visibly walks across
        const tc = buildingCenter(to);
        path.push({ x: Math.round(tc.x), y: Math.round(tc.y) });
      }
      return path;
    }

    if (current.cost > (dist.get(currentKey) ?? Infinity)) continue;
    if (current.cost >= maxCost) continue;

    for (const dir of DIRS) {
      const nx = current.x + dir.x;
      const ny = current.y + dir.y;
      const tile = getTile(state, nx, ny);
      if (!isLandTile(tile) || !tile) continue;

      const nKey = key(nx, ny);
      let stepCost = 3;
      if (tile.buildingId !== null) {
        const b = buildingById.get(tile.buildingId);
        if (b?.type === "road") {
          stepCost = 1;
        } else if (goals.has(nKey)) {
          stepCost = 1;
        } else {
          continue;
        }
      }

      const nextCost = current.cost + stepCost;
      if (nextCost < (dist.get(nKey) ?? Infinity) && nextCost <= maxCost) {
        dist.set(nKey, nextCost);
        prev.set(nKey, currentKey);
        queue.push({ x: nx, y: ny, cost: nextCost });
      }
    }
  }

  return null;
}
