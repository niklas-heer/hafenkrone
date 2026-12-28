/**
 * "Handelsflotte": the merchant fleet modal body. A ledger with the next step, the fleet,
 * a four-step route editor for the chosen ship, the sea chart of the five ports, the
 * shipyard and the logbook. Every control is a button with
 * `data-action="shipping" data-id="…"`, applied by `shippingAction`.
 */
import { ALL_GOODS } from "../engine/buildings.ts";
import { islandTime } from "../engine/calendar.ts";
import {
  MAX_RELATION_LEVEL,
  MAX_RESERVE,
  PORTS,
  PORT_IDS,
  RELATION_LEVELS,
  RELATION_PRICE_BONUS,
  RESERVE_STEP,
  SHIP_KINDS,
  SHIP_KIND_IDS,
  buildBlock,
  buildCost,
  buyPrice,
  createShipping,
  fleetCapacity,
  isWanted,
  loadable,
  minLoad,
  quoteTrade,
  roundTripTicks,
  suggestTrip,
  ticksUntilHome,
  portLevel,
  portOpen,
  routeForecast,
  sellPrice,
  shipCapacity,
  shipSpeed,
  shippingOf,
  summarizeShipping,
  shippingUnlocked,
  upgradeCost,
  canAfford,
  legTicks,
  type PortId,
  type Ship,
  type ShipCost,
  type ShipKind,
  type ShippingState,
} from "../engine/shipping.ts";
import type { GameState, GoodType } from "../engine/types.ts";
import { seasonName } from "../i18n/calendar.ts";
import { DE, formatNumber } from "../i18n/de.ts";
import {
  SHIP,
  SHIP_KIND_COPY,
  SHIP_PERKS,
  SHIP_PORTS,
  formatShippingLog,
  formatVoyage,
  portName,
  relationLevelName,
  shipName,
} from "../i18n/shipping.ts";
import type { CostLine } from "./advice.ts";
import { coinIcon, costChips, escapeHtml, goodIcon, meter } from "./format.ts";
import { icon } from "./icons.ts";
import { firstShip, missingCargo } from "./charterPath.ts";
import { homeClock } from "./charterPathCard.ts";

// --- Illustrations -----------------------------------------------------------------------

const WAVES = `<path class="shp-wave" d="M2 56c8-4 14-4 22 0s14 4 22 0 14-4 22 0 14 4 22 0"/>`;

const SHIP_ART: Record<ShipKind, string> = {
  jolle: `<path class="shp-hull" d="M22 44h52l-7 9H30z"/><path class="shp-mast" d="M47 12v32"/>
    <path class="shp-sail" d="M49 14l18 26H49z"/><path class="shp-sail shp-sail-b" d="M45 18L32 40h13z"/><path class="shp-flag" d="M47 12l7 3-7 3z"/>`,
  kogge: `<path class="shp-hull" d="M14 42h66c-2 7-8 12-14 12H28c-7 0-12-5-14-12z"/><path class="shp-castle" d="M64 34h14v8H64z"/>
    <path class="shp-mast" d="M44 8v34"/><path class="shp-sail" d="M30 13h28c2 8 2 16 0 23H30c-2-7-2-15 0-23z"/>
    <path class="shp-stripe" d="M29 22h30v5H29z"/><path class="shp-flag" d="M44 8l8 3-8 3z"/>`,
  fleute: `<path class="shp-hull" d="M10 44h74l-6 8c-3 3-6 4-10 4H26c-6 0-10-4-16-12z"/><path class="shp-castle" d="M70 37h12v7H70z"/>
    <path class="shp-mast" d="M28 14v30M48 6v38M66 14v30"/>
    <path class="shp-sail" d="M20 18h16v10H20zM20 30h16v9H20zM39 10h18v11H39zM39 23h18v12H39zM58 18h16v10H58zM58 30h16v9H58z"/>
    <path class="shp-flag" d="M48 6l9 3-9 3z"/>`,
};

function shipArt(kind: ShipKind, cls = ""): string {
  return `<svg class="shp-ship-art ${cls}" viewBox="0 0 96 64" aria-hidden="true" focusable="false">${SHIP_ART[kind]}${WAVES}</svg>`;
}

