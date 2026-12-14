/**
 * Per-island discoveries: three branching lines of three nodes each.
 *
 * Knowledge is earned, never timed. Every permanent milestone in the island's cumulative
 * stats (peak population, house upgrades, festivals, charter steps, contracts and local
 * production) grants one discovery point. Researching a node spends one point plus gold.
 * There are more milestones than nodes, so every node can eventually be researched.
 *
 * Pure engine code: no DOM, no randomness. The simulation applies the effects; this module
 * only owns the tree, its rules and the numbers in `DISCOVERY_EFFECTS`.
 */
import type { Building, BuildingType, GameState } from "./types.ts";

export type DiscoveryBranch = "learning" | "logistics" | "commerce";

export type DiscoveryId =
  | "tutors"
  | "archives"
  | "stars"
  | "depots"
  | "axles"
  | "survey"
  | "forestry"
  | "craft"
  | "markets";

export type DiscoveryTier = 1 | 2 | 3;

export interface DiscoveryDef {
  id: DiscoveryId;
  branch: DiscoveryBranch;
  tier: DiscoveryTier;
  /** The earlier node of the same branch that must be researched first. */
  requires: DiscoveryId | null;
  /** A building that must be operating on the island before this node can be researched. */
  needsBuilding?: BuildingType;
  /** The building this node unlocks for construction. */
  unlocks?: BuildingType;
}

export const DISCOVERY_BRANCHES: readonly DiscoveryBranch[] = ["learning", "logistics", "commerce"];

/** Canonical order: branch by branch, tier by tier. Saves are normalized to this order. */
export const DISCOVERIES: readonly DiscoveryDef[] = [
  { id: "tutors", branch: "learning", tier: 1, requires: null, unlocks: "school" },
  { id: "archives", branch: "learning", tier: 2, requires: "tutors", needsBuilding: "school", unlocks: "library" },
  { id: "stars", branch: "learning", tier: 3, requires: "archives", needsBuilding: "library", unlocks: "observatory" },
  { id: "depots", branch: "logistics", tier: 1, requires: null },
  { id: "axles", branch: "logistics", tier: 2, requires: "depots" },
  { id: "survey", branch: "logistics", tier: 3, requires: "axles" },
  { id: "forestry", branch: "commerce", tier: 1, requires: null },
  { id: "craft", branch: "commerce", tier: 2, requires: "forestry" },
  { id: "markets", branch: "commerce", tier: 3, requires: "craft" },
];

const BY_ID = new Map<string, DiscoveryDef>(DISCOVERIES.map((d) => [d.id, d]));

/** Effect sizes the simulation applies. Multipliers are factors on the base value. */
export const DISCOVERY_EFFECTS = {
  /** School: satisfaction bonus for houses within its service radius. */
  schoolSatisfaction: 8,
  /** Library: extra carts per Kontor while a library operates (counted once, not per library). */
  libraryKontorCarts: 1,
  /** Observatory: contract gold multiplier while one operates (counted once). */
  observatoryContractGold: 1.25,
  /** Depots: flat storage capacity bonus. */
  depotsStorage: 30,
  /** Axles: carrier speed multiplier. */
  axlesCarrierSpeed: 1.25,
  /** Survey: extra territory radius for the Kontor and every market. */
  surveyTerritoryRadius: 4,
  /** Forestry: woodcutter production multiplier. */
  forestryWoodProduction: 1.2,
  /** Craft: production multiplier for every workshop that consumes an input good. */
  craftWorkshopProduction: 1.2,
  /** Markets: tax revenue multiplier. */
  marketsTaxRevenue: 1.15,
} as const;

/** Buildings that only exist through discoveries, keyed to the node that unlocks them. */
export const DISCOVERY_BUILDINGS: Readonly<Partial<Record<BuildingType, DiscoveryId>>> = {
  school: "tutors",
  library: "archives",
  observatory: "stars",
};

// --- Milestones -----------------------------------------------------------------------------

export type MilestoneKind =
  | "population"
  | "upgrades"
  | "festivals"
  | "charter"
  | "contracts"
  | "tools"
  | "bread"
  | "cider";

export interface Milestone {
  id: string;
  kind: MilestoneKind;
  target: number;
}

/**
 * Permanent milestones, each worth one discovery point. All read cumulative stats that never
 * decrease, so a point once earned stays earned. Growing and serving citizens (population,
 * upgrades, festivals) is the largest group.
 */
export const MILESTONES: readonly Milestone[] = [
  { id: "population_20", kind: "population", target: 20 },
  { id: "population_60", kind: "population", target: 60 },
  { id: "population_120", kind: "population", target: 120 },
  { id: "population_200", kind: "population", target: 200 },
  { id: "upgrades_3", kind: "upgrades", target: 3 },
  { id: "upgrades_12", kind: "upgrades", target: 12 },
  { id: "festivals_1", kind: "festivals", target: 1 },
  { id: "charter_1", kind: "charter", target: 1 },
  { id: "charter_3", kind: "charter", target: 3 },
  { id: "charter_5", kind: "charter", target: 5 },
  { id: "contracts_1", kind: "contracts", target: 1 },
  { id: "contracts_5", kind: "contracts", target: 5 },
  { id: "tools_10", kind: "tools", target: 10 },
  { id: "bread_20", kind: "bread", target: 20 },
  { id: "cider_20", kind: "cider", target: 20 },
];

