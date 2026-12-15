import { remember } from "./story.ts";
import { DISCOVERY_EFFECTS, hasOperating } from "./discoveries.ts";
import {
  PROSPERITY_GOODS,
  TICK_MS,
  TRADER_APPROACH_TICKS,
  TRADER_AWAY_TICKS,
  TRADER_DEPART_TICKS,
  TRADER_DOCK_TICKS,
  TRADER_PRICES,
} from "./buildings.ts";
import { getStorageCapacity, pushNotice } from "./common.ts";
import { nextRandom } from "./rng.ts";
import type { Building, BuildingType, GameState, GoodType, HarborOrder } from "./types.ts";

/**
 * Harbor charter ("Hafenbuch"): an optional five-step journey that ends with the
 * lighthouse. Each step pays a one-time reward the moment it is reached, and every
 * step stays reachable from any city state, so the charter never dead-ends.
 */
export const HARBOR_STAGE_COUNT = 5;

export interface HarborReward {
  gold: number;
  wood: number;
  tools: number;
}

export interface HarborGoal {
  current: number;
  target: number;
  reward: HarborReward;
}

export const HARBOR_REWARDS: readonly HarborReward[] = [
  { gold: 150, wood: 10, tools: 2 },
  { gold: 200, wood: 12, tools: 3 },
  { gold: 300, wood: 12, tools: 4 },
  { gold: 400, wood: 15, tools: 6 },
  { gold: 600, wood: 20, tools: 8 },
];

const HARBOR_TARGETS: readonly number[] = [2, 12, 3, 1, 1];

function isWorking(b: Building): boolean {
  return b.buildProgress >= 100 && !b.paused && !b.onFire;
}

function hasWorking(state: GameState, type: BuildingType): boolean {
  return state.buildings.some((b) => b.type === type && isWorking(b));
}

function population(state: GameState): number {
  let total = 0;
  for (const b of state.buildings) {
    if (b.type === "house" && b.buildProgress >= 100 && !b.onFire) total += b.residents;
  }
  return total;
}

/** Number of completed charter steps, clamped to 0..5 (absent in older saves = 0). */
export function getHarborStage(state: GameState): number {
  const raw = state.stats.harborStage;
  if (typeof raw !== "number" || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(HARBOR_STAGE_COUNT, Math.floor(raw)));
}

function rawGoalProgress(state: GameState): number[] {
  const contracts = state.stats.contractsCompleted ?? 0;
  return [
    (hasWorking(state, "woodcutter") ? 1 : 0) + (hasWorking(state, "fishery") ? 1 : 0),
    population(state),
    (hasWorking(state, "sheep_farm") ? 1 : 0) +
      (hasWorking(state, "weaver") ? 1 : 0) +
      (state.goods.cloth >= 1 ? 1 : 0),
    state.buildings.some((b) => b.type === "house" && b.buildProgress >= 100 && b.tier === 3)
      ? 1
      : 0,
    contracts,
  ];
}

/** Progress of all five charter steps. Completed steps always report current === target. */
export function harborGoals(state: GameState): HarborGoal[] {
  const stage = getHarborStage(state);
  const raw = rawGoalProgress(state);
  return HARBOR_TARGETS.map((target, i) => {
    const reward = HARBOR_REWARDS[i]!;
    const current = i < stage ? target : Math.max(0, Math.min(target, Math.floor(raw[i] ?? 0)));
    return { current, target, reward: { ...reward } };
  });
}

/**
 * Completes every charter step whose goal is met, in order, paying each reward once.
 * Called once per simulation step.
 */
export function advanceHarborCharter(state: GameState): void {
  let stage = getHarborStage(state);
  if (stage >= HARBOR_STAGE_COUNT) return;
  const raw = rawGoalProgress(state);
  const kontor = state.buildings.find((b) => b.type === "kontor");
  while (stage < HARBOR_STAGE_COUNT && (raw[stage] ?? 0) >= HARBOR_TARGETS[stage]!) {
    const reward = HARBOR_REWARDS[stage]!;
    const cap = getStorageCapacity(state);
    const wood = Math.max(0, Math.min(reward.wood, cap - state.goods.wood));
    const tools = Math.max(0, Math.min(reward.tools, cap - state.goods.tools));
    state.gold += reward.gold;
    state.goods.wood += wood;
    state.goods.tools += tools;
    stage += 1;
    state.stats.harborStage = stage;
    if (stage === HARBOR_STAGE_COUNT) remember(state, "light", kontor);
    pushNotice(
      state,
      "success",
      `harbor_${stage}`,
      { gold: reward.gold, wood, tools },
      kontor ? { x: kontor.x + 1, y: kontor.y + 1 } : undefined,
    );
  }
}

// --- Merchant contracts -----------------------------------------------------

const ORDER_SOURCES: ReadonlyArray<readonly [BuildingType, GoodType]> = [
  ["woodcutter", "wood"],
  ["fishery", "fish"],
  ["sheep_farm", "wool"],
  ["weaver", "cloth"],
  // Workshops need the raw inputs. Reserve special orders for finished goods.
  ["bakery", "bread"],
  ["cider_press", "cider"],
];

const ORDER_BASE_AMOUNT: Record<GoodType, number> = {
  wood: 8,
  tools: 4,
  fish: 6,
  wool: 5,
  cloth: 4,
  grain: 8,
  flour: 6,
  bread: 5,
  ore: 6,
  apples: 8,
  cider: 5,
};

