import { describe, expect, it } from "vitest";
import { FESTIVAL_GOODS, FESTIVAL_MIN_HOUSES } from "../engine/buildings.ts";
import {
  canPlaceBuilding,
  computeEconomySummary,
  createInitialState,
  placeBuilding,
  stepSimulation,
  toggleBuildingPause,
} from "../engine/simulation.ts";
import { surveySites } from "../engine/sites.ts";
import type { Building, BuildingType, GameState } from "../engine/types.ts";
import { currentGoal } from "./advice.ts";
import { MAX_WAIT_TICKS, beginWait, waitEnded } from "./shortWait.ts";
import { tutorialStep } from "./start.ts";

const SEED = 1_240_001_492;

function place(state: GameState, type: BuildingType, done = false): Building {
  const best = surveySites(state, type).best;
  let pos: { x: number; y: number } | null = best;
  if (!pos) {
    outer: for (let y = 0; y < state.mapHeight; y++) {
      for (let x = 0; x < state.mapWidth; x++) {
        if (canPlaceBuilding(state, type, x, y).ok) {
          pos = { x, y };
          break outer;
        }
      }
    }
  }
  if (!pos) throw new Error(`no valid site for ${type}`);
  const res = placeBuilding(state, type, pos.x, pos.y);
  if (!res.ok) throw new Error(`${type}: ${res.reason}`);
  if (done) res.building.buildProgress = 100;
  return res.building;
}

describe("shortWait — speed, purity and fires", () => {
  it("allows only player speeds 1 and 2, never mutates state, and stops when paused or set to 3×", () => {
    const state = createInitialState(SEED);
    place(state, "woodcutter");
    expect(currentGoal(state).advice.code).toBe("under_construction");

    state.speed = 0;
    expect(beginWait(state, false)).toBeNull();
    state.speed = 3;
    expect(beginWait(state, false)).toBeNull();

    for (const speed of [1, 2] as const) {
      state.speed = speed;
      const before = structuredClone(state);
      const wait = beginWait(state, false);
      expect(wait).not.toBeNull();
      expect(waitEnded(state, wait!)).toBe(false);
      expect(state).toEqual(before);

      state.speed = 0;
      expect(waitEnded(state, wait!)).toBe(true);
      state.speed = 3;
      expect(waitEnded(state, wait!)).toBe(true);
    }
  });

  it("refuses to start while a fire burns and stops immediately when one breaks out", () => {
    const state = createInitialState(SEED);
    const site = place(state, "woodcutter");
    const kontor = state.buildings.find((b) => b.type === "kontor")!;

    kontor.onFire = true;
    expect(beginWait(state, false)).toBeNull();
    expect(beginWait(state, true)).toBeNull();

    kontor.onFire = false;
    const goalWait = beginWait(state, false)!;
    const tutWait = beginWait(state, true)!;
    expect(goalWait).not.toBeNull();
    expect(tutWait).not.toBeNull();

    site.onFire = true;
    expect(waitEnded(state, goalWait)).toBe(true);
    expect(waitEnded(state, tutWait)).toBe(true);
  });
});

describe("shortWait — tutorial mode", () => {
  it("allows only a valid incomplete site and ends when construction completes or pauses", () => {
    const state = createInitialState(SEED);
    expect(tutorialStep(state)?.type).toBe("woodcutter");
    expect(beginWait(state, true)).toBeNull();

    const woodcutter = place(state, "woodcutter");
    const wait = beginWait(state, true);
    expect(wait).not.toBeNull();

    let ticks = 0;
    while (!waitEnded(state, wait!) && ticks < 100) {
      stepSimulation(state);
      ticks += 1;
    }
    expect(ticks).toBeGreaterThan(10);
    expect(woodcutter.buildProgress).toBe(100);
    expect(tutorialStep(state)?.type).toBe("fishery");
    expect(beginWait(state, true)).toBeNull();

    const fishery = place(state, "fishery");
    const fisheryWait = beginWait(state, true)!;
    expect(fisheryWait).not.toBeNull();
    expect(toggleBuildingPause(state, fishery.id)).toBe(true);
    expect(waitEnded(state, fisheryWait)).toBe(true);
    expect(beginWait(state, true)).toBeNull();
  });

  it("rejects the instant rose garden lesson and completed tutorial", () => {
    const state = createInitialState(SEED);
    place(state, "woodcutter", true);
    place(state, "fishery", true);
    place(state, "house", true);
    expect(tutorialStep(state)?.type).toBe("rose_garden");
    expect(beginWait(state, true)).toBeNull();

    place(state, "rose_garden", true);
    expect(tutorialStep(state)).toBeNull();
    expect(beginWait(state, true)).toBeNull();
  });
});

