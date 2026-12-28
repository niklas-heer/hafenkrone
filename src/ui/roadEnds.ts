/** Which end of a planned road the player holds, and where it can go. Pure screen and tile maths. */
import { roadAccess, planRoad, type RoadPlan } from "../engine/roads.ts";
import { getBuildingAt, isWithinTerritory } from "../engine/simulation.ts";
import { getTile, isLandTile } from "../engine/pathfinding.ts";
import type { GameState, GridPos, RoadKind } from "../engine/types.ts";
import { DE } from "../i18n/de.ts";
import { PLAN } from "../i18n/planning.ts";
import { groundToScreen } from "../render/cameraNavigation.ts";
import type { Camera3D } from "../render/threeRenderer.ts";

export type RoadEnd = "from" | "to";

/** Reach around a marker in CSS pixels: a 52 px target for a finger, the drawn 40 px disc for a mouse. */
const TOUCH_REACH = 26;
const MOUSE_REACH = 20;

export interface ScreenPoint {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The tile that carries the marker. At a building this is the doorstep where the road begins. */
export function endTile(plan: RoadPlan, end: RoadEnd): GridPos | null {
  if (end === "from") return plan.path[0] ?? plan.from;
  return plan.to && (plan.path.at(-1) ?? plan.to);
}

/**
 * The end under the pointer, or null. The closer one wins, so both stay reachable on a short road.
 * Suggested connections keep their ends, and an unfinished route has none to move yet.
 */
export function roadEndAt(plan: RoadPlan | null, cam: Camera3D, p: ScreenPoint, touch: boolean): RoadEnd | null {
  if (!plan?.to || plan.connection) return null;
  let best: RoadEnd | null = null;
  let reach = touch ? TOUCH_REACH : MOUSE_REACH;
  for (const end of ["from", "to"] as const) {
    const tile = endTile(plan, end)!;
    const at = groundToScreen(cam, tile.x, tile.y, p.w, p.h);
    // A marker beyond the edge is out of sight, so a touch there means the map.
    const visible = at && at.x >= 0 && at.x <= p.w && at.y >= 0 && at.y <= p.h;
    const distance = visible ? Math.hypot(at.x - p.x, at.y - p.y) : Infinity;
    if (distance <= reach) {
      best = end;
      reach = distance;
    }
  }
  return best;
}

/** Plans the route again with one end on a new tile. The other end stays where it is. */
export function moveRoadEnd(state: GameState, plan: RoadPlan, end: RoadEnd, tile: GridPos, kind: RoadKind): RoadPlan {
  return end === "from" ? planRoad(state, tile, plan.to, kind) : planRoad(state, plan.from, tile, kind);
}

/** The nearest tile where a road can begin, for a first tap that just missed. Reaches about a fingertip. */
export function nearestRoadStart(state: GameState, cam: Camera3D, p: ScreenPoint, world: { x: number; z: number }): GridPos | null {
  const a = groundToScreen(cam, world.x - 0.5, world.z, p.w, p.h);
  const b = groundToScreen(cam, world.x + 0.5, world.z, p.w, p.h);
  if (!a || !b) return null;
  const reach = Math.max(1.5, Math.min(4, 30 / Math.max(1, Math.hypot(b.x - a.x, b.y - a.y))));
  const tiles: (GridPos & { d: number })[] = [];
  for (let y = Math.ceil(world.z - reach); y <= world.z + reach; y++) {
    for (let x = Math.ceil(world.x - reach); x <= world.x + reach; x++) {
      const d = Math.hypot(x - world.x, y - world.z);
      if (d <= reach) tiles.push({ x, y, d });
    }
  }
  const hit = tiles.sort((m, n) => m.d - n.d).find((tile) => roadAccess(state, tile).length > 0);
  return hit ? { x: hit.x, y: hit.y } : null;
}

/** Why a road cannot begin or end on this tile, or null when it can. */
export function roadEndIssue(state: GameState, pos: GridPos, end: RoadEnd): { title: string; hint: string } | null {
  if (roadAccess(state, pos).length) return null;
  const T = PLAN.roadIssue;
  const start = end === "from" ? PLAN.startIssue : null;
  const tile = getTile(state, pos.x, pos.y);
  if (!tile) return { title: start?.bounds ?? T.boundsTitle, hint: T.boundsHint };
  if (!isLandTile(tile)) return { title: start?.water ?? T.waterTitle, hint: T.waterHint };
  const building = getBuildingAt(state, pos.x, pos.y);
  if (building && building.type !== "road") {
    const name = building.type === "house" ? DE.tierHouse[building.tier] : DE.buildings[building.type].name;
    return { title: T.buildingBlockedTitle(name), hint: T.buildingBlockedHint };
  }
  if (!isWithinTerritory(state, pos.x, pos.y)) return { title: start?.territory ?? T.territoryTitle, hint: T.territoryHint };
  return null;
}
