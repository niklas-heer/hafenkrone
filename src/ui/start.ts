import {TOWN} from "../i18n/town.ts";
import {MODES, POLICIES} from "../engine/economyMode.ts";
import type { SaveEntry } from "../account/saves.ts";
import { neighbors, residentHome } from "../engine/neighbors.ts";
import { portrait } from "./neighbors.ts";
import { gardenCoverage } from "../engine/gardens.ts";
import type { GameState } from "../engine/types.ts";
import { islandDateTimeLabel } from "../i18n/calendar.ts";
import { START as T, gameIsland, saveDate } from "../i18n/start.ts";
import { NUDGES as N } from "../i18n/nudges.ts";
import { PEOPLE } from "../i18n/neighbors.ts";
import { TITLES } from "../i18n/story.ts";
import type { Nudge, NudgeAction } from "./advice.ts";
import { actionAttrs, buildingVisual, escapeHtml, formatAdvice } from "./format.ts";
import { nextAim } from "./story.ts";
import { PATH_ICONS, pathTitle } from "./charterPathCard.ts";
import { icon, type IconName } from "./icons.ts";

export function isFreshGame(state: GameState, towns: number): boolean {
  return state.tick === 0 && state.buildings.length <= 5 && towns === 1;
}

export type SavePrompt =
  | { action: "remove"; entry: SaveEntry }
  | { action: "load" | "restartCopy"; entry: SaveEntry }
  | { action: "restart" }
  | { action: "begin"; seed: number; mode?: import("../engine/economyMode.ts").Mode };

export interface LibraryView {
  entries: SaveEntry[];
  name?: string;
  guide?: boolean;
  prompt?: SavePrompt;
  busy?: boolean;
  error?: string;
  message?: string;
}

function button(id: string, label: string, glyph: IconName, primary = false, slot = "") {
  return `<button class="btn ${primary ? "btn-teal" : "btn-ghost"}" data-action="title" data-id="${id}"${slot ? ` data-slot="${escapeHtml(slot)}"` : ""}>${icon(glyph)}${label}</button>`;
}

function entryTitle(e: SaveEntry) {
  return `<strong>${e.backup ? T.backup : escapeHtml(e.name)}</strong>
    <small>${saveDate.format(e.savedAt)} · ${T.summary(e.towns, e.population)}</small>
    <span>${gameIsland(e.seed)} · ${islandDateTimeLabel(e.tick)}</span>`;
}

export function renderLibrary(state: GameState, view: LibraryView, newGame: boolean): string {
  const { prompt: p, entries } = view;
  const notice = view.busy ? T.busy : view.error || view.message;
  const status = notice ? `<div class="save-notice" role="${view.error ? "alert" : "status"}">${notice}</div>` : "";
  if (view.busy && !p && view.entries.length === 0) return status;
  if (p) {
    const explanation =
      p.action === "load"
        ? p.entry.backup
          ? T.confirmBackup
          : T.confirmLoad
        : p.action === "restartCopy"
          ? T.confirmCopy
          : p.action === "restart"
            ? T.confirmRestart
            : p.action === "remove"
              ? T.confirmDelete
              : T.confirmNew;
    return `<section class="save-question"><div class="save-card">${"entry" in p ? entryTitle(p.entry) : `<strong>${gameIsland(p.action === "begin" ? p.seed : state.seed)}</strong>`}</div>
      ${p.action==="begin"?`<fieldset class="economy-choices"><legend>${TOWN.choose}</legend>${MODES.map(m=>{
        const {gold,wood,tools}=POLICIES[m];
        return `<label><input type="radio" name="economy-mode" value="${m}" ${m===(p.mode??state.mode??"classic")?"checked":""}><span><strong>${TOWN.modes[m]}</strong><small>${TOWN.start(gold,wood,tools)}</small>${TOWN.describe[m]}</span></label>`;
      }).join("")}</fieldset>`:""}
      <p>${explanation}</p>${p.action === "remove" ? "" : `<p>${T.keep}</p>`}
      ${p.action === "begin" || p.action === "restartCopy" || p.action === "restart" ? `<label class="save-guide"><input type="checkbox" id="start-guide" ${view.guide ? "checked" : ""}>${T.withGuide}</label>` : ""}
      ${status}</section>`;
  }
  if (newGame)
    return `<div class="new-game"><h3>${T.choose}</h3>
    ${(["large", "small"] as const).map((id) => `<button data-action="title" data-id="${id}" class="save-card">${icon(id === "large" ? "island" : "anchor")}<strong>${T[id]}</strong><span>${id === "large" ? T.largeText : T.smallText}</span></button>`).join("")}
    ${button("saves", T.saves, "save")}</div>`;
  return `<section class="save-library">
    <div class="save-current"><strong>${T.current} · ${gameIsland(state.seed)}</strong>
    <label for="save-name">${T.name}</label>
    <div class="save-fields"><input id="save-name" type="text" autocomplete="off" maxlength="32" value="${escapeHtml(view.name ?? "")}">${button("copy", T.copy, "save", true)}</div>
    <small>${T.local}</small></div>${status}
    <div class="save-actions">${button("restart", T.restart, "rotateLeft")}${button("new", T.newGame, "island")}</div>
    <h3>${T.copies}</h3>${!entries.length && !notice ? `<p>${T.empty}</p>` : ""}
    ${entries
      .map(
        (e) => `<article class="save-card${e.backup ? " safety" : ""}">${entryTitle(e)}
      <div class="save-actions">${button("load", T.load, "play", true, e.id)}${e.backup ? "" : button("restartCopy", T.restartCopy, "rotateLeft", false, e.id)}${button("remove", T.remove, "trash", false, e.id)}</div></article>`,
      )
      .join("")}
    </section>`;
}