describe("shortWait — actions, repairs and edge guards", () => {
  it("rejects build prompts, paused workshops, paused Baustellen, blocked pickup, and low satisfaction", () => {
    const state = createInitialState(SEED);
    expect(currentGoal(state).advice.code).toBe("build_woodcutter");
    expect(beginWait(state, false)).toBeNull();

    const woodcutter = place(state, "woodcutter");
    woodcutter.paused = true;
    expect(currentGoal(state).advice.code).toBe("under_construction");
    expect(beginWait(state, false)).toBeNull();

    woodcutter.buildProgress = 100;
    expect(currentGoal(state).advice.code).toBe("unpause");
    expect(beginWait(state, false)).toBeNull();

    // Unreachable workshop with full output triggers blocked_pickup
    const blocked = createInitialState(1492);
    place(blocked, "woodcutter", true);
    const fishery = place(blocked, "fishery", true);
    place(blocked, "house", true);
    blocked.stats.harborStage = 1;
    blocked.goods.fish = 0;
    fishery.outputBuffer = 4;
    for (const tile of blocked.tiles) {
      if (
        tile.x >= fishery.x - 1 &&
        tile.x <= fishery.x + 2 &&
        tile.y >= fishery.y - 1 &&
        tile.y <= fishery.y + 2 &&
        !tile.buildingId
      ) {
        tile.terrain = "deep_water";
      }
    }
    expect(currentGoal(blocked).advice.code).toBe("blocked_pickup");
    expect(beginWait(blocked, false)).toBeNull();

    // Low satisfaction requires player action (tax adjustment)
    const unhappy = createInitialState(SEED);
    unhappy.stats.harborStage = 3;
    unhappy.goods.fish = 10;
    const house = place(unhappy, "house", true);
    house.residents = 8;
    house.satisfaction = 50;
    expect(currentGoal(unhappy).advice.code).toBe("raise_satisfaction");
    expect(beginWait(unhappy, false)).toBeNull();
  });

  it("allows wait_gold only with positive net income and stops once affordable or losing money", () => {
    const state = createInitialState(SEED);
    state.gold = 5;
    expect(currentGoal(state).advice.code).toBe("wait_gold");
    expect(computeEconomySummary(state).netPerCycle).toBeLessThanOrEqual(0);
    expect(beginWait(state, false)).toBeNull();

    // Add an occupied house so taxes exceed upkeep
    state.gold = 200;
    const house = place(state, "house", true);
    house.residents = 8;
    state.gold = 5;
    expect(currentGoal(state).advice.code).toBe("wait_gold");
    expect(computeEconomySummary(state).netPerCycle).toBeGreaterThan(0);

    const wait = beginWait(state, false)!;
    expect(wait).not.toBeNull();
    expect(waitEnded(state, wait)).toBe(false);

    // Once gold is enough to build the woodcutter, advice switches to build_woodcutter
    state.gold = 100;
    expect(currentGoal(state).advice.code).toBe("build_woodcutter");
    expect(waitEnded(state, wait)).toBe(true);

    // If net income drops to <= 0 mid-wait, stop immediately
    state.gold = 5;
    const wait2 = beginWait(state, false)!;
    house.residents = 0;
    expect(computeEconomySummary(state).netPerCycle).toBeLessThanOrEqual(0);
    expect(waitEnded(state, wait2)).toBe(true);
  });

  it("handles wait_material and buy_material based on whether the trader is docked", () => {
    const state = createInitialState(SEED);
    state.stats.harborStage = 2;
    place(state, "sheep_farm", true);
    state.goods.tools = 0;

    // Trader away -> waiting for trader to dock is a valid wait
    state.trader.phase = "away";
    expect(currentGoal(state).advice.code).toBe("wait_material");
    const wait = beginWait(state, false)!;
    expect(wait).not.toBeNull();

    // Trader docks -> wait ends and buy_material is rejected (player action)
    state.trader.phase = "docked";
    state.trader.stock.tools = 10;
    expect(waitEnded(state, wait)).toBe(true);
    expect(currentGoal(state).advice.code).toBe("buy_material");
    expect(beginWait(state, false)).toBeNull();

    // Trader docked but ship has no tools -> wait_material while docked is rejected
    state.trader.stock.tools = 0;
    expect(currentGoal(state).advice.code).toBe("wait_material");
    expect(beginWait(state, false)).toBeNull();
  });

  it("rejects post-festival open sandbox states", () => {
    const state = createInitialState(SEED);
    Object.assign(state.stats, {
      harborStage: 5,
      toolsProduced: 1,
      breadProduced: 1,
      ciderProduced: 1,
      festivals: 1,
    });
    state.gold = 2000;
    state.goods.wood = 40;
    state.goods.tools = 20;
    state.goods.fish = 60; // No fishery yet, but more than a day of fish.
    place(state, "woodcutter", true);
    const house = place(state, "house", true);
    house.residents = 8;
    place(state, "tavern", true);
    place(state, "guildhall", true);

    state.goods.bread = 0;
    state.goods.cider = 0;
    // Missing suppliers are now actionable. Once all are present the town
    // returns to free play, even if the first batch is still in production.
    state.goods.wood = state.goods.tools = 40;
    expect(currentGoal(state).advice).toMatchObject({code: "capacity", params: {good: "bread"}});
    expect(beginWait(state, false)).toBeNull();
    for (const type of ["grain_farm", "windmill", "bakery", "orchard", "cider_press"] as const) {
      state.goods.wood = state.goods.tools = 40;
      place(state, type, true);
    }
    expect(currentGoal(state).advice.code).toBe("prosperity_goods");
    expect(beginWait(state, false)).toBeNull();

    state.goods.bread = 10;
    state.goods.cider = 10;
    expect(currentGoal(state).advice.code).toBe("prosperity_flowing");
    expect(beginWait(state, false)).toBeNull();
  });

  it("rejects deliver_order when ready and allows skip_order until deliverable or departure", () => {
    const state = createInitialState(SEED);
    state.stats.harborStage = 4;
    state.trader.phase = "docked";
    state.trader.visits = 1;
    state.trader.order = { good: "wood", amount: 8, gold: 90, fulfilled: false };

    state.goods.wood = 20;
    expect(currentGoal(state).advice.code).toBe("deliver_order");
    expect(beginWait(state, false)).toBeNull();

    state.goods.wood = 4;
    expect(currentGoal(state).advice.code).toBe("skip_order");
    const wait = beginWait(state, false)!;
    expect(wait).not.toBeNull();
    expect(waitEnded(state, wait)).toBe(false);

    // Becomes deliverable while docked -> wait stops so player can deliver
    state.goods.wood = 20;
    expect(currentGoal(state).advice.code).toBe("deliver_order");
    expect(waitEnded(state, wait)).toBe(true);
  });
});

