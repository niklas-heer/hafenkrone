import {
  aimButton,
  nextAim,
  readyHonors,
  renderCollapsedHonorPill,
  renderGoalHonorStrip,
  renderHarborBookButton,
} from "./story.ts";
import { ENDOWMENT } from "../engine/ambitions.ts";
import { STORY, TITLES } from "../i18n/story.ts";
import { hasPost } from "../engine/neighbors.ts";
import { PEOPLE } from "../i18n/neighbors.ts";
import { campaignLink } from "./campaign.ts";
import { charterPath, nearestDream, type CharterPath } from "./charterPath.ts";
import { collapsedPath, renderNearestDream, renderPathCard } from "./charterPathCard.ts";
import { C } from "../i18n/campaign.ts";
import { STAGES } from "../engine/destinations.ts";
import { AUDIO } from "../i18n/audio.ts";
import type { AudioMix } from "../audio/sound.ts";
import { roadAccess, type RoadPlan } from "../engine/roads.ts";
import { buildingAccess } from "../engine/connections.ts";
import { meetsStreetGrade } from "../engine/streetNetwork.ts";
import { getTile, isLandTile, roadKindOf } from "../engine/pathfinding.ts";
import type { Building, Facing, PlacementError, RoadKind } from "../engine/types.ts";
import { previewHouseMove } from "../engine/housing.ts";
import { roadPanel, facingControls } from "./planning.ts";
import { PLAN } from "../i18n/planning.ts";
import { renderMedalBadge } from "./atlasBadges.ts";
/** Always-visible HUD regions: top bar, goal card, notices, camera controls, build dock, placement bar. */
import { gardenImpact, isGarden, fitsGardenPlan } from "../engine/gardens.ts";
import { GARDEN } from "../i18n/gardens.ts";
import { DISCOVERY_BUILDINGS, unlockedBuilding } from "../engine/discoveries.ts";
import { BUILDING_DEFS, BUILD_MENU_ORDER, TICK_MS } from "../engine/buildings.ts";
import { traderCountdown } from "../engine/harbor.ts";
import {
  getBuildingAt,
  isCoveredByMarketOrKontor,
  isWithinTerritory,
  type computeEconomySummary,
} from "../engine/simulation.ts";
import type { BuildingType, GameState, GridPos } from "../engine/types.ts";
import { DE, formatAge, formatClock, formatNotice, formatNumber, formatSigned } from "../i18n/de.ts";
import { buildPreview, centerOf, costLines, currentGoal, demolishPreview, prosperitySteps, type GoalView } from "./advice.ts";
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
  formatPreviewNote,
  goodIcon,
  meter,
  noticeIconName,
  rewardChips,
} from "./format.ts";
import { icon } from "./icons.ts";

export type Economy = ReturnType<typeof computeEconomySummary>;
export type Tool = BuildingType | "demolish";

/** How long a notice stays in the on-map list, in simulation ticks (20 s at 1×). */
const NOTICE_VISIBLE_TICKS = 80;
import { TOWN } from "../i18n/town.ts";
const NOTICE_LIST_MAX = 1;
/** Notices younger than this slide in; older ones re-render without animating. */
const NOTICE_FRESH_TICKS = 6;

import type { PerformanceMode } from "./performanceOverlay.ts";

