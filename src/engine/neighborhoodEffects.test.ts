import { describe, expect, it } from "vitest";
import { getStorageCapacity } from "./common.ts";
import { createNeighborhood, decide, type Choice } from "./neighborhood.ts";
import {
  createInitialState,
  computeEconomySummary,
  merchantProceeds,
  placeBuilding,
  stepSimulation,
  tradeWithMerchant,
} from "./simulation.ts";
import { createShipping, legTicks, sellPrice, buyPrice, PORT_IDS } from "./shipping.ts";
import { ALL_GOODS, TRADER_PRICES } from "./buildings.ts";
import { surveySites } from "./sites.ts";
import { deserializeGameState, serializeGameState } from "./save.ts";

function completed(...choices: Choice[]) {
  return choices.map((option, tick) => ({ option, tick }));
}

describe("council decisions in the running town", () => {
  it("requires a working lodge and increases the real output of its sawyers", () => {
    const s = createInitialState(1492);
    const p = surveySites(s, "woodcutter").best!;
    const result = placeBuilding(s, "woodcutter", p.x, p.y);
    if (!result.ok) throw Error(result.reason);
    const b = result.building;
    b.buildProgress = 100;
    b.paused = true;
    expect(decide(s, "craft", 1)).toBe(false);
    b.paused = false;
    b.onFire = true;
    expect(decide(s, "craft", 1)).toBe(false);
    b.onFire = false;
    stepSimulation(s);
    const before = b.efficiency;
    expect(before).toBeGreaterThan(0);
    expect(decide(s, "craft", 1)).toBe(true);
    stepSimulation(s);
    expect(b.efficiency).toBeCloseTo(before * 1.12);
    const loaded = deserializeGameState(serializeGameState(s))!;
    expect(loaded.neighborhood).toEqual(s.neighborhood);
    expect(loaded.buildings.find((o) => o.id === b.id)?.efficiency).toBeCloseTo(b.efficiency);
  });
  it("reconstructs storage and tax income without paying rewards twice", () => {
    const s = createInitialState(1492);
    const base = getStorageCapacity(s);
    const net = computeEconomySummary(s).netPerCycle;
    s.neighborhood = createNeighborhood();
    s.neighborhood.picks.garden = completed(0, 0);
    s.neighborhood.picks.craft = completed(1, 0, 1);
    const loaded = deserializeGameState(serializeGameState(s))!;
    expect(getStorageCapacity(loaded)).toBe(base + 25);
    expect(computeEconomySummary(loaded).netPerCycle).toBe(net + 8);
    expect(loaded.gold).toBe(s.gold);
  });
  it("matches the merchant quote, shortens sea legs and prevents same-port arbitrage", () => {
    const s = createInitialState(1492);
    const fleet = createShipping(s);
    const ship = { kind: "jolle", level: 0 } as const;
    const before = legTicks(fleet, ship, "salzwiek");
    s.neighborhood = createNeighborhood();
    s.neighborhood.picks.craft = completed(1, 0, 1, 0);
    s.neighborhood.picks.sail = completed(1, 0, 0);
    const gold = s.gold;
    s.trader.phase = "docked";
    const price = merchantProceeds(s, "wood", 10);
    expect(price).toBe(Math.round(12 * TRADER_PRICES.wood.sell));
    expect(tradeWithMerchant(s, "sell", "wood", 10).ok).toBe(true);
    expect(s.gold - gold).toBe(price);
    expect(legTicks(fleet, ship, "salzwiek", s)).toBeLessThan(before);
    for (const port of PORT_IDS)
      for (const good of ALL_GOODS) {
        const buy = buyPrice(s, fleet, port, good);
        if (buy !== null) expect(sellPrice(s, fleet, port, good)).toBeLessThanOrEqual(buy);
      }
  });
});