const PORT_ART: Record<PortId, string> = {
  salzwiek: `<path class="pa-land" d="M0 50h120v22H0z"/><path class="pa-salt" d="M70 50l6-6 6 6zM84 50l5-5 5 5zM96 50l6-6 6 6z"/>
    <path class="pa-wall" d="M14 40h16v10H14zM34 42h14v8H34z"/><path class="pa-roof" d="M12 41l10-9 10 9zM32 43l9-7 9 7z"/>`,
  birkenholm: `<path class="pa-land" d="M0 48c20-6 40-8 60-6s40 2 60 6v24H0z"/>
    <path class="pa-trunk" d="M18 46V22M34 44V16M92 46V24M104 46V18"/>
    <circle class="pa-leaf" cx="18" cy="22" r="7"/><circle class="pa-leaf" cx="34" cy="17" r="8"/><circle class="pa-leaf" cx="92" cy="24" r="6"/><circle class="pa-leaf" cx="104" cy="18" r="8"/>
    <path class="pa-wall" d="M52 36h24v10H52z"/><path class="pa-roof" d="M49 37l15-10 15 10z"/>`,
  sonnenkap: `<circle class="pa-sun" cx="96" cy="16" r="9"/>
    <path class="pa-land" d="M0 54l30-6 30-10 30-12 30-4v50H0z"/>
    <path class="pa-terrace" d="M34 46h26M56 38h28M82 30h30"/>
    <circle class="pa-fruit" cx="40" cy="43" r="2"/><circle class="pa-fruit" cx="66" cy="35" r="2"/><circle class="pa-fruit" cx="94" cy="27" r="2"/>`,
  erzfoerde: `<path class="pa-mount" d="M0 52l20-30 14 16 18-28 20 30 16-20 32 32z"/>
    <path class="pa-snow" d="M46 18l6-8 6 9-6-2zM16 28l4-6 4 6-4-1z"/>
    <path class="pa-wall" d="M78 44h18v8H78z"/><path class="pa-chimney" d="M90 34h4v10h-4z"/><path class="pa-smoke" d="M92 30c-3-3 2-5 0-8s3-4 1-7"/>`,
  nebelmark: `<path class="pa-land" d="M0 54h120v18H0z"/>
    <path class="pa-wall" d="M22 30h10v24H22zM40 22h12v32H40zM60 34h26v20H60zM92 28h10v26H92z"/>
    <path class="pa-roof" d="M21 31l6-11 6 11zM39 23l7-14 7 14zM91 29l6-10 6 10z"/>
    <path class="pa-fog" d="M6 44h40M54 48h56M14 58h70"/>`,
};

function portArt(port: PortId, cls = ""): string {
  return `<svg class="shp-port-art shp-port-art--${port} ${cls}" viewBox="0 0 120 72" aria-hidden="true" focusable="false">
    <path class="pa-sea" d="M0 50h120v22H0z"/>${PORT_ART[port]}</svg>`;
}

// --- Small view helpers ------------------------------------------------------------------

function action(id: string): string {
  return `data-action="shipping" data-id="${escapeHtml(id)}"`;
}

function goodName(g: GoodType): string {
  return DE.goods[g];
}

function price(n: number): string {
  return formatNumber(Math.max(1, Math.round(n)));
}

function costLines(state: GameState, cost: ShipCost): CostLine[] {
  const lines: CostLine[] = [{ res: "gold", need: cost.gold, have: state.gold }];
  if (cost.wood > 0) lines.push({ res: "wood", need: cost.wood, have: Math.floor(state.goods.wood) });
  if (cost.tools > 0) lines.push({ res: "tools", need: cost.tools, have: Math.floor(state.goods.tools) });
  if (cost.cloth > 0) lines.push({ res: "cloth", need: cost.cloth, have: Math.floor(state.goods.cloth) });
  return lines;
}

interface StatusView {
  label: string;
  tone: "idle" | "wait" | "sea" | "warn";
  progress: number | null;
}

function shipStatus(state: GameState, s: ShippingState, ship: Ship): StatusView {
  const progress = ship.total > 0 ? 1 - ship.ticks / ship.total : null;
  switch (ship.status) {
    case "outbound":
      return { label: SHIP.status.outbound(portName(ship.voyagePort ?? ship.route.port)), tone: "sea", progress };
    case "at_port":
      return { label: SHIP.status.at_port(portName(ship.voyagePort ?? ship.route.port)), tone: "sea", progress };
    case "inbound":
      return { label: ship.voyagePort === null ? SHIP.status.recalled : SHIP.status.inbound, tone: "sea", progress };
    default:
      if (ship.blocked) return { label: SHIP.status.storage, tone: "warn", progress: null };
      if (ship.route.export === null) return { label: SHIP.status.idle, tone: "idle", progress: null };
      if (!ship.route.auto) return { label: SHIP.status.docked, tone: "idle", progress: null };
      if (loadable(state, s, ship) < minLoad(s, ship)) return { label: SHIP.status.waiting, tone: "wait", progress: null };
      return { label: SHIP.status.docked, tone: "idle", progress: null };
  }
}

