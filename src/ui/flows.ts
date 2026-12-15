/**
 * "Warenfluss": one good at a time, with its measured minute and the places it
 * comes from and goes to. The analysis is pure; `renderFlows` opens the economy modal.
 */
import { ALL_GOODS, BUILDING_DEFS, PROSPERITY_GOODS, TICK_MS, TIER_CONFIGS } from "../engine/buildings.ts";
import { getStorageCapacity } from "../engine/common.ts";
import { FLOW_WINDOW_TICKS, goodFlow, stockHistory, type GoodFlow } from "../engine/flows.ts";
import type { Building, BuildingType, CitizenTier, GameState, GoodType } from "../engine/types.ts";
import { DE, formatNumber, formatSigned } from "../i18n/de.ts";
import { FLOW } from "../i18n/flows.ts";
import { buildingCenterOf, consumersOf, producerOf, productionStatus } from "./advice.ts";
import { actionAttrs, buildingVisual, escapeHtml, goodIcon } from "./format.ts";
import { icon, type IconName } from "./icons.ts";

// --- Analysis -------------------------------------------------------------------------

export type FlowStatus = "waiting" | "collecting" | "empty" | "full" | "short" | "falling" | "rising" | "steady";

/** Ten seconds of measurement before the view names a trend. */
const TREND_MIN_TICKS = FLOW_WINDOW_TICKS / 6;

/** Compares measured facts only; it never projects the trend into the future. */
export function flowStatus(have: number, cap: number, flow: GoodFlow): FlowStatus {
  if (have <= 0) return "empty";
  if (have >= cap) return "full";
  if (flow.ticks === 0) return "waiting";
  if (flow.ticks < TREND_MIN_TICKS) return "collecting";
  if (flow.delta < 0) return have <= -flow.delta ? "short" : "falling";
  return flow.delta > 0 ? "rising" : "steady";
}

const isDone = (b: Building): boolean => b.buildProgress >= 100;
const isPleasure = (good: GoodType): boolean => (PROSPERITY_GOODS as readonly GoodType[]).includes(good);
const isMaterial = (good: GoodType): boolean => good === "wood" || good === "tools";

function wantsAtHome(b: Building, good: GoodType): boolean {
  return b.type === "house" && isDone(b) && TIER_CONFIGS[b.tier].needsGoods.includes(good);
}

/** Someone on the island uses this good already. */
export function isNeeded(state: GameState, good: GoodType): boolean {
  if (isMaterial(good)) return true;
  return state.buildings.some(
    (b) =>
      BUILDING_DEFS[b.type].consumes === good ||
      wantsAtHome(b, good) ||
      (isPleasure(good) && isDone(b) && (b.type === "tavern" || b.type === "guildhall")),
  );
}

export interface Elsewhere {
  producers: number;
  workshops: number;
  carts: number;
  ships: number;
}

/** Units that exist but are not in the warehouse. */
export function outsideStore(state: GameState, good: GoodType): Elsewhere {
  const out: Elsewhere = { producers: 0, workshops: 0, carts: 0, ships: 0 };
  for (const b of state.buildings) {
    const def = BUILDING_DEFS[b.type];
    if (def.produces === good) out.producers += b.outputBuffer;
    if (def.consumes === good) out.workshops += b.inputBuffer;
  }
  for (const cart of state.carts) {
    // Building-site and market carts only act out a delivery; their load never left the store.
    if (cart.good === good && (cart.role === "supply" || cart.role === "collect")) out.carts += cart.amount;
  }
  for (const ship of state.shipping?.ships ?? []) out.ships += ship.cargo[good] ?? 0;
  return out;
}

export interface FlowPlace {
  type?: BuildingType;
  tier?: CitizenTier;
  name: string;
  /** Number of buildings of this kind. */
  count: number;
  detail: string;
  blocked: boolean;
  /** The building worth looking at first. */
  target?: Building;
}

function issueOf(state: GameState, b: Building): string | undefined {
  return (FLOW.issue as Partial<Record<string, string>>)[productionStatus(state, b)];
}

