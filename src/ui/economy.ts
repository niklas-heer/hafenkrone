/**
 * "Lager & Wirtschaft": the warehouse and production planner. The analysis
 * functions are pure and DOM-free; `renderEconomy` turns them into the modal body.
 */
import { renderFlows } from "./flows.ts";
import { ALL_GOODS, BUILD_MENU_ORDER, BUILDING_DEFS, PROSPERITY_GOODS, TIER_CONFIGS } from "../engine/buildings.ts";
import { isGarden } from "../engine/gardens.ts";
import { getHarborStage, HARBOR_STAGE_COUNT } from "../engine/harbor.ts";
import { isCoveredBy, isCoveredByMarketOrKontor, prosperitySummary } from "../engine/simulation.ts";
import type { BuildingType, EconomySummary, GameState, GoodType } from "../engine/types.ts";
import { DE, formatNumber, formatSigned } from "../i18n/de.ts";
import {
  buildingCenterOf,
  canAfford,
  consumersOf,
  costLines,
  CHAIN_GOODS,
  type ChainKey,
  productionPlans,
  producerOf,
  productionChain,
  productionStatus,
  prosperityAdvice,
  prosperitySteps,
  statusTone,
  type ProductionStatus,
} from "./advice.ts";
import {
  actionAttrs,
  actionIcon,
  actionLabel,
  buildingVisual,
  coinIcon,
  costChips,
  escapeHtml,
  formatAdvice,
  supplyControls,
  goodIcon,
  meter,
  formatPerMinute,
  productionStatusText,
  unitsPerMinute,
} from "./format.ts";
import { icon } from "./icons.ts";

// --- Analysis -------------------------------------------------------------------------

/** The finished goods whose chains the planner shows, in the order a town needs them. */
export { CHAIN_GOODS, type ChainKey };

/** Statuses that need the player: something is broken, not merely waiting a moment. */
function isBlocked(status: ProductionStatus): boolean {
  return status === "paused" || statusTone(status) === "bad";
}

const PRODUCING: ReadonlySet<ProductionStatus> = new Set(["working", "few_trees", "drought"]);

export interface ChainStep {
  type: BuildingType;
  output: GoodType;
  total: number;
  working: number;
  blocked: number;
  constructing: number;
  /** Units per minute at 1× speed across all workshops of this step. */
  rate: number;
  /** The most common reason a workshop of this step is blocked. */
  issue?: ProductionStatus;
}

export type ChainState = "running" | "stalled" | "building" | "missing";

export interface ChainView {
  key: ChainKey;
  steps: ChainStep[];
  state: ChainState;
}

function chainStep(state: GameState, type: BuildingType): ChainStep {
  const output = BUILDING_DEFS[type].produces!;
  const step: ChainStep = { type, output, total: 0, working: 0, blocked: 0, constructing: 0, rate: 0 };
  const issues = new Map<ProductionStatus, number>();
  for (const b of state.buildings) {
    if (b.type !== type) continue;
    step.total += 1;
    const status = productionStatus(state, b);
    if (status === "constructing") {
      step.constructing += 1;
    } else if (isBlocked(status)) {
      step.blocked += 1;
      issues.set(status, (issues.get(status) ?? 0) + 1);
    } else {
      step.working += 1;
      if (PRODUCING.has(status)) step.rate += unitsPerMinute(type, b.efficiency);
    }
  }
  let best = 0;
  for (const [status, count] of issues) {
    if (count > best) {
      best = count;
      step.issue = status;
    }
  }
  return step;
}

export function economyChains(state: GameState): ChainView[] {
  return CHAIN_GOODS.map((key) => {
    const steps = productionChain(key).map((type) => chainStep(state, type));
    let chainState: ChainState = "running";
    if (steps.some((s) => s.total === 0)) chainState = "missing";
    else if (steps.some((s) => s.working === 0 && s.constructing > 0)) chainState = "building";
    else if (steps.some((s) => s.working === 0)) chainState = "stalled";
    return { key, steps, state: chainState };
  });
}

