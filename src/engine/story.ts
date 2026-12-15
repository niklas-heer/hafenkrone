import type { Building, BuildingType, GameState } from "./types.ts";

export const FIRSTS = ["family", "chain", "upgrade", "contract", "light", "sailing", "festival"] as const;
export type First = (typeof FIRSTS)[number];
export const AMBITIONS = ["garden", "trade", "craft", "study", "island"] as const;
export type Ambition = (typeof AMBITIONS)[number];
// Stable save indices. A resident can move house without losing a letter.
export const PROJECTS = [
  ["rose_garden", "linden"],
  ["weaver", "sheep_farm"],
  ["bakery", "cider_press"],
  ["kontor", "market"],
  ["school", "library"],
  ["smithy", "fountain"],
] as const satisfies readonly (readonly [BuildingType, BuildingType])[];
export type Project = (typeof PROJECTS)[number][number];
export const STALLS = ["harvest", "bread", "cloth"] as const;
export type Stall = (typeof STALLS)[number];
export const MOMENTS = ["arrival", "upstairs", "market", "calling", "anniversary"] as const;
export type Moment = (typeof MOMENTS)[number];
export interface Neighbor {
  memories?: Partial<Record<Moment, number>>;
  home: number | null;
  path?: 0 | 1;
  opened?: number;
}
export const WORKS = ["garden", "quay", "academy"] as const;
export type Work = (typeof WORKS)[number];
/** Thanks the town paid for, one counter per household in PROJECTS order. */
export interface CommunityGifts {
  tick: number;
  latest: number;
  gifts: number[];
}
export interface Story {
  community?: CommunityGifts;
  works?: Partial<Record<Work, number>>;
  stall?: Stall;
  marketDay?: { tick: number; good: import("./types.ts").GoodType; income: number };
  firsts: Partial<Record<First, { tick: number; building: number }>>;
  honors: Partial<Record<Ambition, number>>;
  focus?: Ambition;
  neighbors?: Neighbor[];
}

export function storyOf(s: GameState): Story {
  return (s.story ??= { firsts: {}, honors: {} });
}

/** Write at the source of the event. Imports, stock and later demolitions never rewrite history. */
export function remember(s: GameState, first: First, building?: Building) {
  if (s.story?.firsts[first]) return;
  const place = building ?? s.buildings.find((b) => b.type === "kontor");
  if (place) storyOf(s).firsts[first] = { tick: s.tick, building: place.id };
}

export function readNeighbors(raw: unknown, tick: number): Neighbor[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return;
  return raw.slice(0, PROJECTS.length).map((v) => {
    const n: Neighbor = { home: Number.isSafeInteger(v?.home) && v.home > 0 ? v.home : null };
    if (v?.path === 0 || v?.path === 1) {
      n.path = v.path;
      if (Number.isSafeInteger(v.opened) && v.opened >= 0 && v.opened <= tick) n.opened = v.opened;
    }
    for (const key of MOMENTS) {
      const t = v?.memories?.[key];
      if (Number.isSafeInteger(t) && t >= 0 && t <= tick) (n.memories ??= {})[key] = t;
    }
    return n;
  });
}

function readCommunity(raw: CommunityGifts | undefined, tick: number): CommunityGifts | undefined {
  if (!raw || !Array.isArray(raw.gifts)) return;
  if (!Number.isSafeInteger(raw.tick) || raw.tick < 0 || raw.tick > tick) return;
  const gifts = PROJECTS.map((_, i) => {
    const n = raw.gifts[i];
    return Number.isSafeInteger(n) && n! > 0 ? Math.min(n!, 1e6) : 0;
  });
  if (!Number.isInteger(raw.latest) || !gifts[raw.latest]) return;
  return { tick: raw.tick, latest: raw.latest, gifts };
}

export function readStory(s: GameState) {
  const raw = s.story;
  const story: Story = { firsts: {}, honors: {} };
  const valid = (t: unknown): t is number =>
    typeof t === "number" && Number.isSafeInteger(t) && t >= 0 && t <= s.tick;
  // Preserve insertion order for byte-identical save/reload replays.
  for (const key of Object.keys(raw?.firsts ?? {}) as First[]) {
    if (!FIRSTS.includes(key)) continue;
    const entry = raw?.firsts?.[key];
    if (entry && valid(entry.tick) && Number.isSafeInteger(entry.building) && entry.building > 0) {
      story.firsts[key] = { tick: entry.tick, building: entry.building };
    }
  }
  if (s.stats.harborStage === 5) {
    for (const key of Object.keys(raw?.honors ?? {}) as Ambition[]) {
      if (!AMBITIONS.includes(key)) continue;
      const t = raw?.honors?.[key];
      if (valid(t)) story.honors[key] = t;
    }
    if (raw?.focus && AMBITIONS.includes(raw.focus) && story.honors[raw.focus] === undefined)
      story.focus = raw.focus;
  }
  const neighbors = readNeighbors(raw?.neighbors, s.tick);
  if (neighbors) story.neighbors = neighbors;
  for (const key of WORKS) {
    const level = raw?.works?.[key];
    if (level && Number.isInteger(level) && level >= 1 && level <= 3) (story.works ??= {})[key] = level;
  }
  const community = readCommunity(raw?.community, s.tick);
  if (community) story.community = community;
  if (raw?.stall && STALLS.includes(raw.stall)) story.stall = raw.stall;
  const sale = raw?.marketDay;
  if (
    sale &&
    valid(sale.tick) &&
    ["apples", "wool", "cider", "grain", "bread", "cloth"].includes(sale.good) &&
    Number.isSafeInteger(sale.income) &&
    sale.income >= 0 &&
    sale.income <= 2000
  )
    story.marketDay = { tick: sale.tick, good: sale.good, income: sale.income };
  if (
    story.works ||
    story.community ||
    story.stall ||
    story.marketDay ||
    neighbors ||
    story.focus ||
    Object.keys(story.honors).length ||
    Object.keys(story.firsts).length
  )
    s.story = story;
  else delete s.story;
}
