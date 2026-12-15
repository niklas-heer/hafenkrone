import { describe, expect, it } from "vitest";
import { ALL_GOODS, BUILD_MENU_ORDER, BUILDING_DEFS, TRADER_PRICES } from "./buildings.ts";
import { harborOrder } from "./harbor.ts";
import { deserializeGameState, serializeGameState } from "./save.ts";
import {
  canPlaceBuilding,
  computeEconomySummary,
  createInitialState,
  festivalReward,
  getKontor,
  placeBuilding,
  prosperitySummary,
  stepSimulation,
} from "./simulation.ts";
import type { Building, BuildingType, GameState, GoodType } from "./types.ts";

const NEW_BUILDINGS: BuildingType[] = [
  "grain_farm",
  "windmill",
  "bakery",
  "iron_mine",
  "smithy",
  "orchard",
  "cider_press",
  "tavern",
  "guildhall",
];

const NEW_GOODS: GoodType[] = ["grain", "flour", "bread", "ore", "apples", "cider"];

function richState(seed = 1492): GameState {
  const state = createInitialState(seed);
  state.gold = 50000;
  state.goods.wood = 60;
  state.goods.tools = 60;
  state.goods.fish = 60;
  return state;
}

/** Nearest free spot to the Kontor, spiralling outwards. */
function place(state: GameState, type: BuildingType): Building {
  const kontor = getKontor(state)!;
  for (let radius = 1; radius <= 18; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
        const x = kontor.x + dx;
        const y = kontor.y + dy;
        if (!canPlaceBuilding(state, type, x, y).ok) continue;
        const res = placeBuilding(state, type, x, y);
        if (res.ok) return res.building;
      }
    }
  }
  throw new Error(`no spot for ${type}`);
}

function finish(b: Building): Building {
  b.buildProgress = 100;
  return b;
}

function run(state: GameState, ticks: number): void {
  for (let i = 0; i < ticks; i++) stepSimulation(state);
}

