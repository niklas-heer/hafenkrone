import { describe, expect, it } from "vitest";
import { serviceCoverage, within } from "./coverage.ts";
import { moveHouse, previewHouseMove } from "./housing.ts";
import { buildingCenter } from "./pathfinding.ts";
import {
  canPlaceBuilding,
  createInitialState,
  isCoveredBy,
  isWithinTerritory,
  placeBuilding,
  territoryCoverage,
} from "./simulation.ts";
import { surveySites } from "./sites.ts";
import { streetNetwork } from "./streetNetwork.ts";
import type { BuildingType } from "./types.ts";

function town() {
  const s = createInitialState();
  s.gold = 9999;
  s.goods.wood = s.goods.tools = 999;
  const build = (type: BuildingType) => {
    const p = surveySites(s, type).best!;
    const r = placeBuilding(s, type, p.x, p.y);
    if (!r.ok) throw Error(r.reason);
    r.building.buildProgress = 100;
    return r.building;
  };
  return { s, build };
}

describe("shared coverage", () => {
  it("agrees with a measured distance on every half tile, including the rim", () => {
    for (const radius of [0, 5, 13, 16, 17, 20, 23])
      for (let x = -50; x <= 50; x++)
        for (let y = -50; y <= 50; y++)
          if (within(x / 2, y / 2, radius) !== Math.hypot(x / 2, y / 2) <= radius)
            throw Error(`${x / 2},${y / 2} at ${radius}`);
  });

  it("matches the single lookups for service and territory, with and without Vermessung", () => {
    const { s, build } = town();
    build("market");
    build("chapel").paused = true;
    build("chapel");
    for (const discoveries of [[], ["survey"]]) {
      s.discoveries = discoveries;
      const chapel = serviceCoverage(s, "chapel");
      const territory = territoryCoverage(s);
      for (const { x, y } of s.tiles) {
        expect(chapel(x, y)).toBe(isCoveredBy(s, x, y, "chapel"));
        expect(territory(x, y, 2)).toBe(isWithinTerritory(s, x, y, 2));
        expect(canPlaceBuilding(s, "house", x, y, territory)).toEqual(canPlaceBuilding(s, "house", x, y));
      }
    }
  });

  it("keeps a survey and street map until the town changes", () => {
    const { s, build } = town();
    const house = build("house");
    const market = build("market");
    let survey = surveySites(s, "chapel");
    const changed = () => {
      const next = surveySites(s, "chapel");
      const fresh = surveySites({ ...s }, "chapel");
      expect(next.sites).toEqual(fresh.sites);
      expect(next.best).toEqual(fresh.best);
      const isNew = next !== survey;
      expect(next.key !== survey.key).toBe(isNew);
      survey = next;
      return isNew;
    };
    expect(changed()).toBe(false);
    s.gold = 0;
    s.tick += 50;
    house.satisfaction = 12;
    expect(changed()).toBe(false);
    s.gold = 9999;

    const network = streetNetwork(s);
    expect(streetNetwork(s)).toBe(network);
    market.onFire = true;
    expect(changed()).toBe(true);
    expect(streetNetwork(s)).not.toBe(network);
    // Recovering from a fire takes the market's territory away as well.
    market.buildProgress = 20;
    expect(changed()).toBe(true);
    market.onFire = false;
    market.buildProgress = 100;
    expect(changed()).toBe(true);

    const plot = s.tiles.find((t) => previewHouseMove(s, house.id, t.x, t.y) === null)!;
    const before = buildingCenter(house);
    expect(moveHouse(s, house.id, plot.x, plot.y)).toBe(true);
    expect(buildingCenter(house)).not.toEqual(before);
    expect(changed()).toBe(true);
    s.discoveries = ["survey"];
    expect(changed()).toBe(true);
    s.discoveries.push("axles");
    expect(changed()).toBe(true);
  });
});
