/** Building inspector: status, house upgrade checklist, production bottlenecks and actions. */
import { upkeepShare } from "../engine/economyMode.ts";
import { GARDENS, gardenImpact, gardenCoverage, isGarden } from "../engine/gardens.ts";
import { householdLink } from "./neighbors.ts";
import { householdShopping } from "./household.ts";
import { GARDEN } from "../i18n/gardens.ts";
import { buildingAccess } from "../engine/connections.ts";
import { PLAN } from "../i18n/planning.ts";
import { isAddress } from "./streetChart.ts";
import { facingControls } from "./planning.ts";
import { BUILDING_DEFS, EMERGENCY_EXTINGUISH_COST, PROSPERITY_GOODS, TIER_CONFIGS } from "../engine/buildings.ts";
import {
  INPUT_BUFFER_CAPACITY,
  territoryRadius,
  computeEconomySummary,
  isCoveredBy,
  isCoveredByMarketOrKontor,
  prosperitySummary,
  woodcutterEfficiency,
} from "../engine/simulation.ts";
import type { Building, GameState } from "../engine/types.ts";
import { DE } from "../i18n/de.ts";
import {
  buildingCenterOf,
  houseCoverage,
  houseUpgradeChecklist,
  productionStatus,
  statusTone,
  type ChecklistItem,
} from "./advice.ts";
import { workshopRoute } from "../engine/townCare.ts";
import { STORY } from "../i18n/story.ts";
import { buildingVisual, escapeHtml, formatPerMinute, goodIcon, meter, productionStatusText, unitsPerMinute } from "./format.ts";
import { icon } from "./icons.ts";

function stat(label: string, value: string): string {
  return `<div class="stat"><span class="stat-label">${escapeHtml(label)}</span><span class="stat-value">${value}</span></div>`;
}

function checklistLabel(item: ChecklistItem): string {
  const c = DE.inspector.checklist;
  switch (item.key) {
    case "residents":
      return c.residents(item.current ?? 0, item.target ?? 0);
    case "satisfaction":
      return c.satisfaction(item.current ?? 0, item.target ?? 0);
    case "market":
      return c.market;
    case "chapel":
      return c.chapel;
    default:
      return c.good(DE.goods[item.key]);
  }
}

function houseBody(state: GameState, b: Building): string {
  const cfg = TIER_CONFIGS[b.tier];
  const c = buildingCenterOf(b);
  const cov = (ok: boolean, label: string) =>
    `<span class="cov ${ok ? "is-ok" : "is-missing"}">${icon(ok ? "check" : "close")}${escapeHtml(label)}</span>`;
  const ci = DE.inspector.coverageItems;
  const coverage = [
    cov(isCoveredByMarketOrKontor(state, c.x, c.y), ci.market),
    cov(isCoveredBy(state, c.x, c.y, "chapel"), ci.chapel),
    cov(isCoveredBy(state, c.x, c.y, "fire_station"), ci.fire_station),
    cov(isCoveredBy(state, c.x, c.y, "healer"), ci.healer),
    // Prosperity venues appear once the town has one, so early houses stay uncluttered.
    ...(["tavern", "guildhall", "school"] as const)
      .filter((t) => state.buildings.some((o) => o.type === t))
      .map((t) => cov(isCoveredBy(state, c.x, c.y, t), ci[t])),
  ].join("");

  const park = gardenCoverage(state)(b);
  const next = GARDENS.find(type => !park.kinds.includes(type));
  const offer = !park.bonus ? "" : `<div class="park-status">
    <strong>${icon("garden")} ${GARDEN.house(park.bonus)}</strong>
    ${next ? `<button class="btn btn-sm" data-action="select-tool" data-tool="${next}">${GARDEN.plant(DE.buildings[next].short)}</button>` : GARDEN.complete}
  </div>`;
  const head = `
    <div class="stats">
      ${stat(DE.inspector.residents, `${b.residents} / ${cfg.maxResidents}`)}
      ${stat(DE.inspector.satisfaction, `${DE.percent(Math.round(b.satisfaction))}${b.sick ? ` · ${DE.inspector.sick}` : ""}`)}
    </div>
    ${householdLink(state,b)}
    ${householdShopping(state, b)}
    <div class="section-label">${DE.inspector.coverage}</div>
    <div class="cov-row">${coverage}</div>${offer}`;

  const list = houseUpgradeChecklist(state, b);
  if (!list) return `${head}<p class="muted small">${DE.inspector.topTier}</p>`;

  const items = list.items
    .map(
      (i) =>
        `<li class="${i.ok ? "is-ok" : "is-missing"}">${icon(i.ok ? "check" : "close")}<span>${escapeHtml(checklistLabel(i))}</span></li>`,
    )
    .join("");
  const mats = list.materials
    .map((m) => {
      const short = m.have < m.need;
      return `<span class="cost-chip ${short ? "is-short" : ""}">${goodIcon(m.good)}<span class="num">${m.need}</span>${short ? `<span class="chip-missing">${DE.placement.missing(m.need - m.have)}</span>` : ""}</span>`;
    })
    .join("");
  return `
    ${head}
    <div class="section-label">${escapeHtml(DE.inspector.nextTier(DE.tiers[list.nextTier]))}</div>
    <ul class="checklist">${items}</ul>
    <div class="upgrade-row">
      <span class="small">${DE.inspector.upgradeProgress}</span>
      ${meter(list.progress, list.ready ? "meter-good" : "meter-brass")}
      <span class="num small">${DE.percent(Math.round(list.progress * 100))}</span>
    </div>
    ${mats ? `<div class="mats"><span class="small muted">${DE.inspector.materials}</span>${mats}</div>` : ""}`;
}

