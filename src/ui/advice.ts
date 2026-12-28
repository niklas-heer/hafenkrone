/**
 * Pure, DOM-free analysis that turns game state into player guidance:
 * the current harbor goal's next step, house upgrade checklists, production
 * bottlenecks, build previews and trade quotes. Views format these with i18n.
 */
import {
  FESTIVAL_MIN_HOUSES,
  FESTIVAL_GOODS,
  FESTIVAL_INTERVAL_TICKS,
  BUILDING_DEFS,
  CONSUMPTION_TICKS,
  householdDemand,
  hospitalityDemand,
  TIER_CONFIGS,
  TRADER_PRICES,
  ALL_GOODS,
  UPGRADE_SATISFACTION,
} from "../engine/buildings.ts";
import { DISCOVERY_EFFECTS, DISCOVERY_TIER_GOLD, hasDiscovery } from "../engine/discoveries.ts";
import { HARBOR_STAGE_COUNT, getHarborStage, harborGoals, harborOrder, orderReserve, traderCountdown } from "../engine/harbor.ts";
import {
  DROUGHT_FARMS,
  getStorageCapacity,
  canPlaceBuilding,
  computeEconomySummary,
  demolitionRefund,
  getBuildingAt,
  isCoveredBy,
  isCoveredByMarketOrKontor,
  prosperityDetail,
  prosperitySummary,
  woodcutterEfficiency,
} from "../engine/simulation.ts";
import { expeditionYield } from "../engine/campaign.ts";
import { quoteTrade, type TradeQuote } from "../engine/trade.ts";
import { buildCost, canAfford as canAffordShip, createShipping } from "../engine/shipping.ts";
import { INCIDENT_MIN_POPULATION, deliveryToStock, hasPickupRoute } from "../engine/townCare.ts";
import { TICKS_PER_DAY, islandTime } from "../engine/calendar.ts";
import { gardenCoverage } from "../engine/gardens.ts";
import { fairOn, gathering, islandDay } from "../engine/islandLife.ts";
import { hasSquare } from "../engine/market.ts";
import { pendingCount, productionMultiplier } from "../engine/neighborhood.ts";
import { PROJECTS, projectProgress, residentHome } from "../engine/neighbors.ts";
import { firstShip, PATH_STEPS, type CharterPath, type PathStep } from "./charterPath.ts";
import type {
  Building,
  BuildingType,
  CitizenTier,
  GameState,
  GoodType,
  GridPos,
  PlacementError,
} from "../engine/types.ts";

/** Amount moved per trade button press until the player picks another. */
export const TRADE_STEP = 5;

export type ResourceKey = "gold" | GoodType;

export type GoalAction =
  | { kind: "tool"; tool: BuildingType }
  | { kind: "modal"; modal: "trader" | "harbor" | "economy"; tab?: "goals" | "treasury" | "chronicle" }
  | { kind: "focus"; pos: GridPos; buildingId: number };

export type AdviceCode =
  | "build_woodcutter"
  | "build_fishery"
  | "build_house"
  | "build_market"
  | "expand_market"
  | "build_sheep_farm"
  | "build_weaver"
  | "build_chapel"
  | "build_building"
  | "under_construction"
  | "unpause"
  | "need_fish"
  | "more_houses"
  | "wait_residents"
  | "drought_wool"
  | "weaving"
  | "house_fill"
  | "raise_satisfaction"
  | "sparse_wool"
  | "need_cloth"
  | "need_good"
  | "need_wood"
  | "need_tools"
  | "upgrading"
  | "first_settlers"
  | "skip_order"
  | "buy_material"
  | "wait_material"
  | "stock_arriving"
  | "input_arriving"
  | "input_wait"
  | "pickup"
  | "blocked_pickup"
  | "blocked_supply"
  | "processing"
  | "capacity"
  | "wait_gold"
  | "festival_wait"
  | "deliver_order"
  | "await_trader"
  | "order_done"
  | "resume_play"
  | "first_batch"
  | "tavern_homes"
  | "guildhall_homes"
  | "festival_houses"
  | "prosperity_next"
  | "prosperity_goods"
  | "prosperity_flowing"
  | "sandbox";

export interface Advice {
  code: AdviceCode;
  params?: Record<string, number | string>;
  action?: GoalAction;
  /** Usable buildings including sites already placed, and the steady supply target. */
  plan?: { type: BuildingType; count: number; target: number; add: number }[];
}

export interface GoalView {
  /** 0-based index of the goal being worked on; equals HARBOR_STAGE_COUNT when all are done. */
  index: number;
  stage: number;
  total: number;
  current: number;
  target: number;
  reward: { gold: number; wood: number; tools: number } | null;
  advice: Advice;
}

// --- Geometry helpers --------------------------------------------------------

export function footprintOf(type: BuildingType): number {
  return BUILDING_DEFS[type].footprint;
}

/** Center of a footprint anchored at (x, y), matching the simulation's coverage math. */
export function centerOf(type: BuildingType, x: number, y: number): GridPos {
  const off = (footprintOf(type) - 1) / 2;
  return { x: x + off, y: y + off };
}

export function buildingCenterOf(b: Building): GridPos {
  return centerOf(b.type, b.x, b.y);
}

/** Converts a tapped tile into the footprint anchor so the building centers under the finger. */
export function anchorForTap(type: BuildingType, tile: GridPos): GridPos {
  const shift = Math.floor((footprintOf(type) - 1) / 2);
  return { x: tile.x - shift, y: tile.y - shift };
}

function isDone(b: Building): boolean {
  return b.buildProgress >= 100;
}

function isWorking(b: Building): boolean {
  return isDone(b) && !b.paused && !b.onFire;
}

function ofType(state: GameState, type: BuildingType): Building[] {
  return state.buildings.filter((b) => b.type === type);
}

function focusOf(b: Building): GoalAction {
  return { kind: "focus", pos: { x: b.x, y: b.y }, buildingId: b.id };
}

/** Buildings with their own hand-written "build" advice; all others share `build_building`. */
const NAMED_BUILD_ADVICE: Partial<Record<BuildingType, AdviceCode>> = {
  woodcutter: "build_woodcutter",
  fishery: "build_fishery",
  house: "build_house",
  market: "build_market",
  sheep_farm: "build_sheep_farm",
  weaver: "build_weaver",
  chapel: "build_chapel",
};

export function buildAdvice(type: BuildingType): Advice {
  const code = NAMED_BUILD_ADVICE[type];
  return code
    ? { code, action: { kind: "tool", tool: type } }
    : { code: "build_building", params: { type }, action: { kind: "tool", tool: type } };
}

/** Explains why a set of buildings of one type is not yet working, if it is not. */
function blockedChainStep(state: GameState, type: BuildingType): Advice | null {
  const list = ofType(state, type);
  if (list.length === 0) return buildAdvice(type);
  if (list.some(isWorking)) return null;
  const building = list.find((b) => !isDone(b));
  if (building) {
    return { code: "under_construction", params: { type }, action: focusOf(building) };
  }
  const paused = list.find((b) => b.paused);
  if (paused) return { code: "unpause", params: { type }, action: focusOf(paused) };
  return { code: "under_construction", params: { type }, action: focusOf(list[0]!) };
}

