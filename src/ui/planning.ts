import type { RoadPlan } from "../engine/roads.ts";
import type { BuildingType, GameState, GridPos } from "../engine/types.ts";
import { surveySites } from "../engine/sites.ts";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import { PLAN } from "../i18n/planning.ts";
import { DE } from "../i18n/de.ts";
import { icon } from "./icons.ts";

export function renderSurvey(state: GameState, type: BuildingType, pos: GridPos | null, enabled: boolean): string {
  const { sites, best } = surveySites(state, type);
  const site = pos && pos.x >= 0 && pos.x < state.mapWidth ? sites.get(pos.y * state.mapWidth + pos.x) : null;
  const def = BUILDING_DEFS[type];
  const tip =
    type === "woodcutter"
      ? "trees"
      : type === "house"
        ? "homes"
        : type === "fishery"
          ? "coast"
          : type === "market"
            ? "expansion"
            : def.serviceRadius
              ? "service"
              : def.consumes
                ? "supply"
                : "delivery";
  const label = site ? PLAN.details(site) : best ? PLAN.reason[tip] : PLAN.noSpace;
  const grades = Object.entries(PLAN.grade)
    .map(([k, name]) => `<span class="grade-${k}">${name}</span>`)
    .join("");
  return `<div class="panel site-survey">
    <strong>${site ? `<span class="grade-${site.grade}">${PLAN.grade[site.grade]}</span>` : PLAN.title} · ${DE.buildings[type].short}</strong>
    <div class="site-tip">${label}</div>
    ${enabled ? `<div class="grade-key">${grades}</div>` : ""}
    <div class="site-controls">
      <button class="btn" data-action="map-toggle" aria-pressed="${enabled}">${icon("eye")}${enabled ? PLAN.mapOff : PLAN.mapOn}</button>
      ${best ? `<button class="btn btn-teal" data-action="suggest">${icon("pin")}${PLAN.suggest}</button>` : ""}
    </div>
  </div>`;
}

export function roadPanel(state: GameState, plan: RoadPlan | null, cancel: string, built: boolean): string {
  const path = plan?.path.length;
  const cost = plan?.gold ?? 0;
  const ok =
    !!plan &&
    cost > 0 &&
    cost <= state.gold &&
    (plan.to || (plan.from.x === plan.fresh[0]?.x && plan.from.y === plan.fresh[0]?.y));
  const title = !plan
    ? built
      ? PLAN.again
      : PLAN.start
    : !plan.to
      ? PLAN.end
      : !path
        ? PLAN.blocked
        : !cost
          ? PLAN.already
          : PLAN.route(plan.fresh.length, cost);
  const hint = !plan ? PLAN.roadIntro : cost > state.gold ? PLAN.funds : !plan.to ? PLAN.roadEnd : PLAN.moveEnd;
  return `<div class="panel place-bar road-panel">
    <div class="place-main"><div class="place-text">
      <strong>${title}</strong>
      <span class="${cost > state.gold ? "tone-bad" : "muted"}">${hint}</span>
    </div></div>
    <div class="place-actions">${cancel}
    ${ok ? `<button class="btn btn-teal" data-action="confirm-placement">${icon("check")}${plan.to ? PLAN.build : PLAN.single + " · " + cost}</button>` : ""}
    </div></div>`;
}
