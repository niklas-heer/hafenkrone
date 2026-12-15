import { describe, expect, it } from "vitest";
import { decodeArchive, encodeArchive, startArchive, activeTown } from "../account/archive.ts";
import { TRADER_APPROACH_TICKS, TRADER_PRICES } from "./buildings.ts";
import { deserializeGameState, serializeGameState } from "./save.ts";
import { createInitialState, getStorageCapacity, stepSimulation } from "./simulation.ts";
import { RULE_GOLD_RESERVE, quoteTrade, runTradeRules, setTradeRule, tradeWithMerchant } from "./trade.ts";
import type { GameState } from "./types.ts";

function docked(): GameState {
  const state = createInitialState(7);
  state.trader.phase = "docked";
  state.gold = 5000;
  return state;
}

/** One tick before the ship reaches the quay. */
function arriving(): GameState {
  const state = docked();
  state.trader.phase = "approaching";
  state.trader.phaseTicks = TRADER_APPROACH_TICKS - 1;
  return state;
}

const reload = (state: GameState) => deserializeGameState(serializeGameState(state))!;

describe("bulk trades", () => {
  it("rejects a malformed quantity without touching stock or gold", () => {
    const state = docked();
    const before = structuredClone(state);
    for (const dir of ["buy", "sell"] as const) {
      expect(tradeWithMerchant(state, dir, "wood", NaN, true).ok).toBe(false);
    }
    expect(state).toEqual(before);
  });

  it("moves and charges exactly what the quote promises, whatever limits it", () => {
    const cases: [string, (s: GameState) => void, "buy" | "sell", number, number][] = [
      ["amount", () => {}, "buy", 10, 10],
      ["ship", (s) => { s.trader.stock.wood = 7; }, "buy", 25, 7],
      ["storage", (s) => { s.goods.wood = getStorageCapacity(s) - 3; }, "buy", 25, 3],
      ["gold", (s) => { s.gold = 4 * TRADER_PRICES.wood.buy + 1; }, "buy", Infinity, 4],
      ["stock", (s) => { s.goods.wood = 13; }, "sell", 25, 13],
      ["everything", (s) => { s.goods.wood = 37; }, "sell", Infinity, 37],
    ];
    for (const [name, prepare, dir, wanted, qty] of cases) {
      const state = docked();
      state.goods.wood = 10;
      state.trader.stock.wood = 100;
      prepare(state);
      const before = structuredClone(state);
      const quote = quoteTrade(state, dir, "wood", wanted, true);
      expect(quote, name).toMatchObject({ qty, ok: true });
      expect(tradeWithMerchant(state, dir, "wood", wanted, true), name).toEqual(quote);
      const sign = dir === "buy" ? 1 : -1;
      expect(state.goods.wood, name).toBe(before.goods.wood + sign * qty);
      expect(state.trader.stock.wood, name).toBe(before.trader.stock.wood - sign * qty);
      expect(state.gold, name).toBe(before.gold - sign * quote.amount);
    }
  });

  it("changes nothing when a trade is blocked", () => {
    const state = docked();
    state.gold = 5;
    state.goods.tools = 0;
    const before = serializeGameState(state);
    expect(tradeWithMerchant(state, "buy", "wood", Infinity, true)).toMatchObject({ ok: false, reason: expect.any(String) });
    expect(tradeWithMerchant(state, "sell", "tools", Infinity, true).reason).toBe("not_enough_goods");
    state.trader.phase = "away";
    expect(tradeWithMerchant(state, "sell", "wood", Infinity, true)).toMatchObject({ qty: 0, reason: "trader_away" });
    state.trader.phase = "docked";
    expect(serializeGameState(state)).toBe(before);
  });
});

