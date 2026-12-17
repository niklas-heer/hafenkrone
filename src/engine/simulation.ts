import { getSimulationBackend } from "./backend.ts";
import { quietUntil } from "./works.ts";
import { rememberTown, marketNoon } from "./market.ts";
import { foundingStock, operatingCosts, householdShare, type Mode } from "./economyMode.ts";
import { bonuses } from "./neighborhood.ts";
import { contribute, expeditionYield, loadExpedition, routeDividend, sailingGifts } from "./campaign.ts";
import { settleNeighbors, residentHome } from "./neighbors.ts";
import { remember } from "./story.ts";
import { recordFlow, sampleStock } from "./flows.ts";
import { shippingSummary, updateShipping } from "./shipping.ts";
import {
  ALL_GOODS,
  BUILDING_DEFS,
  CONSUMPTION_TICKS,
  householdDemand,
  EMERGENCY_EXTINGUISH_COST,
  FESTIVAL_GOODS,
  FESTIVAL_INTERVAL_TICKS,
  FESTIVAL_MIN_HOUSES,
  GUILDHALL_BONUS_PER_TIER,
  PROSPERITY_GOODS,
  hospitalityDemand,
  TAX_CYCLE_TICKS,
  TAX_HAPPINESS_MODIFIER,
  TAX_MULTIPLIER,
  TAVERN_BONUS_BASE,
  TAVERN_BONUS_PER_TIER,
  TIER_CONFIGS,
  TRADER_APPROACH_TICKS,
  TRADER_AWAY_TICKS,
  TRADER_DEPART_TICKS,
  TRADER_DOCK_TICKS,
  TRADER_STOCK,
  UPGRADE_SATISFACTION,
} from "./buildings.ts";
import { getStorageCapacity, pushNotice } from "./common.ts";
import {
  advanceHarborCharter,
  closeHarborVisit,
  ensureHarborOrder,
  openHarborVisit,
} from "./harbor.ts";
import { serviceCoverage, within } from "./coverage.ts";
import { gardenCoverage, isGarden } from "./gardens.ts";
import { streetBonus, streetNetwork } from "./streetNetwork.ts";
import { DISCOVERY_EFFECTS, hasDiscovery, hasOperating, unlockedBuilding } from "./discoveries.ts";
import { merchantPosition } from "./merchantRoute.ts";
import { runTradeRules } from "./trade.ts";
import { DEFAULT_MAP_SIZE, generateIsland } from "./mapgen.ts";
import { buildingById, buildingCenter, findBuildingPath, getTile, isLandTile, isWaterTile, pathRevision } from "./pathfinding.ts";
import { nextRandom, randomInt } from "./rng.ts";
import { canStartIncident, checkSupplies, updateFire } from "./townCare.ts";
import type {
  Building,
  BuildingType,
  CarrierRole,
  Cart,
  CitizenTier,
  EconomySummary,
  GameState,
  GoodType,
  GridPos,
  PlacementError,
  TaxLevel,
} from "./types.ts";

export { getStorageCapacity, pushNotice } from "./common.ts";
export { merchantProceeds, tradeWithMerchant } from "./trade.ts";

const CART_STEP_ON_ROAD = 0.68;
const CART_STEP_PAVED = 0.8;
const CART_STEP_OFF_ROAD = 0.32;
export const INPUT_BUFFER_CAPACITY = 4;
/** Workshops ask for more input while holding fewer units than this. */
const SUPPLY_REQUEST_BELOW = 3;
/** Producers hand goods straight to workshops within this distance. */
const DIRECT_SUPPLY_RANGE = 16;
/** Own-cart workshops set off once this many units wait, carrying up to the max. */
const OWN_CART_MIN_LOAD = 2;
const OWN_CART_MAX_LOAD = 4;
const MIN_INCIDENT_GRACE_TICKS = 220;
// At least one real minute between incidents even at triple speed.
const MIN_TICKS_BETWEEN_INCIDENTS = 720;

export function createInitialState(seed = 1492, size = DEFAULT_MAP_SIZE, mode?: Mode): GameState {
  const start = foundingStock(mode);
  const island = generateIsland(seed, size);

  const state: GameState = {
    version: 3,
    ...(mode ? {mode} : {}),
    seed,
    rngState: island.rngState,
    tick: 0,
    speed: 1,
    mapWidth: island.width,
    mapHeight: island.height,
    tiles: island.tiles,
    nextBuildingId: 1,
    buildings: [],
    nextCartId: 1,
    carts: [],
    goods: {
      wood: start.wood,
      tools: start.tools,
      fish: start.fish,
      wool: 0,
      cloth: 0,
      grain: 0,
      flour: 0,
      bread: 0,
      ore: 0,
      apples: 0,
      cider: 0,
    },
    gold: start.gold,
    taxLevel: "normal",
    trader: {
      phase: "away",
      x: Math.max(1, island.kontorPos.x - 12),
      y: Math.min(island.height - 2, island.kontorPos.y + 6),
      phaseTicks: 60,
      stock: {
        wood: 20,
        tools: 12,
        fish: 10,
        wool: 10,
        cloth: 8,
        grain: 8,
        flour: 6,
        bread: 4,
        ore: 8,
        apples: 8,
        cider: 4,
      },
      visits: 0,
    },
    droughtTicksRemaining: 0,
    nextNoticeId: 1,
    notices: [],
    lastIncidentTick: 0,
    stats: {
      peakPopulation: 0,
      firesExtinguished: 0,
      upgradesCompleted: 0,
      tradesCompleted: 0,
      deliveriesCompleted: 0,
      harborStage: 0,
      contractsCompleted: 0,
    },
  };

  const expedition = loadExpedition(seed, null);
  if (expedition) state.expedition = expedition;

  createBuildingInternal(state, "kontor", island.kontorPos.x, island.kontorPos.y, true);
  for (const roadPos of island.starterRoadPositions) {
    createBuildingInternal(state, "road", roadPos.x, roadPos.y, true);
  }

  pushNotice(state, "info", "welcome", undefined, {
    x: island.kontorPos.x + 1,
    y: island.kontorPos.y + 1,
  });

  return state;
}

/** A gift is granted only when founding a new campaign town, never on a resume or reload. */
export function foundCampaignTown(seed:number, seals:readonly number[], guild:number | null, mode?: Mode) {
  const s = createInitialState(seed, undefined, mode);
  const gift = sailingGifts(seals).find(g=>g.guild===guild);
  if (s.expedition && gift) s.goods[gift.good] = Math.min(getStorageCapacity(s),s.goods[gift.good]+gift.amount);
  return s;
}

function createBuildingInternal(
  state: GameState,
  type: BuildingType,
  x: number,
  y: number,
  instant = false,
): Building {
  const id = state.nextBuildingId++;
  const fp = BUILDING_DEFS[type].footprint;
  const completed = instant || isGarden(type) || type === "road" || type === "kontor";
  const building: Building = {
    id,
    type,
    x,
    y,
    buildProgress: completed ? 100 : 18,
    inputBuffer: 0,
    outputBuffer: 0,
    productionProgress: 0,
    efficiency: 1,
    tier: 1,
    residents: type === "house" ? 2 : 0,
    satisfaction: 75,
    upgradeProgress: 0,
    onFire: false,
    fireTicks: 0,
    sick: false,
    sickTicks: 0,
    paused: false,
  };
  state.buildings.push(building);

  // Occupy full footprint [x..x+fp-1, y..y+fp-1]
  for (let dy = 0; dy < fp; dy++) {
    for (let dx = 0; dx < fp; dx++) {
      const tile = getTile(state, x + dx, y + dy);
      if (tile) {
        tile.buildingId = id;
        if (tile.terrain === "forest") {
          tile.terrain = "grass";
        }
      }
    }
  }
  return building;
}