/** All workshops of one type as a single entry that leads to the one needing attention. */
function workshops(state: GameState, type: BuildingType, side: "from" | "to"): FlowPlace {
  const name = DE.buildings[type].name;
  const all = state.buildings.filter((b) => b.type === type);
  if (all.length === 0) return { type, name, count: 0, detail: FLOW.notBuilt, blocked: false };
  const stock = (b: Building) => (side === "from" ? b.outputBuffer : b.inputBuffer);
  const ranked = all
    .map((b) => ({ b, issue: issueOf(state, b) }))
    .sort(
      (x, y) =>
        // Trouble first, unfinished sites last, then the fullest producer or the hungriest workshop.
        rank(x) - rank(y) || (side === "from" ? stock(y.b) - stock(x.b) : stock(x.b) - stock(y.b)),
    );
  const first = ranked[0]!;
  const total = all.reduce((n, b) => n + stock(b), 0);
  return {
    type,
    name,
    count: all.length,
    detail: first.issue ?? (side === "from" ? FLOW.ready(total) : FLOW.supplied(total)),
    blocked: rank(first) === 0 && first.issue !== FLOW.issue.incoming_input
      && first.issue !== FLOW.issue.awaiting_pickup && first.issue !== FLOW.issue.awaiting_input,
    target: first.b,
  };
}

function rank({ b, issue }: { b: Building; issue?: string }): number {
  if (!isDone(b)) return 2;
  return issue ? 0 : 1;
}

export function flowSources(state: GameState, good: GoodType): FlowPlace[] {
  const type = producerOf(good);
  return type ? [workshops(state, type, "from")] : [];
}

export function flowUses(state: GameState, good: GoodType): FlowPlace[] {
  const places = consumersOf(good).map((type) => workshops(state, type, "to"));
  if (good === "fish" || good === "cloth") {
    const homes = state.buildings.filter((b) => wantsAtHome(b, good)).sort((a, b) => a.satisfaction - b.satisfaction);
    places.push({
      type: "house",
      tier: homes[0]?.tier ?? (good === "cloth" ? 2 : 1),
      name: FLOW.residents,
      count: homes.length,
      detail: homes.length ? FLOW.homes(homes.length) : FLOW.noHomes[good],
      blocked: false,
      target: homes[0],
    });
  }
  if (isPleasure(good)) {
    for (const type of ["tavern", "guildhall"] as const) {
      const place = workshops(state, type, "to");
      places.push(place.target && !issueOf(state, place.target) ? { ...place, detail: FLOW.guests } : place);
    }
  }
  if (isMaterial(good)) {
    places.push({ name: FLOW.construction, count: 0, detail: FLOW.constructionDetail, blocked: false });
  }
  return places;
}

// --- Rendering ------------------------------------------------------------------------

const seconds = (ticks: number): number => Math.round((ticks * TICK_MS) / 1000);

const STATUS_ICON: Record<FlowStatus, IconName> = {
  waiting: "hourglass",
  collecting: "hourglass",
  empty: "warning",
  full: "warehouse",
  short: "warning",
  falling: "chevronDown",
  rising: "chevronUp",
  steady: "check",
};

function reasonText(status: FlowStatus, flow: GoodFlow, needed: boolean): string {
  const r = FLOW.reason;
  switch (status) {
    case "waiting":
      return "";
    case "empty":
      return needed ? r.emptyNeeded : r.emptyIdle;
    case "falling":
      return flow.used > flow.made ? r.fallingUsed : r.fallingMoved;
    case "rising":
      return flow.made > flow.used ? r.risingMade : r.risingMoved;
    case "steady":
      return flow.made === 0 && flow.used === 0 ? r.steadyIdle : r.steady;
    default:
      return r[status];
  }
}

// Raw goods often travel straight from one workshop to the next without
// touching the warehouse. Inspect each consumer before raising an alarm.
function suppliedDirectly(state: GameState, good: GoodType): boolean {
  let supplied = false;
  for (const b of state.buildings) {
    if (BUILDING_DEFS[b.type].consumes !== good || !isDone(b) || b.onFire || b.paused) continue;
    if (b.inputBuffer < 1 && !state.carts.some(c => c.targetBuildingId === b.id && c.role === "supply" &&
      c.state === "to_target" && c.amount > 0 && c.good === good)) return false;
    supplied = true;
  }
  return supplied;
}

