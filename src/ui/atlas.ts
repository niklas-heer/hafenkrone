/**
 * Maritime Atlas & Medals modal: hand-drawn SVG nautical charts for all named islands,
 * captain's rank progression, and illustrated cloisonné achievement medals.
 */
import { missionIndex } from "../engine/destinations.ts";
import { C } from "../i18n/campaign.ts";
import { frontierSettings } from "../engine/frontiers.ts";
import { FRONTIER_SHAPES, FRONTIER_DE } from "../i18n/frontier.ts";
import { ACCOUNT } from "../i18n/account.ts";
import type { GameState } from "../engine/types.ts";
import {
  ACHIEVEMENTS,
  ISLANDS,
  RANKS,
  achievementValue,
  rankFor,
  xpFor,
  type Progress,
} from "../engine/voyages.ts";
import { ATLAS_DE, achievementCopy, islandCopy, rankCopy, rankName } from "../i18n/atlas.ts";
import { DE } from "../i18n/de.ts";
import { lockIcon, renderMedalBadge, renderRankCrest } from "./atlasBadges.ts";
import { renderIslandChart } from "./atlasChart.ts";
import { escapeHtml, meter } from "./format.ts";
import { icon } from "./icons.ts";

export type AtlasTab = "maps" | "medals";

function renderRankBanner(
  xp: number,
  rank: number,
  litCount: number,
  earnedCount: number,
): string {
  const info = rankCopy(rank);
  const currentFloor = RANKS[rank] ?? 0;
  const nextThreshold = RANKS[rank + 1];
  const isMax = nextThreshold === undefined;
  const span = isMax ? 1 : Math.max(1, nextThreshold - currentFloor);
  const ratio = isMax ? 1 : Math.max(0, Math.min(1, (xp - currentFloor) / span));
  const nextHint = isMax
    ? ATLAS_DE.maxRank
    : ATLAS_DE.nextRank(rankName(rank + 1), Math.max(0, nextThreshold - xp));

  return `
    <section class="atlas-banner" aria-label="${escapeHtml(ATLAS_DE.rankLabel)}">
      <div class="atlas-banner-rank">
        ${renderRankCrest(rank)}
        <div class="atlas-rank-info">
          <div class="atlas-rank-top">
            <span class="atlas-rank-eyebrow">${escapeHtml(ATLAS_DE.rankLabel)}</span>
            <span class="atlas-xp-pill num">${icon("star", "atlas-xs-icon")}<span>${escapeHtml(ATLAS_DE.xpValue(xp))}</span></span>
          </div>
          <h3 class="atlas-rank-name">${escapeHtml(info.name)}</h3>
          <p class="atlas-rank-motto">${escapeHtml(info.motto)}</p>
          <div class="atlas-rank-progress">
            ${meter(ratio, "meter-brass atlas-rank-meter")}
            <span class="atlas-rank-next num">${escapeHtml(nextHint)}</span>
          </div>
        </div>
      </div>
      <div class="atlas-banner-stats">
        <div class="atlas-kpi">
          ${icon("lighthouse", "atlas-kpi-icon")}
          <span class="atlas-kpi-val num">${litCount}<span class="atlas-kpi-of"> / ${ISLANDS.length}</span></span>
          <span class="atlas-kpi-label">${escapeHtml(ATLAS_DE.statLighthouses)}</span>
        </div>
        <div class="atlas-kpi">
          ${icon("star", "atlas-kpi-icon")}
          <span class="atlas-kpi-val num">${earnedCount}<span class="atlas-kpi-of"> / ${ACHIEVEMENTS.length}</span></span>
          <span class="atlas-kpi-label">${escapeHtml(ATLAS_DE.statMedals)}</span>
        </div>
      </div>
    </section>`;
}

