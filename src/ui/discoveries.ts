/**
 * "Entdeckungen": the per-island discovery chart. A Kontor compass rose forks into three
 * sea routes, each with three discoveries, above the milestones that earn the points.
 */
import {
  DISCOVERIES,
  DISCOVERY_BRANCHES,
  MILESTONES,
  discoveryDef,
  discoveryPoints,
  discoveryStatus,
  earnedDiscoveryPoints,
  hasDiscovery,
  hasOperating,
  milestoneProgress,
  milestoneReached,
  type DiscoveryBranch,
  type DiscoveryDef,
  type DiscoveryId,
  type Milestone,
  type MilestoneKind,
} from "../engine/discoveries.ts";
import { getStorageCapacity } from "../engine/common.ts";
import type { BuildingType, GameState } from "../engine/types.ts";
import { DE, formatNumber } from "../i18n/de.ts";
import { DISC } from "../i18n/discoveries.ts";
import { costLines } from "./advice.ts";
import { coinIcon, costChips, escapeHtml } from "./format.ts";
import { icon, type IconName } from "./icons.ts";

/** Line icon for nodes without a building illustration. */
const NODE_ICONS: Record<DiscoveryId, IconName> = {
  tutors: "book",
  archives: "book",
  stars: "star",
  depots: "warehouse",
  axles: "road",
  survey: "flag",
  forestry: "axe",
  craft: "tools",
  markets: "coin",
};

const MILESTONE_GROUPS: readonly { key: keyof typeof DISC.groups; kinds: readonly MilestoneKind[]; icon: IconName }[] = [
  { key: "citizens", kinds: ["population", "upgrades", "festivals"], icon: "people" },
  { key: "harbor", kinds: ["charter", "contracts"], icon: "anchor" },
  { key: "industry", kinds: ["tools", "bread", "cider"], icon: "tools" },
];

function buildingName(type: BuildingType): string {
  return DE.buildings[type].name;
}

function nodeName(id: string): string {
  return DISC.nodes[id as DiscoveryId]?.name ?? id;
}

/** Original compass rose for the Kontor root: an eight-point star inside two rings. */
function compassRose(): string {
  return `<svg class="disc-rose" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
    <circle cx="32" cy="32" r="29" class="rose-ring"/>
    <circle cx="32" cy="32" r="22" class="rose-ring rose-ring-in"/>
    <path class="rose-minor" d="M32 32L45 19L36 32L45 45L32 36L19 45L28 32L19 19Z"/>
    <path class="rose-major" d="M32 4L36.5 32L32 60L27.5 32Z"/>
    <path class="rose-major rose-major-x" d="M4 32L32 27.5L60 32L32 36.5Z"/>
    <circle cx="32" cy="32" r="3.2" class="rose-hub"/>
  </svg>`;
}

/** Three dashed sea routes from the rose to the branch heads. Hidden on narrow screens. */
function forkRoutes(): string {
  return `<svg class="disc-fork" viewBox="0 0 300 44" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    <path d="M150 0C150 22 50 18 50 44"/>
    <path d="M150 0V44"/>
    <path d="M150 0C150 22 250 18 250 44"/>
  </svg>`;
}

type NodeState = "owned" | "ready" | "waiting" | "locked";

function nodeState(state: GameState, def: DiscoveryDef): NodeState {
  const { block } = discoveryStatus(state, def.id);
  if (block === "owned") return "owned";
  if (block === null) return "ready";
  return block === "points" || block === "gold" ? "waiting" : "locked";
}

function medal(def: DiscoveryDef): string {
  const art = def.unlocks
    ? `<img class="disc-art" src="/sprites/${def.unlocks}.webp" alt="" draggable="false" decoding="async" />`
    : `<span class="disc-art disc-art--icon">${icon(NODE_ICONS[def.id])}</span>`;
  return `<span class="disc-medal">${art}<span class="disc-tier" aria-hidden="true">${DISC.tier[def.tier - 1]}</span></span>`;
}

function requirement(ok: boolean, label: string): string {
  return `<li class="${ok ? "is-met" : "is-missing"}">${icon(ok ? "check" : "close")}<span>${escapeHtml(label)}</span></li>`;
}

function nodeRequirements(state: GameState, def: DiscoveryDef, cost: number): string {
  const rows: string[] = [];
  if (def.requires) rows.push(requirement(hasDiscovery(state, def.requires), DISC.previous(nodeName(def.requires))));
  if (def.needsBuilding) rows.push(requirement(hasOperating(state, def.needsBuilding), DISC.building(buildingName(def.needsBuilding))));
  rows.push(requirement(discoveryPoints(state) >= 1, DISC.pointFree));
  rows.push(requirement(state.gold >= cost, DISC.goldHave(formatNumber(cost))));
  return `<ul class="disc-reqs" aria-label="${DISC.requires}">${rows.join("")}</ul>`;
}

