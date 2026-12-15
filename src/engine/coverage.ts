import { BUILDING_DEFS } from "./buildings.ts";
import { buildingCenter } from "./pathfinding.ts";
import type { BuildingType, GameState } from "./types.ts";

/** Same answer as `Math.hypot(dx, dy) <= radius`, which only settles the exact rim. */
export function within(dx: number, dy: number, radius: number): boolean {
  const square = dx * dx + dy * dy;
  const limit = radius * radius;
  if (square > limit * (1 + 1e-9)) return false;
  return square < limit * (1 - 1e-9) || Math.hypot(dx, dy) <= radius;
}

/**
 * Collects the working providers once, for many `isCoveredBy` questions in a row.
 * A snapshot: ask again after a building opens, closes, burns or moves.
 */
export function serviceCoverage(state: GameState, ...types: BuildingType[]): (x: number, y: number) => boolean {
  const providers: { x: number; y: number; radius: number }[] = [];
  for (const b of state.buildings) {
    if (!types.includes(b.type) || b.buildProgress < 100 || b.onFire || b.paused) continue;
    providers.push({ ...buildingCenter(b), radius: BUILDING_DEFS[b.type].serviceRadius ?? 0 });
  }
  return (x, y) => {
    for (const p of providers) if (within(p.x - x, p.y - y, p.radius)) return true;
    return false;
  };
}
