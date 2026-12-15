/** Trading with the free merchant: quotes, single trades and the player's standing rules. */
import { ALL_GOODS, TRADER_PRICES } from "./buildings.ts";
import { getStorageCapacity } from "./common.ts";
import { bonuses } from "./neighborhood.ts";
import type { GameState, GoodType } from "./types.ts";

export type TradeDirection = "buy" | "sell";
export type TradeBlock = "trader_away" | "ship_empty" | "storage_full" | "not_enough_gold" | "not_enough_goods";

export interface TradeQuote {
  qty: number;
  amount: number;
  ok: boolean;
  reason?: TradeBlock;
}

/** A missing side is off. Both are stock levels: buy up to `buy`, sell what exceeds `sell`. */
export interface TradeRule {
  buy?: number;
  sell?: number;
}
export type TradeRules = Partial<Record<GoodType, TradeRule>>;

/** Automatic purchases always leave this much in the treasury. */
export const RULE_GOLD_RESERVE = 200;
const RULE_MAX = 9999;

export function merchantProceeds(state: GameState, good: GoodType, qty: number): number {
  return Math.round(qty * TRADER_PRICES[good].sell * (1 + (state.neighborhood ? bonuses(state).tradeIncome : 0)));
}

/**
 * What a trade would really move and cost. Purchases shrink to the ship's stock and the free
 * storage. With `partial` a trade also shrinks to the treasury or the goods at hand, so any
 * amount, even Infinity, means "as much of it as possible". A blocked quote moves nothing.
 */
export function quoteTrade(
  state: GameState,
  dir: TradeDirection,
  good: GoodType,
  wanted: number,
  partial = false,
): TradeQuote {
  const price = TRADER_PRICES[good].buy;
  const quote = (qty: number, reason?: TradeBlock): TradeQuote => {
    const amount = dir === "buy" ? qty * price : merchantProceeds(state, good, qty);
    return reason ? { qty, amount, ok: false, reason } : { qty, amount, ok: true };
  };
  if (!(Number.isSafeInteger(wanted) && wanted > 0) && !(partial && wanted === Infinity))
    return quote(0, "not_enough_goods");
  const listed = Number.isFinite(wanted) ? wanted : 0;
  if (state.trader.phase !== "docked") return quote(listed, "trader_away");
  // Older saves may lack the newer goods until they are migrated; treat them as empty.
  const have = state.goods[good] ?? 0;

  if (dir === "sell") {
    const qty = partial ? Math.min(wanted, Math.floor(have)) : wanted;
    return qty < 1 || have < qty ? quote(listed, "not_enough_goods") : quote(qty);
  }
  const stock = state.trader.stock[good] ?? 0;
  if (stock < 1) return quote(0, "ship_empty");
  const room = Math.floor(Math.min(wanted, stock, getStorageCapacity(state) - have));
  if (room < 1) return quote(0, "storage_full");
  const qty = partial ? Math.min(room, Math.floor(state.gold / price)) : room;
  return qty < 1 || state.gold < qty * price ? quote(room, "not_enough_gold") : quote(qty);
}

/** Carries out exactly what `quoteTrade` promises and reports the amounts that really moved. */
export function tradeWithMerchant(
  state: GameState,
  dir: TradeDirection,
  good: GoodType,
  amount: number,
  partial = false,
): TradeQuote {
  const trade = quoteTrade(state, dir, good, Math.max(1, Math.floor(amount)), partial);
  if (!trade.ok) return trade;
  const sign = dir === "buy" ? 1 : -1;
  state.gold -= sign * trade.amount;
  state.goods[good] += sign * trade.qty;
  state.trader.stock[good] -= sign * trade.qty;
  state.stats.tradesCompleted += 1;
  return trade;
}

// --- Standing rules ---------------------------------------------------------------

function ruleLevel(value: unknown): number | undefined {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= RULE_MAX
    ? (value as number)
    : undefined;
}

/** Keeps valid levels of known goods only. Undefined means no rule is left. */
export function normalizeTradeRules(value: unknown): TradeRules | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const rules: TradeRules = {};
  for (const good of ALL_GOODS) {
    const raw = Object.hasOwn(value, good) ? (value as Record<string, unknown>)[good] : null;
    if (typeof raw !== "object" || raw === null) continue;
    const buy = ruleLevel((raw as TradeRule).buy);
    const sell = ruleLevel((raw as TradeRule).sell);
    const rule: TradeRule = {};
    if (buy !== undefined) rule.buy = buy;
    // Selling below the purchase target would trade the same goods back and forth at a loss.
    if (sell !== undefined) rule.sell = Math.max(sell, buy ?? 0);
    if (buy !== undefined || sell !== undefined) rules[good] = rule;
  }
  return Object.keys(rules).length ? rules : undefined;
}

/** Sets or clears (null) one side. The other side moves along if the two would cross. */
export function setTradeRule(state: GameState, good: GoodType, side: TradeDirection, level: number | null): void {
  const rule: TradeRule = { ...state.trader.rules?.[good] };
  if (level === null) delete rule[side];
  else {
    rule[side] = level;
    if (side === "sell" && rule.buy !== undefined) rule.buy = Math.min(rule.buy, level);
  }
  const rules = normalizeTradeRules({ ...state.trader.rules, [good]: rule });
  if (rules) state.trader.rules = rules;
  else delete state.trader.rules;
}

export interface RuleResult {
  /** Units per good that really changed hands: positive bought, negative sold. */
  moved: Partial<Record<GoodType, number>>;
  gold: number;
}

/**
 * Applies the rules once, when the ship docks. Sales come first and make room and gold for
 * purchases. Goods for the open delivery order and the gold reserve stay untouched.
 */
export function runTradeRules(state: GameState): RuleResult | null {
  const { rules, order } = state.trader;
  if (!rules) return null;
  const moved: RuleResult["moved"] = {};
  const before = state.gold;
  for (const dir of ["sell", "buy"] as const) {
    for (const good of ALL_GOODS) {
      const level = rules[good]?.[dir];
      if (level === undefined) continue;
      const have = state.goods[good];
      const ordered = order && !order.fulfilled && order.good === good ? order.amount : 0;
      const wanted = Math.floor(
        dir === "sell"
          ? have - Math.max(level, ordered)
          : Math.min(level - have, (state.gold - RULE_GOLD_RESERVE) / TRADER_PRICES[good].buy),
      );
      if (wanted < 1) continue;
      const trade = tradeWithMerchant(state, dir, good, wanted, true);
      if (trade.ok) moved[good] = dir === "buy" ? trade.qty : -trade.qty;
    }
  }
  return Object.keys(moved).length ? { moved, gold: state.gold - before } : null;
}