describe("production content", () => {
  it("defines every new building as buildable on ordinary land and in the build menu", () => {
    for (const type of NEW_BUILDINGS) {
      const def = BUILDING_DEFS[type];
      expect(def.buildable, type).toBe(true);
      expect(def.requiresCoast, type).toBeUndefined();
      expect(BUILD_MENU_ORDER).toContain(type);
      const state = richState();
      expect(() => place(state, type)).not.toThrow();
    }
    expect(BUILDING_DEFS.grain_farm.footprint).toBe(3);
    expect(BUILDING_DEFS.orchard.footprint).toBe(3);
    expect(BUILDING_DEFS.guildhall.footprint).toBe(3);
    expect(BUILDING_DEFS.tavern.serviceRadius).toBeGreaterThan(0);
    expect(BUILDING_DEFS.guildhall.serviceRadius).toBeGreaterThan(BUILDING_DEFS.tavern.serviceRadius!);
    expect(BUILDING_DEFS.guildhall.cost.gold).toBeGreaterThan(BUILDING_DEFS.chapel.cost.gold * 3);
    for (const good of NEW_GOODS) {
      expect(ALL_GOODS).toContain(good);
      expect(TRADER_PRICES[good].buy).toBeGreaterThan(TRADER_PRICES[good].sell);
    }
  });

  it("keeps the classic start unchanged: new goods at zero, no prosperity, no new stats", () => {
    const state = createInitialState(1492);
    for (const good of NEW_GOODS) expect(state.goods[good]).toBe(0);
    expect(state.goods).toMatchObject({ wood: 38, tools: 24, fish: 16, wool: 0, cloth: 0 });
    expect(state.gold).toBe(2400);
    expect(prosperitySummary(state)).toEqual({
      bread: false,
      cider: false,
      tavernHouses: 0,
      guildhallHouses: 0,
      bonus: 0,
    });
    run(state, 200);
    expect(state.stats.breadProduced).toBeUndefined();
    expect(state.stats.toolsProduced).toBeUndefined();
    expect(state.stats.ciderProduced).toBeUndefined();
    expect(state.stats.festivals).toBeUndefined();
    expect(computeEconomySummary(state).prosperityPerCycle).toBe(0);
  });

  it("bakes bread from grain through flour with physical carriers", () => {
    const state = richState();
    place(state, "grain_farm");
    place(state, "windmill");
    place(state, "bakery");
    let sawFlourCart = false;
    for (let i = 0; i < 700; i++) {
      stepSimulation(state);
      if (state.carts.some((c) => c.good === "flour" && c.role === "supply")) sawFlourCart = true;
    }
    expect(sawFlourCart).toBe(true);
    expect(state.stats.breadProduced ?? 0).toBeGreaterThanOrEqual(8);
    expect(state.goods.bread).toBeGreaterThan(0);
  });

  it("forges tools from ore and presses cider from apples", () => {
    const state = richState();
    const toolsBefore = state.goods.tools;
    const spent = BUILDING_DEFS.iron_mine.cost.tools + BUILDING_DEFS.smithy.cost.tools;
    place(state, "iron_mine");
    place(state, "smithy");
    place(state, "orchard");
    place(state, "cider_press");
    run(state, 800);
    expect(state.stats.toolsProduced ?? 0).toBeGreaterThanOrEqual(8);
    expect(state.stats.ciderProduced ?? 0).toBeGreaterThanOrEqual(8);
    expect(state.goods.tools).toBeGreaterThan(toolsBefore - spent);
    expect(state.goods.cider).toBeGreaterThan(0);
  });

  it("lets a workshop haul a full load to the Kontor with its own carrier", () => {
    const state = richState();
    const mine = finish(place(state, "iron_mine"));
    const kontor = getKontor(state)!;
    mine.outputBuffer = 4;
    stepSimulation(state);
    const cart = state.carts.find((c) => c.homeBuildingId === mine.id);
    expect(cart).toMatchObject({ role: "supply", targetBuildingId: kontor.id, good: "ore", amount: 4 });
    expect(mine.outputBuffer).toBe(0);
    for (let i = 0; i < 120 && state.carts.some((c) => c.id === cart!.id && c.state === "to_target"); i++) {
      stepSimulation(state);
    }
    expect(state.goods.ore).toBeGreaterThanOrEqual(4);
  });

  it("pays a prosperity bonus for bread and cider near a Tavern, more with a Gildehaus", () => {
    const state = richState();
    const houses = [place(state, "house"), place(state, "house")].map(finish);
    for (const h of houses) {
      h.residents = 15;
      h.tier = 2;
    }
    const tavern = finish(place(state, "tavern"));
    expect(prosperitySummary(state).tavernHouses).toBe(2);
    expect(prosperitySummary(state).bonus).toBe(0); // nothing to serve yet

    state.goods.bread = 5;
    const breadOnly = prosperitySummary(state);
    expect(breadOnly).toMatchObject({ bread: true, cider: false, tavernHouses: 2 });
    // 2 houses x 15 residents x (0.05 + 0.05 x 2) x 1 good = 4.5
    expect(breadOnly.bonus).toBe(5);

    state.goods.cider = 5;
    expect(prosperitySummary(state).bonus).toBe(9);

    const base = computeEconomySummary(state);
    expect(base.prosperityPerCycle).toBe(9);
    expect(base.netPerCycle).toBe(base.taxIncomePerCycle + 9 - base.upkeepPerCycle);

    finish(place(state, "guildhall"));
    const withHall = prosperitySummary(state);
    expect(withHall.guildhallHouses).toBe(2);
    // + 2 x 15 x 0.08 x 2 x 2 goods = 9.6 on top of 9
    expect(withHall.bonus).toBe(19);

    tavern.paused = true;
    expect(prosperitySummary(state).tavernHouses).toBe(0);
  });

  it("keeps the first feast within reach even if regular guests would eat the last delivery", () => {
    const s = richState();
    for (let i=0;i<4;i++) finish(place(s, "house")).residents=6;
    finish(place(s, "tavern"));
    s.goods.bread = 3;
    s.goods.cider = 2;
    s.tick = 31;
    stepSimulation(s);
    expect([s.goods.bread, s.goods.cider]).toEqual([3, 2]);
    s.goods.cider++;
    s.tick = 239;
    stepSimulation(s);
    expect(s.stats.festivals).toBe(1);
    expect([s.goods.bread, s.goods.cider]).toEqual([0, 0]);
    s.goods.bread = 1;
    s.tick = 255;
    stepSimulation(s);
    expect(s.goods.bread).toBe(0);
  });

  it("serves guests on the household beat and holds festivals with enough bread and cider", () => {
    const state = richState();
    const houses = [0, 1, 2, 3].map(() => finish(place(state, "house")));
    for (const h of houses) {
      h.residents = 24;
      h.tier = 3;
    }
    finish(place(state, "guildhall"));
    state.goods.bread = 30;
    state.goods.cider = 30;
    state.tick = 31; // next step is a household beat
    stepSimulation(state);
    // 96 served residents eat round(96 / 80) = 1 bread and drink 1 cider
    expect(state.goods.bread).toBe(29);
    expect(state.goods.cider).toBe(29);

    state.tick = 239; // next step is a festival beat
    const gold = state.gold;
    stepSimulation(state);
    expect(state.stats.festivals).toBe(1);
    expect(state.goods.bread).toBe(26);
    expect(state.notices[0]?.code).toBe("festival");
    expect(state.notices[0]?.params).toEqual({ gold: festivalReward(4) });
    expect(state.gold).toBeGreaterThanOrEqual(gold + festivalReward(4));
  });

  it("leaves intermediate goods for the new workshops", () => {
    const state = richState();
    for (const type of NEW_BUILDINGS) if (BUILDING_DEFS[type].produces) finish(place(state, type));
    for (let visit = 0; visit < 18; visit++) {
      state.trader.visits = visit;
      expect(["bread", "cider"]).toContain(harborOrder(state).good);
    }
  });

  it("asks merchants for bread at a premium once the island bakes it", () => {
    const state = richState();
    finish(place(state, "bakery"));
    let sawBread = false;
    for (let visit = 0; visit < 12 && !sawBread; visit++) {
      state.trader.visits = visit;
      const order = harborOrder(state);
      if (order.good === "bread") {
        sawBread = true;
        const price = TRADER_PRICES.bread;
        expect(order.gold).toBeGreaterThan(order.amount * ((price.buy + price.sell) / 2));
      }
    }
    expect(sawBread).toBe(true);
  });
});

