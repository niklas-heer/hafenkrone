import { describe, expect, it } from "vitest";
import { followAmbition } from "../engine/ambitions.ts";
import { surveySites } from "../engine/sites.ts";
import { TRADER_PRICES } from "../engine/buildings.ts";
import {
  canPlaceBuilding,
  computeEconomySummary,
  createInitialState,
  placeBuilding,
  stepSimulation,
  woodcutterEfficiency,
} from "../engine/simulation.ts";
import type { Building, BuildingType, GameState, GridPos } from "../engine/types.ts";
import {
  TRADE_STEP,
  anchorForTap,
  buildPreview,
  currentGoal,
  demolishPreviewAt,
  goodAdvice,
  houseUpgradeChecklist,
  productionChain,
  productionStatus,
  prosperitySteps,
  tradeRows,
} from "./advice.ts";
import { formatAdvice } from "./format.ts";
import { renderGoalCard } from "./panels.ts";
import { beginWait, waitEnded } from "./shortWait.ts";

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

describe("household supply advice", () => {
  /** A real town: 96 citizens use three cloth every 32 ticks, two farms make 2.3 wool in that time. */
  function clothTown(farms = 2, looms = 3, residents = 96): GameState {
    const s = createInitialState(1_240_001_492);
    const add = (type: BuildingType) => {
      const pos = surveySites(s, type).best!;
      const placed = placeBuilding(s, type, pos.x, pos.y);
      if (!placed.ok) throw Error(`${type} ${placed.reason}`);
      placed.building.buildProgress = 100;
      return placed.building;
    };
    Object.assign(s, { gold: 5000 });
    Object.assign(s.goods, { wood: 60, tools: 60 });
    for (let i = 0; i < 3; i++) add("fishery");
    for (let i = 0; i < farms; i++) add("sheep_farm");
    for (let i = 0; i < looms; i++) add("weaver").inputBuffer = 1;
    Object.assign(add("house"), { tier: 3, residents });
    Object.assign(s.stats, { harborStage: 5, festivals: 1, toolsProduced: 1, breadProduced: 1, ciderProduced: 1 });
    Object.assign(s, { gold: 800 });
    Object.assign(s.goods, { wood: 20, tools: 10, fish: 120, wool: 0, cloth: 17 });
    return s;
  }
  const farmsOf = (s: GameState) => s.buildings.filter((b) => b.type === "sheep_farm");
  const loomsOf = (s: GameState) => s.buildings.filter((b) => b.type === "weaver");
  const needsFarm = { code: "capacity", action: { kind: "tool", tool: "sheep_farm" } };

  it("names the sheep farm while bought cloth still hides the shortage", () => {
    const s = clothTown();
    const { advice } = currentGoal(s);
    expect(advice).toMatchObject(needsFarm);
    expect(formatAdvice(advice)).toBe("Stoff für 96 Einwohner. Baue noch 1 Schaffarm.");
    expect(renderGoalCard(s, false)).toContain("Schaffarm · 2 gebaut oder geplant, 3 benötigt");
    expect(renderGoalCard(s, false)).toContain('data-tool="sheep_farm"');
    expect(renderGoalCard(s, true)).toContain("Engpass: Wolle");
  });

  it("keeps the advice through deliveries and over a tracked ambition", () => {
    const s = clothTown();
    const loom = loomsOf(s)[0]!;
    const kontor = s.buildings.find((b) => b.type === "kontor")!;
    const cart = { path: [], pathIndex: 0, stepProgress: 0, x: 0, y: 0, amount: 2 };
    s.carts.push(
      { ...cart, id: 901, role: "collect", homeBuildingId: kontor.id, targetBuildingId: loom.id, good: "cloth", state: "to_home" },
      { ...cart, id: 902, role: "supply", homeBuildingId: farmsOf(s)[0]!.id, targetBuildingId: loom.id, good: "wool", state: "to_target" },
    );
    expect(currentGoal(s).advice).toMatchObject(needsFarm);
    expect(followAmbition(s, "garden")).toBe(true);
    expect(renderGoalCard(s, null)).toContain("Baue noch 1 Schaffarm.");
    s.goods.cloth = 0;
    expect(goodAdvice(s, "cloth")).toMatchObject(needsFarm);
  });

  it("plans the whole chain once and counts each new site immediately", () => {
    const s = clothTown(1, 1);
    s.goods.cloth = 3;
    s.goods.wood = 40;
    const initial = currentGoal(s).advice;
    expect(initial.plan).toEqual([
      { type: "sheep_farm", count: 1, target: 3, add: 2 },
      { type: "weaver", count: 1, target: 3, add: 2 },
    ]);
    expect(formatAdvice(initial)).toBe("Stoff für 96 Einwohner. Baue noch 2 Schaffarmen und 2 Webereien.");
    const card = renderGoalCard(s, false);
    expect(card).toContain('data-tool="sheep_farm"');
    expect(card).toContain('data-tool="weaver"');
    const placed: BuildingType[] = [];
    for (let tick = 0; tick < 300; tick++) {
      const { advice } = currentGoal(s);
      if (tick <= 180) {
        const type = placed.length % 2 ? "weaver" : "sheep_farm";
        expect(advice.action, `tick ${tick}`).toEqual({ kind: "tool", tool: type });
        if (tick % 60 === 0) {
          expect(advice.plan?.find(p => p.type === type)?.add).toBe(placed.length < 2 ? 2 : 1);
          const site = surveySites(s, type).best!;
          expect(placeBuilding(s, type, site.x, site.y).ok).toBe(true);
          placed.push(type);
        }
      } else expect(advice.code).not.toBe("capacity");
      stepSimulation(s);
      s.goods.fish = 120;
      s.buildings.find(b => b.type === "house")!.residents = 96;
    }
    expect(placed).toEqual(["sheep_farm", "weaver", "sheep_farm", "weaver"]);
  });

  it("uses a day's wool reserve before adding farms and accounts for more efficient looms", () => {
    const s = clothTown(1, 1);
    s.goods.wool = 100;
    expect(formatAdvice(currentGoal(s).advice)).toBe("Stoff für 96 Einwohner. Baue noch 2 Webereien.");
    s.goods.wool = 0;
    s.discoveries = ["craft"];
    s.story = { firsts: {}, honors: { craft: s.tick } };
    expect(formatAdvice(currentGoal(s).advice)).toBe("Stoff für 96 Einwohner. Baue noch 2 Schaffarmen und 1 Weberei.");
    loomsOf(s)[0]!.paused = true;
    expect(currentGoal(s).advice).toMatchObject({ code: "unpause", params: { type: "weaver" } });
  });

  it("counts everyone for fish but only settlers and citizens for cloth", () => {
    const s = clothTown(1, 1, 110);
    s.buildings.find(b => b.type === "house")!.tier = 1;
    s.goods.fish = 0;
    expect(currentGoal(s).advice.plan).toEqual([{type: "fishery", count: 3, target: 4, add: 1}]);
    s.goods.fish = 120;
    expect(currentGoal(s).advice.code).not.toBe("capacity");
  });

  it("stays on the sheep farm while the town runs dry, then clears once one is planned", () => {
    const s = clothTown();
    while (s.goods.cloth > 0 && s.tick < 2 * 1440) {
      stepSimulation(s);
      s.goods.fish = 120;
      s.droughtTicksRemaining = 0;
      for (const b of s.buildings) {
        b.onFire = false;
        if (b.type === "house") b.residents = 96;
      }
      expect(currentGoal(s).advice, `tick ${s.tick}`).toMatchObject(needsFarm);
    }
    expect(s.goods.cloth).toBe(0);
    const site = surveySites(s, "sheep_farm").best!;
    Object.assign(s.goods, { wood: 20, tools: 10 });
    expect(placeBuilding(s, "sheep_farm", site.x, site.y).ok).toBe(true);
    expect(currentGoal(s).advice.code).not.toBe("capacity");
  });

  it("warns an established town before its first festival, but not a young one", () => {
    const s = clothTown();
    delete s.stats.festivals;
    expect(currentGoal(s).advice).toMatchObject(needsFarm);
    s.buildings.find((b) => b.type === "house")!.residents = 40;
    expect(currentGoal(s).advice.code).not.toBe("capacity");
  });

  it("keeps the cause visible when the new farm is still too expensive", () => {
    const s = clothTown();
    s.gold = 70;
    const { advice } = currentGoal(s);
    expect(advice).toMatchObject({ code: "capacity", action: { kind: "modal", modal: "harbor", tab: "treasury" } });
    expect(formatAdvice(advice)).toBe(
      "Stoff für 96 Einwohner. Baue noch 1 Schaffarm. Für eine Schaffarm fehlen noch 40 Taler.",
    );
  });

  it("keeps the shortcut to a missing building material alongside the plan", () => {
    const s = clothTown();
    delete s.stats.festivals;
    s.goods.wood = 2;
    s.trader.phase = "away";
    const card = renderGoalCard(s, false);
    expect(card).toContain("Baue noch 1 Schaffarm.");
    expect(card).toContain('data-tool="woodcutter"');
    expect(card).not.toContain('data-tool="sheep_farm"');
  });

  it("offers the short wait while income covers the missing gold, until the farm is affordable", () => {
    const s = clothTown();
    s.gold = 109;
    s.speed = 1;
    const wait = beginWait(s, false);
    expect(computeEconomySummary(s).netPerCycle > 0).toBe(wait !== null);
    expect(wait).not.toBeNull();
    expect(wait?.task).toMatchObject({ kind: "goal", code: "wait_gold" });
    s.gold = 110;
    expect(waitEnded(s, wait!)).toBe(true);
  });

  it("asks for another loom only when the looms are the tightest step", () => {
    const { advice } = currentGoal(clothTown(3, 2));
    expect(advice).toMatchObject({ code: "capacity", action: { kind: "tool", tool: "weaver" } });
    expect(formatAdvice(advice)).toBe(
      "Stoff für 96 Einwohner. Baue noch 1 Weberei.",
    );
  });

  it("ignores idle looms when the farms already cover what families use", () => {
    const s = clothTown(2, 5, 56);
    for (const loom of loomsOf(s)) loom.inputBuffer = 0;
    s.goods.cloth = 3;
    expect(currentGoal(s).advice.code).not.toBe("capacity");
  });

  it("does not answer a drought with another farm", () => {
    const s = clothTown(3);
    s.droughtTicksRemaining = 100;
    s.goods.cloth = 2;
    expect(currentGoal(s).advice.code).not.toBe("capacity");
  });

  it("counts bonuses and lets a comfortable stock rest", () => {
    const stocked = clothTown();
    stocked.goods.cloth = 60;
    expect(currentGoal(stocked).advice.code).not.toBe("capacity");
    const skilled = clothTown(3, 2);
    skilled.discoveries = ["craft"];
    expect(currentGoal(skilled).advice.code).not.toBe("capacity");
  });

  it("resumes a paused step instead of adding one", () => {
    const farm = clothTown(3);
    farmsOf(farm)[0]!.paused = true;
    expect(currentGoal(farm).advice).toMatchObject({ code: "unpause", params: { type: "sheep_farm" } });
    const looms = clothTown();
    for (const b of loomsOf(looms)) b.paused = true;
    expect(currentGoal(looms).advice).toMatchObject({ code: "unpause", params: { type: "weaver" } });
  });

  it("reconnects a cut-off farm or loom instead of adding one", () => {
    const cutOff = (s: GameState, b: Building) => {
      const size = b.type === "sheep_farm" ? 3 : 2;
      for (const t of s.tiles)
        if (t.x >= b.x - 1 && t.x <= b.x + size && t.y >= b.y - 1 && t.y <= b.y + size && !t.buildingId)
          t.terrain = "shallow_water";
    };
    const s = clothTown(3);
    const farm = farmsOf(s)[2]!;
    farm.outputBuffer = 4;
    cutOff(s, farm);
    expect(currentGoal(s).advice).toMatchObject({ code: "blocked_pickup", action: { buildingId: farm.id } });
    const t = clothTown(3, 3);
    const loom = loomsOf(t)[2]!;
    loom.inputBuffer = 0;
    t.goods.wool = 6;
    cutOff(t, loom);
    const { advice } = currentGoal(t);
    expect(advice).toMatchObject({ code: "blocked_supply", action: { buildingId: loom.id } });
    expect(formatAdvice(advice)).toContain("Weberei");
  });
});
