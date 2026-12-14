import { hexNeighbors } from "./hex.ts";
import type { GameState, GridPos, Tile } from "./types.ts";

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

/**
 * Finds the shortest 6-way hex path for a carrier between two buildings.
 * Strongly prefers hex roads (cost 1) over open meadow (cost 3) so optimizing
 * road layouts visibly accelerates deliveries.
 */
export function findCartPath(
  state: GameState,
  start: GridPos,
  goal: GridPos,
  maxCost = 48,
): GridPos[] | null {
  const width = state.mapWidth;
  const key = (x: number, y: number): number => y * width + x;

  const buildingById = new Map(state.buildings.map((b) => [b.id, b]));
  const startKey = key(start.x, start.y);
  const goalKey = key(goal.x, goal.y);

  const dist = new Map<number, number>([[startKey, 0]]);
  const prev = new Map<number, number>();
  const queue: Array<{ x: number; y: number; cost: number }> = [
    { x: start.x, y: start.y, cost: 0 },
  ];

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
    if (currentKey === goalKey) {
      const path: GridPos[] = [];
      let cursor: number | undefined = goalKey;
      while (cursor !== undefined) {
        path.push({ x: cursor % width, y: Math.floor(cursor / width) });
        cursor = prev.get(cursor);
      }
      path.reverse();
      return path;
    }

    if (current.cost > (dist.get(currentKey) ?? Infinity)) continue;
    if (current.cost >= maxCost) continue;

    for (const n of hexNeighbors(current.x, current.y)) {
      const tile = getTile(state, n.x, n.y);
      if (!isLandTile(tile) || !tile) continue;

      const nKey = key(n.x, n.y);
      let stepCost = 3; // walking across grass/sand
      if (nKey === goalKey) {
        stepCost = 1;
      } else if (tile.buildingId !== null) {
        const b = buildingById.get(tile.buildingId);
        if (b?.type === "road" || b?.type === "market" || b?.type === "kontor") {
          stepCost = 1;
        } else {
          // Route cleanly around other structures
          continue;
        }
      }

      const nextCost = current.cost + stepCost;
      if (nextCost < (dist.get(nKey) ?? Infinity) && nextCost <= maxCost) {
        dist.set(nKey, nextCost);
        prev.set(nKey, currentKey);
        queue.push({ x: n.x, y: n.y, cost: nextCost });
      }
    }
  }

  return null;
}
