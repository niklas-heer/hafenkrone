import { describe, expect, it } from "vitest";
import { BUILDING_DEFS } from "./buildings.ts";
import { deserializeGameState, serializeGameState } from "./save.ts";
import {
  FIRE_RECOVERY_BUILD_PROGRESS,
  FIRE_RECOVERY_TICKS,
  REACHABILITY_CHECK_INTERVAL,
  SUPPLY_CHECK_INTERVAL,
  SUPPLY_NOTICE_COOLDOWN,
  canStartIncident,
  checkSupplies,
  updateFire,
} from "./townCare.ts";
import type { Building, BuildingType, GameState, TerrainType, Tile } from "./types.ts";

const SIZE = 32;

/** A flat grass island with no buildings, independent of map generation. */
function blankState(): GameState {
  const tiles: Tile[] = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      tiles.push({ x, y, terrain: "grass", elevation: 2, variant: 0, buildingId: null });
    }
  }
  return {
    version: 3,
    seed: 7,
    rngState: 7,
    tick: 0,
    speed: 1,
    mapWidth: SIZE,
    mapHeight: SIZE,
    tiles,
    nextBuildingId: 1,
    buildings: [],
    nextCartId: 1,
    carts: [],
    goods: { wood: 10, tools: 10, fish: 10, wool: 0, cloth: 0, grain: 0, flour: 0, bread: 0, ore: 0, apples: 0, cider: 0 },
    gold: 500,
    taxLevel: "normal",
    trader: {
      phase: "away",
      x: 0,
      y: 0,
      phaseTicks: 0,
      stock: { wood: 0, tools: 0, fish: 0, wool: 0, cloth: 0, grain: 0, flour: 0, bread: 0, ore: 0, apples: 0, cider: 0 },
    },
    droughtTicksRemaining: 0,
    nextNoticeId: 1,
    notices: [],
    lastIncidentTick: 0,
    stats: {
      peakPopulation: 0,
      firesExtinguished: 0,
      upgradesCompleted: 0,
      tradesCompleted: 0,
      deliveriesCompleted: 0,
    },
  };
}

function setTerrain(state: GameState, x: number, y: number, terrain: TerrainType): void {
  const tile = state.tiles[y * state.mapWidth + x]!;
  tile.terrain = terrain;
  tile.elevation = terrain === "grass" ? 2 : 0;
}

function add(
  state: GameState,
  type: BuildingType,
  x: number,
  y: number,
  patch: Partial<Building> = {},
): Building {
  const b: Building = {
    id: state.nextBuildingId++,
    type,
    x,
    y,
    buildProgress: 100,
    inputBuffer: 0,
    outputBuffer: 0,
    productionProgress: 0,
    efficiency: 1,
    tier: 1,
    residents: type === "house" ? 2 : 0,
    satisfaction: 75,
    upgradeProgress: 0,
    onFire: false,
    fireTicks: 0,
    sick: false,
    sickTicks: 0,
    paused: false,
    ...patch,
  };
  const fp = BUILDING_DEFS[type].footprint;
  for (let dy = 0; dy < fp; dy++) {
    for (let dx = 0; dx < fp; dx++) {
      state.tiles[(y + dy) * state.mapWidth + (x + dx)]!.buildingId = b.id;
    }
  }
  state.buildings.push(b);
  return b;
}

function codes(state: GameState): string[] {
  return state.notices.map((n) => n.code);
}

/** Runs `checkSupplies` for every tick in (from, to], like the simulation loop would. */
function runChecks(state: GameState, to: number): void {
  while (state.tick < to) {
    state.tick += 1;
    checkSupplies(state);
  }
}

describe("canStartIncident", () => {
  it("needs both 60 residents and 4 finished houses", () => {
    const state = blankState();
    for (let i = 0; i < 3; i++) add(state, "house", i * 3, 0, { residents: 20 });
    expect(canStartIncident(state)).toBe(false); // 60 residents, 3 houses

    add(state, "house", 9, 0, { residents: 0, buildProgress: 50 });
    expect(canStartIncident(state)).toBe(false); // the Baustelle is no house yet

    state.buildings.at(-1)!.buildProgress = 100;
    expect(canStartIncident(state)).toBe(true);

    state.buildings[0]!.residents = 19;
    expect(canStartIncident(state)).toBe(false); // 59 residents
  });

  it("does not count residents of a burning house", () => {
    const state = blankState();
    for (let i = 0; i < 4; i++) add(state, "house", i * 3, 0, { residents: 16 });
    expect(canStartIncident(state)).toBe(true);
    state.buildings[0]!.onFire = true;
    expect(canStartIncident(state)).toBe(false);
  });
});