function renderMapsTab(
  state: GameState,
  litSet: ReadonlySet<string>,
  visited: readonly number[],
  xp: number,
): string {
  const cards = ISLANDS.map((island, idx) => {
    const copy = islandCopy(island.id, island.seed);
    const isCurrent = state.seed === island.seed;
    const isLocked = !visited.includes(island.seed) && xp < island.unlockAt;
    const isLit = litSet.has(island.id);
    const isSaved = visited.includes(island.seed);
    const disabled = isCurrent || isLocked;
    const isFeatured = island.id === "krone" || (ISLANDS.length % 2 === 1 && idx === ISLANDS.length - 1);

    const pills: string[] = [];
    if (isCurrent) {
      pills.push(
        `<span class="atlas-pill atlas-pill-current">${icon("anchor", "atlas-xs-icon")}<span>${escapeHtml(ATLAS_DE.statusCurrent)}</span></span>`,
      );
    } else if (isSaved && !isLocked) {
      pills.push(
        `<span class="atlas-pill atlas-pill-saved">${icon("flag", "atlas-xs-icon")}<span>${escapeHtml(ATLAS_DE.statusSaved)}</span></span>`,
      );
    }
    if (isLit) {
      pills.push(
        `<span class="atlas-pill atlas-pill-lit">${icon("lighthouse", "atlas-xs-icon")}<span>${escapeHtml(ATLAS_DE.statusLit)}</span></span>`,
      );
    }
    if (isLocked) {
      pills.push(
        `<span class="atlas-pill atlas-pill-locked">${lockIcon("atlas-xs-icon")}<span>${escapeHtml(ATLAS_DE.statusLocked(island.unlockAt))}</span></span>`,
      );
    }

    let btnClass = "btn btn-teal atlas-sail-btn";
    let btnContent = `${icon("ship")}<span>${escapeHtml(ATLAS_DE.actionSail)}</span>`;
    if (isCurrent) {
      btnClass = "btn atlas-sail-btn is-current-btn";
      btnContent = `${icon("anchor")}<span>${escapeHtml(ATLAS_DE.actionCurrent)}</span>`;
    } else if (isLocked) {
      btnClass = "btn atlas-sail-btn is-locked-btn";
      btnContent = `${lockIcon()}<span>${escapeHtml(ATLAS_DE.actionLocked(island.unlockAt - xp))}</span>`;
    } else if (isSaved) {
      btnContent = `${icon("ship")}<span>${escapeHtml(ATLAS_DE.actionResume)}</span>`;
    }

    const cardClasses = [
      "atlas-island",
      isCurrent ? "is-current" : "",
      isLocked ? "is-locked" : "",
      isLit ? "is-lit" : "",
      isFeatured ? "is-featured" : "",
    ]
      .filter(Boolean)
      .join(" ");

    return `
      <article class="${cardClasses}">
        <div class="atlas-chart-wrap">
          ${renderIslandChart(island.seed, {
            lit: isLit,
            locked: isLocked,
            current: isCurrent,
            alt: ATLAS_DE.chartAlt(copy.name),
          })}
          ${pills.length > 0 ? `<div class="atlas-chart-pills">${pills.join("")}</div>` : ""}
        </div>
        <div class="atlas-island-body">
          <div class="atlas-island-meta">
            <span class="atlas-coords num">${escapeHtml(copy.coords)}</span>
            <span class="atlas-epithet">${escapeHtml(copy.subtitle)}</span>
          </div>
          <h4 class="atlas-island-name">${escapeHtml(copy.name)}</h4>
          <p class="atlas-island-desc">${escapeHtml(copy.desc)}</p>
          <div class="atlas-island-foot">
            <button class="${btnClass}" data-action="sail" data-seed="${island.seed}" ${disabled ? "disabled" : ""}>
              ${btnContent}
            </button>
          </div>
        </div>
      </article>`;
  }).join("");

  return `
    <p class="atlas-intro">${escapeHtml(ATLAS_DE.mapsIntro)}</p>
    <div class="atlas-grid">${cards}</div>`;
}

function renderMedalsTab(
  state: GameState,
  progress: Progress,
  earnedSet: ReadonlySet<string>,
): string {
  const items = ACHIEVEMENTS.map((ach) => {
    const copy = achievementCopy(ach.id);
    const earned = earnedSet.has(ach.id);
    const raw = achievementValue(ach.id, progress, state);
    const current = earned ? ach.target : Math.max(0, Math.min(raw, ach.target));
    const ratio = ach.target > 0 ? current / ach.target : earned ? 1 : 0;

    const statusLine = earned
      ? `<div class="atlas-medal-done">${icon("check", "atlas-xs-icon")}<span>${escapeHtml(ATLAS_DE.medalEarned)}</span></div>`
      : `<div class="atlas-medal-progress">
           ${meter(ratio, "meter-brass")}
           <span class="atlas-medal-count num">${escapeHtml(ATLAS_DE.medalProgress(current, ach.target))}</span>
         </div>`;

    return `
      <article class="atlas-medal ${earned ? "is-earned" : "is-pending"}">
        <div class="atlas-medal-badge">
          ${renderMedalBadge(ach.id, earned)}
        </div>
        <div class="atlas-medal-body">
          <div class="atlas-medal-head">
            <h4 class="atlas-medal-name">${escapeHtml(copy.name)}</h4>
            <span class="atlas-xp-chip num">${escapeHtml(ATLAS_DE.xpReward(ach.xp))}</span>
          </div>
          <p class="atlas-medal-desc">${escapeHtml(copy.desc)}</p>
          ${statusLine}
        </div>
      </article>`;
  }).join("");

  return `
    <p class="atlas-intro">${escapeHtml(ATLAS_DE.medalsIntro)}</p>
    <div class="atlas-medals-grid">${items}</div>`;
}

