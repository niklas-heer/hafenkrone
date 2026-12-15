import { aimButton, nextAim } from "./story.ts";
import { STORY, TITLES } from "../i18n/story.ts";
import { hasPost } from "../engine/neighbors.ts";
import { PEOPLE } from "../i18n/neighbors.ts";
import { campaignLink } from "./campaign.ts";
import { AUDIO } from "../i18n/audio.ts";
import type { AudioMix } from "../audio/sound.ts";
import type { RoadPlan } from "../engine/roads.ts";
import type { RoadKind, Facing } from "../engine/types.ts";
import { previewHouseMove } from "../engine/housing.ts";
import { roadPanel, facingControls } from "./planning.ts";
import { PLAN } from "../i18n/planning.ts";
import { renderMedalBadge } from "./atlasBadges.ts";
/** Always-visible HUD regions: top bar, goal card, notices, camera controls, build dock, placement bar. */
import { gardenImpact, isGarden } from "../engine/gardens.ts";
import { GARDEN } from "../i18n/gardens.ts";
import { DISCOVERY_BUILDINGS, unlockedBuilding } from "../engine/discoveries.ts";
import { BUILD_MENU_ORDER, TICK_MS } from "../engine/buildings.ts";
import { traderCountdown } from "../engine/harbor.ts";
import type { computeEconomySummary } from "../engine/simulation.ts";
import type { BuildingType, GameState, GridPos } from "../engine/types.ts";
import { DE, formatAge, formatClock, formatNotice, formatNumber, formatSigned } from "../i18n/de.ts";
import { buildPreview, costLines, currentGoal, prosperitySteps, demolishPreview } from "./advice.ts";
import {
  actionAttrs,
  actionIcon,
  actionLabel,
  buildingVisual,
  coinIcon,
  costChips,
  escapeHtml,
  formatAdvice,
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

export function renderTopBar(
  state: GameState,
  econ: Economy,
  mix: Pick<AudioMix, "music" | "effects" | "voice">,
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
      const active = state.speed === s;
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
      <button class="ctl" data-action="open-modal" data-modal="harbor" title="${DE.hud.harborBook}">
        ${icon("book")}<span class="ctl-label">${DE.hud.harborBook}</span>
      </button>
      <button class="ctl ctl-icon" data-action="open-modal" data-modal="audio" aria-haspopup="dialog" title="${audioLabel}" aria-label="${audioLabel}">
        ${icon(mix.music ? "music" : mix.effects ? "soundOn" : mix.voice ? "voice" : "musicOff")}
      </button>
      <button class="ctl ctl-icon" data-action="open-modal" data-modal="menu" title="${DE.hud.menu}" aria-label="${DE.hud.menu}">
        ${icon("menu")}
      </button>
    </div>
  `;
}

export function renderGoalCard(state: GameState, collapsed: boolean | null): string {
  const goal = currentGoal(state);
  const sandbox = goal.index >= goal.total;
  // Surface a stalled supply chain without forgetting the player's chosen ambition.
  const urgent = ["capacity", "blocked_pickup", "unpause", "build_woodcutter", "wait_material", "wait_gold", "buy_material"].includes(goal.advice.code);
  const track = sandbox && !urgent && state.story?.focus;
  const fulfilled = sandbox && !!state.stats.festivals && goal.advice.code === "prosperity_flowing";
  const title = track ? TITLES[track][0] : sandbox ? DE.goals.sandboxTitle : (DE.goals.titles[goal.index] ?? "");
  const ratio = goal.target > 0 ? goal.current / goal.target : 1;
  const stageLabel = sandbox ? DE.goals.lighthouseLit : DE.goals.stageOf(goal.index + 1, goal.total);
  const pips = Array.from({ length: goal.total }, (_, i) => {
    const cls = i < goal.stage ? "is-done" : i === goal.index ? "is-current" : "";
    return `<span class="pip ${cls}"></span>`;
  }).join("");

  collapsed ??= sandbox && !urgent;
  const toggle = `<button class="icon-btn goal-toggle" data-action="toggle-goal" aria-expanded="${!collapsed}" title="${collapsed ? DE.goals.expand : DE.goals.collapse}" aria-label="${collapsed ? DE.goals.expand : DE.goals.collapse}">${icon(collapsed ? "chevronDown" : "chevronUp")}</button>`;

  if (collapsed) {
    return `
      <section class="panel goal-card is-collapsed" aria-label="${DE.goals.sectionLabel}">
        <div class="goal-head">
          <span class="goal-emblem">${icon(sandbox ? "lighthouse" : "flag")}</span>
          <div class="goal-head-text">
            <span class="goal-title">${escapeHtml(sandbox && !track ? (urgent ? DE.goals.nextStep : STORY.title) : title)}</span>
            ${sandbox ? "" : `<span class="goal-mini">${meter(ratio, "meter-brass")}<span class="num">${DE.goals.progress(goal.current, goal.target)}</span></span>`}
          </div>
          ${toggle}
        </div>
      </section>`;
  }

  if (track) return `<section class="panel goal-card" aria-label="${STORY.title}">
      <div class="goal-head"><span class="goal-emblem">${icon("crown")}</span>
      <div class="goal-head-text"><span class="eyebrow">${STORY.title}</span><span class="goal-title">${title}</span></div>${toggle}</div>
      <div class="goal-advice"><p>${nextAim(state,track)}</p>
      <div class="goal-actions">${aimButton(state,track)}<button class="btn btn-teal btn-sm" data-action="open-modal" data-modal="harbor">${STORY.title}</button></div></div>
      ${state.expedition ? campaignLink(state) : ""}</section>`;
  if (fulfilled) return `<section class="panel goal-card" aria-label="${STORY.title}">
      <div class="goal-head"><span class="goal-emblem">${icon("crown")}</span>
      <div class="goal-head-text"><span class="eyebrow">${DE.goals.lighthouseLit}</span><span class="goal-title">${STORY.title}</span></div>${toggle}</div>
      <div class="goal-advice"><p>${STORY.lead}</p>
      <button class="btn btn-teal btn-sm" data-action="open-modal" data-modal="harbor">${STORY.book}</button></div>
      ${state.expedition ? campaignLink(state) : ""}</section>`;
  const advice = goal.advice;
  const steps = sandbox ? prosperitySteps(state) : [];
  const completed = steps.filter((s) => s.done).length;
  const adviceBtn = advice.action
    ? `<button class="btn btn-teal btn-sm" ${actionAttrs(advice.action)} data-guided="1">${actionIcon(advice.action)}<span>${escapeHtml(actionLabel(advice.action))}</span></button>`
    : "";

  return `
    <section class="panel goal-card" aria-label="${DE.goals.sectionLabel}">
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
      <div class="goal-advice">
        <span class="advice-label">${icon("compass")}${sandbox ? DE.economy.prosperityTitle : DE.goals.nextStep}</span>
        <p>${escapeHtml(formatAdvice(advice))}</p>
        <div class="goal-actions">
          ${adviceBtn}
          <button class="btn btn-ghost btn-sm" data-action="open-modal" data-modal="harbor" data-tab="goals">${icon("book")}<span>${sandbox ? STORY.title : DE.goals.openBook}</span></button>
        </div>
      </div>
    </section>`;
}

export function renderNotices(state: GameState, learning = false): string {
  const quiet = learning || (state.stats.harborStage ?? 0) < 3;
  const recent = state.notices
    .filter((n) => n.code !== "welcome" && state.tick - n.tick <= NOTICE_VISIBLE_TICKS)
    .filter(n => n.code !== "trader_departed" && n.code !== "harbor_5" && n.code !== "upgrade_settlers" && n.code !== "upgrade_citizens")
    .filter(n => !quiet || n.severity === "danger" || n.severity === "warning")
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
      <details class="camera-options"><summary class="ctl ctl-icon" title="${DE.hud.cameraGroup}" aria-label="${DE.hud.cameraGroup}">${icon("compass")}</summary>
      ${btn("zoom", 'data-factor="0.78"', "plus", DE.hud.zoomIn)}
      ${btn("zoom", 'data-factor="1.28"', "minus", DE.hud.zoomOut)}
      ${btn("rotate", 'data-delta="-0.7854"', "rotateLeft", DE.hud.rotateLeft)}
      ${btn("rotate", 'data-delta="0.7854"', "rotateRight", DE.hud.rotateRight)}
      ${btn("closeup", "", "eye", DE.hud.closeup)}
      ${btn("center-kontor", "", "anchor", DE.hud.centerKontor)}</details>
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
): string {
  if (!tool) return "";
  const cancel = `<button class="btn btn-ghost" data-action="cancel-placement">${icon("close")}<span>${DE.ui.cancel}</span></button>`;

  if (tool === "road") return roadPanel(state, roadPlan, cancel, justBuilt, roadKind);
  if (tool === "house" && movingHouseId !== null) {
    const error = pos ? previewHouseMove(state, movingHouseId, pos.x, pos.y) : null;
    return `<div class="panel place-bar facing-sheet" data-scroll-key="move-house">
      <div class="place-main"><div class="place-text">
        <strong class="${error ? "tone-bad" : ""}">${error ? DE.placementErrors[error] : DE.ui.moveHouse}</strong>
        <span class="muted">${DE.ui.moveHint}</span>
      </div></div>
      <div class="place-actions">${cancel}
        ${pos && !error ? `<button class="btn btn-teal" data-action="confirm-placement">${icon("pin")}${DE.ui.moveHouse}</button>` : ""}
      </div>${pos ? facingControls(state, tool, pos, facing) : ""}</div>`;
  }
  if (tool === "demolish") {
    const target = demolishTargetId !== null ? state.buildings.find((b) => b.id === demolishTargetId) : undefined;
    if (!pos || !target) {
      const msg = pos ? DE.placement.nothingToDemolish : DE.placement.pickDemolish;
      return `
        <div class="panel place-bar is-demolish">
          <div class="place-main">
            <span class="place-visual place-visual--icon">${icon("trash")}</span>
            <div class="place-text"><strong>${DE.ui.demolish}</strong><span class="${pos ? "tone-warn" : "muted"}">${escapeHtml(msg)}</span></div>
          </div>
          <div class="place-actions">${cancel}</div>
        </div>`;
    }
    const prev = demolishPreview(target, state);
    const name = DE.buildings[target.type].name;
    if (!prev.allowed) {
      return `
        <div class="panel place-bar is-demolish">
          <div class="place-main">
            <span class="place-visual">${buildingVisual(target.type, "place-img", target.tier)}</span>
            <div class="place-text"><strong>${escapeHtml(name)}</strong><span class="tone-warn">${DE.placement.kontorStays}</span></div>
          </div>
          <div class="place-actions">${cancel}</div>
        </div>`;
    }
    const lines = [DE.placement.demolishRefund(prev.refundWood)];
    if (prev.residents > 0) lines.push(DE.placement.demolishResidents(prev.residents));
    return `
      <div class="panel place-bar is-demolish">
        <div class="place-main">
          <span class="place-visual">${buildingVisual(target.type, "place-img", target.tier)}</span>
          <div class="place-text">
            <strong>${escapeHtml(DE.placement.demolishQuestion(name))}</strong>
            ${lines.map((l) => `<span class="muted">${escapeHtml(l)}</span>`).join("")}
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
  const park = isGarden(tool) && (preview.valid || preview.reason?.startsWith("not_enough_"))
    ? gardenImpact(state, tool, pos) : null;
  const notes = preview.notes
    .map((n) => `<li class="tone-${n.tone}">${escapeHtml(formatPreviewNote(n))}</li>`)
    .join("");
  const yieldMeter =
    preview.yieldRatio !== undefined
      ? `<div class="yield">${meter(preview.yieldRatio, preview.yieldRatio >= 0.75 ? "meter-good" : preview.yieldRatio >= 0.45 ? "meter-brass" : "meter-warn")}</div>`
      : "";
  const headline = preview.valid
    ? DE.placement.readyToBuild(info.name)
    : DE.placementErrors[preview.reason ?? "cannot_build_type"];

  return `
    <div class="panel place-bar facing-sheet ${preview.valid ? "is-valid" : "is-invalid"}" data-scroll-key="place-${tool}">
      <div class="place-main">
        <span class="place-visual">${buildingVisual(tool, "place-img")}</span>
        <div class="place-text">
          <strong class="${preview.valid ? "" : "tone-bad"}">${escapeHtml(headline)}</strong>
          <span class="place-costs">${costChips(preview.costs, true)}</span>
          ${!isGarden(tool) && !state.buildings.some(b=>b.type===tool) ? `<span class="purpose">${escapeHtml(info.desc)}</span>` : ""}
          ${yieldMeter}
          ${notes ? `<ul class="place-notes">${notes}</ul>` : ""}
          ${park ? `<span class="garden-note ${park.improved ? "tone-good" : "tone-warn"}">${park.improved ? GARDEN.impact(park.improved, park.completed) : park.nearby ? GARDEN.overlap : GARDEN.missing}</span>` :
            preview.valid ? `<span class="muted small">${DE.placement.confirmHint}</span>` : ""}
        </div>
      </div>
      <div class="place-actions">
        ${cancel}
        ${preview.valid ? `<button class="btn btn-teal" data-action="confirm-placement">${icon("check")}<span>${DE.ui.buildConfirm}</span></button>` : ""}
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
