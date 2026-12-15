import { renderWorks } from "./publicWorks.ts";
import type { BuildingType, GameState } from "../engine/types.ts";
import { FIRSTS, AMBITIONS, type Ambition } from "../engine/story.ts";
import { GARDENS, gardenCoverage } from "../engine/gardens.ts";
import { unlockedBuilding } from "../engine/discoveries.ts";
import { getStorageCapacity } from "../engine/common.ts";
import { CAMPUS, INDUSTRY, objectives, ENDOWMENT, ambitionReady, honorSite } from "../engine/ambitions.ts";
import { VIEW } from "../i18n/islandView.ts";
import { DE } from "../i18n/de.ts";
import { islandDateTimeLabel } from "../i18n/calendar.ts";
import { PEOPLE } from "../i18n/neighbors.ts";
import { MEMORY, STORY, TITLES, TASKS } from "../i18n/story.ts";
import { actionAttrs, actionLabel, buildingVisual, escapeHtml, meter } from "./format.ts";
import { icon } from "./icons.ts";

export function readyHonors(s: GameState): Ambition[] {
  return AMBITIONS.filter((kind) => ambitionReady(s, kind));
}

export interface HonorReadinessState {
  ready: Ambition[];
  bannerHonors: Ambition[];
  newlyReady: Ambition[];
}

/**
 * Tracks earned Stadtehren across a play session so live transitions celebrate once,
 * dismissed honors do not nag again across gold dips, and reloads allow fresh discovery.
 */
export class HonorReadinessTracker {
  private stateRef: GameState | null = null;
  private readonly announced = new Set<Ambition>();
  private readonly dismissed = new Set<Ambition>();

  public sync(state: GameState, visible = true): HonorReadinessState {
    const ready = readyHonors(state);
    if (state !== this.stateRef) {
      this.stateRef = state;
      this.dismissed.clear();
      this.announced.clear();
      for (const kind of ready) this.announced.add(kind);
      return { ready, bannerHonors: visible ? ready : [], newlyReady: [] };
    }
    if (!visible) return { ready, bannerHonors: [], newlyReady: [] };
    const newlyReady = ready.filter((kind) => !this.announced.has(kind));
    for (const kind of newlyReady) {
      this.announced.add(kind);
      this.dismissed.delete(kind);
    }
    const unseen = ready.filter((kind) => !this.dismissed.has(kind));
    return { ready, bannerHonors: unseen, newlyReady };
  }

  public dismiss(state: GameState): void {
    if (state !== this.stateRef) this.sync(state, false);
    for (const kind of readyHonors(state)) this.dismissed.add(kind);
  }

  public reset(): void {
    this.stateRef = null;
    this.announced.clear();
    this.dismissed.clear();
  }
}

export function renderHarborBookButton(s: GameState): string {
  const ready = readyHonors(s);
  if (!ready.length) {
    return `<button class="ctl ctl-harbor" data-action="open-modal" data-modal="harbor" title="${DE.hud.harborBook}">
        ${icon("book")}<span class="ctl-label">${DE.hud.harborBook}</span>
      </button>`;
  }
  const names = ready.map((kind) => TITLES[kind][0]).join(", ");
  const label = escapeHtml(STORY.harborReadyTitle(names, ready.length));
  return `<button class="ctl ctl-harbor has-ready-honor" data-action="open-modal" data-modal="harbor" data-tab="goals" data-ready-honors="${ready.length}" title="${label}" aria-label="${label}">
        ${icon("book")}<span class="ctl-label">${DE.hud.harborBook}</span>
        <span class="honor-badge" aria-hidden="true">${icon("crown")}<span>${ready.length}</span></span>
      </button>`;
}

