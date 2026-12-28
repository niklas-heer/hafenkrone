import { afterEach, expect, it, vi } from "vitest";
import { computeEconomySummary, createInitialState } from "../engine/simulation.ts";
import { setTradeRule } from "../engine/trade.ts";
import { formatNotice } from "../i18n/de.ts";
import { renderModal, type ModalUiState } from "./modals.ts";
import { renderNotices } from "./panels.ts";
import { tradeRows } from "./advice.ts";
import { largerTrades, readTradeAmount, renderNeeds, writeTradeAmount } from "./trade.ts";

afterEach(() => vi.unstubAllGlobals());

const state = createInitialState(7);
state.trader.phase = "docked";
state.gold = 5000;
state.goods.wood = 37;
state.trader.stock.wood = 20;

function dialog(ui: Partial<ModalUiState> = {}) {
  return renderModal(state, computeEconomySummary(state), "trader", { bookTab: "goals", confirmNewIsland: false, ...ui });
}

it("prints the real amount and price on the buttons for the chosen quantity", () => {
  expect(dialog()).toContain("Kaufe 5 · 60");
  const bulk = dialog({ tradeAmount: 25 });
  expect(bulk).toContain("Kaufe 20 · 240");
  expect(bulk).toContain("Verkaufe 25 · +150");
  expect(bulk).toMatch(/data-amount="25" aria-pressed="true"/);
  expect(bulk.match(/aria-pressed="true"/g)).toHaveLength(1);
  expect(dialog({ tradeAmount: Infinity })).toContain("Verkaufe 37 · +222");
});

it("keeps the rules folded and off until the player opens and sets them", () => {
  expect(dialog()).toContain('data-action="trade-rules" aria-expanded="false"');
  expect(dialog()).not.toContain("<select");
  expect(dialog({ tradeRules: true })).not.toContain(" selected");
  setTradeRule(state, "wood", "sell", 33);
  const open = dialog({ tradeRules: true });
  expect(open).toContain('<option value="33" selected>33</option>');
  expect(open).toContain('aria-label="Holz: Verkaufen über"');
  expect(open).toContain("1 Ware");
});

it("explains automatic trades in German, even early in the game", () => {
  const params = { wood: -12, tools: 5, gold: -98 };
  const text = "Automatisch gehandelt: 12 Holz verkauft, 5 Werkzeug gekauft (−98 Taler).";
  expect(formatNotice("trader_rules", params)).toBe(text);
  state.notices = [{ id: 99, tick: state.tick, severity: "info", code: "trader_rules", params }];
  expect(renderNotices(state)).toContain(text);
});

function town(good: "wood" | "fish" | "cloth", have: number) {
  const s = createInitialState(7);
  s.trader.phase = "docked";
  s.trader.order = { good: "tools", amount: 1, gold: 1, fulfilled: true };
  s.gold = 5000;
  s.goods[good] = have;
  return s;
}
const row = (s: ReturnType<typeof town>, good: string, amount = 5) => tradeRows(s, amount, true).find((r) => r.good === good)!;
const sizes = (s: ReturnType<typeof town>, good: string, dir: "buy" | "sell", amount = 5) =>
  largerTrades(s, row(s, good, amount), dir).offers.map((q) => q.qty);

it("offers larger amounts only below the good that was just traded", () => {
  setTradeRule(state, "wood", "sell", null);
  expect(dialog()).not.toContain("trade-more");
  const again = dialog({ traded: { wood: { dir: "sell", above: false } } });
  expect(again.match(/class="trade-more"/g)).toHaveLength(1);
  expect(again.indexOf("trade-more")).toBeGreaterThan(again.indexOf("Verkaufe 5 · +30"));
  const above = dialog({ traded: { wood: { dir: "sell", above: true } } });
  expect(above.indexOf("trade-more")).toBeLessThan(above.indexOf("Verkaufe 5 · +30"));
  expect(again).toMatch(/data-dir="sell" data-good="wood" data-amount="10">.*Verkaufe 10 · \+60/);
  expect(again).toContain('data-action="trade-rules" data-good="wood" data-side="sell"');
  setTradeRule(state, "wood", "sell", 33);
  expect(dialog({ traded: { wood: { dir: "sell", above: false } } })).not.toContain('data-good="wood" data-side="sell">');
});

it("keeps goods for the order, open projects and the next days out of the larger sales", () => {
  const s = town("fish", 40);
  expect(sizes(s, "fish", "sell")).toEqual([10, 37]);
  s.trader.order = { good: "fish", amount: 12, gold: 90, fulfilled: false };
  expect(sizes(s, "fish", "sell")).toEqual([10, 25]);
  s.trader.order.fulfilled = true;
  expect(sizes(s, "fish", "sell")).toEqual([10, 37]);
  // Nothing is offered once the plain button already sells all there is to spare.
  expect(sizes(town("fish", 8), "fish", "sell")).toEqual([]);
  expect(sizes(s, "fish", "sell", Infinity)).toEqual([]);
});

it("leaves goods for a public work the town can decide on", () => {
  const s = town("cloth", 40);
  s.stats.harborStage = 5;
  s.stats.festivals = 1;
  const free = sizes(s, "cloth", "sell").at(-1)!;
  s.buildings.push({ ...s.buildings[0]!, id: 900, type: "market", buildProgress: 100, onFire: false, paused: false });
  expect(sizes(s, "cloth", "sell").at(-1)).toBe(free - 6);
});

it("buys larger amounts only within the ship, the storage and the usual gold reserve", () => {
  const s = town("wood", 0);
  s.trader.stock.wood = 60;
  expect(sizes(s, "wood", "buy")).toEqual([10, 25]);
  s.trader.stock.wood = 8;
  expect(sizes(s, "wood", "buy")).toEqual([8]);
  s.gold = 200 + 12 * 7;
  expect(sizes(s, "wood", "buy")).toEqual([]);
});

it("names what an order needs before the plain button takes it", () => {
  const s = town("fish", 14);
  s.trader.order = { good: "fish", amount: 12, gold: 90, fulfilled: false };
  expect(renderNeeds(s, row(s, "fish", 1))).toBe("");
  expect(renderNeeds(s, row(s, "fish"))).toContain("12 für den Auftrag");
});

it("remembers a plain amount, but never the maximum or a broken entry", () => {
  const saved = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) });
  expect(readTradeAmount()).toBe(5);
  writeTradeAmount(25);
  expect(readTradeAmount()).toBe(25);
  writeTradeAmount(Infinity);
  expect(readTradeAmount()).toBe(25);
  for (const broken of ["null", "Infinity", "7", "-5", "", "x"]) {
    saved.set([...saved.keys()][0]!, broken);
    expect(readTradeAmount(), broken).toBe(5);
  }
});
