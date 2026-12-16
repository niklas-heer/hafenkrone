import { TICK_MS } from "./buildings.ts";
import type { GameState } from "./types.ts";

/**
 * Island calendar: a pure, deterministic mapping from simulation ticks to island time.
 * One tick is one island minute. The calendar is derived from `tick` alone and adds no save fields.
 */

export const TICKS_PER_HOUR = 60;
export const TICKS_PER_DAY = 24 * TICKS_PER_HOUR;
export const DAYS_PER_SEASON = 3;
export const SEASONS_PER_YEAR = 4;
export const DAYS_PER_YEAR = DAYS_PER_SEASON * SEASONS_PER_YEAR;
/** Year 1, Day 1 begins at 09:00. */
export const START_HOUR = 9;

/**
 * The simulation consumes whole ticks. The renderer and sun also see the
 * fraction left over, even on a frame where the island is paused.
 */
export function advanceIslandClock(tick: number, remainderMs: number, elapsedMs: number, speed: GameState["speed"]) {
  const availableMs = remainderMs + elapsedMs * speed;
  const steps = Math.floor(availableMs / TICK_MS);
  return {
    steps,
    remainderMs: availableMs - steps * TICK_MS,
    islandMs: tick * TICK_MS + availableMs,
  };
}

/**
 * While the next simulation step is waiting for routes, finish the current
 * movement at normal speed for half a tick. Ease towards the boundary if
 * the worker takes longer. Advancing the reciprocal of the remaining time
 * by a constant per millisecond makes the slowdown independent of frame rate.
 */
export function interpolatePendingTick(previousMs: number, targetMs: number): number {
  const half = TICK_MS / 2;
  const start = Math.max(half, previousMs);
  if (targetMs <= start) return targetMs;
  const left = TICK_MS - start;
  return TICK_MS - left / (1 + (targetMs - start) * left / (half * half));
}

export type DayPhase = "dawn" | "day" | "dusk" | "night";

export interface IslandTime {
  /** Hour of day, 0 ≤ hour < 24, including fractional minutes. */
  hour: number;
  /** Day within the year, 1..12. */
  day: number;
  /** Year, starting at 1. */
  year: number;
  /** Season index: 0 spring, 1 summer, 2 autumn, 3 winter. */
  season: number;
  phase: DayPhase;
}

/** Dawn 05–08, day 08–17, dusk 17–20, night otherwise. */
export function phaseForHour(hour: number): DayPhase {
  if (hour >= 5 && hour < 8) return "dawn";
  if (hour >= 8 && hour < 17) return "day";
  if (hour >= 17 && hour < 20) return "dusk";
  return "night";
}

export function islandTime(tick: number): IslandTime {
  const minutes = Math.max(0, Number.isFinite(tick) ? tick : 0) + START_HOUR * TICKS_PER_HOUR;
  const dayIndex = Math.floor(minutes / TICKS_PER_DAY);
  const hour = (minutes - dayIndex * TICKS_PER_DAY) / TICKS_PER_HOUR;
  const dayOfYear = dayIndex % DAYS_PER_YEAR;
  return {
    hour,
    day: dayOfYear + 1,
    year: Math.floor(dayIndex / DAYS_PER_YEAR) + 1,
    season: Math.floor(dayOfYear / DAYS_PER_SEASON),
    phase: phaseForHour(hour),
  };
}

/** Fraction of the island year that has passed, 0 ≤ f < 1. */
export function yearProgress(time: IslandTime): number {
  return (time.day - 1 + time.hour / 24) / DAYS_PER_YEAR;
}
