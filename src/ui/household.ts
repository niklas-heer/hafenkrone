/** What one home bought today, read from the saved shopping ledger. */
import { clock, slots } from "../engine/traffic.ts";
import type { Building, GameState } from "../engine/types.ts";
import { DE } from "../i18n/de.ts";
import { HOUSEHOLD as H } from "../i18n/household.ts";
import { goodIcon } from "./format.ts";
import { icon } from "./icons.ts";

export interface Groceries {
  /** Bought and still being carried home. */
  bread: number;
  fish: number;
  /** Carried home today, whether or not it has been eaten since. */
  delivered: number;
  /** Meals at home, including leftovers from earlier days. */
  pantry: number;
  /** Trips today that found neither fish nor bread. */
  soldOut: number;
}

export function householdGroceries(state: GameState, home: number): Groceries {
  const result: Groceries = { bread: 0, fish: 0, delivered: 0, pantry: 0, soldOut: 0 };
  const ledger = state.mobility;
  if (!ledger) return result;
  result.pantry = ledger.pantry.find(([house]) => house === home)?.[1] ?? 0;
  // The ledger pauses while the town runs without street plans. Settle the
  // gap here as Mobility does on its return, without touching the save.
  const seen = clock(ledger.tick);
  const now = seen + Math.max(0, state.tick - ledger.tick) * 2;
  const today = now < slots;
  for (const [person, item, due] of ledger.sales) {
    if (Math.floor(person / 32) !== home) continue;
    if (item && due > seen && due <= now) result.pantry++;
    if (!today) continue;
    if (!item) result.soldOut++;
    else if (due <= now) result.delivered++;
    else result[item === 1 ? "bread" : "fish"]++;
  }
  return result;
}

export function householdShopping(state: GameState, b: Building): string {
  if (b.type !== "house" || !b.residents || b.onFire || b.buildProgress < 100) return "";
  const g = householdGroceries(state, b.id);
  const chips: string[] = [];
  for (const good of ["bread", "fish"] as const) {
    if (g[good]) chips.push(`<span class="cov is-moving">${goodIcon(good)}${H.onTheWay(g[good], DE.goods[good])}</span>`);
  }
  if (g.pantry) chips.push(`<span class="cov is-ok">${icon("house")}${H.pantry(g.pantry)}</span>`);
  else if (g.delivered) chips.push(`<span class="cov is-ok">${icon("check")}${H.delivered(g.delivered)}</span>`);
  if (g.soldOut) chips.push(`<span class="cov is-missing" title="${H.soldOutWhy}">${icon("close")}${H.soldOut(g.soldOut)}</span>`);
  return `<div class="household">
    <div class="household-head"><span class="section-label">${H.title}</span>
      <button class="btn btn-sm" data-action="visit" data-id="routes" data-home="${b.id}" title="${H.followLabel}" aria-label="${H.follow}: ${H.followLabel}">${icon("people")}<span>${H.follow}</span></button></div>
    ${chips.length ? `<div class="cov-row">${chips.join("")}</div>` : `<p class="muted small">${H.none}</p>`}
  </div>`;
}