export function getKontor(state: GameState): Building | undefined {
  return state.buildings.find((b) => b.type === "kontor");
}

export function getBuildingAt(state: GameState, x: number, y: number): Building | undefined {
  const tile = getTile(state, x, y);
  if (!tile || tile.buildingId === null) return undefined;
  return state.buildings.find((b) => b.id === tile.buildingId);
}

export function hasAdjacentWater(state: GameState, x: number, y: number, footprint = 1): boolean {
  for (let dy = -1; dy <= footprint; dy++) {
    for (let dx = -1; dx <= footprint; dx++) {
      const inX = dx >= 0 && dx < footprint;
      const inY = dy >= 0 && dy < footprint;
      if (inX === inY) continue;
      if (isWaterTile(getTile(state, x + dx, y + dy))) {
        return true;
      }
    }
  }
  return false;
}

export function territoryRadius(state: GameState, type: BuildingType): number {
  const extra = (type === "market" || type === "kontor") && hasDiscovery(state, "survey")
    ? DISCOVERY_EFFECTS.surveyTerritoryRadius : 0;
  return (BUILDING_DEFS[type].influenceRadius ?? 0) + extra;
}

export function isWithinTerritory(state: GameState, x: number, y: number, footprint = 1): boolean {
  const cx = x + (footprint - 1) / 2;
  const cy = y + (footprint - 1) / 2;
  for (const b of state.buildings) {
    if (b.buildProgress < 100) continue;
    const def = BUILDING_DEFS[b.type];
    if (def.influenceRadius !== undefined) {
      const bc = buildingCenter(b);
      if (Math.hypot(bc.x - cx, bc.y - cy) <= territoryRadius(state,b.type)) return true;
    }
  }
  return false;
}

/** Collects finished depots once, for many `isWithinTerritory` questions in a row. */
export function territoryCoverage(state: GameState): (x: number, y: number, footprint: number) => boolean {
  const centers = state.buildings
    .filter((b) => b.buildProgress >= 100 && BUILDING_DEFS[b.type].influenceRadius !== undefined)
    .map((b) => ({ ...buildingCenter(b), radius: territoryRadius(state, b.type) }));
  return (x, y, footprint) => {
    const cx = x + (footprint - 1) / 2;
    const cy = y + (footprint - 1) / 2;
    for (const c of centers) if (within(c.x - cx, c.y - cy, c.radius)) return true;
    return false;
  };
}

export function isCoveredBy(
  state: GameState,
  x: number,
  y: number,
  providerType: BuildingType,
): boolean {
  for (const b of state.buildings) {
    if (b.type !== providerType || b.buildProgress < 100 || b.onFire || b.paused) continue;
    const radius = BUILDING_DEFS[b.type].serviceRadius ?? 0;
    const bc = buildingCenter(b);
    if (Math.hypot(bc.x - x, bc.y - y) <= radius) {
      return true;
    }
  }
  return false;
}

export function isCoveredByMarketOrKontor(state: GameState, x: number, y: number): boolean {
  return isCoveredBy(state, x, y, "market") || isCoveredBy(state, x, y, "kontor");
}

export function countNearbyForest(state: GameState, x: number, y: number, radius: number): number {
  let count = 0;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (Math.hypot(dx, dy) <= radius + 0.25) {
        const tile = getTile(state, Math.round(x + dx), Math.round(y + dy));
        if (tile?.terrain === "forest" && tile.buildingId === null) {
          count++;
        }
      }
    }
  }
  return count;
}

/**
 * Working efficiency (0.25..1) of a woodcutter whose footprint anchor is (x, y).
 * Counts free forest tiles around the footprint centre, never the footprint itself,
 * so the placement preview matches the finished building exactly.
 */
export function woodcutterEfficiency(state: GameState, x: number, y: number): number {
  const def = BUILDING_DEFS.woodcutter;
  const fp = def.footprint;
  const radius = def.workRadius ?? 6;
  const cx = x + (fp - 1) / 2;
  const cy = y + (fp - 1) / 2;
  let trees = 0;
  for (let ty = Math.floor(cy - radius); ty <= Math.ceil(cy + radius); ty++) {
    for (let tx = Math.floor(cx - radius); tx <= Math.ceil(cx + radius); tx++) {
      if (tx >= x && tx < x + fp && ty >= y && ty < y + fp) continue;
      if (Math.hypot(tx - cx, ty - cy) > radius + 0.25) continue;
      const tile = getTile(state, tx, ty);
      if (tile?.terrain === "forest" && tile.buildingId === null) trees++;
    }
  }
  return Math.min(1, Math.max(0.25, trees / 14));
}

export function canPlaceBuilding(
  state: GameState,
  type: BuildingType,
  x: number,
  y: number,
  /** Reuse one `territoryCoverage` when testing a whole map. */
  territory?: (x: number, y: number, footprint: number) => boolean,
): { ok: true } | { ok: false; reason: PlacementError } {
  const def = BUILDING_DEFS[type];
  if (!def.buildable) return { ok: false, reason: "cannot_build_type" };

  if (!unlockedBuilding(state, type)) return { ok:false, reason:"research_required" };
  const fp = def.footprint;
  for (let dy = 0; dy < fp; dy++) {
    for (let dx = 0; dx < fp; dx++) {
      const tile = getTile(state, x + dx, y + dy);
      if (!tile) return { ok: false, reason: "out_of_bounds" };
      if (!isLandTile(tile)) return { ok: false, reason: "invalid_terrain" };
      if (tile.buildingId !== null) return { ok: false, reason: "occupied" };
    }
  }

  if (def.requiresCoast && !hasAdjacentWater(state, x, y, fp)) {
    return { ok: false, reason: "needs_coast" };
  }
  if (!(territory ? territory(x, y, fp) : isWithinTerritory(state, x, y, fp))) {
    return { ok: false, reason: "outside_territory" };
  }
  if (state.gold < def.cost.gold) return { ok: false, reason: "not_enough_gold" };
  if (state.goods.wood < def.cost.wood) return { ok: false, reason: "not_enough_wood" };
  if (state.goods.tools < def.cost.tools) return { ok: false, reason: "not_enough_tools" };
  return { ok: true };
}

export function placeBuilding(
  state: GameState,
  type: BuildingType,
  x: number,
  y: number,
): { ok: true; building: Building } | { ok: false; reason: PlacementError } {
  const check = canPlaceBuilding(state, type, x, y);
  if (!check.ok) return check;

  const def = BUILDING_DEFS[type];
  state.gold -= def.cost.gold;
  recordFlow(state, "wood", "used", def.cost.wood);
  recordFlow(state, "tools", "used", def.cost.tools);
  state.goods.wood -= def.cost.wood;
  state.goods.tools -= def.cost.tools;

  const building = createBuildingInternal(state, type, x, y, false);
  routes.delete(state);
  return { ok: true, building };
}

export function demolitionRefund(state: GameState, type: BuildingType): number {
  const space = Math.max(0, getStorageCapacity(state) - state.goods.wood);
  return Math.min(space, Math.floor(BUILDING_DEFS[type].cost.wood / 2));
}