export function renderTopBar(
  state: GameState,
  econ: Economy,
  mix: Pick<AudioMix, "music" | "effects" | "voice">,
  waiting = false,
  performanceMode: PerformanceMode = "off",
): string {
  const post=hasPost(state);
  const audioLabel = escapeHtml(`${AUDIO.title} · ${AUDIO.status(!!mix.music, !!mix.effects, !!mix.voice)}`);
  const cap = econ.storageCapacity;
  // Introduce textiles together, and keep both counters visible through a shortage.
  const textiles = (state.stats.harborStage ?? 0) >= 3 || state.goods.cloth > 0 || state.goods.wool > 0 ||
    state.buildings.some(b => b.type === "sheep_farm" || b.type === "weaver" || (b.type === "house" && b.tier > 1));
  const stocks = textiles ? ["wood", "tools", "fish", "wool", "cloth"] as const : ["wood", "tools", "fish"] as const;
  const goods = stocks
    .map((g) => {
      const have = state.goods[g];
      const full = have >= cap;
      const low = have === 0;
      return `<button data-action="open-modal" data-modal="economy" data-good="${g}" aria-label="${escapeHtml(DE.hud.goodTitle(DE.goods[g], have, cap))}" class="res stock-chip ${full ? "is-full" : ""} ${low ? "is-empty" : ""}" title="${escapeHtml(DE.hud.goodTitle(DE.goods[g], have, cap))}">
      ${goodIcon(g)}${textiles ? "" : `<small class="stock-name">${DE.goods[g]}</small>`}<span class="num">${formatNumber(have)}</span>
    </button>`;
    })
    .join("");

  const net = econ.netPerCycle;
  const docked = state.trader.phase === "docked";
  const countdown = formatClock(traderCountdown(state));

  const speeds = ([0, 1, 2, 3] as const)
    .map((s) => {
      const label = s === 0 ? icon("pause") : `${s}×`;
      const active = (waiting ? 3 : state.speed) === s;
      return `<button class="seg ${active ? "is-active" : ""}" data-action="speed" data-speed="${s}" aria-keyshortcuts="${s === 0 ? "0 Space" : s}" aria-pressed="${active}" title="${DE.hud.speedLabels[s]} (${DE.hud.speedShortcut(s)})" aria-label="${DE.hud.speedLabels[s]}">${label}</button>`;
    })
    .join("");

  return `
    <div class="bar bar-resources" role="group" aria-label="${DE.ui.storage}">
      <button class="res res-gold-btn" data-action="open-modal" data-modal="harbor" data-tab="treasury" title="${escapeHtml(DE.hud.goldTitle(formatSigned(net)))}">
        ${coinIcon()}<span class="num strong">${formatNumber(state.gold)}</span>
        <span class="delta ${net >= 0 ? "is-pos" : "is-neg"}">${formatSigned(net)}</span>
      </button>
      <button class="res res-pop${post?" has-letter":""}" data-action="open-modal" data-modal="neighbors" aria-label="${post?PEOPLE.ready:PEOPLE.album} · ${formatNumber(econ.totalPopulation)}" title="${post?PEOPLE.ready:PEOPLE.title} · ${escapeHtml(DE.hud.populationTitle(econ.populationByTier[1], econ.populationByTier[2], econ.populationByTier[3]))}">
        ${icon("people", "res-icon res-people")}<span class="num strong">${formatNumber(econ.totalPopulation)}</span>
      </button>
      <span class="bar-divider" aria-hidden="true"></span>
      ${goods}
      <button class="ctl ctl-icon stock-button" data-action="open-modal" data-modal="economy" title="${PLAN.goods}" aria-label="${PLAN.goods}">${icon("warehouse")}</button>
    </div>
    <div class="bar bar-controls">
      <div class="segmented" role="group" aria-label="${DE.hud.speedGroup}">${speeds}</div>
      <button class="ctl ctl-trader ${docked ? "is-docked" : ""}" data-action="open-modal" data-modal="trader" title="${escapeHtml(DE.hud.traderTitle(DE.traderPhases[state.trader.phase]))}">
        ${icon("ship")}<span class="ctl-label">${DE.ui.trader}</span>
        <span class="ctl-sub">${docked ? DE.hud.traderDockedBadge : countdown}</span>
      </button>
      ${renderHarborBookButton(state)}
      <button class="ctl ctl-icon" data-action="open-modal" data-modal="audio" aria-haspopup="dialog" title="${audioLabel}" aria-label="${audioLabel}">
        ${icon(mix.music ? "music" : mix.effects ? "soundOn" : mix.voice ? "voice" : "musicOff")}
      </button>
      <button class="ctl ctl-icon ctl-perf ${performanceMode !== "off" ? "is-active" : ""}" data-action="cycle-performance" aria-pressed="${performanceMode !== "off"}" title="${escapeHtml(`${DE.menu.performance} · ${DE.menu.modes[performanceMode]}`)}" aria-label="${escapeHtml(`${DE.menu.performance} · ${DE.menu.modes[performanceMode]}`)}">
        ${icon("gauge")}
      </button>
      <button class="ctl ctl-icon" data-action="open-modal" data-modal="menu" title="${DE.hud.menu}" aria-label="${DE.hud.menu}">
        ${icon("menu")}
      </button>
    </div>
  `;
}