/** The single most useful next step, in plain words. */
export function shippingGuide(state: GameState, s: ShippingState): string {
  const first = s.ships[0];
  if (!first) return SHIP.guide.build;
  const blocked = s.ships.find((x) => x.blocked);
  if (blocked) return SHIP.guide.storage(shipName(blocked.id));
  const noExport = s.ships.find((x) => x.route.export === null && x.status === "docked");
  if (noExport) return SHIP.guide.export(shipName(noExport.id));
  const parked = s.ships.find((x) => !x.route.auto && x.status === "docked");
  if (parked) return SHIP.guide.start(shipName(parked.id));
  const waiting = s.ships.find((x) => x.status === "docked" && x.route.export !== null && loadable(state, s, x) < minLoad(s, x));
  if (waiting && waiting.route.export) return SHIP.guide.waiting(shipName(waiting.id), minLoad(s, waiting), goodName(waiting.route.export));
  if (s.ships.length < fleetCapacity(s) && buildBlock(state, s, "jolle") === null) return SHIP.guide.grow;
  let best: { port: PortId; missing: number; level: number } | null = null;
  for (const id of PORT_IDS) {
    const level = portLevel(s, id);
    if (!portOpen(s, id) || level >= MAX_RELATION_LEVEL) continue;
    const missing = RELATION_LEVELS[level + 1]! - s.ports[id].relation;
    if (!best || missing < best.missing) best = { port: id, missing, level: level + 1 };
  }
  if (best) return SHIP.guide.befriend(portName(best.port), best.missing, relationLevelName(best.level));
  return SHIP.guide.done;
}

// --- Sections ----------------------------------------------------------------------------

function renderLocked(): string {
  return `<div class="shp shp--locked">
    <section class="shp-locked">
      ${shipArt("jolle", "shp-locked-art")}
      <div>
        <h3>${SHIP.locked.title}</h3>
        <p>${SHIP.locked.text}</p>
        <p class="muted small">${SHIP.intro}</p>
      </div>
    </section>
  </div>`;
}

function renderLedger(state: GameState, s: ShippingState): string {
  const sum = summarizeShipping(s);
  const tiles: [string, number, string][] = [
    [SHIP.stats.ships, sum.ships, icon("ship")],
    [SHIP.stats.voyages, sum.voyages, icon("compass")],
    [SHIP.stats.allies, sum.allies, icon("star")],
    [SHIP.stats.ports, sum.ports, icon("anchor")],
  ];
  return `<section class="shp-ledger">
    <div class="shp-ledger-art">${shipArt(s.ships[0]?.kind ?? "jolle")}</div>
    <div class="shp-ledger-text">
      <p class="shp-intro">${SHIP.intro}</p>
      <ul class="shp-stats">${tiles
        .map(([label, value, ic]) => `<li>${ic}<strong>${formatNumber(value)}</strong><span>${label}</span></li>`)
        .join("")}</ul>
      <p class="shp-guide" role="status"><span class="shp-guide-label">${icon("compass")}${SHIP.guideTitle}</span>${escapeHtml(shippingGuide(state, s))}</p>
    </div>
  </section>`;
}