export function demolishBuilding(
  state: GameState,
  x: number,
  y: number,
): { ok: boolean; refundedWood: number } {
  const building = getBuildingAt(state, x, y);
  if (!building || building.type === "kontor") {
    return { ok: false, refundedWood: 0 };
  }

  const def = BUILDING_DEFS[building.type];
  const refundedWood = demolitionRefund(state, building.type);
  state.goods.wood += refundedWood;

  for (let dy = 0; dy < def.footprint; dy++) {
    for (let dx = 0; dx < def.footprint; dx++) {
      const tile = getTile(state, building.x + dx, building.y + dy);
      if (tile && tile.buildingId === building.id) {
        tile.buildingId = null;
      }
    }
  }

  state.carts = state.carts.filter(
    (c) => c.homeBuildingId !== building.id && c.targetBuildingId !== building.id,
  );
  if (state.mobility) {
    const ledger = state.mobility;
    if (building.type === "house") {
      // The departing family takes both its pantry and any shopping in transit.
      ledger.pantry = ledger.pantry.filter(([home]) => home !== building.id);
      ledger.sales = ledger.sales.filter(([person]) => Math.floor(person / 32) !== building.id);
    }
    const carts = new Set(state.carts.map((cart) => cart.id));
    ledger.pauses = ledger.pauses.filter(([id]) => carts.has(id));
  }
  state.buildings = state.buildings.filter((b) => b.id !== building.id);
  routes.delete(state);

  return { ok: true, refundedWood };
}

export function toggleBuildingPause(state: GameState, buildingId: number): boolean {
  const b = state.buildings.find((item) => item.id === buildingId);
  if (!b || isGarden(b.type) || b.type === "house" || b.type === "road" || b.type === "kontor") return false;
  b.paused = !b.paused;
  return true;
}

export function extinguishFire(
  state: GameState,
  buildingId: number,
): { ok: boolean; reason?: "not_burning" | "not_enough_gold" } {
  const b = state.buildings.find((item) => item.id === buildingId);
  if (!b || !b.onFire) return { ok: false, reason: "not_burning" };
  if (state.gold < EMERGENCY_EXTINGUISH_COST) return { ok: false, reason: "not_enough_gold" };
  state.gold -= EMERGENCY_EXTINGUISH_COST;
  b.onFire = false;
  b.fireTicks = 0;
  state.stats.firesExtinguished += 1;
  pushNotice(state, "success", "fire_extinguished", undefined, { x: b.x, y: b.y });
  return { ok: true };
}

export function setTaxLevel(state: GameState, level: TaxLevel): void {
  state.taxLevel = level;
}

export function computeEconomySummary(state: GameState): EconomySummary {
  const backend = getSimulationBackend();
  if (backend) {
    const result = backend.computeEconomySummary(state);
    if (result) return result;
  }
  const populationByTier: Record<CitizenTier, number> = { 1: 0, 2: 0, 3: 0 };
  let taxIncome = 0;
  let upkeep = 0;
  const taxMult = TAX_MULTIPLIER[state.taxLevel];

  for (const b of state.buildings) {
    if (b.buildProgress < 100) continue;
    const def = BUILDING_DEFS[b.type];
    if (!b.paused) upkeep += def.upkeep;
    if (b.type === "house" && !b.onFire) {
      populationByTier[b.tier] += b.residents;
      const tierCfg = TIER_CONFIGS[b.tier];
      const sickFactor = b.sick ? 0.5 : 1.0;
      taxIncome += b.residents * tierCfg.taxPerResident * taxMult * sickFactor;
    }
  }

  const totalPopulation = populationByTier[1] + populationByTier[2] + populationByTier[3];
  const taxRounded = Math.round(taxIncome * (hasDiscovery(state, "markets") ? DISCOVERY_EFFECTS.marketsTaxRevenue : 1))
    + (state.neighborhood ? bonuses(state).taxPerCycle : 0);
  const prosperity = prosperitySummary(state).bonus;
  // Families retain most of a large operating surplus. Never take from
  // savings, trade or gifts, or turn a positive balance into a deficit.
  upkeep = operatingCosts(state.mode, upkeep);
  const balance = taxRounded + prosperity - upkeep;
  const residentShare = householdShare(state.mode, balance);

  return {
    taxIncomePerCycle: taxRounded,
    upkeepPerCycle: upkeep,
    prosperityPerCycle: prosperity,
    residentShare,
    netPerCycle: balance - residentShare,
    populationByTier,
    totalPopulation,
    storageCapacity: getStorageCapacity(state),
  };
}

export interface ProsperitySummary {
  /** Bread is in stock for Tavern and Gildehaus guests. */
  bread: boolean;
  /** Cider is in stock for Tavern and Gildehaus guests. */
  cider: boolean;
  /** Finished houses (not burning) within reach of an active Tavern. */
  tavernHouses: number;
  /** Finished houses (not burning) within reach of an active Gildehaus. */
  guildhallHouses: number;
  /** Extra gold per tax cycle, already part of `computeEconomySummary().netPerCycle`. */
  bonus: number;
}

interface ProsperityDetail extends ProsperitySummary {
  /** Houses served by a Tavern or a Gildehaus (each counted once). */
  servedHouses: number;
  /** Residents of those houses. */
  servedResidents: number;
}

export function prosperityDetail(state: GameState): ProsperityDetail {
  const backend = getSimulationBackend();
  if (backend) {
    const result = backend.computeProsperityDetail(state);
    if (result) return result;
  }
  const bread = state.goods.bread > 0;
  const cider = state.goods.cider > 0;
  const result: ProsperityDetail = {
    bread,
    cider,
    tavernHouses: 0,
    guildhallHouses: 0,
    bonus: 0,
    servedHouses: 0,
    servedResidents: 0,
  };
  const providers = state.buildings.filter(
    (b) => (b.type === "tavern" || b.type === "guildhall") && isActive(b),
  );
  if (providers.length === 0) return result;

  const goodsServed = (bread ? 1 : 0) + (cider ? 1 : 0);
  let bonus = 0;
  for (const house of state.buildings) {
    if (house.type !== "house" || house.buildProgress < 100 || house.onFire) continue;
    const hc = buildingCenter(house);
    let tavern = false;
    let guildhall = false;
    for (const p of providers) {
      const pc = buildingCenter(p);
      if (Math.hypot(pc.x - hc.x, pc.y - hc.y) > (BUILDING_DEFS[p.type].serviceRadius ?? 0)) continue;
      if (p.type === "tavern") tavern = true;
      else guildhall = true;
    }
    if (!tavern && !guildhall) continue;
    if (tavern) result.tavernHouses += 1;
    if (guildhall) result.guildhallHouses += 1;
    result.servedHouses += 1;
    result.servedResidents += house.residents;
    const rate =
      (tavern ? TAVERN_BONUS_BASE + TAVERN_BONUS_PER_TIER * house.tier : 0) +
      (guildhall ? GUILDHALL_BONUS_PER_TIER * house.tier : 0);
    bonus += house.residents * rate * goodsServed;
  }
  result.bonus = Math.round(bonus);
  return result;
}

/**
 * Optional late-game prosperity: houses near a Tavern or Gildehaus pay a bonus each
 * tax cycle for every prosperity good (bread, cider) in stock. Pure read of the state.
 */
export function prosperitySummary(state: GameState): ProsperitySummary {
  const { bread, cider, tavernHouses, guildhallHouses, bonus } = prosperityDetail(state);
  return { bread, cider, tavernHouses, guildhallHouses, bonus };
}

