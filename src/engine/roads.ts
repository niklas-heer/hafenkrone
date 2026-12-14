import { BUILDING_DEFS } from "./buildings.ts";
import { getBuildingAccessTiles, getTile, isLandTile } from "./pathfinding.ts";
import { getBuildingAt, isWithinTerritory, placeBuilding } from "./simulation.ts";
import type { GameState, GridPos } from "./types.ts";

export interface RoadPlan {
  from: GridPos;
  to: GridPos | null;
  path: GridPos[];
  fresh: GridPos[];
  gold: number;
}

export function roadAccess(state: GameState, p: GridPos): GridPos[] {
  const b = getBuildingAt(state, p.x, p.y);
  const candidates = b && b.type !== "road" ? getBuildingAccessTiles(state, b) : [p];
  return candidates.filter(({ x, y }) => {
    const t = getTile(state, x, y);
    return (
      t &&
      isLandTile(t) &&
      (t.buildingId === null ? isWithinTerritory(state, x, y) : getBuildingAt(state, x, y)?.type === "road")
    );
  });
}

// Bucketed shortest paths. Arrival direction is part of the node so a straight
// street wins over a staircase, even when both pass through the same tile.
export function planRoad(state: GameState, from: GridPos, to: GridPos | null): RoadPlan {
  const { mapWidth: w, mapHeight: h } = state;
  const starts = roadAccess(state, from);
  const ends = to ? roadAccess(state, to) : starts;
  const goal = new Set(ends.map((p) => p.y * w + p.x));
  const plan: RoadPlan = { from, to, path: [], fresh: [], gold: 0 };
  if (!starts.length || !ends.length) return plan;
  const roadIds = new Set(state.buildings.filter((b) => b.type === "road").map((b) => b.id));
  const dist = new Int32Array(w * h * 5).fill(2147483647);
  const prev = new Int32Array(w * h * 5).fill(-1);
  const weights = new Int8Array(w * h);
  const queue: number[][] = [];
  function visit(index: number, dir: number, previous: number, cost: number) {
    let weight = weights[index]!;
    if (!weight) {
      const t = state.tiles[index]!;
      weight =
        t.buildingId !== null
          ? roadIds.has(t.buildingId)
            ? 4
            : -1
          : isLandTile(t) && isWithinTerritory(state, t.x, t.y)
            ? 10
            : -1;
      weights[index] = weight;
    }
    const key = index * 5 + dir;
    const d = cost + weight;
    if (weight < 0 || dist[key]! <= d) return;
    dist[key] = d;
    prev[key] = previous;
    (queue[d] ??= []).push(key);
  }
  for (const p of starts) visit(p.y * w + p.x, 4, -1, 0);
  for (let d = 0; d < queue.length; d++) {
    for (const key of queue[d] ?? []) {
      if (dist[key] !== d) continue;
      const i = Math.floor(key / 5);
      if (goal.has(i)) {
        for (let k = key; k >= 0; k = prev[k]!) {
          const index = Math.floor(k / 5);
          plan.path.push({ x: index % w, y: Math.floor(index / w) });
        }
        plan.path.reverse();
        plan.fresh = plan.path.filter((p) => getTile(state, p.x, p.y)?.buildingId === null);
        plan.gold = plan.fresh.length * BUILDING_DEFS.road.cost.gold;
        return plan;
      }
      const dir = key % 5;
      const next = (j: number, facing: number) => visit(j, facing, key, d + (dir === 4 || dir === facing ? 0 : 3));
      if (i % w < w - 1) next(i + 1, 0);
      if (i < w * (h - 1)) next(i + w, 1);
      if (i % w > 0) next(i - 1, 2);
      if (i >= w) next(i - w, 3);
    }
  }
  return plan;
}

/** Revalidate the exact preview. No simulation step can run between placements. */
export function buildRoad(state: GameState, plan: RoadPlan): boolean {
  if (!plan.to && getBuildingAt(state, plan.from.x, plan.from.y)) return false;
  if (!plan.fresh.length || state.gold < plan.gold) return false;
  const current = planRoad(state, plan.from, plan.to);
  if (
    current.gold !== plan.gold ||
    current.path.length !== plan.path.length ||
    current.path.some((p, i) => p.x !== plan.path[i]!.x || p.y !== plan.path[i]!.y)
  )
    return false;
  for (const p of current.fresh) placeBuilding(state, "road", p.x, p.y);
  return true;
}
