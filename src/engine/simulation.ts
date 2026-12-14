import {
  ALL_GOODS,
  BASE_STORAGE_CAPACITY,
  BUILDING_DEFS,
  EMERGENCY_EXTINGUISH_COST,
  TAX_CYCLE_TICKS,
  TAX_HAPPINESS_MODIFIER,
  TAX_MULTIPLIER,
  TIER_CONFIGS,
  TRADER_PRICES,
} from "./buildings.ts";
import { DEFAULT_MAP_SIZE, generateIsland } from "./mapgen.ts";
import { buildingCenter, findBuildingPath, getTile, isLandTile, isWaterTile } from "./pathfinding.ts";
import { nextRandom, randomInt } from "./rng.ts";
import type {
  AdvisorNotice,
  Building,
  BuildingType,
  CitizenTier,
  EconomySummary,
  GameState,
  GoodType,
  GridPos,
  NoticeSeverity,
  PlacementError,
  TaxLevel,
} from "./types.ts";

const MAX_NOTICES = 14;
const CART_STEP_ON_ROAD = 0.68; // fast crisp movement along 1x1 Anno streets
const CART_STEP_OFF_ROAD = 0.32;
const TRADER_APPROACH_TICKS = 48;
const TRADER_DOCK_TICKS = 140;
const TRADER_DEPART_TICKS = 48;
const TRADER_AWAY_TICKS = 160;
const FIRE_BURN_DOWN_TICKS = 140;
const MIN_INCIDENT_GRACE_TICKS = 220;
const MIN_TICKS_BETWEEN_INCIDENTS = 200;

export function createInitialState(seed = 1492, size = DEFAULT_MAP_SIZE): GameState {
  const island = generateIsland(seed, size);

  const state: GameState = {
    version: 3,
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
      wood: 38,
      tools: 24,
      fish: 16,
      wool: 0,
      cloth: 0,
    },
    gold: 2400,
    taxLevel: "normal",
    trader: {
      phase: "away",
      x: Math.max(1, island.kontorPos.x - 12),
      y: Math.min(size - 2, island.kontorPos.y + 6),
      phaseTicks: 60,
      stock: {
        wood: 20,
        tools: 12,
        fish: 10,
        wool: 10,
        cloth: 8,
      },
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
    },
  };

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

