// Paired parity and performance benchmark comparing the Rust/Wasm simulation
// backend against the pure TypeScript reference implementation.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { activeTown } from "../../../src/account/archive.ts";
import { restore, scenarioFile } from "../../../src/dev/scenarios.ts";
import { Mobility } from "../../../src/engine/mobility.ts";
import { findBuildingPath } from "../../../src/engine/pathfinding.ts";
import { deserializeGameState, serializeGameState } from "../../../src/engine/save.ts";
import { computeEconomySummary, stepSimulation } from "../../../src/engine/simulation.ts";
import { planTownSync } from "../../../src/mobility/planner.ts";
import { initSimulation, setSimulationBackendMode } from "../../../src/simulation/init.ts";

function clone(state) {
  return deserializeGameState(serializeGameState(state));
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function measureScenario(name, ticks, rounds = 3) {
  const base = activeTown(restore(scenarioFile(name)).archive);
  const day = planTownSync(base);

  const samples = { ts: [], rust: [] };
  const snapshots = {};

  // Warm up both backends before timed interleaved rounds.
  for (const mode of ["ts", "rust"]) {
    setSimulationBackendMode(mode);
    const warm = clone(base);
    const warmMob = new Mobility(warm);
    warmMob.plan(day);
    for (let i = 0; i < 20; i++) stepSimulation(warm, warmMob);
  }

  for (let round = 0; round < rounds; round++) {
    for (const mode of ["ts", "rust"]) {
      setSimulationBackendMode(mode);
      const state = clone(base);
      const mob = new Mobility(state);
      mob.plan(day);

      let routeMs = 0;
      const origRoute = mob.routeCarts.bind(mob);
      mob.routeCarts = (carts, adv, speed) => {
        const t = performance.now();
        const out = origRoute(carts, adv, speed);
        routeMs += performance.now() - t;
        return out;
      };

      const t0 = performance.now();
      for (let i = 0; i < ticks; i++) stepSimulation(state, mob);
      const totalMs = performance.now() - t0;

      // Isolated pathfinding benchmark (cold path queries between hubs and producers).
      const hubs = state.buildings.filter((b) => b.type === "market" || b.type === "kontor").slice(0, 10);
      const makers = state.buildings
        .filter((b) => b.type === "bakery" || b.type === "windmill" || b.type === "grain_farm" || b.type === "woodcutter")
        .slice(0, 20);
      const tPath = performance.now();
      let pathCount = 0;
      const paths = [];
      for (const h of hubs) {
        for (const m of makers) {
          paths.push(findBuildingPath(state, h, m));
          pathCount++;
        }
      }
      const pathMs = performance.now() - tPath;

      // Isolated economy summary benchmark.
      const tEcon = performance.now();
      let econ;
      for (let i = 0; i < 200; i++) econ = computeEconomySummary(state);
      const econMs = performance.now() - tEcon;

      samples[mode].push({
        totalMs,
        routeMs,
        pathCount,
        pathMs,
        econMs,
        carts: state.carts.length,
        detours: mob.detours,
      });

      if (round === 0) {
        snapshots[mode] = {
          save: serializeGameState(state),
          paths: JSON.stringify(paths),
          econ: JSON.stringify(econ),
        };
      }
    }
  }

  assert.equal(snapshots.rust.save, snapshots.ts.save, `${name}: final GameState diverged`);
  assert.equal(snapshots.rust.paths, snapshots.ts.paths, `${name}: pathfinding diverged`);
  assert.equal(snapshots.rust.econ, snapshots.ts.econ, `${name}: economy summary diverged`);

  const summarize = (list) => {
    const totalMs = median(list.map((s) => s.totalMs));
    const routeMs = median(list.map((s) => s.routeMs));
    const pathMs = median(list.map((s) => s.pathMs));
    const econMs = median(list.map((s) => s.econMs));
    return {
      totalMs: +totalMs.toFixed(2),
      perTickMs: +(totalMs / ticks).toFixed(3),
      routeMs: +routeMs.toFixed(2),
      routePerTickMs: +(routeMs / ticks).toFixed(3),
      pathQueries: list[0].pathCount,
      pathMs: +pathMs.toFixed(2),
      econ200Ms: +econMs.toFixed(2),
      carts: list[0].carts,
      detours: list[0].detours,
    };
  };

  const results = { ts: summarize(samples.ts), rust: summarize(samples.rust) };
  const speedup = {
    total: +(results.ts.totalMs / results.rust.totalMs).toFixed(2),
    trafficRoute: +(results.ts.routeMs / results.rust.routeMs).toFixed(2),
    pathfinding: +(results.ts.pathMs / results.rust.pathMs).toFixed(2),
    economy: +(results.ts.econ200Ms / results.rust.econ200Ms).toFixed(2),
  };

  return { scenario: name, ticks, rounds, parity: "exact", ...results, speedup };
}

const init = await initSimulation();
assert.equal(init.backend, "rust", "Expected Rust backend to initialize");

const report = {
  node: process.version,
  scenarios: [measureScenario("town", 120), measureScenario("district", 120)],
};

mkdirSync(".lab/simulation", { recursive: true });
writeFileSync(".lab/simulation/bench.json", JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
