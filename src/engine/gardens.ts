import { within } from "./coverage.ts";
import { BUILDING_DEFS } from "./buildings.ts";
import { buildingCenter } from "./pathfinding.ts";
import type { BuildingType, GameState, GridPos } from "./types.ts";

export const GARDENS = ["rose_garden", "linden", "fountain"] as const satisfies readonly BuildingType[];
export type GardenType = (typeof GARDENS)[number];

const KIND_BONUS = 2;
const TRIO_BONUS = 3;

export interface GardenImpact {
  /** Finished homes in range. */
  nearby: number;
  /** Homes that gain this kind here, i.e. no other working park already provides it. */
  improved: number;
  /** Improved homes that thereby reach the full trio. */
  completed: number;
  /** Ids of the improved homes. */
  ids: number[];
}

export function isGarden(type: string): type is GardenType {
  return (GARDENS as readonly string[]).includes(type);
}

function center(type: BuildingType, pos: GridPos): GridPos {
  const offset = (BUILDING_DEFS[type].footprint - 1) / 2;
  return { x: pos.x + offset, y: pos.y + offset };
}

function inRange(type: GardenType, garden: GridPos, home: GridPos): boolean {
  return within(garden.x - home.x, garden.y - home.y, BUILDING_DEFS[type].serviceRadius ?? 0);
}

/** Test the exact footprint centers, including for a planned or paused garden. */
export function gardenReaches(type: GardenType, plot: GridPos, house: GridPos): boolean {
  return inRange(type, center(type, plot), center("house", house));
}

/** A plan started from a letter keeps the same target until the player leaves the tool. */
export function fitsGardenPlan(state: GameState, type: BuildingType, plot: GridPos, homeId?: number): boolean {
  if (homeId === undefined || !isGarden(type)) return true;
  const home = state.buildings.find(b => b.id === homeId);
  return !!home && home.type === "house" && home.buildProgress >= 100 && gardenReaches(type, plot, home);
}

/** Collects the working parks once; the returned lookup takes a house's top-left tile. */
export function gardenCoverage(
  state: GameState,
  excludeId?: number,
): (house: GridPos) => { kinds: GardenType[]; bonus: number } {
  const parks = GARDENS.map((type) => ({
    type,
    centers: state.buildings
      .filter((b) => b.type === type && b.id !== excludeId && b.buildProgress >= 100 && !b.paused && !b.onFire)
      .map(buildingCenter),
  }));
  return (house) => {
    const home = center("house", house);
    const kinds = parks.filter((p) => p.centers.some((c) => inRange(p.type, c, home))).map((p) => p.type);
    return { kinds, bonus: kinds.length * KIND_BONUS + (kinds.length === GARDENS.length ? TRIO_BONUS : 0) };
  };
}

/** Surveys the homes once; the returned lookup rates any top-left tile for this kind of park. */
export function gardenPlanner(
  state: GameState,
  type: GardenType,
  excludeId?: number,
): (pos: GridPos) => GardenImpact {
  const coverage = gardenCoverage(state, excludeId);
  const homes = state.buildings
    .filter((b) => b.type === "house" && b.buildProgress >= 100)
    .map((b) => {
      const { kinds } = coverage(b);
      const gains = !kinds.includes(type);
      return { id: b.id, center: buildingCenter(b), gains, completes: gains && kinds.length === GARDENS.length - 1 };
    });
  return (pos) => {
    const site = center(type, pos);
    const nearby = homes.filter((h) => inRange(type, site, h.center));
    const improved = nearby.filter((h) => h.gains);
    return {
      nearby: nearby.length,
      improved: improved.length,
      completed: improved.filter((h) => h.completes).length,
      ids: improved.map((h) => h.id),
    };
  };
}

/** What a park here adds over all other parks. Pass its own id when inspecting an existing one. */
export function gardenImpact(state: GameState, type: GardenType, pos: GridPos, excludeId?: number): GardenImpact {
  return gardenPlanner(state, type, excludeId)(pos);
}

/** Total satisfaction an impact is worth, for ranking sites. */
export function gardenGain({ improved, completed }: GardenImpact): number {
  return improved * KIND_BONUS + completed * TRIO_BONUS;
}
