/** The goal card while the charter path or the nearest island dream is on it. Its buttons only open dialogs. */
import { TICK_MS } from "../engine/buildings.ts";
import { discoveryPoints, DISCOVERY_TIER_GOLD } from "../engine/discoveries.ts";
import { buildCost, createShipping, roundTripTicks, ticksUntilHome } from "../engine/shipping.ts";
import type { GameState } from "../engine/types.ts";
import { C } from "../i18n/campaign.ts";
import { PATH } from "../i18n/charterPath.ts";
import { DE, formatClock, formatNumber } from "../i18n/de.ts";
import { portName, SHIP, shipName } from "../i18n/shipping.ts";
import { STORY, TASKS, TITLES } from "../i18n/story.ts";
import type { CostLine } from "./advice.ts";
import { firstShip, missingCargo, PATH_STEPS, type CharterPath, type NearestDream, type PathStep } from "./charterPath.ts";
import { costChips, escapeHtml, meter } from "./format.ts";
import { icon, type IconName } from "./icons.ts";
import { shippingGuide } from "./shipping.ts";

export const PATH_ICONS = { discoveries: "sparkle", shipping: "ship", campaign: "flag" } as const satisfies Record<PathStep, IconName>;

interface StepView {
  title: string;
  text: string;
  /** Label of the button that opens the step's dialog. */
  go: string;
  /** Trusted markup below the text, such as cost chips. */
  extra?: string;
  /** A ship at sea: how far it is and when it is back. */
  trip?: { ratio: number; time: string };
}

/** Clock time at normal speed, like the trader's countdown. */
export function homeClock(ticks: number): string {
  return formatClock((ticks * TICK_MS) / 1000);
}

function shippingView(state: GameState): StepView {
  const copy = PATH.shipping;
  const s = state.shipping ?? createShipping(state);
  const ship = firstShip(s);
  if (!ship) {
    const cost = buildCost(s, "jolle");
    const lines: CostLine[] = [
      { res: "gold", need: cost.gold, have: Math.floor(state.gold) },
      { res: "wood", need: cost.wood, have: Math.floor(state.goods.wood) },
      { res: "tools", need: cost.tools, have: Math.floor(state.goods.tools) },
    ];
    return { title: copy.title, text: copy.text, go: copy.go, extra: `<div class="path-cost">${costChips(lines, true)}</div>` };
  }
  const name = shipName(ship.id);
  if (ship.status !== "docked") {
    const left = ticksUntilHome(state, s, ship);
    const back = ship.status === "inbound";
    // A recalled ship has no port any more and only counts its way back.
    const whole = ship.voyagePort === null ? ship.total : roundTripTicks(s, ship, ship.voyagePort, state);
    return {
      title: copy.trip,
      text: back ? copy.returning(name) : copy.sailing(name, portName(ship.voyagePort ?? ship.route.port)),
      go: copy.fleet,
      trip: { ratio: 1 - left / Math.max(1, whole), time: homeClock(left) },
    };
  }
  if (ship.blocked) return { title: copy.trip, text: SHIP.guide.storage(name), go: copy.fleet };
  // The office only suggests a trip for a single ship without a plan of its own. Otherwise repeat its advice.
  if (!ship.route.auto) {
    const suggested = s.ships.length < 2 && !ship.route.export;
    return { title: copy.trip, text: suggested ? copy.plan(name) : shippingGuide(state, s), go: suggested ? copy.planGo : copy.fleet };
  }
  const missing = missingCargo(state, s, ship);
  const text = missing > 0 ? copy.waiting(name, missing, DE.goods[ship.route.export!]) : copy.leaving(name);
  return { title: copy.trip, text, go: copy.fleet };
}

function stepView(state: GameState, step: PathStep, path: CharterPath): StepView {
  switch (step) {
    case "discoveries": {
      const copy = PATH.discoveries;
      const missing = DISCOVERY_TIER_GOLD[1] - Math.floor(state.gold);
      const text = copy.text(discoveryPoints(state), DISCOVERY_TIER_GOLD[1]);
      return { title: copy.title, text: missing > 0 ? `${text} ${copy.short(missing)}` : text, go: copy.go };
    }
    case "shipping":
      return shippingView(state);
    case "campaign": {
      const copy = PATH.campaign;
      if (path.voyage !== null) return { title: copy.title, text: copy.under(C.name(path.voyage)), go: copy.resume };
      const ship = state.shipping?.voyages === 1 ? state.shipping.ships.find((x) => x.voyages > 0) : undefined;
      const news = ship ? PATH.shipping.returned(shipName(ship.id), ship.earned) + " " : "";
      return { title: copy.title, text: news + copy.text, go: copy.go };
    }
  }
}