export function renderGoalCard(
  state: GameState,
  collapsed: boolean | null,
  waitControl?: (goal: GoalView) => string,
  goal = currentGoal(state),
  path: CharterPath | null = charterPath(state, goal.advice),
): string {
  const sandbox = goal.index >= goal.total;
  // Surface a stalled supply chain without forgetting the player's chosen ambition.
  const urgent = ["capacity", "blocked_pickup", "blocked_supply", "unpause", "build_woodcutter", "wait_material", "wait_gold", "buy_material"].includes(goal.advice.code);
  const scarce = goal.advice.code === "capacity" && BUILDING_DEFS[goal.advice.params!.type as BuildingType].produces;
  const track = sandbox && !urgent && state.story?.focus;
  const fulfilled = sandbox && !!state.stats.festivals && goal.advice.code === "prosperity_flowing";
  const ready = readyHonors(state);
  const hasReady = ready.length > 0;
  const title = track ? TITLES[track][0] : sandbox ? DE.goals.sandboxTitle : (DE.goals.titles[goal.index] ?? "");
  const ratio = goal.target > 0 ? goal.current / goal.target : 1;
  const stageLabel = sandbox ? DE.goals.lighthouseLit : DE.goals.stageOf(goal.index + 1, goal.total);
  const pips = Array.from({ length: goal.total }, (_, i) => {
    const cls = i < goal.stage ? "is-done" : i === goal.index ? "is-current" : "";
    return `<span class="pip ${cls}"></span>`;
  }).join("");

  collapsed ??= false;
  // With every step done or skipped, the path leads on to the dream this town is closest to.
  const dream = path && !path.open.length ? nearestDream(state) : null;
  const toggle = `<button class="icon-btn goal-toggle" data-action="toggle-goal" aria-expanded="${!collapsed}" title="${collapsed ? DE.goals.expand : DE.goals.collapse}" aria-label="${collapsed ? DE.goals.expand : DE.goals.collapse}">${icon(collapsed ? "chevronDown" : "chevronUp")}</button>`;

  if (collapsed) {
    const next = path && collapsedPath(state, path, dream);
    // A guild commission has its own stages. Everything else keeps the general title.
    const stage = state.expedition?.stage;
    const idle = stage === undefined ? STORY.title : stage === STAGES ? C.completed : C.stage(stage);
    return `
      <section class="panel goal-card is-collapsed${hasReady ? " has-ready-honor" : ""}" aria-label="${DE.goals.sectionLabel}">
        <div class="goal-head">
          <span class="goal-emblem">${icon(hasReady ? "crown" : next ? next.icon : sandbox ? "lighthouse" : "flag")}</span>
          <div class="goal-head-text">
            <span class="goal-title">${escapeHtml(next ? next.title : sandbox && !track ? (scarce ? DE.goals.bottleneck(DE.goods[scarce]) : urgent ? DE.goals.nextStep : idle) : title)}</span>
            ${next ? next.mini : sandbox ? renderCollapsedHonorPill(state) : `<span class="goal-mini">${meter(ratio, "meter-brass")}<span class="num">${DE.goals.progress(goal.current, goal.target)}</span></span>`}
          </div>
          ${toggle}
        </div>
      </section>`;
  }

  if (path && (path.open.length || dream)) {
    const { action } = goal.advice;
    const build = action?.kind === "tool"
      ? `<button class="btn btn-ghost btn-sm" ${actionAttrs(action)} data-guided="1">${actionIcon(action)}<span>${escapeHtml(actionLabel(action))}</span></button>`
      : "";
    const town = (waitControl?.(goal) ?? "") + build;
    return dream ? renderNearestDream(dream, toggle, town) : renderPathCard(state, path, toggle, town);
  }
  if (track) {
    const trackReady = ready.includes(track);
    return `<section class="panel goal-card${hasReady ? " has-ready-honor" : ""}" aria-label="${STORY.title}">
      <div class="goal-head"><span class="goal-emblem">${icon("crown")}</span>
      <div class="goal-head-text"><span class="eyebrow">${STORY.title}</span><span class="goal-title">${title}</span></div>${toggle}</div>
      <div class="goal-advice"><p>${nextAim(state, track)}</p>
      <div class="goal-actions">${
        trackReady
          ? `<button class="btn btn-teal btn-sm honor-claim-btn" data-action="open-modal" data-modal="harbor" data-tab="goals" data-dream="${track}">${icon("crown")}<span>${STORY.claimOne(ENDOWMENT[track])}</span></button>`
          : `${aimButton(state, track)}<button class="btn btn-teal btn-sm" data-action="open-modal" data-modal="harbor">${STORY.title}</button>`
      }</div></div>
      ${renderGoalHonorStrip(state, track)}
      ${state.expedition ? campaignLink(state) : ""}</section>`;
  }
  if (fulfilled) {
    const single = ready.length === 1 ? ready[0] : undefined;
    return `<section class="panel goal-card${hasReady ? " has-ready-honor" : ""}" aria-label="${STORY.title}">
      <div class="goal-head"><span class="goal-emblem">${icon("crown")}</span>
      <div class="goal-head-text"><span class="eyebrow">${DE.goals.lighthouseLit}</span><span class="goal-title">${STORY.title}</span></div>${toggle}</div>
      <div class="goal-advice"><p>${
        single
          ? STORY.readyOthersLabel(TITLES[single][0])
          : hasReady
            ? `${STORY.readyCount(ready.length)}: ${ready.map((k) => TITLES[k][0]).join(", ")}`
            : STORY.lead
      }</p>
      ${
        single
          ? `<button class="btn btn-teal btn-sm honor-claim-btn" data-action="open-modal" data-modal="harbor" data-tab="goals" data-dream="${single}">${icon("crown")}<span>${STORY.claimOne(ENDOWMENT[single])}</span></button>`
          : hasReady
            ? `<button class="btn btn-teal btn-sm honor-claim-btn" data-action="open-modal" data-modal="harbor" data-tab="goals">${icon("crown")}<span>${STORY.chooseHonor}</span></button>`
            : `<button class="btn btn-teal btn-sm" data-action="open-modal" data-modal="harbor">${STORY.book}</button>`
      }</div>
      ${state.expedition ? campaignLink(state) : ""}</section>`;
  }
  const wait = waitControl?.(goal) ?? "";
  const advice = goal.advice;
  const steps = sandbox ? prosperitySteps(state) : [];
  const completed = steps.filter((s) => s.done).length;
  const action = advice.action;
  const inPlan = action?.kind === "tool" && advice.plan?.some(step => step.type === action.tool);
  const adviceBtn = action && !inPlan
    ? `<button class="btn btn-teal btn-sm" ${actionAttrs(action)} data-guided="1">${actionIcon(action)}<span>${escapeHtml(actionLabel(action))}</span></button>`
    : "";

  return `
    <section class="panel goal-card${hasReady ? " has-ready-honor" : ""}" aria-label="${DE.goals.sectionLabel}">
      <div class="goal-head">
        <span class="goal-emblem">${icon(sandbox ? "lighthouse" : "flag")}</span>
        <div class="goal-head-text">
          <span class="eyebrow">${escapeHtml(stageLabel)}</span>
          <span class="goal-title">${escapeHtml(title)}</span>
        </div>
        ${toggle}
      </div>
      ${sandbox ? "" : `<div class="goal-pips" aria-hidden="true">${pips}</div>`}
      ${
        sandbox
          ? `<div class="goal-progress">${meter(completed / steps.length, "meter-brass")}<span class="num">${DE.goals.progress(completed, steps.length)}</span></div>`
          : `<p class="goal-desc">${escapeHtml(DE.goals.descs[goal.index] ?? "")}</p>
             <div class="goal-progress">${meter(ratio, "meter-brass")}<span class="num">${DE.goals.progress(goal.current, goal.target)}</span></div>
             ${goal.reward ? `<div class="goal-reward"><span class="eyebrow">${DE.goals.reward}</span>${rewardChips(goal.reward)}</div>` : ""}`
      }
      ${state.expedition ? campaignLink(state) : ""}
      ${renderGoalHonorStrip(state)}
      <div class="goal-advice">
        <span class="advice-label">${icon("compass")}${sandbox ? DE.economy.prosperityTitle : DE.goals.nextStep}</span>
        <p>${escapeHtml(formatAdvice(advice))}</p>
        ${supplyControls(state, advice)}
        <div class="goal-actions">
          ${wait}${adviceBtn}
          <button class="btn btn-ghost btn-sm" data-action="open-modal" data-modal="harbor" data-tab="goals" aria-label="${sandbox ? STORY.title : DE.goals.openBook}">${icon("book")}<span>${sandbox ? STORY.title : DE.goals.openBook}</span></button>
        </div>
      </div>
    </section>`;
}

