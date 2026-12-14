/** Building inspector: status, house upgrade checklist, production bottlenecks and actions. */
import { BUILDING_DEFS, EMERGENCY_EXTINGUISH_COST, TIER_CONFIGS } from "../engine/buildings.ts";
import { isCoveredBy, isCoveredByMarketOrKontor, woodcutterEfficiency } from "../engine/simulation.ts";
import type { Building, GameState } from "../engine/types.ts";
import { DE } from "../i18n/de.ts";
import {
  buildingCenterOf,
  houseCoverage,
  houseUpgradeChecklist,
  productionStatus,
  statusTone,
  type ChecklistItem,
  type ProductionStatus,
} from "./advice.ts";
import { buildingVisual, escapeHtml, goodIcon, meter } from "./format.ts";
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
    default:
      return c[item.key];
  }
}

function statusText(status: ProductionStatus, b: Building): string {
  const def = BUILDING_DEFS[b.type];
  const p = DE.production;
  switch (status) {
    case "storage_full":
      return p.storage_full(def.produces ? DE.goods[def.produces] : "");
    case "no_input_stock":
      return p.no_input_stock(def.consumes ? DE.goods[def.consumes] : "");
    case "awaiting_input":
      return p.awaiting_input(def.consumes ? DE.goods[def.consumes] : "");
    default:
      return p[status];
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
  ].join("");

  const head = `
    <div class="stats">
      ${stat(DE.inspector.residents, `${b.residents} / ${cfg.maxResidents}`)}
      ${stat(DE.inspector.satisfaction, `${Math.round(b.satisfaction)} %${b.sick ? ` · ${DE.inspector.sick}` : ""}`)}
    </div>
    <div class="section-label">${DE.inspector.coverage}</div>
    <div class="cov-row">${coverage}</div>`;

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
      <span class="num small">${Math.round(list.progress * 100)} %</span>
    </div>
    ${mats ? `<div class="mats"><span class="small muted">${DE.inspector.materials}</span>${mats}</div>` : ""}`;
}

function productionBody(state: GameState, b: Building): string {
  const def = BUILDING_DEFS[b.type];
  const status = productionStatus(state, b);
  const tone = statusTone(status);
  const out = def.produces;
  const stats: string[] = [];
  if (out) stats.push(stat(DE.inspector.produces, `${goodIcon(out)} ${escapeHtml(DE.goods[out])}`));
  stats.push(stat(DE.inspector.efficiency, `${Math.round(b.efficiency * 100)} %`));
  if (out) stats.push(stat(DE.inspector.output, `${b.outputBuffer} / ${def.maxOutputBuffer ?? 4}`));
  if (def.consumes) stats.push(stat(DE.inspector.input(DE.goods[def.consumes]), `${goodIcon(def.consumes)} ${b.inputBuffer}`));
  if (b.type === "woodcutter") {
    stats.push(stat(DE.inspector.forestYield, `${Math.round(woodcutterEfficiency(state, b.x, b.y) * 100)} %`));
  }
  stats.push(stat(DE.inspector.upkeep, DE.inspector.upkeepValue(def.upkeep)));
  return `
    <div class="status-line tone-${tone}">${icon(tone === "good" ? "check" : tone === "neutral" ? "hourglass" : "warning")}<span>${escapeHtml(statusText(status, b))}</span></div>
    <div class="stats">${stats.join("")}</div>`;
}

function serviceBody(state: GameState, b: Building): string {
  const def = BUILDING_DEFS[b.type];
  const stats: string[] = [];
  if (def.serviceRadius) {
    stats.push(stat(b.type === "kontor" ? DE.inspector.kontorRange : DE.inspector.radius, DE.inspector.radiusValue(def.serviceRadius)));
    const cov = houseCoverage(state, buildingCenterOf(b), def.serviceRadius, b.type);
    stats.push(stat(DE.inspector.housesInRange, String(cov.count)));
  }
  if (def.upkeep > 0) stats.push(stat(DE.inspector.upkeep, DE.inspector.upkeepValue(def.upkeep)));
  const note = b.type === "kontor" ? `<p class="muted small">${DE.inspector.kontorNote}</p>` : "";
  return `${note}${stats.length ? `<div class="stats">${stats.join("")}</div>` : ""}`;
}

export function renderInspector(state: GameState, b: Building, confirmingDemolish: boolean): string {
  const info = DE.buildings[b.type];
  const def = BUILDING_DEFS[b.type];
  const title = b.type === "house" ? DE.tierHouse[b.tier] : info.name;
  const badges: string[] = [];
  if (b.onFire) badges.push(`<span class="badge badge-bad">${icon("fire")}${DE.inspector.onFire}</span>`);
  if (b.paused) badges.push(`<span class="badge badge-warn">${icon("pause")}${DE.inspector.paused}</span>`);
  if (b.buildProgress < 100) badges.push(`<span class="badge">${icon("hourglass")}${DE.inspector.underConstruction}</span>`);

  let body: string;
  if (b.buildProgress < 100) {
    body = `
      <div class="upgrade-row">
        <span class="small">${DE.inspector.constructionProgress}</span>
        ${meter(b.buildProgress / 100, "meter-brass")}
        <span class="num small">${Math.round(b.buildProgress)} %</span>
      </div>
      <p class="muted small">${DE.inspector.carriersOnTheWay}</p>`;
  } else if (b.type === "house") {
    body = houseBody(state, b);
  } else if (def.produces) {
    body = productionBody(state, b);
  } else {
    body = serviceBody(state, b);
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
    if (b.type !== "house" && b.type !== "road" && b.type !== "kontor") {
      actions.push(
        `<button class="btn" data-action="toggle-pause" data-id="${b.id}">${icon(b.paused ? "play" : "pause")}<span>${b.paused ? DE.inspector.resume : DE.inspector.pause}</span></button>`,
      );
    }
    if (b.type !== "kontor") {
      actions.push(
        `<button class="btn btn-ghost btn-danger-text" data-action="demolish-now" data-id="${b.id}" data-x="${b.x}" data-y="${b.y}">${icon("trash")}<span>${DE.inspector.demolish}</span></button>`,
      );
    }
  }

  return `
    <section class="panel inspector ${b.onFire ? "is-burning" : ""}" aria-label="${escapeHtml(title)}">
      <header class="inspector-head">
        <span class="inspector-visual">${buildingVisual(b.type, "inspector-img", b.tier)}</span>
        <div class="inspector-titles">
          <h3>${escapeHtml(title)}</h3>
          <p class="muted small">${escapeHtml(info.desc)}</p>
          ${badges.length ? `<div class="badges">${badges.join("")}</div>` : ""}
        </div>
        <button class="icon-btn" data-action="close-inspector" title="${DE.inspector.close}" aria-label="${DE.inspector.close}">${icon("close")}</button>
      </header>
      <div class="inspector-body" data-scroll-key="inspector">${body}</div>
      ${actions.length ? `<footer class="inspector-actions ${confirmingDemolish ? "is-confirming" : ""}">${actions.join("")}</footer>` : ""}
    </section>`;
}