/** The first voyage in one place: build the ship, start a sensible trip and see when it is back. */
function renderFirstVoyage(state: GameState, s: ShippingState): string {
  const copy = SHIP.first;
  const ship = firstShip(s);
  const frame = (title: string, body: string) => `<section class="shp-first" aria-labelledby="shp-first-title">
    <div class="shp-ledger-art">${shipArt(ship?.kind ?? "jolle")}</div>
    <div class="shp-ledger-text"><h3 id="shp-first-title">${escapeHtml(title)}</h3>${body}</div>
  </section>`;
  const island = `<p class="muted small">${copy.pausedHint}</p>
    <div class="shp-first-actions"><button class="btn btn-teal" data-action="open-modal" data-modal="">${icon("island")}<span>${copy.island}</span></button></div>`;
  if (!ship) {
    const lines = costLines(state, buildCost(s, "jolle"));
    const goods = lines.some((line) => line.res !== "gold" && line.have < line.need);
    const gold = lines.some((line) => line.res === "gold" && line.have < line.need);
    const ready = buildBlock(state, s, "jolle") === null;
    return frame(copy.title, `<p>${copy.build}</p>
      <span class="shp-cost">${costChips(lines, true)}</span>
      ${goods ? `<p class="small">${copy.missing}</p>` : gold ? `<p class="small">${copy.missingGold}</p>` : ""}
      <div class="shp-first-actions">
        <button class="btn ${ready ? "btn-teal" : ""}" ${action("build:jolle")} ${ready ? "" : "disabled"}>${icon("plus")}<span>${copy.buildNow}</span></button>
        ${goods ? `<button class="btn btn-ghost" data-action="open-modal" data-modal="trader">${icon("coin")}<span>${DE.adviceActions.trader}</span></button>` : ""}
      </div>`);
  }
  const name = shipName(ship.id);
  const status = shipStatus(state, s, ship);
  if (ship.status !== "docked") {
    return frame(status.label, `${meter(status.progress ?? 0, "meter-brass")}
      <p class="shp-first-home">${icon("clock")}<strong>${copy.home(homeClock(ticksUntilHome(state, s, ship)))}</strong></p>${island}`);
  }
  if (ship.blocked) return frame(name, `<p>${escapeHtml(shippingGuide(state, s))}</p>${island}`);
  const trip = suggestTrip(state, s, ship);
  const { route } = ship;
  const missing = missingCargo(state, s, ship);
  const idle = !route.auto;
  if (!idle && !missing) return frame(name, `<p>${copy.leaving(name)}</p>${island}`);
  // An own plan stays as it is. Offer the suggestion while there is none, or while it waits for cargo.
  if (idle && route.export)
    return frame(name, `<p>${escapeHtml(shippingGuide(state, s))}</p>
      <div class="shp-first-actions"><button class="btn btn-teal" ${action(`auto:${ship.id}:on`)}>${icon("play")}<span>${SHIP.start}</span></button></div>`);
  const wait = idle ? "" : `<p>${copy.waiting(name, missing, goodName(route.export!))}</p>`;
  if (!idle && !trip.ready) return frame(name, wait + island);
  const need = trip.reserve + minLoad(s, ship);
  const idea = trip.ready
    ? copy.idea(trip.load, goodName(trip.good), portName(trip.port), trip.reserve)
    : copy.ideaLater(goodName(trip.good), portName(trip.port), need, trip.reserve);
  const quote = quoteTrade(state, s, ship, trip.port, trip.good, Math.max(trip.load, minLoad(s, ship)), "gold");
  return frame(copy.trip, `${wait}<p class="shp-first-cargo">${goodIcon(trip.good)}<span>${escapeHtml(idea)}</span></p>
    <p class="shp-first-facts"><span>${coinIcon()}${copy.earns(quote.revenue)}</span><span>${icon("clock")}${copy.duration(homeClock(roundTripTicks(s, ship, trip.port, state)))}</span></p>
    <div class="shp-first-actions"><button class="btn btn-teal" ${action(`trip:${ship.id}`)}>${icon("play")}<span>${copy.go}</span></button></div>
    <p class="muted small">${copy.again}</p>`);
}

function renderFleet(state: GameState, s: ShippingState, focus: Ship | undefined): string {
  const cards = s.ships
    .map((ship) => {
      const st = shipStatus(state, s, ship);
      const on = ship.id === focus?.id;
      return `<li><button class="shp-ship-card is-${st.tone} ${on ? "is-focus" : ""}" ${action(`focus:${ship.id}`)} aria-pressed="${on}">
        ${shipArt(ship.kind, "shp-ship-mini")}
        <span class="shp-ship-card-text">
          <strong>${escapeHtml(shipName(ship.id))}</strong>
          <small>${SHIP_KIND_COPY[ship.kind].name} · ${SHIP.level(ship.level)}</small>
          <span class="shp-status">${escapeHtml(st.label)}</span>
          ${st.progress === null ? "" : meter(st.progress, "meter-brass")}
        </span>
      </button></li>`;
    })
    .join("");
  return `<section class="shp-fleet" aria-labelledby="shp-fleet-title">
    <header class="shp-head"><h3 id="shp-fleet-title">${SHIP.sections.fleet}</h3><span class="shp-count">${SHIP.fleetOf(s.ships.length, fleetCapacity(s))}</span></header>
    ${s.ships.length === 0 ? `<p class="shp-empty">${SHIP.noShips}</p>` : `<ul class="shp-ship-list">${cards}</ul>`}
  </section>`;
}

