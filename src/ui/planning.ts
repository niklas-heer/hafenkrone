import { isGarden } from "../engine/gardens.ts";
import { GARDEN } from "../i18n/gardens.ts";
import { buildingFacing } from "../engine/housing.ts";
import { buildingAccess } from "../engine/connections.ts";
import { getBuildingAt } from "../engine/simulation.ts";
import { meetsStreetGrade, streetBonus, streetNetwork } from "../engine/streetNetwork.ts";
import type { RoadPlan } from "../engine/roads.ts";
import type { RoadEnd } from "./roadEnds.ts";
import type { BuildingType, Facing, GameState, GridPos, RoadKind } from "../engine/types.ts";
import { surveySites } from "../engine/sites.ts";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import { PLAN } from "../i18n/planning.ts";
import { DE } from "../i18n/de.ts";
import { icon } from "./icons.ts";

export function renderSurvey(
  state: GameState,
  type: BuildingType,
  pos: GridPos | null,
  enabled: boolean,
  movingId?: number | null,
  gardener = false,
  gardenHome?: number,
): string {
  const { sites, best } = surveySites(state, type, movingId, gardenHome);
  const site = pos && pos.x >= 0 && pos.x < state.mapWidth ? sites.get(pos.y * state.mapWidth + pos.x) : null;
  const def = BUILDING_DEFS[type];
  const tip =
    type === "woodcutter"
      ? "trees"
      : type === "house"
        ? "homes"
        : type === "fishery"
          ? "coast"
          : type === "market" || type === "observatory"
            ? "expansion"
            : def.serviceRadius
              ? "service"
              : def.consumes
                ? "supply"
                : "delivery";
  const park = isGarden(type);
  const suggest = best && (!park || (best.reason === "service" && best.value > 0));
  const hasHomes = park && state.buildings.some(b => b.type === "house" && b.buildProgress >= 100);
  const gardenTip = gardenHome !== undefined ? GARDEN.byHome : gardener ? GARDEN.flowers : GARDEN.prize;
  const label = site ? PLAN.details(site) : !best ? PLAN.noSpace : !park ? PLAN.reason[tip]
    : !hasHomes ? GARDEN.empty : suggest ? gardenTip : GARDEN.covered;
  const shown = new Set<string>();
  if (park && enabled && suggest) {
    for (const site of sites.values()) {
      if (site.grade === "prime" || site.grade === "fair") shown.add(site.grade);
      if (shown.size === 2) break;
    }
  }
  const grades = Object.entries(PLAN.grade)
    .filter(([k]) => !park || shown.has(k))
    .map(([k, name]) => `<span class="grade-${k}">${name}</span>`)
    .join("");
  return `<div class="panel site-survey">
    <strong>${site ? `<span class="grade-${site.grade}">${PLAN.grade[site.grade]}</span>` : PLAN.title} · ${movingId ? DE.ui.moveHouse : DE.buildings[type].short}</strong>
    <div class="site-tip">${label}</div>
    ${enabled && (!park || suggest) ? `<div class="grade-key">${grades}</div>` : ""}
    <div class="site-controls">
      <button class="btn" data-action="map-toggle" aria-pressed="${enabled}">${icon("eye")}${enabled ? PLAN.mapOff : PLAN.mapOn}</button>
      ${suggest ? `<button class="btn btn-teal" data-action="suggest">${icon("pin")}${gardenHome !== undefined ? GARDEN.byHome : PLAN.suggest}</button>`
        : park ? `<button class="btn btn-teal" data-action="select-tool" data-tool="house">${icon("house")}${GARDEN.nextHome}</button>` : ""}
    </div>
  </div>`;
}

