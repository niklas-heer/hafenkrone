import { expect, it } from "vitest";
import { computeEconomySummary, createInitialState } from "../engine/simulation.ts";
import { setTradeRule } from "../engine/trade.ts";
import { formatNotice } from "../i18n/de.ts";
import { renderModal, type ModalUiState } from "./modals.ts";
import { renderNotices } from "./panels.ts";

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
