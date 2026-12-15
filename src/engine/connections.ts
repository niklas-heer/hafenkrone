import { BUILDING_DEFS } from "./buildings.ts";
import { buildingById } from "./pathfinding.ts";
import { planDepotRoad, type RoadPlan } from "./roads.ts";
import { isRoadHub, isWorkingHub, meetsStreetGrade, streetNetwork } from "./streetNetwork.ts";
import type { Building, GameState, RoadKind } from "./types.ts";

/**
 * Weakest stretch on the best continuous street from this building to any working
 * market or Kontor. Null without one, and for streets and hubs themselves.
 */
export function buildingAccess(state: GameState, building: Building): RoadKind | null {
  if (building.type === "road" || isRoadHub(building)) return null;
  return streetNetwork(state)(building, BUILDING_DEFS[building.type].footprint);
}

/**
 * Low-cost road of at least `kind` from a building to any working market or Kontor,
 * ready for `buildRoad`. The plan may cost more than the treasury holds. Null when
 * the building is already served at that level, needs no link or cannot be reached.
 */
export function planConnection(state: GameState, buildingId: number, kind: RoadKind): RoadPlan | null {
  const building = buildingById(state, buildingId);
  if (!building || building.type === "road" || isRoadHub(building)) return null;
  const access = buildingAccess(state, building);
  if (meetsStreetGrade(access, kind)) return null;
  const plan = planDepotRoad(state, building, state.buildings.filter(isWorkingHub), kind);
  return plan.path.length ? plan : null;
}
