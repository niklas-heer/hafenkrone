/**
 * Voyages: the named islands a player can sail to, and the lasting achievements and
 * ranks that carry over between them. Everything here is pure: progress is a plain
 * value that the caller stores and passes back in.
 */
import { GARDENS, gardenCoverage } from "./gardens.ts";
import { getHarborStage, HARBOR_STAGE_COUNT } from "./harbor.ts";
import { VOYAGE_SEEDS } from "./mapgen.ts";
import type { BuildingType, GameState } from "./types.ts";

export interface Island {
  id: string;
  seed: number;
  /** Total XP needed before the island can be chosen. */
  unlockAt: number;
}

export const ISLANDS: readonly Island[] = [
  { id: "heimat", seed: 1492, unlockAt: 0 },
  { id: "bucht", seed: VOYAGE_SEEDS.bucht, unlockAt: 0 },
  { id: "wald", seed: VOYAGE_SEEDS.wald, unlockAt: 50 },
  { id: "riff", seed: VOYAGE_SEEDS.riff, unlockAt: 130 },
  { id: "krone", seed: VOYAGE_SEEDS.krone, unlockAt: 240 },
];

export interface Achievement {
  id: string;
  xp: number;
  target: number;
}

/**
 * The original harbor journey earns 210 XP, enough for Wald and Riff. A second
 * lighthouse (Fleet) passes 240 and opens Krone.
 */
export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: "timber", xp: 20, target: 1 },
  { id: "fish", xp: 20, target: 1 },
  { id: "village", xp: 20, target: 12 },
  { id: "cloth", xp: 30, target: 1 },
  { id: "citizens", xp: 40, target: 1 },
  { id: "order", xp: 30, target: 1 },
  { id: "light", xp: 50, target: HARBOR_STAGE_COUNT },
  { id: "city", xp: 60, target: 100 },
  { id: "trade", xp: 50, target: 5 },
  { id: "carriers", xp: 40, target: 250 },
  { id: "fleet", xp: 70, target: 2 },
  { id: "crown", xp: 100, target: 5 },
  { id: "baker", xp: 35, target: 12 },
  { id: "forge", xp: 35, target: 10 },
  { id: "vintage", xp: 35, target: 12 },
  { id: "guild", xp: 60, target: 1 },
  { id: "gardener", xp: 35, target: 4 },
];

/** XP thresholds of the five ranks, lowest first. */
export const RANKS: number[] = [0, 60, 150, 280, 450];

export type Progress = { earned: string[]; lit: string[] };

const ACHIEVEMENT_IDS = ACHIEVEMENTS.map((a) => a.id);
const ISLAND_IDS = ISLANDS.map((i) => i.id);

/** Known ids only, once each, in their canonical order. */
function canonical(ids: Iterable<unknown>, order: readonly string[]): string[] {
  const set = new Set(ids);
  return order.filter((id) => set.has(id));
}

export function emptyProgress(): Progress {
  return { earned: [], lit: [] };
}

/** Accepts anything (such as parsed storage) and returns a clean progress value. */
export function normalizeProgress(raw: unknown): Progress {
  const obj = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  return {
    earned: canonical(list(obj.earned), ACHIEVEMENT_IDS),
    lit: canonical(list(obj.lit), ISLAND_IDS),
  };
}

/** Union of two progress values, for example local and synced storage. */
export function mergeProgress(a: Progress, b: Progress): Progress {
  return normalizeProgress({ earned: [...a.earned, ...b.earned], lit: [...a.lit, ...b.lit] });
}

function isWorking(state: GameState, type: BuildingType): boolean {
  return state.buildings.some((b) => b.type === type && b.buildProgress >= 100 && !b.paused && !b.onFire);
}

/** Named islands lit so far, counting the current one once its lighthouse shines. */
function litIslands(progress: Progress, state: GameState): string[] {
  const here = ISLANDS.find((i) => i.seed === state.seed);
  const litHere = here && getHarborStage(state) >= HARBOR_STAGE_COUNT ? [here.id] : [];
  return canonical([...progress.lit, ...litHere], ISLAND_IDS);
}

function rawValue(id: string, progress: Progress, state: GameState): number {
  const stats = state.stats;
  switch (id) {
    case "timber":
      return isWorking(state, "woodcutter") ? 1 : 0;
    case "fish":
      return isWorking(state, "fishery") ? 1 : 0;
    case "village":
    case "city":
      return stats.peakPopulation;
    case "cloth":
      return state.goods.cloth;
    case "citizens":
      return state.buildings.filter((b) => b.type === "house" && b.buildProgress >= 100 && b.tier === 3).length;
    case "order":
    case "trade":
      return stats.contractsCompleted ?? 0;
    case "light":
      return getHarborStage(state);
    case "carriers":
      return stats.deliveriesCompleted;
    case "baker":
      return stats.breadProduced ?? 0;
    case "forge":
      return stats.toolsProduced ?? 0;
    case "vintage":
      return stats.ciderProduced ?? 0;
    case "gardener": {
      if (!GARDENS.every(type => isWorking(state, type))) return 0;
      const gardens = gardenCoverage(state);
      return state.buildings.filter(b => b.type === "house" && b.buildProgress >= 100 &&
        !b.onFire && gardens(b).kinds.length === GARDENS.length).length;
    }
    case "guild":
      return isWorking(state,"guildhall") && isWorking(state,"tavern") && stats.peakPopulation>=75 ? 1 : 0;
    case "fleet":
    case "crown":
      return litIslands(progress, state).length;
    default:
      return 0;
  }
}

/** Progress towards an achievement, 0..target; earned achievements report their target. */
export function achievementValue(id: string, progress: Progress, state: GameState): number {
  const achievement = ACHIEVEMENTS.find((a) => a.id === id);
  if (!achievement) return 0;
  if (progress.earned.includes(id)) return achievement.target;
  const value = Math.floor(rawValue(id, progress, state));
  return Number.isFinite(value) ? Math.max(0, Math.min(achievement.target, value)) : 0;
}

/**
 * Adds every achievement the current island has reached, and the island itself to
 * `lit` once its lighthouse shines. Never mutates its input and never removes anything.
 */
export function updateProgress(progress: Progress, state: GameState): Progress {
  const base = normalizeProgress(progress);
  const withLit: Progress = { earned: base.earned, lit: litIslands(base, state) };
  const earned = ACHIEVEMENTS.filter(
    (a) => base.earned.includes(a.id) || achievementValue(a.id, withLit, state) >= a.target,
  ).map((a) => a.id);
  return { earned, lit: withLit.lit };
}

export function xpFor(progress: Progress): number {
  const earned = new Set(progress.earned);
  return ACHIEVEMENTS.reduce((sum, a) => sum + (earned.has(a.id) ? a.xp : 0), 0);
}

/** Zero-based rank for the progress's XP. */
export function rankFor(progress: Progress): number {
  const xp = xpFor(progress);
  let rank = 0;
  for (let i = 0; i < RANKS.length; i++) if (xp >= RANKS[i]!) rank = i;
  return rank;
}