// --- House upgrade checklist ---------------------------------------------------

/** A checklist line: a fixed requirement or a good that must be in stock. */
export type ChecklistKey = "residents" | "market" | "chapel" | "satisfaction" | GoodType;

export interface ChecklistItem {
  key: ChecklistKey;
  ok: boolean;
  current?: number;
  target?: number;
}

export interface MaterialLine {
  good: GoodType;
  need: number;
  have: number;
}

export interface UpgradeChecklist {
  nextTier: CitizenTier;
  items: ChecklistItem[];
  materials: MaterialLine[];
  /** 0..1 progress of the upgrade timer. */
  progress: number;
  /** Every requirement met; the house is counting towards its upgrade. */
  ready: boolean;
}

export function houseUpgradeChecklist(state: GameState, house: Building): UpgradeChecklist | null {
  if (house.type !== "house" || house.tier >= 3) return null;
  const tier = house.tier as 1 | 2;
  const cfg = TIER_CONFIGS[tier];
  const c = buildingCenterOf(house);
  const items: ChecklistItem[] = [
    {
      key: "residents",
      ok: house.residents >= cfg.maxResidents,
      current: house.residents,
      target: cfg.maxResidents,
    },
  ];
  // The next tier asks for the needs of the current one plus whatever it adds.
  const next = TIER_CONFIGS[(tier + 1) as CitizenTier];
  if (cfg.needsMarket || next.needsMarket)
    items.push({ key: "market", ok: isCoveredByMarketOrKontor(state, c.x, c.y) });
  for (const good of cfg.needsGoods) items.push({ key: good, ok: (state.goods[good] ?? 0) > 0 });
  if (cfg.needsChapel) items.push({ key: "chapel", ok: isCoveredBy(state, c.x, c.y, "chapel") });
  items.push({
    key: "satisfaction",
    ok: house.satisfaction >= UPGRADE_SATISFACTION[tier],
    current: Math.round(house.satisfaction),
    target: UPGRADE_SATISFACTION[tier],
  });

  const materials: MaterialLine[] = [];
  if (cfg.upgradeCost) {
    if (cfg.upgradeCost.wood > 0) {
      materials.push({ good: "wood", need: cfg.upgradeCost.wood, have: state.goods.wood });
    }
    if (cfg.upgradeCost.tools > 0) {
      materials.push({ good: "tools", need: cfg.upgradeCost.tools, have: state.goods.tools });
    }
  }
  const required = cfg.upgradeTicksRequired ?? 1;
  return {
    nextTier: (tier + 1) as CitizenTier,
    items,
    materials,
    progress: Math.max(0, Math.min(1, house.upgradeProgress / required)),
    ready: items.every((i) => i.ok),
  };
}

/** A chapel or market already being built nearby will satisfy this need. */
function serviceAdvice(state: GameState, house: Building, type: "market" | "chapel"): Advice {
  const center = buildingCenterOf(house);
  const radius = BUILDING_DEFS[type].serviceRadius ?? 0;
  const planned = ofType(state, type).find((b) => {
    const site = buildingCenterOf(b);
    return !isDone(b) && Math.hypot(site.x - center.x, site.y - center.y) <= radius;
  });
  return planned
    ? { code: "under_construction", params: { type }, action: focusOf(planned) }
    : { code: type === "market" ? "build_market" : "build_chapel", action: { kind: "tool", tool: type } };
}

function checklistAdvice(state: GameState, house: Building, list: UpgradeChecklist): Advice {
  // Missing supplies can prevent new residents from arriving in the first place.
  const failing =
    list.items.find((i) => !i.ok && i.key !== "residents" && i.key !== "satisfaction") ?? list.items.find((i) => !i.ok);
  if (!failing) {
    const missing = list.materials.find((m) => m.have < m.need);
    if (missing && list.progress >= 0.95) {
      return materialAdvice(state, missing.good);
    }
    return { code: "upgrading", params: { pct: Math.round(list.progress * 100) }, action: focusOf(house) };
  }
  switch (failing.key) {
    case "residents":
      return {
        code: "house_fill",
        params: { current: failing.current ?? 0, target: failing.target ?? 0 },
        action: focusOf(house),
      };
    case "market":
      return serviceAdvice(state, house, "market");
    case "chapel":
      return serviceAdvice(state, house, "chapel");
    case "satisfaction":
      return {
        code: "raise_satisfaction",
        params: { current: failing.current ?? 0, target: failing.target ?? 0 },
        action: { kind: "modal", modal: "harbor", tab: "treasury" },
      };
    default:
      return goodAdvice(state, failing.key, house);
  }
}

function incoming(state: GameState, b: Building) {
  return state.carts.find((c) => c.role === "supply" && c.state === "to_target" && c.targetBuildingId === b.id
    && c.good === BUILDING_DEFS[b.type].consumes && c.amount > 0);
}

/** Work backwards from the consumer. A shipment already on the road outranks a missing supplier. */
export function goodAdvice(state: GameState, good: GoodType, consumer?: Building): Advice {
  const advice = (code: AdviceCode, b: Building): Advice =>
    ({ code, params: { good, type: b.type }, action: focusOf(b) });
  // One cart on the road does not close a lasting gap between farms and families.
  if (good === "fish" || good === "cloth") {
    const gap = productionPlan(state, good).advice;
    if (gap && (gap.code !== "capacity" || gap.params?.count)) return gap;
  }
  const delivery = deliveryToStock(state, good);
  if (delivery) {
    const source = state.buildings.find(b => b.id === (delivery.role === "collect" ? delivery.targetBuildingId : delivery.homeBuildingId));
    if (source) return advice("stock_arriving", source);
  }
  const type = producerOf(good);
  if (!type) return { code: "need_good", params: { good }, action: { kind: "modal", modal: "economy" } };
  const producers = ofType(state, type);
  const waiting = producers.filter(b => b.outputBuffer > 0 && isDone(b) && !b.onFire);
  const pickup = waiting.find(b => state.carts.some(c => c.role === "collect" && c.state === "to_target" && c.targetBuildingId === b.id))
    ?? waiting.find(b => hasPickupRoute(state, b));
  if (pickup) return advice("pickup", pickup);
  const working = producers.filter(isWorking);
  if (waiting.length && working.every(b => b.outputBuffer > 0)) return advice("blocked_pickup", waiting[0]!);
  const blocked = blockedChainStep(state, type);
  if (blocked) return blocked;
  const def = BUILDING_DEFS[type];
  const ready = working.find(b => !def.consumes || b.inputBuffer >= 1);
  if (def.consumes && !ready) {
    const supplied = working.find(b => incoming(state, b));
    if (supplied || state.goods[def.consumes] > 0) {
      const b = supplied ?? working[0]!;
      return {code: supplied ? "input_arriving" : "input_wait", params:{good:def.consumes, type}, action:focusOf(b)};
    }
    return goodAdvice(state, def.consumes, working[0]);
  }
  const b = ready ?? working[0]!;
  if (DROUGHT_FARMS.has(type) && state.droughtTicksRemaining > 0 && good === "wool")
    return advice("drought_wool", b);
  return advice(consumer && consumer.type !== "house" ? "first_batch" : "processing", b);
}

