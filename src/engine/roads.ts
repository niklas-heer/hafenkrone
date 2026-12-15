import { isWorkingHub, meetsStreetGrade, streetNetwork } from "./streetNetwork.ts";
import { BUILDING_DEFS } from "./buildings.ts";
import {
  buildingById,
  buildingCenter,
  getBuildingAccessTiles,
  getTile,
  isLandTile,
  markPathsChanged,
  roadKindOf,
} from "./pathfinding.ts";
import { canPlaceBuilding, getBuildingAt, isWithinTerritory, placeBuilding, territoryRadius } from "./simulation.ts";
import type { GameState, GridPos, RoadKind } from "./types.ts";

/** Gold for one fresh street tile of each kind. */
export const ROAD_GOLD: Readonly<Record<RoadKind, number>> = {
  dirt: BUILDING_DEFS.road.cost.gold,
  stone: 12,
};
/** Gold to pave one existing Feldweg tile in place. */
export const ROAD_UPGRADE_GOLD = 8;

export interface RoadPlan {
  from: GridPos;
  to: GridPos | null;
  kind: RoadKind;
  path: GridPos[];
  /** Empty tiles that get a new street. */
  fresh: GridPos[];
  /** Existing Feldweg tiles paved in place (stone plans only). */
  upgrades: GridPos[];
  gold: number;
  /** Planned by `planDepotRoad`, so `buildRoad` revalidates it with the same weights. */
  connection?: true;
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

/** Same rule as `isWithinTerritory` for single tiles, with the sources looked up once. */
function territoryTest(state: GameState): (x: number, y: number) => boolean {
  const sources = state.buildings
    .filter((b) => b.buildProgress >= 100 && BUILDING_DEFS[b.type].influenceRadius !== undefined)
    .map((b) => ({ ...buildingCenter(b), r: territoryRadius(state,b.type) }));
  return (x, y) => sources.some((s) => Math.hypot(s.x - x, s.y - y) <= s.r);
}

// Planner weights per tile, plus one per turn.
interface RoadWeights {
  reuse: number;
  pave: number;
  fresh: (kind: RoadKind) => number;
  turn: number;
}
// Drawn streets: reuse is cheapest, paving a Feldweg costs less than laying new stone,
// and turns cost extra so straight streets win.
const TIDY: RoadWeights = { reuse: 4, pave: 8, fresh: () => 10, turn: 3 };
// A connection favors savings, allowing ten extra steps per gold saved.
const CONNECT: RoadWeights = {
  reuse: 1,
  pave: 1 + 10 * ROAD_UPGRADE_GOLD,
  fresh: (kind: RoadKind) => 1 + 10 * ROAD_GOLD[kind],
  turn: 3,
};

export function planRoad(
  state: GameState,
  from: GridPos,
  to: GridPos | null,
  kind: RoadKind = "dirt",
): RoadPlan {
  return searchRoad(state, from, [to], kind, TIDY);
}

/**
 * A low-cost connection to whichever target it reaches first, found in one
 * search. `to` is that target, or null with an empty path when none can be reached.
 */
export function planDepotRoad(
  state: GameState,
  from: GridPos,
  targets: readonly GridPos[],
  kind: RoadKind,
): RoadPlan {
  const at = ({ x, y }: GridPos): GridPos => ({ x, y });
  return { ...searchRoad(state, at(from), targets.map(at), kind, CONNECT), connection: true };
}

// Bucketed shortest paths. Arrival direction is part of the node so a straight
// street wins over a staircase, even when both pass through the same tile. Targets
// never steer the search, so replanning to the chosen one alone finds the same path.
function searchRoad(
  state: GameState,
  from: GridPos,
  targets: readonly (GridPos | null)[],
  kind: RoadKind,
  weight: RoadWeights,
): RoadPlan {
  const { mapWidth: w, mapHeight: h } = state;
  const starts = roadAccess(state, from);
  const goal = new Map<number, GridPos | null>();
  for (const to of targets) {
    for (const p of to ? roadAccess(state, to) : starts) {
      const index = p.y * w + p.x;
      if (!goal.has(index)) goal.set(index, to);
    }
  }
  const only = targets.length === 1 ? targets[0]! : null;
  const plan: RoadPlan = { from, to: only, kind, path: [], fresh: [], upgrades: [], gold: 0 };
  if (!starts.length || !goal.size) return plan;
  const { reuse, pave, turn } = weight;
  const fresh = weight.fresh(kind);
  const territory = territoryTest(state);
  const dist = new Int32Array(w * h * 5).fill(2147483647);
  const prev = new Int32Array(w * h * 5).fill(-1);
  const weights = new Int16Array(w * h);
  const queue: number[][] = [];
  function weigh(index: number): number {
    const t = state.tiles[index]!;
    if (t.buildingId !== null) {
      const b = buildingById(state, t.buildingId);
      if (b?.type !== "road") return -1;
      return kind === "stone" && roadKindOf(b) === "dirt" ? pave : reuse;
    }
    return isLandTile(t) && territory(t.x, t.y) ? fresh : -1;
  }
  function visit(index: number, dir: number, previous: number, cost: number) {
    const weight = (weights[index] ||= weigh(index));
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
        plan.to = goal.get(i)!;
        for (let k = key; k >= 0; k = prev[k]!) {
          const index = Math.floor(k / 5);
          plan.path.push({ x: index % w, y: Math.floor(index / w) });
        }
        plan.path.reverse();
        for (const p of plan.path) {
          const id = getTile(state, p.x, p.y)?.buildingId ?? null;
          if (id === null) plan.fresh.push(p);
          else if (kind === "stone" && roadKindOf(buildingById(state, id)!) === "dirt") plan.upgrades.push(p);
        }
        plan.gold = plan.fresh.length * ROAD_GOLD[kind] + plan.upgrades.length * ROAD_UPGRADE_GOLD;
        return plan;
      }
      const dir = key % 5;
      const next = (j: number, facing: number) => visit(j, facing, key, d + (dir === 4 || dir === facing ? 0 : turn));
      if (i % w < w - 1) next(i + 1, 0);
      if (i < w * (h - 1)) next(i + w, 1);
      if (i % w > 0) next(i - 1, 2);
      if (i >= w) next(i - w, 3);
    }
  }
  return plan;
}