/** Optional transport and meal accounting for a town with individual shoppers. */
export interface TownServices {
  staffing(workplace: number): number;
  shops?(home: number): boolean;
  routeCarts(carts: Cart[], advance: (cart: Cart) => boolean, cartSpeed?: number): ReadonlySet<number>;
  shop(state: GameState): void;
  useMeals(needed: number): number;
  supplied(home: number): boolean;
}

export function stepSimulation(state: GameState, services?: TownServices): void {
  sampleStock(state); // Establish a fresh baseline after loading an archive.
  state.tick += 1;

  if (state.droughtTicksRemaining > 0) {
    state.droughtTicksRemaining -= 1;
    if (state.droughtTicksRemaining === 0) {
      pushNotice(state, "info", "drought_ended");
    }
  }

  updateConstruction(state);
  updateProduction(state, services);
  dispatchCarriers(state, services);
  updateCarts(state, services);
  services?.shop(state);
  updateHousesAndConsumption(state, services);
  updateProsperity(state);
  marketNoon(state);
  rememberTown(state);
  checkSupplies(state);
  updateIncidents(state);
  updateTraderShip(state);
  advanceHarborCharter(state);
  if (state.shipping) {
    const voyages = state.expedition?.charter === "sail" ? shippingSummary(state).voyages : 0;
    updateShipping(state);
    routeDividend(state, voyages);
  }
  if (state.expedition?.automatic && state.tick % 8 === 0) contribute(state, 12);

  if (state.tick % TAX_CYCLE_TICKS === 0) {
    const econ = computeEconomySummary(state);
    state.gold = Math.max(0, state.gold + econ.netPerCycle);
    if (econ.totalPopulation > state.stats.peakPopulation) {
      state.stats.peakPopulation = econ.totalPopulation;
    }
    if (state.gold < 80 && econ.netPerCycle < 0 && state.tick % (TAX_CYCLE_TICKS * 4) === 0) {
      pushNotice(state, "warning", "low_treasury");
    }
  }
  sampleStock(state);
}

function updateConstruction(state: GameState): void {
  for (const b of state.buildings) {
    if (b.buildProgress >= 100) continue;
    b.buildProgress = Math.min(100, b.buildProgress + 3.2);
  }
}

/** Field farms slow down while a drought lasts. */
const DROUGHT_EFFICIENCY: Partial<Record<BuildingType, number>> = {
  sheep_farm: 0.45,
  grain_farm: 0.45,
  orchard: 0.6,
};
export const DROUGHT_FARMS: ReadonlySet<BuildingType> = new Set(Object.keys(DROUGHT_EFFICIENCY) as BuildingType[]);

/** Workshops whose finished units are counted in `state.stats` (optional fields). */
const PRODUCTION_STATS: Partial<
  Record<BuildingType, "breadProduced" | "toolsProduced" | "ciderProduced">
> = {
  bakery: "breadProduced",
  smithy: "toolsProduced",
  cider_press: "ciderProduced",
};

function updateProduction(state: GameState, services?: TownServices): void {
  const extra = state.neighborhood && bonuses(state).production;
  for (const b of state.buildings) {
    if (b.buildProgress < 100) continue;
    const def = BUILDING_DEFS[b.type];
    if (!def.produces || !def.productionTicks) continue;

    if (b.paused || b.onFire) {
      b.efficiency = 0;
      continue;
    }

    const maxBuf = def.maxOutputBuffer ?? 4;
    if (b.outputBuffer >= maxBuf) {
      b.efficiency = 0;
      continue;
    }

    let efficiency = 1.0;

    if (b.type === "woodcutter") {
      efficiency = woodcutterEfficiency(state, b.x, b.y);
    } else if (state.droughtTicksRemaining > 0) {
      efficiency = DROUGHT_EFFICIENCY[b.type] ?? 1;
    }

    if (def.consumes) {
      if (b.inputBuffer < 1) {
        b.efficiency = 0;
        continue;
      }
    }

    if (b.type === "woodcutter" && hasDiscovery(state, "forestry")) efficiency *= DISCOVERY_EFFECTS.forestryWoodProduction;
    if (def.consumes && hasDiscovery(state, "craft")) efficiency *= DISCOVERY_EFFECTS.craftWorkshopProduction;
    if (state.expedition) efficiency *= expeditionYield(state, def.produces);
    if (def.consumes && state.story?.honors.craft !== undefined) efficiency *= 1.07;
    if (extra) efficiency *= 1 + (extra[def.produces] ?? 0);
    if (services) efficiency *= services.staffing(b.id);
    b.efficiency = efficiency;
    b.productionProgress += efficiency;

    if (b.productionProgress >= def.productionTicks) {
      if (def.consumes) {
        if (b.inputBuffer >= 1) {
          b.inputBuffer -= 1;
          recordFlow(state, def.consumes, "used", 1);
        } else {
          continue;
        }
      }
      b.productionProgress -= def.productionTicks;
      b.outputBuffer += 1;
      if (def.consumes && !state.story?.firsts.chain && ((state.stats.harborStage ?? 0) < 3 || state.story?.firsts.family))
        remember(state, "chain", b);
      recordFlow(state, def.produces, "made", 1);
      const stat = PRODUCTION_STATS[b.type];
      if (stat) state.stats[stat] = (state.stats[stat] ?? 0) + 1;
    }
  }
}

type PathCache = Map<string, GridPos[] | null>;

// Moves and paving preserve building IDs. Reuse paths only while the layout
// and street surfaces match, including cached failures for blocked workshops.
const routes = new WeakMap<GameState, {revision:number; paths:PathCache}>();

function distanceBetween(a: Building, b: Building): number {
  const ac = buildingCenter(a);
  const bc = buildingCenter(b);
  return Math.hypot(ac.x - bc.x, ac.y - bc.y);
}

/** Same answer as `distanceBetween(a, b) <= radius`, without measuring far buildings. */
function inReach(a: Building, b: Building, radius: number): boolean {
  const ac = (BUILDING_DEFS[a.type].footprint - 1) / 2;
  const bc = (BUILDING_DEFS[b.type].footprint - 1) / 2;
  return within(a.x + ac - (b.x + bc), a.y + ac - (b.y + bc), radius);
}

function cachedPath(
  state: GameState,
  cache: PathCache,
  from: Building,
  to: Building,
  maxCost?: number,
): GridPos[] | null {
  const key = `${from.id}>${to.id}:${maxCost ?? ""}`;
  const known = cache.get(key);
  if (known !== undefined) return known;
  const path = findBuildingPath(state, from, to, maxCost);
  const usable = path && path.length >= 2 ? path : null;
  cache.set(key, usable);
  return usable;
}

/**
 * Returns the first candidate in priority order that carriers can reach.
 */
function pickReachable(
  candidates: readonly Building[],
  pathFor: (candidate: Building) => GridPos[] | null,
): { target: Building; path: GridPos[] } | null {
  for (const target of candidates) {
    const path = pathFor(target);
    if (path) return { target, path };
  }
  return null;
}

function spawnCart(
  state: GameState,
  role: CarrierRole,
  home: Building,
  target: Building,
  good: GoodType,
  amount: number,
  path: GridPos[],
): void {
  state.carts.push({
    id: state.nextCartId++,
    role,
    homeBuildingId: home.id,
    targetBuildingId: target.id,
    good,
    amount,
    state: "to_target",
    path,
    pathIndex: 0,
    stepProgress: 0,
    x: path[0]!.x,
    y: path[0]!.y,
  });
}

function isActive(b: Building): boolean {
  return b.buildProgress >= 100 && !b.onFire && !b.paused;
}

