import { describe, expect, it } from "vitest";
import { buildingAccess, planConnection } from "./connections.ts";
import { ROAD_GOLD, ROAD_UPGRADE_GOLD, buildRoad, planRoad } from "./roads.ts";
import { nextRandom } from "./rng.ts";
import { serializeGameState } from "./save.ts";
import { createInitialState, demolishBuilding, getBuildingAt, getKontor, placeBuilding } from "./simulation.ts";
import { streetNetwork } from "./streetNetwork.ts";
import type { BuildingType, GameState, RoadKind } from "./types.ts";

function town(size?: number) {
  const s = createInitialState(1492, size);
  const k = getKontor(s)!;
  // Only the Kontor on open meadow, so every route below is laid by the test.
  for (const b of [...s.buildings]) if (b !== k) demolishBuilding(s, b.x, b.y);
  for (const t of s.tiles) if (t.buildingId === null) t.terrain = "grass";
  s.gold = 5000;
  s.goods.wood = s.goods.tools = 500;
  const build = (type: BuildingType, dx: number, dy: number) => {
    const r = placeBuilding(s, type, k.x + dx, k.y + dy);
    if (!r.ok) throw Error(`${type} ${r.reason} at ${dx},${dy}`);
    r.building.buildProgress = 100;
    return r.building;
  };
  const lay = (kind: RoadKind, tiles: Array<[number, number]>) => {
    for (const [dx, dy] of tiles) {
      const road = build("road", dx, dy);
      if (kind === "stone") road.roadKind = "stone";
    }
  };
  return { s, k, build, lay };
}

const row = (from: number, to: number, y: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => [from + i, y] as [number, number]);
const column = (x: number, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => [x, from + i] as [number, number]);

const kinds = (s: GameState) =>
  new Map(s.buildings.filter((b) => b.type === "road").map((b) => [b.id, b.roadKind ?? "dirt"]));

describe("building access", () => {
  it("grades the weakest stretch and matches the house network", () => {
    const { s, k, build, lay } = town();
    const house = build("house", -8, 0);
    expect(buildingAccess(s, house)).toBeNull();
    lay("stone", row(-6, -2, 0));
    expect(buildingAccess(s, house)).toBeNull();
    lay("dirt", [[-1, 0]]);
    expect(buildingAccess(s, house)).toBe("dirt");
    expect(streetNetwork(s)(house)).toBe("dirt");
    getBuildingAt(s, k.x - 1, k.y)!.roadKind = "stone";
    expect(buildingAccess(s, house)).toBe("stone");
    expect(streetNetwork(s)(house)).toBe("stone");
  });

  it("uses the whole footprint of larger buildings but never their corners", () => {
    const { s, build, lay } = town();
    const chapel = build("chapel", -9, 0);
    // Touches only the third row, beyond what a two-tile house reaches.
    lay("dirt", row(-6, -1, 2));
    expect(buildingAccess(s, chapel)).toBe("dirt");
    const corner = build("chapel", -9, 3);
    expect(buildingAccess(s, corner)).toBeNull();
  });

  it("needs a working market or Kontor and leaves streets and hubs ungraded", () => {
    const { s, k, build, lay } = town();
    const house = build("house", -8, 0);
    const market = build("market", -13, 0);
    lay("dirt", [...row(-10, -9, 0), ...row(-6, -1, 0)]);
    k.paused = true;
    expect(buildingAccess(s, house)).toBe("dirt");
    for (const broken of [{ paused: true }, { onFire: true }, { buildProgress: 50 }]) {
      const before = { paused: market.paused, onFire: market.onFire, buildProgress: market.buildProgress };
      Object.assign(market, broken);
      expect(buildingAccess(s, house)).toBeNull();
      Object.assign(market, before);
    }
    expect(buildingAccess(s, market)).toBeNull();
    expect(buildingAccess(s, getBuildingAt(s, k.x - 9, k.y)!)).toBeNull();
  });
});

