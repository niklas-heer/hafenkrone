import { encodeFrontierSeed, FRONTIER_SHAPES } from "./frontiers.ts";

// Each chapter pairs a different guild with ten local economies. Keep IDs stable for old journals.
export const CAMPAIGN_BASE = 2_010_000_000;
export const CHAPTERS = 10;
export const STAGES = 5;
export const DESTINATIONS = CHAPTERS * 10;

export function missionIndex(seed: number): number | null {
  const id = seed - CAMPAIGN_BASE;
  return Number.isInteger(id) && id >= 0 && id < DESTINATIONS ? id : null;
}

export function chartSeed(id: number): number {
  return encodeFrontierSeed({
    shape: FRONTIER_SHAPES[(id + Math.floor(id / 10) * 2) % 5]!,
    size: id % 10 >= 7 ? 160 : 128,
    number: 1471 + id * 3571,
  });
}