function stepPort(state: GameState, s: ShippingState, ship: Ship): string {
  const buttons = PORT_IDS.map((id) => {
    const open = portOpen(s, id);
    const on = ship.route.port === id;
    const need = PORTS[id].opensWith;
    const sub = open
      ? SHIP.distance(formatVoyage(legTicks(s, ship, id, state)))
      : need
        ? SHIP.closed(portName(need.port), relationLevelName(need.level))
        : "";
    return `<button class="shp-choice shp-port-choice ${on ? "is-on" : ""}" ${action(`port:${ship.id}:${id}`)} aria-pressed="${on}" ${open ? "" : "disabled"}>
      ${portArt(id, "shp-port-mini")}
      <span><strong>${portName(id)}</strong><small>${escapeHtml(sub)}</small></span>
    </button>`;
  }).join("");
  return `<div class="shp-step"><h4>${SHIP.steps.port}</h4><p class="shp-hint">${SHIP.hints.port}</p><div class="shp-choices shp-choices--ports">${buttons}</div></div>`;
}

function stepExport(state: GameState, s: ShippingState, ship: Ship): string {
  const port = ship.route.port;
  const buttons = ALL_GOODS.map((g) => {
    const on = ship.route.export === g;
    const wanted = isWanted(state, s, port, g);
    const fair = s.fairs[port] === g;
    return `<button class="shp-choice shp-good ${on ? "is-on" : ""} ${wanted ? "is-wanted" : ""}" ${action(`export:${ship.id}:${g}`)} aria-pressed="${on}">
      ${goodIcon(g)}
      <span><strong>${goodName(g)}</strong><small>${SHIP.stock(Math.floor(state.goods[g]))}</small>
      <small class="shp-price">${coinIcon()}${price(sellPrice(state, s, port, g))}${fair ? ` · ${SHIP.fair}` : wanted ? ` · ${SHIP.wanted}` : ""}</small></span>
    </button>`;
  }).join("");
  const clear = ship.route.export === null ? "" : `<button class="btn btn-sm shp-clear" ${action(`export:${ship.id}:none`)}>${icon("close")}${SHIP.noExport}</button>`;
  return `<div class="shp-step"><h4>${SHIP.steps.export}</h4><p class="shp-hint">${SHIP.hints.export}</p><div class="shp-choices shp-choices--goods">${buttons}</div>${clear}</div>`;
}

function stepReserve(ship: Ship): string {
  const r = ship.route.reserve;
  const down = Math.max(0, r - RESERVE_STEP);
  const up = Math.min(MAX_RESERVE, r + RESERVE_STEP);
  const presets = [0, 10, 20, 40]
    .map((n) => `<button class="btn btn-sm shp-preset ${n === r ? "is-on" : ""}" ${action(`reserve:${ship.id}:${n}`)} aria-pressed="${n === r}">${n}</button>`)
    .join("");
  return `<div class="shp-step"><h4>${SHIP.steps.reserve}</h4><p class="shp-hint">${SHIP.hints.reserve}</p>
    <div class="shp-reserve">
      <button class="btn shp-stepper" ${action(`reserve:${ship.id}:${down}`)} aria-label="${SHIP.reserveMinus}" ${r === 0 ? "disabled" : ""}>${icon("minus")}</button>
      <output class="shp-reserve-value">${formatNumber(r)}${ship.route.export ? ` <small>${goodName(ship.route.export)}</small>` : ""}</output>
      <button class="btn shp-stepper" ${action(`reserve:${ship.id}:${up}`)} aria-label="${SHIP.reservePlus}" ${r >= MAX_RESERVE ? "disabled" : ""}>${icon("plus")}</button>
      <span class="shp-presets">${presets}</span>
    </div></div>`;
}