function createBuildingInternal(
  state: GameState,
  type: BuildingType,
  x: number,
  y: number,
  instant = false,
): Building {
  const id = state.nextBuildingId++;
  const fp = BUILDING_DEFS[type].footprint;
  const completed = instant || type === "road" || type === "kontor";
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

export function pushNotice(
  state: GameState,
  severity: NoticeSeverity,
  code: string,
  params?: Record<string, string | number>,
  focusPos?: GridPos,
): AdvisorNotice {
  const notice: AdvisorNotice = {
    id: state.nextNoticeId++,
    tick: state.tick,
    severity,
    code,
    params,
    focusPos,
  };
  state.notices.unshift(notice);
  if (state.notices.length > MAX_NOTICES) {
    state.notices.length = MAX_NOTICES;
  }
  return notice;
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

export function isWithinTerritory(state: GameState, x: number, y: number, footprint = 1): boolean {
  const cx = x + (footprint - 1) / 2;
  const cy = y + (footprint - 1) / 2;
  for (const b of state.buildings) {
    if (b.buildProgress < 100) continue;
    const def = BUILDING_DEFS[b.type];
    if (def.influenceRadius !== undefined) {
      const bc = buildingCenter(b);
      if (Math.hypot(bc.x - cx, bc.y - cy) <= def.influenceRadius) return true;
    }
  }
  return false;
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

export function getStorageCapacity(state: GameState): number {
  let cap = BASE_STORAGE_CAPACITY;
  for (const b of state.buildings) {
    if (b.buildProgress < 100) continue;
    const bonus = BUILDING_DEFS[b.type].storageBonus ?? 0;
    if (b.type !== "kontor") {
      cap += bonus;
    }
  }
  return cap;
}

export function canPlaceBuilding(
  state: GameState,
  type: BuildingType,
  x: number,
  y: number,
): { ok: true } | { ok: false; reason: PlacementError } {
  const def = BUILDING_DEFS[type];
  if (!def.buildable) return { ok: false, reason: "cannot_build_type" };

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
  if (!isWithinTerritory(state, x, y, fp)) {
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
  state.goods.wood -= def.cost.wood;
  state.goods.tools -= def.cost.tools;

  const building = createBuildingInternal(state, type, x, y, false);
  return { ok: true, building };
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
  const refundedWood = Math.floor(def.cost.wood / 2);
  const cap = getStorageCapacity(state);
  state.goods.wood = Math.min(cap, state.goods.wood + refundedWood);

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
  state.buildings = state.buildings.filter((b) => b.id !== building.id);

  return { ok: true, refundedWood };
}

export function toggleBuildingPause(state: GameState, buildingId: number): boolean {
  const b = state.buildings.find((item) => item.id === buildingId);
  if (!b || b.type === "house" || b.type === "road" || b.type === "kontor") return false;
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

export function tradeWithMerchant(
  state: GameState,
  action: "buy" | "sell",
  good: GoodType,
  amount: number,
): { ok: boolean; reason?: "trader_away" | "not_enough_gold" | "not_enough_goods" | "storage_full" } {
  if (state.trader.phase !== "docked") return { ok: false, reason: "trader_away" };
  const qty = Math.max(1, Math.floor(amount));
  const price = TRADER_PRICES[good];
  const cap = getStorageCapacity(state);

  if (action === "buy") {
    const available = state.trader.stock[good];
    const actualQty = Math.min(qty, available);
    if (actualQty <= 0) return { ok: false, reason: "not_enough_goods" };
    if (state.goods[good] >= cap) return { ok: false, reason: "storage_full" };
    const room = Math.min(actualQty, cap - state.goods[good]);
    const totalCost = room * price.buy;
    if (state.gold < totalCost) return { ok: false, reason: "not_enough_gold" };

    state.gold -= totalCost;
    state.goods[good] += room;
    state.trader.stock[good] -= room;
    state.stats.tradesCompleted += 1;
    return { ok: true };
  } else {
    if (state.goods[good] < qty) return { ok: false, reason: "not_enough_goods" };
    state.goods[good] -= qty;
    state.gold += qty * price.sell;
    state.trader.stock[good] += qty;
    state.stats.tradesCompleted += 1;
    return { ok: true };
  }
}

export function computeEconomySummary(state: GameState): EconomySummary {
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
  const taxRounded = Math.round(taxIncome);

  return {
    taxIncomePerCycle: taxRounded,
    upkeepPerCycle: upkeep,
    netPerCycle: taxRounded - upkeep,
    populationByTier,
    totalPopulation,
    storageCapacity: getStorageCapacity(state),
  };
}

export function stepSimulation(state: GameState): void {
  state.tick += 1;

  if (state.droughtTicksRemaining > 0) {
    state.droughtTicksRemaining -= 1;
    if (state.droughtTicksRemaining === 0) {
      pushNotice(state, "info", "drought_ended");
    }
  }

  updateConstruction(state);
  updateProduction(state);
  dispatchCarriers(state);
  updateCarts(state);
  updateHousesAndConsumption(state);
  updateIncidents(state);
  updateTraderShip(state);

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
}

function updateConstruction(state: GameState): void {
  for (const b of state.buildings) {
    if (b.buildProgress >= 100) continue;
    b.buildProgress = Math.min(100, b.buildProgress + 3.2);
  }
}

function updateProduction(state: GameState): void {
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
      const c = buildingCenter(b);
      const trees = countNearbyForest(state, c.x, c.y, def.workRadius ?? 6);
      efficiency = Math.min(1, Math.max(0.25, trees / 14));
    } else if (b.type === "sheep_farm" && state.droughtTicksRemaining > 0) {
      efficiency = 0.45;
    }

    if (def.consumes) {
      if (b.inputBuffer < 1) {
        b.efficiency = 0;
        continue;
      }
    }

    b.efficiency = efficiency;
    b.productionProgress += efficiency;

    if (b.productionProgress >= def.productionTicks) {
      if (def.consumes) {
        if (b.inputBuffer >= 1) {
          b.inputBuffer -= 1;
        } else {
          continue;
        }
      }
      b.productionProgress -= def.productionTicks;
      b.outputBuffer += 1;
    }
  }
}

function dispatchCarriers(state: GameState): void {
  const hubs = state.buildings.filter(
    (b) =>
      (b.type === "kontor" || b.type === "market") &&
      b.buildProgress >= 100 &&
      !b.onFire &&
      !b.paused,
  );
  const cap = getStorageCapacity(state);
  const targetedByRole = new Set(state.carts.map((c) => `${c.role}:${c.targetBuildingId}`));

  // 1. Direct Schaffarm -> Weberei physical wool delivery
  const weaversNeedingWool = state.buildings.filter(
    (b) =>
      b.type === "weaver" &&
      b.buildProgress >= 100 &&
      !b.paused &&
      !b.onFire &&
      b.inputBuffer < 3 &&
      !targetedByRole.has(`supply:${b.id}`),
  );
  for (const weaver of weaversNeedingWool) {
    const wc = buildingCenter(weaver);
    let bestFarm: Building | null = null;
    let bestDist = Infinity;
    for (const farm of state.buildings) {
      if (farm.type !== "sheep_farm" || farm.outputBuffer < 1) continue;
      const fc = buildingCenter(farm);
      const d = Math.hypot(fc.x - wc.x, fc.y - wc.y);
      if (d <= 16 && d < bestDist) {
        bestDist = d;
        bestFarm = farm;
      }
    }
    if (bestFarm) {
      const path = findBuildingPath(state, bestFarm, weaver, 64);
      if (path && path.length >= 2) {
        const take = Math.min(2, bestFarm.outputBuffer);
        bestFarm.outputBuffer -= take;
        targetedByRole.add(`supply:${weaver.id}`);
        state.carts.push({
          id: state.nextCartId++,
          role: "supply",
          homeBuildingId: bestFarm.id,
          targetBuildingId: weaver.id,
          good: "wool",
          amount: take,
          state: "to_target",
          path,
          pathIndex: 0,
          stepProgress: 0,
          x: path[0]!.x,
          y: path[0]!.y,
        });
      }
    }
  }

  for (const hub of hubs) {
    const maxCarts = BUILDING_DEFS[hub.type].maxCarts ?? 3;
    const activeFromHub = state.carts.filter((c) => c.homeBuildingId === hub.id).length;
    if (activeFromHub >= maxCarts) continue;

    const hubC = buildingCenter(hub);
    const radius = BUILDING_DEFS[hub.type].serviceRadius ?? 16;

    // 2. Send planks to active Baustelle
    const site = state.buildings.find((b) => {
      if (b.buildProgress >= 100 || targetedByRole.has(`build:${b.id}`)) return false;
      const bc = buildingCenter(b);
      return Math.hypot(hubC.x - bc.x, hubC.y - bc.y) <= radius + 3;
    });
    if (site) {
      const path = findBuildingPath(state, hub, site);
      if (path && path.length >= 2) {
        targetedByRole.add(`build:${site.id}`);
        state.carts.push({
          id: state.nextCartId++,
          role: "build",
          homeBuildingId: hub.id,
          targetBuildingId: site.id,
          good: "wood",
          amount: 1,
          state: "to_target",
          path,
          pathIndex: 0,
          stepProgress: 0,
          x: path[0]!.x,
          y: path[0]!.y,
        });
        continue;
      }
    }

    // 3. Supply wool from storage to Weaver
    const weaver = state.buildings.find((b) => {
      if (
        b.type !== "weaver" ||
        b.buildProgress < 100 ||
        b.paused ||
        b.onFire ||
        b.inputBuffer >= 3 ||
        state.goods.wool < 1 ||
        targetedByRole.has(`supply:${b.id}`)
      ) {
        return false;
      }
      const bc = buildingCenter(b);
      return Math.hypot(hubC.x - bc.x, hubC.y - bc.y) <= radius;
    });
    if (weaver) {
      const path = findBuildingPath(state, hub, weaver);
      if (path && path.length >= 2) {
        const take = Math.min(2, state.goods.wool);
        state.goods.wool -= take;
        targetedByRole.add(`supply:${weaver.id}`);
        state.carts.push({
          id: state.nextCartId++,
          role: "supply",
          homeBuildingId: hub.id,
          targetBuildingId: weaver.id,
          good: "wool",
          amount: take,
          state: "to_target",
          path,
          pathIndex: 0,
          stepProgress: 0,
          x: path[0]!.x,
          y: path[0]!.y,
        });
        continue;
      }
    }

    // 4. Collect finished goods from producers
    let bestTarget: Building | null = null;
    let bestBuffer = 0;
    for (const candidate of state.buildings) {
      if (candidate.buildProgress < 100) continue;
      const def = BUILDING_DEFS[candidate.type];
      if (!def.produces || candidate.outputBuffer <= 0) continue;
      if (targetedByRole.has(`collect:${candidate.id}`)) continue;
      if (state.goods[def.produces] >= cap) continue;
      const cc = buildingCenter(candidate);
      if (Math.hypot(hubC.x - cc.x, hubC.y - cc.y) > radius) continue;

      if (candidate.outputBuffer > bestBuffer) {
        bestBuffer = candidate.outputBuffer;
        bestTarget = candidate;
      }
    }

    if (bestTarget) {
      const prodGood = BUILDING_DEFS[bestTarget.type].produces;
      if (prodGood) {
        const path = findBuildingPath(state, hub, bestTarget);
        if (path && path.length >= 2) {
          targetedByRole.add(`collect:${bestTarget.id}`);
          state.carts.push({
            id: state.nextCartId++,
            role: "collect",
            homeBuildingId: hub.id,
            targetBuildingId: bestTarget.id,
            good: prodGood,
            amount: 0,
            state: "to_target",
            path,
            pathIndex: 0,
            stepProgress: 0,
            x: path[0]!.x,
            y: path[0]!.y,
          });
          continue;
        }
      }
    }

    // 5. Visible market deliveries to houses
    if (state.tick % 24 === 0 && (state.goods.fish > 0 || state.goods.cloth > 0)) {
      const houses = state.buildings.filter((b) => {
        if (
          b.type !== "house" ||
          b.buildProgress < 100 ||
          b.onFire ||
          targetedByRole.has(`deliver_house:${b.id}`)
        ) {
          return false;
        }
        const bc = buildingCenter(b);
        return Math.hypot(hubC.x - bc.x, hubC.y - bc.y) <= radius;
      });
      if (houses.length > 0) {
        const pick = randomInt(state.rngState, 0, houses.length - 1);
        state.rngState = pick.nextState;
        const house = houses[pick.value];
        if (house) {
          const path = findBuildingPath(state, hub, house);
          if (path && path.length >= 2) {
            const good: GoodType = house.tier >= 2 && state.goods.cloth > 0 ? "cloth" : "fish";
            targetedByRole.add(`deliver_house:${house.id}`);
            state.carts.push({
              id: state.nextCartId++,
              role: "deliver_house",
              homeBuildingId: hub.id,
              targetBuildingId: house.id,
              good,
              amount: 1,
              state: "to_target",
              path,
              pathIndex: 0,
              stepProgress: 0,
              x: path[0]!.x,
              y: path[0]!.y,
            });
          }
        }
      }
    }
  }
}

function updateCarts(state: GameState): void {
  const buildingById = new Map(state.buildings.map((b) => [b.id, b]));
  const cap = getStorageCapacity(state);
  const surviving = [];

  for (const cart of state.carts) {
    const currentPos = cart.path[cart.pathIndex];
    const nextPos = cart.path[cart.pathIndex + 1];
    if (!currentPos || !nextPos) continue;

    const nextTile = getTile(state, nextPos.x, nextPos.y);
    const nextBuilding =
      nextTile?.buildingId !== null && nextTile?.buildingId !== undefined
        ? buildingById.get(nextTile.buildingId)
        : undefined;
    const onRoad = nextBuilding?.type === "road";

    cart.stepProgress += onRoad ? CART_STEP_ON_ROAD : CART_STEP_OFF_ROAD;

    if (cart.stepProgress >= 1) {
      cart.stepProgress -= 1;
      cart.pathIndex += 1;
    }

    const posA = cart.path[cart.pathIndex];
    const posB = cart.path[cart.pathIndex + 1];

    if (!posB && posA) {
      cart.x = posA.x;
      cart.y = posA.y;

      if (cart.state === "to_target") {
        const target = buildingById.get(cart.targetBuildingId);
        if (cart.role === "collect") {
          if (target && target.outputBuffer > 0) {
            const pickup = Math.min(2, target.outputBuffer);
            target.outputBuffer -= pickup;
            cart.amount = pickup;
          }
        } else if (cart.role === "supply") {
          if (target) {
            target.inputBuffer = Math.min(4, target.inputBuffer + cart.amount);
            state.stats.deliveriesCompleted += 1;
          }
          cart.amount = 0;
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
      } else {
        if (cart.role === "collect" && cart.amount > 0) {
          state.goods[cart.good] = Math.min(cap, state.goods[cart.good] + cart.amount);
          state.stats.deliveriesCompleted += 1;
        }
      }
    } else if (posA && posB) {
      cart.x = posA.x + (posB.x - posA.x) * cart.stepProgress;
      cart.y = posA.y + (posB.y - posA.y) * cart.stepProgress;
      surviving.push(cart);
    }
  }

  state.carts = surviving;
}

function updateHousesAndConsumption(state: GameState): void {
  const houses = state.buildings.filter((b) => b.type === "house" && b.buildProgress >= 100);
  if (houses.length === 0) return;

  const consumeNow = state.tick % 32 === 0;
  let totalPop = 0;
  let clothConsumersPop = 0;
  for (const h of houses) {
    totalPop += h.residents;
    if (h.tier >= 2) clothConsumersPop += h.residents;
  }

  if (consumeNow && totalPop > 0) {
    const fishNeeded = Math.max(1, Math.ceil(totalPop / 22));
    state.goods.fish = Math.max(0, state.goods.fish - fishNeeded);
    if (clothConsumersPop > 0) {
      const clothNeeded = Math.max(1, Math.ceil(clothConsumersPop / 28));
      state.goods.cloth = Math.max(0, state.goods.cloth - clothNeeded);
    }
  }

  const hasFish = state.goods.fish > 0;
  const hasCloth = state.goods.cloth > 0;
  const taxMod = TAX_HAPPINESS_MODIFIER[state.taxLevel];

  for (const house of houses) {
    if (house.onFire) {
      house.satisfaction = Math.max(0, house.satisfaction - 4);
      continue;
    }

    const cfg = TIER_CONFIGS[house.tier];
    const hc = buildingCenter(house);
    const hasMarket = isCoveredByMarketOrKontor(state, hc.x, hc.y);
    const hasChapel = isCoveredBy(state, hc.x, hc.y, "chapel");

    let score = 35 + taxMod;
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
      house.satisfaction >= 72;

    const canUpgradeTier2 =
      house.tier === 2 &&
      house.residents >= cfg.maxResidents &&
      hasMarket &&
      hasFish &&
      hasCloth &&
      hasChapel &&
      house.satisfaction >= 76;

    if ((canUpgradeTier1 || canUpgradeTier2) && cfg.upgradeCost && cfg.upgradeTicksRequired) {
      house.upgradeProgress += 1;
      if (house.upgradeProgress >= cfg.upgradeTicksRequired) {
        const { wood, tools } = cfg.upgradeCost;
        if (state.goods.wood >= wood && state.goods.tools >= tools) {
          state.goods.wood -= wood;
          state.goods.tools -= tools;
          house.tier = (house.tier + 1) as CitizenTier;
          house.upgradeProgress = 0;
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
      house.upgradeProgress = Math.max(0, house.upgradeProgress - 1);
    }
  }
}

function updateIncidents(state: GameState): void {
  const collapsedIds: number[] = [];
  for (const b of state.buildings) {
    const bc = buildingCenter(b);
    if (b.onFire) {
      const coveredByFireStation = isCoveredBy(state, bc.x, bc.y, "fire_station");
      if (coveredByFireStation) {
        b.fireTicks += 4;
        if (b.fireTicks >= 20) {
          b.onFire = false;
          b.fireTicks = 0;
          state.stats.firesExtinguished += 1;
          pushNotice(state, "success", "fire_put_out_by_station", undefined, { x: b.x, y: b.y });
        }
      } else {
        b.fireTicks += 1;
        if (b.fireTicks >= FIRE_BURN_DOWN_TICKS) {
          collapsedIds.push(b.id);
        }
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

  for (const id of collapsedIds) {
    const b = state.buildings.find((item) => item.id === id);
    if (b) {
      pushNotice(state, "danger", "building_burned_down", undefined, { x: b.x, y: b.y });
      demolishBuilding(state, b.x, b.y);
    }
  }

  if (state.tick < MIN_INCIDENT_GRACE_TICKS) return;
  if (state.tick - state.lastIncidentTick < MIN_TICKS_BETWEEN_INCIDENTS) return;
  if (state.tick % 40 !== 0) return;

  const houses = state.buildings.filter((b) => b.type === "house" && b.buildProgress >= 100);
  if (houses.length < 4) return;

  const r1 = nextRandom(state.rngState);
  state.rngState = r1.nextState;
  if (r1.value > 0.24) return;

  const rType = nextRandom(state.rngState);
  state.rngState = rType.nextState;

  const uncoveredFlammable = state.buildings.filter((b) => {
    if (b.buildProgress < 100 || !BUILDING_DEFS[b.type].flammable || b.onFire) return false;
    const bc = buildingCenter(b);
    return !isCoveredBy(state, bc.x, bc.y, "fire_station");
  });
  const uncoveredHigherHouses = houses.filter((h) => {
    if (h.tier < 2 || h.sick || h.onFire) return false;
    const hc = buildingCenter(h);
    return !isCoveredBy(state, hc.x, hc.y, "healer");
  });
  const hasSheepFarm = state.buildings.some((b) => b.type === "sheep_farm" && b.buildProgress >= 100);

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
  } else if (hasSheepFarm && state.droughtTicksRemaining === 0) {
    state.droughtTicksRemaining = 100;
    state.lastIncidentTick = state.tick;
    pushNotice(state, "warning", "drought_started");
  }
}

function updateTraderShip(state: GameState): void {
  const kontor = getKontor(state);
  if (!kontor) return;

  const kc = buildingCenter(kontor);
  const dockX = kc.x - 1.5;
  const dockY = kc.y + 3.6;
  const startX = Math.max(1, kc.x - 16);
  const endX = Math.min(state.mapWidth - 2, kc.x + 16);
  const laneY = Math.min(state.mapHeight - 2, kc.y + 7.5);

  state.trader.phaseTicks += 1;

  switch (state.trader.phase) {
    case "away": {
      state.trader.x = startX;
      state.trader.y = laneY;
      if (state.trader.phaseTicks >= TRADER_AWAY_TICKS) {
        state.trader.phase = "approaching";
        state.trader.phaseTicks = 0;
        for (const good of ALL_GOODS) {
          state.trader.stock[good] = good === "tools" ? 14 : 20;
        }
      }
      break;
    }
    case "approaching": {
      const t = Math.min(1, state.trader.phaseTicks / TRADER_APPROACH_TICKS);
      state.trader.x = startX + (dockX - startX) * t;
      state.trader.y = laneY + (dockY - laneY) * t;
      if (state.trader.phaseTicks >= TRADER_APPROACH_TICKS) {
        state.trader.phase = "docked";
        state.trader.phaseTicks = 0;
        state.trader.x = dockX;
        state.trader.y = dockY;
        pushNotice(state, "info", "trader_arrived", undefined, { x: kontor.x + 1, y: kontor.y + 1 });
      }
      break;
    }
    case "docked": {
      state.trader.x = dockX;
      state.trader.y = dockY;
      if (state.trader.phaseTicks >= TRADER_DOCK_TICKS) {
        state.trader.phase = "departing";
        state.trader.phaseTicks = 0;
        pushNotice(state, "info", "trader_departed");
      }
      break;
    }
    case "departing": {
      const t = Math.min(1, state.trader.phaseTicks / TRADER_DEPART_TICKS);
      state.trader.x = dockX + (endX - dockX) * t;
      state.trader.y = dockY + (laneY - dockY) * t;
      if (state.trader.phaseTicks >= TRADER_DEPART_TICKS) {
        state.trader.phase = "away";
        state.trader.phaseTicks = 0;
      }
      break;
    }
  }
}