describe("production saves", () => {
  it("loads older v3 saves without the new goods and keeps producing", () => {
    const state = richState();
    place(state, "grain_farm");
    place(state, "windmill");
    run(state, 40);
    const raw = JSON.parse(serializeGameState(state)) as Record<string, any>;
    for (const good of NEW_GOODS) {
      delete raw.goods[good];
      delete raw.trader.stock[good];
    }
    const loaded = deserializeGameState(JSON.stringify(raw))!;
    expect(loaded).not.toBeNull();
    for (const good of NEW_GOODS) {
      expect(loaded.goods[good]).toBe(0);
      expect(loaded.trader.stock[good]).toBe(0);
    }
    run(loaded, 300);
    expect(loaded.goods.flour + loaded.buildings.reduce((n, b) => n + b.outputBuffer, 0)).toBeGreaterThan(0);
  });

  it("repairs malformed production stats and replays chains identically after a reload", () => {
    const state = richState(777);
    for (const type of ["grain_farm", "windmill", "bakery", "orchard", "cider_press", "tavern"] as const) {
      place(state, type);
    }
    for (let i = 0; i < 3; i++) place(state, "house");
    run(state, 400);
    expect(state.stats.breadProduced ?? 0).toBeGreaterThan(0);

    const restored = deserializeGameState(serializeGameState(state))!;
    run(state, 300);
    run(restored, 300);
    expect(serializeGameState(restored)).toBe(serializeGameState(state));

    const raw = JSON.parse(serializeGameState(state)) as Record<string, any>;
    raw.stats.breadProduced = "lots";
    raw.stats.festivals = -4;
    raw.stats.toolsProduced = 3.7;
    const repaired = deserializeGameState(JSON.stringify(raw))!;
    expect(repaired.stats.breadProduced).toBe(0);
    expect(repaired.stats.festivals).toBe(0);
    expect(repaired.stats.toolsProduced).toBe(3);
  });
});