export function renderHonorBanner(s: GameState, honors: readonly Ambition[], totalReady = honors.length): string {
  const active = honors.filter((kind) => ambitionReady(s, kind));
  if (!active.length) return "";
  const single = active.length === 1;
  const first = active[0]!;
  const extra = Math.max(0, totalReady - active.length);
  const eyebrow = single ? STORY.readyEyebrow : STORY.readyCountBang(active.length);
  const title = single ? TITLES[first][0] : active.map((kind) => TITLES[kind][0]).join(" · ");
  const detail = single
    ? extra
      ? `${STORY.readyOne(ENDOWMENT[first])} · ${STORY.readyAlso(extra)}`
      : STORY.readyOne(ENDOWMENT[first])
    : STORY.readyMany;
  const cta = single
    ? `<button class="btn btn-teal btn-sm honor-claim-btn" data-action="open-modal" data-modal="harbor" data-tab="goals" data-dream="${first}">${icon("crown")}<span>${STORY.claimOne(ENDOWMENT[first])}</span></button>`
    : `<button class="btn btn-teal btn-sm honor-claim-btn" data-action="open-modal" data-modal="harbor" data-tab="goals">${icon("crown")}<span>${STORY.chooseHonor}</span></button>`;
  return `<section class="panel honor-banner" data-honor-ready="${active.join(",")}" role="status" aria-label="${STORY.readyLabel}">
    <div class="honor-banner-head">
      <span class="honor-emblem" aria-hidden="true">${icon("crown")}${icon("sparkle", "honor-sparkle")}</span>
      <div class="honor-banner-text">
        <span class="eyebrow honor-eyebrow">${eyebrow}</span>
        <strong class="honor-banner-title">${title}</strong>
      </div>
      <button class="icon-btn honor-dismiss" data-action="honor-dismiss" title="${STORY.later}" aria-label="${STORY.later}">${icon("close")}</button>
    </div>
    <p class="honor-banner-detail">${detail}</p>
    <div class="honor-banner-actions">${cta}</div>
  </section>`;
}

export function renderCollapsedHonorPill(s: GameState): string {
  const ready = readyHonors(s);
  if (!ready.length) return "";
  const text = ready.length === 1 ? STORY.readyBannerShort(TITLES[ready[0]!][0]) : STORY.readyCount(ready.length);
  return `<span class="goal-honor-pill" data-honor-ready="${ready.join(",")}">${icon("sparkle", "inline-icon")}<span>${text}</span></span>`;
}

export function renderGoalHonorStrip(s: GameState, exclude?: Ambition): string {
  const ready = readyHonors(s).filter((kind) => kind !== exclude);
  if (!ready.length) return "";
  if (ready.length === 1) {
    const kind = ready[0]!;
    return `<div class="goal-honor-strip" data-honor-ready="${kind}">
      <p class="goal-honor-text">${icon("sparkle", "inline-icon")}<span>${STORY.readyOthersLabel(TITLES[kind][0])}</span></p>
      <button class="btn btn-teal btn-sm honor-claim-btn" data-action="open-modal" data-modal="harbor" data-tab="goals" data-dream="${kind}">${icon("crown")}<span>${STORY.claimOne(ENDOWMENT[kind])}</span></button>
    </div>`;
  }
  const names = ready.map((kind) => TITLES[kind][0]).join(", ");
  return `<div class="goal-honor-strip" data-honor-ready="${ready.join(",")}">
    <p class="goal-honor-text">${icon("sparkle", "inline-icon")}<span>${STORY.readyCount(ready.length)}: ${names}</span></p>
    <button class="btn btn-teal btn-sm honor-claim-btn" data-action="open-modal" data-modal="harbor" data-tab="goals">${icon("crown")}<span>${STORY.chooseHonor}</span></button>
  </div>`;
}

export function renderMemories(s: GameState) {
  const events = FIRSTS.flatMap((key) => {
    const entry = s.story?.firsts[key];
    return entry ? [{ ...entry, text: MEMORY[key] }] : [];
  });
  for (const kind of AMBITIONS) {
    const tick = s.story?.honors[kind];
    if (tick !== undefined)
      events.push({ tick, building: honorSite(s, kind)?.id ?? -1, text: STORY.granted(TITLES[kind][0]) });
  }
  s.story?.neighbors?.forEach((n,index)=>{
    if(n.opened!==undefined)events.push({tick:n.opened,building:n.home??-1,text:PEOPLE.letter(PEOPLE.people[index]!.name)});
  });
  if (!events.length) return "";
  return `<h3 class="section-title">${STORY.memories}</h3><div class="memories">${events
    .sort((a, b) => a.tick - b.tick)
    .map((event) => {
      const b = s.buildings.find((b) => b.id === event.building);
      const inner = `<span><small>${islandDateTimeLabel(event.tick)}</small>${event.text}</span>`;
      return b
        ? `<button data-action="focus-building" data-id="${b.id}" data-x="${b.x}" data-y="${b.y}">${inner}${icon("pin")}</button>`
        : `<div>${inner}</div>`;
    })
    .join("")}</div>`;
}

const art = {
  garden: "fountain",
  trade: "kontor",
  craft: "smithy",
  study: "observatory",
  island: "guildhall",
} as const;
const destinations = {
  garden: "chart",
  trade: "shipping",
  craft: "economy",
  study: "discoveries",
  island: "economy",
} as const;
const icons = { garden: "chart", trade: "ship", craft: "warehouse", study: "book", island: "warehouse" } as const;

