/** Pure calculations for the Hafenamt overview. Every day is a UTC day. */
import type { CaptainReport } from "../account/insights.ts";
import type { SessionRow } from "../recording/types.ts";
import type { CountedAudience, DailyCount, GameEvent } from "../site-events.ts";
import { DAY, dayOf } from "./sessionTrendsData.ts";

export const SPANS = [7, 28, 90] as const;
export type Span = (typeof SPANS)[number];
/** Groups shown to the owner. Their own test games never mix with these. */
export const GROUPS = ["guest", "captain", "unknown"] as const;
export type Group = (typeof GROUPS)[number];

export interface GameDay extends Record<Group, number> {
  day: number;
  total: number;
}
export interface Totals {
  days: GameDay[]; // oldest first
  /** Page loads with this action in the span. */
  hits(action: GameEvent, who: CountedAudience): number;
  /** Games opened: fresh islands and resumed towns. */
  opened(who: CountedAudience): number;
  /** First day anyone was counted as a guest or captain. Null until then. */
  split: number | null;
}

const isGame = (c: DailyCount) => c.action === "start" || c.action === "resume";

export function totals(counts: DailyCount[], now: number, span: Span): Totals {
  const today = dayOf(now);
  const first = today - span + 1;
  const days = Array.from({ length: span }, (_, i): GameDay => ({ day: first + i, guest: 0, captain: 0, unknown: 0, total: 0 }));
  const sums = new Map<string, number>();
  let split: number | null = null;
  for (const c of counts) {
    const day = dayOf(Date.parse(c.day));
    if (c.who !== "unknown") split = Math.min(split ?? day, day);
    const slot = days[day - first];
    if (!slot) continue;
    const key = c.action + "/" + c.who;
    sums.set(key, (sums.get(key) ?? 0) + c.hits);
    if (!isGame(c) || c.who === "owner") continue;
    slot[c.who] += c.hits;
    slot.total += c.hits;
  }
  const hits = (action: GameEvent, who: CountedAudience) => sums.get(action + "/" + who) ?? 0;
  return { days, hits, opened: (who) => hits("start", who) + hits("resume", who), split };
}

export interface Recent {
  captains: number;
  guests: number;
}
/** Everyone but the owner who saved or shared a session in the last seven days. Guests outside the playtest stay invisible. */
export function recentPlayers(accounts: CaptainReport[], sessions: SessionRow[], now: number): Recent {
  const recent = sessions.filter((s) => !s.owner && now - s.updated < 7 * DAY);
  const names = new Set(recent.filter((s) => s.name !== null).map((s) => s.name));
  const saved = accounts.filter((a) => !a.owner && a.savedAt !== null && now - a.savedAt < 7 * DAY);
  // Names can repeat. An account that also shared sessions still counts once.
  const elsewhere = [...names].filter((name) => !saved.some((a) => a.name === name)).length;
  return { captains: saved.length + elsewhere, guests: new Set(recent.filter((s) => s.name === null).map((s) => s.player)).size };
}

/** Active minutes per day for one volunteer, over the 28 days that recordings last. */
export function activeDays(sessions: SessionRow[], now: number): number[] {
  const first = dayOf(now) - 27;
  const days = Array.from({ length: 28 }, () => 0);
  for (const s of sessions) {
    const i = dayOf(s.started) - first;
    if (i in days) days[i]! += s.active;
  }
  return days;
}