function stepBack(state: GameState, s: ShippingState, ship: Ship): string {
  const port = ship.route.port;
  const goldOn = ship.route.back === "gold";
  const offers = ALL_GOODS.filter((g) => PORTS[port].offers[g] !== undefined && g !== ship.route.export);
  const buttons = [
    `<button class="shp-choice shp-good ${goldOn ? "is-on" : ""}" ${action(`back:${ship.id}:gold`)} aria-pressed="${goldOn}">
      ${coinIcon()}<span><strong>${SHIP.gold}</strong><small>${SHIP.keepGold}</small></span></button>`,
    ...offers.map((g) => {
      const on = ship.route.back === g;
      return `<button class="shp-choice shp-good is-cheap ${on ? "is-on" : ""}" ${action(`back:${ship.id}:${g}`)} aria-pressed="${on}">
        ${goodIcon(g)}<span><strong>${goodName(g)}</strong><small>${SHIP.stock(Math.floor(state.goods[g]))}</small>
        <small class="shp-price">${coinIcon()}${price(buyPrice(state, s, port, g) ?? 0)} · ${SHIP.cheap}</small></span></button>`;
    }),
  ].join("");
  return `<div class="shp-step"><h4>${SHIP.steps.back}</h4><p class="shp-hint">${SHIP.hints.back}</p><div class="shp-choices shp-choices--goods">${buttons}</div></div>`;
}

function renderForecast(state: GameState, s: ShippingState, ship: Ship): string {
  const f = routeForecast(state, s, ship);
  const good = ship.route.export;
  if (!f || !good) return "";
  const q = f.quote;
  const items = [
    `${goodIcon(good)}${SHIP.forecast.load(q.sold, goodName(good))}`,
    `${coinIcon()}${SHIP.forecast.revenue(q.revenue)}`,
    ship.route.back !== "gold" && q.imported > 0 ? `${goodIcon(ship.route.back)}${SHIP.forecast.imports(q.imported, goodName(ship.route.back))}` : "",
    q.purse > 0 && (ship.route.back !== "gold" || q.purse !== q.revenue) ? `${coinIcon()}${SHIP.forecast.purse(q.purse)}` : "",
    `${icon("clock")}${SHIP.forecast.time(formatVoyage(f.roundTrip))}`,
    `${icon("heart")}${SHIP.forecast.gain(q.relationGain)}`,
  ].filter(Boolean);
  const ready = f.load >= f.minLoad;
  const readiness = ready
    ? SHIP.forecast.ready(f.load, goodName(good))
    : SHIP.forecast.short(f.load, f.minLoad, goodName(good));
  return `<div class="shp-forecast">
    <h4>${SHIP.forecastTitle}</h4>
    <ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>
    <p class="shp-ready ${ready ? "is-ready" : "is-short"}">${icon(ready ? "check" : "hourglass")}${escapeHtml(readiness)}</p>
  </div>`;
}

function renderControls(state: GameState, s: ShippingState, ship: Ship): string {
  const parts: string[] = [];
  if (ship.route.auto) {
    parts.push(`<button class="btn shp-control" ${action(`auto:${ship.id}:off`)}>${icon("pause")}${ship.status === "docked" ? SHIP.stopNow : SHIP.stop}</button>`);
  } else {
    const can = ship.route.export !== null && portOpen(s, ship.route.port);
    parts.push(`<button class="btn btn-teal shp-control" ${action(`auto:${ship.id}:on`)} ${can ? "" : "disabled"}>${icon("play")}${SHIP.start}</button>`);
  }
  if (ship.status === "outbound") {
    parts.push(`<button class="btn shp-control" ${action(`recall:${ship.id}`)} title="${SHIP.recallNote}">${icon("anchor")}${SHIP.recall}</button>`);
  }
  const cost = upgradeCost(s, ship);
  const upgrade = cost
    ? `<div class="shp-upgrade">
        <span class="shp-upgrade-text"><strong>${SHIP.upgradeTo(ship.level + 1)}</strong><small>${SHIP.upgradeNote}</small></span>
        <span class="shp-cost">${costChips(costLines(state, cost), true)}</span>
        <button class="btn shp-control" ${action(`upgrade:${ship.id}`)} ${canAfford(state, cost) ? "" : "disabled"}>${icon("tools")}${SHIP.upgrade}</button>
      </div>`
    : `<p class="shp-max">${icon("star")}${SHIP.maxLevel}</p>`;
  return `<div class="shp-controls">${parts.join("")}</div>${upgrade}`;
}

