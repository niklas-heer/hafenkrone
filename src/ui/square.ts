import { marketOffer, hasSquare, MARKET_LOT } from "../engine/market.ts";
import { STALLS } from "../engine/story.ts";
import type { GameState } from "../engine/types.ts";
import { SQUARE as L } from "../i18n/square.ts";
import { islandDateTimeLabel } from "../i18n/calendar.ts";
import { DE } from "../i18n/de.ts";
import { goodIcon } from "./format.ts";

export function renderMarket(s: GameState) {
  const open = hasSquare(s);
  const last = s.story?.marketDay;
  const current = s.story?.stall;
  if (!open && !current && !last) return `<p class="muted">${L.empty}</p>`;
  const buttons = STALLS.map((id) => {
    const { good, income } = marketOffer(s, id);
    return `<button data-action="stall" data-id="${id}" class="btn ${current === id ? "btn-teal" : "btn-ghost"}" aria-pressed="${current === id}" ${!open ? "disabled" : ""}>${goodIcon(good)}<span>${id === "harvest" ? L.season + " · " : ""}${MARKET_LOT} ${DE.goods[good]} · ${income} ${DE.ui.gold}</span></button>`;
  }).join("");
  return `<section class="town-stall"><strong>${L.title}</strong><p>${open ? L.terms : L.empty}</p>
 <small>${L.next} · ${islandDateTimeLabel(marketOffer(s, "bread").tick)}</small>
 <div>${buttons}${current ? `<button class="btn btn-ghost" data-action="stall" data-id="stop">${L.stop}</button>` : ""}</div>
 ${last ? `<small>${last.income ? L.receipt(DE.goods[last.good], last.income) : L.missed}</small>` : ""}</section>`;
}