function materialAdvice(state: GameState, good: GoodType): Advice {
  const workshop = producerOf(good);
  if (workshop && ofType(state, workshop).length) {
    const step = goodAdvice(state, good);
    if (step.action?.kind !== "tool" || canAfford(state, step.action.tool)) return step;
  }
  const buy = tradeRows(state).find(row => row.good === good)?.buy;
  if (buy?.ok) return {code:"buy_material",params:{good,amount:buy.qty},action:{kind:"modal",modal:"trader"}};
  if (workshop && canAfford(state, workshop) && !ofType(state, workshop).length && good === "wood") return buildAdvice(workshop);
  return {code:"wait_material",params:{good},action:{kind:"modal",modal:"trader"}};
}

const TREASURY: GoalAction = { kind: "modal", modal: "harbor", tab: "treasury" };

/** What the player does or waits for right now: a workshop that is still too expensive needs its materials first. */
export function currentStep(advice: Advice): AdviceCode {
  return (advice.params?.first as AdviceCode | undefined) ?? advice.code;
}

function affordableAdvice(state: GameState, step: Advice): Advice {
  if (step.action?.kind !== "tool") return step;
  const lack = costLines(state, step.action.tool).find(c => c.need > c.have);
  if (!lack) return step;
  // Name the missing workshop first, then what still keeps the player from building it.
  if (step.code === "capacity") {
    const { code, action }: Advice =
      lack.res === "gold" ? { code: "wait_gold", action: TREASURY } : materialAdvice(state, lack.res);
    return { ...step, params: { ...step.params, lack: lack.res, missing: Math.ceil(lack.need - lack.have), first: code }, action };
  }
  if (lack.res === "gold") return { code:"wait_gold", action:TREASURY };
  return materialAdvice(state, lack.res);
}

/** The house closest to its next upgrade: most checklist items met, then most progress. */
function mostPromisingHouse(state: GameState, tier: CitizenTier): Building | undefined {
  let best: Building | undefined;
  let bestScore = -1;
  for (const h of state.buildings) {
    if (h.type !== "house" || !isDone(h) || h.tier !== tier || h.onFire) continue;
    const list = houseUpgradeChecklist(state, h);
    if (!list) continue;
    const met = list.items.filter((i) => i.ok).length;
    const score = met * 1000 + list.progress * 500 + h.residents;
    if (score > bestScore) {
      bestScore = score;
      best = h;
    }
  }
  return best;
}

// --- Goal guidance -------------------------------------------------------------

/** The buildable workshop that makes a good (the smithy for tools), if any. */
export function producerOf(good: GoodType): BuildingType | undefined {
  return (Object.keys(BUILDING_DEFS) as BuildingType[]).find(
    (t) => BUILDING_DEFS[t].produces === good && BUILDING_DEFS[t].buildable,
  );
}

/** Workshop types from raw material to the given good, e.g. cloth: sheep farm, weaver. */
export function productionChain(good: GoodType): BuildingType[] {
  const chain: BuildingType[] = [];
  let current: GoodType | undefined = good;
  while (current) {
    const producer = producerOf(current);
    if (!producer || chain.includes(producer)) break;
    chain.unshift(producer);
    current = BUILDING_DEFS[producer].consumes;
  }
  return chain;
}

/** Workshop types that use a good as their raw material. */
export function consumersOf(good: GoodType): BuildingType[] {
  return (Object.keys(BUILDING_DEFS) as BuildingType[]).filter((t) => BUILDING_DEFS[t].consumes === good);
}

function adviceForGoal(state: GameState, index: number): Advice {
  switch (index) {
    case 0:
      return blockedChainStep(state, "woodcutter") ?? blockedChainStep(state, "fishery") ?? { code: "wait_residents" };
    case 1: {
      const houses = ofType(state, "house");
      if (houses.length === 0) return { code: "build_house", action: { kind: "tool", tool: "house" } };
      if (state.goods.fish <= 0) {
        return goodAdvice(state, "fish");
      }
      const uncovered = houses.find((h) => {
        const c = buildingCenterOf(h);
        return isDone(h) && !isCoveredByMarketOrKontor(state, c.x, c.y);
      });
      if (uncovered) return serviceAdvice(state, uncovered, "market");
      const target = harborGoals(state)[1]?.target ?? 12;
      const capacity = houses.reduce((sum, h) => sum + TIER_CONFIGS[h.tier].maxResidents, 0);
      const pop = computeEconomySummary(state).totalPopulation;
      if (capacity < target) {
        return {
          code: "more_houses",
          params: { missing: Math.max(1, target - pop) },
          action: { kind: "tool", tool: "house" },
        };
      }
      return { code: "wait_residents" };
    }
    case 2: {
      const chain = blockedChainStep(state, "sheep_farm") ?? blockedChainStep(state, "weaver");
      if (chain) return chain;
      return goodAdvice(state, "cloth");
    }
    case 3: {
      // In an ore-rich province one farm cannot keep a full loom supplied.
      if (expeditionYield(state, "wool") < 1 && ofType(state, "sheep_farm").length === 1 && state.goods.cloth < 2)
        return {code: "sparse_wool", action: {kind: "tool", tool: "sheep_farm"}};
      const settler = mostPromisingHouse(state, 2);
      if (settler) {
        const list = houseUpgradeChecklist(state, settler);
        if (list) return checklistAdvice(state, settler, list);
      }
      const pioneer = mostPromisingHouse(state, 1);
      if (!pioneer) return { code: "build_house", action: { kind: "tool", tool: "house" } };
      const list = houseUpgradeChecklist(state, pioneer);
      if (list && (!list.ready || list.progress >= 0.95)) return checklistAdvice(state, pioneer, list);
      return { code: "first_settlers", action: focusOf(pioneer) };
    }
    case 4:
      return orderAdvice(state);
    default:
      return prosperityAdvice(state);
  }
}

// --- Beyond the lighthouse: prosperity ---------------------------------------------

export type ProsperityStepKey = "tools" | "bread" | "cider" | "tavern" | "guildhall";

export interface ProsperityStep {
  key: ProsperityStepKey;
  done: boolean;
  /** The building that completes this step next, when one is still missing or idle. */
  tool: BuildingType;
}

/** Optional late-game ladder: make tools, bread and cider at home, then serve them. */
export function prosperitySteps(state: GameState): ProsperityStep[] {
  const p = prosperitySummary(state);
  const s = state.stats;
  return [
    { key: "tools", done: (s.toolsProduced ?? 0) > 0, tool: "smithy" },
    { key: "bread", done: (s.breadProduced ?? 0) > 0, tool: "bakery" },
    { key: "cider", done: (s.ciderProduced ?? 0) > 0, tool: "cider_press" },
    { key: "tavern", done: p.tavernHouses > 0, tool: "tavern" },
    { key: "guildhall", done: p.guildhallHouses > 0, tool: "guildhall" },
  ];
}