function renderRoute(state: GameState, s: ShippingState, ship: Ship): string {
  const st = shipStatus(state, s, ship);
  const aboard = ALL_GOODS.filter((g) => (ship.cargo[g] ?? 0) > 0)
    .map((g) => `<span class="cost-chip">${goodIcon(g)}<span class="num">${formatNumber(ship.cargo[g] ?? 0)}</span></span>`)
    .join("");
  const purse = ship.purse > 0 ? `<span class="cost-chip">${coinIcon()}<span class="num">${formatNumber(ship.purse)}</span></span>` : "";
  return `<section class="shp-route" aria-labelledby="shp-route-title">
    <header class="shp-route-head">
      ${shipArt(ship.kind, "shp-ship-big")}
      <div>
        <h3 id="shp-route-title">${escapeHtml(shipName(ship.id))}</h3>
        <p class="shp-route-meta">${SHIP_KIND_COPY[ship.kind].name} · ${SHIP.level(ship.level)} · ${SHIP.cargo(shipCapacity(s, ship))} · ${SHIP.speed(shipSpeed(ship))}</p>
        <p class="shp-route-meta">${SHIP.voyagesOf(ship.voyages)} · ${SHIP.earnedOf(ship.earned)}</p>
        <p class="shp-status is-${st.tone}">${escapeHtml(st.label)}</p>
        ${st.progress === null ? "" : meter(st.progress, "meter-brass")}
        ${aboard || purse ? `<p class="shp-aboard"><span>${SHIP.aboard}</span>${aboard}${purse}</p>` : ""}
      </div>
    </header>
    <h3 class="shp-sub">${SHIP.sections.route}</h3>
    ${stepPort(state, s, ship)}
    ${stepExport(state, s, ship)}
    ${stepReserve(ship)}
    ${stepBack(state, s, ship)}
    ${renderForecast(state, s, ship)}
    ${renderControls(state, s, ship)}
  </section>`;
}

function portRewards(s: ShippingState, id: PortId): string {
  const level = portLevel(s, id);
  const charts = (lvl: number) => PORT_IDS.filter((p) => PORTS[p].opensWith?.port === id && PORTS[p].opensWith?.level === lvl);
  const pct = (lvl: number) => Math.round(((RELATION_PRICE_BONUS[lvl] ?? 1) - 1) * 100);
  const def = PORTS[id];
  const tiers: string[][] = [
    [SHIP.rewards.bonus(pct(1)), ...charts(1).map((p) => SHIP.rewards.chart(portName(p)))],
    [
      SHIP.rewards.gift(def.gift),
      SHIP.rewards.berth,
      ...(def.unlocksKind ? [SHIP.rewards.plans(SHIP_KIND_COPY[def.unlocksKind].name)] : []),
      ...charts(2).map((p) => SHIP.rewards.chart(portName(p))),
    ],
    [SHIP.rewards.bonus(pct(3)), `${SHIP_PERKS[def.perk].name}: ${SHIP_PERKS[def.perk].effect}`],
  ];
  return `<ol class="shp-rewards" aria-label="${SHIP.rewardsTitle}">${tiers
    .map((items, i) => {
      const done = level >= i + 1;
      return `<li class="${done ? "is-done" : ""}"><span class="shp-reward-level">${icon(done ? "check" : "star")}${relationLevelName(i + 1)}</span>
        <span>${items.map(escapeHtml).join(" · ")}</span></li>`;
    })
    .join("")}</ol>`;
}

function priceRow(state: GameState, s: ShippingState, id: PortId, kind: "wants" | "offers"): string {
  const goods = ALL_GOODS.filter((g) => PORTS[id][kind][g] !== undefined);
  if (kind === "wants" && !goods.includes(s.fairs[id])) goods.push(s.fairs[id]);
  return goods
    .map((g) => {
      const value = kind === "wants" ? sellPrice(state, s, id, g) : (buyPrice(state, s, id, g) ?? 0);
      const fair = kind === "wants" && s.fairs[id] === g;
      return `<span class="shp-price-chip ${fair ? "is-fair" : ""}" title="${escapeHtml(goodName(g))}">${goodIcon(g)}<span class="num">${price(value)}</span>${fair ? `<span class="shp-fair-tag">${SHIP.fair}</span>` : ""}</span>`;
    })
    .join("");
}

