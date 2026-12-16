import { describe, expect, it } from "vitest";
import { TICKS_PER_DAY } from "../engine/calendar.ts";
import { surveySites } from "../engine/sites.ts";
import { computeEconomySummary, createInitialState, placeBuilding, stepSimulation } from "../engine/simulation.ts";
import type { BuildingType, GameState } from "../engine/types.ts";
import { currentGoal, productionPlan, productionPlans } from "./advice.ts";
import { renderEconomy } from "./economy.ts";
import { renderGoalCard } from "./panels.ts";

function place(s: GameState, type: BuildingType, site = false) {
  const pos = surveySites(s, type).best!;
  const result = placeBuilding(s, type, pos.x, pos.y);
  if (!result.ok) throw new Error(result.reason);
  if (!site) result.building.buildProgress = 100;
  return result.building;
}

function town() {
  const s = createInitialState(1_240_001_492);
  s.gold = 10_000;
  Object.assign(s.goods, { wood: 200, tools: 200, fish: 300, cloth: 300 });
  Object.assign(s.stats, { harborStage: 5, festivals: 1, toolsProduced: 1, breadProduced: 1, ciderProduced: 1 });
  place(s, "woodcutter");
  place(s, "market");
  for (let i = 0; i < 5; i++) Object.assign(place(s, "house"), { residents: 24, tier: 3 });
  place(s, "tavern");
  place(s, "guildhall");
  return s;
}