export function renderSaveActions(p: SavePrompt) {
  const label = p.action === "restartCopy" ? T.restart : T[p.action];
  return `<div class="save-actions">${button("cancel", T.cancel, "close")}${button("confirm", label, p.action === "remove" ? "trash" : "check", true)}</div>`;
}

const lessons = ["woodcutter", "fishery", "house", "rose_garden"] as const;
export function tutorialStep(state: GameState) {
  for (const [index, type] of lessons.entries()) {
    if (type === "rose_garden") {
      const covered = gardenCoverage(state);
      if (state.buildings.some((b) => b.type === "house" && b.buildProgress >= 100 && covered(b).bonus > 0))
        return null;
      return { type, index };
    }
    const sites = state.buildings.filter((b) => b.type === type);
    if (!sites.some((b) => b.buildProgress >= 100 && !b.paused && !b.onFire)) {
      return { type, index, site: sites.find((b) => !b.paused && !b.onFire) ?? sites[0] };
    }
  }
  return null;
}

// An older island can finish the lessons long after Jette has moved or written.
export function firstLetter(state: GameState) {
  const jette = neighbors(state)[0];
  if (!jette?.home || jette.path !== undefined) return null;
  const home = state.buildings.find((b) => b.id === jette.home);
  if (!home || home.onFire || !residentHome(home)) return null;
  return gardenCoverage(state)(home).kinds.includes("rose_garden") ? T.firstLetter : T.meetPostwoman;
}

export function renderTutorial(state: GameState, waitButton = ""): string {
  const step = tutorialStep(state);
  const letter = !step && firstLetter(state);
  const title = step ? T.lessons[step.type][0] : T.finish;
  const site = step?.site;
  const stopped = site?.paused || site?.onFire;
  const action = !step
    ? (letter ? button("meet", T.helpJette, "book", true) : "") + button("tour", T.tour, "compass", !letter)
    : !site
      ? button("lesson", T.suggest, "island", true)
      : stopped
        ? button("lesson", T.inspect, "island", true)
        : state.speed === 0
          ? button("lesson", T.resume, "play", true)
          : `<progress max="100" value="${Math.floor(site.buildProgress)}" aria-label="${T.building}"></progress>${waitButton}`;
  return `<section class="lesson panel">
    <div class="lesson-top">${letter ? portrait(0) : buildingVisual(step?.type ?? "kontor", "lesson-art")}<div><small>${T.lesson((step?.index ?? 3) + 1)}</small><strong>${title}</strong></div>
    <button class="icon-btn" data-action="title" data-id="skip" title="${T.skip}" aria-label="${T.skip}">${icon("close")}</button></div>
    <p>${site && !stopped ? T.building : step ? T.lessons[step.type][1] : letter || T.outcome}</p>
    <div class="lesson-actions">${action}${!step ? button("skip", T.play, "check") : ""}</div></section>`;
}

const nudgeIcons = {
  resume: "compass",
  post: "book",
  meet: "people",
  market: "market",
  stall: "market",
  dream: "crown",
  ...PATH_ICONS,
  garden: "garden",
  council: "people",
  walk: "chart",
} as const satisfies Record<Nudge["code"], IconName>;

function nudgeText(state: GameState, nudge: Nudge): readonly string[] {
  const first = (person: number) => PEOPLE.people[person]!.name.split(" ")[0]!;
  switch (nudge.code) {
    case "resume": {
      if (nudge.step) return [N.resume, pathTitle(state, nudge.step)];
      const focus = nudge.action.kind === "modal" && nudge.action.tab === "goals" ? state.story?.focus : undefined;
      return [N.resume, focus ? `${TITLES[focus][0]}: ${nextAim(state, focus)}` : formatAdvice(nudge.advice)];
    }
    case "post":
      return N.post(first(nudge.person));
    case "meet": {
      const [title, intro] = N.meet(first(nudge.person));
      return [title!, nudge.key === "meet" ? intro! : N.meetNext[nudge.person] ?? intro!];
    }
    case "market":
      return N.market[nudge.book ? "book" : "watch"];
    default:
      return N[nudge.code];
  }
}

function nudgeAttrs(action: NudgeAction) {
  if (action.kind !== "open") return `${actionAttrs(action)} data-guided="1"`;
  return `data-action="open-modal" data-modal="${action.modal}"${"person" in action ? ` data-person="${action.person}"` : ""}`;
}

/** The whole card is one tap target. It reuses the HUD's normal actions and only adds `data-nudge`. */
export function renderNudge(state: GameState, nudge: Nudge | null): string {
  if (!nudge) return "";
  const [title, text] = nudgeText(state, nudge);
  return `<section class="nudge nudge-${nudge.code} panel" aria-label="${N.label}">
    <button class="nudge-go" ${nudgeAttrs(nudge.action)} data-nudge="${nudge.key}">${icon(nudgeIcons[nudge.code])}<span><strong>${escapeHtml(title!)}</strong><small>${escapeHtml(text!)}</small></span></button>
    <button class="nudge-close" data-action="nudge-close" title="${N.dismiss}" aria-label="${N.dismiss}">${icon("close")}</button></section>`;
}