function renderPort(state: GameState, s: ShippingState, id: PortId): string {
  const copy = SHIP_PORTS[id];
  const open = portOpen(s, id);
  const ledger = s.ports[id];
  const level = portLevel(s, id);
  const next = level < MAX_RELATION_LEVEL ? RELATION_LEVELS[level + 1]! : null;
  const from = RELATION_LEVELS[level]!;
  const ratio = next === null ? 1 : (ledger.relation - from) / (next - from);
  const need = PORTS[id].opensWith;
  return `<li class="shp-port ${open ? "" : "is-closed"} is-level-${level}" data-port="${id}">
    ${portArt(id)}
    <div class="shp-port-body">
      <header><h4>${copy.name}</h4><span class="shp-badge">${relationLevelName(level)}</span></header>
      <p class="shp-port-tag">${copy.tagline}</p>
      ${
        open
          ? `<p class="shp-port-desc">${copy.description}</p>
        <div class="shp-relation">${meter(ratio, level >= MAX_RELATION_LEVEL ? "meter-good" : "meter-brass")}<small>${SHIP.relation.points(ledger.relation, next)} · ${SHIP.relation.visits(ledger.visits)}</small></div>
        <p class="shp-port-meta">${icon("clock")}${SHIP.distance(formatVoyage(PORTS[id].distance))} · ${SHIP.fairNote(goodName(s.fairs[id]))}</p>
        <div class="shp-prices"><span class="shp-prices-label">${SHIP.wants}</span>${priceRow(state, s, id, "wants")}</div>
        <div class="shp-prices"><span class="shp-prices-label">${SHIP.offers}</span>${priceRow(state, s, id, "offers")}</div>
        ${portRewards(s, id)}`
          : `<p class="shp-port-lock">${icon("pin")}${escapeHtml(need ? SHIP.closed(portName(need.port), relationLevelName(need.level)) : "")}</p>`
      }
    </div>
  </li>`;
}

function renderChart(state: GameState, s: ShippingState): string {
  const season = seasonName(islandTime(state.tick).season);
  return `<section class="shp-chart" aria-labelledby="shp-chart-title">
    <header class="shp-head"><h3 id="shp-chart-title">${SHIP.sections.ports}</h3><span class="shp-count">${SHIP.season(season)}</span></header>
    <ul class="shp-ports">${PORT_IDS.map((id) => renderPort(state, s, id)).join("")}</ul>
  </section>`;
}

function renderYard(state: GameState, s: ShippingState): string {
  const cards = SHIP_KIND_IDS.map((kind) => {
    const def = SHIP_KINDS[kind];
    const block = buildBlock(state, s, kind);
    const label =
      block === null
        ? SHIP.build
        : block === "plans"
          ? SHIP.block.plans(portName(def.plansFrom ?? "birkenholm"))
          : SHIP.block[block];
    return `<li class="shp-kind ${block === "plans" ? "is-locked" : ""}" data-kind="${kind}">
      ${shipArt(kind, "shp-kind-art")}
      <h4>${SHIP_KIND_COPY[kind].name}</h4>
      <p>${SHIP_KIND_COPY[kind].description}</p>
      <p class="shp-kind-meta">${SHIP.cargo(shipCapacity(s, { kind, level: 1 }))} · ${SHIP.speed(def.speed)}</p>
      <span class="shp-cost">${costChips(costLines(state, buildCost(s, kind)), block === "cost")}</span>
      <button class="btn ${block === null ? "btn-teal" : ""} shp-build" ${action(`build:${kind}`)} ${block === null ? "" : "disabled"}>${icon(block === "plans" ? "pin" : "plus")}<span>${escapeHtml(label)}</span></button>
    </li>`;
  }).join("");
  return `<section class="shp-yard" aria-labelledby="shp-yard-title">
    <header class="shp-head"><h3 id="shp-yard-title">${SHIP.sections.yard}</h3><span class="shp-count">${SHIP.fleetOf(s.ships.length, fleetCapacity(s))}</span></header>
    <ul class="shp-kinds">${cards}</ul>
  </section>`;
}

function renderLog(s: ShippingState): string {
  const rows = s.log.map((e) => `<li>${escapeHtml(formatShippingLog(e))}</li>`).join("");
  return `<section class="shp-log" aria-labelledby="shp-log-title">
    <h3 id="shp-log-title" class="shp-sub">${SHIP.sections.log}</h3>
    ${rows ? `<ol>${rows}</ol>` : `<p class="muted small">${SHIP.logEmpty}</p>`}
  </section>`;
}

/** The merchant fleet modal body (the caller wraps it in the `.modal-shipping` shell). */
export function renderShipping(state: GameState): string {
  if (!shippingUnlocked(state)) return renderLocked();
  const s = shippingOf(state) ?? createShipping(state);
  const focus = s.ships.find((x) => x.id === s.focus) ?? s.ships[0];
  return `<div class="shp">
    ${s.voyages === 0 && s.ships.length < 2 ? renderFirstVoyage(state, s) : renderLedger(state, s)}
    ${renderFleet(state, s, focus)}
    ${focus ? renderRoute(state, s, focus) : ""}
    ${renderYard(state, s)}
    ${renderChart(state, s)}
    ${renderLog(s)}
  </div>`;
}