function productionBody(state: GameState, b: Building, includeStatus = true): string {
  const def = BUILDING_DEFS[b.type];
  const status = productionStatus(state, b);
  const tone = statusTone(status);
  const out = def.produces;
  const stats: string[] = [];
  if (out) stats.push(stat(DE.inspector.produces, `${goodIcon(out)} ${escapeHtml(DE.goods[out])}`));
  stats.push(stat(DE.inspector.efficiency, DE.percent(Math.round(b.efficiency * 100))));
  if (out) stats.push(stat(DE.inspector.output, `${b.outputBuffer} / ${def.maxOutputBuffer ?? 4}`));
  if (def.consumes) {
    const input = DE.inspector.inputValue(Math.min(b.inputBuffer, INPUT_BUFFER_CAPACITY), INPUT_BUFFER_CAPACITY);
    stats.push(stat(DE.inspector.input(DE.goods[def.consumes]), `${goodIcon(def.consumes)} ${input}`));
    const cap = computeEconomySummary(state).storageCapacity;
    stats.push(stat(DE.inspector.stock(DE.goods[def.consumes]), `${state.goods[def.consumes] ?? 0} / ${cap}`));
  }
  if (status === "working" || status === "few_trees" || status === "drought") {
    stats.push(stat(DE.inspector.rate, DE.inspector.rateValue(formatPerMinute(unitsPerMinute(b.type, b.efficiency)))));
  }
  if (b.type === "woodcutter") {
    stats.push(stat(DE.inspector.forestYield, DE.percent(Math.round(woodcutterEfficiency(state, b.x, b.y) * 100))));
  }
  stats.push(stat(DE.inspector.upkeep, DE.inspector.upkeepValue(b.paused ? 0 : upkeepShare(state.mode,def.upkeep))));
  const statusLine = includeStatus
    ? `<div class="status-line tone-${tone}">${icon(tone === "good" ? "check" : tone === "neutral" ? "hourglass" : "warning")}<span>${escapeHtml(productionStatusText(status, b.type))}</span></div>`
    : "";
  return `
    ${statusLine}
    ${out ? `<div class="workshop-link"><button class="btn btn-ghost btn-sm" data-action="open-modal" data-modal="economy" data-good="${def.consumes && b.inputBuffer < 1 ? def.consumes : out}">${icon("warehouse")}${DE.economy.title}</button>
      ${workshopRoute(state,b) ? `<small>${STORY.routes}</small>` : ""}</div>` : ""}
    <div class="stats">${stats.join("")}</div>`;
}