/** Renders the complete Maritime Atlas & Medals modal HTML. */
export function renderAtlas(
  state: GameState,
  progress: Progress,
  tab: AtlasTab,
  visited: readonly number[],
): string {
  const xp = xpFor(progress);
  const rank = rankFor(progress);
  const litSet = new Set(progress.lit);
  const earnedSet = new Set(progress.earned);
  const litCount = ISLANDS.filter((island) => litSet.has(island.id)).length;
  const unlockedCount = ISLANDS.filter((island) => xp >= island.unlockAt || visited.includes(island.seed)).length;
  const earnedCount = ACHIEVEMENTS.filter((ach) => earnedSet.has(ach.id)).length;

  const tabsHtml = `
    <div class="tabs atlas-tabs" role="tablist">
      <button class="tab atlas-tab ${tab === "maps" ? "is-active" : ""}" role="tab" aria-selected="${tab === "maps"}" data-action="atlas-tab" data-tab="maps">
        ${icon("compass")}
        <span>${escapeHtml(ATLAS_DE.tabs.maps)}</span>
        <span class="atlas-tab-count num">${unlockedCount}/${ISLANDS.length}</span>
      </button>
      <button class="tab atlas-tab ${tab === "medals" ? "is-active" : ""}" role="tab" aria-selected="${tab === "medals"}" data-action="atlas-tab" data-tab="medals">
        ${icon("star")}
        <span>${escapeHtml(ATLAS_DE.tabs.medals)}</span>
        <span class="atlas-tab-count num">${earnedCount}/${ACHIEVEMENTS.length}</span>
      </button>
    </div>`;

  const free = visited.find(seed => missionIndex(seed) === null && !ISLANDS.some(i => i.seed === seed));
  const map = free === undefined ? null : frontierSettings(free);
  const title = map ? `${FRONTIER_SHAPES[map.shape].name} · ${FRONTIER_DE.survey.dimensionsValue(map.size,map.size)} · ${FRONTIER_DE.numberBadge(map.number)}` : ACCOUNT.extra;
  const freeIsland = tab !== "maps" || free === undefined ? "" : `<div class="atlas-free">
    <strong>${icon("island")}${title}</strong>
    ${free === state.seed ? `<span>${ATLAS_DE.actionCurrent}</span>` : `<button class="btn" data-action="sail" data-seed="${free}">${icon("ship")}${ACCOUNT.resumeExtra}</button>`}
  </div>`;
  const panelHtml =
    tab === "maps"
      ? renderMapsTab(state, litSet, visited, xp)
      : renderMedalsTab(state, progress, earnedSet);

  return `
    <div class="modal-backdrop" data-action="close-modal-bg">
      <div class="modal modal-atlas" role="dialog" aria-modal="true" aria-labelledby="modal-title-atlas">
        <header class="modal-head atlas-head">
          <span class="modal-emblem">${icon("compass")}</span>
          <div class="atlas-head-title">
            <h2 id="modal-title-atlas">${escapeHtml(ATLAS_DE.title)}</h2>
            <span class="atlas-head-sub">${escapeHtml(ATLAS_DE.subtitle)}</span>
          </div>
          <button class="icon-btn icon-btn-light" data-action="open-modal" data-modal="" title="${DE.ui.close}" aria-label="${DE.ui.close}">${icon("close")}</button>
        </header>
        <div class="modal-body atlas-body" data-scroll-key="modal-atlas-${tab}">
          ${renderRankBanner(xp, rank, litCount, earnedCount)}
          ${tabsHtml}
          ${tab==="maps" ? `<div class="journey-row"><button class="btn btn-teal" data-action="open-modal" data-modal="campaign">${icon("flag")}${C.title}</button><button class="btn btn-ghost" data-action="open-modal" data-modal="shipping">${icon("ship")}${C.fleet}</button></div>` : ""}
          ${freeIsland}
          <div class="atlas-panel" role="tabpanel">
            ${panelHtml}
          </div>
        </div>
        <footer class="modal-foot atlas-foot">
          <span class="atlas-foot-summary">${icon("lighthouse")}<span>${escapeHtml(ATLAS_DE.footerNote(litCount, ISLANDS.length))}</span></span>
          ${tab === "maps" ? `<button class="btn btn-teal" data-action="open-modal" data-modal="frontier">${icon("island")}${DE.ui.newIsland}</button>` : ""}
          <span class="modal-paused">${icon("pause")}${DE.trade.pausedNote}</span>
        </footer>
      </div>
    </div>`;
}
