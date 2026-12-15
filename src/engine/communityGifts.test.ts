import { beforeEach, expect, it } from "vitest";
import { createInitialState, placeBuilding, stepSimulation } from "./simulation.ts";
import { surveySites } from "./sites.ts";
import { deserializeGameState, serializeGameState } from "./save.ts";
import { commission, communityPlan, QUIET_TICKS, quietUntil } from "./works.ts";
import type { GameState } from "./types.ts";

let s: GameState;
beforeEach(() => {
  s = createInitialState(1492, 48, "classic");
  s.stats.harborStage = 5;
  s.stats.festivals = 1;
  s.gold = 1_000_000;
  for (const good of ["fish", "cloth", "bread", "cider", "tools", "wood"] as const) s.goods[good] = 5000;
  // Free plots of their own, because a save drops overlapping houses.
  for (let i = 0; i < 12; i++) {
    const { x, y } = surveySites(s, "house").best!;
    const result = placeBuilding(s, "house", x, y);
    if (!result.ok) throw Error("No plot for house " + i);
    Object.assign(result.building, { id: 100 + i, tier: 2, residents: 8, buildProgress: 100 });
  }
  s.gold = 1_000_000;
  s.goods.wood = 5000;
  s.story = {
    firsts: {},
    honors: {},
    works: { garden: 3, quay: 3, academy: 3 },
    neighbors: Array.from({ length: 6 }, (_, i) => ({ home: 100 + i })),
  };
});

it("waits for all nine stages and never charges for an unavailable or outdated gift", () => {
  const id = communityPlan(s)!.id;
  s.story!.works!.quay = 2;
  expect(communityPlan(s)).toBeUndefined();
  expect(commission(s, id)).toBeUndefined();
  s.story!.works!.quay = 3;
  s.goods.wood = 19;
  expect(commission(s, id)).toBeUndefined();
  expect(s.gold).toBe(1_000_000);
  s.goods.wood = 5000;
  expect(commission(s, id)).toBeDefined();
  const gold = s.gold;
  expect(commission(s, id)).toBeUndefined();
  expect(commission(s, communityPlan(s)!.id)).toBeUndefined();
  expect(s.gold).toBe(gold);
});

it("thanks every family in turn, rises to a fixed price and pays nothing back", () => {
  const seen: number[] = [];
  const prices: number[] = [];
  const texts = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const plan = communityPlan(s)!;
    const before = { gold: s.gold, wood: s.goods.wood, good: s.goods[plan.good] };
    expect(commission(s, plan.id)?.site?.id).toBe(100 + plan.neighbor);
    expect(s.gold).toBe(before.gold - plan.gold);
    expect(s.goods.wood).toBe(before.wood - plan.wood);
    expect(s.goods[plan.good]).toBe(before.good - plan.goods);
    seen.push(plan.neighbor);
    prices.push(plan.gold);
    texts.add(plan.level);
    s.tick += QUIET_TICKS;
  }
  expect(seen).toEqual([0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5]);
  expect(prices[0]).toBe(12000);
  expect(prices.slice(7)).toEqual([40000, 40000, 40000, 40000, 40000]);
  expect(texts.size).toBe(12);
});

it("heals the sick and keeps new trouble away for one island day, also after a reload", () => {
  s.tick = 5000;
  const control = structuredClone(s);
  s.buildings.at(-1)!.sick = true;
  commission(s, communityPlan(s)!.id);
  expect(s.buildings.some((b) => b.sick)).toBe(false);
  s = deserializeGameState(serializeGameState(s))!;
  expect(s.buildings.filter((b) => b.type === "house")).toHaveLength(12);
  const trouble = (town: GameState, ticks: number) => {
    const found = new Set<string>();
    for (let i = 0; i < ticks; i++) {
      stepSimulation(town);
      town.goods.fish = town.goods.cloth = 5000;
      for (const n of town.notices) if (n.code.endsWith("_started")) found.add(n.code);
    }
    return found.size;
  };
  expect(trouble(control, QUIET_TICKS - 1)).toBeGreaterThan(0);
  expect(trouble(s, QUIET_TICKS - 1)).toBe(0);
  expect(quietUntil(s)).toBe(5000 + QUIET_TICKS);
  // The protection ends. It does not switch incidents off for good.
  expect(trouble(s, QUIET_TICKS * 2)).toBeGreaterThan(0);
  expect(quietUntil(s)).toBeUndefined();
});

it("opens towns without gifts unchanged and drops damaged records", () => {
  const reload = () => deserializeGameState(serializeGameState(s))!;
  expect(reload().story).not.toHaveProperty("community");
  commission(s, communityPlan(s)!.id);
  expect(reload().story!.community).toEqual({ tick: 0, latest: 0, gifts: [1, 0, 0, 0, 0, 0] });
  s.story!.community!.tick = 99;
  expect(reload().story).not.toHaveProperty("community");
  s.story!.community = { tick: 0, latest: 3, gifts: [1] };
  expect(reload().story).not.toHaveProperty("community");
});
