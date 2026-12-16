import { describe, expect, it } from "vitest";
import type { Day } from "../mobility/types.ts";
import { Mobility } from "./mobility.ts";
import { FreightNetwork } from "./freight.ts";
import { findBuildingPath, getTile } from "./pathfinding.ts";
import { clock, slots } from "./traffic.ts";
import { deserializeGameState, serializeGameState } from "./save.ts";
import { createInitialState, demolishBuilding, getKontor, placeBuilding, stepSimulation } from "./simulation.ts";
import type { Cart, GameState, GridPos } from "./types.ts";

function town() {
  const state = createInitialState();
  const depot = getKontor(state)!;
  for (const tile of state.tiles) if (!tile.buildingId) tile.terrain = "grass";
  state.gold = 5000;
  state.goods.wood = 100;
  const x = depot.x - 6,
    y = depot.y - 8;
  const placed = placeBuilding(state, "house", x, y);
  if (!placed.ok) throw Error(placed.reason);
  const house = placed.building;
  house.buildProgress = 100;
  return { state, depot, house };
}

function day(rows: number[][] = []): Day {
  const arrivals = Array.from({ length: slots }, (): number[] => []);
  for (const [i, row] of rows.entries()) arrivals[row[7]!]!.push(i);
  return {
    routines: Uint32Array.from(rows.flat()),
    frames: Array(slots).fill(new Float32Array()),
    arrivals,
    size: rows.length,
    unserved: 0,
    wait: 0,
    counts: { working: new Int32Array(slots), shopping: new Int32Array(slots) },
  };
}

function plan(state: GameState, trips: Day) {
  const economy = new Mobility(state);
  economy.plan(trips);
  return economy;
}

function reload(s: GameState) {
  return deserializeGameState(serializeGameState(s))!;
}

function cart(s: GameState, target: number, path: GridPos[]): Cart {
  const c: Cart = {
    id: s.nextCartId++,
    role: "supply",
    good: "grain",
    amount: 2,
    homeBuildingId: getKontor(s)!.id,
    targetBuildingId: target,
    state: "to_target",
    path,
    pathIndex: 0,
    stepProgress: 0,
    ...path[0]!,
  };
  s.carts.push(c);
  return c;
}

const drive = (c: Cart) => {
  Object.assign(c, c.path[++c.pathIndex]);
  return c.pathIndex === c.path.length - 1;
};

describe("individual shifts and food", () => {
  it("keeps the first workshop operating, then credits only workers on site", () => {
    const { state, house, depot } = town();
    const res = placeBuilding(state, "woodcutter", house.x + 3, house.y);
    if (!res.ok) throw Error(res.reason);
    const job = res.building;
    job.buildProgress = 100;
    const economy = plan(state, day());
    stepSimulation(state, economy);
    const baseline = job.efficiency;
    expect(baseline).toBeGreaterThan(0);
    const rows = [0, 1].map((n) => [
      house.id,
      job.id,
      depot.id,
      n,
      1000,
      1084 + n * 2,
      1088,
      1100,
      1101,
      1111,
    ]);
    economy.plan(day(rows));
    for (const multiplier of [1.05, 1.1, 1]) {
      stepSimulation(state, economy);
      expect(job.efficiency).toBeCloseTo(baseline * multiplier);
    }
  });

  it("brings shopping home from the Kontor exactly once, even after a replan and a mid-trip save", () => {
    const { state, house, depot } = town();
    state.goods.fish = 1;
    const rows = [0, 1].map((n) => [house.id, house.id, depot.id, n, 1070, 1070, 1070, 1081 + n, 1083, 1085]);
    const economy = plan(state, day(rows));
    stepSimulation(state, economy);
    expect(economy.sales.get(house.id * 32)?.item).toBe(2);
    expect(economy.sold).toEqual([1, 0, 1]);
    expect(state.goods.fish).toBe(0);
    expect(economy.delivered).toBe(0);
    const restored = reload(state);
    const changed = day(
      rows.reverse().map((r) => {
        r[7] = 1084;
        return r;
      }),
    );
    const resumed = plan(restored, changed);
    economy.plan(changed);
    for (const [s, e] of [
      [state, economy],
      [restored, resumed],
    ] as const) {
      s.goods.fish = 3;
      stepSimulation(s, e);
      stepSimulation(s, e);
      expect(e.delivered).toBe(1);
      expect(e.pantry.get(house.id)).toBe(1);
      for (let i = 3; i < 32; i++) stepSimulation(s, e);
      expect(s.goods.fish).toBe(3);
      expect(e.pantry.size).toBe(0);
    }
    expect(restored).toEqual(state);
  });

  it("removes a demolished household and its shopping on the same tick with or without a reload", () => {
    const { state, house, depot } = town();
    state.goods.fish = 2;
    const rows = [0, 1].map((n) => [house.id, house.id, depot.id, n, 1070, 1070, 1070, 1081, 1081, 1082 + n]);
    const economy = plan(state, day(rows));
    stepSimulation(state, economy);
    expect(economy.sales.size).toBe(2);
    expect(economy.pantry.get(house.id)).toBe(1);
    expect(demolishBuilding(state, house.x, house.y).ok).toBe(true);
    const copy = reload(state);
    expect(state.mobility).toEqual(copy.mobility);
    economy.plan(day());
    stepSimulation(state, economy);
    stepSimulation(copy, plan(copy, day()));
    expect(economy.pantry.size).toBe(0);
    expect(economy.sales.size).toBe(0);
    expect(economy.delivered).toBe(0);
    expect(state).toEqual(copy);
  });

  it("keeps the last basket at midnight and clears yesterday's receipts", () => {
    const { state, house, depot } = town();
    state.tick = 898; // 23:58
    const e = plan(state, day([[house.id, house.id, depot.id, 0, 2850, 2850, 2850, 2877, 2878, 2879]]));
    stepSimulation(state, e);
    expect(e.sales.size).toBe(1);
    stepSimulation(state, e);
    expect(e.sales.size).toBe(0);
    expect(reload(state).mobility?.pantry).toEqual([[house.id, 1]]);
  });

  it("settles an outstanding purchase once after the fallback clock advances", () => {
    const { state, house, depot } = town();
    const trips = day([[house.id, house.id, depot.id, 0, 1060, 1060, 1060, 1082, 1084, 1086]]);
    stepSimulation(state, plan(state, trips));
    const stock = state.goods.fish;
    stepSimulation(state);
    stepSimulation(state);
    const loaded = reload(state);
    expect(plan(loaded, trips).delivered).toBe(1);
    const again = reload(loaded);
    expect(plan(again, trips).pantry.get(house.id)).toBe(1);
    expect(again.goods.fish).toBe(stock);
  });

  it("drops malformed receipts, duplicate occupants and stale reservations", () => {
    const { state, house } = town();
    const key = house.id * 32;
    const parsed = deserializeGameState(
      JSON.stringify({
        ...state,
        mobility: {
          tick: 0,
          detours: -1,
          pauses: [[42, [3]]],
          pantry: [
            [house.id, 2],
            [house.id, 3],
            [99999, 20],
          ],
          sales: [[key, 2, 1300], [key, 1, 1234], [key + 1, 8, 1211], [key + 2, 1, -1], null],
        },
      }),
    )!;
    expect(parsed.mobility).toEqual({
      tick: 0,
      detours: 0,
      pauses: [],
      pantry: [[house.id, 2]],
      sales: [[key, 2, 1300]],
    });
  });

  it("keeps clothing deliveries for a household with a shopping route", () => {
    const { state, house, depot } = town();
    state.goods.cloth = 10;
    state.tick = 23;
    house.tier = 2;
    const e = plan(state, day([[house.id, house.id, depot.id, 0, 1220, 1220, 1220, 1240, 1241, 1251]]));
    stepSimulation(state, e);
    expect(state.carts.some((c) => c.role === "deliver_house" && c.good === "cloth")).toBe(true);
  });
});