function blockLabel(state: GameState, def: DiscoveryDef, cost: number): string {
  const { block } = discoveryStatus(state, def.id);
  switch (block) {
    case "previous":
      return DISC.block.previous(nodeName(def.requires ?? ""));
    case "building":
      return DISC.block.building(buildingName(def.needsBuilding ?? "school"));
    case "points":
      return DISC.block.points;
    case "gold":
      return DISC.block.gold(formatNumber(cost - state.gold));
    default:
      return DISC.researched;
  }
}

function nodeAction(state: GameState, def: DiscoveryDef, kind: NodeState, cost: number): string {
  if (kind === "owned") {
    if (!def.unlocks) return `<span class="disc-stamp">${icon("check")}${DISC.researched}</span>`;
    const name = buildingName(def.unlocks);
    return `<div class="disc-build">
      <span class="disc-build-cost">${costChips(costLines(state, def.unlocks), true)}</span>
      <button class="btn btn-teal disc-btn" data-action="select-tool" data-tool="${def.unlocks}" data-keep="1">${icon("plus")}<span>${escapeHtml(DISC.build(name))}</span></button>
    </div>`;
  }
  const costRow = `<span class="disc-cost" aria-label="${DISC.cost}">
      <span class="cost-chip disc-point-chip">${icon("sparkle", "res-icon")}<span class="num">1</span></span>
      <span class="cost-chip ${state.gold < cost ? "is-short" : ""}">${coinIcon()}<span class="num">${formatNumber(cost)}</span></span>
    </span>`;
  if (kind === "ready") {
    return `<div class="disc-buy">${costRow}
      <button class="btn btn-teal disc-btn" data-action="research" data-id="${def.id}">${icon("sparkle")}<span>${DISC.research}</span></button>
    </div>`;
  }
  const label = blockLabel(state, def, cost);
  return `<div class="disc-buy">${costRow}
      <button class="btn disc-btn" data-action="research" data-id="${def.id}" disabled aria-disabled="true">${icon(kind === "locked" ? "pin" : "hourglass")}<span>${escapeHtml(label)}</span></button>
    </div>`;
}

function renderNode(state: GameState, def: DiscoveryDef): string {
  const kind = nodeState(state, def);
  const { cost } = discoveryStatus(state, def.id);
  const text = DISC.nodes[def.id];
  return `<li class="disc-node is-${kind}" data-discovery="${def.id}">
    <div class="disc-node-head">
      ${medal(def)}
      <div class="disc-node-title">
        <h4>${escapeHtml(text.name)}</h4>
        ${kind === "owned" ? `<span class="disc-flag">${DISC.researched}</span>` : ""}
      </div>
    </div>
    <p class="disc-effect"><span class="disc-label">${DISC.effect}</span>${escapeHtml(text.effect)}</p>
    ${kind === "owned" ? "" : nodeRequirements(state, def, cost)}
    ${nodeAction(state, def, kind, cost)}
  </li>`;
}

function renderBranch(state: GameState, branch: DiscoveryBranch): string {
  const info = DISC.branches[branch];
  const nodes = DISCOVERIES.filter((d) => d.branch === branch);
  const done = nodes.filter((d) => hasDiscovery(state, d.id)).length;
  return `<section class="disc-branch disc-branch--${branch}" aria-labelledby="disc-branch-${branch}">
    <header class="disc-branch-head">
      <h3 id="disc-branch-${branch}">${info.name}</h3>
      <p>${info.tagline}</p>
      <span class="disc-branch-count">${done} / ${nodes.length}</span>
    </header>
    <ol class="disc-route">${nodes.map((d) => renderNode(state, d)).join("")}</ol>
  </section>`;
}

function renderMilestone(state: GameState, m: Milestone): string {
  const reached = milestoneReached(state, m);
  const current = milestoneProgress(state, m);
  const pct = Math.round((current / m.target) * 100);
  return `<li class="disc-milestone ${reached ? "is-reached" : ""}">
    <span class="disc-ms-mark">${icon(reached ? "check" : "hourglass")}</span>
    <span class="disc-ms-text">
      <span class="disc-ms-name">${escapeHtml(DISC.milestone[m.kind](m.target))}</span>
      ${
        reached
          ? `<span class="disc-ms-state">${DISC.milestoneDone}</span>`
          : `<span class="meter meter-brass" role="presentation"><span class="meter-fill" style="width:${pct}%"></span></span>
             <span class="disc-ms-state">${DISC.progress(formatNumber(current), formatNumber(m.target))}</span>`
      }
    </span>
    <span class="disc-ms-reward">${icon("sparkle")}${DISC.milestoneReward}</span>
  </li>`;
}