export function renderNotices(state: GameState, learning = false): string {
  const quiet = learning || (state.stats.harborStage ?? 0) < 3;
  const recent = state.notices
    .filter((n) => n.code !== "welcome" && state.tick - n.tick <= NOTICE_VISIBLE_TICKS)
    .filter(n => n.code !== "trader_departed" && n.code !== "harbor_5" && n.code !== "upgrade_settlers" && n.code !== "upgrade_citizens")
    .filter(n => !quiet || n.severity === "danger" || n.severity === "warning" || n.code === "trader_rules")
    .sort((a,b) => Number(b.severity === "danger") - Number(a.severity === "danger"))
    .slice(0, quiet ? 1 : NOTICE_LIST_MAX);
  if (recent.length === 0) return "";
  const items = recent
    .map((n, i) => {
      const age = ((state.tick - n.tick) * TICK_MS) / 1000;
      const focusable = Boolean(n.focusPos);
      return `<li>
        <button class="notice notice-${n.severity} ${i === 0 ? "is-latest" : ""} ${state.tick - n.tick <= NOTICE_FRESH_TICKS ? "is-new" : ""}" data-action="focus-notice" data-id="${n.id}" ${focusable ? "" : 'aria-disabled="true"'} title="${focusable ? DE.hud.noticeFocus : ""}">
          <span class="notice-icon">${icon(noticeIconName(n.severity))}</span>
          <span class="notice-text">${escapeHtml(formatNotice(n.code, n.params))}</span>
          <span class="notice-meta">${formatAge(age)}${focusable ? icon("pin", "notice-pin") : ""}</span>
        </button>
      </li>`;
    })
    .join("");
  return `<ul class="notice-list" aria-label="${DE.hud.noticesTitle}" aria-live="polite">${items}</ul>`;
}

export function renderCameraControls(): string {
  const btn = (action: string, extra: string, iconName: Parameters<typeof icon>[0], label: string) =>
    `<button class="ctl ctl-icon" data-action="${action}" ${extra} title="${label}" aria-label="${label}">${icon(iconName)}</button>`;
  return `
    <div class="bar bar-camera" role="group" aria-label="${DE.hud.cameraGroup}">
      <button class="ctl ctl-icon watch-island" data-action="observe" title="${TOWN.watchHint}" aria-label="${TOWN.watch}">${icon("eye")}<span>${TOWN.back}</span></button>
      <details class="camera-options">
        <summary class="ctl ctl-icon" title="${DE.hud.cameraGroup}" aria-label="${DE.hud.cameraGroup}">${icon("compass")}</summary>
        <div class="camera-more bar">
          ${btn("tilt", 'data-direction="1"', "chevronUp", DE.hud.tiltUp)}
          ${btn("tilt", 'data-direction="-1"', "chevronDown", DE.hud.tiltDown)}
          ${btn("closeup", "", "eye", DE.hud.closeup)}
          ${btn("center-kontor", "", "anchor", DE.hud.centerKontor)}
        </div>
      </details>
      <div class="camera-quick">
        ${btn("zoom", 'data-direction="-1"', "plus", DE.hud.zoomIn)}
        ${btn("zoom", 'data-direction="1"', "minus", DE.hud.zoomOut)}
        ${btn("rotate", 'data-direction="-1"', "rotateLeft", DE.hud.rotateLeft)}
        ${btn("rotate", 'data-direction="1"', "rotateRight", DE.hud.rotateRight)}
      </div>
    </div>`;
}

