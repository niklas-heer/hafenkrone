import { expect, it } from "vitest";
import { MODES, householdShare, operatingCosts } from "./economyMode.ts";
import { createInitialState, stepSimulation } from "./simulation.ts";
import { deserializeGameState, serializeGameState } from "./save.ts";

it("keeps an original town on the original revenue curve across a reload", () => {
  const town = deserializeGameState(serializeGameState(createInitialState()))!;
  expect(town.mode).toBeUndefined();
  expect(householdShare(town.mode, 3810)).toBe(3384);
  expect(operatingCosts(town.mode, 77)).toBe(77);
});
it("keeps a reward for growth without letting domestic surplus swamp export earnings", () => {
  expect(MODES.map((mode) => operatingCosts(mode, 100))).toEqual([70, 100, 120]);
  expect(MODES.map((mode) => createInitialState(1492, 48, mode).gold)).toEqual([4200, 2400, 1850]);
  for (const mode of MODES) {
    let previous = -1;
    for (let n = 0; n < 5000; n++) {
      const kept = n - householdShare(mode, n);
      expect(kept >= previous && kept <= n && kept < 145).toBe(true);
      previous = kept;
    }
    const a = createInitialState(1492, 48, mode);
    const b = deserializeGameState(serializeGameState(a))!;
    for (let i = 0; i < 100; i++) {
      stepSimulation(a);
      stepSimulation(b);
    }
    expect(b.mode).toBe(mode);
    expect(b.gold).toBe(a.gold);
  }
});