/** Merchants pay extra for the island's bread and cider (Tavern fare travels well). */
const PROSPERITY_ORDER_PREMIUM = 1.25;

/** Goods the island can produce itself, so orders ask for real surplus, never tools. */
function orderCandidates(state: GameState): GoodType[] {
  const goods: GoodType[] = [];
  for (const [type, good] of ORDER_SOURCES) {
    if (state.buildings.some((b) => b.type === type && b.buildProgress >= 100)) goods.push(good);
  }
  return goods.length > 0 ? goods : ["wood", "fish"];
}

function visitCount(state: GameState): number {
  const v = state.trader.visits;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

/** Keep enough for a build or the next few household and workshop deliveries. */
export function orderReserve(state: GameState, good: GoodType): number {
  if (good === "wood") return 6;
  if (good === "wool") return state.buildings.some(b => b.type === "weaver") ? 2 : 0;
  return 3;
}

/**
 * Pure order formula for a visit: rotates through the island's own goods (seeded
 * start, no repeats back to back) and grows with the charter and the visit count.
 * Pays clearly more than selling the same goods, and costs no randomness.
 */
function computeOrder(state: GameState, visit: number): HarborOrder {
  const candidates = orderCandidates(state);
  const offset = Math.floor(nextRandom(state.seed | 0).value * 997);
  const first = (offset + visit) % candidates.length;
  let good = candidates[first]!;
  const stage = getHarborStage(state);
  const scale = 1 + 0.15 * stage + 0.04 * Math.min(visit, 25);
  const cap = getStorageCapacity(state);
  const quantity = (g: GoodType) => Math.max(1, Math.min(cap, Math.round(ORDER_BASE_AMOUNT[g] * scale)));
  // For the first charter contract, look around the normal rotation for a real surplus.
  // Already accepted port calls keep their existing quote, even if stock changes.
  if (stage === 4 && !state.stats.contractsCompleted) {
    for (let i = 0; i < candidates.length; i++) {
      const offer = candidates[(first + i) % candidates.length]!;
      if (state.goods[offer] >= quantity(offer) + orderReserve(state, offer)) {
        good = offer;
        break;
      }
    }
  }
  const amount = quantity(good);
  const price = TRADER_PRICES[good];
  const premium = (PROSPERITY_GOODS as readonly GoodType[]).includes(good) ? PROSPERITY_ORDER_PREMIUM : 1;
  const unit = ((price.buy + price.sell) / 2) * premium;
  const stars = hasOperating(state, "observatory");
  const gold = Math.round(Math.round(amount * unit + 10 + 4 * stage) * (stars ? DISCOVERY_EFFECTS.observatoryContractGold : 1));
  return { good, amount, gold, fulfilled: false };
}

/**
 * The merchant contract of the current visit while docked; otherwise a preview of
 * the order expected on the next visit (never fulfilled).
 */
export function harborOrder(state: GameState): HarborOrder {
  if (state.trader.phase === "docked") {
    if (state.trader.order) return { ...state.trader.order };
    return computeOrder(state, Math.max(1, visitCount(state)));
  }
  return computeOrder(state, visitCount(state) + 1);
}

/** Opens the visit's order if the docked ship has none (also repairs older saves). */
export function ensureHarborOrder(state: GameState): void {
  if (state.trader.phase !== "docked" || state.trader.order) return;
  if (visitCount(state) === 0) state.trader.visits = 1;
  state.trader.order = computeOrder(state, visitCount(state));
}

/** Called when the ship docks: counts the visit and opens a fresh order. */
export function openHarborVisit(state: GameState): void {
  state.trader.visits = visitCount(state) + 1;
  delete state.trader.order;
  ensureHarborOrder(state);
}

/** Called when the ship leaves: an unfulfilled order simply lapses, without penalty. */
export function closeHarborVisit(state: GameState): void {
  delete state.trader.order;
}

/**
 * Explicit player action: hands the ordered goods to the docked ship and receives
 * the agreed gold. Returns false (and changes nothing) if not possible.
 */
export function fulfillHarborOrder(state: GameState): boolean {
  if (state.trader.phase !== "docked") return false;
  ensureHarborOrder(state);
  const order = state.trader.order;
  if (!order || order.fulfilled) return false;
  if (state.goods[order.good] < order.amount) return false;
  state.goods[order.good] -= order.amount;
  state.gold += order.gold;
  state.trader.stock[order.good] += order.amount;
  order.fulfilled = true;
  if (!state.stats.contractsCompleted) remember(state, "contract");
  state.stats.contractsCompleted = (state.stats.contractsCompleted ?? 0) + 1;
  return true;
}

/**
 * Simulation seconds (at 1x speed) until the ship docks, or until it leaves while docked.
 */
export function traderCountdown(state: GameState): number {
  const t = state.trader;
  const elapsed = Math.max(0, t.phaseTicks);
  let ticks: number;
  switch (t.phase) {
    case "away":
      ticks = Math.max(0, TRADER_AWAY_TICKS - elapsed) + TRADER_APPROACH_TICKS;
      break;
    case "approaching":
      ticks = TRADER_APPROACH_TICKS - elapsed;
      break;
    case "docked":
      ticks = TRADER_DOCK_TICKS - elapsed;
      break;
    case "departing":
      ticks = Math.max(0, TRADER_DEPART_TICKS - elapsed) + TRADER_AWAY_TICKS + TRADER_APPROACH_TICKS;
      break;
    default:
      ticks = 0;
  }
  return Math.max(0, Math.ceil((ticks * TICK_MS) / 1000));
}
