import { describe, expect, it } from "vitest";
import { TICKS_PER_DAY, DAYS_PER_SEASON } from "./calendar.ts";
import { getStorageCapacity } from "./common.ts";
import {
  PORTS,
  PORT_IDS,
  PORT_TICKS,
  PRESSURE_DECAY_TICKS,
  RELATION_LEVELS,
  SHIP_KINDS,
  buildBlock,
  buildCost,
  buyPrice,
  createShipping,
  ensureShipping,
  fleetCapacity,
  hasPerk,
  kindUnlocked,
  legTicks,
  normalizeShipping,
  portLevel,
  portOpen,
  quoteTrade,
  routeForecast,
  sellPrice,
  shipCapacity,
  shippingAction,
  shippingOf,
  shippingSummary,
  shippingUnlocked,
  updateShipping,
  upgradeCost,
  type PortId,
  type Ship,
  type ShippingState,
} from "./shipping.ts";
import { createInitialState } from "./simulation.ts";
import type { GameState, GoodType } from "./types.ts";

function island(seed = 7): GameState {
  const state = createInitialState(seed);
  state.stats.harborStage = 1;
  state.gold = 5000;
  state.goods.wood = 100;
  state.goods.tools = 50;
  state.goods.cloth = 50;
  return state;
}

function fleet(state: GameState): ShippingState {
  return shippingOf(state)!;
}

function run(state: GameState, ticks: number): void {
  for (let i = 0; i < ticks; i++) {
    state.tick += 1;
    updateShipping(state);
  }
}

function act(state: GameState, ...ids: string[]): void {
  for (const id of ids) expect(shippingAction(state, id), id).toBe(true);
}

/** A built Jolle with a ready route: fish to Salzwiek, reserve 10, gold back. */
function routedShip(state: GameState, port: PortId = "salzwiek", good: GoodType = "fish"): Ship {
  act(state, "build:jolle");
  if (port !== "salzwiek") act(state, `port:1:${port}`);
  act(state, `export:1:${good}`, "auto:1:on");
  expect(fleet(state).ships[0]!.route.reserve).toBe(10);
  return fleet(state).ships[0]!;
}

function setRelation(state: GameState, port: PortId, points: number): void {
  ensureShipping(state).ports[port].relation = points;
}

describe("shipping setup", () => {
  it("stays closed until the first Hafenbuch step", () => {
    const state = createInitialState(3);
    expect(shippingUnlocked(state)).toBe(false);
    expect(shippingAction(state, "build:jolle")).toBe(false);
    expect(shippingOf(state)).toBeUndefined();
    state.stats.harborStage = 1;
    expect(shippingUnlocked(state)).toBe(true);
  });

  it("does not start a fleet on an invalid command or an unaffordable first ship", () => {
    const s = createInitialState(42);
    s.stats.harborStage = 1;
    s.goods.wood = 0;
    for (const id of ["build:jolle", "build:unknown", "focus:1"]) {
      expect(shippingAction(s, id)).toBe(false);
      expect(s.shipping).toBeUndefined();
    }
  });

  it("keeps saturated port prices and recovery identical across a reload",()=>{
    const s=island();
    s.goods.fish=30;
    const ship=routedShip(s);
    run(s,1);
    ship.ticks=1;
    fleet(s).pressure.salzwiek.fish=499;
    run(s,1);
    expect(fleet(s).pressure.salzwiek.fish).toBe(500);
    expect(normalizeShipping(fleet(s))).toEqual(fleet(s));
  });

  it("creates its state on the first update without touching the main random stream", () => {
    const state = island();
    const rng = state.rngState;
    updateShipping(state);
    expect(shippingOf(state)?.version).toBe(1);
    expect(state.rngState).toBe(rng);
  });

  it("builds a ship by paying gold and materials, within the fleet berths", () => {
    const state = island();
    const before = { gold: state.gold, wood: state.goods.wood, tools: state.goods.tools };
    act(state, "build:jolle");
    const cost = SHIP_KINDS.jolle.cost;
    expect(state.gold).toBe(before.gold - cost.gold);
    expect(state.goods.wood).toBe(before.wood - cost.wood);
    expect(state.goods.tools).toBe(before.tools - cost.tools);
    expect(fleet(state).ships).toHaveLength(1);
    expect(fleet(state).focus).toBe(1);

    act(state, "build:jolle");
    expect(fleetCapacity(fleet(state))).toBe(2);
    expect(buildBlock(state, fleet(state), "jolle")).toBe("fleet");
    expect(shippingAction(state, "build:jolle")).toBe(false);
    expect(fleet(state).ships).toHaveLength(2);
  });

  it("refuses ships without plans or materials and changes nothing", () => {
    const state = island();
    expect(buildBlock(state, ensureShipping(state), "kogge")).toBe("plans");
    expect(shippingAction(state, "build:kogge")).toBe(false);
    state.goods.wood = 2;
    const snapshot = JSON.stringify(state);
    expect(buildBlock(state, fleet(state), "jolle")).toBe("cost");
    expect(shippingAction(state, "build:jolle")).toBe(false);
    expect(JSON.stringify(state)).toBe(snapshot);
  });

  it("upgrades a ship up to the top level for growing hold and speed", () => {
    const state = island();
    act(state, "build:jolle");
    const ship = fleet(state).ships[0]!;
    const s = fleet(state);
    const hold = shipCapacity(s, ship);
    const leg = legTicks(s, ship, "salzwiek");
    const cost = upgradeCost(s, ship)!;
    const gold = state.gold;
    act(state, "upgrade:1");
    expect(state.gold).toBe(gold - cost.gold);
    expect(ship.level).toBe(2);
    expect(shipCapacity(s, ship)).toBeGreaterThan(hold);
    expect(legTicks(s, ship, "salzwiek")).toBeLessThan(leg);
    act(state, "upgrade:1");
    expect(upgradeCost(s, ship)).toBeNull();
    expect(shippingAction(state, "upgrade:1")).toBe(false);
  });
});