/** The first missing building of a prosperity step: e.g. a grain farm before the bakery. */
function nextBuildFor(state: GameState, step: ProsperityStep): Advice {
  if (step.key === "tavern" || step.key === "guildhall") {
    return (
      blockedChainStep(state, step.tool) ?? {
        code: step.key === "tavern" ? "tavern_homes" : "guildhall_homes",
        action: { kind: "tool", tool: "house" },
      }
    );
  }
  const good = BUILDING_DEFS[step.tool].produces;
  if (good) {
    for (const type of productionChain(good)) {
      const blocked = blockedChainStep(state, type);
      if (blocked) return blocked;
    }
  }
  if (good) return goodAdvice(state, good);
  const workshop = ofType(state, step.tool).find(isWorking);
  return {
    code: "first_batch",
    params: { type: step.tool },
    action: workshop ? focusOf(workshop) : { kind: "modal", modal: "economy" },
  };
}

/** Units that always sit in a busy workshop and its carts. They are no reserve for the families. */
const WORKING_STOCK = 2;

/** Output over a normal island day, without temporary weather or staffing bonuses. */
function installedRate(s: GameState, type: BuildingType): number {
  const def = BUILDING_DEFS[type];
  const good = def.produces!;
  const craft = def.consumes
    ? (hasDiscovery(s, "craft") ? DISCOVERY_EFFECTS.craftWorkshopProduction : 1) * (s.story?.honors.craft !== undefined ? 1.07 : 1)
    : 1;
  const forestry = type === "woodcutter" && hasDiscovery(s, "forestry") ? DISCOVERY_EFFECTS.forestryWoodProduction : 1;
  return (TICKS_PER_DAY / def.productionTicks!) * expeditionYield(s, good) * productionMultiplier(s, good) * craft * forestry;
}

/** No carrier reaches this workshop: its goods pile up, or it stands idle beside a stocked warehouse. */
function isCutOff(s: GameState, b: Building): boolean {
  const { consumes, produces } = BUILDING_DEFS[b.type];
  const stuck = b.outputBuffer >= 3 && s.goods[produces!] < getStorageCapacity(s);
  const starved = consumes !== undefined && b.inputBuffer < 1 && s.goods[consumes] >= 1;
  return (stuck || starved)
    && !s.carts.some(c => c.homeBuildingId === b.id || c.targetBuildingId === b.id)
    && !hasPickupRoute(s, b);
}

/** Units on the island that still reach the families: in the store, in workshops and on the road. */
function unitsOnIsland(s: GameState, good: GoodType): number {
  const inWorkshops = s.buildings.reduce((n, { type, outputBuffer, inputBuffer }) => n
    + (BUILDING_DEFS[type].produces === good ? outputBuffer : 0)
    + (BUILDING_DEFS[type].consumes === good ? inputBuffer : 0), 0);
  // Other carts only act out a delivery. Their load never left the store.
  const onRoad = s.carts.reduce((n, c) => n + (c.good === good && (c.role === "supply" || c.role === "collect") ? c.amount : 0), 0);
  return s.goods[good] + inWorkshops + onRoad;
}

export const CHAIN_GOODS = ["wood", "fish", "cloth", "tools", "bread", "cider"] as const;
export type ChainKey = (typeof CHAIN_GOODS)[number];

const ROUNDS = TICKS_PER_DAY / CONSUMPTION_TICKS;

function chainDemand(s: GameState, good: ChainKey, service?: ReturnType<typeof prosperityDetail>, construction = 0) {
  if (good === "wood" || good === "tools") {
    // Placement is prepaid. Only upgrades already gathering progress still owe materials.
    let amount = construction;
    for (const b of s.buildings) {
      if (b.type !== "house" || !isDone(b) || b.onFire || b.upgradeProgress <= 0) continue;
      amount += TIER_CONFIGS[b.tier].upgradeCost?.[good] ?? 0;
    }
    return { amount, people: 0, festivals: 0, project: true };
  }
  if (good === "bread" || good === "cider") {
    const { servedResidents: people, servedHouses } = service ?? prosperityDetail(s);
    const festivals = people && servedHouses >= FESTIVAL_MIN_HOUSES
      ? FESTIVAL_GOODS * (TICKS_PER_DAY / FESTIVAL_INTERVAL_TICKS) : 0;
    return { amount: hospitalityDemand(people) * ROUNDS + festivals, people, festivals, project: false };
  }
  const { totalPopulation, populationByTier } = computeEconomySummary(s);
  const people = good === "fish" ? totalPopulation : totalPopulation - populationByTier[1];
  return { amount: householdDemand(good, people) * ROUNDS, people, festivals: 0, project: false };
}

interface MaterialBudget {
  total: number;
  next: number;
  spare: number;
}

/** Every recipe currently turns one input into one output. Goods in later
 * workshops or carts therefore also cover demand for earlier stages. */
export function productionPlan(s: GameState, good: ChainKey, service?: ReturnType<typeof prosperityDetail>, budget?: MaterialBudget) {
  const construction = budget?.total ?? 0;
  const demand = chainDemand(s, good, service, construction);
  const { amount, people, project } = demand;
  const plan: NonNullable<Advice["plan"]> = [];
  let repair: Advice | undefined;
  let first: typeof plan[number] | undefined;
  let slowest = Infinity;
  const chain = productionChain(good);
  let reserve = 0;
  let imported = false;
  // Walk back from the finished good. Smooth the withdrawal between supply rounds.
  if (!project) {
    reserve -= (amount - demand.festivals) / ROUNDS * (s.tick % CONSUMPTION_TICKS) / CONSUMPTION_TICKS;
    if (demand.festivals) reserve -= FESTIVAL_GOODS * (s.tick % FESTIVAL_INTERVAL_TICKS) / FESTIVAL_INTERVAL_TICKS;
  }
  for (let i = chain.length - 1; amount > 0 && i >= 0; i--) {
    const type = chain[i]!;
    const output = BUILDING_DEFS[type].produces!;
    const list = ofType(s, type);
    let lost: Building | undefined;
    const sites = list.filter(b => {
      if (b.paused) return false;
      if (!isWorking(b) || !isCutOff(s, b)) return true;
      lost ??= b;
      return false;
    });
    const count = sites.length;
    const unit = installedRate(s, type);
    // New woodcutters assume a full forest. Existing sites use their actual trees.
    const rate = type === "woodcutter"
      ? sites.reduce((n, b) => n + unit * woodcutterEfficiency(s, b.x, b.y), 0)
      : count * unit;
    reserve += unitsOnIsland(s, output) - (project ? 0 : WORKING_STOCK * count);
    imported ||= !!s.shipping?.ships.some(ship => ship.route.auto && ship.route.back === output);
    // A one-off order needs only the outstanding units. For recurring needs
    // show the steady target even when today's reserve defers construction.
    let needed = project ? Math.max(0, amount - reserve) : amount;
    if (budget && budget.next > 0) {
      // Fund one site per missing stage and pending upgrades within one
      // festival interval. Keep room for a household workshop if the town
      // grows. Never build a supplier just to replenish that margin.
      const short = amount - construction + budget.next - reserve;
      if (short > 0) needed = Math.max(needed, (short + budget.spare) * TICKS_PER_DAY / FESTIVAL_INTERVAL_TICKS);
    }
    const target = type === "woodcutter" && rate < needed
      ? count + Math.ceil((needed - rate) / unit)
      : Math.ceil(needed / unit);
    const covered = !project && reserve > 2 * amount / ROUNDS && (imported || reserve > amount - rate);
    const add = covered ? 0 : Math.max(0, target - count);
    const step = { type, count, target, add };
    plan.unshift(step);
    if (!add) continue;
    const idle = lost ?? list.find(b => b.paused && isDone(b) && !b.onFire);
    if (idle) {
      const code = !lost ? "unpause" : lost.outputBuffer >= 3 ? "blocked_pickup" : "blocked_supply";
      repair = { code, params: { good: output, type }, action: focusOf(idle) };
    }
    if (rate <= slowest) {
      first = step;
      slowest = rate;
    }
  }
  const advice: Advice | undefined = repair ?? (first && {
    code: "capacity",
    params: { good, people, type: first.type, count: first.count, construction },
    plan,
    action: { kind: "tool", tool: first.type },
  });
  return { ...demand, construction, steps: plan, advice };
}