export type DockPage = "village" | "craft" | "learning" | "gardens";

export function toolPage(tool: BuildingType): DockPage {
  if (isGarden(tool)) return "gardens";
  if (DISCOVERY_BUILDINGS[tool]) return "learning";
  return [
    "grain_farm",
    "windmill",
    "bakery",
    "iron_mine",
    "smithy",
    "orchard",
    "cider_press",
    "tavern",
    "guildhall",
  ].includes(tool) ? "craft" : "village";
}

function renderBuildDock(state: GameState): string {
  const catalog = [...BUILD_MENU_ORDER, ...(Object.keys(DISCOVERY_BUILDINGS) as BuildingType[])];
  const items = catalog
    .map((type) => {
      const info = DE.buildings[type];
      return `
      <button class="dock-item" data-action="select-tool" data-tool="${type}" title="${escapeHtml(`${info.name}: ${info.desc}`)}">
        <span class="dock-thumb">${buildingVisual(type, "dock-img")}</span>
        <span class="dock-name">${escapeHtml(info.short)}</span>
        <span class="dock-cost">${costChips(costLines(state, type))}</span>
      </button>`;
    })
    .join("");

  return `
    <nav class="bar dock" aria-label="${DE.hud.buildDock}">
      <div class="dock-tabs">
        <button data-action="dock-page" data-page="village">${icon("house")}${PLAN.village}</button>
        <button data-action="dock-page" data-page="craft">${icon("tools")}${PLAN.craft}</button>
        <button data-action="dock-page" data-page="gardens">${icon("garden")}${GARDEN.tab}</button>
        <button data-action="dock-page" data-page="learning" hidden>${icon("book")}${DE.ui.knowledge}</button>
      </div>
      <div class="dock-scroll">
        ${items}
        <span class="dock-sep" aria-hidden="true"></span>
        <button class="dock-item dock-demolish" data-action="select-tool" data-tool="demolish" title="${DE.ui.demolish}">
          <span class="dock-thumb"><span class="dock-img dock-img--icon">${icon("trash")}</span></span>
          <span class="dock-name">${DE.ui.demolish}</span>
          <span class="dock-cost"><span class="cost-chip">${goodIcon("wood")}<span class="num">½</span></span></span>
        </button>
      </div>
    </nav>`;
}