export interface StockRow {
  good: GoodType;
  have: number;
  cap: number;
  madeBy: BuildingType[];
  usedBy: BuildingType[];
  /** Residents consume it (fish, cloth). */
  residents: boolean;
  /** Served in Taverne and Gildehaus for the prosperity bonus. */
  prosperity: boolean;
  /** Spent on construction and house upgrades. */
  material: boolean;
}

export function stockRows(state: GameState, econ: EconomySummary): StockRow[] {
  const residentGoods = new Set<GoodType>(Object.values(TIER_CONFIGS).flatMap((c) => c.needsGoods));
  const prosperityGoods = new Set<GoodType>(PROSPERITY_GOODS);
  return ALL_GOODS.map((good) => ({
    good,
    have: state.goods[good] ?? 0,
    cap: econ.storageCapacity,
    madeBy: (Object.keys(BUILDING_DEFS) as BuildingType[]).filter(
      (t) => BUILDING_DEFS[t].produces === good && BUILDING_DEFS[t].buildable,
    ),
    usedBy: consumersOf(good),
    residents: residentGoods.has(good),
    prosperity: prosperityGoods.has(good),
    material: good === "wood" || good === "tools",
  }));
}

export const SERVICE_TYPES = ["market", "chapel", "fire_station", "healer", "tavern", "guildhall"] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export interface ServiceRow {
  type: ServiceType;
  built: number;
  covered: number;
  houses: number;
}

export function serviceRows(state: GameState): ServiceRow[] {
  const houses = state.buildings.filter((b) => b.type === "house" && b.buildProgress >= 100);
  return SERVICE_TYPES.map((type) => {
    let covered = 0;
    for (const h of houses) {
      const c = buildingCenterOf(h);
      const ok = type === "market" ? isCoveredByMarketOrKontor(state, c.x, c.y) : isCoveredBy(state, c.x, c.y, type);
      if (ok) covered += 1;
    }
    const built = state.buildings.filter((b) => b.type === type).length;
    return { type, built, covered, houses: houses.length };
  });
}

/** Optional gardens do not count as gaps in the town economy. */
export function missingBuildings(state: GameState): BuildingType[] {
  const built = new Set(state.buildings.map((b) => b.type));
  return BUILD_MENU_ORDER.filter((t) => t !== "road" && !isGarden(t) && BUILDING_DEFS[t].buildable && !built.has(t));
}

// --- Rendering -------------------------------------------------------------------------

const E = DE.economy;

function names(types: readonly BuildingType[]): string {
  return types.map((t) => DE.buildings[t].name).join(", ");
}

function buildButton(type: BuildingType, small = true): string {
  const name = DE.buildings[type].name;
  return `<button class="btn ${small ? "btn-sm" : ""} btn-teal" data-action="select-tool" data-tool="${type}" data-keep="1">${icon("plus")}<span>${escapeHtml(E.build(name))}</span></button>`;
}

function summary(state: GameState, econ: EconomySummary): string {
  const tiles: Array<[string, string, string, string]> = [
    [coinIcon(), DE.ui.gold, formatNumber(state.gold), ""],
    [icon("book"), DE.book.net, formatSigned(econ.netPerCycle), econ.netPerCycle >= 0 ? "tone-good" : "tone-bad"],
    [
      icon("crown"),
      E.prosperityGross,
      econ.prosperityPerCycle > 0 ? formatSigned(econ.prosperityPerCycle) : "–",
      econ.prosperityPerCycle > 0 ? "tone-good" : "",
    ],
    [icon("warehouse"), DE.ui.storage, E.stockCap(econ.storageCapacity), ""],
  ];
  return `<div class="eco-summary">${tiles
    .map(
      ([ic, label, value, tone]) =>
        `<div class="eco-summary-tile">${ic}<span class="eco-summary-text"><span class="small muted">${escapeHtml(label)}</span><strong class="num ${tone}">${escapeHtml(value)}</strong></span></div>`,
    )
    .join("")}</div>`;
}