export function roadPanel(
  state: GameState,
  plan: RoadPlan | null,
  cancel: string,
  built: boolean,
  kind: RoadKind = "dirt",
  picked: RoadEnd | null = null,
): string {
  const path = plan?.path.length;
  const cost = plan?.gold ?? 0;
  const ok =
    !!plan &&
    cost > 0 &&
    cost <= state.gold &&
    (plan.to !== null ||
      plan.upgrades.length > 0 ||
      (plan.from.x === plan.fresh[0]?.x && plan.from.y === plan.fresh[0]?.y));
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
          : plan.upgrades.length
            ? PLAN.mix(plan.fresh.length, plan.upgrades.length, cost)
            : PLAN.route(plan.fresh.length, cost);
  const source = plan?.connection && getBuildingAt(state, plan.from.x, plan.from.y);
  const target = plan?.connection && plan.to && getBuildingAt(state, plan.to.x, plan.to.y);
  const access = source ? buildingAccess(state, source) : null;
  if (meetsStreetGrade(access, kind)) {
    return `<div class="panel place-bar road-panel">
      <div class="place-main"><strong>${PLAN.already}</strong></div>
      <div class="place-actions">${cancel}</div>
    </div>`;
  }
  const hint = picked
    ? picked === "from" ? PLAN.pickedStart : PLAN.pickedEnd
    : !plan
    ? kind === "stone"
      ? PLAN.stoneHint
      : PLAN.roadIntro
    : cost > state.gold
      ? PLAN.funds
      : !plan.to
        ? PLAN.roadEnd
        : source && target
          ? PLAN.connection(
              DE.buildings[target.type].name,
              source.type === "house" ? streetBonus(kind) - streetBonus(access) : 0,
              access === "dirt" && kind === "stone",
            )
          : PLAN.moveEnd;
  const keys =
    plan && cost > 0 && cost <= state.gold
      ? [
          plan.fresh.length ? `<span class="new-${kind}">${PLAN.tilesNew}</span>` : "",
          plan.upgrades.length ? `<span class="paving">${PLAN.tilesPaved}</span>` : "",
          plan.path.length > plan.fresh.length + plan.upgrades.length
            ? `<span class="reuse">${PLAN.tilesReused}</span>`
            : "",
        ].join("")
      : "";
  return `<div class="panel place-bar road-panel">
    <div class="surface-switch">
      ${(["dirt", "stone"] as const).map((surface) => `<button class="btn" aria-pressed="${kind === surface}" data-action="road-kind" data-kind="${surface}" ${surface === "dirt" && access ? "disabled" : ""}><i></i>${PLAN[surface]}</button>`).join("")}
    </div>
    <div class="place-main"><div class="place-text">
      <strong>${title}</strong>
      <span class="${cost > state.gold ? "tone-bad" : "muted"}">${hint}</span>
      ${keys ? `<div class="route-key">${keys}</div>` : ""}
    </div></div>
    <div class="place-actions">${cancel}
    ${ok ? `<button class="btn btn-teal" data-action="confirm-placement">${icon("check")}${plan.to ? (plan.fresh.length ? PLAN.build : PLAN.upgrade) : (plan.upgrades.length ? PLAN.upgrade : PLAN.single) + " · " + cost}</button>` : ""}
    </div></div>`;
}

export function facingControls(
  state: GameState,
  type: BuildingType,
  pos: GridPos,
  facing?: Facing,
  link = "",
  status = "",
): string {
  if (type === "road") return "";
  const direction = DE.ui.direction[buildingFacing(state, type, pos, facing)];
  const automatic = type === "house" || type === "fishery";
  let detail = "";
  if (type === "house") {
    const street = streetNetwork(state)(pos);
    const label =
      street === "stone" ? DE.ui.stoneBonus : street === "dirt" ? DE.ui.dirtBonus : DE.ui.disconnected;
    detail = `<span class="${street ? "tone-good" : "muted"}">${label}</span>`;
  } else if (type === "fishery" || type === "kontor") {
    detail = `<span class="muted">${DE.ui.quayFixed}</span>`;
  }
  return `<div class="facing-controls" role="group" aria-label="${DE.ui.turn}">
    <div><strong>${type === "house" ? DE.ui.entrance : DE.ui.front} · ${direction}</strong>${detail}${status}</div>${link}
    <button class="btn" data-action="building-turn" aria-keyshortcuts="R" aria-label="${DE.ui.turnLeft}" title="${DE.ui.turnLeft} (R)">${icon("rotateLeft")}${DE.ui.left}</button>
    <button class="btn" data-action="building-reverse" aria-keyshortcuts="Shift+R" aria-label="${DE.ui.turnRight}" title="${DE.ui.turnRight} (⇧ R)">${icon("rotateRight")}${DE.ui.right}</button>
    <button class="btn" data-action="building-auto" aria-pressed="${facing === undefined}">${automatic ? DE.ui.autoFace : DE.ui.standardFace}</button>
  </div>`;
}
