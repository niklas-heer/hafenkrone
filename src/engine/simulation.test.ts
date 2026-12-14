import { describe, expect, it } from "vitest";
import { BUILDING_DEFS } from "./buildings.ts";
import { getTile } from "./pathfinding.ts";
import { deserializeGameState, serializeGameState } from "./save.ts";
import {
  canPlaceBuilding,
  computeEconomySummary,
  createInitialState,
  demolishBuilding,
  extinguishFire,
  getKontor,
  hasAdjacentWater,
  placeBuilding,
  setTaxLevel,
  stepSimulation,
  tradeWithMerchant,
} from "./simulation.ts";
import type { BuildingType, GameState, GridPos } from "./types.ts";

function findSpotFor(
  state: GameState,
  type: BuildingType,
  extraPredicate?: (x: number, y: number) => boolean,
): GridPos | null {
  const kontor = getKontor(state);
  if (!kontor) return null;
  for (let radius = 1; radius <= 17; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = kontor.x + dx;
        const y = kontor.y + dy;
        if (canPlaceBuilding(state, type, x, y).ok) {
          if (!extraPredicate || extraPredicate(x, y)) {
            return { x, y };
          }
        }
      }
    }
  }
  return null;
}

describe("Hafenkrone fine multi-tile Anno simulation", () => {
  it("generates a deterministic 48x48 island with a 3x3 coastal Kontor and 1x1 starter road", () => {
    const a = createInitialState(1492);
    const b = createInitialState(1492);

    expect(serializeGameState(a)).toBe(serializeGameState(b));

    const kontor = getKontor(a)!;
    expect(kontor).toBeDefined();
    expect(BUILDING_DEFS.kontor.footprint).toBe(3);
    expect(hasAdjacentWater(a, kontor.x, kontor.y, 3)).toBe(true);

    // Every tile in the 3x3 Kontor footprint should link to kontor.id
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        expect(getTile(a, kontor.x + dx, kontor.y + dy)?.buildingId).toBe(kontor.id);
      }
    }
    expect(a.buildings.some((item) => item.type === "road")).toBe(true);
  });

  it("enforces multi-tile footprints, coastal fisheries, and clean demolition", () => {
    const state = createInitialState(1492);
    const kontor = getKontor(state)!;

    // Inland 2x2 spot fails for fishery
    const inland = findSpotFor(state, "house", (x, y) => !hasAdjacentWater(state, x, y, 2));
    expect(inland).not.toBeNull();
    expect(canPlaceBuilding(state, "fishery", inland!.x, inland!.y)).toEqual({
      ok: false,
      reason: "needs_coast",
    });

    // Coastal 2x2 spot succeeds for fishery
    const coastal = findSpotFor(state, "fishery");
    expect(coastal).not.toBeNull();
    const placed = placeBuilding(state, "fishery", coastal!.x, coastal!.y);
    expect(placed.ok).toBe(true);
    if (placed.ok) {
      // Demolishing by clicking bottom-right tile of the 2x2 footprint clears all 4 tiles
      expect(demolishBuilding(state, coastal!.x + 1, coastal!.y + 1).ok).toBe(true);
      expect(getTile(state, coastal!.x, coastal!.y)?.buildingId).toBeNull();
      expect(getTile(state, coastal!.x + 1, coastal!.y + 1)?.buildingId).toBeNull();
    }

    // Kontor cannot be demolished
    expect(demolishBuilding(state, kontor.x + 1, kontor.y + 1).ok).toBe(false);
    expect(getKontor(state)).toBeDefined();
  });

  it("produces goods, runs physical carriers, completes construction sites, and upgrades houses to Settlers", () => {
    const state = createInitialState(1492);
    const startingFish = state.goods.fish;

    const coastal = findSpotFor(state, "fishery")!;
    expect(placeBuilding(state, "fishery", coastal.x, coastal.y).ok).toBe(true);

    const woodSpot = findSpotFor(state, "woodcutter")!;
    expect(placeBuilding(state, "woodcutter", woodSpot.x, woodSpot.y).ok).toBe(true);

    for (let i = 0; i < 4; i++) {
      const spot = findSpotFor(state, "house")!;
      expect(placeBuilding(state, "house", spot.x, spot.y).ok).toBe(true);
    }

    let sawCart = false;
    for (let i = 0; i < 280; i++) {
      stepSimulation(state);
      if (state.carts.length > 0) sawCart = true;
    }

    expect(sawCart).toBe(true);
    const summary = computeEconomySummary(state);
    expect(summary.totalPopulation).toBeGreaterThan(20);
    expect(summary.populationByTier[2]).toBeGreaterThan(0);
    expect(state.stats.upgradesCompleted).toBeGreaterThan(0);
    expect(state.stats.deliveriesCompleted).toBeGreaterThan(0);
    expect(state.goods.fish).toBeGreaterThanOrEqual(startingFish - 10);
  });

  it("supports physical wool -> weaver -> cloth chain and upgrading to Citizens with a 3x3 Chapel", () => {
    const state = createInitialState(1492);
    state.goods.wood = 90;
    state.goods.tools = 45;
    state.goods.fish = 50;
    state.gold = 5500;

    const place = (type: BuildingType): void => {
      const spot = findSpotFor(state, type)!;
      expect(spot, `no spot for ${type}`).not.toBeNull();
      const res = placeBuilding(state, type, spot.x, spot.y);
      expect(res.ok).toBe(true);
    };

    place("sheep_farm");
    place("weaver");
    place("chapel");
    place("fire_station");
    place("healer");
    place("house");
    place("house");

    for (let i = 0; i < 520; i++) {
      stepSimulation(state);
    }

    const summary = computeEconomySummary(state);
    expect(summary.populationByTier[3]).toBeGreaterThan(0);
  });

  it("handles fire extinguishing via emergency brigade and via fire station coverage", () => {
    const state = createInitialState(1492);
    const spot = findSpotFor(state, "house")!;
    const res = placeBuilding(state, "house", spot.x, spot.y);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    res.building.buildProgress = 100;

    res.building.onFire = true;
    const goldBefore = state.gold;
    expect(extinguishFire(state, res.building.id).ok).toBe(true);
    expect(res.building.onFire).toBe(false);
    expect(state.gold).toBeLessThan(goldBefore);

    const fsSpot = findSpotFor(state, "fire_station")!;
    const fsRes = placeBuilding(state, "fire_station", fsSpot.x, fsSpot.y);
    expect(fsRes.ok).toBe(true);
    if (fsRes.ok) fsRes.building.buildProgress = 100;
    res.building.onFire = true;
    res.building.fireTicks = 0;

    for (let i = 0; i < 10; i++) {
      stepSimulation(state);
    }
    expect(res.building.onFire).toBe(false);
  });

  it("arrives with the Free Trader ship and lets the player buy and sell goods", () => {
    const state = createInitialState(1492);

    let docked = false;
    for (let i = 0; i < 200; i++) {
      stepSimulation(state);
      if (state.trader.phase === "docked") {
        docked = true;
        break;
      }
    }
    expect(docked).toBe(true);

    const toolsBefore = state.goods.tools;
    const goldBefore = state.gold;
    expect(tradeWithMerchant(state, "buy", "tools", 5).ok).toBe(true);
    expect(state.goods.tools).toBe(toolsBefore + 5);
    expect(state.gold).toBeLessThan(goldBefore);

    const goldAfterBuy = state.gold;
    expect(tradeWithMerchant(state, "sell", "wood", 4).ok).toBe(true);
    expect(state.gold).toBeGreaterThan(goldAfterBuy);
  });

  it("keeps deterministic parity across save/load round-trips", () => {
    const stateA = createInitialState(777);
    const spot = findSpotFor(stateA, "house")!;
    placeBuilding(stateA, "house", spot.x, spot.y);
    setTaxLevel(stateA, "low");

    for (let i = 0; i < 50; i++) {
      stepSimulation(stateA);
    }

    const serialized = serializeGameState(stateA);
    const restored = deserializeGameState(serialized);
    expect(restored).not.toBeNull();

    for (let i = 0; i < 100; i++) {
      stepSimulation(stateA);
      stepSimulation(restored!);
    }

    expect(serializeGameState(stateA)).toBe(serializeGameState(restored!));
  });

  it("reroutes pickups when the player closes and reopens the last access to a workshop", () => {
    const state = createInitialState(1492);
    const result = placeBuilding(state, "woodcutter", 25, 29);
    if (!result.ok) throw new Error(result.reason);
    const workshop = result.building;
    const advance = (ticks: number) => {
      for (let i = 0; i < ticks; i++) stepSimulation(state);
    };
    advance(180);
    expect(state.goods.wood).toBeGreaterThan(36);
    for (const [x, y] of [[23, 29], [27, 29], [25, 27], [25, 31]] as const) {
      expect(placeBuilding(state, "house", x, y).ok).toBe(true);
    }
    advance(240);
    expect(workshop.outputBuffer).toBe(BUILDING_DEFS.woodcutter.maxOutputBuffer);
    expect(state.notices.some((n) => n.code === "unreachable")).toBe(true);
    expect(demolishBuilding(state, 25, 31).ok).toBe(true);
    const restored = deserializeGameState(serializeGameState(state))!;
    const stock = state.goods.wood;
    advance(80);
    for (let i = 0; i < 80; i++) stepSimulation(restored);
    expect(state.goods.wood).toBeGreaterThan(stock);
    expect(serializeGameState(state)).toBe(serializeGameState(restored));
  });
});
