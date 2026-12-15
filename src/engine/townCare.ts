/**
 * Town care: gentler incidents and focused advisor hints.
 *
 * - `canStartIncident` keeps random incidents away from small, young towns.
 * - `updateFire` advances one burning building per tick. An unattended fire no
 *   longer demolishes anything: the building falls back to a Baustelle and is
 *   rebuilt automatically, keeping its residents and stock.
 * - `checkSupplies` raises rare, deduplicated hints about fish or cloth running
 *   out and about producers that no carrier can reach.
 *
 * All rate limiting is derived from `state.notices`, which is already saved, so
 * this module needs no extra save fields and stays deterministic across
 * save/load.
 */
import { BUILDING_DEFS } from "./buildings.ts";
import { getStorageCapacity, pushNotice } from "./common.ts";
import { buildingCenter, findBuildingPath } from "./pathfinding.ts";
import type { AdvisorNotice, Building, GameState, GoodType, GridPos } from "./types.ts";

/** Minimum population before random incidents may start. */
export const INCIDENT_MIN_POPULATION = 60;
/** Minimum number of finished houses before random incidents may start. */
export const INCIDENT_MIN_HOUSES = 4;

/** Ticks an unattended fire burns before the building is rebuilt on its own. */
export const FIRE_RECOVERY_TICKS = 240;
/** Construction progress a building restarts from after an unattended fire. */
export const FIRE_RECOVERY_BUILD_PROGRESS = 18;
/** Existing fire-station behaviour: 4 fire ticks per tick, out at 20. */
const STATION_FIRE_STEP = 4;
const STATION_FIRE_DONE = 20;

/** Shortage checks run on the household consumption beat. */
export const SUPPLY_CHECK_INTERVAL = 32;
/** Reachability checks run on their own, slower beat (path searches). */
export const REACHABILITY_CHECK_INTERVAL = 64;
/** Minimum ticks between two notices with the same code and focus. */
export const SUPPLY_NOTICE_COOLDOWN = 960;

export type FireOutcome = "burning" | "extinguished" | "recovering";

/** Population as `computeEconomySummary` counts it: finished houses not on fire. */
function townPopulation(state: GameState): { population: number; houses: number } {
  let population = 0;
  let houses = 0;
  for (const b of state.buildings) {
    if (b.type !== "house" || b.buildProgress < 100) continue;
    houses += 1;
    if (!b.onFire) population += b.residents;
  }
  return { population, houses };
}

/**
 * True when the town is large enough for random incidents. The caller keeps
 * its own grace period, spacing and dice roll; this only adds the size gate.
 */
export function canStartIncident(state: GameState): boolean {
  const { population, houses } = townPopulation(state);
  return population >= INCIDENT_MIN_POPULATION && houses >= INCIDENT_MIN_HOUSES;
}

/**
 * Advances one burning building by one tick. `covered` says whether an active
 * fire station reaches it.
 *
 * - Covered: same as before, the station puts it out within a few ticks and
 *   `stats.firesExtinguished` counts it. Returns `"extinguished"` on that tick.
 * - Uncovered: after `FIRE_RECOVERY_TICKS` the fire goes out by itself and the
 *   building restarts construction at `FIRE_RECOVERY_BUILD_PROGRESS`. Residents,
 *   tier and buffers stay. Not counted as extinguished. Returns `"recovering"`.
 * - Otherwise returns `"burning"`.
 *
 * Pushes no notices; the caller does that from the outcome. A building that is
 * not burning is left untouched and reported as `"extinguished"`.
 */
export function updateFire(state: GameState, b: Building, covered: boolean): FireOutcome {
  if (!b.onFire) return "extinguished";

  if (covered) {
    b.fireTicks += STATION_FIRE_STEP;
    if (b.fireTicks >= STATION_FIRE_DONE) {
      b.onFire = false;
      b.fireTicks = 0;
      state.stats.firesExtinguished += 1;
      return "extinguished";
    }
    return "burning";
  }

  b.fireTicks += 1;
  if (b.fireTicks >= FIRE_RECOVERY_TICKS) {
    b.onFire = false;
    b.fireTicks = 0;
    b.buildProgress = Math.min(b.buildProgress, FIRE_RECOVERY_BUILD_PROGRESS);
    b.productionProgress = 0;
    b.upgradeProgress = 0;
    return "recovering";
  }
  return "burning";
}

/** Most recent notice with this code (and focus, when given). Notices are newest first. */
function lastNotice(state: GameState, code: string, focus?: GridPos): AdvisorNotice | undefined {
  return state.notices.find(
    (n) =>
      n.code === code &&
      (focus === undefined || (n.focusPos?.x === focus.x && n.focusPos?.y === focus.y)),
  );
}

function coolingDown(state: GameState, code: string, focus?: GridPos): boolean {
  const last = lastNotice(state, code, focus);
  return last !== undefined && state.tick - last.tick < SUPPLY_NOTICE_COOLDOWN;
}

