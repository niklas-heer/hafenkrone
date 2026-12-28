/**
 * The optional path after the Harbour Charter: a first discovery, a first ship and its return,
 * and a guild voyage. Pure and DOM-free. Every step is read from the town and the voyage log,
 * so older saves skip what they already did. Only a skip is remembered, with the suggestions.
 */
import { ambitionReady, ENDOWMENT, objectives } from "../engine/ambitions.ts";
import { missionIndex } from "../engine/destinations.ts";
import { discoveryPoints } from "../engine/discoveries.ts";
import { getHarborStage, HARBOR_STAGE_COUNT } from "../engine/harbor.ts";
import { loadable, minLoad, shippingSummary, type Ship, type ShippingState } from "../engine/shipping.ts";
import { AMBITIONS, type Ambition } from "../engine/story.ts";
import type { GameState } from "../engine/types.ts";
import type { Advice, AdviceCode } from "./advice.ts";

/** Each step carries the name of the dialog it opens. */
export const PATH_STEPS = ["discoveries", "shipping", "campaign"] as const;
export type PathStep = (typeof PATH_STEPS)[number];

/** What the path needs to know beyond this island. */
export interface PathContext {
  skipped: ReadonlySet<PathStep>;
  /** Guild seals earned so far. */
  seals: number;
  /** Destination of a guild voyage under way, or null. */
  voyage: number | null;
}

export interface CharterPath {
  /** Steps still on offer, in order. The first one is on the goal card. */
  open: PathStep[];
  done: PathStep[];
  voyage: number | null;
}

const NEWCOMER: PathContext = { skipped: new Set(), seals: 0, voyage: null };

/** A broken or undersized supply chain. Waiting for materials or money is part of normal growth. */
const SHORTAGES = new Set<AdviceCode>(["capacity", "blocked_pickup", "blocked_supply", "unpause", "build_woodcutter"]);

export function hasShortage(advice: Advice): boolean {
  return SHORTAGES.has(advice.code);
}

function stepDone(state: GameState, step: PathStep, seals: number): boolean {
  switch (step) {
    case "discoveries":
      return (state.discoveries?.length ?? 0) > 0;
    case "shipping":
      return shippingSummary(state).voyages > 0;
    case "campaign":
      return seals > 0;
  }
}

/** Null while something else deserves the goal card: the charter, a shortage, a chosen dream or a guild commission. */
export function charterPath(state: GameState, advice: Advice, context: PathContext = NEWCOMER): CharterPath | null {
  if (getHarborStage(state) < HARBOR_STAGE_COUNT || state.expedition || missionIndex(state.seed) !== null) return null;
  if (hasShortage(advice) || state.story?.focus || AMBITIONS.some((kind) => ambitionReady(state, kind))) return null;
  const done = PATH_STEPS.filter((step) => stepDone(state, step, context.seals));
  const open = PATH_STEPS.filter(
    (step) =>
      !done.includes(step) && !context.skipped.has(step) && (step !== "discoveries" || discoveryPoints(state) > 0),
  );
  return { open, done, voyage: context.voyage };
}

/** The ship the first voyage is about: one at sea, then one with a route, then the first in the list. */
export function firstShip(s: ShippingState | undefined): Ship | undefined {
  return s?.ships.find((ship) => ship.status !== "docked") ?? s?.ships.find((ship) => ship.route.auto) ?? s?.ships[0];
}

/** Units still missing before a ship with a running route casts off. */
export function missingCargo(state: GameState, s: ShippingState, ship: Ship): number {
  const good = ship.route.export;
  if (!good || loadable(state, s, ship) >= minLoad(s, ship)) return 0;
  return ship.route.reserve + minLoad(s, ship) - Math.floor(state.goods[good]);
}

export interface NearestDream {
  kind: Ambition;
  /** Mean progress of all goals and the endowment, 0 to 1. */
  ratio: number;
  goals: { key: string; value: number; target: number }[];
}

/** The honor this town is closest to. The endowment counts as one more goal. */
export function nearestDream(state: GameState): NearestDream | null {
  let best: NearestDream | null = null;
  for (const kind of AMBITIONS) {
    if (state.story?.honors[kind] !== undefined) continue;
    const goals = [
      ...objectives(state, kind),
      { key: "gold", value: Math.min(Math.floor(state.gold), ENDOWMENT[kind]), target: ENDOWMENT[kind] },
    ];
    const ratio = goals.reduce((sum, goal) => sum + Math.min(1, goal.value / goal.target), 0) / goals.length;
    if (!best || ratio > best.ratio) best = { kind, ratio, goals };
  }
  return best;
}