describe("routes", () => {
  it("sails out with the surplus, sells, and brings the gold home", () => {
    const state = island();
    state.goods.fish = 40;
    const ship = routedShip(state);
    const s = fleet(state);
    const expected = quoteTrade(state, s, ship, "salzwiek", "fish", 12, "gold");
    const gold = state.gold;

    run(state, 1);
    expect(ship.status).toBe("outbound");
    expect(state.goods.fish).toBe(28);
    expect(ship.cargo.fish).toBe(12);

    const leg = legTicks(s, ship, "salzwiek");
    run(state, leg);
    expect(ship.status).toBe("at_port");
    expect(ship.cargo).toEqual({});
    expect(ship.purse).toBe(expected.revenue);
    expect(s.ports.salzwiek.visits).toBe(1);
    expect(s.ports.salzwiek.relation).toBe(expected.relationGain);

    run(state, PORT_TICKS + leg);
    expect(ship.status).toBe("docked");
    expect(state.gold).toBe(gold + expected.revenue);
    expect(ship.voyages).toBe(1);
    expect(shippingSummary(state)).toEqual({ ships: 1, voyages: 1, allies: 0, ports: 1 });
  });

  it("keeps the reserve and waits for half a hold above it", () => {
    const state = island();
    state.goods.fish = 15;
    const ship = routedShip(state);
    run(state, 50);
    expect(ship.status).toBe("docked");
    expect(state.goods.fish).toBe(15);
    state.goods.fish = 16;
    run(state, 1);
    expect(ship.status).toBe("outbound");
    expect(ship.cargo.fish).toBe(6);
    expect(state.goods.fish).toBe(10);
  });

  it("buys an import with the proceeds and never more than the store can take", () => {
    const state = island();
    const cap = getStorageCapacity(state);
    state.goods.fish = 40;
    state.goods.wool = cap - 3;
    routedShip(state);
    act(state, "back:1:wool");
    const ship = fleet(state).ships[0]!;
    run(state, 1 + legTicks(fleet(state), ship, "salzwiek"));
    expect(ship.cargo.wool).toBe(3);
    expect(ship.purse).toBeGreaterThan(0);
  });

  it("holds cargo aboard while the warehouse is full and unloads later without loss", () => {
    const state = island();
    const cap = getStorageCapacity(state);
    state.goods.fish = 40;
    state.goods.wool = 0;
    routedShip(state);
    act(state, "back:1:wool");
    const ship = fleet(state).ships[0]!;
    const s = fleet(state);
    run(state, 1 + legTicks(s, ship, "salzwiek"));
    const bought = ship.cargo.wool ?? 0;
    expect(bought).toBeGreaterThan(0);
    state.goods.wool = cap; // filled up while the ship was away
    act(state, "auto:1:off");
    run(state, PORT_TICKS + legTicks(s, ship, "salzwiek"));
    expect(ship.status).toBe("docked");
    expect(ship.blocked).toBe(true);
    expect(ship.cargo.wool).toBe(bought);
    expect(s.log.some((e) => e.code === "storage")).toBe(true);

    state.goods.wool = cap - bought;
    run(state, 10);
    expect(ship.cargo.wool).toBeUndefined();
    expect(ship.blocked).toBe(false);
    expect(state.goods.wool).toBe(cap);
  });

  it("recalls a ship with its cargo intact and does not count the voyage", () => {
    const state = island();
    state.goods.fish = 40;
    const ship = routedShip(state);
    run(state, 31);
    act(state, "recall:1");
    expect(ship.status).toBe("inbound");
    expect(ship.ticks).toBe(30);
    expect(ship.route.auto).toBe(false);
    expect(shippingAction(state, "recall:1")).toBe(false);
    run(state, 30);
    expect(ship.status).toBe("docked");
    expect(state.goods.fish).toBe(40);
    expect(ship.voyages).toBe(0);
    expect(fleet(state).voyages).toBe(0);
  });

  it("forecasts a full hold and its round trip", () => {
    const state = island();
    state.goods.fish = 14;
    const ship = routedShip(state);
    const f = routeForecast(state, fleet(state), ship)!;
    expect(f.load).toBe(4);
    expect(f.minLoad).toBe(6);
    expect(f.quote.sold).toBe(12);
    expect(f.roundTrip).toBe(2 * legTicks(fleet(state), ship, "salzwiek") + PORT_TICKS);
  });

  it("conserves goods across many automatic voyages", () => {
    const state = island(11);
    state.goods.fish = 50;
    state.goods.wool = 0;
    routedShip(state);
    act(state, "back:1:wool");
    for (let i = 0; i < 4000; i++) {
      run(state, 1);
      const s = fleet(state);
      const aboardFish = s.ships.reduce((n, x) => n + (x.cargo.fish ?? 0), 0);
      // Fish only ever leaves by sale; it is never created or destroyed at home.
      expect(state.goods.fish + aboardFish).toBeLessThanOrEqual(50);
      expect(state.goods.wool).toBeLessThanOrEqual(getStorageCapacity(state));
    }
    expect(fleet(state).voyages).toBeGreaterThan(0);
    expect(state.goods.fish).toBeGreaterThanOrEqual(10);
  });
});