/** Price the remaining sites once. Woodcutters, mines and smithies don't
 * create demand for themselves. Confirming a site moves its cost out of
 * this budget at the same time that the simulation deducts it from stock. */
function materialBudget(good: "wood" | "tools", plans: ReturnType<typeof productionPlan>[]): MaterialBudget {
  const spare = Math.max(BUILDING_DEFS.fishery.cost[good], BUILDING_DEFS.sheep_farm.cost[good], BUILDING_DEFS.weaver.cost[good]);
  let total = 0;
  let next = 0;
  for (const { advice } of plans) {
    for (const { type, add } of advice?.plan ?? []) {
      if (!add) continue;
      const cost = BUILDING_DEFS[type].cost[good];
      total += add * cost;
      next += cost;
    }
  }
  return { total, next, spare };
}

function expansionPlans(s: GameState, service: ReturnType<typeof prosperityDetail>, households: ReturnType<typeof productionPlan>[]) {
  const bread = productionPlan(s, "bread", service);
  const cider = productionPlan(s, "cider", service);
  const plans = [...households, bread, cider];
  return {
    bread, cider,
    wood: productionPlan(s, "wood", service, materialBudget("wood", plans)),
    tools: productionPlan(s, "tools", service, materialBudget("tools", plans)),
  };
}

export function productionPlans(s: GameState) {
  const fish = productionPlan(s, "fish");
  const cloth = productionPlan(s, "cloth");
  return { fish, cloth, ...expansionPlans(s, prosperityDetail(s), [fish, cloth]) };
}

/** Guidance once the lighthouse burns: the next prosperity building, then keeping bread and cider in stock. */
export function prosperityAdvice(state: GameState): Advice {
  const service = prosperityDetail(state);
  const { bonus, servedHouses } = service;
  // Leave room for a second distribution hub before homes and gardens
  // fill the last three-by-three sites around a busy Kontor.
  if (!ofType(state,"market").length && state.buildings.filter(b => BUILDING_DEFS[b.type].produces).length >= 12
    && ofType(state,"house").length >= 4 && canAfford(state,"market")) {
    return {code:"expand_market",action:{kind:"tool",tool:"market"}};
  }
  if (state.stats.festivals && !ofType(state,"woodcutter").some(isWorking) && state.goods.wood < 10)
    return blockedChainStep(state,"woodcutter") ?? buildAdvice("woodcutter");
  // A small town finishes its first festival before it plans for more families.
  if (state.stats.festivals || computeEconomySummary(state).totalPopulation >= INCIDENT_MIN_POPULATION) {
    const shortage = productionPlan(state, "fish").advice ?? productionPlan(state, "cloth").advice;
    if (shortage) return shortage;
  }
  const first = !state.stats.festivals;
  const next = prosperitySteps(state).find((s) => !s.done && !(first && s.key === "guildhall" && servedHouses));
  if (next) {
    const step = nextBuildFor(state, next);
    // A missing building is framed as the next prosperity step; anything else keeps its own advice.
    if (step.code.startsWith("build_") && step.action?.kind === "tool") {
      return { code: "prosperity_next", params: { type: step.action.tool }, action: step.action };
    }
    return step;
  }
  if (first && servedHouses < FESTIVAL_MIN_HOUSES && state.goods.bread && state.goods.cider) {
    const site = state.buildings.find(b => b.type === "house" && !isDone(b));
    if (site) return { code:"under_construction", params:{type:"house"}, action:focusOf(site) };
    return {
      code: "festival_houses",
      params: { count: servedHouses, target: FESTIVAL_MIN_HOUSES },
      action: { kind: "tool", tool: "house" },
    };
  }
  if (first && servedHouses >= FESTIVAL_MIN_HOUSES) {
    for (const good of ["bread", "cider"] as const) {
      if (state.goods[good] < FESTIVAL_GOODS) return goodAdvice(state, good);
    }
    return { code: "festival_wait" };
  }
  // Households and the first festival come first. Repair existing service
  // before spending materials, then secure supplies for the expansion.
  if (!first) {
    // Any missing household workshops would already have taken priority above.
    const { bread, cider, wood, tools } = expansionPlans(state, service, []);
    const priorities = [bread.advice, cider.advice, wood.advice, tools.advice];
    const repair = priorities.find(step => step && step.code !== "capacity");
    if (repair) return repair;
    const shortage = wood.advice ?? tools.advice ?? bread.advice ?? cider.advice;
    if (shortage) return shortage;
  }
  if (bonus <= 0) return { code: "prosperity_goods", action: { kind: "modal", modal: "economy" } };
  return { code: "prosperity_flowing", params: { bonus }, action: { kind: "modal", modal: "economy" } };
}

function orderAdvice(state: GameState): Advice {
  const order = harborOrder(state);
  const docked = state.trader.phase === "docked";
  if (docked && order.fulfilled) return { code: "order_done" };
  const have = state.goods[order.good] ?? 0;
  // A visit is optional. Do not spend building materials chasing a temporary order.
  if (docked && have < order.amount + orderReserve(state, order.good)) {
    return { code: "skip_order", params: { good: order.good }, action: { kind: "modal", modal: "trader" } };
  }
  if (docked) {
    return {
      code: "deliver_order",
      params: { good: order.good, amount: order.amount, gold: order.gold },
      action: { kind: "modal", modal: "trader" },
    };
  }
  return {
    code: "await_trader",
    params: { seconds: traderCountdown(state) },
    action: { kind: "modal", modal: "trader" },
  };
}

export function currentGoal(state: GameState): GoalView {
  const stage = getHarborStage(state);
  const goals = harborGoals(state);
  if (stage >= HARBOR_STAGE_COUNT) {
    return {
      index: HARBOR_STAGE_COUNT,
      stage,
      total: HARBOR_STAGE_COUNT,
      current: HARBOR_STAGE_COUNT,
      target: HARBOR_STAGE_COUNT,
      reward: null,
      advice: affordableAdvice(state, adviceForGoal(state, HARBOR_STAGE_COUNT)),
    };
  }
  const goal = goals[stage]!;
  return {
    index: stage,
    stage,
    total: HARBOR_STAGE_COUNT,
    current: goal.current,
    target: goal.target,
    reward: goal.reward,
    advice: state.speed === 0 && goal.current === goal.target ? { code: "resume_play" } : affordableAdvice(state, adviceForGoal(state, stage)),
  };
}

