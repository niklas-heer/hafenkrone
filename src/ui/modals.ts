import { languagePicker } from "./language.ts";
import { NEWS } from "../i18n/releases.ts";
import { newsLink, newsBody } from "./releases.ts";
import { recordingLink } from "./recording.ts";
/** Modal dialogs: trade, Hafenbuch, warehouse planner, menu and the lighthouse celebration. */
import { TOWN } from "../i18n/town.ts";
import { SHIP } from "../i18n/shipping.ts";
import { shippingUnlocked } from "../engine/shipping.ts";
import { renderShipping } from "./shipping.ts";
import { VIEW } from "../i18n/islandView.ts";
import { renderCouncil, type CouncilSelection } from "./council.ts";
import { renderIslandView, type ViewPoint } from "./islandView.ts";
import { renderCampaign, type CampaignView } from "./campaign.ts";
import { C } from "../i18n/campaign.ts";
import { CAL, islandDateTimeLabel } from "../i18n/calendar.ts";
import { ACCOUNT } from "../i18n/account.ts";
import { TICK_MS } from "../engine/buildings.ts";
import { HARBOR_STAGE_COUNT, getHarborStage, harborGoals, harborOrder, traderCountdown } from "../engine/harbor.ts";
import type { GameState, TaxLevel } from "../engine/types.ts";
import { DE, formatAge, formatClock, formatNotice, formatNumber, formatSigned } from "../i18n/de.ts";
import { TRADE_STEP, tradeRows, type TradeRow } from "./advice.ts";
import { renderLargerTrades, renderNeeds, renderTradeAmount, renderTradeRules, type Traded } from "./trade.ts";
import { renderCalendar } from "./calendar.ts";
import { renderMixer } from "./audio.ts";
import { AUDIO } from "../i18n/audio.ts";
import { orderReserve } from "../engine/harbor.ts";
import type { Ambition } from "../engine/story.ts";
import { STORY } from "../i18n/story.ts";
import { PEOPLE } from "../i18n/neighbors.ts";
import { renderNeighbors } from "./neighbors.ts";
import { lessons, renderDreams, renderMemories } from "./story.ts";
import { renderEconomy } from "./economy.ts";
import { coinIcon, escapeHtml, goodIcon, meter, noticeIconName, rewardChips } from "./format.ts";
import { icon, type IconName } from "./icons.ts";
import type { Economy } from "./panels.ts";

import type { FrontierSettings } from "../engine/frontiers.ts";
import { FRONTIER_DE } from "../i18n/frontier.ts";

import { START } from "../i18n/start.ts";
export type ModalKind = "releases" | "neighbors" | "title" | "newgame" | "saves" | "chart" | "council" | "shipping" | "campaign" | "audio" | "calendar" | "frontier" | "discoveries" | "trader" | "menu" | "harbor" | "economy" | "celebration" | "atlas" | "account" | null;
export type BookTab = "goals" | "treasury" | "chronicle";

import { PLAY } from "../i18n/playtest.ts";
import { performanceModes, type PerformanceMode } from "./performanceOverlay.ts";

export interface ModalUiState {
  trial?: boolean;
  unreadReleases?: number;
  council?: CouncilSelection;
  point?: ViewPoint;
  streets?: boolean;
  campaign?: CampaignView;
  freeSeed?: number;
  person?: number;
  walking?: number[];
  dream?: Ambition;
  flowGood?: import("../engine/types.ts").GoodType;
  bookTab: BookTab;
  tradeAmount?: number;
  traded?: Traded;
  tradeRules?: boolean;
  confirmNewIsland: boolean;
  frontier?: FrontierSettings;
  daylightOnly?: boolean;
  performanceMode?: PerformanceMode;
}

export function shell(id: string, iconName: IconName, title: string, body: string, footer = "", cls = ""): string {
  return `
    <div class="modal-backdrop" data-action="close-modal-bg">
      <div class="modal ${cls}" role="dialog" aria-modal="true" aria-labelledby="modal-title-${id}">
        <header class="modal-head">
          <span class="modal-emblem">${icon(iconName)}</span>
          <h2 id="modal-title-${id}">${escapeHtml(title)}</h2>
          <button class="icon-btn icon-btn-light" data-action="open-modal" data-modal="" title="${DE.ui.close}" aria-label="${DE.ui.close}">${icon("close")}</button>
        </header>
        <div class="modal-body" data-scroll-key="modal-${id}">${body}</div>
        <footer class="modal-foot">${footer}<span class="modal-paused">${icon("pause")}${DE.trade.pausedNote}</span></footer>
      </div>
    </div>`;
}