function goalSection(state: GameState): string {
  const steps = prosperitySteps(state);
  const done = steps.filter((s) => s.done).length;
  const lit = getHarborStage(state) >= HARBOR_STAGE_COUNT;
  const list = steps
    .map(
      (s) =>
        `<li class="${s.done ? "is-done" : ""}">${icon(s.done ? "check" : "chevronRight")}<span>${escapeHtml(E.goalSteps[s.key])}</span></li>`,
    )
    .join("");
  let next = `<p class="eco-goal-next tone-good">${icon("crown", "inline-icon")}${escapeHtml(E.goalDone)}</p>`;
  if (done < steps.length) {
    const advice = prosperityAdvice(state);
    // Before the lighthouse, name the next building plainly instead of celebrating a fire not yet lit.
    const text =
      advice.code === "prosperity_next" && !lit
        ? formatAdvice({ ...advice, code: "build_building" })
        : formatAdvice(advice);
    const action =
      advice.action && !(advice.action.kind === "modal" && advice.action.modal === "economy")
        ? advice.action
        : undefined;
    next = `<div class="eco-goal-next"><span>${escapeHtml(text)}</span>${
      action
        ? `<button class="btn btn-sm btn-teal" ${actionAttrs(action)}>${actionIcon(action)}<span>${escapeHtml(actionLabel(action))}</span></button>`
        : ""
    }</div>`;
  }
  return `
    <section class="eco-goal ${lit ? "is-lit" : ""}">
      <div class="eco-goal-head">
        <span class="eco-goal-emblem">${icon(lit ? "crown" : "lighthouse")}</span>
        <div>
          <h3>${E.goalTitle}</h3>
          <p class="small muted">${lit ? E.goalIntroLit : E.goalIntroPending}</p>
        </div>
        <span class="num eco-goal-count">${E.goalProgress(done, steps.length)}</span>
      </div>
      ${meter(done / steps.length, done === steps.length ? "meter-good" : "meter-brass")}
      <ol class="eco-goal-steps">${list}</ol>
      ${next}
    </section>`;
}

function stockSection(state: GameState, econ: EconomySummary): string {
  const tiles = stockRows(state, econ)
    .map((row) => {
      const ratio = row.cap > 0 ? row.have / row.cap : 0;
      const full = row.have >= row.cap;
      const empty = row.have <= 0;
      const tags: string[] = [];
      if (row.madeBy.length) tags.push(E.madeBy(names(row.madeBy)));
      const uses = [
        ...row.usedBy.map((t) => DE.buildings[t].name),
        ...(row.residents ? [E.residents] : []),
        ...(row.prosperity ? [E.prosperityUse] : []),
        ...(row.material ? [E.buildMaterial] : []),
      ];
      if (uses.length) tags.push(E.usedBy(uses.join(", ")));
      const flag = full
        ? `<span class="tag eco-tag-warn">${E.full}</span>`
        : empty
          ? `<span class="tag eco-tag-empty">${E.empty}</span>`
          : "";
      return `
        <li class="eco-stock ${full ? "is-full" : ""} ${empty ? "is-empty" : ""}">
          <span class="eco-stock-icon">${goodIcon(row.good)}</span>
          <div class="eco-stock-main">
            <div class="eco-stock-top"><strong>${escapeHtml(DE.goods[row.good])}</strong>${flag}<span class="num eco-stock-num">${row.have}<span class="muted"> / ${row.cap}</span></span></div>
            ${meter(ratio, full ? "meter-warn" : "meter-brass")}
            <span class="small muted">${escapeHtml(tags.join(" · "))}</span>
          </div>
        </li>`;
    })
    .join("");
  return `
    <h3 class="section-title">${E.stockTitle}</h3>
    <p class="small muted">${E.stockHint}</p>
    <ul class="eco-stock-grid">${tiles}</ul>`;
}

