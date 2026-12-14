import { describe, expect, it } from "vitest";
import { BUILDING_DEFS, BUILD_MENU_ORDER } from "./buildings.ts";
import { ISLANDS, emptyProgress, updateProgress } from "./voyages.ts";
import { getTile } from "./pathfinding.ts";
import { buildRoad, planRoad } from "./roads.ts";
import { surveySites } from "./sites.ts";
import { createInitialState, getKontor, getBuildingAt, placeBuilding, canPlaceBuilding } from "./simulation.ts";
import { serializeGameState, deserializeGameState } from "./save.ts";

function openIsland() {
  const s = createInitialState();
  const k = getKontor(s)!;
  for (const t of s.tiles) if (t.buildingId === null) t.terrain = "grass";
  return { s, x: k.x - 6, y: k.y - 8 };
}

describe("street planning", () => {
  it("goes around buildings and water with an exact one-click price and no charge for reuse", () => {
    const { s, x, y } = openIsland();
    expect(placeBuilding(s, "house", x + 3, y).ok).toBe(true);
    getTile(s, x + 2, y - 1)!.terrain = "deep_water";
    expect(placeBuilding(s, "road", x + 1, y).ok).toBe(true);
    const gold = s.gold;
    const plan = planRoad(s, { x, y }, { x: x + 7, y });
    expect(plan.path[0]).toEqual({ x, y });
    expect(plan.path.at(-1)).toEqual({ x: x + 7, y });
    expect(plan.fresh.length).toBeGreaterThan(7);
    expect(plan.path.length).toBe(plan.fresh.length + 1);
    expect(s.gold).toBe(gold);
    expect(buildRoad(s, plan)).toBe(true);
    expect(s.gold).toBe(gold - plan.fresh.length * BUILDING_DEFS.road.cost.gold);
    for (const [i, p] of plan.path.entries()) {
      expect(getBuildingAt(s, p.x, p.y)?.type).toBe("road");
      const prev = plan.path[i - 1];
      if (prev) expect(Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y)).toBe(1);
    }
    expect(buildRoad(s, plan)).toBe(false);
    expect(planRoad(s, plan.from, plan.to).gold).toBe(0);
    expect(deserializeGameState(serializeGameState(s))?.buildings).toEqual(s.buildings);
  });

  it("accepts buildings as endpoints and puts the path along their edges", () => {
    const { s, x, y } = openIsland();
    placeBuilding(s, "house", x, y);
    placeBuilding(s, "house", x + 6, y);
    const plan = planRoad(s, { x, y }, { x: x + 7, y: y + 1 });
    expect(plan.fresh.map((p) => p.x)).toEqual([x + 2, x + 3, x + 4, x + 5]);
    expect(buildRoad(s, plan)).toBe(true);
  });

  it("never spends on a stale, unreachable or unaffordable preview", () => {
    const { s, x, y } = openIsland();
    const p = planRoad(s, { x, y }, { x: x + 9, y });
    s.gold = p.gold - 1;
    const snapshot = serializeGameState(s);
    expect(buildRoad(s, p)).toBe(false);
    expect(serializeGameState(s)).toEqual(snapshot);
    s.gold = 300;
    placeBuilding(s, "house", x + 4, y);
    const changed = serializeGameState(s);
    expect(buildRoad(s, p)).toBe(false);
    expect(serializeGameState(s)).toEqual(changed);
    const none = planRoad(s, { x, y }, { x: -1, y });
    expect(none.path).toEqual([]);
    expect(buildRoad(s, none)).toBe(false);
    expect(buildRoad(s, planRoad(s, { x, y }, null))).toBe(true);
  });
});

describe("planning map", () => {
  it.each(ISLANDS)("recommends valid affordable sites for every structure on $id", ({ seed }) => {
    const s = createInitialState(seed);
    s.gold = 10000;
    s.goods.tools = s.goods.wood = 100;
    for (const type of BUILD_MENU_ORDER) {
      if (type === "road") continue;
      const best = surveySites(s, type).best!;
      expect(best, type).not.toBeNull();
      expect(canPlaceBuilding(s, type, best.x, best.y).ok, type).toBe(true);
      if (type === "woodcutter") expect(best.value).toBe(100);
      if (type === "fishery") expect(best.reason).toBe("coast");
    }
  });
  it("distinguishes weak forest sites, keeps terrain ratings when broke and invalidates on construction", () => {
    const s = createInitialState();
    const a = surveySites(s, "woodcutter");
    expect([...a.sites.values()].some((t) => t.grade === "poor")).toBe(true);
    s.gold = 0;
    expect(surveySites(s, "woodcutter")).toBe(a);
    s.gold = 500;
    const p = a.best!;
    placeBuilding(s, "house", p.x, p.y);
    expect(surveySites(s, "woodcutter").sites.has(p.y * s.mapWidth + p.x)).toBe(false);
    const before = surveySites(s, "chapel");
    expect(before.best?.value).toBe(1);
    const q = before.best!;
    const chapel = placeBuilding(s, "chapel", q.x, q.y);
    if (!chapel.ok) throw Error(chapel.reason);
    chapel.building.buildProgress = 100;
    expect(surveySites(s, "chapel").best?.value).toBe(0);
  });
  it("keeps all new industrial honors after closing down the workshops", () => {
    const { s, x, y } = openIsland();
    Object.assign(s.stats, { breadProduced: 12, ciderProduced: 12, toolsProduced: 10, peakPopulation: 75 });
    s.gold = 50000;
    s.goods.wood = s.goods.tools = 100;
    for (const [type, dx] of [
      ["tavern", 0],
      ["guildhall", 3],
    ] as const) {
      const result = placeBuilding(s, type, x + dx, y);
      if (!result.ok) throw Error(result.reason);
      result.building.buildProgress = 100;
    }
    const p = updateProgress(emptyProgress(), s);
    expect(p.earned).toEqual(expect.arrayContaining(["baker", "vintage", "forge", "guild"]));
    expect(updateProgress(p, createInitialState()).earned).toEqual(p.earned);
  });
});