// --- Trade ---------------------------------------------------------------------

function tradeButton(row: TradeRow, dir: "buy" | "sell"): string {
  const q = dir === "buy" ? row.buy : row.sell;
  // A blocked trade that would move nothing shows the plain verb instead of "0 · 0".
  const label =
    q.qty <= 0
      ? dir === "buy"
        ? DE.trade.buyPlain
        : DE.trade.sellPlain
      : dir === "buy"
        ? DE.trade.buy(q.qty, formatNumber(q.amount))
        : DE.trade.sell(q.qty, formatNumber(q.amount));
  const reason = q.reason ? DE.trade.reasons[q.reason] : "";
  return `<button class="btn btn-sm ${dir === "buy" ? "" : "btn-ghost"}" data-action="trade" data-dir="${dir}" data-good="${row.good}" ${q.ok ? "" : "disabled"} title="${escapeHtml(reason)}">
    ${coinIcon()}<span>${escapeHtml(label)}</span>
  </button>`;
}

function renderOrder(state: GameState): string {
  const order = harborOrder(state);
  const docked = state.trader.phase === "docked";
  const have = state.goods[order.good];
  const enough = have >= order.amount;
  const goodName = DE.goods[order.good];
  let status: string;
  let canDeliver = false;
  if (docked && order.fulfilled) {
    status = `<span class="tone-good">${icon("check")}${DE.trade.orderFulfilled}</span>`;
  } else if (!enough) {
    status = `<span class="tone-warn">${DE.trade.orderNeedMore(order.amount - have, goodName)}</span>`;
  } else if (!docked) {
    status = `<span class="muted">${DE.trade.orderWaitDock}</span>`;
  } else {
    canDeliver = true;
    status = "";
  }
  return `
    <section class="order-card ${docked && order.fulfilled ? "is-done" : ""}">
      <div class="order-main">
        <span class="order-good">${goodIcon(order.good, "res-lg")}</span>
        <div class="order-text">
          <span class="eyebrow">${DE.trade.orderTitle}</span>
          <strong>${escapeHtml(DE.trade.orderText(order.amount, goodName, formatNumber(order.gold)))}</strong>
          <span class="order-have">${meter(Math.min(1, have / Math.max(1, order.amount)), enough ? "meter-good" : "meter-brass")}<span class="num small">${Math.min(have, order.amount)} / ${order.amount}</span></span>
          ${status ? `<span class="small">${status}</span>` : ""}
          ${!order.fulfilled && have < order.amount + orderReserve(state, order.good) ? `<span class="small">${DE.advice.skip_order(goodName)}</span>` : ""}
        </div>
      </div>
      <button class="btn btn-teal" data-action="fulfill-order" ${canDeliver ? "" : "disabled"}>${icon("ship")}<span>${DE.trade.orderDeliver}</span></button>
    </section>`;
}