const same = (a: GridPos[], b: GridPos[]) =>
  a.length === b.length && a.every((p, i) => p.x === b[i]!.x && p.y === b[i]!.y);

/**
 * Revalidate the exact preview, then lay new streets and pave Feldweg in place.
 * No simulation step can run between placements. Reused streets are free and
 * stone is never turned back into Feldweg.
 */
export function buildRoad(state: GameState, plan: RoadPlan): boolean {
  const kind: RoadKind = plan.kind === "stone" ? "stone" : "dirt";
  const tapped = getBuildingAt(state, plan.from.x, plan.from.y);
  if (!plan.to && tapped && tapped.type !== "road") return false;
  if ((!plan.fresh.length && !plan.upgrades?.length) || state.gold < plan.gold) return false;
  if (plan.connection) {
    const hub = plan.to && getBuildingAt(state, plan.to.x, plan.to.y);
    if (!hub || !isWorkingHub(hub) || !tapped || tapped.type === "road") return false;
    // Another market may have opened without changing a single tile of this route.
    const access = streetNetwork(state)(tapped, BUILDING_DEFS[tapped.type].footprint);
    if (meetsStreetGrade(access, kind)) return false;
  }
  const current =
    plan.connection && plan.to
      ? planDepotRoad(state, plan.from, [plan.to], kind)
      : planRoad(state, plan.from, plan.to, kind);
  if (
    current.gold !== plan.gold ||
    !same(current.path, plan.path) ||
    !same(current.fresh, plan.fresh) ||
    !same(current.upgrades, plan.upgrades)
  )
    return false;
  if (current.fresh.some((p) => !canPlaceBuilding(state, "road", p.x, p.y).ok)) return false;
  const extra = ROAD_GOLD[kind] - ROAD_GOLD.dirt;
  for (const p of current.fresh) {
    const placed = placeBuilding(state, "road", p.x, p.y);
    if (placed.ok && kind === "stone") {
      placed.building.roadKind = "stone";
      state.gold -= extra;
    }
  }
  for (const p of current.upgrades) {
    getBuildingAt(state, p.x, p.y)!.roadKind = "stone";
    state.gold -= ROAD_UPGRADE_GOLD;
  }
  markPathsChanged(state);
  return true;
}
