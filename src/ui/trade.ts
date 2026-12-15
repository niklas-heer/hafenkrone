/** Trade dialog controls: the amount per trade and the standing merchant rules. */
import { RULE_GOLD_RESERVE, type TradeDirection } from "../engine/trade.ts";
import type { GameState } from "../engine/types.ts";
import { DE, formatNumber } from "../i18n/de.ts";
import { TRADE } from "../i18n/trade.ts";
import type { TradeRow } from "./advice.ts";
import { escapeHtml, goodIcon } from "./format.ts";
import { icon } from "./icons.ts";

/** Infinity trades as much as possible. */
export const TRADE_AMOUNTS: readonly number[] = [1, 5, 10, 25, 50, Infinity];
const RULE_LEVELS = [5, 10, 15, 20, 30, 40, 50, 75, 100, 150, 200, 300, 400, 500, 750, 1000];

export function renderTradeAmount(amount: number): string {
  const buttons = TRADE_AMOUNTS.map((n) => {
    const max = n === Infinity;
    return `<button class="seg ${n === amount ? "is-active" : ""}" data-action="trade-amount" data-amount="${n}" aria-pressed="${n === amount}" ${max ? `aria-label="${TRADE.maxLabel}" title="${TRADE.maxLabel}"` : ""}>${max ? TRADE.max : n}</button>`;
  }).join("");
  return `
    <div class="trade-amount">
      <span id="trade-amount-label">${TRADE.amount}</span>
      <div class="segmented" role="group" aria-labelledby="trade-amount-label">${buttons}</div>
    </div>
    <p class="muted small">${TRADE.amountHint}</p>`;
}

function ruleSelect(row: TradeRow, side: TradeDirection, level: number | undefined): string {
  const label = side === "buy" ? TRADE.buyUpTo : TRADE.sellAbove;
  // A level at or above the storage limit could never trigger a sale. Keep the one already set.
  const levels = RULE_LEVELS.filter((n) => (side === "buy" ? n <= row.cap : n < row.cap));
  if (level !== undefined && !levels.includes(level)) levels.push(level);
  const options = levels
    .sort((a, b) => a - b)
    .map((n) => `<option value="${n}" ${n === level ? "selected" : ""}>${formatNumber(n)}</option>`)
    .join("");
  return `
    <label class="trade-rule ${level === undefined ? "" : "is-on"}"><span>${label}</span>
      <select data-action="trade-rule" data-good="${row.good}" data-side="${side}" aria-label="${escapeHtml(TRADE.ruleLabel(DE.goods[row.good], label))}">
        <option value="">${TRADE.off}</option>${options}
      </select>
    </label>`;
}

export function renderTradeRules(state: GameState, rows: readonly TradeRow[], open: boolean): string {
  const rules = state.trader.rules;
  const items = rows
    .map(
      (row) => `
      <li>
        <span class="good-cell">${goodIcon(row.good)}<span class="good-cell-text">${escapeHtml(DE.goods[row.good])}<span class="muted small num">${row.have} / ${row.cap}</span></span></span>
        ${ruleSelect(row, "buy", rules?.[row.good]?.buy)}${ruleSelect(row, "sell", rules?.[row.good]?.sell)}
      </li>`,
    )
    .join("");
  return `
    <section class="trade-rules">
      <button class="btn btn-ghost" data-action="trade-rules" aria-expanded="${open}">${icon("clock")}<span>${TRADE.rules}</span><span class="muted">${TRADE.rulesCount(Object.keys(rules ?? {}).length)}</span></button>
      ${open ? `<p class="muted small">${TRADE.rulesIntro(formatNumber(RULE_GOLD_RESERVE))}</p><ul>${items}</ul>` : ""}
    </section>`;
}
