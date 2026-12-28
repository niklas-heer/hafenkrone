import {
  type Expedition,
  exhibitionOffers,
  currentStage,
  GUILDS,
  metricValue,
  PROVINCES,
  ready,
  sailingGifts,
  commissionTheme,
  stagePlan,
} from "../engine/campaign.ts";
import { CAMPAIGN_BASE, chartSeed, missionIndex, STAGES } from "../engine/destinations.ts";
import { frontierSettings } from "../engine/frontiers.ts";
import type { GameState } from "../engine/types.ts";
import { C } from "../i18n/campaign.ts";
import { DE, formatNumber } from "../i18n/de.ts";
import { FRONTIER_SHAPES } from "../i18n/frontier.ts";
import { renderIslandChart } from "./atlasChart.ts";
import { coinIcon, goodIcon, meter } from "./format.ts";
import { icon } from "./icons.ts";

export interface CampaignView {
  id: number;
  browse: boolean;
  confirm: boolean;
  gift?: number | null;
  saved: number | null;
  seals: readonly number[];
}

function action(op: string, label: string, main = false, disabled = false) {
  return `<button class="btn ${main ? "btn-teal" : "btn-ghost"}" data-action="campaign" data-id="${op}" ${disabled ? "disabled" : ""}>${label}</button>`;
}

function objectives(
  id: number,
  step: number,
  town?: GameState,
  charter: Expedition["charter"] = town?.expedition?.charter ?? null,
  regional = !town || !!town.mode,
) {
  const { goals, cargo, gold } = stagePlan(id, step, charter, regional);
  const items = goals
    .map(([key, n]) => {
      const have = town ? metricValue(town, key) : 0;
      return `<li class="${town && have >= n ? "met" : ""}"><span>${town && have >= n ? icon("check") : ""}${C.goals[key]}</span><b>${town ? formatNumber(have) + " / " : ""}${formatNumber(n)}</b></li>`;
    })
    .join("");
  return `<ul class="journey-list">${items}</ul><div class="journey-need">${cargo
    .map(([good, n], i) => {
      const paid = town?.expedition?.paid[i] ?? 0;
      return `<div>${goodIcon(good)} ${DE.goods[good]} <b>${town ? paid + " / " : ""}${n}</b>${town ? meter(paid / n) + "<small>" + C.stock(town.goods[good]) + "</small>" : ""}</div>`;
    })
    .join(
      "",
    )}<div>${coinIcon()} ${DE.ui.gold} <b>${formatNumber(gold)}</b>${town ? meter(town.gold / gold) + "<small>" + C.treasury(town.gold) + "</small>" : ""}</div></div>`;
}

function missionHeader(id: number,regional=true) {
  const theme=regional && commissionTheme(id);
  const [a, b] = PROVINCES[id % 10]!;
  return `<header class="journey-title"><span>${C.island(id)} · ${C.guild(id)}</span><h3>${C.name(id)}</h3><span>${C.bonus(a, b)}</span></header>${theme?`<p><b>${C.themes[theme]}</b></p><p>${C.supplyChoice}</p>`:""}`;
}

