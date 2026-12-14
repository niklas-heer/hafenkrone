import { describe, expect, it } from "vitest";
import { findBuildingPath, getTile } from "./pathfinding.ts";
import { ROAD_GOLD, ROAD_UPGRADE_GOLD, buildRoad, planRoad } from "./roads.ts";
import { createInitialState, getBuildingAt, getKontor, placeBuilding } from "./simulation.ts";
import { serializeGameState } from "./save.ts";
import type { GameState, RoadKind } from "./types.ts";

function openIsland(size?: number) {
  const s = createInitialState(1492, size);
  const k = getKontor(s)!;
  for (const t of s.tiles) if (t.buildingId === null) t.terrain = "grass";
  s.gold = 5000;
  return { s, x: k.x - 6, y: k.y - 8 };
}

function lay(s: GameState, kind: RoadKind, tiles: Array<[number, number]>) {
  for (const [x, y] of tiles) {
    const r = placeBuilding(s, "road", x, y);
    if (!r.ok) throw Error(`${r.reason} at ${x},${y}`);
    if (kind === "stone") r.building.roadKind = "stone";
  }
}

const kindAt = (s: GameState, x: number, y: number) => {
  const b = getBuildingAt(s, x, y);
  return b?.type === "road" ? (b.roadKind ?? "dirt") : null;
};

describe("stone streets", () => {
  it("lays stone, paves Feldweg in place for 8 and reuses stone for free", () => {
    const { s, x, y } = openIsland();
    lay(s, "dirt", [
      [x + 2, y],
      [x + 3, y],
    ]);
    lay(s, "stone", [[x + 5, y]]);
    const gold = s.gold;
    const plan = planRoad(s, { x, y }, { x: x + 7, y }, "stone");
    expect(plan.kind).toBe("stone");
    expect(plan.path).toHaveLength(8);
    expect(plan.upgrades).toEqual([
      { x: x + 2, y },
      { x: x + 3, y },
    ]);
    expect(plan.fresh).toHaveLength(5);
    expect(plan.gold).toBe(5 * ROAD_GOLD.stone + 2 * ROAD_UPGRADE_GOLD);
    expect(ROAD_GOLD).toEqual({ dirt: 4, stone: 12 });
    expect(ROAD_UPGRADE_GOLD).toBe(8);
    const ids = plan.path.map((p) => getTile(s, p.x, p.y)!.buildingId);

    expect(buildRoad(s, plan)).toBe(true);
    expect(s.gold).toBe(gold - plan.gold);
    for (const p of plan.path) expect(kindAt(s, p.x, p.y)).toBe("stone");
    // Paving keeps the existing road buildings.
    for (const [i, id] of ids.entries()) if (id !== null) expect(getTile(s, plan.path[i]!.x, plan.path[i]!.y)!.buildingId).toBe(id);

    expect(buildRoad(s, plan)).toBe(false);
    expect(s.gold).toBe(gold - plan.gold);
    expect(planRoad(s, plan.from, plan.to, "stone").gold).toBe(0);

    // A Feldweg plan over stone is free and never downgrades it.
    const dirt = planRoad(s, plan.from, plan.to);
    expect(dirt).toMatchObject({ kind: "dirt", gold: 0, fresh: [], upgrades: [] });
    expect(buildRoad(s, dirt)).toBe(false);
    for (const p of plan.path) expect(kindAt(s, p.x, p.y)).toBe("stone");
  });

  it("paves a single tapped Feldweg tile and ignores taps that change nothing", () => {
    const { s, x, y } = openIsland();
    lay(s, "dirt", [[x, y]]);
    const gold = s.gold;
    const keep = planRoad(s, { x, y }, null);
    expect(keep).toMatchObject({ fresh: [], upgrades: [], gold: 0 });
    expect(buildRoad(s, keep)).toBe(false);

    const pave = planRoad(s, { x, y }, null, "stone");
    expect(pave).toMatchObject({ path: [{ x, y }], fresh: [], upgrades: [{ x, y }], gold: ROAD_UPGRADE_GOLD });
    expect(buildRoad(s, pave)).toBe(true);
    expect(kindAt(s, x, y)).toBe("stone");
    expect(s.gold).toBe(gold - ROAD_UPGRADE_GOLD);

    const again = planRoad(s, { x, y }, null, "stone");
    expect(again.gold).toBe(0);
    expect(buildRoad(s, again)).toBe(false);
    expect(s.gold).toBe(gold - ROAD_UPGRADE_GOLD);

    const fresh = planRoad(s, { x: x + 4, y }, null, "stone");
    expect(fresh.gold).toBe(ROAD_GOLD.stone);
    expect(buildRoad(s, fresh)).toBe(true);
    expect(kindAt(s, x + 4, y)).toBe("stone");
    expect(s.gold).toBe(gold - ROAD_UPGRADE_GOLD - ROAD_GOLD.stone);

    // Tapping a house with a street tool still does nothing.
    expect(placeBuilding(s, "house", x + 6, y).ok).toBe(true);
    expect(buildRoad(s, planRoad(s, { x: x + 6, y }, null, "stone"))).toBe(false);
  });

  it("never spends on an unaffordable or stale stone preview", () => {
    const { s, x, y } = openIsland();
    lay(s, "dirt", [[x + 3, y]]);
    const plan = planRoad(s, { x, y }, { x: x + 6, y }, "stone");
    s.gold = plan.gold - 1;
    const poor = serializeGameState(s);
    expect(buildRoad(s, plan)).toBe(false);
    expect(serializeGameState(s)).toEqual(poor);

    s.gold = 5000;
    getBuildingAt(s, x + 3, y)!.roadKind = "stone";
    const paved = serializeGameState(s);
    expect(buildRoad(s, plan)).toBe(false);
    expect(serializeGameState(s)).toEqual(paved);

    const swapped = { ...plan, kind: "dirt" as const };
    expect(buildRoad(s, swapped)).toBe(false);
    expect(serializeGameState(s)).toEqual(paved);
  });
});

