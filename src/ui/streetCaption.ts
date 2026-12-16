import { region } from "../i18n/locale.ts";
import type { StreetView } from "../mobility/visit.ts";
import { VIEW } from "../i18n/islandView.ts";
import { STREETS as S } from "../i18n/streets.ts";
import { icon } from "./icons.ts";

export function streetCaption(v: StreetView, title: string, paused: boolean) {
  const button = (cmd:string, label:string, art:Parameters<typeof icon>[0], tab=false) =>
    `<button data-action="visit-control" data-id="${cmd}" title="${label}" aria-label="${label}"
      ${tab ? 'aria-pressed="'+(v.mode===cmd)+'"' : ""}>${icon(art)}${tab ? "<span>"+label+"</span>" : ""}</button>`;
  const stat = (n:number,label:string) => `<span><b>${n.toLocaleString(region)}</b> ${label}</span>`;
  const stops = v.stops.map(b =>
    `<button data-action="visit-control" data-id="place-${b.id}" aria-pressed="${v.selected===b.id}"
      aria-label="${v.selected===b.id ? S.focus : S.find(b.place)} · ${b.caption}" class="${b.current ? "current" : ""}">
      <img alt="" src="/sprites/${b.sprite}.webp"><span>${b.place}</span><small>${b.caption}</small></button>`).join("");
  return `<div class="street-film">
    <div class="street-head">
      <div class="street-brand">${icon("road")}<strong>${S.title}</strong><time>${v.time}</time></div>
      <div class="street-metrics">${stat(v.walkers,S.walking)}${stat(v.moving,S.rolling)}${stat(v.waiting,S.waiting)}${stat(v.detours,S.detours)}</div>
      ${button("exit",VIEW.exit,"close")}
    </div>
    <div class="street-log">
      <div class="street-person">
        <small>${v.mode==="person" ? S.trip : S.freight}</small>
        <strong>${title}</strong><span>${v.subtitle}</span>
      </div>
      ${stops ? '<div class="street-stops">'+stops+'</div>' : ""}
      <div class="street-controls">
        ${button("person",S.person,"people",true)}${button("cart",S.cart,"handcart",true)}
        ${button("pause",paused ? VIEW.resume : VIEW.paused,paused ? "play" : "pause")}
        ${button("next",S.next,"skip")}${button("stay",VIEW.stay,"pin")}
      </div>
    </div>
  </div>`;
}