/** A visit to a home or a construction site does not carry workshop stock. */
export function workshopRoute(state: GameState, building: Building) {
  return state.carts.find(c => (c.homeBuildingId === building.id || c.targetBuildingId === building.id)
    && (c.role === "collect" || (c.role === "supply" && c.state === "to_target" && c.amount > 0)))?.path;
}

/** A loaded collector returning home or a workshop delivering to the warehouse.
 * An outbound collector, house visit or building cart carries no usable stock. */
export function deliveryToStock(state: GameState, good: GoodType) {
  return state.carts.find((c) => {
    if (c.good !== good || !c.amount) return false;
    if (c.role === "collect") return c.state === "to_home";
    if (c.role !== "supply" || c.state !== "to_target") return false;
    return state.buildings.some((b) => b.id === c.targetBuildingId && (b.type === "market" || b.type === "kontor"));
  });
}

function checkShortages(state: GameState): void {
  let residents = 0;
  let clothResidents = 0;
  for (const b of state.buildings) {
    if (b.type !== "house" || b.buildProgress < 100 || b.onFire) continue;
    residents += b.residents;
    if (b.tier >= 2) clothResidents += b.residents;
  }

  const needs: Array<{ good: GoodType; code: string; demand: number }> = [
    { good: "fish", code: "fish_shortage", demand: residents },
    { good: "cloth", code: "cloth_shortage", demand: clothResidents },
  ];
  for (const { good, code, demand } of needs) {
    if (demand <= 0 || state.goods[good] > 0) continue;
    if (deliveryToStock(state, good)) continue;
    if (coolingDown(state, code)) continue;
    pushNotice(state, "warning", code, { good });
  }
}

type Hub = { building: Building; center: GridPos; radius: number };

function activeHubs(state: GameState): Hub[] {
  const hubs: Hub[] = [];
  for (const b of state.buildings) {
    if (b.type !== "kontor" && b.type !== "market") continue;
    if (b.buildProgress < 100 || b.onFire || b.paused) continue;
    hubs.push({
      building: b,
      center: buildingCenter(b),
      radius: BUILDING_DEFS[b.type].serviceRadius ?? 16,
    });
  }
  return hubs;
}

/** Shared by the inspector and the periodic supply check. */
export function hasPickupRoute(state: GameState, producer: Building, hubs = activeHubs(state)): boolean {
  const center = buildingCenter(producer);
  return hubs.some((hub) => {
    if (Math.hypot(hub.center.x - center.x, hub.center.y - center.y) > hub.radius) return false;
    const path = findBuildingPath(state, hub.building, producer);
    return path !== null && path.length >= 2;
  });
}

/** A market Baustelle within reach means the player is already fixing coverage. */
function marketPlannedNear(state: GameState, center: GridPos): boolean {
  const radius = BUILDING_DEFS.market.serviceRadius ?? 16;
  return state.buildings.some((b) => {
    if (b.type !== "market" || b.buildProgress >= 100) return false;
    const mc = buildingCenter(b);
    return Math.hypot(mc.x - center.x, mc.y - center.y) <= radius;
  });
}

/**
 * Finds one producer whose full output nobody can pick up: storage has room,
 * no carrier is on the way, and no active Kontor or market both covers it and
 * has a path to it. Path searches only run for producers that pass every
 * cheaper test first.
 */
function findStrandedProducer(state: GameState): Building | undefined {
  const cap = getStorageCapacity(state);
  let hubs: Hub[] | undefined;

  for (const b of state.buildings) {
    const def = BUILDING_DEFS[b.type];
    if (!def.produces || !def.productionTicks) continue;
    if (b.buildProgress < 100 || b.paused || b.onFire) continue;
    if (b.outputBuffer < (def.maxOutputBuffer ?? 4)) continue;
    if (state.goods[def.produces] >= cap) continue;
    if (state.carts.some((c) => c.homeBuildingId === b.id || c.targetBuildingId === b.id)) {
      continue;
    }
    const focus = { x: b.x, y: b.y };
    if (coolingDown(state, "unreachable", focus)) continue;

    const center = buildingCenter(b);
    if (marketPlannedNear(state, center)) continue;

    hubs ??= activeHubs(state);
    if (!hasPickupRoute(state, b, hubs)) return b;
  }
  return undefined;
}

/**
 * Call once per simulation tick. Does real work only on its check beats, and
 * pushes at most one notice per code per check, each with a cooldown, so a
 * lasting problem reminds the player now and then instead of every tick.
 */
export function checkSupplies(state: GameState): void {
  if (state.tick > 0 && state.tick % SUPPLY_CHECK_INTERVAL === 0) {
    checkShortages(state);
  }
  if (state.tick > 0 && state.tick % REACHABILITY_CHECK_INTERVAL === 0) {
    const stranded = findStrandedProducer(state);
    if (stranded) {
      pushNotice(state, "warning", "unreachable", { building: stranded.type }, {
        x: stranded.x,
        y: stranded.y,
      });
    }
  }
}
