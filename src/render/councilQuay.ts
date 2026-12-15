import type { GameState } from "../engine/types.ts";
import type { Thread } from "../engine/neighborhood.ts";
import { merchantPosition } from "../engine/merchantRoute.ts";

// The bay extends past the land grid. Leave room for the merchant's hull, the
// exhibition and all seven fleet lanes. On old maps a headland can occupy the
// usual site, so continue past the last land and the shipping lane there.
export function councilQuay(state: GameState, thread: Thread) {
  const quay = state.buildings.find((b) => b.type === "kontor")!;
  const x = quay.x + { garden: 8, craft: 12.5, sail: 17 }[thread];
  let y = quay.y + 3.8;
  const clear = (z: number) => {
    for (let i = Math.max(0, Math.floor(z - 2.5)); i <= Math.min(state.mapHeight - 1, z + 2.5); i++) {
      for (let j = Math.floor(x - 2.5); j <= Math.min(state.mapWidth - 1, x + 2.5); j++) {
        if (!state.tiles[i * state.mapWidth + j]!.terrain.endsWith("water")) return false;
      }
    }
    for (const phase of ["approaching", "departing"] as const) {
      for (let n = 0; n <= 90; n++) {
        const p = merchantPosition(state, phase, n / 90);
        if (Math.abs(x - p.x) < 4.4 && Math.abs(z - p.y) < 3.15) return false;
      }
    }
    return true;
  };
  if (!clear(y)) {
    y = quay.y + 12;
    while (y < state.mapHeight + 4 && !clear(y)) y++;
    if (state.expedition && y > quay.y + 11 && x < quay.x + 15) y = Math.max(y, quay.y + 21);
  }
  return { x, y };
}
