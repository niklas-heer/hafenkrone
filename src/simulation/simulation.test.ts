import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activeTown } from "../account/archive.ts";
import { restore, scenarioFile } from "../dev/scenarios.ts";
import {
  getSimulationBackend,
  getSimulationBackendError,
  registerSimulationBackend,
} from "../engine/backend.ts";
import { FreightNetwork } from "../engine/freight.ts";
import { Mobility } from "../engine/mobility.ts";
import { findBuildingPath, findTilePath, getBuildingAccessTiles } from "../engine/pathfinding.ts";
import { buildRoad, planRoad } from "../engine/roads.ts";
import { deserializeGameState, serializeGameState } from "../engine/save.ts";
import {
  computeEconomySummary,
  createInitialState,
  getBuildingAt,
  getKontor,
  placeBuilding,
  prosperityDetail,
  setTaxLevel,
  stepSimulation,
} from "../engine/simulation.ts";
import type { GameState } from "../engine/types.ts";
import { planKey, planTownSync } from "../mobility/planner.ts";
import {
  getSimulationStatus,
  initSimulation,
  initSimulationSync,
  resetSimulationBackend,
  setSimulationBackendMode,
} from "./init.ts";
import { createWasmSimulationBackendSync } from "./wasmBackend.ts";

function cloneState(state: GameState): GameState {
  const restored = deserializeGameState(serializeGameState(state));
  if (!restored) throw new Error("Failed to clone GameState");
  return restored;
}

beforeEach(() => {
  expect(initSimulationSync().backend).toBe("rust");
});

afterEach(() => {
  setSimulationBackendMode("auto");
  resetSimulationBackend();
});