function renderTrader(state: GameState, amount = TRADE_STEP, rulesOpen = false, traded: Traded = {}): string {
  const phase = state.trader.phase;
  const docked = phase === "docked";
  const time = formatClock(traderCountdown(state));
  const countdown = docked
    ? DE.trade.departsIn(time)
    : phase === "departing"
      ? `${DE.trade.leavingNow} · ${DE.trade.arrivesIn(time)}`
      : DE.trade.arrivesIn(time);

  const all = tradeRows(state, amount, true);
  const more = (row: TradeRow, above: boolean) =>
    docked && traded[row.good]?.above === above ? renderLargerTrades(state, row, traded[row.good]!.dir) : "";
  const rows = all
    .map(
      (row) => `${more(row, true)}
      <tr class="${row.have >= row.cap ? "is-full" : ""}">
        <th scope="row"><span class="good-cell">${goodIcon(row.good)}<span class="good-cell-text">${escapeHtml(DE.goods[row.good])}${
          row.usedBy.length
            ? `<span class="trade-used small">${escapeHtml(DE.trade.usedBy(row.usedBy.map((t) => DE.buildings[t].name).join(", ")))}</span>`
            : ""
        }${renderNeeds(state, row)}</span></span></th>
        <td class="num">${row.have}<span class="muted"> / ${row.cap}</span></td>
        <td class="num">${docked ? row.shipStock : "–"}</td>
        <td><div class="trade-actions">${tradeButton(row, "buy")}${tradeButton(row, "sell")}</div></td>
      </tr>${more(row, false)}`,
    )
    .join("");

  const body = `
    <div class="ship-status ${docked ? "is-docked" : ""}">
      ${icon(docked ? "anchor" : "ship")}
      <div><strong>${escapeHtml(DE.traderPhases[phase])}</strong><span class="muted">${icon("clock", "inline-icon")}${escapeHtml(countdown)}</span></div>
    </div>
    <button class="btn btn-ghost" data-action="open-modal" data-modal="shipping">${icon("ship")}${C.fleet}</button>
    ${renderOrder(state)}
    ${renderTradeRules(state, all, rulesOpen)}
    <h3 class="section-title">${DE.trade.goods}</h3>
    ${renderTradeAmount(amount)}
    ${docked ? "" : `<p class="muted small">${DE.trade.notDocked}</p>`}
    ${all.some((r) => r.usedBy.length > 0) ? `<p class="muted small">${DE.trade.keepForWorkshops}</p>` : ""}
    <div class="table-wrap">
      <table class="trade-table">
        <thead><tr><th scope="col">${DE.trade.colGood}</th><th scope="col">${DE.trade.colYours}</th><th scope="col">${DE.trade.colShip}</th><th scope="col" class="right">${DE.trade.colTrade}</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
  return shell("trader", "ship", DE.trade.title, body);
}

// --- Hafenbuch ------------------------------------------------------------------

function renderGoalsTab(state: GameState, dream?: Ambition): string {
  const stage = getHarborStage(state);
  const goals = harborGoals(state);
  const items = goals
    .map((g, i) => {
      const done = i < stage;
      const current = i === stage;
      const status = done ? DE.goals.done : current ? DE.goals.current : DE.goals.locked;
      return `
      <li class="book-goal ${done ? "is-done" : current ? "is-current" : "is-locked"}">
        <span class="book-goal-num">${done ? icon("check") : i + 1}</span>
        <div class="book-goal-body">
          <div class="book-goal-top"><strong>${escapeHtml(DE.goals.titles[i] ?? "")}</strong><span class="tag">${status}</span></div>
          <p class="small muted">${escapeHtml(DE.goals.descs[i] ?? "")}</p>
          <div class="book-goal-progress">${meter(g.target > 0 ? g.current / g.target : 1, done ? "meter-good" : "meter-brass")}<span class="num small">${DE.goals.progress(g.current, g.target)}</span></div>
          <div class="book-goal-reward"><span class="eyebrow">${done ? DE.goals.rewardReceived : DE.goals.reward}</span>${rewardChips(g.reward)}</div>
        </div>
      </li>`;
    })
    .join("");
  const lit = stage >= HARBOR_STAGE_COUNT;
  return `
    ${lit ? renderDreams(state,dream) + `<button class="btn btn-ghost" data-action="open-modal" data-modal="celebration">${icon("lighthouse")}${STORY.replay}</button>` : `<p class="muted">${DE.book.goalsIntro}</p>`}
    ${lessons(stage)}
    <ol class="book-goals">${items}</ol>
    <div class="lighthouse-row ${lit ? "is-lit" : ""}">${icon("lighthouse")}<span>${lit ? DE.goals.lighthouseLit : DE.book.lighthousePending}</span></div>`;
}

function renderTreasuryTab(state: GameState, econ: Economy): string {
  const levels: TaxLevel[] = ["low", "normal", "high"];
  const taxButtons = levels
    .map(
      (l) => `<button class="tax-opt ${state.taxLevel === l ? "is-active" : ""}" data-action="tax" data-level="${l}" aria-pressed="${state.taxLevel === l}">
        <strong>${DE.taxes[l]}</strong><span class="small">${DE.taxEffects[l]}</span>
      </button>`,
    )
    .join("");
  return `
    <p class="muted">${DE.book.treasuryIntro}</p>
    <div class="ledger">
      <div><span>${DE.book.income}</span><span class="num tone-good">${formatSigned(econ.taxIncomePerCycle)}</span></div>
      ${econ.prosperityPerCycle ? `<div><span>${DE.economy.prosperityTitle}</span><span class="num tone-good">${formatSigned(econ.prosperityPerCycle)}</span></div>` : ""}
      <div><span>${DE.book.upkeep}</span><span class="num tone-bad">${formatSigned(-econ.upkeepPerCycle)}</span></div>
      ${econ.residentShare ? `<div><span>${DE.book.share}</span><span class="num">${formatSigned(-econ.residentShare)}</span></div>` : ""}
      <div class="ledger-total"><span>${DE.book.net}</span><span class="num ${econ.netPerCycle >= 0 ? "tone-good" : "tone-bad"}">${formatSigned(econ.netPerCycle)}</span></div>
    </div>
    <p class="muted small">${state.mode ? TOWN.modes[state.mode]+" · "+TOWN.ledger : DE.book.shareHint}</p>
    <h3 class="section-title">${DE.book.taxRate}</h3>
    <div class="tax-row">${taxButtons}</div>`;
}

function statGrid(state: GameState, econ: Economy): string {
  const s = state.stats;
  const L = DE.book.statLabels;
  const minutes = Math.floor((state.tick * TICK_MS) / 60000);
  const entries: Array<[IconName, string, string]> = [
    ["people", L.population, formatNumber(econ.totalPopulation)],
    ["star", L.peakPopulation, formatNumber(s.peakPopulation)],
    ["house", L.buildings, formatNumber(state.buildings.filter((b) => b.type !== "road").length)],
    ["sparkle", L.upgrades(s.upgradesCompleted), formatNumber(s.upgradesCompleted)],
    ["ship", L.contracts(s.contractsCompleted ?? 0), formatNumber(s.contractsCompleted ?? 0)],
    ["coin", L.trades(s.tradesCompleted), formatNumber(s.tradesCompleted)],
    ["wood", L.deliveries(s.deliveriesCompleted), formatNumber(s.deliveriesCompleted)],
    ["fire", L.fires(s.firesExtinguished), formatNumber(s.firesExtinguished)],
    ["clock", L.playtime, DE.book.playtime(minutes)],
  ];
  return `<div class="stat-grid">${entries
    .map(([ic, label, value]) => `<div class="stat-tile">${icon(ic)}<span class="num strong">${value}</span><span class="small muted">${escapeHtml(label)}</span></div>`)
    .join("")}</div>`;
}

function renderChronicleTab(state: GameState, econ: Economy): string {
  const log = state.notices
    .map((n) => {
      const age = ((state.tick - n.tick) * TICK_MS) / 1000;
      return `<li><button class="log-item notice-${n.severity}" data-action="focus-notice" data-id="${n.id}" ${n.focusPos ? "" : 'aria-disabled="true"'}>
        ${icon(noticeIconName(n.severity))}<span>${escapeHtml(formatNotice(n.code, n.params))}<small class="log-date">${islandDateTimeLabel(n.tick)}</small></span><span class="small muted">${formatAge(age)}</span>
      </button></li>`;
    })
    .join("");
  return `
    <button class="btn btn-ghost" data-action="open-modal" data-modal="neighbors">${icon("people")}${PEOPLE.album}</button>
    ${renderMemories(state)}
    <h3 class="section-title">${DE.book.stats}</h3>
    ${statGrid(state, econ)}
    <h3 class="section-title">${DE.book.log}</h3>
    ${log ? `<ul class="log">${log}</ul>` : `<p class="muted">${DE.book.logEmpty}</p>`}`;
}

function renderBook(state: GameState, econ: Economy, tab: BookTab, dream?: Ambition): string {
  const tabs = (Object.keys(DE.book.tabs) as BookTab[])
    .map(
      (t) => `<button class="tab ${tab === t ? "is-active" : ""}" role="tab" aria-selected="${tab === t}" data-action="book-tab" data-tab="${t}">${DE.book.tabs[t]}</button>`,
    )
    .join("");
  const content =
    tab === "goals" ? renderGoalsTab(state, dream) : tab === "treasury" ? renderTreasuryTab(state, econ) : renderChronicleTab(state, econ);
  return shell("harbor", "book", DE.book.title, `<div class="tabs" role="tablist">${tabs}</div>${content}`);
}

// --- Menu ------------------------------------------------------------------------

function renderMenu(ui: ModalUiState): string {
  const newIsland = `<button class="btn" data-action="open-modal" data-modal="frontier">${icon("island")}<span>${DE.ui.newIsland}</span></button>`;
  if (ui.confirmNewIsland) return shell("new-island", "island", DE.ui.newIsland, `<div class="confirm-box">
         ${ui.frontier ? `<strong>${FRONTIER_DE.destination(ui.frontier)}</strong>` : ""}
         <p>${DE.menu.newIslandQuestion}</p>
         <div class="row">
           <button class="btn btn-ghost" data-action="cancel-new-island">${DE.ui.cancel}</button>
           <button class="btn btn-danger" data-action="confirm-new-island">${icon("island")}<span>${DE.menu.newIslandConfirm}</span></button>
         </div>
       </div>`);
  const guide = DE.menu.guide
    .map(([k, v]) => `<li><strong>${escapeHtml(k)}</strong><span>${escapeHtml(v)}</span></li>`)
    .join("");
  const body = `
    ${newsLink(ui.unreadReleases ?? 0)}
    ${ui.trial ? "" : languagePicker(true)}
    <section class="light-choice" aria-label="${CAL.daylightTitle}">
      <strong>${CAL.daylightTitle}</strong>
      <div>${[true,false].map(fixed => `<button class="btn ${ui.daylightOnly===fixed ? "btn-teal" : "btn-ghost"}" data-action="set-daylight" data-id="${fixed}" aria-pressed="${ui.daylightOnly===fixed}">${ui.daylightOnly===fixed ? icon("check") : ""}${fixed ? CAL.steady : CAL.changing}</button>`).join("")}</div>
      <small>${CAL.cycleHint}</small>
    </section>
    <section class="light-choice performance-choice" aria-label="${DE.menu.performance}">
      <strong>${DE.menu.performance}</strong>
      <div>${performanceModes.map(mode => {
        const selected = (ui.performanceMode ?? "off") === mode;
        return `<button class="btn ${selected ? "btn-teal" : "btn-ghost"}" data-action="performance" data-id="${mode}" aria-pressed="${selected}">${selected ? icon("check") : ""}${DE.menu.modes[mode]}</button>`;
      }).join("")}</div>
      <small>${DE.menu.overlayHint}</small>
    </section>
    <div class="menu-list">
      ${recordingLink()}
      <button class="btn" data-action="title" data-id="home">${icon("anchor")}<span>${START.title}</span></button>
      <button class="btn" data-action="title" data-id="saves">${icon("save")}<span>${START.saves}</span></button>
      <button class="btn" data-action="title" data-id="tutorial">${icon("book")}<span>${START.intro}</span></button>
      <button class="btn" data-action="title" data-id="new">${icon("island")}<span>${START.newGame}</span></button>
      <button class="btn" data-action="open-modal" data-modal="council">${icon("people")}<span>${VIEW.council}</span></button>
      <button class="btn" data-action="open-modal" data-modal="chart">${icon("chart")}<span>${VIEW.title}</span></button>
      <button class="btn" data-action="open-modal" data-modal="atlas" data-tab="maps">${icon("compass")}<span>${ACCOUNT.maps}</span></button>
      ${newIsland}
      <button class="btn btn-teal" data-action="open-modal" data-modal="campaign">${icon("flag")}<span>${C.title}</span></button>
      <button class="btn" data-action="open-modal" data-modal="shipping">${icon("ship")}<span>${C.fleet}</span></button>
      <button class="btn" data-action="open-modal" data-modal="discoveries">${icon("sparkle")}<span>${DE.ui.discoveries}</span></button>
      ${ui.freeSeed === undefined ? "" : `<button class="btn" data-action="sail" data-seed="${ui.freeSeed}">${icon("ship")}<span>${ACCOUNT.resumeExtra}</span></button>`}
      <button class="btn" data-action="open-modal" data-modal="economy">${icon("warehouse")}<span>${DE.menu.economy}</span></button>
      <button class="btn" data-action="open-modal" data-modal="account">${icon("people")}<span>${ui.trial ? PLAY.controls : ACCOUNT.title}</span></button>
      <button class="btn" data-action="open-modal" data-modal="calendar">${icon("clock")}<span>${CAL.title}</span></button>
      <button class="btn" data-action="open-modal" data-modal="audio">${icon("music")}<span>${escapeHtml(AUDIO.title)}</span></button>
      <button class="btn" data-action="save-now">${icon("save")}<span>${DE.ui.saveNow}</span></button>
      <button class="btn" data-action="export-save">${icon("download")}<span>${DE.ui.exportSave}</span></button>
      <button class="btn" data-action="import-save">${icon("upload")}<span>${DE.ui.importSave}</span></button>
    </div>
    <details class="quick-guide"><summary>${DE.ui.guideTitle}</summary>
    <ul class="guide">${guide}</ul></details>`;
  return shell("menu", "menu", DE.menu.title, body);
}

// --- Celebration --------------------------------------------------------------------

function renderCelebration(state: GameState, econ: Economy): string {
  return `
    <div class="modal-backdrop is-celebration" data-action="close-modal-bg">
      <div class="modal modal-celebration" role="dialog" aria-modal="true" aria-labelledby="modal-title-celebration">
        <div class="celebration-art" aria-hidden="true">
          <span class="beam beam-l"></span><span class="beam beam-r"></span>
          ${icon("lighthouse", "celebration-lighthouse")}
          <span class="spark s1">${icon("sparkle")}</span><span class="spark s2">${icon("sparkle")}</span><span class="spark s3">${icon("sparkle")}</span>
        </div>
        <div class="modal-body celebration-body">
          <h2 id="modal-title-celebration">${DE.celebration.title}</h2>
          <p class="lead">${DE.celebration.lead}</p>
          <h3 class="section-title">${DE.celebration.statsTitle}</h3>
          ${statGrid(state, econ)}
          <p class="muted small">${DE.celebration.sandboxNote}</p>
          <button class="btn" data-action="open-modal" data-modal="atlas" data-tab="maps">${icon("compass")}${ACCOUNT.maps}</button>
          <button class="btn" data-action="open-modal" data-modal="campaign">${icon("flag")}${C.title}</button>
          <button class="btn btn-teal btn-lg" data-action="open-modal" data-modal="">${icon("house")}<span>${DE.celebration.continue}</span></button>
        </div>
      </div>
    </div>`;
}

export function renderModal(state: GameState, econ: Economy, modal: Exclude<ModalKind, null | "newgame" | "saves" | "title" | "atlas" | "account" | "frontier" | "discoveries">, ui: ModalUiState): string {
  switch (modal) {
    case "neighbors":
      return shell("neighbors","people",PEOPLE.title,renderNeighbors(state,ui.person,ui.walking),"","modal-neighbors");
    case "council":
      return shell("council", "people", VIEW.council, renderCouncil(state, ui.council!), "", "modal-council");
    case "chart":
      return shell("chart", "chart", VIEW.title, renderIslandView(state, ui.point!, ui.streets), "", "modal-chart");
    case "campaign":
      return shell("campaign", "flag", C.title, renderCampaign(state, ui.campaign!), "", "modal-campaign");
    case "shipping":
      return shell("shipping", "ship", C.fleet, renderShipping(state), shippingUnlocked(state) ? `<nav class="fleet-jump">${Object.entries(SHIP.jump).map(([id,label])=>`<button class="btn btn-ghost" data-action="fleet-jump" data-id="${id}">${label}</button>`).join("")}</nav>` : "", "modal-shipping");
    case "trader":
      return renderTrader(state, ui.tradeAmount, ui.tradeRules, ui.traded);
    case "harbor":
      return renderBook(state, econ, ui.bookTab, ui.dream);
    case "releases":
      return shell("releases", "book", NEWS.title, newsBody(ui.unreadReleases ?? 0), "", "modal-news");
    case "menu":
      return renderMenu(ui);
    case "audio":
      return shell("audio", "music", AUDIO.title, renderMixer(), "", "modal-audio");
    case "calendar":
      return shell("calendar", "clock", CAL.title, renderCalendar(state, ui.daylightOnly ?? false), "", "modal-calendar");
    case "economy":
      return shell("economy", "warehouse", DE.economy.title, renderEconomy(state, econ, ui.flowGood), "", "modal-economy");
    case "celebration":
      return renderCelebration(state, econ);
  }
}