// --- Optional suggestions for quiet moments ------------------------------------------

export type NudgeAction =
  | GoalAction
  | { kind: "open"; modal: "neighbors"; person: number }
  | { kind: "open"; modal: "calendar" | "council" | "chart" | PathStep };

/** `key` identifies the suggestion for this town. `person` indexes the neighbor album. */
export type Nudge =
  | { key: `post-${number}` | "meet" | `meet-${number}`; code: "post" | "meet"; person: number; action: NudgeAction }
  | { key: string; code: "resume"; advice: Advice; step?: PathStep; action: NudgeAction }
  | { key: string; code: "market"; book: boolean; action: NudgeAction }
  | { key: string; code: "stall" | "dream" | "garden" | "council" | "walk" | PathStep; action: NudgeAction };

/** Nothing to build, buy or repair: the harbor book itself says to let time pass. */
const WAITING = new Set<AdviceCode>([
  "wait_residents",
  "house_fill",
  "under_construction",
  "upgrading",
  "first_settlers",
  "processing",
  "first_batch",
  "stock_arriving",
  "input_arriving",
  "input_wait",
  "pickup",
  "drought_wool",
  "wait_gold",
  "wait_material",
  "await_trader",
  "order_done",
  "skip_order",
  "festival_wait",
]);
/** After the lighthouse the book is a set of offers. Only these repairs still come first. */
const REPAIRS = new Set<AdviceCode>([
  "capacity",
  "blocked_pickup",
  "blocked_supply",
  "unpause",
  "build_woodcutter",
  "buy_material",
  "wait_material",
]);

function isLull(goal: GoalView): boolean {
  const step = currentStep(goal.advice);
  return goal.index >= goal.total ? !REPAIRS.has(step) : WAITING.has(step);
}

/** Building materials a garden must leave behind for the next goal. */
const GARDEN_RESERVE = { gold: 150, wood: 12 };

/** Suggestions for this lull, most timely first. Market day does not wait for a repair once the town stands. */
export function nudges(
  state: GameState,
  goal = currentGoal(state),
  path: CharterPath | null = null,
  goalOpen = false,
): Nudge[] {
  if (isLull(goal)) return suggestions(state, goal, path, goalOpen);
  return goal.index >= goal.total ? suggestions(state, goal, path, goalOpen).filter((n) => n.code === "market") : [];
}

/** Whether the player can act on a step of the charter path right away. */
function pathStepReady(state: GameState, step: PathStep): boolean {
  if (step === "discoveries") return state.gold >= DISCOVERY_TIER_GOLD[1];
  if (step === "campaign") return true;
  const ship = firstShip(state.shipping);
  if (ship) return ship.status === "docked" && !ship.route.auto && !ship.blocked;
  return canAffordShip(state, buildCost(state.shipping ?? createShipping(state), "jolle"));
}

/** Every open suggestion, lull or not. Each opens an existing screen or tool. */
function suggestions(state: GameState, goal: GoalView, path: CharterPath | null, goalOpen: boolean): Nudge[] {
  const list: Nudge[] = [];
  const day = islandDay(state.tick);
  const { hour } = islandTime(state.tick);
  const square = hasSquare(state);
  const stall = state.story?.stall;
  const homes = state.buildings.filter((b) => residentHome(b) && !b.onFire);

  // The very first morning is also a market day, but there is no town to visit yet.
  if (homes.length && state.tick >= TICKS_PER_DAY && fairOn(day) && gathering(day, hour) === "market") {
    const book = square && !stall && hour < 12;
    list.push({ key: "market", code: "market", book, action: { kind: "open", modal: "calendar" } });
  }
  const cast = (state.story?.neighbors ?? []).slice(0, PROJECTS.length);
  let letterWaits = false;
  for (const [person, n] of cast.entries()) {
    if (n.path === undefined || n.opened !== undefined) continue;
    const home = homes.find((b) => b.id === n.home);
    if (home && projectProgress(state, home, PROJECTS[person]![n.path]).ready) {
      letterWaits = true;
      list.push({ key: `post-${person}`, code: "post", person, action: { kind: "open", modal: "neighbors", person } });
    }
  }
  if (cast.every((n) => n.path === undefined)) {
    const person = cast.findIndex((n) => homes.some((b) => b.id === n.home));
    if (person >= 0)
      list.push({ key: "meet", code: "meet", person, action: { kind: "open", modal: "neighbors", person } });
  } else if (!letterWaits && cast.some((n) => n.opened !== undefined)) {
    // The first letter has been read. The guide spaces these out, one resident at a time.
    for (const [person, n] of cast.entries())
      if (n.path === undefined && homes.some((b) => b.id === n.home))
        list.push({ key: `meet-${person}`, code: "meet", person, action: { kind: "open", modal: "neighbors", person } });
  }
  // An open goal card already shows the path, and the dreams once the path is done.
  const onCard = path !== null && goalOpen;
  if (path && !onCard)
    for (const step of path.open)
      if (pathStepReady(state, step)) list.push({ key: step, code: step, action: { kind: "open", modal: step } });
  if (!onCard && goal.index >= goal.total && !state.story?.focus && !Object.keys(state.story?.honors ?? {}).length)
    list.push({ key: "dream", code: "dream", action: { kind: "modal", modal: "harbor", tab: "goals" } });
  if (square && !stall) list.push({ key: "stall", code: "stall", action: { kind: "open", modal: "calendar" } });
  const cost = BUILDING_DEFS.rose_garden.cost;
  if (
    homes.length &&
    goal.advice.code !== "wait_gold" &&
    goal.advice.code !== "wait_material" &&
    state.gold >= cost.gold + GARDEN_RESERVE.gold &&
    state.goods.wood >= cost.wood + GARDEN_RESERVE.wood &&
    !ofType(state, "rose_garden").some((b) => !isDone(b))
  ) {
    const covered = gardenCoverage(state);
    if (homes.every((h) => !covered(h).kinds.length))
      list.push({ key: "garden", code: "garden", action: { kind: "tool", tool: "rose_garden" } });
  }
  if (homes.length && pendingCount(state)) list.push({ key: "council", code: "council", action: { kind: "open", modal: "council" } });
  if (homes.length >= 2) list.push({ key: "walk", code: "walk", action: { kind: "open", modal: "chart" } });
  return list;
}

/** Where to pick up the thread after a break. The followed dream and the charter path outrank an optional building. */
function resumeNudge(state: GameState, goal: GoalView, path: CharterPath | null): Nudge | null {
  const step = path?.open[0];
  if (step) return { key: "resume", code: "resume", advice: goal.advice, step, action: { kind: "open", modal: step } };
  const dream = goal.index >= goal.total && !REPAIRS.has(goal.advice.code) && state.story?.focus;
  const action: GoalAction | undefined = dream ? { kind: "modal", modal: "harbor", tab: "goals" } : goal.advice.action;
  return action ? { key: "resume", code: "resume", advice: goal.advice, action } : null;
}

/** Remembers answered suggestions per town. Keeping it outside the save leaves simulations untouched. */
export interface NudgeMemory {
  read: (seed: number) => string[];
  write: (seed: number, keys: string[]) => void;
}

