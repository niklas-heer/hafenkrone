import { getTile, isWaterTile } from "../engine/pathfinding.ts";
import type { GameState } from "../engine/types.ts";

export { fisheryWaterLayout, type FisheryWaterLayout } from "../engine/coast.ts";

/** Preferred lighthouse spot relative to the Kontor center: just off the quay's seaward-east corner. */
const PREFERRED_BEACON = { x: 2.05, z: 1.85 } as const;

/**
 * Lighthouse spots relative to the Kontor center, nearest to the preferred spot first.
 * All lie inside the merchant route's lighthouse keep-out zone east of the quay
 * (offset x 1.5..5.5, y -0.5..4.2), which ships steer around, so no spot meets the
 * dock berth or a ship lane.
 */
export const KONTOR_BEACON_CANDIDATES: ReadonlyArray<{ x: number; z: number }> = (() => {
  const out: Array<{ x: number; z: number }> = [];
  for (let x = PREFERRED_BEACON.x; x <= 4.6; x += 0.5) {
    for (let z = 0.1; z <= 3.65; z += 0.5) {
      out.push({ x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 });
    }
  }
  out.push({ ...PREFERRED_BEACON });
  const d = (c: { x: number; z: number }): number =>
    Math.hypot(c.x - PREFERRED_BEACON.x, c.z - PREFERRED_BEACON.z);
  return out.sort((a, b) => d(a) - d(b));
})();

/** Radius of the lighthouse's stone foundation used for the clearance test. */
const BEACON_FOOTPRINT_RADIUS = 1.0;
const BEACON_RING_SAMPLES = 8;
const CAUSEWAY_STEP = 0.35;

/** Narrow coves carry a smaller tower on the warehouse quay itself. */
export const QUAY_BEACON = { x: 1.05, z: -0.75 } as const;

/** Reserve only water or the Kontor's own footprint so later construction never moves the light. */
export function kontorBeaconOffset(
  state: GameState,
  kontorCenter: { x: number; y: number },
  kontorId: number,
): { x: number; z: number } {
  const available = (x: number, z: number): boolean => {
    const tile = getTile(state, Math.round(kontorCenter.x + x), Math.round(kontorCenter.y + z));
    return tile?.buildingId === kontorId || (tile?.buildingId === null && isWaterTile(tile));
  };

  candidate: for (const { x, z } of KONTOR_BEACON_CANDIDATES) {
    if (!available(x, z)) continue;
    for (let i = 0; i < BEACON_RING_SAMPLES; i++) {
      const a = (i / BEACON_RING_SAMPLES) * Math.PI * 2;
      if (!available(x + Math.cos(a) * BEACON_FOOTPRINT_RADIUS, z + Math.sin(a) * BEACON_FOOTPRINT_RADIUS)) {
        continue candidate;
      }
    }
    const sx = Math.min(1.2, x);
    const sz = Math.min(1.2, z);
    const steps = Math.ceil(Math.hypot(x - sx, z - sz) / CAUSEWAY_STEP);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (!available(sx + (x - sx) * t, sz + (z - sz) * t)) continue candidate;
    }
    return { x, z };
  }
  return QUAY_BEACON;
}
