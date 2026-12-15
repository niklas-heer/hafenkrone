import { describe, expect, it } from "vitest";
import { TRADER_PRICES } from "./buildings.ts";
import {
  advanceHarborCharter,
  fulfillHarborOrder,
  getHarborStage,
  harborGoals,
  harborOrder,
  HARBOR_REWARDS,
  HARBOR_STAGE_COUNT,
  traderCountdown,
} from "./harbor.ts";
import { getTile } from "./pathfinding.ts";
import { deserializeGameState, serializeGameState } from "./save.ts";
import {
  canPlaceBuilding,
  computeEconomySummary,
  createInitialState,
  extinguishFire,
  getKontor,
  getStorageCapacity,
  placeBuilding,
  stepSimulation,
  woodcutterEfficiency,
} from "./simulation.ts";
import type { BuildingType, GameState, GridPos } from "./types.ts";

function candidateSpots(state: GameState, type: BuildingType): GridPos[] {
  const kontor = getKontor(state)!;
  const spots: GridPos[] = [];
  const seen = new Set<string>();
  for (let radius = 1; radius <= 17; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = kontor.x + dx;
        const y = kontor.y + dy;
        const key = `${x},${y}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (canPlaceBuilding(state, type, x, y).ok) spots.push({ x, y });
      }
    }
  }
  return spots;
}

function place(state: GameState, type: BuildingType, pick?: (spots: GridPos[]) => GridPos): void {
  const spots = candidateSpots(state, type);
  expect(spots.length, `no spot for ${type}`).toBeGreaterThan(0);
  const spot = pick ? pick(spots) : spots[0]!;
  const res = placeBuilding(state, type, spot.x, spot.y);
  expect(res.ok, `placing ${type}`).toBe(true);
}

function has(state: GameState, type: BuildingType): boolean {
  return state.buildings.some((b) => b.type === type);
}

/** A calm, scripted player who starts with the normal resources. */
function playerTurn(state: GameState): void {
  for (const b of state.buildings) {
    if (b.onFire) extinguishFire(state, b.id);
  }
  if (state.trader.phase === "docked") fulfillHarborOrder(state);
  const stage = getHarborStage(state);
  if (stage >= 2 && !has(state, "sheep_farm")) place(state, "sheep_farm");
  if (stage >= 2 && !has(state, "weaver")) place(state, "weaver");
  if (stage >= 3 && !has(state, "chapel")) place(state, "chapel");
}

function startCity(seed = 1492): GameState {
  const state = createInitialState(seed);
  place(state, "woodcutter", (spots) =>
    spots.reduce((best, s) =>
      woodcutterEfficiency(state, s.x, s.y) > woodcutterEfficiency(state, best.x, best.y) ? s : best,
    ),
  );
  place(state, "fishery");
  place(state, "house");
  place(state, "house");
  return state;
}

describe("harbor charter", () => {
  it("reports five goals with rewards and starts at stage 0", () => {
    const state = createInitialState(1492);
    const goals = harborGoals(state);
    expect(goals).toHaveLength(5);
    expect(goals.map((g) => g.target)).toEqual([2, 12, 3, 1, 1]);
    expect(goals.every((g) => g.current === 0)).toBe(true);
    expect(goals[0]!.reward).toEqual(HARBOR_REWARDS[0]);
    expect(state.stats.harborStage).toBe(0);
  });

  it("plays from normal starting resources through the lighthouse, deterministically across a reload", () => {
    const state = startCity();
    const stageTicks: number[] = [];
    let reloaded: GameState | null = null;
    let firstOrderGold = 0;

    for (let i = 0; i < 6000 && getHarborStage(state) < 5; i++) {
      const before = getHarborStage(state);
      playerTurn(state);
      stepSimulation(state);
      if (reloaded) {
        playerTurn(reloaded);
        stepSimulation(reloaded);
      }
      const after = getHarborStage(state);
      for (let s = before; s < after; s++) stageTicks.push(state.tick);
      if (state.trader.order?.fulfilled && firstOrderGold === 0) firstOrderGold = state.trader.order.gold;
      // A trader with a matching surplus can now arrive before tick 700.
      if (!reloaded && after >= 2 && after < HARBOR_STAGE_COUNT) {
        reloaded = deserializeGameState(serializeGameState(state));
        expect(reloaded).not.toBeNull();
      }
    }

    expect(getHarborStage(state), `stages reached at ticks ${stageTicks.join(",")}`).toBe(5);
    expect(stageTicks).toHaveLength(5);
    expect(firstOrderGold).toBeGreaterThan(0);
    expect(state.notices.filter((n) => n.code.startsWith("harbor_")).length).toBeGreaterThan(0);
    expect(harborGoals(state).every((g) => g.current === g.target)).toBe(true);
    expect(computeEconomySummary(state).populationByTier[3]).toBeGreaterThan(0);
    // A calm player is never broke on the way to the lighthouse.
    expect(state.gold).toBeGreaterThan(200);

    expect(reloaded).not.toBeNull();
    expect(serializeGameState(reloaded!)).toBe(serializeGameState(state));
  });

  it("announces only supplies that fit in the warehouse", () => {
    const state = startCity();
    for (const b of state.buildings) b.buildProgress = 100;
    const capacity = getStorageCapacity(state);
    state.goods.wood = capacity;
    state.goods.tools = capacity - 1;
    advanceHarborCharter(state);
    expect(state.goods.wood).toBe(capacity);
    expect(state.goods.tools).toBe(capacity);
    expect(state.notices[0]?.params).toEqual({ gold: 150, wood: 0, tools: 1 });
  });

  it("pays each reward exactly once and keeps completed goals done", () => {
    const state = startCity();
    for (let i = 0; i < 400 && getHarborStage(state) < 1; i++) stepSimulation(state);
    expect(getHarborStage(state)).toBeGreaterThanOrEqual(1);
    expect(state.notices.some((n) => n.code === "harbor_1")).toBe(true);

    // Losing the fishery afterwards does not undo step 1 or pay it again.
    const fishery = state.buildings.find((b) => b.type === "fishery")!;
    fishery.paused = true;
    const goldBefore = state.gold;
    const stageBefore = getHarborStage(state);
    stepSimulation(state);
    expect(harborGoals(state)[0]!.current).toBe(2);
    expect(getHarborStage(state)).toBeGreaterThanOrEqual(stageBefore);
    expect(state.notices.filter((n) => n.code === "harbor_1")).toHaveLength(1);
    expect(state.gold).toBeLessThan(goldBefore + HARBOR_REWARDS[0]!.gold);
  });

  it("offers one order per docked visit and charges only on explicit fulfilment", () => {
    const state = createInitialState(1492);
    expect(fulfillHarborOrder(state)).toBe(false);
    const preview = harborOrder(state);
    expect(preview.fulfilled).toBe(false);
    expect(traderCountdown(state)).toBeGreaterThan(0);

    while (state.trader.phase !== "docked") stepSimulation(state);
    const order = harborOrder(state);
    expect(order).toEqual(preview);
    expect(traderCountdown(state)).toBe(35);

    const goodsBefore = state.goods[order.good];
    stepSimulation(state);
    expect(state.goods[order.good]).toBeGreaterThanOrEqual(goodsBefore - 1); // only normal upkeep

    state.goods[order.good] = order.amount;
    const goldBefore = state.gold;
    expect(fulfillHarborOrder(state)).toBe(true);
    expect(state.goods[order.good]).toBe(0);
    expect(state.gold).toBe(goldBefore + order.gold);
    expect(harborOrder(state).fulfilled).toBe(true);
    expect(fulfillHarborOrder(state)).toBe(false);
    expect(state.stats.contractsCompleted).toBe(1);

    // A contract before step 5 is remembered and counts once step 4 is done.
    expect(harborGoals(state)[4]!.current).toBe(1);

    while (state.trader.phase === "docked") stepSimulation(state);
    expect(state.trader.order).toBeUndefined();
    while (state.trader.phase !== "docked") stepSimulation(state);
    expect(harborOrder(state).fulfilled).toBe(false);
    expect(state.trader.visits).toBe(2);
  });

  it("orders pay better than selling the same goods to the merchant", () => {
    const state = createInitialState(1492);
    while (state.trader.phase !== "docked") stepSimulation(state);
    const order = harborOrder(state);
    const sellValue = TRADER_PRICES[order.good].sell * order.amount;
    expect(order.gold).toBeGreaterThan(sellValue);
  });
});

describe("woodcutter efficiency", () => {
  it("matches between placement preview and the finished building", () => {
    const state = createInitialState(1492);
    const spots = candidateSpots(state, "woodcutter");
    const forestSpot = spots.find((s) =>
      [0, 1].some((dx) => [0, 1].some((dy) => getTile(state, s.x + dx, s.y + dy)?.terrain === "forest")),
    );
    expect(forestSpot).toBeDefined();
    const preview = woodcutterEfficiency(state, forestSpot!.x, forestSpot!.y);
    expect(preview).toBeGreaterThanOrEqual(0.25);
    expect(preview).toBeLessThanOrEqual(1);

    const res = placeBuilding(state, "woodcutter", forestSpot!.x, forestSpot!.y);
    expect(res.ok).toBe(true);
    expect(woodcutterEfficiency(state, forestSpot!.x, forestSpot!.y)).toBe(preview);
    for (let i = 0; i < 40; i++) stepSimulation(state);
    if (res.ok) expect(res.building.efficiency === 0 || res.building.efficiency === preview).toBe(true);
  });
});

describe("carrier dispatch", () => {
  it("keeps collecting from reachable producers when one producer is walled in", () => {
    const state = createInitialState(1492);
    const kontor = getKontor(state)!;
    place(state, "fishery");
    const fishery = state.buildings.find((b) => b.type === "fishery")!;
    // A woodcutter well away from the harbour, then walled in by water on every side.
    place(state, "woodcutter", (spots) =>
      spots.find((s) => Math.hypot(s.x - fishery.x, s.y - fishery.y) > 9 && Math.hypot(s.x - kontor.x, s.y - kontor.y) > 9)!,
    );
    const walled = state.buildings.find((b) => b.type === "woodcutter")!;
    for (let dy = -1; dy <= 2; dy++) {
      for (let dx = -1; dx <= 2; dx++) {
        if (dx >= 0 && dx <= 1 && dy >= 0 && dy <= 1) continue;
        const t = getTile(state, walled.x + dx, walled.y + dy);
        if (t && t.buildingId === null) t.terrain = "deep_water";
      }
    }
    walled.buildProgress = 100;
    walled.outputBuffer = 4;
    fishery.buildProgress = 100;
    fishery.outputBuffer = 1;
    const fishBefore = state.goods.fish;
    for (let i = 0; i < 160; i++) stepSimulation(state);
    // Without houses nothing eats fish, so any gain came from collecting the fishery.
    expect(state.goods.fish).toBeGreaterThan(fishBefore);
    expect(state.notices.some((n) => n.code === "unreachable")).toBe(true);
    expect(state.carts.every((c) => c.targetBuildingId !== walled.id)).toBe(true);
  });
});

describe("save hardening", () => {
  it("accepts older v3 saves without harbor fields and awards earned steps", () => {
    const state = startCity();
    for (let i = 0; i < 300; i++) stepSimulation(state);
    const old = JSON.parse(serializeGameState(state));
    delete old.stats.harborStage;
    delete old.stats.contractsCompleted;
    delete old.trader.visits;
    delete old.trader.order;
    const loaded = deserializeGameState(JSON.stringify(old));
    expect(loaded).not.toBeNull();
    expect(getHarborStage(loaded!)).toBe(0);
    stepSimulation(loaded!);
    expect(getHarborStage(loaded!)).toBeGreaterThanOrEqual(1);
    expect(harborOrder(loaded!).amount).toBeGreaterThan(0);
    expect(traderCountdown(loaded!)).toBeGreaterThanOrEqual(0);
  });

  it("rejects or repairs malformed imports without crashing the simulation", () => {
    expect(deserializeGameState("not json")).toBeNull();
    expect(deserializeGameState("null")).toBeNull();
    expect(deserializeGameState("{}")).toBeNull();
    expect(deserializeGameState(JSON.stringify({ version: 2 }))).toBeNull();

    const base = JSON.parse(serializeGameState(startCity()));
    expect(deserializeGameState(JSON.stringify({ ...base, mapWidth: 1e6 }))).toBeNull();
    expect(deserializeGameState(JSON.stringify({ ...base, tiles: base.tiles.slice(1) }))).toBeNull();
    expect(
      deserializeGameState(
        JSON.stringify({ ...base, buildings: base.buildings.filter((b: { type: string }) => b.type !== "kontor") }),
      ),
    ).toBeNull();

    const broken = JSON.parse(JSON.stringify(base));
    broken.gold = 50;
    broken.goods.fish = "lots";
    broken.goods.cloth = -4;
    broken.speed = 9;
    broken.taxLevel = "robbery";
    broken.trader = { phase: "sinking" };
    broken.stats = null;
    broken.notices = [{ nonsense: true }, null];
    broken.buildings.push({ id: 999, type: "castle", x: 1, y: 1 });
    broken.buildings.push({ ...broken.buildings[0], id: 1000 }); // overlaps the Kontor
    broken.buildings.push({ id: 1001, type: "house", x: -5, y: 3 });
    broken.carts.push({ id: 5, role: "collect", path: [{ x: 9999, y: 0 }] });
    broken.tiles[0].buildingId = 4242;

    const repaired = deserializeGameState(JSON.stringify(broken));
    expect(repaired).not.toBeNull();
    const s = repaired!;
    expect(s.goods.fish).toBe(0);
    expect(s.goods.cloth).toBe(0);
    expect(s.speed).toBe(1);
    expect(s.taxLevel).toBe("normal");
    expect(s.trader.phase).toBe("away");
    expect(s.notices).toEqual([]);
    expect(s.buildings.length).toBe(base.buildings.length);
    expect(s.carts.every((c) => c.id !== 5)).toBe(true);
    expect(s.tiles[0]!.buildingId).toBeNull();
    expect(s.nextBuildingId).toBeGreaterThan(Math.max(...s.buildings.map((b) => b.id)));
    for (let i = 0; i < 400; i++) stepSimulation(s);
    expect(Number.isFinite(s.gold)).toBe(true);
    expect(harborGoals(s)).toHaveLength(5);
  });
});
