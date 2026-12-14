import { describe, expect, it } from "vitest";
import { houseFacing, houseStreet, moveHouse, previewHouseMove, rotateHouse } from "./housing.ts";
import { findBuildingPath, getTile } from "./pathfinding.ts";
import { createInitialState, getKontor, placeBuilding } from "./simulation.ts";
import { serializeGameState } from "./save.ts";
import type { Building, Cart, CarrierRole, Facing, GameState, GridPos, RoadKind } from "./types.ts";

function town() {
  const s = createInitialState();
  const k = getKontor(s)!;
  for (const t of s.tiles) if (t.buildingId === null) t.terrain = "grass";
  s.gold = 5000;
  s.goods.wood = 100;
  return { s, k, x: k.x - 6, y: k.y - 8 };
}

function house(s: GameState, x: number, y: number): Building {
  const r = placeBuilding(s, "house", x, y);
  if (!r.ok) throw Error(r.reason);
  r.building.buildProgress = 100;
  return r.building;
}

function road(s: GameState, x: number, y: number, kind: RoadKind = "dirt") {
  const r = placeBuilding(s, "road", x, y);
  if (!r.ok) throw Error(r.reason);
  if (kind === "stone") r.building.roadKind = kind;
}

function cart(s: GameState, role: CarrierRole, home: Building, target: Building, path: GridPos[]): Cart {
  const c: Cart = {
    id: s.nextCartId++,
    role,
    homeBuildingId: home.id,
    targetBuildingId: target.id,
    good: "fish",
    amount: 2,
    state: "to_target",
    path,
    pathIndex: 1,
    stepProgress: 0.2,
    x: path[1]!.x,
    y: path[1]!.y,
  };
  s.carts.push(c);
  return c;
}

const footprint = (b: Building) => [0, 1].flatMap((dy) => [0, 1].map((dx) => ({ x: b.x + dx, y: b.y + dy })));
const inside = (b: Building, p: GridPos) => p.x >= b.x && p.x <= b.x + 1 && p.y >= b.y && p.y <= b.y + 1;

function expectWalk(path: GridPos[]) {
  for (let i = 1; i < path.length; i++)
    expect(Math.abs(path[i]!.x - path[i - 1]!.x) + Math.abs(path[i]!.y - path[i - 1]!.y)).toBe(1);
}

describe("house facing", () => {
  it("faces the Kontor without a street, the best street otherwise, and a set facing always", () => {
    const { s, x, y } = town();
    const h = house(s, x, y);
    // The Kontor lies south-east, more south than east.
    expect(houseFacing(s, h)).toBe(0);
    expect(houseStreet(s, h)).toBeNull();

    road(s, x + 2, y + 1);
    expect(houseFacing(s, h)).toBe(1);
    expect(houseStreet(s, h)).toBe("dirt");

    road(s, x, y - 1, "stone");
    expect(houseFacing(s, h)).toBe(2);
    expect(houseStreet(s, h)).toBe("stone");

    road(s, x + 1, y + 2, "stone");
    expect(houseFacing(s, h)).toBe(0);

    for (const f of [0, 1, 2, 3] as Facing[]) expect(houseFacing(s, { ...h, facing: f })).toBe(f);
  });

  it("breaks ties between equal streets towards the Kontor and works for unplaced previews", () => {
    const { s, x, y } = town();
    road(s, x - 1, y);
    road(s, x + 2, y + 1);
    road(s, x, y - 1);
    expect(houseFacing(s, { x, y })).toBe(1);
    road(s, x + 1, y + 2);
    expect(houseFacing(s, { x, y })).toBe(0);
  });

  it("rotates a house by hand and back to automatic", () => {
    const { s, x, y } = town();
    const h = house(s, x, y);
    road(s, x + 2, y);
    expect(rotateHouse(s, h.id, 3)).toBe(true);
    expect(h.facing).toBe(3);
    expect(houseFacing(s, h)).toBe(3);
    expect(rotateHouse(s, h.id, 7 as Facing)).toBe(false);
    expect(h.facing).toBe(3);
    expect(rotateHouse(s, h.id)).toBe(true);
    expect("facing" in h).toBe(false);
    expect(houseFacing(s, h)).toBe(1);
    expect(rotateHouse(s, getKontor(s)!.id, 1)).toBe(false);
    expect(rotateHouse(s, 9999, 1)).toBe(false);
  });
});