function picker(state: GameState, selected: GoodType, cap: number): string {
  const buttons = ALL_GOODS.map((good) => {
    const have = state.goods[good];
    const status = flowStatus(have, cap, goodFlow(state, good));
    const alert = (status === "short" || status === "empty") && isNeeded(state, good) && !suppliedDirectly(state, good);
    const name = DE.goods[good];
    return `<button type="button" class="flow-good ${alert ? "is-alert" : ""}" data-action="flow-good" data-good="${good}" aria-pressed="${good === selected}" aria-label="${escapeHtml(FLOW.pickLabel(name, have, alert))}">${goodIcon(good)}<span>${escapeHtml(name)}</span></button>`;
  }).join("");
  return `<div class="flow-picker" role="group" aria-label="${FLOW.pick}">${buttons}</div>`;
}

const CHART = { top: 14, bottom: 86, minSpan: 4 };

function chart(good: GoodType, history: readonly number[]): string {
  const ticks = Math.max(0, history.length - 1);
  const low = Math.min(...history);
  const high = Math.max(...history);
  // A single unit must not look like a landslide, so the scale spans at least four.
  const span = Math.max(CHART.minSpan, high - low);
  const base = (low + high - span) / 2;
  const y = (v: number): string => (CHART.bottom - ((v - base) / span) * (CHART.bottom - CHART.top)).toFixed(1);
  const x = (i: number): number => FLOW_WINDOW_TICKS - ticks + i;
  let body = "";
  if (history.length > 0) {
    // Stock moves in whole units, so the line moves in steps.
    let path = `M${x(0)} ${y(history[0]!)}`;
    for (let i = 1; i <= ticks; i++) {
      if (history[i] !== history[i - 1]) path += `H${x(i)}V${y(history[i]!)}`;
    }
    const levels = high === low ? [high] : [high, low];
    body =
      levels.map((v) => `<span class="flow-level num" style="top:${y(v)}%"><span>${formatNumber(v)}</span></span>`).join("") +
      `<svg class="flow-line" viewBox="0 0 ${FLOW_WINDOW_TICKS} 100" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="${path}H${FLOW_WINDOW_TICKS}" vector-effect="non-scaling-stroke"/></svg>` +
      `<span class="flow-now" style="top:${y(history[ticks]!)}%"></span>`;
  }
  const gap = 100 - (ticks / FLOW_WINDOW_TICKS) * 100;
  const hatch =
    gap > 0
      ? `<span class="flow-gap" style="width:${gap.toFixed(1)}%">${gap >= 45 ? `<span>${FLOW.unmeasured}</span>` : ""}</span>`
      : "";
  const label = ticks
    ? FLOW.chart(DE.goods[good], history[0]!, history[ticks]!, low, high, seconds(ticks))
    : FLOW.status.waiting;
  return `
      <div class="flow-chart">
        <div class="flow-plot" role="img" aria-label="${escapeHtml(label)}"><div class="flow-area">${hatch}${body}</div></div>
        <div class="flow-axis small" aria-hidden="true"><span>${FLOW.axisStart}</span><span>${FLOW.axisEnd}</span></div>
      </div>`;
}

function stat(label: string, value: string, ic: IconName | null): string {
  return `<div class="flow-stat"><dt>${ic ? icon(ic) : ""}${label}</dt><dd class="num">${value}</dd></div>`;
}