describe("connection plans", () => {
  it("lays a straight street to the nearest hub without spending before the build", () => {
    const { s, k, build } = town();
    const chapel = build("chapel", -9, 0);
    const before = serializeGameState(s);
    const plan = planConnection(s, chapel.id, "dirt")!;
    expect(plan).toMatchObject({ from: { x: chapel.x, y: chapel.y }, to: { x: k.x, y: k.y }, kind: "dirt" });
    expect(plan.fresh).toHaveLength(6);
    expect(plan.gold).toBe(6 * ROAD_GOLD.dirt);
    expect(serializeGameState(s)).toEqual(before);

    const gold = s.gold;
    expect(buildRoad(s, plan)).toBe(true);
    expect(s.gold).toBe(gold - plan.gold);
    expect(buildingAccess(s, chapel)).toBe("dirt");
    expect(planConnection(s, chapel.id, "dirt")).toBeNull();
    expect(buildRoad(s, plan)).toBe(false);
    expect(s.gold).toBe(gold - plan.gold);
  });

  it("joins a long existing street instead of paying for a shortcut", () => {
    const { s, k, build, lay } = town();
    const house = build("house", -10, 0);
    lay("dirt", [...column(-9, -6, -2), ...row(-8, 1, -6), ...column(1, -5, -1)]);
    const shortcut = planRoad(s, house, k);
    expect(shortcut.fresh).toHaveLength(8);
    const streets = kinds(s);

    const plan = planConnection(s, house.id, "dirt")!;
    expect(plan.fresh).toEqual([{ x: k.x - 9, y: k.y - 1 }]);
    expect(plan.gold).toBe(ROAD_GOLD.dirt);
    expect(buildRoad(s, plan)).toBe(true);
    expect(buildingAccess(s, house)).toBe("dirt");
    const after = kinds(s);
    for (const [id, kind] of streets) expect(after.get(id)).toBe(kind);
    expect(after.size).toBe(streets.size + 1);
  });

  it("paves only the Feldweg stretches of a served route", () => {
    const { s, build, lay } = town();
    const house = build("house", -10, 0);
    lay("stone", row(-8, -5, 0));
    lay("dirt", row(-4, -1, 0));
    expect(planConnection(s, house.id, "dirt")).toBeNull();
    const plan = planConnection(s, house.id, "stone")!;
    expect(plan.fresh).toEqual([]);
    expect(plan.upgrades).toHaveLength(4);
    expect(plan.gold).toBe(4 * ROAD_UPGRADE_GOLD);
    const ids = [...kinds(s).keys()];
    expect(buildRoad(s, plan)).toBe(true);
    expect([...kinds(s).keys()]).toEqual(ids);
    expect(buildingAccess(s, house)).toBe("stone");
    expect(planConnection(s, house.id, "stone")).toBeNull();
    expect(planConnection(s, house.id, "dirt")).toBeNull();
  });

  it("prefers a nearby working hub and skips idle ones", () => {
    const { s, k, build } = town();
    const house = build("house", -10, 0);
    const market = build("market", -15, 0);
    expect(planConnection(s, house.id, "dirt")).toMatchObject({ to: { x: market.x, y: market.y }, gold: 8 });
    market.onFire = true;
    expect(planConnection(s, house.id, "dirt")).toMatchObject({ to: { x: k.x, y: k.y }, gold: 32 });
    k.paused = true;
    expect(planConnection(s, house.id, "dirt")).toBeNull();
  });

  it("refuses a connection if the quoted market stops working before confirmation", () => {
    const { s, build } = town();
    const house = build("house", -10, 0);
    const market = build("market", -15, 0);
    const offer = planConnection(s, house.id, "dirt")!;
    expect(offer.to).toEqual({ x: market.x, y: market.y });
    market.paused = true;
    const before = serializeGameState(s);
    expect(buildRoad(s, offer)).toBe(false);
    expect(serializeGameState(s)).toEqual(before);
  });

  it("withdraws an unchanged quote if a newly opened market already serves the house", () => {
    const { s, build, lay } = town();
    const house = build("house", -10, 0);
    const market = build("market", -15, 0);
    market.buildProgress = 99;
    lay("stone", row(-12, -11, 0));
    const dirt = planConnection(s, house.id, "dirt")!;
    const stone = planConnection(s, house.id, "stone")!;
    market.buildProgress = 100;
    expect(buildingAccess(s, house)).toBe("stone");
    const before = serializeGameState(s);
    expect(buildRoad(s, dirt)).toBe(false);
    expect(buildRoad(s, stone)).toBe(false);
    expect(serializeGameState(s)).toEqual(before);
  });

  it("offers nothing for streets, hubs, unknown buildings or cut-off plots", () => {
    const { s, k, build, lay } = town();
    const market = build("market", -15, 0);
    const house = build("house", -10, 0);
    lay("dirt", [[-5, 0]]);
    for (const id of [market.id, k.id, getBuildingAt(s, k.x - 5, k.y)!.id, 99999])
      for (const kind of ["dirt", "stone"] as const) expect(planConnection(s, id, kind)).toBeNull();
    for (const t of s.tiles)
      if (t.buildingId === null && Math.max(Math.abs(t.x - house.x), Math.abs(t.y - house.y)) <= 3)
        t.terrain = "shallow_water";
    expect(planConnection(s, house.id, "dirt")).toBeNull();
  });

  it("shows an unaffordable plan but refuses it and stale ones untouched", () => {
    const { s, build, lay } = town();
    const house = build("house", -10, 0);
    s.gold = 10;
    const plan = planConnection(s, house.id, "stone")!;
    expect(plan.gold).toBe(8 * ROAD_GOLD.stone);
    const poor = serializeGameState(s);
    expect(buildRoad(s, plan)).toBe(false);
    expect(serializeGameState(s)).toEqual(poor);

    s.gold = 5000;
    lay("dirt", [[plan.path[3]!.x - getKontor(s)!.x, plan.path[3]!.y - getKontor(s)!.y]]);
    const changed = serializeGameState(s);
    expect(buildRoad(s, plan)).toBe(false);
    expect(serializeGameState(s)).toEqual(changed);
  });

  it("keeps connection quotes competitive on 40 seeded towns and honors each quoted price", () => {
    let seed = 7;
    const roll = (n: number) => {
      const next = nextRandom(seed);
      seed = next.nextState;
      return Math.floor(next.value * n);
    };
    let planned = 0;
    for (let round = 0; round < 40; round++) {
      const { s, k } = town();
      const place = (type: BuildingType) => {
        const r = placeBuilding(s, type, k.x - 14 + roll(29), k.y - 14 + roll(29));
        if (r.ok) r.building.buildProgress = 100;
        return r.ok ? r.building : null;
      };
      place("market");
      const homes = [place("house"), place("chapel"), place("house")];
      for (let i = 0; i < 250; i++) {
        const road = place("road");
        if (road && roll(2)) road.roadKind = "stone";
      }
      for (const home of homes) {
        if (!home) continue;
        for (const kind of ["dirt", "stone"] as const) {
          const hubs = s.buildings.filter((b) => b.type === "market" || b.type === "kontor");
          const plan = planConnection(s, home.id, kind);
          const access = buildingAccess(s, home);
          if (!plan) {
            const served = access === "stone" || access === kind;
            expect(served || hubs.every((h) => !planRoad(s, home, h, kind).path.length)).toBe(true);
            continue;
          }
          const ordinary = hubs.map((h) => planRoad(s, home, h, kind)).filter((p) => p.path.length);
          expect(plan.gold).toBeLessThanOrEqual(Math.min(...ordinary.map((p) => p.gold)));
          s.gold = plan.gold;
          expect(buildRoad(s, plan)).toBe(true);
          expect(s.gold).toBe(0);
          s.gold = 5000;
          const now = buildingAccess(s, home);
          expect(kind === "stone" ? now === "stone" : now !== null).toBe(true);
          if (home.type === "house") expect(now).toBe(streetNetwork(s)(home));
          planned++;
        }
      }
    }
    expect(planned).toBeGreaterThan(60);
  });
});
