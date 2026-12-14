import { describe, expect, it } from "vitest";
import { surveySites } from "../engine/sites.ts";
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
  productionChain,
  productionStatus,
  prosperitySteps,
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

  it("guides towards prosperity after the fifth goal, starting with the raw material", () => {
    const state = createInitialState(7);
    state.stats.harborStage = 5;
    const goal = currentGoal(state);
    expect(goal.index).toBe(5);
    expect(goal.reward).toBeNull();
    expect(goal.advice.code).toBe("prosperity_next");
    expect(goal.advice.action).toEqual({ kind: "tool", tool: "iron_mine" });
    build(state, "iron_mine");
    expect(currentGoal(state).advice.action).toEqual({ kind: "tool", tool: "smithy" });
  });

  it("does not award local production for an idle workshop or imported goods", () => {
    const state = createInitialState(7);
    state.stats.harborStage = 5;
    build(state, "smithy");
    expect(state.goods.tools).toBeGreaterThan(0);
    expect(prosperitySteps(state)[0]?.done).toBe(false);
    expect(currentGoal(state).advice.action).toEqual({ kind: "tool", tool: "iron_mine" });
    build(state, "iron_mine");
    expect(currentGoal(state).advice.code).toBe("first_batch");
    state.stats.toolsProduced = 1;
    expect(prosperitySteps(state)[0]?.done).toBe(true);
  });

  it("suggests a nearby house when the tavern still has no customers", () => {
    const state = createInitialState(7);
    Object.assign(state.stats, { harborStage: 5, toolsProduced: 1, breadProduced: 1, ciderProduced: 1 });
    build(state, "tavern");
    expect(currentGoal(state).advice).toMatchObject({ code: "tavern_homes", action: { kind: "tool", tool: "house" } });
    const p = surveySites(state, "house").best!;
    const placed = placeBuilding(state, "house", p.x, p.y);
    if (!placed.ok) throw Error(placed.reason);
    placed.building.buildProgress = 100;
    expect(prosperitySteps(state).find((s) => s.key === "tavern")!.done).toBe(true);
  });

  it("asks for bread and cider in stock once every prosperity building serves houses", () => {
    const state = createInitialState(7);
    state.stats.harborStage = 5;
    state.stats.toolsProduced = 1;
    state.stats.breadProduced = 1;
    state.stats.ciderProduced = 1;
    const house = build(state, "house");
    house.residents = 8;
    for (const type of ["tavern", "guildhall"] as const) {
      const at = { x: house.x, y: house.y };
      let placed = false;
      for (let r = 2; r < 12 && !placed; r++) {
        for (const [dx, dy] of [
          [r, 0],
          [-r, 0],
          [0, r],
          [0, -r],
          [r, r],
          [-r, -r],
        ] as const) {
          const res = placeBuilding(state, type, at.x + dx, at.y + dy);
          if (res.ok) {
            res.building.buildProgress = 100;
            placed = true;
            break;
          }
        }
      }
      expect(placed).toBe(true);
    }
    expect(prosperitySteps(state).every((s) => s.done)).toBe(true);
    state.goods.bread = 0;
    state.goods.cider = 0;
    expect(currentGoal(state).advice.code).toBe("prosperity_goods");
    state.goods.bread = 10;
    expect(currentGoal(state).advice.code).toBe("prosperity_flowing");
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

  it("asks settlers for cloth and a chapel on the way to citizens", () => {
    const state = createInitialState(7);
    const house = build(state, "house");
    house.tier = 2;
    const list = houseUpgradeChecklist(state, house);
    expect(list?.items.map((i) => i.key)).toEqual(["residents", "market", "fish", "cloth", "chapel", "satisfaction"]);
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

describe("production chains", () => {
  it("walks each finished good back to its raw material", () => {
    expect(productionChain("bread")).toEqual(["grain_farm", "windmill", "bakery"]);
    expect(productionChain("tools")).toEqual(["iron_mine", "smithy"]);
    expect(productionChain("cider")).toEqual(["orchard", "cider_press"]);
    expect(productionChain("cloth")).toEqual(["sheep_farm", "weaver"]);
    expect(productionChain("fish")).toEqual(["fishery"]);
  });

  it("reports a drought on grain fields and orchards, not only on pastures", () => {
    const state = createInitialState(7);
    const farm = build(state, "grain_farm");
    state.droughtTicksRemaining = 40;
    expect(productionStatus(state, farm)).toBe("drought");
  });

  it("warns before placing a workshop with no supplier", () => {
    const state = createInitialState(7);
    const spot = findSpot(state, "windmill");
    const preview = buildPreview(state, "windmill", spot);
    expect(preview.notes).toContainEqual({ code: "needs_input", tone: "warn", good: "grain" });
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

  it("offers every good and never quotes more than the ship carries", () => {
    const state = createInitialState(7);
    state.trader.phase = "docked";
    state.trader.stock.bread = 3;
    const rows = tradeRows(state);
    expect(rows.map((r) => r.good)).toContain("cider");
    const bread = rows.find((r) => r.good === "bread")!;
    expect(bread.buy).toEqual({ qty: 3, amount: 3 * TRADER_PRICES.bread.buy, ok: true });
  });

  it("marks raw materials that a workshop on the island needs", () => {
    const state = createInitialState(7);
    build(state, "windmill");
    const rows = tradeRows(state);
    expect(rows.find((r) => r.good === "grain")?.usedBy).toEqual(["windmill"]);
    expect(rows.find((r) => r.good === "flour")?.usedBy).toEqual([]);
  });

  it("treats goods missing from an older save as empty", () => {
    const state = createInitialState(7);
    state.trader.phase = "docked";
    delete (state.goods as Partial<GameState["goods"]>).cider;
    delete (state.trader.stock as Partial<GameState["goods"]>).cider;
    const cider = tradeRows(state).find((r) => r.good === "cider")!;
    expect(cider.have).toBe(0);
    expect(cider.buy.reason).toBe("ship_empty");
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
