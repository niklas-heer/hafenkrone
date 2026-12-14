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
import { surveySites } from "../engine/sites.ts";
import { encodeFrontierSeed } from "../engine/frontiers.ts";
import { ISLANDS } from "../engine/voyages.ts";
import { formatNotice } from "../i18n/de.ts";
import { currentGoal } from "./advice.ts";
import { formatAdvice } from "./format.ts";

describe("Hafenbuch guidance", () => {
  const frontiers = (["fjord", "delta", "lagoon", "lake"] as const).map((shape, i) => ({
    id: shape,
    seed: encodeFrontierSeed({ shape, size: i % 2 ? 96 : 72, number: 1492 }),
  }));
  it.each([...ISLANDS, ...frontiers])("keeps delivery lanes open all the way to a festival on $id", ({ seed }) => {
    const state = createInitialState(seed);
    // Always use 'Platz zeigen'. Don't build duplicate suppliers while a cart is on its way.
    while (state.tick < 5000 && !state.stats.festivals) {
      if (state.tick % 16 === 0) {
        const { advice } = currentGoal(state);
        const action = advice.action;
        if (action?.kind === "tool") {
          const type = action.tool;
          if (type === "house" || !state.buildings.some((b) => b.type === type)) {
            const spot = surveySites(state, type).best;
            if (spot) placeBuilding(state, type, spot.x, spot.y);
          }
        }
        if (advice.code === "deliver_order") fulfillHarborOrder(state);
      }
      stepSimulation(state);
    }
    expect(getHarborStage(state)).toBe(5);
    expect(state.stats.toolsProduced).toBeGreaterThan(0);
    expect(state.stats.breadProduced).toBeGreaterThan(0);
    expect(state.stats.ciderProduced).toBeGreaterThan(0);
    expect(state.stats.festivals, formatAdvice(currentGoal(state).advice)).toBe(1);
    const notice = state.notices.find((n) => n.code === "festival")!;
    expect(Number(notice.params?.gold)).toBeGreaterThanOrEqual(50);
    expect(formatNotice(notice.code, notice.params)).toContain(`${notice.params?.gold} Taler`);
  });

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
    // Past the lighthouse the card keeps going: the first prosperity building to raise.
    const next = currentGoal(state).advice;
    expect(next.code).toBe("prosperity_next");
    expect(next.action).toEqual({ kind: "tool", tool: "iron_mine" });
  });
});
