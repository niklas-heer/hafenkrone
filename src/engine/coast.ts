import { getTile, isWaterTile } from "./pathfinding.ts";
import type { Facing, GameState } from "./types.ts";

/**
 * How a 2x2 fishery faces the sea. The fishery model is built with its water side
 * along local +Z; `yaw` turns that side toward real water and `boatAlong` is the
 * local X of the adjacent water tile where the rowboat moors.
 */
export interface FisheryWaterLayout {
  yaw: number;
  boatAlong: number;
  hasWater: boolean;
}

/** Edge sides of a 2x2 footprint, in tie-break order (camera-facing south first). */
const FISHERY_SIDES: ReadonlyArray<{
  dx: number;
  dz: number;
  tiles: ReadonlyArray<readonly [number, number]>;
}> = [
  { dx: 0, dz: 1, tiles: [[0, 2], [1, 2]] },
  { dx: 1, dz: 0, tiles: [[2, 0], [2, 1]] },
  { dx: -1, dz: 0, tiles: [[-1, 0], [-1, 1]] },
  { dx: 0, dz: -1, tiles: [[0, -1], [1, -1]] },
];

/** Picks the footprint side with the most open water for a fishery anchored at (x, y). */
export function fisheryWaterLayout(state: GameState, x: number, y: number): FisheryWaterLayout {
  let best: { side: (typeof FISHERY_SIDES)[number]; score: number; tile: readonly [number, number] } | null =
    null;

  for (const side of FISHERY_SIDES) {
    let score = 0;
    let bestTile: readonly [number, number] | null = null;
    let bestTileScore = -1;
    for (const tile of side.tiles) {
      const tx = x + tile[0];
      const ty = y + tile[1];
      if (!isWaterTile(getTile(state, tx, ty))) continue;
      // Open water one step further out keeps the boat clear of a narrow inlet's far shore
      const beyond = isWaterTile(getTile(state, tx + side.dx, ty + side.dz)) ? 1 : 0;
      const tileScore = 2 + beyond;
      score += tileScore;
      if (tileScore > bestTileScore) {
        bestTileScore = tileScore;
        bestTile = tile;
      }
    }
    if (bestTile && (!best || score > best.score)) {
      best = { side, score, tile: bestTile };
    }
  }

  if (!best) return { yaw: 0, boatAlong: 0.5, hasWater: false };

  const yaw = Math.atan2(best.side.dx, best.side.dz);
  // World offset of the mooring tile from the footprint center, projected onto local +X
  const wx = best.tile[0] - 0.5;
  const wz = best.tile[1] - 0.5;
  const along = wx * Math.cos(yaw) - wz * Math.sin(yaw);
  return { yaw, boatAlong: Math.round(along * 2) / 2, hasWater: true };
}

/** The facing a model turned by `yaw` around Y looks towards (0 = +Z, 1 = +X, 2 = -Z, 3 = -X). */
export function facingFromYaw(yaw: number): Facing {
  const turns = Math.round(yaw / (Math.PI / 2));
  return (((turns % 4) + 4) % 4) as Facing;
}

/** The side a fishery at (x, y) turns towards by itself: its best open water, else south. */
export function fisheryCoastFacing(state: GameState, x: number, y: number): Facing {
  return facingFromYaw(fisheryWaterLayout(state, x, y).yaw);
}