describe("shortWait — routine waits, fluctuations, trader, festival and cap", () => {
  it("tracks working construction to completion and stops when the site is paused", () => {
    const state = createInitialState(SEED);
    const woodcutter = place(state, "woodcutter");
    expect(currentGoal(state).advice.code).toBe("under_construction");

    const wait = beginWait(state, false)!;
    expect(wait).not.toBeNull();

    // Pausing mid-wait stops it even though advice code stays under_construction
    woodcutter.paused = true;
    expect(waitEnded(state, wait)).toBe(true);
    woodcutter.paused = false;

    const liveWait = beginWait(state, false)!;
    let ticks = 0;
    while (!waitEnded(state, liveWait) && ticks < 100) {
      stepSimulation(state);
      ticks += 1;
    }
    expect(woodcutter.buildProgress).toBe(100);
    expect(currentGoal(state).advice.code).toBe("build_fishery");
  });

  it("tracks goods in transit and routine production, stopping when the exact task changes", () => {
    const state = createInitialState(SEED);
    state.stats.harborStage = 2;
    const farm = place(state, "sheep_farm", true);
    const loom = place(state, "weaver", true);
    state.goods.wool = 0;
    state.goods.cloth = 0;

    // 1. Routine production (first_batch) on sheep farm
    expect(currentGoal(state).advice.code).toBe("first_batch");
    const prodWait = beginWait(state, false)!;
    expect(prodWait).not.toBeNull();
    // Pausing stops it immediately
    farm.paused = true;
    expect(waitEnded(state, prodWait)).toBe(true);
    farm.paused = false;

    // 2. Output ready -> pickup -> direct supply cart (input_arriving)
    farm.outputBuffer = 1;
    expect(currentGoal(state).advice.code).toBe("pickup");
    const pickupWait = beginWait(state, false)!;
    expect(pickupWait).not.toBeNull();

    stepSimulation(state);
    expect(currentGoal(state).advice.code).toBe("input_arriving");
    expect(waitEnded(state, pickupWait)).toBe(true);

    // 3. input_arriving stays active until cart arrives and weaver starts processing
    const arrivingWait = beginWait(state, false)!;
    expect(arrivingWait).not.toBeNull();
    let ticks = 0;
    while (!waitEnded(state, arrivingWait) && ticks < 100) {
      stepSimulation(state);
      ticks += 1;
    }
    expect(ticks).toBeGreaterThan(0);
    expect(ticks).toBeLessThan(100);
    expect(loom.inputBuffer).toBeGreaterThan(0);
    expect(currentGoal(state).advice.code).toBe("processing");

    // 4. stock_arriving (own cart hauling fish back to warehouse) ends once unloaded
    const fishState = createInitialState(SEED);
    fishState.stats.harborStage = 1;
    place(fishState, "woodcutter", true);
    const fishery = place(fishState, "fishery", true);
    place(fishState, "house", true);
    fishState.goods.fish = 0;
    fishery.outputBuffer = 3;
    stepSimulation(fishState);
    expect(currentGoal(fishState).advice.code).toBe("stock_arriving");
    const stockWait = beginWait(fishState, false)!;
    expect(stockWait).not.toBeNull();
    let stockTicks = 0;
    while (!waitEnded(fishState, stockWait) && stockTicks < 100) {
      stepSimulation(fishState);
      stockTicks += 1;
    }
    expect(stockTicks).toBeGreaterThan(0);
    expect(stockTicks).toBeLessThan(100);
    expect(fishState.goods.fish).toBeGreaterThan(0);
    expect(currentGoal(fishState).advice.code).not.toBe("stock_arriving");
  });

  it("ignores resident and upgrade-progress value fluctuations until the actual task changes", () => {
    // Moving in (wait_residents) across population growth
    const s1 = createInitialState(SEED);
    place(s1, "woodcutter", true);
    place(s1, "fishery", true);
    s1.stats.harborStage = 1;
    s1.goods.fish = 10;
    const h1 = place(s1, "house", true);
    const h2 = place(s1, "house", true);
    h1.residents = 3;
    h2.residents = 3;
    expect(currentGoal(s1).advice.code).toBe("wait_residents");
    const resWait = beginWait(s1, false)!;
    expect(resWait).not.toBeNull();

    h1.residents = 6;
    h2.residents = 5;
    expect(waitEnded(s1, resWait)).toBe(false);

    // Reaches target population (12) on next tick -> stage advances -> stops
    h2.residents = 6;
    stepSimulation(s1);
    expect(s1.stats.harborStage).toBeGreaterThanOrEqual(2);
    expect(waitEnded(s1, resWait)).toBe(true);

    // house_fill ignores params.current changes; upgrading ignores params.pct changes
    const s3 = createInitialState(SEED);
    s3.stats.harborStage = 3;
    s3.goods.fish = 10;
    s3.goods.cloth = 10;
    const house = place(s3, "house", true);
    house.tier = 2;
    house.residents = 10;
    house.satisfaction = 95;
    place(s3, "chapel", true);

    expect(currentGoal(s3).advice.code).toBe("house_fill");
    const fillWait = beginWait(s3, false)!;
    expect(fillWait).not.toBeNull();
    house.residents = 14;
    expect(currentGoal(s3).advice.params?.current).toBe(14);
    expect(waitEnded(s3, fillWait)).toBe(false);

    // House reaches maxResidents (16) -> switches to upgrading -> fillWait ends
    house.residents = 16;
    expect(currentGoal(s3).advice.code).toBe("upgrading");
    expect(waitEnded(s3, fillWait)).toBe(true);

    const upWait = beginWait(s3, false)!;
    expect(upWait).not.toBeNull();
    house.upgradeProgress = 10;
    expect(waitEnded(s3, upWait)).toBe(false);
    house.upgradeProgress = 40;
    expect(waitEnded(s3, upWait)).toBe(false);
    house.tier = 3;
    expect(waitEnded(s3, upWait)).toBe(true);
  });

  it("ignores await_trader countdown fluctuations, stops when trader docks, and tolerates already-docked waits", () => {
    const state = createInitialState(SEED);
    state.stats.harborStage = 4;
    state.trader.phase = "approaching";
    state.trader.phaseTicks = 0;
    expect(currentGoal(state).advice.code).toBe("await_trader");
    const initialSeconds = Number(currentGoal(state).advice.params?.seconds);

    const wait = beginWait(state, false)!;
    expect(wait).not.toBeNull();

    // Advance while still approaching: countdown drops, wait continues
    for (let i = 0; i < 20; i++) stepSimulation(state);
    expect(state.trader.phase).toBe("approaching");
    expect(Number(currentGoal(state).advice.params?.seconds)).toBeLessThan(initialSeconds);
    expect(waitEnded(state, wait)).toBe(false);

    // Continue until trader docks -> wait ends immediately
    let ticks = 0;
    while (!waitEnded(state, wait) && ticks < 100) {
      stepSimulation(state);
      ticks += 1;
    }
    expect(state.trader.phase).toBe("docked");
    expect(waitEnded(state, wait)).toBe(true);

    // An unrelated wait (under_construction) started while trader is ALREADY docked does not abort on tick 0
    const dockedBuild = createInitialState(SEED);
    dockedBuild.trader.phase = "docked";
    dockedBuild.trader.visits = 1;
    place(dockedBuild, "woodcutter");
    const buildWait = beginWait(dockedBuild, false)!;
    expect(buildWait).not.toBeNull();
    expect(waitEnded(dockedBuild, buildWait)).toBe(false);

    // But a trader docking during an unrelated wait stops it immediately
    const approachingBuild = createInitialState(SEED);
    approachingBuild.trader.phase = "approaching";
    place(approachingBuild, "woodcutter");
    const bWait = beginWait(approachingBuild, false)!;
    expect(bWait).not.toBeNull();
    approachingBuild.trader.phase = "docked";
    expect(waitEnded(approachingBuild, bWait)).toBe(true);
  });

  it("allows festival_wait and stops when a festival occurs (including during another wait)", () => {
    const state = createInitialState(SEED);
    Object.assign(state.stats, {
      harborStage: 5,
      toolsProduced: 1,
      breadProduced: 1,
      ciderProduced: 1,
    });
    state.gold = 2000;
    state.goods.wood = 40;
    state.goods.tools = 20;
    state.goods.fish = 40;
    state.goods.bread = FESTIVAL_GOODS + 4;
    state.goods.cider = FESTIVAL_GOODS + 4;

    const tavern = place(state, "tavern", true);
    let houses = 0;
    for (let dy = -6; dy <= 6 && houses < FESTIVAL_MIN_HOUSES; dy++) {
      for (let dx = -6; dx <= 6 && houses < FESTIVAL_MIN_HOUSES; dx++) {
        const res = placeBuilding(state, "house", tavern.x + dx, tavern.y + dy);
        if (res.ok) {
          res.building.buildProgress = 100;
          res.building.residents = 8;
          houses += 1;
        }
      }
    }
    expect(houses).toBe(FESTIVAL_MIN_HOUSES);
    state.tick = 200;
    state.trader.phase = "away";
    state.trader.phaseTicks = 0;

    expect(currentGoal(state).advice.code).toBe("festival_wait");
    const wait = beginWait(state, false)!;
    expect(wait).not.toBeNull();

    let ticks = 0;
    while (!waitEnded(state, wait) && ticks < 100) {
      stepSimulation(state);
      ticks += 1;
    }
    expect(state.stats.festivals).toBe(1);
    expect(state.tick).toBe(240);
    expect(waitEnded(state, wait)).toBe(true);

    // Festival also interrupts another wait (e.g. under_construction)
    const other = createInitialState(SEED);
    place(other, "woodcutter");
    const otherWait = beginWait(other, false)!;
    expect(waitEnded(other, otherWait)).toBe(false);
    other.stats.festivals = 1;
    expect(waitEnded(other, otherWait)).toBe(true);
  });

  it("caps any wait at MAX_WAIT_TICKS (240) and stops if the clock moves backwards", () => {
    const state = createInitialState(SEED);
    state.stats.harborStage = 4;
    state.trader.phase = "away";
    state.trader.phaseTicks = 0;
    state.tick = 100;

    const wait = beginWait(state, false)!;
    expect(wait).not.toBeNull();

    state.tick = 100 + MAX_WAIT_TICKS - 1;
    expect(waitEnded(state, wait)).toBe(false);

    state.tick = 100 + MAX_WAIT_TICKS;
    expect(waitEnded(state, wait)).toBe(true);

    state.tick = 99;
    expect(waitEnded(state, wait)).toBe(true);
  });
});
