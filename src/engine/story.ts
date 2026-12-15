import type { Building, GameState } from "./types.ts";

export const FIRSTS = ["family", "chain", "upgrade", "contract", "light", "sailing", "festival"] as const;
export type First = (typeof FIRSTS)[number];
export const AMBITIONS = ["garden", "trade", "craft", "study", "island"] as const;
export type Ambition = (typeof AMBITIONS)[number];
export interface Story {
  firsts: Partial<Record<First, { tick: number; building: number }>>;
  honors: Partial<Record<Ambition, number>>;
  focus?: Ambition;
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

export function readStory(s: GameState) {
  const raw = s.story;
  const story: Story = { firsts: {}, honors: {} };
  const valid = (t: unknown): t is number => typeof t === "number" && Number.isSafeInteger(t) && t >= 0 && t <= s.tick;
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
    if (raw?.focus && AMBITIONS.includes(raw.focus) && story.honors[raw.focus] === undefined) story.focus = raw.focus;
  }
  if (story.focus || Object.keys(story.honors).length || Object.keys(story.firsts).length) s.story = story;
  else delete s.story;
}