function placeRow(place: FlowPlace): string {
  const visual = place.type
    ? buildingVisual(place.type, "flow-place-img", place.tier)
    : `<span class="flow-place-img flow-place-img--icon">${icon("house")}</span>`;
  const count = place.count > 1 && place.type !== "house" ? ` <span class="num muted">${FLOW.count(place.count)}</span>` : "";
  const inner = `${visual}<span class="flow-place-text"><strong>${escapeHtml(place.name)}${count}</strong><span class="small ${place.blocked ? "tone-bad" : "muted"}">${escapeHtml(place.detail)}</span></span>`;
  if (!place.target) return `<li><div class="flow-place ${place.type ? "is-absent" : ""}">${inner}</div></li>`;
  const attrs = actionAttrs({ kind: "focus", buildingId: place.target.id, pos: buildingCenterOf(place.target) });
  return `<li><button type="button" class="flow-place" ${attrs} aria-label="${escapeHtml(FLOW.show(place.name, place.detail))}">${inner}${icon("pin", "flow-place-pin")}</button></li>`;
}

function elsewhere(state: GameState, good: GoodType): string {
  const out = outsideStore(state, good);
  const parts: string[] = [];
  if (out.producers > 0) parts.push(FLOW.atProducers(out.producers));
  if (out.workshops > 0) parts.push(FLOW.inWorkshops(out.workshops));
  if (out.carts > 0) parts.push(FLOW.onCarts(out.carts));
  if (out.ships > 0) parts.push(FLOW.onShips(out.ships));
  const list = parts.length
    ? `<ul class="flow-outside-list">${parts.map((p) => `<li class="num">${p}</li>`).join("")}</ul>`
    : `<p>${FLOW.nowhere}</p>`;
  return `
      <div class="flow-outside">
        <div class="flow-outside-head"><h4>${FLOW.elsewhere}</h4>${list}</div>
        <p class="small muted">${FLOW.why}</p>
      </div>`;
}

/** First section of the economy modal. The island rests while the modal is open. */
export function renderFlows(state: GameState, good: GoodType): string {
  const cap = getStorageCapacity(state);
  const have = state.goods[good];
  const flow = goodFlow(state, good);
  const status = flowStatus(have, cap, flow);
  const needed = isNeeded(state, good);
  const direct = (status === "empty" || status === "short") && suppliedDirectly(state, good);
  const reason = direct ? FLOW.direct : reasonText(status, flow, needed);
  const tone = direct || (status === "empty" && !needed) ? "steady" : status;
  const measured = flow.ticks > 0;
  const value = (text: string): string => (measured ? text : FLOW.unknown);
  const complete = flow.ticks >= FLOW_WINDOW_TICKS;
  return `
    <section class="flow" aria-labelledby="flow-title">
      <header class="flow-head">
        <h3 id="flow-title">${FLOW.title}</h3>
        <span class="small ${complete ? "muted" : "flow-collecting"}">${complete ? "" : icon("hourglass")}${complete ? FLOW.window : FLOW.collecting(seconds(flow.ticks))}</span>
      </header>
      ${picker(state, good, cap)}
      <div class="flow-main">
        <div class="flow-now-card">
          <div class="flow-stock">${goodIcon(good)}<h4>${escapeHtml(DE.goods[good])}</h4></div>
          <p class="flow-have"><strong class="num">${formatNumber(have)}</strong> <span class="muted">${FLOW.inStore(cap)}</span></p>
          <p class="flow-status is-${tone}">${icon(STATUS_ICON[tone])}<strong>${direct ? FLOW.suppliedDirectly : FLOW.status[status]}</strong></p>
          ${reason ? `<p class="small flow-reason">${reason}</p>` : ""}
        </div>
        ${chart(good, stockHistory(state, good))}
      </div>
      ${measured ? "" : `<p class="flow-begin">${icon("info")}<span>${FLOW.begin}</span></p>`}
      <dl class="flow-stats">
        ${stat(FLOW.made, value(formatNumber(flow.made)), "plus")}
        ${stat(FLOW.used, value(formatNumber(flow.used)), "minus")}
        ${stat(FLOW.change, value(formatSigned(flow.delta)), "warehouse")}
      </dl>
      <div class="flow-places">
        <div><h4>${FLOW.from}</h4><ul>${flowSources(state, good).map(placeRow).join("")}</ul></div>
        <div><h4>${FLOW.to}</h4><ul>${flowUses(state, good).map(placeRow).join("")}</ul></div>
      </div>
      ${elsewhere(state, good)}
    </section>`;
}
