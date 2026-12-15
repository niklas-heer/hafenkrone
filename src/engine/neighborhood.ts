/**
 * Hafenrat: three neighbours of the island and their personal stories.
 *
 * Every island has a gardener (`garden`), a craftsman (`craft`) and a skipper
 * (`sail`). Each of them has a short thread of chapters. A chapter opens once
 * the town reaches an achievable feat. The player then picks one of two
 * options; the pick is permanent, may cost goods or gold (or nothing) and adds
 * a lasting bonus. Every pick also advances one of the three harbor landmarks.
 *
 * There are no timers, deadlines or penalties: an open chapter simply waits.
 *
 * Pure engine module: no DOM, no i18n. Player-facing text lives in
 * `src/i18n/neighborhood.ts` and is keyed by thread, chapter and option.
 * Residents' names are picked from fixed pools by a pure hash of the island
 * seed, so the PRNG stream stays untouched.
 */
import { recordFlow } from "./flows.ts";
import type { BuildingType, GameState, GoodType } from "./types.ts";

export const THREADS = ["garden", "craft", "sail"] as const;
export type Thread = (typeof THREADS)[number];
export type Choice = 0 | 1;

/** One decision taken in a thread. Index in the array is the chapter. */
export interface NeighborhoodPick {
  option: Choice;
  /** Simulation tick of the decision, for the history list. */
  tick: number;
}