/** What the greeting after a break says about the next step. */
export function pathTitle(state: GameState, step: PathStep): string {
  return step === "shipping" && firstShip(state.shipping) ? PATH.shipping.trip : PATH[step].title;
}

/** Title and progress for the collapsed card, or null when there is nothing to name. */
export function collapsedPath(state: GameState, path: CharterPath, dream: NearestDream | null) {
  const step = path.open[0];
  const mini = (ratio: number, label: string) =>
    `<span class="goal-mini">${meter(ratio, "meter-brass")}<span class="num">${label}</span></span>`;
  if (step) {
    const view = stepView(state, step, path);
    const { length } = path.done;
    return {
      title: view.title,
      icon: PATH_ICONS[step],
      mini: view.trip
        ? mini(view.trip.ratio, view.trip.time)
        : mini(length / PATH_STEPS.length, PATH.progress(length, PATH_STEPS.length)),
    };
  }
  return dream && {
    title: TITLES[dream.kind][0],
    icon: "crown" as const,
    mini: mini(dream.ratio, PATH.percent(Math.floor(dream.ratio * 100))),
  };
}

function head(emblem: IconName, eyebrow: string, title: string, toggle: string): string {
  return `<div class="goal-head"><span class="goal-emblem">${icon(emblem)}</span>
      <div class="goal-head-text"><span class="eyebrow">${escapeHtml(eyebrow)}</span><span class="goal-title">${escapeHtml(title)}</span></div>${toggle}</div>`;
}

/** `town` holds the controls for the next useful building, so the path never hides them. */
function townRow(town: string): string {
  return town ? `<div class="path-town"><span class="advice-label">${icon("house")}${PATH.town}</span><div class="goal-actions">${town}</div></div>` : "";
}

export function renderPathCard(state: GameState, path: CharterPath, toggle: string, town: string): string {
  const step = path.open[0]!;
  const view = stepView(state, step, path);
  const pips = PATH_STEPS.map(
    (key) => `<span class="pip ${path.done.includes(key) ? "is-done" : key === step ? "is-current" : ""}"></span>`,
  ).join("");
  return `<section class="panel goal-card path-card" data-path-step="${step}" aria-label="${DE.goals.sectionLabel}">
      ${head(PATH_ICONS[step], PATH.step(PATH_STEPS.indexOf(step) + 1, PATH_STEPS.length), view.title, toggle)}
      <div class="goal-pips" aria-hidden="true">${pips}</div>
      <div class="goal-advice"><p>${escapeHtml(view.text)}</p>
        ${view.extra ?? ""}
        ${view.trip ? `<div class="goal-progress path-trip">${meter(view.trip.ratio, "meter-brass")}<span class="num">${PATH.shipping.home(view.trip.time)}</span></div>` : ""}
        <div class="goal-actions">
          <button class="btn btn-teal btn-sm" data-action="open-modal" data-modal="${step}">${icon(PATH_ICONS[step])}<span>${view.go}</span></button>
          <button class="btn btn-ghost btn-sm" data-action="path-skip" data-id="${step}" title="${PATH.skipHint}" aria-label="${PATH.skip}. ${PATH.skipHint}"><span>${PATH.skip}</span></button>
        </div></div>
      ${townRow(town)}
    </section>`;
}

export function renderNearestDream(dream: NearestDream, toggle: string, town: string): string {
  const rows = dream.goals
    .map(
      ({ key, value, target }) =>
        `<li><span>${key === "gold" ? PATH.dreams.gold : TASKS[key]}</span><b class="num">${formatNumber(value)} / ${formatNumber(target)}</b>${meter(value / target, value >= target ? "meter-good" : "meter-brass")}</li>`,
    )
    .join("");
  return `<section class="panel goal-card path-card" data-nearest-dream="${dream.kind}" aria-label="${STORY.title}">
      ${head("crown", STORY.title, TITLES[dream.kind][0], toggle)}
      <div class="goal-advice"><p>${PATH.dreams.text}</p>
        <ul class="path-dream">${rows}</ul>
        <div class="goal-actions"><button class="btn btn-teal btn-sm" data-action="open-modal" data-modal="harbor" data-tab="goals">${icon("book")}<span>${STORY.book}</span></button></div></div>
      ${townRow(town)}
    </section>`;
}
