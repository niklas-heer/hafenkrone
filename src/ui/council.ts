import type { GameState } from "../engine/types.ts";
import { THREADS, bonuses, pendingCount, type Thread, type Choice } from "../engine/neighborhood.ts";
import { NEIGHBORHOOD as N, neighborhoodView, bonusLines } from "../i18n/neighborhood.ts";
import { VIEW } from "../i18n/islandView.ts";
import { islandDateTimeLabel } from "../i18n/calendar.ts";
import { icon } from "./icons.ts";
import { meter } from "./format.ts";

export interface CouncilSelection {
  thread: Thread;
  choice: Choice | null;
}

function portrait(thread: Thread) {
  return `<i class="council-face face-${thread}" aria-hidden="true"></i>`;
}

export function renderTownLinks(state: GameState) {
  const count = pendingCount(state);
  return `<div class="town-links bar">
 <button data-action="open-modal" data-modal="council" aria-label="${N.title} · ${count ? N.pending(count) : N.nonePending}">
 <span class="council-faces">${THREADS.map(portrait).join("")}</span>${N.title}${count ? `<b>${count}</b>` : ""}</button>
 <button data-action="open-modal" data-modal="chart" aria-keyshortcuts="m">${icon("chart")}${VIEW.title}</button></div>`;
}

export function renderCouncil(state: GameState, selection: CouncilSelection) {
  const book = neighborhoodView(state);
  const item = book.threads.find((t) => t.thread === selection.thread)!;
  const pick = selection.choice === null ? null : item.options[selection.choice];
  const project =
    item.unlocked && !item.done
      ? `<div class="council-project">${icon("anchor")}${VIEW.landmarkStep(VIEW.landmarks[item.thread], item.completed + 1)}</div>`
      : "";
  const head = `<div class="council-story"><div>${portrait(item.thread)}</div>
 <div><small>${item.name} · ${item.role} · ${item.chapterLabel}</small><h3>${item.chapterTitle}</h3>
 <p>${item.story}</p>${project}</div></div>`;
  if (pick?.canChoose)
    return `<section class="council-confirm">
 ${portrait(item.thread)}<small>${item.name} · ${item.chapterTitle}</small>
 <h3>${pick.label}</h3><p>${pick.text}</p>
 <strong>${pick.effect}</strong><b>${N.cost} · ${pick.cost}</b>
 ${project}<p>${VIEW.choice}</p><div class="council-buttons">
 <button class="btn btn-ghost" data-action="council-back">${VIEW.back}</button>
 <button class="btn btn-teal" data-action="council-accept">${icon("check")}${VIEW.accept}</button></div></section>`;
  const tabs = book.threads
    .map(
      (t) => `<button data-action="neighbor" data-id="${t.thread}" aria-pressed="${t === item}">
 ${portrait(t.thread)}<span><b>${t.name}</b><small>${t.role}</small></span>
 ${t.done ? icon("check") : t.unlocked ? `<i aria-label="${VIEW.ready}" class="council-dot"></i>` : ""}</button>`,
    )
    .join("");
  const focus = item.completed
    ? `<button class="btn btn-sm" data-action="council-view">${icon("eye")}${VIEW.landmarks[item.thread]} · ${VIEW.view}</button>`
    : "";
  const actions = item.done
    ? ""
    : !item.unlocked
      ? `<div class="council-goal"><b>${VIEW.locked} · ${item.hint}</b> <span>${item.progress}</span>${meter(item.current / Math.max(1, item.required), "meter-brass")}</div>`
      : `<div class="council-options">${item.options
          .map(
            (o) => `<article><h4>${o.label}</h4>
 <p>${o.text}</p><strong>${o.effect}</strong>
 ${o.blocked ? `<small>${o.blocked}</small>` : ""}<button data-action="council-pick" data-id="${o.option}" class="btn btn-teal" ${o.canChoose ? "" : "disabled"}>${N.choose} · ${o.cost}</button></article>`,
          )
          .join("")}</div>`;
  const history = book.history.length
    ? `<details class="council-history">
 <summary>${VIEW.chronicle} · ${book.history.length} / ${book.landmark.max}</summary>
 <p>${bonusLines(bonuses(state)).join(" · ")}</p>
 ${book.history
   .slice()
   .reverse()
   .map(
     (h) =>
       `<div>${portrait(h.thread)}<span><small>${islandDateTimeLabel(h.tick)} · ${h.name}</small><b>${h.choice}</b>${h.effect}</span></div>`,
   )
   .join("")}
 </details>`
    : "";
  return `<nav class="council-tabs">${tabs}</nav>${head}${actions}<div class="council-bottom">${focus}${history}</div>`;
}
