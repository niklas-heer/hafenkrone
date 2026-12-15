import { describe, expect, it } from "vitest";
import { GARDENS, gardenCoverage, gardenImpact, isGarden } from "./gardens.ts";
import { createInitialState, getKontor, placeBuilding } from "./simulation.ts";
import { surveySites } from "./sites.ts";
import type { BuildingType, GameState } from "./types.ts";

/** Open meadow without the starting homes, so every covered house is one the test placed. */
function meadow() {
  const s = createInitialState();
  const k = getKontor(s)!;
  s.buildings = [k];
  for (const t of s.tiles) {
    t.terrain = "grass";
    if (t.buildingId !== k.id) t.buildingId = null;
  }
  s.gold = 10000;
  s.goods.wood = s.goods.tools = 100;
  return { s, x: k.x - 6, y: k.y - 8 };
}

function build(s: GameState, type: BuildingType, x: number, y: number) {
  const result = placeBuilding(s, type, x, y);
  if (!result.ok) throw Error(`${type}: ${result.reason}`);
  result.building.buildProgress = 100;
  return result.building;
}

describe("gardens", () => {
  it("recognizes only the three park types", () => {
    expect(GARDENS.every(isGarden)).toBe(true);
    expect(isGarden("chapel")).toBe(false);
  });

  it("adds two points per kind and three more for the trio, never for duplicates", () => {
    const { s, x, y } = meadow();
    const house = build(s, "house", x, y);
    const bonus = () => gardenCoverage(s)(house).bonus;
    expect(bonus()).toBe(0);
    build(s, "fountain", x + 3, y);
    expect(bonus()).toBe(2);
    build(s, "rose_garden", x, y + 3);
    build(s, "rose_garden", x + 1, y + 3);
    expect(bonus()).toBe(4);
    build(s, "linden", x - 1, y);
    expect(gardenCoverage(s)(house)).toEqual({ kinds: [...GARDENS], bonus: 9 });
  });

  it("measures five tiles between centers, including the fountain's larger footprint", () => {
    const { s, x, y } = meadow();
    const house = build(s, "house", x, y);
    expect(gardenImpact(s, "fountain", { x: x + 5, y }).ids).toEqual([house.id]);
    expect(gardenImpact(s, "fountain", { x: x + 6, y }).nearby).toBe(0);
    // A 1x1 park sits half a tile off the house center.
    expect(gardenImpact(s, "linden", { x: x + 5, y }).nearby).toBe(1);
    expect(gardenImpact(s, "linden", { x: x - 4, y }).nearby).toBe(1);
    expect(gardenImpact(s, "linden", { x: x - 5, y }).nearby).toBe(0);
  });

  it("ignores parks and homes that are unfinished, and parks that are paused or burning", () => {
    const { s, x, y } = meadow();
    const house = build(s, "house", x, y);
    const linden = build(s, "linden", x + 3, y);
    for (const broken of [{ buildProgress: 99 }, { paused: true }, { onFire: true }]) {
      const before = { ...linden };
      Object.assign(linden, broken);
      expect(gardenCoverage(s)(house).bonus).toBe(0);
      Object.assign(linden, before);
    }
    expect(gardenCoverage(s)(house).bonus).toBe(2);
    house.buildProgress = 50;
    expect(gardenImpact(s, "fountain", { x: x + 3, y: y + 2 }).nearby).toBe(0);
  });

  it("reports improved and completed homes, and an existing park's own contribution", () => {
    const { s, x, y } = meadow();
    const near = build(s, "house", x, y);
    const far = build(s, "house", x + 6, y);
    build(s, "rose_garden", x - 1, y);
    build(s, "linden", x - 1, y + 1);
    const pos = { x: x + 3, y };
    expect(gardenImpact(s, "fountain", pos)).toEqual({
      nearby: 2,
      improved: 2,
      completed: 1,
      ids: [near.id, far.id],
    });
    const fountain = build(s, "fountain", pos.x, pos.y);
    expect(gardenImpact(s, "fountain", pos)).toEqual({ nearby: 2, improved: 0, completed: 0, ids: [] });
    expect(gardenImpact(s, "fountain", pos, fountain.id)).toMatchObject({ improved: 2, completed: 1 });
  });
});

describe("garden sites", () => {
  it("suggests a spot that completes a trio over one that only adds a first park", () => {
    const { s, x, y } = meadow();
    const plain = build(s, "house", x - 6, y);
    const ready = build(s, "house", x + 6, y);
    build(s, "rose_garden", x + 9, y);
    build(s, "linden", x + 9, y + 1);
    const { best } = surveySites(s, "fountain");
    expect(best).toMatchObject({ grade: "prime", reason: "service" });
    const impact = gardenImpact(s, "fountain", best!);
    expect(impact.ids).toContain(ready.id);
    expect(impact.ids).not.toContain(plain.id);
    expect(impact.completed).toBe(1);
  });

  it("distinguishes a one-home fringe plot from a shared fountain that finishes four trios", () => {
    const { s, x, y } = meadow();
    for (const dx of [-2, 2]) for (const dy of [-2, 2]) build(s, "house", x + dx, y + dy);
    build(s, "rose_garden", x, y - 1);
    build(s, "linden", x + 1, y - 1);
    const { best, sites } = surveySites(s, "fountain");
    expect(best).toMatchObject({ grade: "prime", value: 4 });
    const fringe = sites.get((y - 4) * s.mapWidth + x - 4)!;
    expect(gardenImpact(s, "fountain", fringe).completed).toBe(1);
    expect(fringe).toMatchObject({ grade: "fair", value: 1 });
  });

  it("moves on to homes without that park once a spot is served", () => {
    const { s, x, y } = meadow();
    build(s, "house", x - 6, y);
    const other = build(s, "house", x + 6, y);
    build(s, "linden", x - 3, y);
    const { best, sites } = surveySites(s, "linden");
    expect(gardenImpact(s, "linden", best!).ids).toEqual([other.id]);
    expect(sites.get(y * s.mapWidth + x - 4)).toMatchObject({ grade: "poor", value: 0 });
  });

  it("does not plug the only lane to a home", () => {
    const { s, x, y } = meadow();
    const house = build(s, "house", x, y);
    // Water all around, leaving a single one-tile lane south to the Kontor.
    for (const t of s.tiles) {
      const ring = t.x >= x - 1 && t.x <= x + 2 && t.y >= y - 1 && t.y <= y + 2;
      const inside = t.x >= x && t.x <= x + 1 && t.y >= y && t.y <= y + 1;
      if (ring && !inside && !(t.x === x && t.y === y + 2)) t.terrain = "deep_water";
    }
    const { best } = surveySites(s, "linden");
    expect(best).not.toMatchObject({ x, y: y + 2 });
    expect(gardenImpact(s, "linden", best!).ids).toEqual([house.id]);
  });
});