function stepCard(step: ChainStep, hasBuildControl: boolean): string {
  const name = DE.buildings[step.type].name;
  let counts: string;
  if (step.total === 0) {
    counts = `<span class="small muted">${E.notBuilt}</span>${hasBuildControl ? "" : buildButton(step.type)}`;
  } else {
    const parts = [`<span class="eco-count is-good">${icon("check")}${E.working(step.working)}</span>`];
    if (step.blocked > 0)
      parts.push(`<span class="eco-count is-bad">${icon("warning")}${E.blocked(step.blocked)}</span>`);
    if (step.constructing > 0)
      parts.push(`<span class="eco-count">${icon("hourglass")}${E.constructing(step.constructing)}</span>`);
    if (step.rate > 0)
      parts.push(`<span class="eco-count">${icon("clock")}${E.rate(formatPerMinute(step.rate))}</span>`);
    counts = parts.join("");
  }
  const issue = step.issue
    ? `<p class="eco-step-issue small">${escapeHtml(productionStatusText(step.issue, step.type))}</p>`
    : "";
  return `
    <div class="eco-step ${step.total === 0 ? "is-missing" : step.blocked > 0 ? "is-blocked" : ""}">
      ${buildingVisual(step.type, "eco-step-img")}
      <strong class="eco-step-name">${escapeHtml(name)}</strong>
      <div class="eco-step-counts">${counts}</div>
      ${issue}
    </div>`;
}

function chainForecast(state: GameState, good: ChainKey, forecast: ReturnType<typeof productionPlans>[ChainKey]): string {
  const { people, amount, festivals, construction, steps, advice } = forecast;
  const need = good === "wood" || good === "tools"
    ? E.projectDemand(DE.goods[good], amount, Math.max(0, amount - state.goods[good]), construction)
    : good === "bread" || good === "cider"
      ? E.guestDemand(good, people, amount, festivals)
      : E.dailyDemand(good, people, amount);
  const targets = steps.filter(step => step.target > 0).map(step =>
    DE.advice.capacityCount(DE.buildings[step.type].name, step.count, step.target));
  const action = advice?.action;
  const controls = advice?.plan ? supplyControls(state, advice)
    : action ? `<button class="btn btn-sm btn-teal" ${actionAttrs(action)}>${actionIcon(action)}${escapeHtml(actionLabel(action))}</button>` : "";
  return `<div class="eco-forecast small"><strong>${escapeHtml(need)}</strong>
    ${advice ? `<span>${escapeHtml(formatAdvice(advice))}</span>` : ""}
    ${controls || targets.map(text => `<span>${escapeHtml(text)}</span>`).join("")}</div>`;
}

function chainSection(state: GameState): string {
  const forecasts = productionPlans(state);
  const cards = economyChains(state)
    .map((chain) => {
      const flow: string[] = [];
      const forecast = forecasts[chain.key];
      chain.steps.forEach((step) => {
        const guided = forecast.advice?.plan?.some(p => p.type === step.type && p.add > 0);
        flow.push(stepCard(step, !!guided && canAfford(state, step.type)));
        flow.push(
          `<span class="eco-arrow" title="${escapeHtml(DE.goods[step.output])}">${icon("arrowRight", "eco-arrow-line")}${goodIcon(step.output)}</span>`,
        );
      });
      const have = state.goods[chain.key] ?? 0;
      flow.push(
        `<div class="eco-output">${goodIcon(chain.key, "res-lg")}<strong class="num">${have}</strong><span class="small muted">${escapeHtml(DE.goods[chain.key])}</span></div>`,
      );
      return `
        <article class="eco-chain is-${chain.state}">
          <header class="eco-chain-head">
            <span class="eco-chain-icon">${goodIcon(chain.key)}</span>
            <div class="eco-chain-title">
              <h4>${escapeHtml(E.chainNames[chain.key])}</h4>
              <span class="small muted">${escapeHtml(E.chainPurpose[chain.key])}</span>
            </div>
            <span class="eco-pill is-${chain.state}">${E.chainState[chain.state]}</span>
          </header>
          <div class="eco-flow">${flow.join("")}</div>
          ${chainForecast(state, chain.key, forecast)}
        </article>`;
    })
    .join("");
  return `
    <h3 class="section-title">${E.chainsTitle}</h3>
    <p class="small muted">${E.chainsIntro}</p>
    <div class="eco-chains">${cards}</div>`;
}