export function renderCampaign(s: GameState, view: CampaignView) {
  const { id, saved, seals } = view;
  const n = Math.floor(id / 10);
  const current = missionIndex(s.seed);
  if (view.confirm) {
    const gifts = sailingGifts(seals);
    return `<section class="confirm-box">${missionHeader(id)}
      ${saved !== null ? "<p>" + C.replace(C.name(saved) + " · " + C.guild(saved)) + "</p>" : ""}
      <p>${C.safe}</p>
      ${
        gifts.length
          ? `<fieldset class="journey-gifts"><legend>${C.gift}</legend><p>${C.giftHint}</p>
      <div class="journey-row">${gifts.map(({ guild, good, amount }) => `<button class="btn ${view.gift === guild ? "btn-teal" : "btn-ghost"}" aria-pressed="${view.gift === guild}" data-action="campaign" data-id="gift-${guild}">${view.gift === guild ? icon("check") : ""}${goodIcon(good)} +${amount} ${DE.goods[good]}</button>`).join("")}</div></fieldset>`
          : `<p>${C.firstGift}</p>`
      }
      <div class="journey-row">${action("back", C.back)}${action("start", C.start, true)}</div></section>`;
  }
  if (!view.browse && current !== null && s.expedition) {
    const e = s.expedition,
      stage = currentStage(s);
    const needBread = stage?.cargo.some(([good,n], i) => good === "bread" && e.paid[i]! < n && s.goods.bread < 12);
    const needsCitizens = stage?.goals.some(([key,n]) => key === "citizens" && metricValue(s,key) < n);
    const tip = needBread && s.buildings.some(b => (b.type === "tavern" || b.type === "guildhall") && b.buildProgress >= 100 && !b.paused && !b.onFire)
      ? C.inn : needsCitizens ? C.citizensHint : C.supply;
    return `<div class="journey"><div class="journey-row">${action("browse", icon("compass") + C.overview)}<b>${C.seals(seals.length)}</b></div>
      ${missionHeader(current,!!s.mode)}
      <div class="journey-track">${C.stages.map((label, i) => `<span class="${i < e.stage ? "built" : i === e.stage ? "building" : ""}">${i < e.stage ? icon("check") : i + 1} ${label}</span>`).join("")}</div>
      ${
        stage
          ? `<div class="journey-panels"><section><h3>${C.stages[e.stage]}</h3>
        ${objectives(current, e.stage, s)}
        <div class="journey-row">${action("deliver", C.give, false, !stage.cargo.some(([good, need], i) => s.goods[good] > 0 && e.paid[i]! < need))}
        ${action("auto", (e.automatic ? icon("check") : "") + C.auto, e.automatic)}</div>
        <div class="journey-explain"><p><b>${C.give}</b> · ${C.giveHint}</p><p><b>${C.auto}</b> · ${C.reserve}</p></div>
        ${stage.cargo.some(([,n],i) => e.paid[i]! < n) ? `<p>${C.directHint}</p>
        <div class="journey-row">${exhibitionOffers(s).map(o => action(o.id, goodIcon(o.good) + C.direct(o.good, o.amount, o.price), false, s.gold < o.price)).join("")}</div>` : ""}
        ${
          e.stage === 1
            ? `<p>${C.choose}</p><div class="journey-row">${action("work", C.work, e.charter === "work")}${action("sail", C.sail, e.charter === "sail")}</div>
          <p><b>${C.work}</b> · ${C.workNote}</p><p><b>${C.sail}</b> · ${C.sailNote}</p>`
            : ""
        }
        ${action("finish", icon("flag") + C.finish, true, !ready(s, stage))}
        </section><section>
        <p class="journey-letter">${C.letter(current)}</p><p>${C.local(current)}</p>
        ${e.stage > 1 ? "<b>" + (e.charter === "work" ? C.work : C.sail) + "</b><p>" + (e.charter === "work" ? C.workNote : C.sailNote) + "</p>" : ""}
        <p>${C.reward}</p><p>${tip}</p>
        ${e.stage > 0 ? action("view", icon("island") + C.visit) : ""}
        <button class="btn btn-ghost" data-action="open-modal" data-modal="shipping">${icon("ship")}${C.fleet}</button>
        <button class="btn btn-ghost" data-action="open-modal" data-modal="economy">${icon("warehouse")}${C.help}</button>
        </section></div>
        ${
          e.stage < 4
            ? `<details><summary>${C.upcoming}</summary>${C.stages
                .slice(e.stage + 1)
                .map((label, i) => `<h3>${label}</h3>${objectives(current, e.stage + 1 + i, undefined, e.charter,!!s.mode)}`)
                .join("")}</details>`
            : ""
        }`
          : `<section class="journey-win">${icon("star")}<h3>${C.opening}</h3><p>${seals.length === 100 ? C.finale : C.victory}</p>${action("view", C.visit, true)}</section>`
      }
      </div>`;
  }
  const seed = chartSeed(id),
    map = frontierSettings(seed)!;
  const resume = saved !== null ? action("resume", icon("ship") + C.resume + " · " + C.name(saved), true) : "";
  return `<div class="journey">
    <div class="journey-row"><b>${C.seals(seals.length)}</b>${resume}</div>${seals.length || saved !== null ? "" : `<p class="journey-newcomer">${icon("flag")}<span>${C.newcomer}</span></p>`}<p>${C.intro}</p>
    <div class="journey-row journey-pager">${action("prev", icon("chevronLeft") + C.previous)}
      <strong>${goodIcon(GUILDS[n]!)} ${C.guild(id)} · ${n + 1}/10</strong>${action("next", C.next + icon("chevronRight"))}</div>
    <div class="journey-map">
      <div class="journey-ports">${Array.from({ length: 10 }, (_, i) => {
        const k = n * 10 + i;
        return `<button class="btn ${id === k ? "btn-teal" : "btn-ghost"}" data-action="campaign" data-id="port-${k}" aria-pressed="${id === k}">${seals.includes(k) ? icon("star") : saved === k ? icon("ship") : k + 1} ${C.name(k)}</button>`;
      }).join("")}</div>
      <section>${missionHeader(id)}
        ${id === saved ? "" : action("begin", C.takeOff, true)}
        ${renderIslandChart(seed, { lit: seals.includes(id), locked: false, current: saved === id, alt: C.name(id) })}
        <b>${FRONTIER_SHAPES[map.shape].name} · ${C.size(map.size)}</b>
        <p>${C.local(id)}</p>

      </section>
      <section class="journey-brief">
        <p class="journey-letter">${C.letter(id)}</p><h3>${C.stages[0]}</h3>
        ${objectives(id, 0)}<h3>${C.stages[4]}</h3>${objectives(id, 4)}
      </section>
    </div></div>`;
}

export function campaignLink(s: GameState) {
  const e = s.expedition;
  if (!e) return "";
  const id = s.seed - CAMPAIGN_BASE;
  return `<button class="btn btn-teal journey-link" data-action="open-modal" data-modal="campaign">${icon("flag")}<span>${C.name(id)} · ${e.stage === STAGES ? C.completed : C.stage(e.stage)}${ready(s) ? " ✓" : ""}</span></button>`;
}