export function nextAim(s: GameState, kind: Ambition) {
  const next = objectives(s, kind).find((o) => o.value < o.target);
  if (kind === "craft" && next?.key === "tools" && s.goods.tools >= getStorageCapacity(s)) return STORY.sellTools;
  return next
    ? TASKS[next.key] + " · " + STORY.progress(next.value, next.target)
    : s.gold < ENDOWMENT[kind]
      ? STORY.cost(ENDOWMENT[kind] - s.gold)
      : STORY.readyOne(ENDOWMENT[kind]);
}

function renderReadyCallout(readyList: readonly Ambition[], activeConfirm?: Ambition): string {
  if (!readyList.length) return "";
  if (activeConfirm) {
    const [title, desc, benefit] = TITLES[activeConfirm];
    const cost = ENDOWMENT[activeConfirm];
    const others = readyList.filter((kind) => kind !== activeConfirm);
    return `<section class="honor-ready-callout is-confirming" data-confirm-kind="${activeConfirm}" aria-label="${STORY.confirmHeading}">
      <div class="honor-confirm-head">
        ${buildingVisual(art[activeConfirm], "dream-art")}
        <div>
          <span class="eyebrow honor-eyebrow">${icon("crown", "inline-icon")} ${STORY.confirmHeading}</span>
          <strong>${title}</strong>
          <p>${desc}</p>
        </div>
      </div>
      <p class="dream-gift">${icon("crown", "inline-icon")} ${benefit}</p>
      <p class="honor-confirm-copy">${STORY.confirm(cost)}</p>
      <footer class="honor-confirm-actions">
        <button class="btn btn-ghost" data-action="dream" data-kind="${activeConfirm}" data-id="back">${DE.ui.cancel}</button>
        <button class="btn btn-teal" data-action="dream" data-kind="${activeConfirm}" data-id="fund">${icon("crown")}<span>${STORY.endow} · ${STORY.price(cost)}</span></button>
      </footer>
      ${others.length ? `<p class="honor-also muted">${STORY.readyAlso(others.length)}</p>` : ""}
    </section>`;
  }
  const items = readyList
    .map((kind) => {
      const [title, , benefit] = TITLES[kind];
      const cost = ENDOWMENT[kind];
      return `<div class="honor-ready-item" data-honor-kind="${kind}">
        ${buildingVisual(art[kind], "honor-ready-art")}
        <div class="honor-ready-meta">
          <strong>${title}</strong>
          <small>${benefit}</small>
        </div>
        <button class="btn btn-teal btn-sm" data-action="dream" data-kind="${kind}" data-id="ask">${icon("crown")}<span>${STORY.fund} · ${STORY.price(cost)}</span></button>
      </div>`;
    })
    .join("");
  const heading = readyList.length === 1 ? STORY.readyCalloutOne : STORY.readyCalloutMany(readyList.length);
  const lead = readyList.length === 1 ? STORY.readyCalloutLeadOne : STORY.readyCalloutLeadMany;
  return `<section class="honor-ready-callout" data-honor-ready="${readyList.join(",")}" aria-label="${STORY.readyLabel}">
    <div class="honor-callout-head">
      <span class="honor-emblem" aria-hidden="true">${icon("crown")}${icon("sparkle", "honor-sparkle")}</span>
      <div>
        <h4>${heading}</h4>
        <p>${lead}</p>
      </div>
    </div>
    <div class="honor-ready-list">${items}</div>
  </section>`;
}