/** Ticks of 250 ms at normal speed. */
export const NUDGE_TIMING = {
  /** A lull must last this long before it gets a suggestion. */
  settle: 20,
  /** An ignored suggestion leaves by itself. */
  visible: 180,
  /** A required building interrupted it, or its reason is gone. */
  afterInterruption: 120,
  afterUse: 240,
  afterIgnore: 480,
  afterDismiss: 960,
  /** One island day between two residents, so other discoveries get their turn. */
  betweenMeets: TICKS_PER_DAY,
  /** Younger towns need no welcome on return. */
  returning: 240,
} as const;

/** A skipped step of the charter path shares the memory of answered suggestions. */
const SKIP = "skip-";

/** Shows at most one suggestion at a time, with long pauses in between. */
export class NudgeGuide {
  private state: GameState | null = null;
  private done = new Set<string>();
  /** Left unanswered. These may return after the next visit, not during this one. */
  private ignored = new Set<string>();
  private current: Nudge | null = null;
  private returning = false;
  private lastTick = 0;
  private shownFor = 0;
  private calmFor = 0;
  private restUntil = 0;
  /** The last introduction and when it was last visible. */
  private met: { key: string; tick: number } | null = null;
  private readonly memory: NudgeMemory;

  constructor(memory: NudgeMemory) {
    this.memory = memory;
  }

  /**
   * `free` is false while the player builds, inspects, reads or follows the introduction.
   * `goalOpen` means that the goal card already shows the next step.
   */
  public update(
    state: GameState,
    free: boolean,
    goalOpen: boolean,
    sharedGoal?: GoalView,
    path: CharterPath | null = null,
  ): Nudge | null {
    if (state !== this.state) this.enter(state);
    const passed = Math.max(0, state.tick - this.lastTick);
    this.lastTick = state.tick;
    if (!free || state.buildings.some((b) => b.onFire)) {
      this.calmFor = 0;
      return null;
    }
    if (this.returning) {
      const resume = goalOpen ? null : resumeNudge(state, sharedGoal ?? currentGoal(state), path);
      if (resume) return this.show(resume, passed);
      this.returning = false;
      this.current = null;
    }
    if (!this.current && state.tick < this.restUntil) return null;
    if (this.current) {
      // Hold a visible suggestion steady. Only a required building of the harbor goals takes its place.
      const { key } = this.current;
      const goal = sharedGoal ?? currentGoal(state);
      const kept =
        (goal.index >= goal.total || isLull(goal)) && suggestions(state, goal, path, goalOpen).find((n) => n.key === key);
      if (kept) return this.show(kept, passed);
      this.rest(NUDGE_TIMING.afterInterruption);
      return null;
    }
    const next = nudges(state, sharedGoal, path, goalOpen).find((n) => !this.done.has(n.key) && !this.ignored.has(n.key) && !this.tooSoon(n));
    this.calmFor = next ? this.calmFor + passed : 0;
    return next && this.calmFor >= NUDGE_TIMING.settle ? this.show(next, passed) : null;
  }

  /** The player followed or closed the visible suggestion. */
  public settle(used: boolean): void {
    if (!this.current || !this.state) return;
    const { key } = this.current;
    if (this.returning) this.returning = false;
    else {
      this.done.add(key);
      this.memory.write(this.state.seed, [...this.done]);
    }
    this.rest(used ? NUDGE_TIMING.afterUse : NUDGE_TIMING.afterDismiss);
  }

  /** Steps of the charter path this town's player chose to leave out. */
  public skipped(state: GameState): ReadonlySet<PathStep> {
    if (state !== this.state) this.enter(state);
    return new Set(PATH_STEPS.filter((step) => this.done.has(SKIP + step)));
  }

  public skip(state: GameState, step: PathStep): void {
    if (state !== this.state) this.enter(state);
    this.done.add(SKIP + step);
    this.memory.write(state.seed, [...this.done]);
  }

  /** An interrupted introduction may return. Another resident waits. */
  private tooSoon(nudge: Nudge): boolean {
    return (
      nudge.code === "meet" &&
      this.met !== null &&
      this.met.key !== nudge.key &&
      this.lastTick < this.met.tick + NUDGE_TIMING.betweenMeets
    );
  }

  private show(nudge: Nudge, passed: number): Nudge | null {
    this.shownFor = this.current?.key === nudge.key ? this.shownFor + passed : 0;
    this.current = nudge;
    if (nudge.code === "meet") this.met = { key: nudge.key, tick: this.lastTick };
    if (this.shownFor < NUDGE_TIMING.visible) return nudge;
    if (this.returning) this.returning = false;
    else this.ignored.add(nudge.key);
    this.rest(NUDGE_TIMING.afterIgnore);
    return null;
  }

  private rest(ticks: number): void {
    this.current = null;
    this.calmFor = 0;
    this.restUntil = this.lastTick + ticks;
  }

  private enter(state: GameState): void {
    this.state = state;
    // A restarted island keeps its seed but gets a new beginning.
    if (state.tick < 4) this.memory.write(state.seed, []);
    this.done = new Set(this.memory.read(state.seed));
    this.ignored.clear();
    this.current = null;
    this.met = null;
    this.returning = state.tick >= NUDGE_TIMING.returning;
    this.lastTick = state.tick;
    this.shownFor = this.calmFor = this.restUntil = 0;
  }
}

// --- Production bottlenecks ----------------------------------------------------

export type ProductionStatus =
  | "constructing"
  | "paused"
  | "on_fire"
  | "storage_full"
  | "unreachable"
  | "awaiting_pickup"
  | "no_input_stock"
  | "awaiting_input"
  | "incoming_input"
  | "few_trees"
  | "drought"
  | "working";

export function productionStatus(state: GameState, b: Building): ProductionStatus {
  const def = BUILDING_DEFS[b.type];
  if (!isDone(b)) return "constructing";
  if (b.onFire) return "on_fire";
  if (b.paused) return "paused";
  if (!def.produces) return "working";
  const cap = getStorageCapacity(state);
  if (b.outputBuffer >= (def.maxOutputBuffer ?? 4)) {
    if (state.goods[def.produces] >= cap) return "storage_full";
    return hasPickupRoute(state, b) ? "awaiting_pickup" : "unreachable";
  }
  if (def.consumes && b.inputBuffer < 1) {
    if (incoming(state, b)) return "incoming_input";
    return state.goods[def.consumes] <= 0 ? "no_input_stock" : "awaiting_input";
  }
  if (b.type === "woodcutter" && woodcutterEfficiency(state, b.x, b.y) < 0.6) return "few_trees";
  if (DROUGHT_FARMS.has(b.type) && state.droughtTicksRemaining > 0) return "drought";
  return "working";
}

export function statusTone(status: ProductionStatus): "good" | "warn" | "bad" | "neutral" {
  switch (status) {
    case "working":
      return "good";
    case "constructing":
    case "incoming_input":
    case "awaiting_pickup":
    case "awaiting_input":
      return "neutral";
    case "on_fire":
    case "unreachable":
    case "storage_full":
    case "no_input_stock":
      return "bad";
    default:
      return "warn";
  }
}