function serviceBody(state: GameState, b: Building, gardener: boolean): string {
  const def = BUILDING_DEFS[b.type];
  if (isGarden(b.type)) {
    const { nearby, improved, completed } = gardenImpact(state, b.type, b, b.id);
    return `<div class="park-status"><strong>${icon("garden")}
      ${improved ? GARDEN.impact(improved, completed) : nearby ? GARDEN.overlap : GARDEN.missing}
    </strong>${GARDEN.help}${gardener ? "" : `<span>${GARDEN.prize}</span>`}</div>`;
  }
  const stats: string[] = [];
  if (def.serviceRadius) {
    stats.push(stat(b.type === "kontor" ? DE.inspector.kontorRange : DE.inspector.radius, DE.inspector.radiusValue(def.serviceRadius)));
    const cov = houseCoverage(state, buildingCenterOf(b), def.serviceRadius, b.type);
    stats.push(stat(DE.inspector.housesInRange, String(cov.count)));
  }
  if (def.influenceRadius) stats.push(stat(DE.inspector.territory, DE.inspector.radiusValue(territoryRadius(state,b.type))));
  if (def.upkeep > 0) stats.push(stat(DE.inspector.upkeep, DE.inspector.upkeepValue(b.paused ? 0 : upkeepShare(state.mode,def.upkeep))));
  const note = b.type === "kontor" ? `<p class="muted small">${DE.inspector.kontorNote}</p>` : "";
  const prosperity = b.type === "tavern" || b.type === "guildhall" ? prosperityBody(state) : "";
  return `${note}${stats.length ? `<div class="stats">${stats.join("")}</div>` : ""}${prosperity}`;
}

/** Taverns and the Gildehaus explain the bonus and which prosperity goods are in stock. */
function prosperityBody(state: GameState): string {
  const p = prosperitySummary(state);
  const inStock = { bread: p.bread, cider: p.cider };
  const chips = PROSPERITY_GOODS.map(
    (g) =>
      `<span class="cov ${inStock[g] ? "is-ok" : "is-missing"}">${goodIcon(g)}${escapeHtml(DE.economy.prosperityStock(DE.goods[g], inStock[g]))}</span>`,
  ).join("");
  const missing = PROSPERITY_GOODS.filter((g) => !inStock[g]).map((g) => DE.goods[g]);
  return `
    <div class="section-label">${DE.inspector.prosperityTitle}</div>
    <div class="cov-row">${chips}</div>
    <div class="stats">${stat(DE.inspector.prosperityBonus, p.bonus > 0 ? `<span class="tone-good">+${p.bonus} ${DE.ui.gold}</span>` : DE.economy.prosperityNone)}</div>
    <p class="muted small">${escapeHtml(missing.length === PROSPERITY_GOODS.length ? DE.inspector.prosperityMissing(missing) : DE.inspector.prosperityNote)}</p>
    <button class="btn btn-sm" data-action="open-modal" data-modal="economy">${icon("warehouse")}<span>${DE.inspector.openEconomy}</span></button>`;
}

