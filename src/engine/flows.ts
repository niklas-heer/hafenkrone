/**
 * Measured goods flow of the last island minute. The history lives beside the
 * state, never inside it: saves stay unchanged and a loaded town measures afresh.
 */
import { ALL_GOODS, TICK_MS } from "./buildings.ts";
import type { GameState, GoodType } from "./types.ts";

/** One minute at normal speed. */
export const FLOW_WINDOW_TICKS = 60_000 / TICK_MS;

export interface GoodFlow {
  /** Units finished by workshops. */
  made: number;
  /** Units really used up: processed, eaten, served or built with. */
  used: number;
  /** Change of the warehouse stock, whatever its reason. */
  delta: number;
  /** Measured ticks behind these numbers, 0..FLOW_WINDOW_TICKS. */
  ticks: number;
}

const GOODS = ALL_GOODS.length;
const SLOTS = FLOW_WINDOW_TICKS + 1; // a window of n ticks needs n + 1 stock readings

/** Ring of one row per tick. Counters only grow, so a window is one subtraction. */
interface History {
  tick: number;
  count: number;
  /** Row of the latest sample. */
  head: number;
  stock: Float64Array;
  made: Float64Array;
  used: Float64Array;
  /** Running totals, including what happened since the latest sample. */
  total: { made: Float64Array; used: Float64Array };
}

const histories = new WeakMap<GameState, History>();

/** The history that still joins up with this state, or undefined before the first sample. */
function historyOf(state: GameState): History | undefined {
  const h = histories.get(state);
  // During a step the state is one tick ahead of its latest sample.
  return h && (h.tick === state.tick || h.tick === state.tick - 1) ? h : undefined;
}

/**
 * Counts units that were really made or used up. Moving, selling or giving goods
 * away is neither. Ignored until the first `sampleStock` provides a baseline.
 */
export function recordFlow(state: GameState, good: GoodType, kind: "made" | "used", amount: number): void {
  if (!(amount > 0) || !Number.isFinite(amount)) return;
  const h = historyOf(state);
  if (h) h.total[kind][ALL_GOODS.indexOf(good)]! += amount;
}

/**
 * Closes the current tick. Call once at the end of every simulation step and once
 * when a town opens. Repeated calls for the same tick change nothing; a jump in
 * time starts a new measurement.
 */
export function sampleStock(state: GameState): void {
  let h = historyOf(state);
  if (h?.tick === state.tick) return;
  if (!h) {
    const rows = () => new Float64Array(SLOTS * GOODS);
    h = {
      tick: state.tick,
      count: 0,
      head: -1,
      stock: rows(),
      made: rows(),
      used: rows(),
      total: { made: new Float64Array(GOODS), used: new Float64Array(GOODS) },
    };
    histories.set(state, h);
  }
  h.tick = state.tick;
  h.head = (h.head + 1) % SLOTS;
  h.count = Math.min(SLOTS, h.count + 1);
  const row = h.head * GOODS;
  for (let i = 0; i < GOODS; i++) h.stock[row + i] = state.goods[ALL_GOODS[i]!];
  h.made.set(h.total.made, row);
  h.used.set(h.total.used, row);
}

/** Array index of a good in the sample taken `age` samples before the latest. */
function cell(h: History, good: GoodType, age: number): number {
  return ((h.head - age + SLOTS) % SLOTS) * GOODS + ALL_GOODS.indexOf(good);
}

/** Raw measured counts of the window. Includes player actions since the last tick. */
export function goodFlow(state: GameState, good: GoodType): GoodFlow {
  const h = historyOf(state);
  if (!h) return { made: 0, used: 0, delta: 0, ticks: 0 };
  const i = ALL_GOODS.indexOf(good);
  const oldest = cell(h, good, h.count - 1);
  return {
    made: h.total.made[i]! - h.made[oldest]!,
    used: h.total.used[i]! - h.used[oldest]!,
    delta: state.goods[good] - h.stock[oldest]!,
    ticks: h.count - 1,
  };
}

/** Measured stock, oldest tick first; the last entry is always the stock right now. */
export function stockHistory(state: GameState, good: GoodType): number[] {
  const h = historyOf(state);
  if (!h) return [];
  const out = Array.from({ length: h.count }, (_, n) => h.stock[cell(h, good, h.count - 1 - n)]!);
  out[out.length - 1] = state.goods[good];
  return out;
}