function cartStep(state: GameState, next: GridPos): number {
  const id = getTile(state, next.x, next.y)?.buildingId;
  const road = id == null ? undefined : buildingById(state, id);
  if (road?.type !== "road") return CART_STEP_OFF_ROAD;
  return road.roadKind === "stone" ? CART_STEP_PAVED : CART_STEP_ON_ROAD;
}

// The same route cache supplies both ends of a comparison. Street edits
// invalidate the cached paths, so the estimate follows the new surface.
const travelTimes = new WeakMap<GridPos[], number>();
function travelTime(state: GameState, path: GridPos[]): number {
  const known = travelTimes.get(path);
  if (known !== undefined) return known;
  let time = 0;
  for (let i = 1; i < path.length; i++) time += 1 / cartStep(state, path[i]!);
  travelTimes.set(path, time);
  return time;
}

function dispatchCarriers(state: GameState, services?: TownServices): void {
  const hubs: Building[] = [];
  const cap = getStorageCapacity(state);
  const targetedBuild = new Set<number>();
  const targetedSupply = new Set<number>();
  const targetedCollect = new Set<number>();
  const targetedHouse = new Set<number>();
  const busy = new Set<number>();
  const cartsFrom = new Map<number, number>();
  for (let i = 0; i < state.carts.length; i++) {
    const c = state.carts[i]!;
    busy.add(c.homeBuildingId);
    cartsFrom.set(c.homeBuildingId, (cartsFrom.get(c.homeBuildingId) ?? 0) + 1);
    if (c.role === "build") targetedBuild.add(c.targetBuildingId);
    else if (c.role === "supply") targetedSupply.add(c.targetBuildingId);
    else if (c.role === "collect") targetedCollect.add(c.targetBuildingId);
    else if (c.role === "deliver_house") targetedHouse.add(c.targetBuildingId);
  }
  const revision = pathRevision(state);
  const previous = routes.get(state);
  const cache: PathCache = previous?.revision === revision ? previous.paths : new Map();
  if (previous?.paths !== cache) routes.set(state, {revision, paths:cache});
  const library = hasOperating(state, "library");

  // Sort the town by job once. Nothing opens, closes or finishes while carts are
  // sent out; only stock changes, so every check on stock below stays live.
  const unfinished: Building[] = [];
  const consumers: Building[] = [];
  const makers: Building[] = [];
  const housesAll: Building[] = [];
  const deliverHouses = (!services || services.shops) && state.tick % 24 === 0 &&
    (state.goods.fish > 0 || state.goods.cloth > 0 || state.goods.bread > 0 || state.goods.cider > 0);
  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i]!;
    if (b.type === "road") continue;
    if (b.buildProgress < 100) {
      unfinished.push(b);
      continue;
    }
    const active = !b.onFire && !b.paused;
    if ((b.type === "kontor" || b.type === "market") && active) hubs.push(b);
    if (deliverHouses && b.type === "house" && !b.onFire) housesAll.push(b);
    const def = BUILDING_DEFS[b.type];
    if (def.consumes !== undefined && active) consumers.push(b);
    if (def.produces) makers.push(b);
  }

  // 1. Direct producer -> workshop deliveries (Schaffarm -> Weberei, Kornfeld -> Mühle,
  //    Mühle -> Bäckerei, ...), nearest reachable producer of the needed good first.
  for (let i = 0; i < consumers.length; i++) {
    const workshop = consumers[i]!;
    if (workshop.inputBuffer >= SUPPLY_REQUEST_BELOW || targetedSupply.has(workshop.id)) continue;
    const good = BUILDING_DEFS[workshop.type].consumes!;
    const sources: Building[] = [];
    for (let j = 0; j < makers.length; j++) {
      const source = makers[j]!;
      if (
        source !== workshop &&
        BUILDING_DEFS[source.type].produces === good &&
        source.outputBuffer >= 1 &&
        !source.onFire &&
        inReach(source, workshop, DIRECT_SUPPLY_RANGE)
      ) {
        sources.push(source);
      }
    }
    if (!sources.length) continue;
    if (sources.length > 1) sources.sort((a, b) => distanceBetween(a, workshop) - distanceBetween(b, workshop));
    const pick = pickReachable(sources, (source) => cachedPath(state, cache, source, workshop, 64));
    if (!pick) continue;
    const source = pick.target;
    const take = Math.min(2, source.outputBuffer);
    source.outputBuffer -= take;
    targetedSupply.add(workshop.id);
    busy.add(source.id);
    spawnCart(state, "supply", source, workshop, good, take, pick.path);
  }

  // 1b. Workshops with their own carrier haul full loads to the nearest reachable hub,
  //     so a growing production district does not wait on Kontor and market carts.
  if (hubs.length > 0) {
    for (let i = 0; i < makers.length; i++) {
      const workshop = makers[i]!;
      const def = BUILDING_DEFS[workshop.type];
      if (!def.produces || !isActive(workshop) || busy.has(workshop.id)) continue;
      // Basic producers lend a hand when the market falls behind. Leave small
      // batches to collectors and never race a cart already on its way.
      if (workshop.outputBuffer < (def.ownCart ? OWN_CART_MIN_LOAD : 3)) continue;
      if (targetedCollect.has(workshop.id)) continue;
      const good = def.produces;
      if (state.goods[good] >= cap) continue;
      const near: Building[] = [];
      for (let j = 0; j < hubs.length; j++) {
        const hub = hubs[j]!;
        if (inReach(hub, workshop, BUILDING_DEFS[hub.type].serviceRadius ?? 16)) near.push(hub);
      }
      if (!near.length) continue;
      if (near.length > 1) near.sort((a, b) => distanceBetween(a, workshop) - distanceBetween(b, workshop));
      const pick = pickReachable(near, (hub) => cachedPath(state, cache, workshop, hub));
      if (!pick) continue;
      const take = Math.min(OWN_CART_MAX_LOAD, workshop.outputBuffer);
      workshop.outputBuffer -= take;
      busy.add(workshop.id);
      spawnCart(state, "supply", workshop, pick.target, good, take, pick.path);
    }
  }

  // A hub sends at most one cart per tick, after its own count has been read.
  const available = hubs.filter(hub => {
    const maxCarts = (BUILDING_DEFS[hub.type].maxCarts ?? 3) + (hub.type === "kontor" && state.story?.honors.study !== undefined ? 2 : 0) + (hub.type === "kontor" && library ? DISCOVERY_EFFECTS.libraryKontorCarts : 0);
    return (cartsFrom.get(hub.id) ?? 0) < maxCarts;
  });
  if (!available.length) return;
  const activeConsumers = consumers.filter(
    (b) => b.inputBuffer < SUPPLY_REQUEST_BELOW && !targetedSupply.has(b.id),
  );
  const activeProducers = makers.filter(
    (b) => b.outputBuffer > 0 && !targetedCollect.has(b.id),
  );
  for (let index = 0; index < available.length; index++) {
    const hub = available[index]!;
    const radius = BUILDING_DEFS[hub.type].serviceRadius ?? 16;
    const fromHub = (target: Building): GridPos[] | null => {
      const path = cachedPath(state, cache, hub, target);
      if (!path || !services) return path;
      const time = travelTime(state, path);
      // Freight districts share inventory. Let a closer depot with a free
      // cart serve this stop. Compare reachable paths, including both doors.
      for (let i = index + 1; i < available.length; i++) {
        const other = available[i]!;
        const reach = (BUILDING_DEFS[other.type].serviceRadius ?? 16) + (target.buildProgress < 100 ? 3 : 0);
        if (!inReach(other, target, reach)) continue;
        const alt = cachedPath(state, cache, other, target);
        if (alt && travelTime(state, alt) < time) return null;
      }
      return path;
    };

    // 2. Send planks to active Baustellen, nearest first
    if (unfinished.length) {
      const sites: Building[] = [];
      for (let i = 0; i < unfinished.length; i++) {
        const b = unfinished[i]!;
        if (!targetedBuild.has(b.id) && inReach(hub, b, radius + 3)) sites.push(b);
      }
      if (sites.length) {
        if (sites.length > 1) sites.sort((a, b) => distanceBetween(hub, a) - distanceBetween(hub, b));
        const site = pickReachable(sites, fromHub);
        if (site) {
          targetedBuild.add(site.target.id);
          spawnCart(state, "build", hub, site.target, "wood", 1, site.path);
          continue;
        }
      }
    }

    // 3. Supply raw goods from storage to the hungriest reachable workshop
    if (activeConsumers.length) {
      const workshops: Building[] = [];
      for (let i = 0; i < activeConsumers.length; i++) {
        const b = activeConsumers[i]!;
        if (
          !targetedSupply.has(b.id) &&
          state.goods[BUILDING_DEFS[b.type].consumes!] >= 1 &&
          inReach(hub, b, radius)
        ) {
          workshops.push(b);
        }
      }
      if (workshops.length) {
        if (workshops.length > 1) {
          workshops.sort((a, b) => a.inputBuffer - b.inputBuffer || distanceBetween(hub, a) - distanceBetween(hub, b));
        }
        const workshop = pickReachable(workshops, fromHub);
        if (workshop) {
          const input = BUILDING_DEFS[workshop.target.type].consumes!;
          const take = Math.min(2, state.goods[input]);
          state.goods[input] -= take;
          targetedSupply.add(workshop.target.id);
          spawnCart(state, "supply", hub, workshop.target, input, take, workshop.path);
          continue;
        }
      }
    }

    // 4. Collect finished goods: fullest reachable producer first
    if (activeProducers.length) {
      const producers: Building[] = [];
      for (let i = 0; i < activeProducers.length; i++) {
        const b = activeProducers[i]!;
        if (
          !targetedCollect.has(b.id) &&
          state.goods[BUILDING_DEFS[b.type].produces!] < cap &&
          inReach(hub, b, radius)
        ) {
          producers.push(b);
        }
      }
      if (producers.length) {
        if (producers.length > 1) {
          producers.sort(
            (a, b) => Number(state.goods[BUILDING_DEFS[b.type].produces!] < 4)
              - Number(state.goods[BUILDING_DEFS[a.type].produces!] < 4)
              || b.outputBuffer - a.outputBuffer || distanceBetween(hub, a) - distanceBetween(hub, b),
          );
        }
        const producer = pickReachable(producers, fromHub);
        if (producer) {
          const good = BUILDING_DEFS[producer.target.type].produces!;
          targetedCollect.add(producer.target.id);
          spawnCart(state, "collect", hub, producer.target, good, 0, producer.path);
          continue;
        }
      }
    }

    // 5. Shoppers carry food. Homes without a shopping route still receive
    // market carts, and cloth and cider continue to travel by cart.
    if (deliverHouses && housesAll.length) {
      const houses: Building[] = [];
      for (let i = 0; i < housesAll.length; i++) {
        const b = housesAll[i]!;
        if (!targetedHouse.has(b.id) && inReach(hub, b, radius)) houses.push(b);
      }
      if (houses.length > 0) {
        const pick = randomInt(state.rngState, 0, houses.length - 1);
        state.rngState = pick.nextState;
        const house = houses[pick.value];
        const path = house ? fromHub(house) : null;
        if (house && path) {
          let good = houseDeliveryGood(state, house);
          if (services?.shops?.(house.id) && (good === "fish" || good === "bread")) {
            if (house.tier >= 2 && state.goods.cloth > 0) good = "cloth";
            else if (state.goods.cider > 0) good = "cider";
            else continue;
          }
          targetedHouse.add(house.id);
          spawnCart(state, "deliver_house", hub, house, good, 1, path);
        }
      }
    }
  }
}