// --- Coverage ------------------------------------------------------------------

/** Houses whose centers lie within `radius` of a point, plus how many lack `provider` today. */
export function houseCoverage(
  state: GameState,
  center: GridPos,
  radius: number,
  provider: BuildingType,
): { count: number; fresh: number } {
  let count = 0;
  let fresh = 0;
  for (const h of state.buildings) {
    if (h.type !== "house") continue;
    const c = buildingCenterOf(h);
    if (Math.hypot(c.x - center.x, c.y - center.y) > radius) continue;
    count += 1;
    const already =
      provider === "market" ? isCoveredByMarketOrKontor(state, c.x, c.y) : isCoveredBy(state, c.x, c.y, provider);
    if (!already) fresh += 1;
  }
  return { count, fresh };
}

// --- Build previews --------------------------------------------------------------

export interface CostLine {
  res: ResourceKey;
  need: number;
  have: number;
}

export type PreviewNoteCode =
  | "forest_yield"
  | "forest_yield_hint"
  | "fishery_coast"
  | "house_market_ok"
  | "house_no_market"
  | "house_needs_fish"
  | "covers_houses"
  | "market_storage"
  | "drought_now"
  | "weaver_needs_wool"
  | "needs_input"
  | "prosperity_goods"
  | "road_speed";

export interface PreviewNote {
  code: PreviewNoteCode;
  tone: "good" | "neutral" | "warn";
  params?: Record<string, number>;
  /** The good a note is about (raw material of a workshop). */
  good?: GoodType;
}

export interface BuildPreview {
  valid: boolean;
  reason?: PlacementError;
  costs: CostLine[];
  notes: PreviewNote[];
  /** 0..1 forest yield for woodcutters, shown as a meter. */
  yieldRatio?: number;
}

export function costLines(state: GameState, type: BuildingType): CostLine[] {
  const cost = BUILDING_DEFS[type].cost;
  const lines: CostLine[] = [];
  if (cost.gold > 0) lines.push({ res: "gold", need: cost.gold, have: state.gold });
  if (cost.wood > 0) lines.push({ res: "wood", need: cost.wood, have: state.goods.wood });
  if (cost.tools > 0) lines.push({ res: "tools", need: cost.tools, have: state.goods.tools });
  return lines;
}

export function canAfford(state: GameState, type: BuildingType): boolean {
  return costLines(state, type).every((c) => c.have >= c.need);
}

export function buildPreview(state: GameState, type: BuildingType, pos: GridPos): BuildPreview {
  const check = canPlaceBuilding(state, type, pos.x, pos.y);
  const def = BUILDING_DEFS[type];
  const center = centerOf(type, pos.x, pos.y);
  const notes: PreviewNote[] = [];
  let yieldRatio: number | undefined;

  switch (type) {
    case "woodcutter": {
      yieldRatio = woodcutterEfficiency(state, pos.x, pos.y);
      const pct = Math.round(yieldRatio * 100);
      const tone = yieldRatio >= 0.75 ? "good" : yieldRatio >= 0.45 ? "neutral" : "warn";
      notes.push({ code: "forest_yield", tone, params: { pct } });
      if (yieldRatio < 0.75) notes.push({ code: "forest_yield_hint", tone: "neutral" });
      break;
    }
    case "fishery":
      if (check.ok) notes.push({ code: "fishery_coast", tone: "good" });
      break;
    case "house": {
      const covered = isCoveredByMarketOrKontor(state, center.x, center.y);
      notes.push({ code: covered ? "house_market_ok" : "house_no_market", tone: covered ? "good" : "warn" });
      if (state.goods.fish <= 0 && ofType(state, "fishery").length === 0) {
        notes.push({ code: "house_needs_fish", tone: "warn" });
      }
      break;
    }
    case "market":
    case "chapel":
    case "fire_station":
    case "healer":
    case "tavern":
    case "school":
    case "guildhall": {
      const radius = def.serviceRadius ?? 0;
      const cov = houseCoverage(state, center, radius, type);
      notes.push({
        code: "covers_houses",
        tone: cov.fresh > 0 ? "good" : cov.count > 0 ? "neutral" : "warn",
        params: cov,
      });
      if (type === "market") {
        notes.push({ code: "market_storage", tone: "neutral", params: { bonus: def.storageBonus ?? 0 } });
      }
      if (type === "tavern" || type === "guildhall") {
        const p = prosperitySummary(state);
        notes.push({ code: "prosperity_goods", tone: p.bread && p.cider ? "good" : "neutral" });
      }
      break;
    }
    case "road":
      notes.push({ code: "road_speed", tone: "neutral" });
      break;
    default:
      break;
  }
  if (DROUGHT_FARMS.has(type) && state.droughtTicksRemaining > 0) notes.push({ code: "drought_now", tone: "warn" });
  if (def.consumes) {
    const supplier = producerOf(def.consumes);
    if (supplier && ofType(state, supplier).length === 0) {
      notes.push(
        type === "weaver"
          ? { code: "weaver_needs_wool", tone: "warn" }
          : { code: "needs_input", tone: "warn", good: def.consumes },
      );
    }
  }

  return {
    valid: check.ok,
    reason: check.ok ? undefined : check.reason,
    costs: costLines(state, type),
    notes,
    yieldRatio,
  };
}

// --- Demolition ------------------------------------------------------------------

export interface DemolishPreview {
  building: Building;
  allowed: boolean;
  refundWood: number;
  residents: number;
}

/** Resolves any tile of a footprint to its building and explains the demolition. */
export function demolishPreviewAt(state: GameState, tile: GridPos): DemolishPreview | null {
  const b = getBuildingAt(state, tile.x, tile.y);
  return b ? demolishPreview(b, state) : null;
}

export function demolishPreview(b: Building, state: GameState): DemolishPreview {
  return {
    building: b,
    allowed: b.type !== "kontor",
    refundWood: demolitionRefund(state, b.type),
    residents: b.type === "house" ? b.residents : 0,
  };
}

// --- Trading -------------------------------------------------------------------

export interface TradeRow {
  good: GoodType;
  have: number;
  cap: number;
  shipStock: number;
  buy: TradeQuote;
  sell: TradeQuote;
  /** Workshop types on this island that consume the good; selling it can stall them. */
  usedBy: BuildingType[];
}

/**
 * Quotes exactly what one press of a trade button would do. `partial` shrinks the amount to
 * what the treasury and the warehouse allow (see quoteTrade).
 */
export function tradeRows(state: GameState, amount = TRADE_STEP, partial = false): TradeRow[] {
  const cap = computeEconomySummary(state).storageCapacity;
  const built = new Set(state.buildings.map((b) => b.type));
  return ALL_GOODS.filter((good) => TRADER_PRICES[good] !== undefined).map((good) => ({
    good,
    // Older saves may lack the newer goods until they are migrated; treat them as empty.
    have: state.goods[good] ?? 0,
    cap,
    shipStock: state.trader.stock[good] ?? 0,
    buy: quoteTrade(state, "buy", good, amount, partial),
    sell: quoteTrade(state, "sell", good, amount, partial),
    usedBy: consumersOf(good).filter((t) => built.has(t)),
  }));
}
