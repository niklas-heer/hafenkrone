import { describe, expect, it } from "vitest";
import { hexDistance, hexNeighbors, hexToWorld, worldToHex } from "./hex.ts";
import { deserializeGameState, serializeGameState } from "./save.ts";
import {
  canPlaceBuilding,
  computeEconomySummary,
  createInitialState,
  demolishBuilding,
  extinguishFire,
  getKontor,
  hasAdjacentWater,
  isWithinTerritory,
  placeBuilding,
  setTaxLevel,
  stepSimulation,
  tradeWithMerchant,
} from "./simulation.ts";
import { getTile, isLandTile } from "./pathfinding.ts";
import type { GameState, GridPos } from "./types.ts";

function findBuildableSpot(
  state: GameState,
  predicate: (x: number, y: number) => boolean,
): GridPos | null {
  const kontor = getKontor(state);
  if (!kontor) return null;
  for (let radius = 1; radius <= 10; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = kontor.x + dx;
        const y = kontor.y + dy;
        const tile = getTile(state, x, y);
        if (tile && isLandTile(tile) && tile.buildingId === null && isWithinTerritory(state, x, y)) {
          if (predicate(x, y)) return { x, y };
        }
      }
    }
  }
  return null;
}

describe("Hafenkrone deterministic simulation", () => {
  it("preserves exact hex projection round-trips and 6-way neighbor symmetry", () => {
    for (let y = 2; y < 12; y++) {
      for (let x = 2; x < 12; x++) {
        const w = hexToWorld(x, y);
        expect(worldToHex(w.x, w.y)).toEqual({ x, y });
        const neighbors = hexNeighbors(x, y);
        expect(neighbors.length).toBe(6);
        for (const n of neighbors) {
          expect(hexDistance({ x, y }, n)).toBe(1);
        }
      }
    }
  });

  it("generates a deterministic island with a coastal Kontor and starter road", () => {
    const a = createInitialState(1492);
    const b = createInitialState(1492);

    expect(serializeGameState(a)).toBe(serializeGameState(b));

    const kontor = getKontor(a);
    expect(kontor).toBeDefined();
    expect(hasAdjacentWater(a, kontor!.x, kontor!.y)).toBe(true);
    expect(a.buildings.some((item) => item.type === "road")).toBe(true);
  });

  it("enforces coastal placement for fisheries and refuses demolishing the Kontor", () => {
    const state = createInitialState(1492);
    const kontor = getKontor(state)!;

    // Inland spot should fail for fishery
    const inland = findBuildableSpot(state, (x, y) => !hasAdjacentWater(state, x, y));
    expect(inland).not.toBeNull();
    expect(canPlaceBuilding(state, "fishery", inland!.x, inland!.y)).toEqual({
      ok: false,
      reason: "needs_coast",
    });

    // Coastal spot should succeed for fishery
    const coastal = findBuildableSpot(state, (x, y) => hasAdjacentWater(state, x, y));
    expect(coastal).not.toBeNull();
    expect(placeBuilding(state, "fishery", coastal!.x, coastal!.y).ok).toBe(true);

    // Kontor cannot be demolished
    expect(demolishBuilding(state, kontor.x, kontor.y).ok).toBe(false);
    expect(getKontor(state)).toBeDefined();
  });

  it("produces goods, dispatches market carts, collects taxes, and upgrades houses to Settlers", () => {
    const state = createInitialState(1492);
    const startingFish = state.goods.fish;

    // Build a fishery on the coast
    const coastal = findBuildableSpot(state, (x, y) => hasAdjacentWater(state, x, y))!;
    expect(placeBuilding(state, "fishery", coastal.x, coastal.y).ok).toBe(true);

    // Build a woodcutter
    const woodSpot = findBuildableSpot(state, () => true)!;
    expect(placeBuilding(state, "woodcutter", woodSpot.x, woodSpot.y).ok).toBe(true);

    // Build 4 houses near the Kontor
    for (let i = 0; i < 4; i++) {
      const spot = findBuildableSpot(state, () => true)!;
      expect(placeBuilding(state, "house", spot.x, spot.y).ok).toBe(true);
    }

    let sawCart = false;
    for (let i = 0; i < 240; i++) {
      stepSimulation(state);
      if (state.carts.length > 0) sawCart = true;
    }

    expect(sawCart).toBe(true);
    const summary = computeEconomySummary(state);
    expect(summary.totalPopulation).toBeGreaterThan(20);
    // Houses should upgrade from Tier 1 (Pioniere) to Tier 2 (Siedler)
    expect(summary.populationByTier[2]).toBeGreaterThan(0);
    expect(state.stats.upgradesCompleted).toBeGreaterThan(0);
    expect(state.goods.fish).toBeGreaterThanOrEqual(startingFish - 10);
  });

  it("supports the full wool -> cloth chain and upgrading to Citizens with a Chapel", () => {
    const state = createInitialState(1492);
    state.goods.wood = 80;
    state.goods.tools = 40;
    state.goods.fish = 50;
    state.gold = 5000;

    const placeNear = (type: Parameters<typeof placeBuilding>[1]): void => {
      const spot = findBuildableSpot(state, () => true)!;
      const res = placeBuilding(state, type, spot.x, spot.y);
      expect(res.ok).toBe(true);
    };

    placeNear("sheep_farm");
    placeNear("weaver");
    placeNear("chapel");
    placeNear("fire_station");
    placeNear("healer");
    placeNear("house");
    placeNear("house");

    for (let i = 0; i < 480; i++) {
      stepSimulation(state);
    }

    const summary = computeEconomySummary(state);
    expect(summary.populationByTier[3]).toBeGreaterThan(0);
    expect(state.stats.deliveriesCompleted).toBeGreaterThan(0);
  });

  it("handles fire extinguishing via emergency brigade and via fire station coverage", () => {
    const state = createInitialState(1492);
    const spot = findBuildableSpot(state, () => true)!;
    const res = placeBuilding(state, "house", spot.x, spot.y);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    res.building.buildProgress = 100;

    // Emergency manual extinguish
    res.building.onFire = true;
    const goldBefore = state.gold;
    expect(extinguishFire(state, res.building.id).ok).toBe(true);
    expect(res.building.onFire).toBe(false);
    expect(state.gold).toBeLessThan(goldBefore);

    // Fire station automatic extinguish
    const fsSpot = findBuildableSpot(state, () => true)!;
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

    // Advance until trader docks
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
    const spot = findBuildableSpot(stateA, () => true)!;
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
});