describe("cart routes", () => {
  // Two houses joined by a straight Feldweg and a longer detour to the north.
  function twoRoutes(detour: RoadKind) {
    const { s, x, y } = openIsland();
    expect(placeBuilding(s, "house", x, y).ok).toBe(true);
    expect(placeBuilding(s, "house", x + 12, y).ok).toBe(true);
    lay(s, "dirt", Array.from({ length: 10 }, (_, i) => [x + 2 + i, y] as [number, number]));
    lay(s, detour, [
      [x, y - 1],
      [x, y - 2],
      [x, y - 3],
      ...Array.from({ length: 12 }, (_, i) => [x + 1 + i, y - 3] as [number, number]),
      [x + 12, y - 2],
      [x + 12, y - 1],
    ]);
    const [a, b] = s.buildings.filter((item) => item.type === "house");
    return { s, x, y, path: findBuildingPath(s, a!, b!)! };
  }

  it("take a longer stone street over a shorter Feldweg", () => {
    const stone = twoRoutes("stone");
    expect(stone.path).toContainEqual({ x: stone.x + 6, y: stone.y - 3 });
    const dirt = twoRoutes("dirt");
    expect(dirt.path).toContainEqual({ x: dirt.x + 6, y: dirt.y });
    expect(dirt.path).not.toContainEqual({ x: dirt.x + 6, y: dirt.y - 3 });
    for (const { path } of [stone, dirt])
      for (let i = 1; i < path.length; i++)
        expect(Math.abs(path[i]!.x - path[i - 1]!.x) + Math.abs(path[i]!.y - path[i - 1]!.y)).toBe(1);
  });

  it("keep the classic reach limit on towns without stone", () => {
    const { s, x, y } = openIsland();
    placeBuilding(s, "house", x, y);
    placeBuilding(s, "house", x + 6, y);
    const [a, b] = s.buildings.filter((item) => item.type === "house");
    // Four open tiles between the houses: 3 ground steps cost 9 classic units.
    expect(findBuildingPath(s, a!, b!, 9)).not.toBeNull();
    expect(findBuildingPath(s, a!, b!, 8)).toBeNull();
    lay(s, "stone", [
      [x + 3, y],
      [x + 4, y],
    ]);
    // Two stone steps and one ground step: 4 classic units.
    expect(findBuildingPath(s, a!, b!, 4)).not.toBeNull();
    expect(findBuildingPath(s, a!, b!, 3)).toBeNull();
  });

  it("plan and route across a 96×96 island", () => {
    const { s } = openIsland(96);
    expect(s.mapWidth).toBe(96);
    const k = getKontor(s)!;
    const plan = planRoad(s, { x: k.x - 14, y: k.y }, { x: k.x + 16, y: k.y + 1 }, "stone");
    expect(plan.path.length).toBeGreaterThan(28);
    expect(buildRoad(s, plan)).toBe(true);
    const far = placeBuilding(s, "house", k.x + 17, k.y + 1);
    if (!far.ok) throw Error(far.reason);
    const home = placeBuilding(s, "house", k.x - 16, k.y);
    if (!home.ok) throw Error(home.reason);
    const path = findBuildingPath(s, home.building, far.building, 72);
    expect(path).not.toBeNull();
    expect(path!.filter((p) => kindAt(s, p.x, p.y) === "stone").length).toBeGreaterThan(28);
  });
});