describe("updateFire", () => {
  it("lets a covering fire station put the fire out as before", () => {
    const state = blankState();
    const house = add(state, "house", 2, 2, { onFire: true });
    const outcomes = Array.from({ length: 5 }, () => updateFire(state, house, true));
    expect(outcomes).toEqual(["burning", "burning", "burning", "burning", "extinguished"]);
    expect(house.onFire).toBe(false);
    expect(house.fireTicks).toBe(0);
    expect(house.buildProgress).toBe(100);
    expect(state.stats.firesExtinguished).toBe(1);
  });

  it("rebuilds an unattended building instead of demolishing it", () => {
    const state = blankState();
    const house = add(state, "house", 2, 2, {
      onFire: true,
      tier: 2,
      residents: 9,
      upgradeProgress: 30,
    });
    const fishery = add(state, "fishery", 6, 2, { onFire: true, outputBuffer: 3 });
    const goodsBefore = { ...state.goods };

    for (let t = 1; t < FIRE_RECOVERY_TICKS; t++) {
      expect(updateFire(state, house, false)).toBe("burning");
      expect(updateFire(state, fishery, false)).toBe("burning");
    }
    expect(updateFire(state, house, false)).toBe("recovering");
    expect(updateFire(state, fishery, false)).toBe("recovering");

    expect(state.buildings).toContain(house);
    expect(state.buildings).toContain(fishery);
    expect(house).toMatchObject({
      onFire: false,
      fireTicks: 0,
      buildProgress: FIRE_RECOVERY_BUILD_PROGRESS,
      tier: 2,
      residents: 9,
      upgradeProgress: 0,
    });
    expect(fishery.outputBuffer).toBe(3);
    expect(state.goods).toEqual(goodsBefore);
    expect(state.stats.firesExtinguished).toBe(0);
    expect(state.notices).toEqual([]);
  });

  it("leaves a building that is not burning alone", () => {
    const state = blankState();
    const house = add(state, "house", 2, 2);
    expect(updateFire(state, house, false)).toBe("extinguished");
    expect(house.fireTicks).toBe(0);
    expect(house.buildProgress).toBe(100);
  });
});

describe("checkSupplies shortages", () => {
  it("warns once when fish runs out, then waits for the cooldown", () => {
    const state = blankState();
    add(state, "house", 2, 2, { residents: 6 });
    state.goods.fish = 0;

    runChecks(state, SUPPLY_CHECK_INTERVAL - 1);
    expect(codes(state)).toEqual([]); // only checks on its beat

    runChecks(state, SUPPLY_CHECK_INTERVAL);
    expect(codes(state)).toEqual(["fish_shortage"]);
    expect(state.notices[0]?.severity).toBe("warning");

    runChecks(state, SUPPLY_CHECK_INTERVAL + SUPPLY_NOTICE_COOLDOWN - 1);
    expect(codes(state)).toEqual(["fish_shortage"]);

    runChecks(state, SUPPLY_CHECK_INTERVAL * 2 + SUPPLY_NOTICE_COOLDOWN);
    expect(codes(state)).toEqual(["fish_shortage", "fish_shortage"]);
  });

  it("stays quiet without demand, with stock, or with fish on the way", () => {
    const empty = blankState();
    empty.goods.fish = 0;
    runChecks(empty, SUPPLY_CHECK_INTERVAL * 4);
    expect(codes(empty)).toEqual([]);

    const stocked = blankState();
    add(stocked, "house", 2, 2, { residents: 6 });
    stocked.goods.fish = 1;
    runChecks(stocked, SUPPLY_CHECK_INTERVAL * 4);
    expect(codes(stocked)).toEqual([]);

    const arriving = blankState();
    const house = add(arriving, "house", 2, 2, { residents: 6 });
    arriving.goods.fish = 0;
    arriving.carts.push({
      id: 1,
      role: "collect",
      homeBuildingId: house.id,
      targetBuildingId: house.id,
      good: "fish",
      amount: 2,
      state: "to_home",
      path: [],
      pathIndex: 0,
      stepProgress: 0,
      x: 0,
      y: 0,
    });
    runChecks(arriving, SUPPLY_CHECK_INTERVAL * 4);
    expect(codes(arriving)).toEqual([]);
  });

  it("asks for cloth only once settlers live in town", () => {
    const state = blankState();
    const house = add(state, "house", 2, 2, { residents: 6 });
    state.goods.cloth = 0;
    runChecks(state, SUPPLY_CHECK_INTERVAL);
    expect(codes(state)).toEqual([]);

    house.tier = 2;
    runChecks(state, SUPPLY_CHECK_INTERVAL * 2);
    expect(codes(state)).toEqual(["cloth_shortage"]);
  });
});