/**
 * Which good a visible market cart brings to a house. Classic towns keep the old
 * choice (cloth for settlers, otherwise fish); every third beat a house may get bread
 * or cider instead when there is some in stock. Costs no randomness.
 */
function houseDeliveryGood(state: GameState, house: Building): GoodType {
  const treats = PROSPERITY_GOODS.filter((g) => state.goods[g] > 0);
  const beat = Math.floor(state.tick / 24) + house.id;
  if (treats.length > 0 && beat % 3 === 0) {
    return treats[Math.floor(beat / 3) % treats.length]!;
  }
  if (house.tier >= 2 && state.goods.cloth > 0) return "cloth";
  if (state.goods.fish > 0 || treats.length === 0) return "fish";
  return treats[0]!;
}

function isHub(b: Building | undefined): boolean {
  return b?.type === "kontor" || b?.type === "market";
}

function updateCarts(state: GameState, services?: TownServices): void {
  const cap = getStorageCapacity(state);
  const surviving = [];
  const cartSpeed = (hasDiscovery(state, "axles") ? DISCOVERY_EFFECTS.axlesCarrierSpeed : 1)
    * (1 + (state.neighborhood ? bonuses(state).cartSpeed : 0) + .05*(state.story?.works?.academy??0));

  // The dispatcher can project a copy through the same movement rules.
  // Only a real arrival below transfers cargo or reverses a route.
  function advance(cart: Cart): boolean {
    const nextPos = cart.path[cart.pathIndex + 1]!;
    cart.stepProgress += cartStep(state, nextPos) * cartSpeed;

    while (cart.stepProgress >= 1 && cart.pathIndex < cart.path.length - 1) {
      cart.stepProgress -= 1;
      cart.pathIndex += 1;
    }

    const posA = cart.path[cart.pathIndex];
    const posB = cart.path[cart.pathIndex + 1];

    if (!posA) throw Error("Missing cart position");
    cart.x = posB ? posA.x + (posB.x - posA.x) * cart.stepProgress : posA.x;
    cart.y = posB ? posA.y + (posB.y - posA.y) * cart.stepProgress : posA.y;
    return !posB;
  }

  const allowed = services?.routeCarts(state.carts, advance, cartSpeed);
  for (const cart of state.carts) {
    if (!cart.path[cart.pathIndex] || !cart.path[cart.pathIndex + 1]) continue;
    if (allowed && !allowed.has(cart.id)) {
      surviving.push(cart);
      continue;
    }
    if (advance(cart)) {
      if (cart.state === "to_target") {
        const target = buildingById(state, cart.targetBuildingId);
        if (cart.role === "collect") {
          // Only pick up what storage can take; the rest waits at the producer.
          const room = Math.max(0, cap - state.goods[cart.good]);
          if (target && target.outputBuffer > 0 && room > 0) {
            const pickup = Math.min(2, target.outputBuffer, room);
            target.outputBuffer -= pickup;
            cart.amount = pickup;
          }
        } else if (cart.role === "supply" && isHub(target)) {
          // A workshop's own carrier unloads into the shared warehouse.
          const room = Math.max(0, cap - state.goods[cart.good]);
          const accepted = Math.min(room, cart.amount);
          state.goods[cart.good] += accepted;
          cart.amount -= accepted;
          if (accepted > 0) state.stats.deliveriesCompleted += 1;
        } else if (cart.role === "supply") {
          if (target && target.buildProgress >= 100) {
            const accepted = Math.max(
              0,
              Math.min(cart.amount, INPUT_BUFFER_CAPACITY - target.inputBuffer),
            );
            target.inputBuffer += accepted;
            cart.amount -= accepted;
            if (accepted > 0) state.stats.deliveriesCompleted += 1;
          }
          // Anything not accepted rides back home instead of vanishing.
        } else if (cart.role === "build") {
          if (target && target.buildProgress < 100) {
            target.buildProgress = Math.min(100, target.buildProgress + 55);
            state.stats.deliveriesCompleted += 1;
          }
          cart.amount = 0;
        } else if (cart.role === "deliver_house") {
          state.stats.deliveriesCompleted += 1;
          cart.amount = 0;
        }

        cart.state = "to_home";
        cart.path = [...cart.path].reverse();
        cart.pathIndex = 0;
        cart.stepProgress = 0;
        surviving.push(cart);
      } else if (cart.amount > 0) {
        const home = buildingById(state, cart.homeBuildingId);
        if (cart.role === "collect" || isHub(home)) {
          // A market may be under repair while a loaded cart is on its way.
          const room = Math.max(0, cap - state.goods[cart.good]);
          state.goods[cart.good] += Math.min(room, cart.amount);
          if (cart.role === "collect") state.stats.deliveriesCompleted += 1;
        } else if (home) {
          home.outputBuffer += cart.amount;
        }
      }
    } else {
      surviving.push(cart);
    }
  }

  state.carts = surviving;
}

