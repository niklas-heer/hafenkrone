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

/** Longest real frame interval that advances the island clock in full real time. */
export const MAX_SIM_FRAME_MS = 500;
/** Wall-clock gap above this counts as a hidden tab, device sleep, or long stall (no catch-up). */
export const STALL_FRAME_MS = 1000;
/** Hard cap on simulation ticks executed in one animation frame (6 ticks = 500 ms at 3x). */
export const MAX_STEPS_PER_FRAME = 6;
/** Maximum banked island time carried across frames when capped by step limit or CPU budget. */
export const MAX_CARRY_DEBT_MS = 2 * TICK_MS;
/** Maximum banked island time carried across a short asynchronous street-plan wait. */
export const MAX_PLANNING_DEBT_MS = 2 * TICK_MS;
/** Maximum CPU milliseconds spent stepping simulation in one frame before yielding to draw. */
export const MAX_SIM_BUDGET_MS = 40;
/** Camera and UI animation delta clamp so a slow frame never flings the camera. */
export const MAX_CAMERA_DT_MS = 100;

export interface IslandClockState {
  /** Bounded island-time bank (ms) waiting to be spent on whole ticks. */
  debtMs: number;
  /** Sub-tick animation offset in [0, TICK_MS) for the current unfinished tick. */
  renderMs: number;
}

export interface IslandFramePlan {
  /** Bounded real-time delta for camera and UI smoothing. */
  cameraDtMs: number;
  /** Uncapped real-time delta for adaptive quality control (0 when paused, hidden, or stalled). */
  qualityDtMs: number;
  /** Total island time (ms) available to spend in this frame. */
  availableMs: number;
  /** Number of whole simulation ticks requested for this frame (0..MAX_STEPS_PER_FRAME). */
  steps: number;
  /** True when elapsed wall time was discarded (hidden, paused, dialog, or long stall). */
  discarded: boolean;
}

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
 * Separates raw frame time into bounded simulation work, smooth camera delta,
 * and uncapped quality-control cadence. Slow frames up to 500 ms keep full real
 * time; gaps over STALL_FRAME_MS, hidden tabs, dialogs, and pause discard time
 * instead of fast-forwarding the island.
 */
export function planIslandFrame(
  clock: IslandClockState,
  rawElapsedMs: number,
  speed: GameState["speed"],
  stopped: boolean,
): IslandFramePlan {
  const raw = Number.isFinite(rawElapsedMs) && rawElapsedMs > 0 ? rawElapsedMs : 0;
  const stalled = raw > STALL_FRAME_MS;
  const cameraDtMs = stopped || stalled ? 0 : Math.min(MAX_CAMERA_DT_MS, raw);
  if (stopped || speed === 0 || stalled) {
    return {
      cameraDtMs,
      qualityDtMs: 0,
      availableMs: Math.min(clock.debtMs, clock.renderMs),
      steps: 0,
      discarded: true,
    };
  }
  const simDtMs = Math.min(MAX_SIM_FRAME_MS, raw);
  const availableMs = clock.debtMs + simDtMs * speed;
  const steps = Math.min(MAX_STEPS_PER_FRAME, Math.floor(availableMs / TICK_MS));
  return {
    cameraDtMs,
    qualityDtMs: raw,
    availableMs,
    steps,
    discarded: false,
  };
}

/** Drops the time a frame had left after `steps` ticks, for a stretch that ended early. */
export function endPlanAt(plan: IslandFramePlan, steps: number): IslandFramePlan {
  return { ...plan, steps, availableMs: steps * TICK_MS };
}

/**
 * Settles the island clock after executing `executedSteps` (which may be fewer
 * than `plan.steps` when street planning begins or the per-frame CPU budget is
 * reached). Keeps `renderMs` strictly in [0, TICK_MS) for smooth interpolation
 * while bounding any carried simulation debt.
 */
export function finishIslandFrame(
  tick: number,
  clock: IslandClockState,
  plan: IslandFramePlan,
  executedSteps: number,
  planning: boolean,
): { clock: IslandClockState; islandMs: number } {
  if (plan.discarded) {
    const renderMs = Math.max(0, Math.min(TICK_MS - 1e-6, clock.renderMs));
    const debtMs = Math.min(Math.max(0, clock.debtMs), renderMs);
    return { clock: { debtMs, renderMs }, islandMs: tick * TICK_MS + renderMs };
  }
  const executed = Math.max(0, Math.min(plan.steps, executedSteps));
  const unspentMs = Math.max(0, plan.availableMs - executed * TICK_MS);
  if (planning) {
    const renderMs = interpolatePendingTick(executed > 0 ? 0 : clock.renderMs, unspentMs);
    const debtMs = Math.max(renderMs, Math.min(unspentMs, MAX_PLANNING_DEBT_MS));
    return { clock: { debtMs, renderMs }, islandMs: tick * TICK_MS + renderMs };
  }
  if (unspentMs < TICK_MS) {
    return { clock: { debtMs: unspentMs, renderMs: unspentMs }, islandMs: tick * TICK_MS + unspentMs };
  }
  const renderMs = interpolatePendingTick(executed > 0 ? 0 : clock.renderMs, unspentMs);
  const debtMs = Math.max(renderMs, Math.min(unspentMs, MAX_CARRY_DEBT_MS));
  return { clock: { debtMs, renderMs }, islandMs: tick * TICK_MS + renderMs };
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