describe("Rust/Wasm simulation backend", () => {
  it("initializes asynchronously via initSimulation() and reports rust backend", async () => {
    resetSimulationBackend();
    setSimulationBackendMode("auto");
    const status = await initSimulation();
    expect(status.backend).toBe("rust");
    expect(status.mode).toBe("auto");
    expect(status.error).toBeUndefined();
    expect(getSimulationStatus().backend).toBe("rust");
  });

  it("falls back safely to TypeScript when Wasm initialization fails", async () => {
    resetSimulationBackend();
    const result = await initSimulation(async () => {
      throw new Error("Simulated WebAssembly unavailable");
    });
    expect(result.backend).toBe("ts");
    const state = createInitialState(1492);
    expect(getSimulationBackend()).toBeNull();
    expect(getSimulationBackendError()).toContain("Simulated WebAssembly unavailable");
    // Full simulation step, pathfinding, and economy continue cleanly on TS fallback.
    stepSimulation(state);
    expect(state.tick).toBe(1);
    expect(computeEconomySummary(state).storageCapacity).toBeGreaterThan(0);

    // Explicitly re-registering Wasm restores Rust execution.
    registerSimulationBackend(createWasmSimulationBackendSync(), null);
    expect(getSimulationBackend()?.name).toBe("rust");
  });

  it("matches TypeScript reference bit-for-bit on weighted pathfinding and freight detours", () => {
    const state = activeTown(restore(scenarioFile("town")).archive);
    const kontor = getKontor(state)!;
    const targets = state.buildings.filter((b) => b.type === "house" || b.type === "woodcutter").slice(0, 12);
    expect(targets.length).toBeGreaterThan(3);

    for (const target of targets) {
      setSimulationBackendMode("ts");
      const tsPath = findBuildingPath(state, kontor, target);
      setSimulationBackendMode("rust");
      const rustPath = findBuildingPath(state, kontor, target);
      expect(rustPath).toEqual(tsPath);

      if (tsPath && tsPath.length >= 3) {
        const starts = getBuildingAccessTiles(state, kontor);
        const goals = getBuildingAccessTiles(state, target);
        const penalties = new Uint8Array(state.mapWidth * state.mapHeight);
        const mid = tsPath[Math.floor(tsPath.length / 2)]!;
        penalties[mid.y * state.mapWidth + mid.x] = 24;

        setSimulationBackendMode("ts");
        const tsPen = findTilePath(state, starts, goals, 72, penalties);
        setSimulationBackendMode("rust");
        const rustPen = findTilePath(state, starts, goals, 72, penalties);
        expect(rustPen).toEqual(tsPen);

        const cart = {
          id: 999,
          role: "supply" as const,
          homeBuildingId: kontor.id,
          targetBuildingId: target.id,
          good: "wood" as const,
          amount: 2,
          state: "to_target" as const,
          path: tsPath,
          pathIndex: 0,
          stepProgress: 0,
          x: tsPath[0]!.x,
          y: tsPath[0]!.y,
        };
        const blocked = tsPath[1]!.y * state.mapWidth + tsPath[1]!.x;
        setSimulationBackendMode("ts");
        const tsDetour = new FreightNetwork(state).detour(cart, blocked);
        setSimulationBackendMode("rust");
        const rustDetour = new FreightNetwork(state).detour(cart, blocked);
        expect(rustDetour).toEqual(tsDetour);
      }
    }
  });

  it("matches TypeScript reference bit-for-bit on economy summary and prosperity across modes and tax levels", () => {
    const base = activeTown(restore(scenarioFile("district")).archive);
    for (const mode of [undefined, "cozy", "classic", "challenge"] as const) {
      for (const tax of ["low", "normal", "high"] as const) {
        for (const bread of [0, 12]) {
          for (const cider of [0, 8]) {
            const s = cloneState(base);
            s.mode = mode;
            setTaxLevel(s, tax);
            s.goods.bread = bread;
            s.goods.cider = cider;
            s.discoveries = tax === "high" ? ["depots", "markets"] : [];

            setSimulationBackendMode("ts");
            const tsEcon = computeEconomySummary(s);
            const tsProsperity = prosperityDetail(s);

            setSimulationBackendMode("rust");
            const rustEcon = computeEconomySummary(s);
            const rustProsperity = prosperityDetail(s);

            expect(rustEcon).toEqual(tsEcon);
            expect(rustProsperity).toEqual(tsProsperity);
          }
        }
      }
    }
  });

  it("preserves exact simulation determinism on town scenario with active Mobility traffic and detours", () => {
    const base = activeTown(restore(scenarioFile("town")).archive);
    const day = planTownSync(base);

    const rustState = cloneState(base);
    const tsState = cloneState(base);

    const rustMob = new Mobility(rustState);
    rustMob.plan(day);
    const tsMob = new Mobility(tsState);
    tsMob.plan(day);

    for (let i = 0; i < 80; i++) {
      setSimulationBackendMode("rust");
      stepSimulation(rustState, rustMob);

      setSimulationBackendMode("ts");
      stepSimulation(tsState, tsMob);

      expect(rustMob.traffic.moving).toEqual(tsMob.traffic.moving);
      expect(rustMob.traffic.waiting).toBe(tsMob.traffic.waiting);
      expect(rustMob.traffic.detours).toBe(tsMob.traffic.detours);
    }

    expect(serializeGameState(rustState)).toBe(serializeGameState(tsState));
    expect(rustMob.detours).toBe(tsMob.detours);
  });

  it("projects carts at paved speed after a street upgrade in the middle of a plan", () => {
    const base = activeTown(restore(scenarioFile("town")).archive);
    const day = planTownSync(base);
    const rustState = cloneState(base);
    const tsState = cloneState(base);
    const rustMob = new Mobility(rustState);
    rustMob.plan(day);
    const tsMob = new Mobility(tsState);
    tsMob.plan(day);
    const sessions = vi.spyOn(getSimulationBackend()!, "createTrafficSession");

    const step = () => {
      setSimulationBackendMode("rust");
      stepSimulation(rustState, rustMob);
      setSimulationBackendMode("ts");
      stepSimulation(tsState, tsMob);
      expect(rustMob.traffic.moving).toEqual(tsMob.traffic.moving);
      expect(rustMob.traffic.pauses).toEqual(tsMob.traffic.pauses);
      // The renderer draws the projection, so it must end where the cart does.
      for (const motion of rustMob.traffic.moving) {
        if (motion.arrived) continue; // Arrival turns the cart around.
        const cart = rustState.carts.find((c) => c.id === motion.id)!;
        expect([motion.id, motion.nx, motion.nz]).toEqual([cart.id, cart.x, cart.y]);
      }
    };
    const dirtAhead = (state: GameState) =>
      state.carts.flatMap((c) =>
        c.pathIndex > 0 || c.stepProgress > 0
          ? c.path.slice(c.pathIndex + 1).filter((p) => {
              const road = getBuildingAt(state, p.x, p.y);
              return road?.type === "road" && road.roadKind !== "stone";
            })
          : [],
      );

    try {
      // Edit while reservations are booked, so the new session must keep them.
      let ticks = 0;
      do step();
      while (++ticks < 200 && !(rustMob.traffic.pauses.size && dirtAhead(rustState).length));
      expect(rustMob.traffic.pauses.size).toBeGreaterThan(0);
      expect(sessions).toHaveBeenCalledTimes(1);

      const booked = new Map(rustMob.traffic.pauses);
      const key = planKey(rustState);
      const tiles = dirtAhead(rustState);
      expect(tiles.length).toBeGreaterThan(0);
      for (const state of [rustState, tsState]) {
        state.gold = 100_000;
        for (const p of tiles) {
          const plan = planRoad(state, p, null, "stone");
          if (plan.upgrades?.length) expect(buildRoad(state, plan)).toBe(true);
        }
      }
      expect(dirtAhead(rustState)).toEqual([]);
      expect(planKey(rustState)).toBe(key); // The walkers' plan stays installed.

      for (let i = 0; i < 40; i++) step();
      // One replacement for the whole edit, then no further rebuilds.
      expect(sessions).toHaveBeenCalledTimes(2);
      expect(sessions.mock.calls[1]![2]).toEqual(booked);
      expect(serializeGameState(rustState)).toBe(serializeGameState(tsState));
    } finally {
      sessions.mockRestore();
    }
  });

  it("preserves exact determinism on the 10k-resident district scenario across Rust and TS", () => {
    const base = activeTown(restore(scenarioFile("district")).archive);
    const day = planTownSync(base);

    const rustState = cloneState(base);
    const tsState = cloneState(base);

    const rustMob = new Mobility(rustState);
    rustMob.plan(day);
    const tsMob = new Mobility(tsState);
    tsMob.plan(day);

    for (let i = 0; i < 40; i++) {
      setSimulationBackendMode("rust");
      stepSimulation(rustState, rustMob);

      setSimulationBackendMode("ts");
      stepSimulation(tsState, tsMob);

      expect(rustMob.traffic.waiting).toBe(tsMob.traffic.waiting);
      expect(rustMob.traffic.detours).toBe(tsMob.traffic.detours);
      expect(rustMob.traffic.moving).toEqual(tsMob.traffic.moving);
    }

    expect(serializeGameState(rustState)).toBe(serializeGameState(tsState));
  });

  it("keeps exact cross-backend save/load parity (Rust -> save -> TS and TS -> save -> Rust)", () => {
    const base = activeTown(restore(scenarioFile("town")).archive);
    const day = planTownSync(base);

    // Run 30 ticks in Rust, serialize, reload, then continue 40 ticks in both Rust and TS.
    const rustLead = cloneState(base);
    const rustLeadMob = new Mobility(rustLead);
    rustLeadMob.plan(day);
    setSimulationBackendMode("rust");
    for (let i = 0; i < 30; i++) stepSimulation(rustLead, rustLeadMob);

    const savedFromRust = serializeGameState(rustLead);
    const resumedInTs = deserializeGameState(savedFromRust)!;
    const resumedInRust = deserializeGameState(savedFromRust)!;
    const resumedTsMob = new Mobility(resumedInTs);
    resumedTsMob.plan(day);
    const resumedRustMob = new Mobility(resumedInRust);
    resumedRustMob.plan(day);

    for (let i = 0; i < 40; i++) {
      setSimulationBackendMode("ts");
      stepSimulation(resumedInTs, resumedTsMob);
      setSimulationBackendMode("rust");
      stepSimulation(resumedInRust, resumedRustMob);
      stepSimulation(rustLead, rustLeadMob);
    }

    expect(serializeGameState(resumedInTs)).toBe(serializeGameState(rustLead));
    expect(serializeGameState(resumedInRust)).toBe(serializeGameState(rustLead));

    // Symmetric check: run 30 ticks in TS, serialize, reload, continue 40 ticks in Rust.
    const tsLead = cloneState(base);
    const tsLeadMob = new Mobility(tsLead);
    tsLeadMob.plan(day);
    setSimulationBackendMode("ts");
    for (let i = 0; i < 30; i++) stepSimulation(tsLead, tsLeadMob);

    const savedFromTs = serializeGameState(tsLead);
    const crossRust = deserializeGameState(savedFromTs)!;
    const crossRustMob = new Mobility(crossRust);
    crossRustMob.plan(day);

    for (let i = 0; i < 40; i++) {
      setSimulationBackendMode("ts");
      stepSimulation(tsLead, tsLeadMob);
      setSimulationBackendMode("rust");
      stepSimulation(crossRust, crossRustMob);
    }

    expect(serializeGameState(crossRust)).toBe(serializeGameState(tsLead));
    expect(serializeGameState(crossRust)).toBe(serializeGameState(rustLead));
  });

  it("matches TypeScript reference on fresh island founding and building placement", () => {
    const setup = () => {
      const s = createInitialState(777);
      const kontor = getKontor(s)!;
      for (let r = 1; r <= 12; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const placed = placeBuilding(s, "house", kontor.x + dx, kontor.y + dy);
            if (placed.ok) return s;
          }
        }
      }
      return s;
    };

    setSimulationBackendMode("rust");
    const rustState = setup();
    for (let i = 0; i < 120; i++) stepSimulation(rustState);

    setSimulationBackendMode("ts");
    const tsState = setup();
    for (let i = 0; i < 120; i++) stepSimulation(tsState);

    expect(serializeGameState(rustState)).toBe(serializeGameState(tsState));
  });
});
