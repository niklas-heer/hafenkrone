import { afterEach, describe, expect, it, vi } from "vitest";
import { activeTown } from "../account/archive.ts";
import { restore, scenarioFile } from "../dev/scenarios.ts";
import { computeEconomySummary, stepSimulation } from "../engine/simulation.ts";
import { StreetRuntime } from "./runtime.ts";
import { planTownSync } from "./planner.ts";
import { clock } from "../engine/traffic.ts";

afterEach(() => vi.unstubAllGlobals());

describe("the street clock", () => {
  it("finishes the current walk and cart trip before adopting a new plan", async () => {
    const town = activeTown(restore(scenarioFile("town")).archive);
    const runtime = new StreetRuntime(vi.fn());
    stepSimulation(town, runtime.services(town));
    const release = vi.spyOn(runtime.economy!.traffic, "dispose");
    const day = runtime.day;
    const motion = runtime.frame(town, .25)!;
    town.buildings.find(b => b.type === "house" && b.residents > 0)!.residents--;
    const replacement = planTownSync(town);
    let deliver!: () => void;
    vi.stubGlobal("Worker", class {
      onmessage!: (event: {data: typeof replacement}) => void;
      postMessage() { deliver = () => this.onmessage({data: replacement}); }
      terminate() {}
    });

    runtime.prepare(town, false, false);
    expect(runtime.planning).toBe(true);
    expect(() => runtime.beginStep()).toThrow(/planning routes/);
    deliver();
    await vi.waitFor(() => expect(runtime.planning).toBe(false));
    const later = runtime.frame(town, .75)!;
    expect(release).not.toHaveBeenCalled();
    expect(runtime.day).toBe(day);
    expect(later.carts).toBe(motion.carts);
    expect(later.slot).toBe(motion.slot! + 1);
    expect(later.cartFraction).toBe(.75);

    const reference = structuredClone(town);
    stepSimulation(reference, new StreetRuntime(vi.fn()).services(reference));
    stepSimulation(town, runtime.beginStep());
    expect(release).toHaveBeenCalledTimes(1);
    expect(runtime.day).toBe(replacement);
    expect(town.mobility).toEqual(reference.mobility);
    expect(town.goods).toEqual(reference.goods);
  });

  it("cancels the departed island's worker and isolates the next save", async () => {
    const cancelled = vi.fn();
    class Worker {
      postMessage() {}
      terminate = cancelled;
    }
    vi.stubGlobal("Worker",Worker);
    const runtime = new StreetRuntime(vi.fn());
    const town = activeTown(restore(scenarioFile("town")).archive);
    runtime.prepare(town);
    expect(runtime.planning).toBe(true);
    const next = activeTown(restore(scenarioFile("lighthouse")).archive);
    const residents = computeEconomySummary(next).totalPopulation;
    expect(residents).toBeGreaterThan(0);
    expect(residents).toBeLessThan(computeEconomySummary(town).totalPopulation);
    runtime.services(next);
    await Promise.resolve();
    expect(cancelled).toHaveBeenCalledOnce();
    expect(runtime.planning).toBe(false);
    expect(runtime.frame(town,0)).toBeNull();
    expect(runtime.frame(next,0)?.carts).toBeUndefined();
    expect(runtime.day?.size).toBe(residents);
    expect(town.mobility).toBeUndefined();
  });

  it("falls back to the same Wasm plan when workers are unavailable", async () => {
    vi.stubGlobal("Worker", undefined);
    const s = activeTown(restore(scenarioFile("town")).archive);
    const runtime = new StreetRuntime(vi.fn());
    runtime.prepare(s);
    await vi.waitFor(()=>expect(runtime.planning).toBe(false));
    expect(runtime.day?.routines).toEqual(planTownSync(s).routines);
    stepSimulation(s, runtime.services(s));
    const a = runtime.frame(s,.25)!;
    const b = runtime.frame(s,.75)!;
    expect(a.slot).toBe(clock(s.tick-1));
    expect(b.slot).toBe(a.slot!+1);
    expect(a.fraction).toEqual(b.fraction);
    expect(b.cartFraction).toBe(.75);
    expect(b.carts).toBe(runtime.economy!.traffic.moving);
  });
});