function updateHousesAndConsumption(state: GameState, services?: TownServices): void {
  const houses = state.buildings.filter((b) => b.type === "house" && b.buildProgress >= 100);
  settleNeighbors(state, houses.filter(residentHome));
  if (houses.length === 0) return;
  if (!state.stats.peakPopulation && !state.story?.firsts.family) {
    // A house opens with two residents, including when a cart finishes construction.
    const occupied = houses.find(b => b.residents > 0 && !b.onFire);
    if (occupied) remember(state,"family",occupied);
  }

  const morale = (state.neighborhood ? bonuses(state).satisfaction : 0) + (state.story?.honors.garden !== undefined ? 5 : 0);
  const consumeNow = state.tick % CONSUMPTION_TICKS === 0;
  let totalPop = 0;
  let clothConsumersPop = 0;
  for (const h of houses) {
    totalPop += h.residents;
    if (h.tier >= 2) clothConsumersPop += h.residents;
  }

  if (consumeNow && totalPop > 0) {
    // Rounded (not ceiled) so one farm chain feeds the population it was sized for.
    const meals = householdDemand("fish", totalPop);
    const fishNeeded = meals - (services?.useMeals(meals) ?? 0);
    recordFlow(state, "fish", "used", Math.min(state.goods.fish, fishNeeded));
    state.goods.fish = Math.max(0, state.goods.fish - fishNeeded);
    if (clothConsumersPop > 0) {
      const clothNeeded = householdDemand("cloth", clothConsumersPop);
      recordFlow(state, "cloth", "used", Math.min(state.goods.cloth, clothNeeded));
      state.goods.cloth = Math.max(0, state.goods.cloth - clothNeeded);
    }
  }

  const hasCloth = state.goods.cloth > 0;
  const taxMod = TAX_HAPPINESS_MODIFIER[state.taxLevel];
  const gardens = gardenCoverage(state);
  const access = streetNetwork(state);
  const nearDepot = serviceCoverage(state, "market", "kontor");
  const nearChapel = serviceCoverage(state, "chapel");
  const nearSchool = serviceCoverage(state, "school");

  for (const house of houses) {
    if (house.onFire) {
      house.satisfaction = Math.max(0, house.satisfaction - 4);
      continue;
    }

    const hasFish = state.goods.fish > 0 || services?.supplied(house.id);
    const cfg = TIER_CONFIGS[house.tier];
    const hc = buildingCenter(house);
    const hasMarket = nearDepot(hc.x, hc.y);
    const hasChapel = nearChapel(hc.x, hc.y);

    let score = 35 + morale + taxMod + streetBonus(access(house)) + gardens(house).bonus;
    if (nearSchool(hc.x, hc.y)) score += DISCOVERY_EFFECTS.schoolSatisfaction;
    if (hasMarket) score += 25;
    if (hasFish) score += 25;
    else score -= 22;

    if (house.tier >= 2) {
      if (hasCloth) score += 15;
      else score -= 18;
      if (hasChapel) score += 12;
      else score -= 14;
    } else if (hasChapel) {
      score += 8;
    }

    if (house.sick) score -= 20;
    house.satisfaction = Math.max(0, Math.min(100, score));

    if (state.tick % 16 === 0) {
      if (house.satisfaction >= 60 && house.residents < cfg.maxResidents) {
        house.residents += 1;
      } else if (house.satisfaction < 35 && house.residents > 1) {
        house.residents -= 1;
      }
    }

    const canUpgradeTier1 =
      house.tier === 1 &&
      house.residents >= cfg.maxResidents &&
      hasMarket &&
      hasFish &&
      house.satisfaction >= UPGRADE_SATISFACTION[1];

    const canUpgradeTier2 =
      house.tier === 2 &&
      house.residents >= cfg.maxResidents &&
      hasMarket &&
      hasFish &&
      hasCloth &&
      hasChapel &&
      house.satisfaction >= UPGRADE_SATISFACTION[2];

    if ((canUpgradeTier1 || canUpgradeTier2) && cfg.upgradeCost && cfg.upgradeTicksRequired) {
      // Holds at the threshold while waiting for wood/tools instead of growing forever.
      house.upgradeProgress = Math.min(cfg.upgradeTicksRequired, house.upgradeProgress + 1);
      if (house.upgradeProgress >= cfg.upgradeTicksRequired) {
        const { wood, tools } = cfg.upgradeCost;
        if (state.goods.wood >= wood && state.goods.tools >= tools) {
          recordFlow(state, "wood", "used", wood);
          recordFlow(state, "tools", "used", tools);
          state.goods.wood -= wood;
          state.goods.tools -= tools;
          house.tier = (house.tier + 1) as CitizenTier;
          house.upgradeProgress = 0;
          if (!state.stats.upgradesCompleted) remember(state, "upgrade", house);
          state.stats.upgradesCompleted += 1;
          pushNotice(
            state,
            "success",
            house.tier === 2 ? "upgrade_settlers" : "upgrade_citizens",
            undefined,
            { x: house.x, y: house.y },
          );
        }
      }
    } else {
      // Brief supply gaps slow an upgrade without resetting it.
      house.upgradeProgress = Math.max(0, house.upgradeProgress - 0.5);
    }
  }
}

/**
 * Tavern and Gildehaus guests eat bread and drink cider on the household beat, and
 * now and then the town holds a festival that serves both and pays a one-time gift.
 * Does nothing (and costs nothing) in a town without these services.
 */