function statValue(state: GameState, kind: MilestoneKind): number {
  const s = state.stats;
  const raw = (() => {
    switch (kind) {
      case "population":
        return s.peakPopulation;
      case "upgrades":
        return s.upgradesCompleted;
      case "festivals":
        return s.festivals;
      case "charter":
        return s.harborStage;
      case "contracts":
        return s.contractsCompleted;
      case "tools":
        return s.toolsProduced;
      case "bread":
        return s.breadProduced;
      case "cider":
        return s.ciderProduced;
    }
  })();
  return typeof raw === "number" && Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
}

/** Progress towards a milestone, clamped to 0..target. */
export function milestoneProgress(state: GameState, milestone: Milestone): number {
  return Math.min(milestone.target, statValue(state, milestone.kind));
}

export function milestoneReached(state: GameState, milestone: Milestone): boolean {
  return statValue(state, milestone.kind) >= milestone.target;
}

/** Total discovery points the island has earned so far, spent or not. */
export function earnedDiscoveryPoints(state: GameState): number {
  return MILESTONES.filter((m) => milestoneReached(state, m)).length;
}

// --- Discoveries -----------------------------------------------------------------------------

export function discoveryDef(id: string): DiscoveryDef | undefined {
  return BY_ID.get(id);
}

/**
 * Cleans an untrusted discovery list: known ids only, no duplicates, every prerequisite
 * present, in canonical order.
 */
export function normalizeDiscoveries(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const wanted = new Set(input.filter((v): v is string => typeof v === "string" && BY_ID.has(v)));
  const kept = new Set<string>();
  for (const def of DISCOVERIES) {
    if (wanted.has(def.id) && (def.requires === null || kept.has(def.requires))) kept.add(def.id);
  }
  return DISCOVERIES.filter((d) => kept.has(d.id)).map((d) => d.id);
}

function owned(state: GameState): string[] {
  return (state.discoveries ?? []).filter((id) => BY_ID.has(id));
}

export function hasDiscovery(state: GameState, id: string): boolean {
  return state.discoveries?.includes(id) ?? false;
}

/** Earned but unspent discovery points. */
export function discoveryPoints(state: GameState): number {
  return Math.max(0, earnedDiscoveryPoints(state) - owned(state).length);
}

/** Base gold price per tier; every discovery already made adds `DISCOVERY_COST_STEP`. */
export const DISCOVERY_TIER_GOLD: Readonly<Record<DiscoveryTier, number>> = { 1: 150, 2: 360, 3: 700 };
export const DISCOVERY_COST_STEP = 40;

/** Current gold price of a node. Rises with its tier and with each discovery already made. */
export function discoveryCost(state: GameState, id: string): number {
  const def = BY_ID.get(id);
  if (!def) return 0;
  return DISCOVERY_TIER_GOLD[def.tier] + DISCOVERY_COST_STEP * owned(state).length;
}

function isOperating(b: Building): boolean {
  return b.buildProgress >= 100 && !b.paused && !b.onFire;
}

export function hasOperating(state: GameState, type: BuildingType): boolean {
  return state.buildings.some((b) => b.type === type && isOperating(b));
}

/** Why a node cannot be researched right now, in the order the player has to fix them. */
export type DiscoveryBlock = "unknown" | "owned" | "previous" | "building" | "points" | "gold";

export interface DiscoveryStatus {
  id: string;
  cost: number;
  /** Null when the node can be researched now. */
  block: DiscoveryBlock | null;
}

export function discoveryStatus(state: GameState, id: string): DiscoveryStatus {
  const def = BY_ID.get(id);
  const cost = discoveryCost(state, id);
  const block: DiscoveryBlock | null = !def
    ? "unknown"
    : hasDiscovery(state, id)
      ? "owned"
      : def.requires && !hasDiscovery(state, def.requires)
        ? "previous"
        : def.needsBuilding && !hasOperating(state, def.needsBuilding)
          ? "building"
          : discoveryPoints(state) < 1
            ? "points"
            : state.gold < cost
              ? "gold"
              : null;
  return { id, cost, block };
}

/** Researches a node, spending one discovery point and its gold price. */
export function research(state: GameState, id: string): boolean {
  const status = discoveryStatus(state, id);
  if (status.block !== null) return false;
  state.gold -= status.cost;
  state.discoveries = normalizeDiscoveries([...owned(state), id]);
  return true;
}

/** Whether a building type may be built. Always true for buildings no discovery gates. */
export function unlockedBuilding(state: GameState, type: BuildingType): boolean {
  const gate = DISCOVERY_BUILDINGS[type];
  return gate === undefined || hasDiscovery(state, gate);
}
