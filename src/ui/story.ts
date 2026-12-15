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
import { actionAttrs, actionLabel, buildingVisual, meter } from "./format.ts";
import { icon } from "./icons.ts";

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
      : STORY.fund;
}

export function renderDreams(s: GameState, confirm?: Ambition) {
  const cards = AMBITIONS.map((kind) => {
    const [title, desc, benefit] = TITLES[kind];
    const date = s.story?.honors[kind];
    const active = s.story?.focus === kind;
    const cost = ENDOWMENT[kind];
    const button = (action: string, label: string, primary = false) =>
      `<button class="btn btn-sm ${primary ? "btn-teal" : "btn-ghost"}" data-action="dream" data-kind="${kind}" data-id="${action}">${label}</button>`;
    const ready = ambitionReady(s, kind);
    const goals = objectives(s, kind);
    const short = s.gold < cost && goals.every((g) => g.value >= g.target);
    const rows = goals
      .map(
        (o) =>
          `<div class="dream-row"><span>${TASKS[o.key]}</span><b class="num">${STORY.progress(o.value, o.target)}</b>${meter(Math.min(1, o.value / o.target), o.value >= o.target ? "meter-good" : "meter-brass")}</div>`,
      )
      .join("");
    return `<article class="dream ${active ? "tracked" : ""}"><header>${buildingVisual(art[kind], "dream-art")}<div><strong>${title}</strong><p>${desc}</p></div></header>
      ${date === undefined ? rows : `<div class="tone-good">${icon("check", "inline-icon")} ${STORY.done} · ${islandDateTimeLabel(date)}</div>`}
      <p class="dream-gift">${icon("crown", "inline-icon")} ${benefit}</p>
      ${
        date !== undefined
          ? ""
          : confirm === kind && ready
            ? `<p>${STORY.confirm(cost)}</p><footer>${button("back", DE.ui.cancel)}${button("fund", STORY.endow + " · " + STORY.price(cost), true)}</footer>`
            : `<footer>${button("follow", active ? STORY.clear : STORY.mark)}
          ${ready ? button("ask", STORY.fund + " · " + STORY.price(cost), true) : `<span class="num">${STORY.expense(cost)}</span>`}
        </footer>${short ? `<p class="dream-short">${STORY.cost(cost - s.gold)}</p>` : ""}`
      }</article>`;
  }).join("");
  return `<h3 class="section-title">${STORY.title}</h3><p class="muted">${STORY.lead}</p>${renderWorks(s)}<div class="dreams">${cards}</div>`;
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