function updateProsperity(state: GameState): void {
  const consumeNow = state.tick % CONSUMPTION_TICKS === 0;
  const festivalNow = state.tick % FESTIVAL_INTERVAL_TICKS === 0;
  if (!consumeNow && !festivalNow) return;
  const detail = prosperityDetail(state);
  if (detail.servedResidents <= 0) return;

  if (consumeNow) {
    const needed = hospitalityDemand(detail.servedResidents);
    for (const good of PROSPERITY_GOODS) {
      // Set the first table before the tavern serves its regular guests. The
      // goods remain in the warehouse, so players can still trade them away.
      const reserved = !state.stats.festivals && detail.servedHouses >= FESTIVAL_MIN_HOUSES ? FESTIVAL_GOODS : 0;
      const served = Math.min(needed, Math.max(0, state.goods[good] - reserved));
      recordFlow(state, good, "used", served);
      state.goods[good] -= served;
    }
  }

  if (
    festivalNow &&
    detail.servedHouses >= FESTIVAL_MIN_HOUSES &&
    state.goods.bread >= FESTIVAL_GOODS &&
    state.goods.cider >= FESTIVAL_GOODS
  ) {
    for (const good of PROSPERITY_GOODS) recordFlow(state, good, "used", FESTIVAL_GOODS);
    state.goods.bread -= FESTIVAL_GOODS;
    state.goods.cider -= FESTIVAL_GOODS;
    const gold = festivalReward(detail.servedHouses) + 60*(state.story?.works?.garden??0) + (state.neighborhood ? bonuses(state).festivalGold : 0);
    state.gold += gold;
    state.stats.festivals = (state.stats.festivals ?? 0) + 1;
    const host =
      state.buildings.find((b) => b.type === "guildhall" && isActive(b)) ??
      state.buildings.find((b) => b.type === "tavern" && isActive(b));
    if (state.stats.festivals === 1) remember(state, "festival", host);
    pushNotice(state, "success", "festival", { gold }, host ? buildingCenter(host) : undefined);
  }
}

/** One-time festival gift in gold for a town with this many served houses. */
export function festivalReward(servedHouses: number): number {
  return Math.min(200, 30 + 5 * Math.max(0, Math.floor(servedHouses)));
}

function updateIncidents(state: GameState): void {
  for (const b of state.buildings) {
    if (!b.onFire && !b.sick) continue;
    const bc = buildingCenter(b);
    if (b.onFire) {
      const outcome = updateFire(state, b, isCoveredBy(state, bc.x, bc.y, "fire_station"));
      if (outcome === "extinguished") {
        pushNotice(state, "success", "fire_put_out_by_station", undefined, bc);
      } else if (outcome === "recovering") {
        pushNotice(state, "info", "fire_rebuilding", undefined, bc);
      }
    }

    if (b.sick) {
      const coveredByHealer = isCoveredBy(state, bc.x, bc.y, "healer");
      b.sickTicks += coveredByHealer ? 4 : 1;
      if ((coveredByHealer && b.sickTicks >= 20) || b.sickTicks >= 180) {
        b.sick = false;
        b.sickTicks = 0;
        if (coveredByHealer) {
          pushNotice(state, "success", "illness_cured", undefined, { x: b.x, y: b.y });
        }
      }
    }
  }

  if (state.tick < MIN_INCIDENT_GRACE_TICKS) return;
  if (quietUntil(state) || state.tick - state.lastIncidentTick < MIN_TICKS_BETWEEN_INCIDENTS) return;
  if (state.tick % 40 !== 0) return;

  if (!canStartIncident(state)) return;
  const houses = state.buildings.filter((b) => b.type === "house" && b.buildProgress >= 100);

  const r1 = nextRandom(state.rngState);
  state.rngState = r1.nextState;
  if (r1.value > 0.24) return;

  const rType = nextRandom(state.rngState);
  state.rngState = rType.nextState;

  const protectedFromFire = serviceCoverage(state, "fire_station");
  const nearHealer = serviceCoverage(state, "healer");
  const uncoveredFlammable = state.buildings.filter((b) => {
    if (b.buildProgress < 100 || !BUILDING_DEFS[b.type].flammable || b.onFire) return false;
    const bc = buildingCenter(b);
    return !protectedFromFire(bc.x, bc.y);
  });
  const uncoveredHigherHouses = houses.filter((h) => {
    if (h.tier < 2 || h.sick || h.onFire) return false;
    const hc = buildingCenter(h);
    return !nearHealer(hc.x, hc.y);
  });
  const hasFieldFarm = state.buildings.some(
    (b) => DROUGHT_FARMS.has(b.type) && b.buildProgress >= 100,
  );

  if (rType.value < 0.5 && uncoveredFlammable.length > 0) {
    const pick = randomInt(state.rngState, 0, uncoveredFlammable.length - 1);
    state.rngState = pick.nextState;
    const target = uncoveredFlammable[pick.value];
    if (target) {
      target.onFire = true;
      target.fireTicks = 0;
      state.lastIncidentTick = state.tick;
      pushNotice(state, "danger", "fire_started", undefined, { x: target.x, y: target.y });
    }
  } else if (rType.value < 0.8 && uncoveredHigherHouses.length > 0) {
    const pick = randomInt(state.rngState, 0, uncoveredHigherHouses.length - 1);
    state.rngState = pick.nextState;
    const target = uncoveredHigherHouses[pick.value];
    if (target) {
      target.sick = true;
      target.sickTicks = 0;
      state.lastIncidentTick = state.tick;
      pushNotice(state, "warning", "illness_started", undefined, { x: target.x, y: target.y });
    }
  } else if (hasFieldFarm && state.droughtTicksRemaining === 0) {
    state.droughtTicksRemaining = 100;
    state.lastIncidentTick = state.tick;
    pushNotice(state, "warning", "drought_started");
  }
}

function updateTraderShip(state: GameState): void {
  const kontor = getKontor(state);
  if (!kontor) return;

  state.trader.phaseTicks += 1;

  switch (state.trader.phase) {
    case "away": {
      if (state.trader.phaseTicks >= TRADER_AWAY_TICKS) {
        state.trader.phase = "approaching";
        Object.assign(state.trader, merchantPosition(state, "approaching", 0));
        state.trader.phaseTicks = 0;
        for (const good of ALL_GOODS) {
          state.trader.stock[good] = TRADER_STOCK[good];
        }
      }
      break;
    }
    case "approaching": {
      const t = Math.min(1, state.trader.phaseTicks / TRADER_APPROACH_TICKS);
      Object.assign(state.trader, merchantPosition(state, "approaching", t));
      if (state.trader.phaseTicks >= TRADER_APPROACH_TICKS) {
        state.trader.phase = "docked";
        state.trader.phaseTicks = 0;
        openHarborVisit(state);
        pushNotice(state, "info", "trader_arrived", undefined, { x: kontor.x + 1, y: kontor.y + 1 });
        const trades = runTradeRules(state);
        if (trades) {
          pushNotice(state, "info", "trader_rules", { ...trades.moved, gold: trades.gold }, { x: kontor.x + 1, y: kontor.y + 1 });
        }
      }
      break;
    }
    case "docked": {
      Object.assign(state.trader, merchantPosition(state, "approaching", 1));
      ensureHarborOrder(state);
      if (state.trader.phaseTicks >= TRADER_DOCK_TICKS) {
        state.trader.phase = "departing";
        state.trader.phaseTicks = 0;
        closeHarborVisit(state);
        pushNotice(state, "info", "trader_departed");
      }
      break;
    }
    case "departing": {
      const t = Math.min(1, state.trader.phaseTicks / TRADER_DEPART_TICKS);
      Object.assign(state.trader, merchantPosition(state, "departing", t));
      if (state.trader.phaseTicks >= TRADER_DEPART_TICKS) {
        state.trader.phase = "away";
        state.trader.phaseTicks = 0;
      }
      break;
    }
  }
}