export function renderDreams(s: GameState, confirm?: Ambition) {
  const readyList = readyHonors(s);
  const activeConfirm = confirm && ambitionReady(s, confirm) ? confirm : undefined;
  const cards = AMBITIONS.map((kind) => {
    const [title, desc, benefit] = TITLES[kind];
    const date = s.story?.honors[kind];
    const active = s.story?.focus === kind;
    const cost = ENDOWMENT[kind];
    const button = (action: string, label: string, primary = false) =>
      `<button class="btn btn-sm ${primary ? "btn-teal" : "btn-ghost"}" data-action="dream" data-kind="${kind}" data-id="${action}">${label}</button>`;
    const ready = ambitionReady(s, kind);
    const confirming = activeConfirm === kind;
    const goals = objectives(s, kind);
    const short = s.gold < cost && goals.every((g) => g.value >= g.target);
    const rows = goals
      .map(
        (o) =>
          `<div class="dream-row"><span>${TASKS[o.key]}</span><b class="num">${STORY.progress(o.value, o.target)}</b>${meter(Math.min(1, o.value / o.target), o.value >= o.target ? "meter-good" : "meter-brass")}</div>`,
      )
      .join("");
    const cls = ["dream", active ? "tracked" : "", ready ? "is-ready" : "", confirming ? "is-confirming" : "", date !== undefined ? "is-done" : ""]
      .filter(Boolean)
      .join(" ");
    return `<article class="${cls}" data-honor-kind="${kind}"><header>${buildingVisual(art[kind], "dream-art")}<div><div class="dream-title-row"><strong>${title}</strong>${ready ? `<span class="dream-ready-badge">${icon("sparkle", "inline-icon")}${STORY.readyTag}</span>` : ""}</div><p>${desc}</p></div></header>
      ${date === undefined ? rows : `<div class="tone-good">${icon("check", "inline-icon")} ${STORY.done} · ${islandDateTimeLabel(date)}</div>`}
      <p class="dream-gift">${icon("crown", "inline-icon")} ${benefit}</p>
      ${
        date !== undefined
          ? ""
          : confirming
            ? `<p class="dream-confirm-note">${STORY.confirmOpenAbove}</p>`
            : ready
              ? `<footer>${button("ask", `${icon("crown")}<span>${STORY.fund} · ${STORY.price(cost)}</span>`, true)}${button("follow", active ? STORY.clear : STORY.mark)}</footer>`
              : `<footer>${button("follow", active ? STORY.clear : STORY.mark)}<span class="num">${STORY.expense(cost)}</span></footer>${short ? `<p class="dream-short">${STORY.cost(cost - s.gold)}</p>` : ""}`
      }</article>`;
  }).join("");
  return `<h3 class="section-title">${STORY.title}</h3>${renderReadyCallout(readyList, activeConfirm)}<p class="muted">${STORY.lead}</p>${renderWorks(s)}<div class="dreams">${cards}</div>`;
}

// A tracked wish leads to one relevant place or building. Check both jobs
// under construction and idle workshops before offering another copy.
function aimTool(s: GameState, kind: Ambition): BuildingType | undefined {
  const has = (t: BuildingType) => s.buildings.some((b) => b.type === t);
  const homes = s.buildings.filter((b) => b.type === "house");
  if (kind === "garden") {
    if (!homes.length) return "house";
    const coverage = gardenCoverage(s);
    const settled = homes.filter((h) => h.buildProgress >= 100).map((h) => coverage(h).kinds);
    if (settled.filter((k) => k.length === 3).length >= 8) return;
    const home = settled.filter((k) => k.length < 3).sort((a, b) => b.length - a.length)[0];
    if (home) return GARDENS.find((g) => !home.includes(g));
    if (homes.length < 8) return "house";
  }
  if (kind === "study") return CAMPUS.find((t) => !has(t) && unlockedBuilding(s, t));
  if (kind === "craft" || kind === "island") {
    if (kind === "island" && !homes.length) return "house";
    return INDUSTRY.slice(kind === "craft" ? 4 : 0).find((t) => !has(t));
  }
}

export function aimButton(s: GameState, kind: Ambition) {
  if (objectives(s, kind).every((o) => o.value >= o.target)) return "";
  const tool = aimTool(s, kind);
  if (tool) {
    const action = { kind: "tool", tool } as const;
    return `<button class="btn btn-ghost btn-sm" ${actionAttrs(action)} data-guided="1">${actionLabel(action)}</button>`;
  }
  if (kind === "craft" && s.goods.tools >= getStorageCapacity(s) && (s.stats.toolsProduced ?? 0) < 180)
    return `<button class="btn btn-ghost btn-sm" data-action="open-modal" data-modal="trader">${DE.adviceActions.trader}</button>`;
  return `<button class="btn btn-ghost btn-sm" data-action="open-modal" data-modal="${destinations[kind]}">${icon(icons[kind])}${kind === "garden" ? VIEW.title : kind === "study" ? STORY.steps[2][0] : kind === "trade" ? STORY.steps[3][0] : DE.economy.title}</button>`;
}

export function lessons(stage: number) {
  const links = ["economy", "council", "discoveries", "trader", "economy"];
  return `<details class="book-lessons"><summary>${STORY.review}</summary>${STORY.steps
    .slice(0, [1, 1, 2, 3, 4, 5][stage] ?? 5)
    .map(
      ([title, text], i) =>
        `<button data-action="open-modal" data-modal="${links[i]}"><span><strong>${title}</strong>${text}</span>${icon("chevronRight")}</button>`,
    )
    .join("")}</details>`;
}