function servicesSection(state: GameState): string {
  const rows = serviceRows(state)
    .map((row) => {
      const ratio = row.houses > 0 ? row.covered / row.houses : 0;
      const name = row.type === "market" ? E.marketLabel : DE.buildings[row.type].name;
      const action = row.built === 0 && row.type !== "market" ? buildButton(row.type) : "";
      return `
        <li class="eco-service">
          ${buildingVisual(row.type, "eco-service-img")}
          <div class="eco-service-main">
            <div class="eco-service-top"><strong>${escapeHtml(name)}</strong><span class="num small">${E.coverage(row.covered, row.houses)}</span></div>
            ${meter(ratio, ratio >= 1 ? "meter-good" : "meter-brass")}
            <span class="small muted">${escapeHtml(E.serviceBenefit[row.type])}</span>
          </div>
          ${action}
        </li>`;
    })
    .join("");
  return `
    <h3 class="section-title">${E.servicesTitle}</h3>
    <p class="small muted">${E.servicesIntro}</p>
    <ul class="eco-services">${rows}</ul>`;
}

function prosperitySection(state: GameState): string {
  const p = prosperitySummary(state);
  const inStock = { bread: p.bread, cider: p.cider };
  const chips = PROSPERITY_GOODS.map(
    (g) =>
      `<span class="cov ${inStock[g] ? "is-ok" : "is-missing"}">${goodIcon(g)}${escapeHtml(E.prosperityStock(DE.goods[g], inStock[g]))}</span>`,
  ).join("");
  const festivals = state.stats.festivals ?? 0;
  return `
    <section class="eco-prosperity ${p.bonus > 0 ? "is-flowing" : ""}">
      <div class="eco-prosperity-head">
        <span class="eco-goal-emblem">${icon("crown")}</span>
        <div>
          <h3>${E.prosperityTitle}</h3>
          <strong class="num ${p.bonus > 0 ? "tone-good" : "muted"}">${p.bonus > 0 ? E.prosperityBonus(p.bonus) : E.prosperityNone}</strong>
        </div>
      </div>
      <p class="small">${E.prosperityIntro}</p>
      <div class="cov-row">${chips}</div>
      <ul class="eco-prosperity-facts small">
        <li>${icon("house")}${escapeHtml(E.tavernHouses(p.tavernHouses))}</li>
        <li>${icon("people")}${escapeHtml(E.guildhallHouses(p.guildhallHouses))}</li>
        ${festivals > 0 ? `<li>${icon("sparkle")}${escapeHtml(E.festivals(festivals))}</li>` : ""}
      </ul>
    </section>`;
}

function missingSection(state: GameState): string {
  const missing = missingBuildings(state);
  if (missing.length === 0) {
    return `<h3 class="section-title">${E.missingTitle}</h3><p class="muted">${E.missingNone}</p>`;
  }
  const built = new Set(state.buildings.map((b) => b.type));
  const cards = missing
    .map((type) => {
      const info = DE.buildings[type];
      const input = BUILDING_DEFS[type].consumes;
      const supplier = input ? producerOf(input) : undefined;
      const needs =
        supplier && !built.has(supplier)
          ? `<span class="small tone-warn">${escapeHtml(E.needsFirst(DE.buildings[supplier].name))}</span>`
          : "";
      return `
        <li class="eco-missing">
          ${buildingVisual(type, "eco-missing-img")}
          <div class="eco-missing-main">
            <strong>${escapeHtml(info.name)}</strong>
            <span class="small muted">${escapeHtml(info.desc)}</span>
            ${needs}
            <div class="eco-missing-cost">${costChips(costLines(state, type), true)}</div>
          </div>
          ${buildButton(type)}
        </li>`;
    })
    .join("");
  return `
    <h3 class="section-title">${E.missingTitle}</h3>
    <p class="small muted">${E.missingIntro}</p>
    <ul class="eco-missing-list">${cards}</ul>`;
}

/** Body of the economy modal; `modals.ts` wraps it in the shared dialog shell. */
export function renderEconomy(state: GameState, econ: EconomySummary, good: GoodType = "wood"): string {
  return `
    <div class="eco">
      ${renderFlows(state, good)}
      ${summary(state, econ)}
      ${getHarborStage(state) >= HARBOR_STAGE_COUNT ? goalSection(state) : ""}
      ${stockSection(state, econ)}
      ${chainSection(state)}
      <div class="eco-two">
        ${servicesSection(state)}
        ${prosperitySection(state)}
      </div>
      ${missingSection(state)}
    </div>`;
}