function renderMilestones(state: GameState): string {
  const groups = MILESTONE_GROUPS.map((g) => {
    const items = MILESTONES.filter((m) => g.kinds.includes(m.kind));
    return `<div class="disc-ms-group">
      <h4>${icon(g.icon)}${DISC.groups[g.key]}</h4>
      <ul>${items.map((m) => renderMilestone(state, m)).join("")}</ul>
    </div>`;
  }).join("");
  return `<section class="disc-milestones" aria-labelledby="disc-ms-title">
    <h3 id="disc-ms-title" class="section-title">${DISC.milestonesTitle}</h3>
    <p class="muted small">${DISC.milestonesNote}</p>
    <div class="disc-ms-grid">${groups}</div>
  </section>`;
}

/** The first discovery is a free choice. This names one that helps the town right now. */
export function firstDiscoveryTip(state: GameState): "depots" | "forestry" {
  return state.goods.wood >= getStorageCapacity(state) ? "depots" : "forestry";
}

function renderTip(state: GameState): string {
  const tip = firstDiscoveryTip(state);
  return `<div class="disc-tip"><p><strong>${icon("sparkle")}${DISC.tip.label}</strong> ${DISC.tip[tip]} ${DISC.tip.free}</p>
    <button class="btn btn-teal" data-action="discovery-show" data-id="${tip}"><span>${DISC.tip.show(DISC.nodes[tip].name)}</span></button></div>`;
}

/** The complete discoveries modal, in the same frame as the other dialogs. */
export function renderDiscoveries(state: GameState): string {
  const points = discoveryPoints(state);
  const earned = earnedDiscoveryPoints(state);
  const made = DISCOVERIES.filter((d) => hasDiscovery(state, d.id)).length;
  const branches = DISCOVERY_BRANCHES.map((b) => renderBranch(state, b)).join("");
  const body = `<div class="disc">
    <section class="disc-ledger">
      <div class="disc-seal ${points > 0 ? "has-points" : ""}" role="status" aria-label="${DISC.points(points)}">
        <span class="disc-seal-num">${points}</span>
        <span class="disc-seal-label">${DISC.pointsLabel(points)}</span>
      </div>
      <div class="disc-ledger-text">
        <p>${DISC.intro}</p>
        <p class="disc-tally">
          <button class="btn disc-jump" data-action="milestones">${icon("flag")}${DISC.earned(earned, MILESTONES.length)} ↓</button>
          <span>${icon("sparkle")}${DISC.made(made, DISCOVERIES.length)}</span>
          <span>${coinIcon()}${DISC.gold(formatNumber(state.gold))}</span>
        </p>
        ${points === 0 && made < DISCOVERIES.length ? `<p class="disc-hint">${DISC.noPoints}</p>` : ""}
      </div>
    </section>
    ${made === 0 && points > 0 ? renderTip(state) : ""}
    <div class="disc-chart">
      <div class="disc-root">${compassRose()}<span><strong>${DISC.root}</strong><small>${DISC.rootNote}</small></span></div>
      ${forkRoutes()}
      <div class="disc-branches">${branches}</div>
    </div>
    ${renderMilestones(state)}
  </div>`;
  return `
    <div class="modal-backdrop" data-action="close-modal-bg">
      <div class="modal modal-discoveries" role="dialog" aria-modal="true" aria-labelledby="modal-title-discoveries">
        <header class="modal-head">
          <span class="modal-emblem">${icon("compass")}</span>
          <h2 id="modal-title-discoveries">${DISC.title}</h2>
          <button class="icon-btn icon-btn-light" data-action="open-modal" data-modal="" title="${DE.ui.close}" aria-label="${DE.ui.close}">${icon("close")}</button>
        </header>
        <div class="modal-body" data-scroll-key="modal-discoveries">${body}</div>
        <footer class="modal-foot"><span class="modal-paused">${icon("pause")}${DE.trade.pausedNote}</span></footer>
      </div>
    </div>`;
}

/** Discovery id for a node card, if the string names one. Handy for HUD click handlers. */
export function isDiscoveryId(id: string): id is DiscoveryId {
  return discoveryDef(id) !== undefined;
}
