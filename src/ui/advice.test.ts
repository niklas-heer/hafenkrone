import { describe, expect, it } from "vitest";
import { TRADER_PRICES } from "../engine/buildings.ts";
import {
  canPlaceBuilding,
  computeEconomySummary,
  createInitialState,
  placeBuilding,
  woodcutterEfficiency,
} from "../engine/simulation.ts";
import type { Building, BuildingType, GameState, GridPos } from "../engine/types.ts";
import {
  TRADE_STEP,
  anchorForTap,
  buildPreview,
  currentGoal,
  demolishPreviewAt,
  houseUpgradeChecklist,
  productionStatus,
  tradeRows,
} from "./advice.ts";

function findSpot(state: GameState, type: BuildingType): GridPos {
  for (let y = 0; y < state.mapHeight; y++) {
    for (let x = 0; x < state.mapWidth; x++) {
      if (canPlaceBuilding(state, type, x, y).ok) return { x, y };
    }
  }
  throw new Error(`no spot for ${type}`);
}

function build(state: GameState, type: BuildingType): Building {
  const pos = findSpot(state, type);
  const res = placeBuilding(state, type, pos.x, pos.y);
  if (!res.ok) throw new Error(res.reason);
  res.building.buildProgress = 100;
  return res.building;
}

describe("currentGoal", () => {
  it("starts with the workshop goal and offers to build a woodcutter", () => {
    const state = createInitialState(7);
    const goal = currentGoal(state);
    expect(goal.index).toBe(0);
    expect(goal.target).toBe(2);
    expect(goal.advice.code).toBe("build_woodcutter");
    expect(goal.advice.action).toEqual({ kind: "tool", tool: "woodcutter" });
  });

  it("moves the advice on to the fishery once a woodcutter works", () => {
    const state = createInitialState(7);
    build(state, "woodcutter");
    expect(currentGoal(state).advice.action).toEqual({ kind: "tool", tool: "fishery" });
  });

  it("explains how to claim an already completed goal on a paused legacy island", () => {
    const state = createInitialState(7);
    delete state.stats.harborStage;
    state.speed = 0;
    build(state, "woodcutter");
    build(state, "fishery");
    expect(currentGoal(state).advice.code).toBe("resume_play");
    expect(state.stats.harborStage).toBeUndefined();
  });

  it("switches to sandbox guidance after the fifth goal", () => {
    const state = createInitialState(7);
    state.stats.harborStage = 5;
    const goal = currentGoal(state);
    expect(goal.index).toBe(5);
    expect(goal.reward).toBeNull();
    expect(goal.advice.code).toBe("sandbox");
  });
});

describe("build previews", () => {
  it("reports the same forest yield the simulation uses", () => {
    const state = createInitialState(7);
    const pos = findSpot(state, "woodcutter");
    const preview = buildPreview(state, "woodcutter", pos);
    expect(preview.yieldRatio).toBeCloseTo(woodcutterEfficiency(state, pos.x, pos.y));
    expect(preview.notes[0]?.code).toBe("forest_yield");
  });

  it("flags missing materials with the actual stock", () => {
    const state = createInitialState(7);
    const spot = findSpot(state, "chapel");
    state.goods.tools = 0;
    const preview = buildPreview(state, "chapel", spot);
    const tools = preview.costs.find((c) => c.res === "tools");
    expect(tools).toEqual({ res: "tools", need: 4, have: 0 });
    expect(preview.valid).toBe(false);
    expect(preview.reason).toBe("not_enough_tools");
  });

  it("centers a 3×3 footprint under the tapped tile", () => {
    expect(anchorForTap("market", { x: 10, y: 10 })).toEqual({ x: 9, y: 9 });
    expect(anchorForTap("house", { x: 10, y: 10 })).toEqual({ x: 10, y: 10 });
  });
});

describe("demolish preview", () => {
  it("resolves any tile of a footprint to its building", () => {
    const state = createInitialState(7);
    const market = build(state, "market");
    const corner = demolishPreviewAt(state, { x: market.x + 2, y: market.y + 2 });
    expect(corner?.building.id).toBe(market.id);
    expect(corner?.allowed).toBe(true);
    expect(corner?.refundWood).toBe(4);
  });
});

describe("house checklist", () => {
  it("lists tier 1 requirements and upgrade materials", () => {
    const state = createInitialState(7);
    const house = build(state, "house");
    house.residents = 3;
    const list = houseUpgradeChecklist(state, house);
    expect(list?.nextTier).toBe(2);
    expect(list?.items.map((i) => i.key)).toEqual(["residents", "market", "fish", "satisfaction"]);
    expect(list?.items[0]).toMatchObject({ ok: false, current: 3, target: 8 });
    expect(list?.materials).toEqual([{ good: "wood", need: 3, have: state.goods.wood }]);
  });

  it("returns null for top-tier houses", () => {
    const state = createInitialState(7);
    const house = build(state, "house");
    house.tier = 3;
    expect(houseUpgradeChecklist(state, house)).toBeNull();
  });
});

describe("production status", () => {
  it("explains a weaver waiting for wool", () => {
    const state = createInitialState(7);
    const weaver = build(state, "weaver");
    state.goods.wool = 0;
    expect(productionStatus(state, weaver)).toBe("no_input_stock");
    state.goods.wool = 5;
    expect(productionStatus(state, weaver)).toBe("awaiting_input");
  });
});

describe("trade quotes", () => {
  it("blocks trading while the ship is away", () => {
    const state = createInitialState(7);
    state.trader.phase = "away";
    for (const row of tradeRows(state)) {
      expect(row.buy.ok).toBe(false);
      expect(row.buy.reason).toBe("trader_away");
    }
  });

  it("quotes the real quantity and price when storage is nearly full", () => {
    const state = createInitialState(7);
    state.trader.phase = "docked";
    const cap = computeEconomySummary(state).storageCapacity;
    state.goods.fish = cap - 2;
    state.trader.stock.fish = 20;
    const fish = tradeRows(state).find((r) => r.good === "fish")!;
    expect(fish.buy).toEqual({ qty: 2, amount: 2 * TRADER_PRICES.fish.buy, ok: true });
    expect(fish.sell).toEqual({ qty: TRADE_STEP, amount: TRADE_STEP * TRADER_PRICES.fish.sell, ok: true });
  });
});


describe("workshop pickup advice", () => {
  it("distinguishes an inaccessible workshop from a busy cart and a full warehouse", () => {
    const state = createInitialState(1492);
    const result = placeBuilding(state, "woodcutter", 26, 31);
    if (!result.ok) throw new Error(result.reason);
    const workshop = result.building;
    workshop.buildProgress = 100;
    workshop.outputBuffer = 4;
    expect(productionStatus(state, workshop)).toBe("awaiting_pickup");
    for (const tile of state.tiles) {
      if (tile.x >= 25 && tile.x <= 28 && tile.y >= 30 && tile.y <= 33 && !tile.buildingId) {
        tile.terrain = "shallow_water";
      }
    }
    expect(productionStatus(state, workshop)).toBe("unreachable");
    state.goods.wood = computeEconomySummary(state).storageCapacity;
    expect(productionStatus(state, workshop)).toBe("storage_full");
  });
});
