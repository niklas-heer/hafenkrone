import { describe, it, expect } from "vitest";
import { createInitialState, stepSimulation, placeBuilding } from "../engine/simulation.ts";
import { fulfillHarborOrder, getHarborStage, harborOrder } from "../engine/harbor.ts";
import { surveySites } from "../engine/sites.ts";
import { currentGoal, goodAdvice, productionStatus } from "./advice.ts";
import { formatAdvice } from "./format.ts";
import { remember } from "../engine/story.ts";
import { goodFlow } from "../engine/flows.ts";
import type { BuildingType, GameState } from "../engine/types.ts";

const kapland = () => createInitialState(1_240_001_492);
function build(s: GameState, type: BuildingType) {
  const pos = surveySites(s, type).best!;
  const result = placeBuilding(s, type, pos.x, pos.y);
  if (!result.ok) throw Error(type + " " + result.reason);
  return result.building;
}

describe("Kapland 1492, one decision every fifteen seconds", () => {
  it("reaches the festival without a bot-side cap, failed builds or exhausted material stocks", () => {
    const s = kapland();
    let light = 0;
    let minimum = Infinity;
    while (!s.stats.festivals && s.tick < 20 * 240) {
      if (s.tick % 60 === 0) {
        const { code, action } = currentGoal(s).advice;
        if (action?.kind === "tool") build(s, action.tool);
        if (code === "deliver_order") expect(fulfillHarborOrder(s)).toBe(true);
      }
      stepSimulation(s);
      minimum = Math.min(minimum, s.goods.wood, s.goods.tools);
      if (!light && getHarborStage(s) === 5) light = s.tick;
    }
    expect(Object.keys(s.story!.firsts).sort()).toEqual([
      "chain",
      "contract",
      "family",
      "festival",
      "light",
      "upgrade",
    ]);
    expect(s.story!.firsts.family!.tick).toBeLessThan(s.story!.firsts.upgrade!.tick);
    expect(light).toBeGreaterThan(0);
    expect(light).toBeLessThanOrEqual(345 * 4 + 1);
    expect(s.stats.festivals, formatAdvice(currentGoal(s).advice)).toBe(1);
    expect(s.tick).toBeLessThanOrEqual(720 * 4);
    expect(minimum).toBeGreaterThan(0);
    for (const type of ["sheep_farm", "weaver"]) expect(s.buildings.filter((b) => b.type === type)).toHaveLength(1);
    expect(goodFlow(s, "bread").made).toBeGreaterThan(0);
    expect(goodFlow(s, "bread").used).toBeGreaterThanOrEqual(3);
  });
  it("records the first local cloth after an earlier purchase advanced the charter", () => {
    const s = kapland();
    const loom = build(s, "weaver");
    remember(s, "family", build(s, "house"));
    s.stats.harborStage = 3;
    s.goods.cloth = 3;
    loom.buildProgress = 100;
    loom.inputBuffer = 1;
    for (let i = 0; i < 100 && !s.story?.firsts.chain; i++) stepSimulation(s);
    expect(s.story?.firsts.chain?.building).toBe(loom.id);
  });

  it("dispatches a producer cart only for a backlog and remembers the shipment until unloading", () => {
    const s = kapland();
    const fishery = build(s, "fishery");
    fishery.buildProgress = 100;
    fishery.outputBuffer = 3;
    const prior = s.goods.fish;
    stepSimulation(s);
    expect(s.carts.filter((c) => c.homeBuildingId === fishery.id && c.amount > 0)).toHaveLength(1);
    expect(s.carts.some((c) => c.targetBuildingId === fishery.id && c.role === "collect")).toBe(false);
    expect(goodAdvice(s, "fish").code).toBe("stock_arriving");
    for (let i = 0; i < 80 && s.goods.fish === prior; i++) stepSimulation(s);
    expect(s.goods.fish).toBeGreaterThan(prior);
  });

  it("keeps an existing order fixed, reserves household goods and suggests no duplicate", () => {
    const s = kapland();
    s.stats.harborStage = 4;
    s.trader.phase = "away";
    s.goods[harborOrder(s).good] = 0;
    expect(currentGoal(s).advice.code).toBe("await_trader");
    s.trader.phase = "docked";
    for (const good of ["wool", "cloth", "fish", "wood"] as const) {
      s.trader.order = { good, amount: 10, gold: 80, fulfilled: false };
      s.goods[good] = 0;
      expect(currentGoal(s).advice).toMatchObject({ code: "skip_order", action: { kind: "modal" } });
      s.goods[good] = 20;
      expect(harborOrder(s)).toEqual(s.trader.order);
      expect(currentGoal(s).advice.code).toBe("deliver_order");
    }
  });
  it("follows missing inputs, pickup, direct supplies and loaded returns in the right direction", () => {
    const s = kapland();
    const loom = build(s, "weaver");
    loom.buildProgress = 100;
    expect(goodAdvice(s, "cloth").code).toBe("build_sheep_farm");
    const farm = build(s, "sheep_farm");
    farm.buildProgress = 100;
    farm.paused = true;
    expect(goodAdvice(s, "cloth").code).toBe("unpause");
    farm.paused = false;
    farm.outputBuffer = 1;
    expect(goodAdvice(s, "cloth").code).toBe("pickup");
    stepSimulation(s);
    expect(productionStatus(s, loom)).toBe("incoming_input");
    expect(goodAdvice(s, "cloth").code).toBe("input_arriving");
    const cart = s.carts.find((c) => c.targetBuildingId === loom.id)!;
    cart.state = "to_home";
    expect(productionStatus(s, loom)).not.toBe("incoming_input");
    cart.role = "collect";
    cart.good = "cloth";
    cart.amount = 2;
    expect(goodAdvice(s, "cloth").code).toBe("stock_arriving");
    cart.amount = 0;
    expect(goodAdvice(s, "cloth").code).not.toBe("stock_arriving");
  });
});
