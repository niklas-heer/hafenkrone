import { describe, expect, it } from "vitest";
import { fulfillHarborOrder, getHarborStage } from "../engine/harbor.ts";
import {
  canPlaceBuilding,
  createInitialState,
  getKontor,
  placeBuilding,
  stepSimulation,
  woodcutterEfficiency,
} from "../engine/simulation.ts";
import type { BuildingType, GridPos } from "../engine/types.ts";
import { currentGoal } from "./advice.ts";
import { formatAdvice } from "./format.ts";

describe("Hafenbuch guidance", () => {
  it.each([1492, 0, 15, 38, 40, 42])("guides a new player to the lighthouse on island %i", (seed) => {
    const state = createInitialState(seed);
    const port = getKontor(state)!;
    const counts = new Map<BuildingType, number>();

    // Consult the card every four seconds. Use only its suggested tools and trades.
    while (state.tick < 5000 && getHarborStage(state) < 5) {
      if (state.tick % 16 === 0) {
        const { advice } = currentGoal(state);
        const action = advice.action;
        if (action?.kind === "tool") {
          const type = action.tool;
          const built = counts.get(type) ?? 0;
          if (built < 3) {
            // Prefer a short trip to the Kontor and a good yield for the woodcutter.
            const score = (p: GridPos) =>
              Math.hypot(p.x - port.x, p.y - port.y + 2) -
              (type === "woodcutter" ? woodcutterEfficiency(state, p.x, p.y) * 13 : 0);
            const spot = state.tiles
              .filter((p) => canPlaceBuilding(state, type, p.x, p.y).ok)
              .sort((a, b) => score(a) - score(b))[0];
            if (spot && placeBuilding(state, type, spot.x, spot.y).ok) counts.set(type, built + 1);
          }
        }
        if (advice.code === "deliver_order") expect(fulfillHarborOrder(state)).toBe(true);
      }
      stepSimulation(state);
    }

    expect(getHarborStage(state), formatAdvice(currentGoal(state).advice)).toBe(5);
    expect(counts.get("chapel")).toBe(1);
    expect(currentGoal(state).advice.code).toBe("sandbox");
  });
});
