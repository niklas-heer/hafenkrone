import { afterEach, describe, expect, it, vi } from "vitest";
import { activeTown } from "../account/archive.ts";
import { restore, scenarioFile } from "../dev/scenarios.ts";
import { stepSimulation } from "../engine/simulation.ts";
import { StreetRuntime } from "./runtime.ts";
import { planTownSync } from "./planner.ts";
import { clock } from "../engine/traffic.ts";

afterEach(() => vi.unstubAllGlobals());

describe("the street clock", () => {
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
    const next = structuredClone(town);
    runtime.services(next);
    await Promise.resolve();
    expect(cancelled).toHaveBeenCalledOnce();
    expect(runtime.planning).toBe(false);
    expect(runtime.frame(town,0)).toBeNull();
    expect(runtime.frame(next,0)?.carts).toBeUndefined();
    expect(runtime.day?.size).toBe(164);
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