describe("freight reservations", () => {
  it("finds another path over open ground without crossing a house or rewriting the original route", () => {
    const { state, house, depot } = town();
    const other = placeBuilding(state, "house", house.x + 3, house.y + 3);
    if (!other.ok) throw Error(other.reason);
    const route = findBuildingPath(state, depot, house)!;
    const c = cart(state, house.id, route);
    const original = structuredClone(route);
    const blocked = route[0]!;
    const path = new FreightNetwork(state).detour(c, blocked.y * state.mapWidth + blocked.x)!;
    expect(path.length).toBeGreaterThan(1);
    expect(path).not.toContainEqual(blocked);
    expect(c.path).toEqual(original);
    for (const [i, p] of path.entries()) {
      const tile = getTile(state, p.x, p.y)!;
      if (tile.buildingId !== null)
        expect(state.buildings.find((b) => b.id === tile.buildingId)?.type).toBe("road");
      if (i) expect(Math.abs(path[i - 1]!.x - p.x) + Math.abs(path[i - 1]!.y - p.y)).toBe(1);
    }
  });

  it("waits at a crossing with the load intact and honors the same gap after restoring a save", () => {
    const { state, house } = town();
    const trips = day();
    trips.frames[clock(1)] = Float32Array.of(0, 2.625, 3.125, 2.875, 3.125);
    const c = cart(state, house.id, [
      { x: 1, y: 3 },
      { x: 2, y: 3 },
      { x: 3, y: 3 },
    ]);
    const e = plan(state, trips);
    state.tick = 1;
    expect(e.routeCarts([c], drive).has(c.id)).toBe(true);
    drive(c);
    e.shop(state);
    const restored = reload(state);
    expect(restored.mobility?.pauses).toEqual([[c.id, [2]]]);
    for (const [s, service] of [
      [state, e],
      [restored, plan(restored, trips)],
    ] as const) {
      s.tick = 2;
      expect(service.routeCarts(s.carts, drive).size).toBe(0);
      expect(service.traffic.moving[0]?.stationary).toBe(true);
      expect(s.carts[0]?.amount).toBe(2);
      s.tick = 3;
      expect(service.routeCarts(s.carts, drive).has(c.id)).toBe(true);
    }
  });

  it("passes both sidewalks on either axis while opposing carts take turns", () => {
    for (const swap of [false, true]) {
      const { state, house } = town();
      const p = (x: number, y: number) => (swap ? { x: y, y: x } : { x, y });
      const route = [p(3, 3), p(4, 3), p(5, 3)];
      const a = cart(state, house.id, route);
      cart(state, house.id, [...route].reverse());
      const trips = day();
      trips.frames[clock(0)] = Float32Array.from(
        [-0.375, 0.375].flatMap((side, id) => {
          const start = p(3.125, 3 + side),
            end = p(3.375, 3 + side);
          return [id, start.x, start.y, end.x, end.y];
        }),
      );
      const e = plan(state, trips);
      state.tick = 1;
      expect([...e.routeCarts(state.carts, drive)]).toEqual([a.id]);
      expect(e.traffic.waiting).toBe(1);
      expect(e.traffic.moving[0]?.horizontal).toBe(!swap);
    }
  });
});