describe("ports and relations", () => {
  it("opens ports through the relation chain", () => {
    const state = island();
    const s = ensureShipping(state);
    expect(PORT_IDS.filter((id) => portOpen(s, id))).toEqual(["salzwiek", "birkenholm"]);
    act(state, "build:jolle");
    expect(shippingAction(state, "port:1:sonnenkap")).toBe(false);
    setRelation(state, "salzwiek", RELATION_LEVELS[1]!);
    expect(portOpen(s, "sonnenkap")).toBe(true);
    act(state, "port:1:sonnenkap");
    setRelation(state, "birkenholm", RELATION_LEVELS[1]!);
    expect(portOpen(s, "erzfoerde")).toBe(true);
    expect(portOpen(s, "nebelmark")).toBe(false);
    setRelation(state, "erzfoerde", RELATION_LEVELS[2]!);
    expect(portOpen(s, "nebelmark")).toBe(true);
  });

  it("pays the level-2 gift once and grows the fleet and ship plans", () => {
    const state = island();
    state.goods.fish = 60;
    const ship = routedShip(state, "birkenholm");
    const s = fleet(state);
    s.ports.birkenholm.relation = RELATION_LEVELS[2]! - 1;
    const gold = state.gold;
    run(state, 1 + legTicks(s, ship, "birkenholm"));
    expect(portLevel(s, "birkenholm")).toBe(2);
    expect(s.ports.birkenholm.rewarded).toBe(2);
    expect(state.gold).toBe(gold + PORTS.birkenholm.gift);
    expect(s.log.some((e) => e.code === "gift" && e.port === "birkenholm")).toBe(true);
    expect(fleetCapacity(s)).toBe(3);
    expect(kindUnlocked(s, "kogge")).toBe(true);

    const after = state.gold;
    run(state, PORT_TICKS + legTicks(s, ship, "birkenholm") + 2 * legTicks(s, ship, "birkenholm") + PORT_TICKS);
    expect(state.gold - after).toBeLessThan(PORTS.birkenholm.gift);
  });

  it("grants fleet-wide perks to allies", () => {
    const state = island();
    const s = ensureShipping(state);
    act(state, "build:jolle");
    const ship = s.ships[0]!;
    const leg = legTicks(s, ship, "birkenholm");
    const hold = shipCapacity(s, ship);
    const cost = buildCost(s, "jolle");
    const sale = sellPrice(state, s, "salzwiek", "wood");
    for (const id of PORT_IDS) setRelation(state, id, RELATION_LEVELS[3]!);
    expect(PORT_IDS.every((id) => hasPerk(s, PORTS[id].perk))).toBe(true);
    expect(legTicks(s, ship, "birkenholm")).toBeLessThan(leg);
    expect(shipCapacity(s, ship)).toBeGreaterThan(hold);
    expect(buildCost(s, "jolle").gold).toBeLessThan(cost.gold);
    expect(sellPrice(state, s, "salzwiek", "wood")).toBeGreaterThan(sale);
    expect(fleetCapacity(s)).toBe(7);
    expect(shippingSummary(state).allies).toBe(5);
  });

  it("never lets a port buy back its own goods for more than it sells them", () => {
    const state = island();
    const s = ensureShipping(state);
    for (const id of PORT_IDS) setRelation(state, id, RELATION_LEVELS[3]!);
    for (let season = 0; season < 4; season++) {
      state.tick = season * DAYS_PER_SEASON * TICKS_PER_DAY;
      for (const id of PORT_IDS) {
        for (const good of Object.keys(PORTS[id].offers) as GoodType[]) {
          expect(sellPrice(state, s, id, good)).toBeLessThan(buyPrice(state, s, id, good)!);
        }
      }
    }
  });
});