describe("moving houses", () => {
  it("moves for free onto its own tiles, keeping id, residents and upgrades", () => {
    const { s, x, y } = town();
    const h = house(s, x, y);
    Object.assign(h, { tier: 2, residents: 9, satisfaction: 81, upgradeProgress: 40, sick: true, facing: 2 });
    getTile(s, x + 2, y + 1)!.terrain = "forest";
    const before = { gold: s.gold, goods: { ...s.goods }, count: s.buildings.length, next: s.nextBuildingId };

    expect(previewHouseMove(s, h.id, x + 1, y)).toBeNull();
    expect(moveHouse(s, h.id, x + 1, y)).toBe(true);
    expect(h).toMatchObject({ x: x + 1, y, tier: 2, residents: 9, satisfaction: 81, upgradeProgress: 40, sick: true });
    expect("facing" in h).toBe(false);
    expect(s.buildings).toContain(h);
    expect({ gold: s.gold, goods: s.goods, count: s.buildings.length, next: s.nextBuildingId }).toEqual(before);
    expect(getTile(s, x, y)!.buildingId).toBeNull();
    expect(getTile(s, x, y + 1)!.buildingId).toBeNull();
    for (const p of footprint(h)) expect(getTile(s, p.x, p.y)!.buildingId).toBe(h.id);
    expect(getTile(s, x + 2, y + 1)!.terrain).toBe("grass");
    expect(s.tiles.filter((t) => t.buildingId === h.id)).toHaveLength(4);

    expect(moveHouse(s, h.id, x + 1, y + 1, 3)).toBe(true);
    expect(h.facing).toBe(3);
    expect(s.tiles.filter((t) => t.buildingId === h.id)).toHaveLength(4);
  });

  it("explains blocked moves and leaves the town untouched", () => {
    const { s, k, x, y } = town();
    const h = house(s, x, y);
    house(s, x + 5, y);
    getTile(s, x - 3, y)!.terrain = "shallow_water";
    const snapshot = serializeGameState(s);
    const tries: Array<[number, number, string]> = [
      [x + 4, y, "occupied"],
      [x - 4, y, "invalid_terrain"],
      [-1, y, "out_of_bounds"],
      [s.mapWidth - 1, y, "out_of_bounds"],
      [x + 0.5, y, "out_of_bounds"],
      [k.x + 1, k.y + 1, "occupied"],
    ];
    const far = s.tiles.find((t) => previewHouseMove(s, h.id, t.x, t.y) === "outside_territory");
    expect(far).toBeDefined();
    for (const [tx, ty, reason] of tries) {
      expect(previewHouseMove(s, h.id, tx, ty)).toBe(reason);
      expect(moveHouse(s, h.id, tx, ty)).toBe(false);
    }
    expect(moveHouse(s, h.id, far!.x, far!.y)).toBe(false);
    expect(moveHouse(s, h.id, x + 1, y, 9 as Facing)).toBe(false);

    h.onFire = true;
    expect(previewHouseMove(s, h.id, x + 1, y)).toBe("cannot_build_type");
    h.onFire = false;
    h.buildProgress = 60;
    expect(previewHouseMove(s, h.id, x + 1, y)).toBe("cannot_build_type");
    h.buildProgress = 100;
    expect(previewHouseMove(s, getKontor(s)!.id, x + 1, y)).toBe("cannot_build_type");
    expect(previewHouseMove(s, 9999, x + 1, y)).toBe("cannot_build_type");
    expect(serializeGameState(s)).toEqual(snapshot);
  });

  it("sends a market cart to the new door with its load", () => {
    const { s, k, x, y } = town();
    const h = house(s, x, y);
    const c = cart(s, "deliver_house", k, h, findBuildingPath(s, k, h)!);
    const other = house(s, x - 8, y + 6);
    const idle = cart(s, "supply", k, other, findBuildingPath(s, k, other)!);
    const idlePath = structuredClone(idle.path);

    expect(moveHouse(s, h.id, x + 4, y + 2)).toBe(true);
    expect(c).toMatchObject({ role: "deliver_house", good: "fish", amount: 2, state: "to_target", stepProgress: 0 });
    expect(c.path[c.pathIndex]).toEqual({ x: c.x, y: c.y });
    expect(c.pathIndex).toBeGreaterThan(0);
    expectWalk(c.path.slice(0, -1));
    const end = c.path.at(-1)!;
    const beforeEnd = c.path.at(-2)!;
    const touches = (p: GridPos) => footprint(h).some((q) => Math.abs(q.x - p.x) + Math.abs(q.y - p.y) === 1);
    expect(touches(end) || (inside(h, end) && touches(beforeEnd))).toBe(true);
    expect(c.path.slice(c.pathIndex + 1, -1).some((p) => inside(h, p))).toBe(false);
    // The trip home is a whole walk back to the Kontor.
    const k0 = c.path[0]!;
    expect(k0.x >= k.x - 1 && k0.x <= k.x + 3 && k0.y >= k.y - 1 && k0.y <= k.y + 3).toBe(true);
    expect(idle.path).toEqual(idlePath);
  });

  it("reroutes carts whose way the house now blocks, in both directions, without losing cargo", () => {
    const { s, k, x, y } = town();
    const h = house(s, x, y);
    const target = house(s, k.x - 12, k.y);
    const path = findBuildingPath(s, k, target)!;
    const mid = path[Math.floor(path.length / 2)]!;
    const out = cart(s, "supply", k, target, structuredClone(path));
    const back = cart(s, "collect", k, target, structuredClone(path).reverse());
    back.state = "to_home";
    back.stepProgress = 0.7;
    const was = back.path[2]!;

    expect(previewHouseMove(s, h.id, mid.x, mid.y)).toBeNull();
    expect(moveHouse(s, h.id, mid.x, mid.y)).toBe(true);
    for (const c of [out, back]) {
      expect(c.amount).toBe(2);
      expect(c.good).toBe("fish");
      expect(c.path[c.pathIndex]).toEqual({ x: c.x, y: c.y });
      expect(c.path.slice(c.pathIndex + 1).some((p) => inside(h, p))).toBe(false);
      expectWalk(c.path);
    }
    expect(out.state).toBe("to_target");
    expect(out.path[out.pathIndex]).toEqual(path[1]);
    const end = out.path.at(-1)!;
    expect(Math.abs(end.x - (target.x + 0.5)) + Math.abs(end.y - (target.y + 0.5))).toBeLessThanOrEqual(2);
    expect(back.state).toBe("to_home");
    expect(back.pathIndex).toBe(0);
    expect(back.path[0]).toEqual(was);
  });
});