describe("merchant rules", () => {
  it("stay off until the player sets one", () => {
    const state = arriving();
    const { goods, gold } = structuredClone(state);
    stepSimulation(state);
    expect(state.trader.phase).toBe("docked");
    expect(state.trader.rules).toBeUndefined();
    expect(state.goods).toEqual(goods);
    expect(state.gold).toBe(gold);
    expect(state.notices.some((n) => n.code === "trader_rules")).toBe(false);
  });

  it("trade once per arrival and report the amounts that really moved", () => {
    const state = arriving();
    state.goods.tools = 4;
    state.goods.cloth = 30;
    setTradeRule(state, "tools", "buy", 12);
    setTradeRule(state, "cloth", "sell", 20);
    const gold = state.gold;
    stepSimulation(state);
    expect(state.goods).toMatchObject({ tools: 12, cloth: 20 });
    const earned = 10 * TRADER_PRICES.cloth.sell - 8 * TRADER_PRICES.tools.buy;
    expect(state.gold).toBe(gold + earned);
    expect(state.notices.filter((n) => n.code === "trader_rules").map((n) => n.params)).toEqual([
      { tools: 8, cloth: -10, gold: earned },
    ]);
    state.goods.tools = 0;
    for (let i = 0; i < 5; i++) stepSimulation(state);
    expect(state.goods.tools).toBe(0);
  });

  it("respect the ship, the storage, the gold reserve and the open order", () => {
    const state = docked();
    const cap = getStorageCapacity(state);
    state.trader.stock.tools = 3;
    state.goods.tools = 0;
    state.goods.ore = cap - 2;
    state.trader.stock.ore = 20;
    state.goods.fish = 30;
    state.trader.order = { good: "fish", amount: 12, gold: 90, fulfilled: false };
    setTradeRule(state, "tools", "buy", 50);
    setTradeRule(state, "ore", "buy", cap + 100);
    setTradeRule(state, "fish", "sell", 5);
    expect(runTradeRules(state)!.moved).toEqual({ tools: 3, ore: 2, fish: -18 });

    const poor = docked();
    poor.goods.wood = 0;
    poor.trader.stock.wood = 20;
    poor.gold = RULE_GOLD_RESERVE + 2 * TRADER_PRICES.wood.buy + 5;
    setTradeRule(poor, "wood", "buy", 20);
    expect(runTradeRules(poor)!.moved).toEqual({ wood: 2 });
    expect(poor.gold).toBeGreaterThanOrEqual(RULE_GOLD_RESERVE);
    expect(runTradeRules(poor)).toBeNull();
  });

  it("never cross and disappear when both sides are off", () => {
    const state = docked();
    setTradeRule(state, "wood", "sell", 20);
    setTradeRule(state, "wood", "buy", 50);
    expect(state.trader.rules).toEqual({ wood: { buy: 50, sell: 50 } });
    setTradeRule(state, "wood", "sell", 10);
    expect(state.trader.rules).toEqual({ wood: { buy: 10, sell: 10 } });
    setTradeRule(state, "wood", "sell", null);
    setTradeRule(state, "wood", "buy", null);
    expect(state.trader).not.toHaveProperty("rules");
  });

  it("survive saves and archives, while older saves stay without rules", () => {
    const state = docked();
    expect(reload(state).trader).not.toHaveProperty("rules");
    setTradeRule(state, "bread", "buy", 15);
    setTradeRule(state, "wood", "sell", 40);
    expect(reload(state).trader.rules).toEqual(state.trader.rules);
    expect(activeTown(decodeArchive(encodeArchive(startArchive(state)))!).trader.rules).toEqual(state.trader.rules);
  });

  it("repair damaged rules from a save", () => {
    const state = docked();
    for (const rules of [null, 7, "wood", [], { gold: { buy: 5 } }, { wood: null }, { wood: { buy: -1, sell: 1.5 } }, { wood: { buy: "9" } }, { wood: { sell: 1e9 } }]) {
      (state.trader as { rules?: unknown }).rules = rules;
      expect(reload(state).trader).not.toHaveProperty("rules");
    }
    (state.trader as { rules?: unknown }).rules = { fish: { buy: 30, sell: 10, note: "text" }, tools: { buy: 8, sell: "x" } };
    expect(reload(state).trader.rules).toEqual({ fish: { buy: 30, sell: 30 }, tools: { buy: 8 } });
  });
});