/** Saved state: `GameState.neighborhood`. */
export interface Neighborhood {
  version: 1;
  picks: Record<Thread, NeighborhoodPick[]>;
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

/**
 * The eight effect hooks the simulation reads. Fractions are additive bonuses
 * (0.1 = +10 %), flat values are plain units.
 */
export type EffectHook =
  | "taxPerCycle" // flat gold added to each tax cycle
  | "satisfaction" // flat points added to every house's satisfaction target
  | "production" // fraction added to the production rate of one good
  | "shipSpeed" // fraction added to merchant ship speed
  | "cartSpeed" // fraction added to cart walking speed
  | "storage" // flat units added to storage capacity
  | "tradeIncome" // fraction added to gold earned by selling (ships and trader)
  | "festivalGold"; // flat gold added to each town festival gift

export type Effect =
  | { hook: "production"; good: GoodType; value: number }
  | { hook: Exclude<EffectHook, "production">; value: number };

/** Summed bonuses of all decisions. Coordinator applies these in the simulation. */
export interface NeighborhoodBonuses {
  /** Flat gold per tax cycle. */
  taxPerCycle: number;
  /** Flat satisfaction points per house (0..100 scale). */
  satisfaction: number;
  /** Fractional production bonus per good: rate × (1 + value). */
  production: Partial<Record<GoodType, number>>;
  /** Fractional ship speed bonus: speed × (1 + value). */
  shipSpeed: number;
  /** Fractional cart speed bonus: speed × (1 + value). */
  cartSpeed: number;
  /** Flat extra storage capacity. */
  storage: number;
  /** Fractional bonus on gold from sales: gold × (1 + value). */
  tradeIncome: number;
  /** Flat gold added to every festival gift. */
  festivalGold: number;
}

// ---------------------------------------------------------------------------
// Feats (chapter unlocks)
// ---------------------------------------------------------------------------

export type NeighborhoodStat =
  | "festivals"
  | "tradesCompleted"
  | "contractsCompleted"
  | "upgradesCompleted"
  | "toolsProduced"
  | "breadProduced"
  | "ciderProduced";

export type Feat =
  | { kind: "none" }
  | { kind: "building"; building: BuildingType; n: number }
  | { kind: "population"; n: number }
  | { kind: "tier"; tier: 2 | 3; n: number }
  | { kind: "stat"; stat: NeighborhoodStat; n: number }
  | { kind: "voyages"; n: number };

export interface FeatProgress {
  current: number;
  required: number;
  met: boolean;
}

// ---------------------------------------------------------------------------
// Costs
// ---------------------------------------------------------------------------

export interface Cost {
  gold: number;
  goods: Partial<Record<GoodType, number>>;
}

export interface OptionDef {
  cost: Cost;
  effects: Effect[];
}

export interface ChapterDef {
  feat: Feat;
  options: readonly [OptionDef, OptionDef];
}

const cost = (gold: number, goods: Partial<Record<GoodType, number>> = {}): Cost => ({ gold, goods });
const free = (): Cost => cost(0);

/**
 * The chapters. Early chapters are cheap and open quickly; late ones ask for a
 * grown town. Option 0 and 1 of a chapter always differ in kind of bonus, so a
 * pick is a real choice of play style rather than "big or small".
 */
export const CHAPTERS: Readonly<Record<Thread, readonly ChapterDef[]>> = {
  garden: [
    {
      feat: { kind: "none" },
      options: [
        { cost: free(), effects: [{ hook: "satisfaction", value: 3 }] },
        { cost: cost(0, { wood: 6 }), effects: [{ hook: "production", good: "apples", value: 0.15 }, { hook: "production", good: "grain", value: 0.1 }] },
      ],
    },
    {
      feat: { kind: "building", building: "house", n: 4 },
      options: [
        { cost: cost(60), effects: [{ hook: "taxPerCycle", value: 3 }] },
        { cost: cost(0, { wood: 12 }), effects: [{ hook: "storage", value: 20 }] },
      ],
    },
    {
      feat: { kind: "population", n: 80 },
      options: [
        { cost: cost(120, { fish: 20 }), effects: [{ hook: "festivalGold", value: 40 }] },
        { cost: cost(80, { wood: 20 }), effects: [{ hook: "production", good: "wool", value: 0.15 }, { hook: "production", good: "grain", value: 0.15 }] },
      ],
    },
    {
      feat: { kind: "stat", stat: "festivals", n: 1 },
      options: [
        { cost: cost(250, { cloth: 15 }), effects: [{ hook: "satisfaction", value: 6 }] },
        { cost: cost(150, { apples: 25 }), effects: [{ hook: "taxPerCycle", value: 8 }] },
      ],
    },
  ],
  craft: [
    {
      feat: { kind: "building", building: "woodcutter", n: 1 },
      options: [
        { cost: cost(0, { wood: 5 }), effects: [{ hook: "cartSpeed", value: 0.1 }] },
        { cost: free(), effects: [{ hook: "production", good: "wood", value: 0.12 }] },
      ],
    },
    {
      feat: { kind: "population", n: 30 },
      options: [
        { cost: cost(0, { wood: 15 }), effects: [{ hook: "storage", value: 25 }] },
        { cost: cost(50, { tools: 4 }), effects: [{ hook: "production", good: "tools", value: 0.15 }, { hook: "production", good: "ore", value: 0.1 }] },
      ],
    },
    {
      feat: { kind: "building", building: "smithy", n: 1 },
      options: [
        { cost: cost(100, { tools: 10 }), effects: [{ hook: "cartSpeed", value: 0.15 }] },
        { cost: cost(160), effects: [{ hook: "taxPerCycle", value: 5 }] },
      ],
    },
    {
      feat: { kind: "stat", stat: "toolsProduced", n: 40 },
      options: [
        { cost: cost(200, { wood: 40, tools: 15 }), effects: [{ hook: "tradeIncome", value: 0.12 }] },
        {
          cost: cost(300, { bread: 15 }),
          effects: [
            { hook: "production", good: "cloth", value: 0.12 },
            { hook: "production", good: "bread", value: 0.12 },
            { hook: "production", good: "cider", value: 0.12 },
          ],
        },
      ],
    },
  ],
  sail: [
    {
      feat: { kind: "building", building: "fishery", n: 1 },
      options: [
        { cost: cost(0, { wood: 4 }), effects: [{ hook: "production", good: "fish", value: 0.15 }] },
        { cost: free(), effects: [{ hook: "satisfaction", value: 2 }] },
      ],
    },
    {
      feat: { kind: "stat", stat: "tradesCompleted", n: 2 },
      options: [
        { cost: cost(80), effects: [{ hook: "tradeIncome", value: 0.08 }] },
        { cost: cost(0, { fish: 15 }), effects: [{ hook: "festivalGold", value: 25 }] },
      ],
    },
    {
      feat: { kind: "voyages", n: 4 },
      options: [
        { cost: cost(220, { tools: 12 }), effects: [{ hook: "shipSpeed", value: 0.15 }] },
        { cost: cost(120, { wood: 30, cloth: 10 }), effects: [{ hook: "tradeIncome", value: 0.1 }, { hook: "storage", value: 30 }] },
      ],
    },
  ],
};

export function chapterCount(thread: Thread): number {
  return CHAPTERS[thread].length;
}

export const TOTAL_CHAPTERS = THREADS.reduce((sum, t) => sum + CHAPTERS[t].length, 0);

// ---------------------------------------------------------------------------
// Residents
// ---------------------------------------------------------------------------

/** Size of each name pool in the i18n file. */
export const RESIDENT_POOL = 6;

/** Index of the island's resident for a thread in its name pool (pure hash of the seed). */
export function residentIndex(seed: number, thread: Thread): number {
  const salt = thread === "garden" ? 0x9e37 : thread === "craft" ? 0x85eb : 0xc2b2;
  let h = (Math.floor(seed) ^ salt) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h % RESIDENT_POOL;
}

// ---------------------------------------------------------------------------
// State access
// ---------------------------------------------------------------------------

export function createNeighborhood(): Neighborhood {
  return { version: 1, picks: { garden: [], craft: [], sail: [] } };
}

function picksOf(state: GameState, thread: Thread): readonly NeighborhoodPick[] {
  return state.neighborhood?.picks[thread] ?? [];
}

/**
 * Repairs a saved value. Returns undefined for a missing or unusable value
 * (no decisions taken yet), so old saves need no migration.
 */
export function normalizeNeighborhood(raw: unknown): Neighborhood | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const picksRaw = (raw as { picks?: unknown }).picks;
  if (!picksRaw || typeof picksRaw !== "object") return undefined;
  const out = createNeighborhood();
  for (const thread of THREADS) {
    const list = (picksRaw as Record<string, unknown>)[thread];
    if (!Array.isArray(list)) continue;
    for (const item of list.slice(0, chapterCount(thread))) {
      const option = (item as { option?: unknown } | null)?.option;
      if (option !== 0 && option !== 1) break; // keep chapters contiguous
      const tickRaw = (item as { tick?: unknown }).tick;
      const tick = typeof tickRaw === "number" && Number.isFinite(tickRaw) && tickRaw > 0 ? Math.floor(tickRaw) : 0;
      out.picks[thread].push({ option, tick });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Readers
// ---------------------------------------------------------------------------

/** Number of completed chapters (decisions taken) in a thread. */
export function chapter(state: GameState, thread: Thread): number {
  return picksOf(state, thread).length;
}

export function threadComplete(state: GameState, thread: Thread): boolean {
  return chapter(state, thread) >= chapterCount(thread);
}

function countOperating(state: GameState, type: BuildingType): number {
  let n = 0;
  for (const b of state.buildings) if (b.type === type && b.buildProgress >= 100 && !b.paused && !b.onFire) n += 1;
  return n;
}

function population(state: GameState): number {
  let n = 0;
  for (const b of state.buildings) {
    if (b.type === "house" && b.buildProgress >= 100 && !b.onFire) n += b.residents;
  }
  return n;
}

function housesAtTier(state: GameState, tier: 2 | 3): number {
  let n = 0;
  for (const b of state.buildings) if (b.type === "house" && b.buildProgress >= 100 && b.tier >= tier) n += 1;
  return n;
}

export function featProgress(state: GameState, feat: Feat): FeatProgress {
  let current: number;
  let required: number;
  switch (feat.kind) {
    case "none":
      return { current: 0, required: 0, met: true };
    case "building":
      current = countOperating(state, feat.building);
      required = feat.n;
      break;
    case "population":
      current = population(state);
      required = feat.n;
      break;
    case "tier":
      current = housesAtTier(state, feat.tier);
      required = feat.n;
      break;
    case "stat":
      current = state.stats[feat.stat] ?? 0;
      required = feat.n;
      break;
    case "voyages":
      current = state.shipping?.voyages ?? 0;
      required = feat.n;
      break;
  }
  current = Math.max(0, Math.floor(current));
  return { current: Math.min(current, required), required, met: current >= required };
}

/** Units still missing to pay a cost; empty when affordable. */
export interface Shortfall {
  gold: number;
  goods: Partial<Record<GoodType, number>>;
}

export function shortfall(state: GameState, c: Cost): Shortfall {
  const goods: Partial<Record<GoodType, number>> = {};
  for (const [good, amount] of Object.entries(c.goods) as [GoodType, number][]) {
    const have = state.goods[good] ?? 0;
    if (have < amount) goods[good] = amount - have;
  }
  return { gold: Math.max(0, c.gold - state.gold), goods };
}

export function affordable(state: GameState, c: Cost): boolean {
  const s = shortfall(state, c);
  return s.gold === 0 && Object.keys(s.goods).length === 0;
}

export function isFree(c: Cost): boolean {
  return c.gold === 0 && Object.values(c.goods).every((v) => !v);
}

/** Why an option cannot be chosen now; null when it can. */
export type DecideBlock = "complete" | "locked" | "cost";

export interface OptionStatus {
  option: Choice;
  cost: Cost;
  effects: readonly Effect[];
  free: boolean;
  missing: Shortfall;
  block: DecideBlock | null;
}

/** Everything the UI needs for one thread's current chapter. */
export interface ThreadStatus {
  thread: Thread;
  resident: number;
  /** Completed chapters. */
  completed: number;
  total: number;
  /** Index of the open chapter, or null when the thread is complete. */
  current: number | null;
  /** Unlock feat of the open chapter (met = chapter is available). */
  feat: FeatProgress | null;
  featDef: Feat | null;
  /** Choice made in the previous chapter, for branching narration. */
  previous: Choice | null;
  options: OptionStatus[];
}

export function threadStatus(state: GameState, thread: Thread): ThreadStatus {
  const picks = picksOf(state, thread);
  const completed = picks.length;
  const total = chapterCount(thread);
  const def = CHAPTERS[thread][completed];
  const base = {
    thread,
    resident: residentIndex(state.seed, thread),
    completed,
    total,
    previous: completed > 0 ? picks[completed - 1]!.option : null,
  };
  if (!def) return { ...base, current: null, feat: null, featDef: null, options: [] };
  const feat = featProgress(state, def.feat);
  const options = def.options.map((o, i): OptionStatus => {
    const missing = shortfall(state, o.cost);
    const canPay = missing.gold === 0 && Object.keys(missing.goods).length === 0;
    return {
      option: i as Choice,
      cost: o.cost,
      effects: o.effects,
      free: isFree(o.cost),
      missing,
      block: !feat.met ? "locked" : canPay ? null : "cost",
    };
  });
  return { ...base, current: completed, feat, featDef: def.feat, options };
}

/** Status of all three threads in THREADS order. */
export function neighborhoodStatus(state: GameState): ThreadStatus[] {
  return THREADS.map((t) => threadStatus(state, t));
}

/** Threads whose open chapter is unlocked and waiting for a decision. */
export function unlockedChapters(state: GameState): { thread: Thread; chapter: number }[] {
  const out: { thread: Thread; chapter: number }[] = [];
  for (const thread of THREADS) {
    const def = CHAPTERS[thread][chapter(state, thread)];
    if (def && featProgress(state, def.feat).met) out.push({ thread, chapter: chapter(state, thread) });
  }
  return out;
}

/** Count for a badge: open chapters that can be decided right now (feat met). */
export function pendingCount(state: GameState): number {
  return unlockedChapters(state).length;
}

export interface HistoryEntry {
  thread: Thread;
  chapter: number;
  option: Choice;
  tick: number;
}

/** All decisions taken, oldest first (ties keep THREADS order). */
export function history(state: GameState): HistoryEntry[] {
  const out: HistoryEntry[] = [];
  for (const thread of THREADS) {
    picksOf(state, thread).forEach((p, chapterIndex) => out.push({ thread, chapter: chapterIndex, option: p.option, tick: p.tick }));
  }
  return out.sort((a, b) => a.tick - b.tick || THREADS.indexOf(a.thread) - THREADS.indexOf(b.thread) || a.chapter - b.chapter);
}

export function emptyBonuses(): NeighborhoodBonuses {
  return { taxPerCycle: 0, satisfaction: 0, production: {}, shipSpeed: 0, cartSpeed: 0, storage: 0, tradeIncome: 0, festivalGold: 0 };
}

function addEffect(out: NeighborhoodBonuses, e: Effect): void {
  if (e.hook === "production") {
    out.production[e.good] = round3((out.production[e.good] ?? 0) + e.value);
  } else {
    out[e.hook] = round3(out[e.hook] + e.value);
  }
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Summed lasting bonuses of every decision taken on this island. */
export function bonuses(state: GameState): NeighborhoodBonuses {
  const out = emptyBonuses();
  for (const thread of THREADS) {
    picksOf(state, thread).forEach((p, i) => {
      const def = CHAPTERS[thread][i];
      if (!def) return;
      for (const e of def.options[p.option].effects) addEffect(out, e);
    });
  }
  return out;
}

/** Production multiplier for a good, ≥ 1. Convenience for the simulation. */
export function productionMultiplier(state: GameState, good: GoodType): number {
  return 1 + (bonuses(state).production[good] ?? 0);
}

// ---------------------------------------------------------------------------
// The waterfront grows with every decision.
// ---------------------------------------------------------------------------

export interface LandmarkPiece {
  thread: Thread;
  chapter: number;
  option: Choice;
}

export interface Landmark {
  /** Pieces built (decisions taken), 0..max. */
  stage: number;
  max: number;
  /** Per-thread piece count for a 3D indicator: garden corner, workshop arch, beacon mast. */
  byThread: Record<Thread, number>;
  pieces: LandmarkPiece[];
  /** All three threads finished: the Ratsplatz is complete. */
  complete: boolean;
}

export function landmark(state: GameState): Landmark {
  const pieces: LandmarkPiece[] = [];
  const byThread = { garden: 0, craft: 0, sail: 0 } as Record<Thread, number>;
  for (const thread of THREADS) {
    picksOf(state, thread).forEach((p, i) => pieces.push({ thread, chapter: i, option: p.option }));
    byThread[thread] = chapter(state, thread);
  }
  return { stage: pieces.length, max: TOTAL_CHAPTERS, byThread, pieces, complete: pieces.length === TOTAL_CHAPTERS };
}

// ---------------------------------------------------------------------------
// Decide
// ---------------------------------------------------------------------------

/** Why `decide` would refuse; null when it would succeed. */
export function decideBlock(state: GameState, thread: Thread, option: Choice): DecideBlock | "invalid" | null {
  if (!THREADS.includes(thread) || (option !== 0 && option !== 1)) return "invalid";
  const def = CHAPTERS[thread][chapter(state, thread)];
  if (!def) return "complete";
  if (!featProgress(state, def.feat).met) return "locked";
  if (!affordable(state, def.options[option].cost)) return "cost";
  return null;
}

/**
 * Takes the open chapter's decision. Atomic: validates thread, option, unlock
 * feat and cost first, then pays and records the pick. Returns false and
 * changes nothing when any check fails.
 */
export function decide(state: GameState, thread: Thread, option: Choice): boolean {
  if (decideBlock(state, thread, option) !== null) return false;
  const def = CHAPTERS[thread][chapter(state, thread)]!;
  const c = def.options[option].cost;
  state.gold -= c.gold;
  for (const [good, amount] of Object.entries(c.goods) as [GoodType, number][]) {
    recordFlow(state, good, "used", amount);
    state.goods[good] -= amount;
  }
  state.neighborhood ??= createNeighborhood();
  state.neighborhood.picks[thread].push({ option, tick: state.tick });
  return true;
}