describe("checkSupplies unreachable producers", () => {
  /** Kontor at the west edge, a full fishery a few tiles east, open grass between. */
  function strandedSetup(): { state: GameState; fishery: Building } {
    const state = blankState();
    add(state, "kontor", 1, 10);
    const fishery = add(state, "fishery", 12, 10, {
      outputBuffer: BUILDING_DEFS.fishery.maxOutputBuffer ?? 4,
    });
    return { state, fishery };
  }

  /** Surrounds a 2x2 building with water so no carrier can reach it. */
  function moat(state: GameState, b: Building): void {
    for (let y = b.y - 2; y <= b.y + 3; y++) {
      for (let x = b.x - 2; x <= b.x + 3; x++) {
        const inside = x >= b.x - 1 && x <= b.x + 2 && y >= b.y - 1 && y <= b.y + 2;
        if (!inside) setTerrain(state, x, y, "shallow_water");
      }
    }
  }

  it("stays quiet when a hub in range can reach the full producer", () => {
    const { state } = strandedSetup();
    runChecks(state, REACHABILITY_CHECK_INTERVAL * 3);
    expect(codes(state)).toEqual([]);
  });

  it("points at a full producer no hub can reach, once per cooldown", () => {
    const { state, fishery } = strandedSetup();
    moat(state, fishery);

    runChecks(state, REACHABILITY_CHECK_INTERVAL);
    expect(codes(state)).toEqual(["unreachable"]);
    expect(state.notices[0]).toMatchObject({
      severity: "warning",
      params: { building: "fishery" },
      focusPos: { x: fishery.x, y: fishery.y },
    });

    runChecks(state, REACHABILITY_CHECK_INTERVAL + SUPPLY_NOTICE_COOLDOWN - 1);
    expect(codes(state)).toEqual(["unreachable"]);
  });

  it("also flags a full producer outside every hub's range", () => {
    const state = blankState();
    add(state, "kontor", 1, 1);
    add(state, "woodcutter", 28, 28, { outputBuffer: 4 });
    runChecks(state, REACHABILITY_CHECK_INTERVAL);
    expect(codes(state)).toEqual(["unreachable"]);
  });

  it("avoids false alarms while help is already possible or planned", () => {
    const notFull = strandedSetup();
    moat(notFull.state, notFull.fishery);
    notFull.fishery.outputBuffer = 3;

    const storageFull = strandedSetup();
    moat(storageFull.state, storageFull.fishery);
    storageFull.state.goods.fish = 60;

    const cartOnWay = strandedSetup();
    moat(cartOnWay.state, cartOnWay.fishery);
    cartOnWay.state.carts.push({
      id: 1,
      role: "collect",
      homeBuildingId: cartOnWay.state.buildings[0]!.id,
      targetBuildingId: cartOnWay.fishery.id,
      good: "fish",
      amount: 0,
      state: "to_target",
      path: [],
      pathIndex: 0,
      stepProgress: 0,
      x: 0,
      y: 0,
    });

    const paused = strandedSetup();
    moat(paused.state, paused.fishery);
    paused.fishery.paused = true;

    const marketPlanned = blankState();
    add(marketPlanned, "kontor", 1, 1);
    add(marketPlanned, "woodcutter", 28, 28, { outputBuffer: 4 });
    add(marketPlanned, "market", 22, 22, { buildProgress: 40 });

    for (const state of [
      notFull.state,
      storageFull.state,
      cartOnWay.state,
      paused.state,
      marketPlanned,
    ]) {
      runChecks(state, REACHABILITY_CHECK_INTERVAL * 2);
      expect(codes(state)).toEqual([]);
    }
  });

  it("keeps its cooldown across save and load without new save fields", () => {
    const { state, fishery } = strandedSetup();
    moat(state, fishery);
    runChecks(state, REACHABILITY_CHECK_INTERVAL);
    expect(codes(state)).toEqual(["unreachable"]);

    const loaded = deserializeGameState(serializeGameState(state))!;
    expect(Object.keys(loaded).sort()).toEqual(Object.keys(state).sort());
    runChecks(loaded, REACHABILITY_CHECK_INTERVAL * 4);
    expect(codes(loaded)).toEqual(["unreachable"]);
  });
});
