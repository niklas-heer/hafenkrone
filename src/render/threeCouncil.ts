import { buildCraftLandmark } from "./threeCouncilCraft.ts";
import { buildGardenLandmark } from "./threeCouncilGarden.ts";
import { buildSailLandmark } from "./threeCouncilSail.ts";
import type { AnimatedModel } from "./threeModels.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

export const COUNCIL_THREADS = ["garden", "craft", "sail"] as const;
export type CouncilThread = (typeof COUNCIL_THREADS)[number];
export type CouncilChoice = 0 | 1;

function clampLevel(level: number): 1 | 2 | 3 | 4 {
  return Number.isFinite(level) ? (Math.min(4, Math.max(1, Math.round(level))) as 1 | 2 | 3 | 4) : 1;
}

/**
 * Builds one of Hafenkrone's three animated open-water resident council landmarks
 * (`garden`, `craft`, or `sail`), growing across 4 distinct ornate stages (`level` 1..4)
 * with two meaningful visual/exhibit variants (`choice` 0 | 1).
 *
 * - Positioned around local water `y = 0`, grounded below waterline, facade facing `+z`
 * - Strictly contained within `±1.85` world X,Z across all animation phases
 * - Uses exclusively shared materials from `PaintedMaterialBank` (zero allocations/mutations)
 * - Fixed parts share one mesh per material. Small fittings are left out when the whole island is in view
 * - Deterministic, zero-allocation animation from supplied `timeSec` alone
 */
export function buildCouncilLandmark(
  mats: PaintedMaterialBank,
  thread: CouncilThread,
  level: number,
  choice: CouncilChoice,
): AnimatedModel {
  const safeLevel = clampLevel(level);
  const safeChoice = choice === 1 ? 1 : 0;

  switch (thread) {
    case "garden":
      return buildGardenLandmark(mats, safeLevel, safeChoice);
    case "craft":
      return buildCraftLandmark(mats, safeLevel, safeChoice);
    case "sail":
      return buildSailLandmark(mats, safeLevel, safeChoice);
  }
}
