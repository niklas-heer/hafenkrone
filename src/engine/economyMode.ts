import type { GameState } from "./types.ts";

export const MODES = ["cozy", "classic", "challenge"] as const;
export type Mode = (typeof MODES)[number];
export function isMode(value: unknown): value is Mode {
  return MODES.some((m) => m === value);
}

// Reserves are granted at founding only. An absent mode is the original economy.
export const POLICIES = {
  cozy: { gold: 4200, wood: 64, tools: 38, fish: 32, upkeep: 0.7, limit: 64 },
  classic: { gold: 2400, wood: 38, tools: 24, fish: 16, upkeep: 1, limit: 34 },
  challenge: { gold: 1850, wood: 32, tools: 20, fish: 12, upkeep: 1.2, limit: 23 },
} as const;

export function upkeepShare(mode: Mode | undefined, cost: number) {
  return mode ? cost * POLICIES[mode].upkeep : cost;
}

export function operatingCosts(mode: Mode | undefined, cost: number) {
  return Math.round(upkeepShare(mode,cost));
}

export function householdShare(mode: Mode | undefined, balance: number) {
  if (!mode) return Math.floor(Math.max(0, balance - 50) * 0.9);
  if (balance <= 0) return 0;
  // Charge operating costs first. The town retains a diminishing fraction
  // of additional domestic income. Export profits are outside this calculation.
  const limit = POLICIES[mode].limit;
  const growth =
    Math.sqrt(Math.max(0, balance - 90)) * (mode === "cozy" ? 1 : mode === "classic" ? 0.65 : 0.47);
  return balance - Math.round((balance * limit) / (limit + balance) + growth);
}

export function foundingStock(mode: GameState["mode"]) {
  const { gold, wood, tools, fish } = POLICIES[mode ?? "classic"];
  return { gold, wood, tools, fish };
}
