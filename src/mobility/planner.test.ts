import { afterEach, describe, expect, it, vi } from "vitest";
import { createInitialState, getKontor, placeBuilding } from "../engine/simulation.ts";
import { getTile, isLandTile } from "../engine/pathfinding.ts";
import { planKey, planTown, planTownSync } from "./planner.ts";
import { runPlan, type PlanInput } from "./runPlan.ts";

afterEach(() => vi.unstubAllGlobals());

function settlement() {
  const town = createInitialState(1492);
  const depot = getKontor(town)!;
  // A settlement with no market and only the four original street tiles.
  for (const tile of town.tiles) if (tile.buildingId === null) tile.terrain = "grass";
  town.gold = 5000;
  town.goods.wood = 100;
  const build = (type: "house" | "woodcutter", x: number) => {
    const result = placeBuilding(town, type, depot.x + x, depot.y - 7);
    if (!result.ok) throw Error(result.reason);
    result.building.buildProgress = 100;
    return result.building;
  };
  const home = build("house", -5);
  home.residents = 8;
  const job = build("woodcutter", -1);
  return { town, home, job, depot };
}

describe("island walking plans", () => {
  it("uses open land to reach work and the trading post without consuming the island RNG", () => {
    const { town, home, job, depot } = settlement();
    const before = town.rngState;
    const day = planTownSync(town);
    expect(day.size).toBe(8);
    expect(day.unserved).toBe(0);
    expect(day.arrivals.flat().sort()).toEqual([0,1,2,3,4,5,6,7]);
    expect(day.routines.slice(0,4)).toEqual(Uint32Array.of(home.id,job.id,depot.id,0));
    expect(planTownSync(town).routines).toEqual(day.routines);
    expect(town.rngState).toBe(before);
    for (const frame of day.frames) {
      for (let i=0; i<frame.length; i+=5) {
        const tile = getTile(town,Math.round(frame[i+1]!),Math.round(frame[i+2]!));
        if (!isLandTile(tile) || tile?.buildingId !== null &&
          !town.buildings.some(b => b.id === tile?.buildingId && b.type === "road")) {
          throw Error("walker crossed water or an occupied tile");
        }
      }
    }
  });

  it("keeps errands after a workplace closes and skips shopping when the depot is closed", () => {
    const { town, home, job, depot } = settlement();
    const key = planKey(town);
    town.goods.fish = 0;
    expect(planKey(town)).toBe(key);
    job.paused = true;
    expect(planKey(town)).not.toBe(key);
    const errands = planTownSync(town);
    expect(errands.routines[1]).toBe(home.id);
    expect(errands.arrivals.flat()).toHaveLength(8);
    expect(Math.max(...errands.counts.working)).toBe(0);
    job.paused = false;
    depot.onFire = true;
    const shifts = planTownSync(town);
    expect(shifts.routines[2]).toBe(home.id);
    expect(shifts.arrivals.flat()).toHaveLength(0);
    expect(Math.max(...shifts.counts.working)).toBeGreaterThan(0);
  });

  it("discards cancelled plans before allocating a worker", async () => {
    const constructed = vi.fn();
    class FakeWorker {
      constructor() { constructed(); }
      postMessage() {}
      terminate() {}
    }
    vi.stubGlobal("Worker", FakeWorker);
    const controller = new AbortController();
    controller.abort();
    await expect(planTown(createInitialState(), controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(constructed).not.toHaveBeenCalled();
  });

  it("skips worker startup on empty islands or when all houses are inactive", async () => {
    const constructed = vi.fn();
    class FakeWorker {
      constructor() { constructed(); }
      postMessage() {}
      terminate() {}
    }
    vi.stubGlobal("Worker", FakeWorker);
    const empty = await planTown(createInitialState(), new AbortController().signal);
    expect(empty.size).toBe(0);
    const { town, home } = settlement();
    home.paused = true;
    const paused = await planTown(town, new AbortController().signal);
    expect(paused.size).toBe(0);
    expect(constructed).not.toHaveBeenCalled();
  });

  it("reuses one warm worker across replans and island switches without leaking state", async () => {
    const created: FakeWorker[] = [];
    const payloads: PlanInput[] = [];
    class FakeWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      onmessageerror: (() => void) | null = null;
      terminated = false;
      constructor() { created.push(this); }
      postMessage(data: PlanInput) {
        payloads.push(data);
        queueMicrotask(() => {
          if (this.terminated) return;
          this.onmessage?.({ data: runPlan(data) } as MessageEvent);
        });
      }
      terminate() { this.terminated = true; }
    }
    vi.stubGlobal("Worker", FakeWorker);

    const { town, home, job } = settlement();
    const first = await planTown(town, new AbortController().signal);
    expect(first.routines).toEqual(planTownSync(town).routines);
    expect(payloads[0]!.streets).toBe("");
    expect(payloads[0]!.surfaces).toBeInstanceOf(Uint16Array);

    // Replan on the same island with unchanged terrain/roads (resident count change).
    home.residents = 5;
    const second = await planTown(town, new AbortController().signal);
    expect(second.size).toBe(5);
    expect(second.routines).toEqual(planTownSync(town).routines);

    // Add a completed road, changing surfaces on the same island.
    const road = placeBuilding(town, "road", job.x - 1, job.y);
    if (!road.ok) throw Error(road.reason);
    road.building.buildProgress = 100;
    const third = await planTown(town, new AbortController().signal);
    expect(third.routines).toEqual(planTownSync(town).routines);

    // Switch to a different island with another seed and layout.
    const other = createInitialState(777);
    const otherDepot = getKontor(other)!;
    for (const tile of other.tiles) if (tile.buildingId === null) tile.terrain = "grass";
    other.gold = 5000;
    other.goods.wood = 100;
    const otherHome = placeBuilding(other, "house", otherDepot.x + 2, otherDepot.y - 6);
    if (!otherHome.ok) throw Error(otherHome.reason);
    otherHome.building.buildProgress = 100;
    otherHome.building.residents = 4;
    const fourth = await planTown(other, new AbortController().signal);
    expect(fourth.size).toBe(4);
    expect(fourth.routines).toEqual(planTownSync(other).routines);

    // All four plans shared a single warm worker.
    expect(created).toHaveLength(1);
    expect(created[0]!.terminated).toBe(false);
  });

  it("terminates busy or errored workers and recovers with a fresh worker", async () => {
    const created: FakeWorker[] = [];
    let mode: "hang" | "error" | "ok" = "hang";
    class FakeWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      onmessageerror: (() => void) | null = null;
      terminated = false;
      constructor() { created.push(this); }
      postMessage(data: PlanInput) {
        if (mode === "hang") return;
        queueMicrotask(() => {
          if (this.terminated) return;
          if (mode === "error") {
            this.onmessage?.({ data: { error: "boom" } } as MessageEvent);
          } else {
            this.onmessage?.({ data: runPlan(data) } as MessageEvent);
          }
        });
      }
      terminate() { this.terminated = true; }
    }
    vi.stubGlobal("Worker", FakeWorker);

    const { town } = settlement();
    const cancelController = new AbortController();
    const aborted = planTown(town, cancelController.signal);
    cancelController.abort();
    await expect(aborted).rejects.toMatchObject({ name: "AbortError" });
    expect(created).toHaveLength(1);
    expect(created[0]!.terminated).toBe(true);

    mode = "error";
    await expect(planTown(town, new AbortController().signal)).rejects.toThrow("boom");
    expect(created).toHaveLength(2);
    expect(created[1]!.terminated).toBe(true);

    mode = "ok";
    const recovered = await planTown(town, new AbortController().signal);
    expect(recovered.routines).toEqual(planTownSync(town).routines);
    expect(created).toHaveLength(3);
    expect(created[2]!.terminated).toBe(false);
  });

  it("keeps raw PlanInput streets strings working directly in runPlan", () => {
    const day = runPlan({
      streets: "4 5\n5 5\n6 5",
      buildings: "1 0 4 3\n2 1 0 7\n3 2 0 11",
      seed: 1492,
      population: 4,
    });
    expect(day.size).toBe(4);
    expect(day.unserved).toBe(0);
  });
});