describe("markets and the calendar", () => {
  it("lowers prices after sales and lets them recover over time", () => {
    const state = island();
    state.goods.fish = 40;
    const ship = routedShip(state, "birkenholm");
    const s = fleet(state);
    const fresh = sellPrice(state, s, "birkenholm", "fish");
    run(state, 1 + legTicks(s, ship, "birkenholm"));
    const glut = sellPrice(state, s, "birkenholm", "fish");
    expect(glut).toBeLessThan(fresh);
    act(state, "auto:1:off");
    run(state, PRESSURE_DECAY_TICKS * 80);
    expect(s.pressure.birkenholm.fish).toBeUndefined();
  });

  it("changes demand with the island seasons", () => {
    const state = island();
    const s = ensureShipping(state);
    const spring = sellPrice(state, s, "salzwiek", "bread");
    state.tick = 3 * DAYS_PER_SEASON * TICKS_PER_DAY;
    s.fairs.salzwiek = "wood";
    expect(sellPrice(state, s, "salzwiek", "bread")).toBeGreaterThan(spring);
  });

  it("draws seasonal fairs deterministically from the island seed", () => {
    const a = island(21);
    const b = island(21);
    const seen = new Set<string>();
    for (let season = 0; season < 12; season++) {
      a.tick = b.tick = season * DAYS_PER_SEASON * TICKS_PER_DAY;
      updateShipping(a);
      updateShipping(b);
      expect(fleet(a).fairs).toEqual(fleet(b).fairs);
      seen.add(fleet(a).fairs.salzwiek);
      for (const id of PORT_IDS) expect(PORTS[id].fairPool).toContain(fleet(a).fairs[id]);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it("replays identical runs exactly", () => {
    const play = (): string => {
      const state = island(5);
      state.goods.fish = 50;
      state.goods.wood = 80;
      routedShip(state);
      act(state, "build:jolle", "port:2:birkenholm", "export:2:wood", "back:2:apples", "auto:2:on");
      run(state, 6000);
      return JSON.stringify({ shipping: state.shipping, goods: state.goods, gold: state.gold });
    };
    expect(play()).toBe(play());
  });
});

describe("actions", () => {
  it("rejects malformed and impossible ids without changing state", () => {
    const state = island();
    act(state, "build:jolle");
    const snapshot = JSON.stringify(state);
    for (const id of [
      "",
      "build",
      "build:boat",
      "build:jolle:2",
      "focus:1",
      "focus:9",
      "focus:x",
      "upgrade:1:2",
      "port:1:atlantis",
      "port:1:nebelmark",
      "export:1:gold",
      "reserve:1:-5",
      "reserve:1:abc",
      "reserve:1:1000",
      "back:1:ore",
      "auto:1:on",
      "auto:1:maybe",
      "sail:1",
      "recall:1",
      "port:1:salzwiek:x",
      "x".repeat(80),
    ]) {
      expect(shippingAction(state, id), id).toBe(false);
    }
    expect(JSON.stringify(state)).toBe(snapshot);
  });

  it("keeps routes consistent when the destination changes", () => {
    const state = island();
    act(state, "build:jolle", "export:1:fish", "back:1:wool");
    act(state, "port:1:birkenholm");
    expect(fleet(state).ships[0]!.route.back).toBe("gold");
    act(state, "back:1:wood", "export:1:wood");
    expect(fleet(state).ships[0]!.route.back).toBe("gold");
    act(state, "export:1:none");
    expect(fleet(state).ships[0]!.route.export).toBeNull();
    expect(shippingAction(state, "export:1:none")).toBe(false);
  });

  it("switches the focused ship", () => {
    const state = island();
    act(state, "build:jolle", "build:jolle");
    expect(fleet(state).focus).toBe(2);
    act(state, "focus:1");
    expect(fleet(state).focus).toBe(1);
  });
});

describe("normalizeShipping", () => {
  it("rejects non-objects", () => {
    for (const v of [undefined, null, 3, "x", []]) expect(normalizeShipping(v)).toBeUndefined();
  });

  it("round-trips a live state through JSON", () => {
    const state = island();
    state.goods.fish = 40;
    routedShip(state);
    run(state, 200);
    const s = fleet(state);
    expect(normalizeShipping(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it("repairs damaged saves into a playable state", () => {
    const s = normalizeShipping({
      rng: "x",
      nextShipId: 1,
      ships: [
        { id: 4, kind: "jolle", level: 9, status: "outbound", ticks: 999, total: 50, route: { port: "nowhere", export: "gold", reserve: -3, back: "ore", auto: "yes" }, cargo: { fish: 5.7, rocks: 3, wool: -1 } },
        { id: 4, kind: "jolle" },
        { id: 5, kind: "galleon" },
        "junk",
      ],
      ports: { salzwiek: { relation: 9999, visits: -2, rewarded: 9 }, birkenholm: { relation: 20, rewarded: 3 } },
      pressure: { salzwiek: { fish: 1e9, rocks: 4 } },
      fairs: { salzwiek: "ore" },
      focus: 77,
      log: [{ code: "sold", tick: 4, port: "salzwiek", good: "fish", amount: 3 }, { code: "boom" }],
    })!;
    expect(s.ships).toHaveLength(1);
    const ship = s.ships[0]!;
    expect(ship).toMatchObject({ id: 4, level: 3, status: "outbound", ticks: 50, total: 50, voyagePort: "salzwiek", cargo: { fish: 5 } });
    expect(ship.route).toEqual({ port: "salzwiek", export: null, reserve: 0, back: "gold", auto: false });
    expect(s.nextShipId).toBe(5);
    expect(s.ports.salzwiek).toEqual({ relation: 160, visits: 0, rewarded: 3 });
    expect(s.ports.birkenholm.rewarded).toBe(1);
    expect(s.pressure.salzwiek).toEqual({ fish: 500 });
    expect(s.fairs.salzwiek).toBe(PORTS.salzwiek.fairPool[0]);
    expect(s.focus).toBeNull();
    expect(s.log).toHaveLength(1);
    expect(s.fairSeason).toBe(-1);
  });

  it("matches a fresh state for an empty object, apart from the fairs draw", () => {
    const fresh = createShipping({ seed: 1, tick: 0 });
    const blank = normalizeShipping({})!;
    expect(blank.ships).toEqual([]);
    expect(blank.ports).toEqual(fresh.ports);
    expect(Object.keys(blank.pressure)).toEqual(PORT_IDS);
  });
});