export function renderInspector(state: GameState, b: Building, confirmingDemolish: boolean, gardener = false): string {
  const info = DE.buildings[b.type];
  const def = BUILDING_DEFS[b.type];
  const stone = b.type === "road" && b.roadKind === "stone";
  const title = b.type === "house" ? DE.tierHouse[b.tier] : stone ? DE.ui.stone : info.name;
  const badges: string[] = [];
  if (b.onFire) badges.push(`<span class="badge badge-bad">${icon("fire")}${DE.inspector.onFire}</span>`);
  if (b.paused) badges.push(`<span class="badge badge-warn">${icon("pause")}${DE.inspector.paused}</span>`);
  if (b.buildProgress < 100) badges.push(`<span class="badge">${icon("hourglass")}${DE.inspector.underConstruction}</span>`);

  const inlineResume = Boolean(def.produces) && b.buildProgress >= 100 && b.paused && !b.onFire && !confirmingDemolish;
  let body: string;
  if (b.buildProgress < 100) {
    body = `
      <div class="upgrade-row">
        <span class="small">${DE.inspector.constructionProgress}</span>
        ${meter(b.buildProgress / 100, "meter-brass")}
        <span class="num small">${DE.percent(Math.round(b.buildProgress))}</span>
      </div>
      <p class="muted small">${DE.inspector.carriersOnTheWay}</p>`;
  } else if (b.type === "house") {
    body = houseBody(state, b);
  } else if (def.produces) {
    body = productionBody(state, b, !inlineResume);
  } else {
    body = serviceBody(state, b, gardener);
  }

  if (!confirmingDemolish) {
    let link = "", status = "";
    if (!b.onFire && isAddress(b)) {
      const access = buildingAccess(state, b);
      const label = access === "stone" ? PLAN.stoneLink : access === "dirt" ? PLAN.dirtLink : PLAN.missingLink;
      if (b.type !== "house") status = `<span class="${access ? "tone-good" : "muted"}">${label}</span>`;
      if (access !== "stone") {
        link = `<button class="btn connection-button" data-action="plan-connection" title="${label}">${icon("road")}${access ? PLAN.suggestPaving : PLAN.suggestRoad}</button>`;
      }
    }
    body = facingControls(state, b.type, b, b.facing, link, status) + body;
  }

  if (inlineResume) {
    body = `
      <div class="status-line tone-warn is-paused">
        <div class="status-msg">${icon("warning")}<span>${escapeHtml(productionStatusText("paused", b.type))}</span></div>
        <button class="btn btn-teal status-action" data-action="toggle-pause" data-id="${b.id}">${icon("play")}<span>${DE.inspector.resume}</span></button>
      </div>` + body;
  }

  const actions: string[] = [];
  if (confirmingDemolish) {
    actions.push(
      `<span class="confirm-q">${escapeHtml(DE.placement.demolishQuestion(title))}</span>`,
      `<button class="btn btn-ghost" data-action="cancel-demolish">${DE.inspector.keep}</button>`,
      `<button class="btn btn-danger" data-action="confirm-demolish" data-id="${b.id}">${icon("trash")}<span>${DE.inspector.confirmDemolish}</span></button>`,
    );
  } else {
    if (b.onFire) {
      actions.push(
        `<button class="btn btn-danger" data-action="extinguish" data-id="${b.id}">${icon("fire")}<span>${DE.inspector.extinguish(EMERGENCY_EXTINGUISH_COST)}</span></button>`,
      );
    }
    if (b.type === "house" && !b.onFire && b.buildProgress >= 100) {
      actions.push(`<button class="btn btn-teal" data-action="house-move">${icon("pin")}${DE.ui.moveHouse}</button>`);
    }
    if (!inlineResume && !isGarden(b.type) && b.type !== "house" && b.type !== "road" && b.type !== "kontor") {
      actions.push(
        `<button class="btn${b.paused && !b.onFire ? " btn-teal" : ""}" data-action="toggle-pause" data-id="${b.id}">${icon(b.paused ? "play" : "pause")}<span>${b.paused ? DE.inspector.resume : DE.inspector.pause}</span></button>`,
      );
    }
    if (b.type !== "kontor") {
      actions.push(
        `<button class="btn btn-ghost btn-danger-text" data-action="demolish-now" data-id="${b.id}" data-x="${b.x}" data-y="${b.y}">${icon("trash")}<span>${DE.inspector.demolish}</span></button>`,
      );
    }
  }

  return `
    <section class="panel inspector${b.onFire ? " is-burning" : ""}${inlineResume ? " is-paused" : ""}" aria-label="${escapeHtml(title)}">
      <header class="inspector-head">
        <span class="inspector-visual">${buildingVisual(b.type, "inspector-img", b.tier)}</span>
        <div class="inspector-titles">
          <h3>${escapeHtml(title)}</h3>
          <p class="muted small">${escapeHtml(stone ? DE.ui.pavedDesc : info.desc)}</p>
          ${badges.length ? `<div class="badges">${badges.join("")}</div>` : ""}
        </div>
        <button class="icon-btn" data-action="close-inspector" title="${DE.inspector.close}" aria-label="${DE.inspector.close}">${icon("close")}</button>
      </header>
      <div class="inspector-body" data-scroll-key="inspector">${body}</div>
      ${actions.length ? `<footer class="inspector-actions ${confirmingDemolish ? "is-confirming" : ""}">${actions.join("")}</footer>` : ""}
    </section>`;
}