/** Keep both sets of decoded thumbnails mounted while the tab, prices and selection change. */
export function updateBuildDock(
  root: HTMLElement,
  state: GameState,
  tool: Tool | null,
  selectedPage: DockPage,
) {
  if (!root.firstElementChild) root.innerHTML = renderBuildDock(state);
  const school = unlockedBuilding(state, "school");
  root.querySelector<HTMLButtonElement>('[data-page="learning"]')!.hidden = !school;
  const page = selectedPage === "learning" && !school ? "village" : selectedPage;
  if (root.dataset.page !== page) {
    root.dataset.page = page;
    for (const tab of root.querySelectorAll<HTMLElement>("[data-page]")) {
      tab.setAttribute("aria-pressed", String(tab.dataset.page === page));
    }
    root.querySelector<HTMLElement>(".dock-scroll")!.scrollLeft = 0;
  }
  for (const button of root.querySelectorAll<HTMLElement>(".dock-item")) {
    const type = button.dataset.tool as Tool;
    const active = type === tool;
    const hidden = type === "road" ? page === "gardens" :
      type !== "demolish" && (!unlockedBuilding(state, type) || page !== toolPage(type));
    if (button.hidden !== hidden) button.hidden = hidden;
    if (button.getAttribute("aria-pressed") !== String(active)) {
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
      if (active) button.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    if (hidden || type === "demolish") continue;
    const lines = costLines(state, type);
    button.classList.toggle(
      "is-unaffordable",
      lines.some((line) => line.have < line.need),
    );
    button.querySelectorAll(".cost-chip").forEach((el, i) => {
      const line = lines[i]!;
      el.classList.toggle("is-short", line.have < line.need);
    });
  }
}

function buildingDisplayName(b: Building): string {
  if (b.type === "road" && roadKindOf(b) === "stone") return DE.ui.stone;
  if (b.type === "house") return DE.tierHouse[b.tier];
  return DE.buildings[b.type].name;
}

function footprintBlocker(
  state: GameState,
  pos: GridPos,
  footprint: number,
  ignoreId: number | null = null,
): Building | undefined {
  for (let dy = 0; dy < footprint; dy++) {
    for (let dx = 0; dx < footprint; dx++) {
      const tile = getTile(state, pos.x + dx, pos.y + dy);
      if (!tile || tile.buildingId === null || tile.buildingId === ignoreId) continue;
      const b = state.buildings.find((item) => item.id === tile.buildingId);
      if (b) return b;
    }
  }
  return undefined;
}

function placementCorrectiveHint(
  state: GameState,
  tool: BuildingType,
  pos: GridPos,
  reason: PlacementError,
): string {
  if (reason === "occupied") {
    const blocker = footprintBlocker(state, pos, BUILDING_DEFS[tool].footprint);
    if (blocker?.type === "road") return PLAN.placeHint.occupiedRoad;
    return PLAN.placeHint.occupied(blocker ? buildingDisplayName(blocker) : undefined);
  }
  if (reason === "invalid_terrain" && tool === "fishery") {
    return PLAN.placeHint.fisheryWater;
  }
  return PLAN.placeHint[reason];
}

function houseMoveCorrectiveHint(
  state: GameState,
  movingHouseId: number,
  pos: GridPos,
  error: PlacementError,
): string {
  switch (error) {
    case "occupied": {
      const blocker = footprintBlocker(state, pos, BUILDING_DEFS.house.footprint, movingHouseId);
      if (blocker?.type === "road") return PLAN.placeHint.occupiedRoad;
      return PLAN.move.blockedOccupied(blocker ? buildingDisplayName(blocker) : undefined);
    }
    case "invalid_terrain":
      return PLAN.move.blockedWater;
    case "outside_territory":
      return PLAN.move.blockedTerritory;
    case "out_of_bounds":
      return PLAN.move.blockedBounds;
    default:
      return PLAN.move.blockedUnavailable;
  }
}

function renderRoadPlacement(
  state: GameState,
  plan: RoadPlan | null,
  cancel: string,
  justBuilt: boolean,
  kind: RoadKind,
): string {
  const source = plan?.connection ? getBuildingAt(state, plan.from.x, plan.from.y) : undefined;
  const access = source ? buildingAccess(state, source) : null;
  if (!plan || meetsStreetGrade(access, kind)) {
    return roadPanel(state, plan, cancel, justBuilt, kind);
  }
  const blocked = plan.to !== null && plan.path.length === 0;
  const already = plan.to !== null && plan.path.length > 0 && plan.gold === 0;
  const unaffordable = plan.gold > state.gold;
  if (!blocked && !already && !unaffordable) {
    return roadPanel(state, plan, cancel, justBuilt, kind);
  }

  let title = "";
  let hint = "";
  let titleClass = "";
  let hintClass = "place-hint";
  let panelState = "is-invalid";

  if (blocked && plan.to) {
    titleClass = "tone-bad";
    const toTile = getTile(state, plan.to.x, plan.to.y);
    const toBuilding = getBuildingAt(state, plan.to.x, plan.to.y);
    if (!toTile) {
      title = PLAN.roadIssue.boundsTitle;
      hint = PLAN.roadIssue.boundsHint;
    } else if (!isLandTile(toTile)) {
      title = PLAN.roadIssue.waterTitle;
      hint = PLAN.roadIssue.waterHint;
    } else if (toBuilding && toBuilding.type !== "road" && roadAccess(state, plan.to).length === 0) {
      title = PLAN.roadIssue.buildingBlockedTitle(buildingDisplayName(toBuilding));
      hint = PLAN.roadIssue.buildingBlockedHint;
    } else if (!toBuilding && !isWithinTerritory(state, plan.to.x, plan.to.y)) {
      title = PLAN.roadIssue.territoryTitle;
      hint = PLAN.roadIssue.territoryHint;
    } else {
      title = PLAN.blocked;
      hint = PLAN.roadIssue.corridorHint;
    }
  } else if (already) {
    panelState = "is-already";
    title = PLAN.already;
    const hasDirt =
      kind === "dirt" &&
      plan.path.some((p) => {
        const b = getBuildingAt(state, p.x, p.y);
        return b?.type === "road" && roadKindOf(b) === "dirt";
      });
    hint = hasDirt ? PLAN.roadIssue.alreadyCanPave : PLAN.roadIssue.alreadyPaved;
    hintClass = "place-hint muted";
  } else {
    title = plan.upgrades.length
      ? PLAN.mix(plan.fresh.length, plan.upgrades.length, plan.gold)
      : plan.to
        ? PLAN.route(plan.fresh.length, plan.gold)
        : PLAN.end;
    hint = PLAN.roadIssue.fundsShort(plan.gold - state.gold, kind === "stone" && !access);
    hintClass = "place-hint tone-bad";
  }

  return `<div class="panel place-bar road-panel ${panelState}">
    <div class="surface-switch">
      ${(["dirt", "stone"] as const).map((surface) => `<button class="btn" aria-pressed="${kind === surface}" data-action="road-kind" data-kind="${surface}" ${surface === "dirt" && access ? "disabled" : ""}><i></i>${PLAN[surface]}</button>`).join("")}
    </div>
    <div class="place-main"><div class="place-text">
      <strong${titleClass ? ` class="${titleClass}"` : ""}>${escapeHtml(title)}</strong>
      <span class="${hintClass}">${escapeHtml(hint)}</span>
    </div></div>
    <div class="place-actions">${cancel}</div>
  </div>`;
}

/** Placement sheet: guidance before a spot is chosen, then a full preview with explicit confirm. */
export function renderPlacementBar(
  state: GameState,
  tool: Tool | null,
  pos: GridPos | null,
  demolishTargetId: number | null,
  justBuilt: boolean,
  roadPlan: RoadPlan | null = null,
  roadKind: RoadKind = "dirt",
  movingHouseId: number | null = null,
  facing?: Facing,
  gardenHome?: number,
): string {
  if (!tool) return "";
  const cancel = `<button class="btn btn-ghost" data-action="cancel-placement">${icon("close")}<span>${DE.ui.cancel}</span></button>`;

  if (tool === "road") return renderRoadPlacement(state, roadPlan, cancel, justBuilt, roadKind);
  if (tool === "house" && movingHouseId !== null) {
    const house = state.buildings.find((b) => b.id === movingHouseId);
    const houseName = house ? DE.tierHouse[house.tier] : DE.buildings.house.name;
    const error = pos ? previewHouseMove(state, movingHouseId, pos.x, pos.y) : null;
    const sameSpot = Boolean(house && pos && house.x === pos.x && house.y === pos.y);
    const center = pos ? centerOf("house", pos.x, pos.y) : null;
    const marketWarning = Boolean(pos && !error && center && !isCoveredByMarketOrKontor(state, center.x, center.y));
    const headline = error ? DE.placementErrors[error] : pos ? PLAN.move.ready(houseName) : PLAN.move.pick;
    const hint = error && pos
      ? `<span class="place-hint">${escapeHtml(houseMoveCorrectiveHint(state, movingHouseId, pos, error))}</span>`
      : sameSpot
        ? `<span class="place-hint muted">${escapeHtml(PLAN.move.sameSpot)}</span>`
        : `<span class="muted">${escapeHtml(DE.ui.moveHint)}</span>`;
    return `<div class="panel place-bar facing-sheet ${error ? "is-invalid" : pos ? "is-valid" : ""}" data-scroll-key="move-house">
      <div class="place-main"><div class="place-text">
        <strong class="${error ? "tone-bad" : ""}">${escapeHtml(headline)}</strong>
        ${hint}
        ${marketWarning ? `<span class="place-hint tone-warn">${escapeHtml(PLAN.move.noMarket)}</span>` : ""}
      </div></div>
      <div class="place-actions">${cancel}
        ${pos && !error ? `<button class="btn btn-teal" data-action="confirm-placement">${icon("pin")}<span>${DE.ui.moveHouse}</span></button>` : ""}
      </div>${pos ? facingControls(state, tool, pos, facing) : ""}</div>`;
  }
  if (tool === "demolish") {
    const target = demolishTargetId !== null ? state.buildings.find((b) => b.id === demolishTargetId) : undefined;
    if (!pos || !target) {
      const msg = pos ? DE.placement.nothingToDemolish : DE.placement.pickDemolish;
      return `
        <div class="panel place-bar is-demolish ${pos ? "is-invalid" : ""}">
          <div class="place-main">
            <span class="place-visual place-visual--icon">${icon("trash")}</span>
            <div class="place-text">
              <strong>${DE.ui.demolish}</strong>
              <span class="${pos ? "tone-warn" : "muted"}">${escapeHtml(msg)}</span>
              ${pos ? `<span class="place-hint muted">${escapeHtml(PLAN.demolishHint.empty)}</span>` : ""}
            </div>
          </div>
          <div class="place-actions">${cancel}</div>
        </div>`;
    }
    const prev = demolishPreview(target, state);
    const name = buildingDisplayName(target);
    if (!prev.allowed) {
      return `
        <div class="panel place-bar is-demolish is-invalid">
          <div class="place-main">
            <span class="place-visual">${buildingVisual(target.type, "place-img", target.tier)}</span>
            <div class="place-text">
              <strong>${escapeHtml(name)}</strong>
              <span class="tone-warn">${DE.placement.kontorStays}</span>
              <span class="place-hint muted">${escapeHtml(PLAN.demolishHint.kontor)}</span>
            </div>
          </div>
          <div class="place-actions">${cancel}</div>
        </div>`;
    }
    const canMoveInstead = target.type === "house" && target.buildProgress >= 100 && !target.onFire;
    return `
      <div class="panel place-bar is-demolish has-target">
        <div class="place-main">
          <span class="place-visual">${buildingVisual(target.type, "place-img", target.tier)}</span>
          <div class="place-text">
            <strong>${escapeHtml(DE.placement.demolishQuestion(name))}</strong>
            <span class="muted">${escapeHtml(DE.placement.demolishRefund(prev.refundWood))}</span>
            ${prev.residents > 0 ? `<span class="tone-warn">${escapeHtml(DE.placement.demolishResidents(prev.residents))}</span>` : ""}
            ${canMoveInstead ? `<span class="place-hint muted">${escapeHtml(PLAN.demolishHint.moveInstead)}</span>` : ""}
          </div>
        </div>
        <div class="place-actions">
          ${cancel}
          <button class="btn btn-danger" data-action="confirm-placement">${icon("trash")}<span>${DE.inspector.confirmDemolish}</span></button>
        </div>
      </div>`;
  }

  const info = DE.buildings[tool];
  if (!pos) {
    const costs = costLines(state, tool);
    return `
      <div class="panel place-bar">
        <div class="place-main">
          <span class="place-visual">${buildingVisual(tool, "place-img")}</span>
          <div class="place-text">
            <strong>${escapeHtml(justBuilt ? DE.placement.keepBuilding : DE.placement.pickSpot(info.name))}</strong>
            <span class="place-costs">${costChips(costs, true)}</span>
            ${isGarden(tool) ? `<span class="garden-note">${GARDEN.help}</span>` : `<span class="purpose">${escapeHtml(info.desc)}</span>`}
          </div>
        </div>
        <div class="place-actions">${cancel}</div>
      </div>`;
  }

  const preview = buildPreview(state, tool, pos);
  const reason = preview.reason ?? "cannot_build_type";
  const isShortage = !preview.valid && reason.startsWith("not_enough_");
  const showSiteDetails = preview.valid || isShortage;
  const park = isGarden(tool) && showSiteDetails ? gardenImpact(state, tool, pos) : null;
  const notes = showSiteDetails
    ? preview.notes
        .map((n) => `<li class="tone-${n.tone}">${escapeHtml(formatPreviewNote(n))}</li>`)
        .join("")
    : "";
  const yieldMeter =
    showSiteDetails && preview.yieldRatio !== undefined
      ? `<div class="yield">${meter(preview.yieldRatio, preview.yieldRatio >= 0.75 ? "meter-good" : preview.yieldRatio >= 0.45 ? "meter-brass" : "meter-warn")}</div>`
      : "";
  const reaches = fitsGardenPlan(state, tool, pos, gardenHome);
  const ready = preview.valid && reaches;
  const headline = preview.valid && !reaches ? GARDEN.byHome : preview.valid
    ? DE.placement.readyToBuild(info.name)
    : DE.placementErrors[reason];
  const corrective = preview.valid ? (reaches ? "" : GARDEN.tooFar) : placementCorrectiveHint(state, tool, pos, reason);

  return `
    <div class="panel place-bar facing-sheet ${ready ? "is-valid" : "is-invalid"}" data-scroll-key="place-${tool}">
      <div class="place-main">
        <span class="place-visual">${buildingVisual(tool, "place-img")}</span>
        <div class="place-text">
          <strong class="${ready ? "" : "tone-bad"}">${escapeHtml(headline)}</strong>
          ${corrective ? `<span class="place-hint">${escapeHtml(corrective)}</span>` : ""}
          <span class="place-costs">${costChips(preview.costs, true)}</span>
          ${showSiteDetails && !isGarden(tool) && !state.buildings.some((b) => b.type === tool) ? `<span class="purpose">${escapeHtml(info.desc)}</span>` : ""}
          ${yieldMeter}
          ${notes ? `<ul class="place-notes">${notes}</ul>` : ""}
          ${park && !reaches ? "" : park ? `<span class="garden-note ${park.improved ? "tone-good" : "tone-warn"}">${gardenHome !== undefined ? GARDEN.nearHome + " " : ""}${park.improved ? GARDEN.impact(park.improved, park.completed) : park.nearby ? GARDEN.overlap : GARDEN.missing}</span>` :
            preview.valid ? `<span class="muted small">${DE.placement.confirmHint}</span>` : ""}
        </div>
      </div>
      <div class="place-actions">
        ${cancel}
        ${preview.valid && !reaches ? `<button class="btn btn-teal" data-action="suggest">${icon("pin")}${GARDEN.byHome}</button>`
          : ready ? `<button class="btn btn-teal" data-action="confirm-placement">${icon("check")}<span>${DE.ui.buildConfirm}</span></button>` : ""}
      </div>
      ${facingControls(state, tool, pos, facing)}
    </div>`;
}

export function renderToast(
  toast: { medal?: string; text: string; tone: "info" | "error" | "success" } | null,
): string {
  if (!toast) return "";
  if (toast.medal) {
    return `<div class="toast voyage-award" role="status">${renderMedalBadge(toast.medal, true)}<span>${escapeHtml(toast.text)}</span></div>`;
  }
  const iconName = toast.tone === "error" ? "warning" : toast.tone === "success" ? "check" : "info";
  return `<div class="toast toast-${toast.tone}" role="status">${icon(iconName)}<span>${escapeHtml(toast.text)}</span></div>`;
}
