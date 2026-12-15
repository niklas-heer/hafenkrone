/**
 * Pure, DOM-free analysis that turns game state into player guidance:
 * the current harbor goal's next step, house upgrade checklists, production
 * bottlenecks, build previews and trade quotes. Views format these with i18n.
 */
import {
  FESTIVAL_MIN_HOUSES,
  BUILDING_DEFS,
  TIER_CONFIGS,
  TRADER_PRICES,
  ALL_GOODS,
  UPGRADE_SATISFACTION,
} from "../engine/buildings.ts";
import { HARBOR_STAGE_COUNT, getHarborStage, harborGoals, harborOrder, traderCountdown } from "../engine/harbor.ts";
import {
  merchantProceeds,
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
import { hasPickupRoute } from "../engine/townCare.ts";
import type {
  Building,
  BuildingType,
  CitizenTier,
  GameState,
  GoodType,
  GridPos,
  PlacementError,
} from "../engine/types.ts";

/** Amount moved per trade button press. */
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
  | "gather_order"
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
      return {
        code: missing.good === "tools" ? "need_tools" : "need_wood",
        params: { missing: missing.need - missing.have },
        action: missing.good === "tools" ? { kind: "modal", modal: "trader" } : { kind: "tool", tool: "woodcutter" },
      };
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

/** Walks a good's production chain from the raw material forward and names the first gap. */
function goodAdvice(state: GameState, good: GoodType, house?: Building): Advice {
  if (good === "fish") {
    return blockedChainStep(state, "fishery") ?? { code: "need_fish", action: { kind: "tool", tool: "fishery" } };
  }
  for (const type of productionChain(good)) {
    const step = blockedChainStep(state, type);
    if (step) return step;
  }
  if (good === "cloth")
    return { code: "need_cloth", action: house ? focusOf(house) : { kind: "modal", modal: "economy" } };
  return { code: "need_good", params: { good }, action: { kind: "modal", modal: "economy" } };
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
        return blockedChainStep(state, "fishery") ?? { code: "need_fish", action: { kind: "tool", tool: "fishery" } };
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
      if (state.droughtTicksRemaining > 0) {
        return { code: "drought_wool", action: { kind: "tool", tool: "sheep_farm" } };
      }
      const weaver = ofType(state, "weaver").find(isWorking);
      return { code: "weaving", action: weaver ? focusOf(weaver) : undefined };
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
  const workshop = ofType(state, step.tool).find(isWorking);
  return {
    code: "first_batch",
    params: { type: step.tool },
    action: workshop ? focusOf(workshop) : { kind: "modal", modal: "economy" },
  };
}

/** Guidance once the lighthouse burns: the next prosperity building, then keeping bread and cider in stock. */
export function prosperityAdvice(state: GameState): Advice {
  const next = prosperitySteps(state).find((s) => !s.done);
  if (next) {
    const step = nextBuildFor(state, next);
    // A missing building is framed as the next prosperity step; anything else keeps its own advice.
    if (step.code.startsWith("build_") && step.action?.kind === "tool") {
      return { code: "prosperity_next", params: { type: step.action.tool }, action: step.action };
    }
    return step;
  }
  const { bonus, servedHouses } = prosperityDetail(state);
  if (!state.stats.festivals && servedHouses < FESTIVAL_MIN_HOUSES && state.goods.bread && state.goods.cider) {
    return {
      code: "festival_houses",
      params: { count: servedHouses, target: FESTIVAL_MIN_HOUSES },
      action: { kind: "tool", tool: "house" },
    };
  }
  if (bonus <= 0) return { code: "prosperity_goods", action: { kind: "modal", modal: "economy" } };
  return { code: "prosperity_flowing", params: { bonus }, action: { kind: "modal", modal: "economy" } };
}

function orderAdvice(state: GameState): Advice {
  const order = harborOrder(state);
  const docked = state.trader.phase === "docked";
  if (docked && order.fulfilled) return { code: "order_done" };
  const have = state.goods[order.good] ?? 0;
  if (have < order.amount) {
    const chain = productionChain(order.good);
    const producer = chain.find((t) => ofType(state, t).length === 0) ?? chain[chain.length - 1];
    return {
      code: "gather_order",
      params: { good: order.good, missing: order.amount - have },
      action: producer ? { kind: "tool", tool: producer } : { kind: "modal", modal: "trader" },
    };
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
      advice: adviceForGoal(state, HARBOR_STAGE_COUNT),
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
    advice: state.speed === 0 && goal.current === goal.target ? { code: "resume_play" } : adviceForGoal(state, stage),
  };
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

export type TradeBlock = "trader_away" | "ship_empty" | "storage_full" | "not_enough_gold" | "not_enough_goods";

export interface TradeQuote {
  qty: number;
  amount: number;
  ok: boolean;
  reason?: TradeBlock;
}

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

/** Quotes exactly what one press of a trade button would do (mirrors tradeWithMerchant). */
export function tradeRows(state: GameState): TradeRow[] {
  const docked = state.trader.phase === "docked";
  const cap = computeEconomySummary(state).storageCapacity;
  const built = new Set(state.buildings.map((b) => b.type));
  return ALL_GOODS.filter((good) => TRADER_PRICES[good] !== undefined).map((good) => {
    const price = TRADER_PRICES[good];
    // Older saves may lack the newer goods until they are migrated; treat them as empty.
    const have = state.goods[good] ?? 0;
    const shipStock = state.trader.stock[good] ?? 0;
    const usedBy = consumersOf(good).filter((t) => built.has(t));

    const room = Math.max(0, Math.min(TRADE_STEP, shipStock, cap - have));
    let buy: TradeQuote = { qty: room, amount: room * price.buy, ok: true };
    if (!docked) buy = { qty: TRADE_STEP, amount: TRADE_STEP * price.buy, ok: false, reason: "trader_away" };
    else if (shipStock <= 0) buy = { qty: 0, amount: 0, ok: false, reason: "ship_empty" };
    else if (have >= cap) buy = { qty: 0, amount: 0, ok: false, reason: "storage_full" };
    else if (state.gold < buy.amount) buy = { ...buy, ok: false, reason: "not_enough_gold" };

    let sell: TradeQuote = { qty: TRADE_STEP, amount: merchantProceeds(state, good, TRADE_STEP), ok: true };
    if (!docked) sell = { ...sell, ok: false, reason: "trader_away" };
    else if (have < TRADE_STEP) sell = { ...sell, ok: false, reason: "not_enough_goods" };

    return { good, have, cap, shipStock, buy, sell, usedBy };
  });
}
