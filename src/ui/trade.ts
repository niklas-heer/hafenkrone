/** Trade dialog controls: the amount per trade, larger amounts for one good and the standing merchant rules. */
import { harborOrder, orderReserve } from "../engine/harbor.ts";
import { neighborhoodStatus } from "../engine/neighborhood.ts";
import { WORKS } from "../engine/story.ts";
import { quoteTrade, RULE_GOLD_RESERVE, type TradeDirection, type TradeQuote } from "../engine/trade.ts";
import type { GameState, GoodType } from "../engine/types.ts";
import { communityPlan, workPlan } from "../engine/works.ts";
import { DE, formatNumber } from "../i18n/de.ts";
import { TRADE } from "../i18n/trade.ts";
import { TRADE_STEP, type TradeRow } from "./advice.ts";
import { coinIcon, escapeHtml, goodIcon } from "./format.ts";
import { icon } from "./icons.ts";

/** Infinity trades as much as possible. */
export const TRADE_AMOUNTS: readonly number[] = [1, 5, 10, 25, 50, Infinity];
const RULE_LEVELS = [5, 10, 15, 20, 30, 40, 50, 75, 100, 150, 200, 300, 400, 500, 750, 1000];

const AMOUNT_KEY = "hafenkrone.ui.tradeAmount";

/** The amount from the last visit. "Max." never returns on its own, so nobody sells a full store by surprise. */
export function readTradeAmount(): number {
  try {
    const saved = Number(localStorage.getItem(AMOUNT_KEY));
    return Number.isFinite(saved) && TRADE_AMOUNTS.includes(saved) ? saved : TRADE_STEP;
  } catch {
    return TRADE_STEP;
  }
}

export function writeTradeAmount(amount: number): void {
  if (!Number.isFinite(amount)) return;
  try {
    localStorage.setItem(AMOUNT_KEY, String(amount));
  } catch {
    // Without storage the choice lasts until the page closes.
  }
}

/** What open plans still need of a good: the delivery order, and the dearest project the town could decide on. */
export function plannedNeeds(state: GameState, good: GoodType): { order: number; project: number } {
  const order = harborOrder(state);
  let project = 0;
  if (state.stats.harborStage === 5 && state.stats.festivals) {
    for (const plan of [...WORKS.map((kind) => workPlan(state, kind)), communityPlan(state)]) {
      if (!plan?.site) continue;
      project = Math.max(project, (plan.good === good ? plan.goods : 0) + (good === "wood" ? plan.wood : 0));
    }
  }
  for (const thread of neighborhoodStatus(state)) {
    if (!thread.feat?.met) continue;
    for (const { cost } of thread.options) project = Math.max(project, cost.goods[good] ?? 0);
  }
  return { order: !order.fulfilled && order.good === good ? order.amount : 0, project };
}

/**
 * The goods traded since the dialog opened, with the last direction. Each shows its larger amounts
 * until the dialog closes: closing one earlier would pull the next button away from the finger.
 * `above` means there was no room left below the good.
 */
export type Traded = Partial<Record<GoodType, { dir: TradeDirection; above: boolean }>>;

/**
 * Up to two larger amounts for one good. Sales stop at what orders, projects and the next days
 * need. Purchases leave the same gold behind as the automatic rules.
 */
export function largerTrades(state: GameState, row: TradeRow, dir: TradeDirection): { offers: TradeQuote[]; keep: number } {
  const { order, project } = plannedNeeds(state, row.good);
  const keep = dir === "sell" ? order + project + orderReserve(state, row.good) : 0;
  const steps = TRADE_AMOUNTS.filter((n) => Number.isFinite(n) && n > row[dir].qty);
  const wanted = dir === "sell"
    ? [...steps.slice(0, 1), Math.floor(row.have) - keep].filter((n) => n > row.sell.qty && n <= row.have - keep)
    : steps.slice(0, 2);
  const offers = [...new Set(wanted)]
    .map((n) => quoteTrade(state, dir, row.good, n))
    // A purchase shrinks to the free storage. Drop it if that is no more than the plain button buys.
    .filter((q) => q.ok && q.qty > row[dir].qty && (dir === "sell" || state.gold - q.amount >= RULE_GOLD_RESERVE));
  return { offers: offers.filter((q, i) => offers.findIndex((o) => o.qty === q.qty) === i), keep };
}

export function renderLargerTrades(state: GameState, row: TradeRow, dir: TradeDirection): string {
  const { offers, keep } = largerTrades(state, row, dir);
  const automatic = state.trader.rules?.[row.good]?.[dir] === undefined;
  if (!offers.length && !automatic) return "";
  const buttons = offers
    .map((q) => `<button class="btn btn-sm btn-teal" data-action="trade" data-dir="${dir}" data-good="${row.good}" data-amount="${q.qty}">${coinIcon()}<span>${escapeHtml(DE.trade[dir](q.qty, formatNumber(q.amount)))}</span></button>`)
    .join("");
  const rule = automatic
    ? `<button class="btn btn-sm btn-ghost" data-action="trade-rules" data-good="${row.good}" data-side="${dir}" aria-label="${dir === "buy" ? TRADE.autoBuy : TRADE.autoSell}">${icon("clock")}<span>${TRADE.auto}</span></button>`
    : "";
  return `<tr class="trade-more" data-more="${row.good}"><td colspan="4"><div>
      ${offers.length ? `<span class="small">${TRADE.more(keep)}</span>` : ""}
      <div class="trade-actions">${buttons}${rule}</div>
    </div></td></tr>`;
}

/** Says before the tap that the plain sell button would take goods an order or a project needs. */
export function renderNeeds(state: GameState, row: TradeRow): string {
  const { order, project } = plannedNeeds(state, row.good);
  if (!row.sell.ok || !(order + project) || row.have - row.sell.qty >= order + project) return "";
  return `<span class="trade-used small">${escapeHtml(TRADE.needed(order, project))}</span>`;
}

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
      <li data-rule="${row.good}">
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