describe("production plans", () => {
  it("counts overlapping venues once and matches a full day of service including six festivals", () => {
    const s = town();
    const bread = productionPlan(s, "bread");
    const cider = productionPlan(s, "cider");
    expect(bread).toMatchObject({ people: 120, amount: 108, festivals: 18 });
    expect(cider.amount).toBe(bread.amount);
    expect(bread.steps.map(step => step.target)).toEqual([2, 2, 2]);
    expect(cider.steps.map(step => step.target)).toEqual([2, 2]);
    s.goods.bread = s.goods.cider = 120;
    expect(productionPlan(s, "bread").advice).toBeUndefined();
    for (let i = 0; i < TICKS_PER_DAY; i++) {
      for (const b of s.buildings) {
        b.onFire = false;
        if (b.type === "house") b.residents = 24;
      }
      stepSimulation(s);
    }
    expect(120 - s.goods.bread).toBe(bread.amount);
    expect(120 - s.goods.cider).toBe(cider.amount);
  });

  it("allows all three stages in any order, moves on to cider and stops at the target", () => {
    const s = town();
    const card = renderGoalCard(s, false);
    expect(card).toContain("2 Kornhöfe, 2 Windmühlen und 2 Bäckereien");
    for (const type of ["bakery", "windmill", "grain_farm"] as const) {
      expect(card).toContain('data-tool="' + type + '"');
      place(s, type, true);
      expect(productionPlan(s, "bread").steps.find(step => step.type === type)?.add).toBe(1);
      place(s, type, true);
      expect(renderGoalCard(s, false)).not.toContain('data-tool="' + type + '"');
    }
    expect(currentGoal(s).advice.params?.good).toBe("cider");
    for (const type of ["orchard", "cider_press", "orchard", "cider_press"] as const) place(s, type, true);
    expect(currentGoal(s).advice.code).not.toBe("capacity");
  });

  it("credits flour already made or in transit upstream and repairs stopped stages first", () => {
    const s = town();
    const bakery = place(s, "bakery");
    s.goods.flour = 106;
    s.carts.push({ id: 501, role: "supply", good: "flour", amount: 5, state: "to_target",
      homeBuildingId: s.buildings[0]!.id, targetBuildingId: bakery.id,
      x: 0, y: 0, path: [], pathIndex: 0, stepProgress: 0 });
    expect(productionPlan(s, "bread").steps.map(step => step.add)).toEqual([0, 0, 1]);
    bakery.paused = true;
    expect(currentGoal(s).advice).toMatchObject({code: "unpause", action: {buildingId: bakery.id}});
  });

  it("uses only the materials still owed for upgrades, without charging sites twice", () => {
    const s = town();
    const houses = s.buildings.filter(b => b.type === "house");
    Object.assign(houses[0]!, {tier: 1, upgradeProgress: 3});
    Object.assign(houses[1]!, {tier: 2, upgradeProgress: 1});
    Object.assign(houses[2]!, {tier: 2, upgradeProgress: 0});
    place(s, "house", true);
    s.goods.wood = 7;
    s.goods.tools = 1;
    expect(productionPlan(s, "wood")).toMatchObject({amount: 7, steps: [{target: 0, add: 0}]});
    expect(productionPlan(s, "tools")).toMatchObject({amount: 2, steps: [
      {type: "iron_mine", add: 1}, {type: "smithy", add: 1},
    ]});
    s.goods.ore = 1;
    expect(productionPlan(s, "tools").steps.map(step => step.add)).toEqual([0, 1]);
    s.goods.tools = 2;
    expect(productionPlan(s, "tools").advice).toBeUndefined();
    houses[1]!.upgradeProgress = 0;
    expect(productionPlan(s, "tools").amount).toBe(0);
    expect(renderEconomy(s, computeEconomySummary(s)).match(/class="eco-forecast small"/g)).toHaveLength(6);
  });

  it("budgets every missing stage once and removes the cost when a site is paid for", () => {
    const s = town();
    const before = productionPlans(s);
    // Two grain farms, mills and bakeries, plus two orchards and presses.
    expect(before.wood.construction).toBe(2 * (5 + 6 + 6 + 5 + 6));
    expect(before.tools.construction).toBe(2 * (2 + 3 + 3 + 2 + 3));
    s.goods.wood = before.wood.construction;
    s.goods.tools = before.tools.construction - 1;
    expect(productionPlans(s).tools.steps.map(step => step.add)).toEqual([1, 1]);
    place(s, "bakery", true);
    const after = productionPlans(s);
    expect(after.wood.amount).toBe(s.goods.wood);
    expect(after.tools.amount).toBe(s.goods.tools + 1);
    expect(after.tools.steps.map(step => step.add)).toEqual([1, 1]);
    s.goods.tools++;
    expect(productionPlans(s).tools.advice).toBeUndefined();
  });

  it("uses the actual forest yield when sizing a wood shortfall", () => {
    const s = town();
    const cutter = s.buildings.find(b => b.type === "woodcutter")!;
    for (const tile of s.tiles) {
      if (tile.terrain === "forest" && Math.hypot(tile.x - cutter.x, tile.y - cutter.y) < 8)
        tile.terrain = "grass";
    }
    for (const house of s.buildings.filter(b => b.type === "house"))
      Object.assign(house, {tier: 2, upgradeProgress: 1});
    s.goods.wood = 0;
    // Five upgrades need 20 wood. A bare site yields 16 per day, or 19 with forestry.
    expect(productionPlan(s, "wood")).toMatchObject({amount: 20, steps: [{count: 1, target: 2, add: 1}]});
    s.goods.wood = 1;
    s.discoveries = ["forestry"];
    expect(productionPlan(s, "wood").advice).toBeUndefined();
  });

  it("secures wood before festival expansion, while food and clothing still come first", () => {
    const s = town();
    s.goods.wood = 16;
    const before = productionPlans(s);
    // Two of each workshop would cost 56 wood. One of each costs 28.
    // With 16 in stock, two woodcutters can cover the first set and a spare workshop.
    expect(before.wood.amount).toBe(56);
    expect(before.wood.steps).toEqual([{type: "woodcutter", count: 1, target: 2, add: 1}]);
    expect(currentGoal(s).advice).toEqual(before.wood.advice);
    expect(renderGoalCard(s, false)).toContain("Baue zuerst 1 Holzfäller");
    s.goods.cloth = 0;
    expect(currentGoal(s).advice.params?.good).toBe("cloth");
    s.goods.fish = 0;
    expect(currentGoal(s).advice.params?.good).toBe("fish");
    s.goods.fish = s.goods.cloth = 300;
    const cutter = place(s, "woodcutter", true);
    expect(currentGoal(s).advice.params?.good).toBe("bread");
    cutter.buildProgress = 100;
    cutter.paused = true;
    expect(currentGoal(s).advice).toMatchObject({code: "unpause", action: {buildingId: cutter.id}});
  });

  it("uses ore on hand before opening a mine and keeps the margin out of the bill", () => {
    const s = town();
    s.goods.tools = 12;
    s.goods.ore = 14;
    expect(currentGoal(s).advice.action).toEqual({kind: "tool", tool: "smithy"});
    s.goods.tools = 26;
    expect(productionPlans(s).tools.amount).toBe(26);
    expect(currentGoal(s).advice.params?.good).toBe("bread");
  });
});
