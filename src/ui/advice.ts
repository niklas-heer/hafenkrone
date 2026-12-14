/**
 * Pure, DOM-free analysis that turns game state into player guidance:
 * the current harbor goal's next step, house upgrade checklists, production
 * bottlenecks, build previews and trade quotes. Views format these with i18n.
 */
import { BUILDING_DEFS, TIER_CONFIGS, TRADER_PRICES, ALL_GOODS, UPGRADE_SATISFACTION } from "../engine/buildings.ts";
import {
  HARBOR_STAGE_COUNT,
  getHarborStage,
  harborGoals,
  harborOrder,
  traderCountdown,
} from "../engine/harbor.ts";
import {
  canPlaceBuilding,
  computeEconomySummary,
  demolitionRefund,
  getBuildingAt,
  isCoveredBy,
  isCoveredByMarketOrKontor,
  woodcutterEfficiency,
} from "../engine/simulation.ts";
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
  | { kind: "modal"; modal: "trader" | "harbor"; tab?: "goals" | "treasury" | "chronicle" }
  | { kind: "focus"; pos: GridPos; buildingId: number };

export type AdviceCode =
  | "build_woodcutter"
  | "build_fishery"
  | "build_house"
  | "build_market"
  | "build_sheep_farm"
  | "build_weaver"
  | "build_chapel"
  | "under_construction"
  | "unpause"
  | "need_fish"
  | "more_houses"
  | "wait_residents"
  | "drought_wool"
  | "weaving"
  | "house_fill"
  | "raise_satisfaction"
  | "need_cloth"
  | "need_wood"
  | "need_tools"
  | "upgrading"
  | "first_settlers"
  | "gather_order"
  | "deliver_order"
  | "await_trader"
  | "order_done"
  | "resume_play"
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

/** Explains why a set of buildings of one type is not yet working, if it is not. */
function blockedChainStep(state: GameState, type: BuildingType): Advice | null {
  const list = ofType(state, type);
  if (list.length === 0) {
    return { code: `build_${type}` as AdviceCode, action: { kind: "tool", tool: type } };
  }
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

export type ChecklistKey = "residents" | "market" | "fish" | "cloth" | "chapel" | "satisfaction";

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
    { key: "market", ok: isCoveredByMarketOrKontor(state, c.x, c.y) },
    { key: "fish", ok: state.goods.fish > 0 },
  ];
  if (tier === 2) {
    items.push({ key: "cloth", ok: state.goods.cloth > 0 });
    items.push({ key: "chapel", ok: isCoveredBy(state, c.x, c.y, "chapel") });
  }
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
  const failing = list.items.find((i) => !i.ok && i.key !== "residents" && i.key !== "satisfaction")
    ?? list.items.find((i) => !i.ok);
  if (!failing) {
    const missing = list.materials.find((m) => m.have < m.need);
    if (missing && list.progress >= 0.95) {
      return {
        code: missing.good === "tools" ? "need_tools" : "need_wood",
        params: { missing: missing.need - missing.have },
        action:
          missing.good === "tools"
            ? { kind: "modal", modal: "trader" }
            : { kind: "tool", tool: "woodcutter" },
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
    case "fish":
      return { code: "need_fish", action: { kind: "tool", tool: "fishery" } };
    case "cloth":
      return blockedChainStep(state, "sheep_farm") ??
        blockedChainStep(state, "weaver") ?? { code: "need_cloth", action: focusOf(house) };
    case "chapel":
      return serviceAdvice(state, house, "chapel");
    case "satisfaction":
      return {
        code: "raise_satisfaction",
        params: { current: failing.current ?? 0, target: failing.target ?? 0 },
        action: { kind: "modal", modal: "harbor", tab: "treasury" },
      };
  }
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

const PRODUCER_OF: Partial<Record<GoodType, BuildingType>> = {
  wood: "woodcutter",
  fish: "fishery",
  wool: "sheep_farm",
  cloth: "weaver",
};

function adviceForGoal(state: GameState, index: number): Advice {
  switch (index) {
    case 0:
      return (
        blockedChainStep(state, "woodcutter") ??
        blockedChainStep(state, "fishery") ?? { code: "wait_residents" }
      );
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
      return { code: "sandbox", action: { kind: "modal", modal: "harbor", tab: "chronicle" } };
  }
}

function orderAdvice(state: GameState): Advice {
  const order = harborOrder(state);
  const docked = state.trader.phase === "docked";
  if (docked && order.fulfilled) return { code: "order_done" };
  const have = state.goods[order.good];
  if (have < order.amount) {
    const producer = PRODUCER_OF[order.good];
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
  const cap = computeEconomySummary(state).storageCapacity;
  if (b.outputBuffer >= (def.maxOutputBuffer ?? 4)) {
    if (state.goods[def.produces] >= cap) return "storage_full";
    return hasPickupRoute(state, b) ? "awaiting_pickup" : "unreachable";
  }
  if (def.consumes && b.inputBuffer < 1) {
    return state.goods[def.consumes] <= 0 ? "no_input_stock" : "awaiting_input";
  }
  if (b.type === "woodcutter" && woodcutterEfficiency(state, b.x, b.y) < 0.6) return "few_trees";
  if (b.type === "sheep_farm" && state.droughtTicksRemaining > 0) return "drought";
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
      provider === "market"
        ? isCoveredByMarketOrKontor(state, c.x, c.y)
        : isCoveredBy(state, c.x, c.y, provider);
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
  | "road_speed";

export interface PreviewNote {
  code: PreviewNoteCode;
  tone: "good" | "neutral" | "warn";
  params?: Record<string, number>;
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
    case "healer": {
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
      break;
    }
    case "sheep_farm":
      if (state.droughtTicksRemaining > 0) notes.push({ code: "drought_now", tone: "warn" });
      break;
    case "weaver":
      if (ofType(state, "sheep_farm").length === 0) notes.push({ code: "weaver_needs_wool", tone: "warn" });
      break;
    case "road":
      notes.push({ code: "road_speed", tone: "neutral" });
      break;
    default:
      break;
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
}

/** Quotes exactly what one press of a trade button would do (mirrors tradeWithMerchant). */
export function tradeRows(state: GameState): TradeRow[] {
  const docked = state.trader.phase === "docked";
  const cap = computeEconomySummary(state).storageCapacity;
  return ALL_GOODS.map((good) => {
    const price = TRADER_PRICES[good];
    const have = state.goods[good];
    const shipStock = state.trader.stock[good];

    const room = Math.max(0, Math.min(TRADE_STEP, shipStock, cap - have));
    let buy: TradeQuote = { qty: room, amount: room * price.buy, ok: true };
    if (!docked) buy = { qty: TRADE_STEP, amount: TRADE_STEP * price.buy, ok: false, reason: "trader_away" };
    else if (shipStock <= 0) buy = { qty: 0, amount: 0, ok: false, reason: "ship_empty" };
    else if (have >= cap) buy = { qty: 0, amount: 0, ok: false, reason: "storage_full" };
    else if (state.gold < buy.amount) buy = { ...buy, ok: false, reason: "not_enough_gold" };

    let sell: TradeQuote = { qty: TRADE_STEP, amount: TRADE_STEP * price.sell, ok: true };
    if (!docked) sell = { ...sell, ok: false, reason: "trader_away" };
    else if (have < TRADE_STEP) sell = { ...sell, ok: false, reason: "not_enough_goods" };

    return { good, have, cap, shipStock, buy, sell };
  });
}
