import { describe, expect, it } from "vitest";
import { ALL_GOODS } from "../engine/buildings.ts";
import { canPlaceBuilding, computeEconomySummary, createInitialState, placeBuilding } from "../engine/simulation.ts";
import type { Building, BuildingType, GameState } from "../engine/types.ts";
import { economyChains, missingBuildings, renderEconomy, serviceRows, stockRows } from "./economy.ts";
import { renderModal } from "./modals.ts";

function build(state: GameState, type: BuildingType): Building {
  for (let y = 0; y < state.mapHeight; y++) {
    for (let x = 0; x < state.mapWidth; x++) {
      if (!canPlaceBuilding(state, type, x, y).ok) continue;
      const res = placeBuilding(state, type, x, y);
      if (!res.ok) throw new Error(res.reason);
      res.building.buildProgress = 100;
      return res.building;
    }
  }
  throw new Error(`no spot for ${type}`);
}

describe("economy planner", () => {
  it("shows daily household needs even while the stores are full", () => {
    const state = createInitialState(7);
    Object.assign(build(state, "house"), { residents: 8 });
    Object.assign(build(state, "house"), { residents: 24, tier: 3 });
    Object.assign(state.goods, { wool: 60, cloth: 60 });
    const html = renderEconomy(state, computeEconomySummary(state));
    expect(html).toContain("Tagesbedarf für 24 Einwohner · 45 Ballen Stoff");
    expect(html).toContain("Schaffarm · 0 gebaut oder geplant, 1 benötigt");
    expect(html).toContain("Weberei · 0 gebaut oder geplant, 1 benötigt");
    expect(html).toContain("Tagesbedarf für 32 Einwohner · 45 Mahlzeiten");
  });

  it("lists every good with the shared storage limit", () => {
    const state = createInitialState(7);
    const econ = computeEconomySummary(state);
    const rows = stockRows(state, econ);
    expect(rows.map((r) => r.good)).toEqual([...ALL_GOODS]);
    const tools = rows.find((r) => r.good === "tools")!;
    expect(tools.cap).toBe(econ.storageCapacity);
    expect(tools.madeBy).toEqual(["smithy"]);
    expect(rows.find((r) => r.good === "bread")?.prosperity).toBe(true);
    expect(rows.find((r) => r.good === "fish")?.residents).toBe(true);
  });

  it("counts working and blocked workshops per chain step", () => {
    const state = createInitialState(7);
    build(state, "grain_farm");
    const mill = build(state, "windmill");
    state.goods.grain = 0;
    const bread = economyChains(state).find((c) => c.key === "bread")!;
    expect(bread.steps.map((s) => s.type)).toEqual(["grain_farm", "windmill", "bakery"]);
    expect(bread.steps[0]).toMatchObject({ total: 1, working: 1, blocked: 0 });
    expect(bread.steps[1]).toMatchObject({ total: 1, working: 0, blocked: 1, issue: "no_input_stock" });
    expect(bread.steps[2]).toMatchObject({ total: 0 });
    expect(bread.state).toBe("missing");
    mill.paused = true;
    expect(economyChains(state).find((c) => c.key === "bread")!.steps[1]!.issue).toBe("paused");
  });

  it("calls a chain running once every step has a working building", () => {
    const state = createInitialState(7);
    build(state, "fishery");
    expect(economyChains(state).find((c) => c.key === "fish")?.state).toBe("running");
  });

  it("guides to each building that is still missing", () => {
    const state = createInitialState(7);
    build(state, "woodcutter");
    const missing = missingBuildings(state);
    expect(missing).not.toContain("woodcutter");
    expect(missing).not.toContain("road");
    expect(missing).toContain("guildhall");
    const html = renderEconomy(state, computeEconomySummary(state));
    for (const type of missing) {
      expect(html).toContain(`data-action="select-tool" data-tool="${type}"`);
    }
  });

  it("counts houses reached by the kontor as market coverage", () => {
    const state = createInitialState(7);
    build(state, "house");
    const market = serviceRows(state).find((r) => r.type === "market")!;
    expect(market.houses).toBe(1);
    expect(market.covered).toBe(1);
    expect(serviceRows(state).find((r) => r.type === "tavern")).toMatchObject({ built: 0, covered: 0 });
  });

  it("renders as a modal and is reachable from the menu with the sound mixer", () => {
    const state = createInitialState(7);
    const econ = computeEconomySummary(state);
    const ui = { bookTab: "goals" as const, confirmNewIsland: false };
    const modal = renderModal(state, econ, "economy", ui);
    expect(modal).toContain("modal-economy");
    expect(modal).toContain("Lager &amp; Wirtschaft");
    const menu = renderModal(state, econ, "menu", ui);
    expect(menu).toContain('data-modal="economy"');
    expect(menu).toContain('data-action="open-modal" data-modal="audio"');
    expect(menu).toContain("Musik &amp; Ton");
  });
});
