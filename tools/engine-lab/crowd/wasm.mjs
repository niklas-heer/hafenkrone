// Run from the repository root after the native trace generator.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const dir = ".lab/engine-lab";
const target = dir + "/crowd-target";
const native = JSON.parse(readFileSync(dir + "/crowd-native.json", "utf8"));
const roads = readFileSync(dir + "/roads.txt", "utf8");
const nativeTrace = readFileSync(dir + "/walkers.bin");

execFileSync("cargo", [
  "+1.97.1", "build", "--release", "--lib", "--locked", "--target", "wasm32-unknown-unknown",
  "--manifest-path", "tools/engine-lab/crowd/Cargo.toml", "--target-dir", target,
], { stdio: "inherit" });
execFileSync("wasm-bindgen", [
  "--target", "web", "--out-dir", dir + "/pkg",
  target + "/wasm32-unknown-unknown/release/harbor_crowd.wasm",
], { stdio: "inherit" });
const { initSync, City } = await import("../../../.lab/engine-lab/pkg/harbor_crowd.js");
const module = readFileSync(dir + "/pkg/harbor_crowd_bg.wasm");
const { memory } = initSync({ module });
const start = performance.now();
const city = new City(roads);
const setupMs = performance.now() - start;
const setupBytes = memory.buffer.byteLength;
for (let i = 0; i < 1440; i++) city.tick();
const before = city.arrivals();
const times = new Float64Array(4320);
let peak = 0, movingTicks = 0;
for (let i = 0; i < times.length; i++) {
  const t = performance.now();
  const walking = city.tick();
  times[i] = performance.now() - t;
  peak = Math.max(peak, walking);
  movingTicks += walking;
}
const totals = { roads: city.road_count(), ticks: times.length, arrivals: city.arrivals() - before, peak, movingTicks };
for (const [key, count] of Object.entries(totals)) assert.equal(count, native[key], key);
const trace = city.capture();
city.free();
assert.equal(trace.length, 180 * 1000 * 4);
assert.ok(nativeTrace.equals(Buffer.from(trace.buffer, trace.byteOffset, trace.byteLength)), "native and Wasm traces differ");
const tiles = new Set(roads.trim().split(/\r?\n/).map(line => line.trim().replace(/\s+/g, " ")));
const stride = 1000 * 4;
for (let i = 0; i < trace.length; i += 4) {
  const x = trace[i], z = trace[i + 2];
  assert.ok(tiles.has(Math.floor(x) + " " + Math.floor(z)), "walker left the road");
  if (i < stride) continue;
  const prev = i - stride;
  const step = Math.hypot(x - trace[prev], z - trace[prev + 2]);
  // Fastest commuter covers 5/16 of a tile per 15 frames. Allow Float32 rounding.
  assert.ok(step > 0 && step < 5 / 16 / 15 + 0.0001, "walker stopped or jumped");
}
times.sort();
const report = {
  ...totals, node: process.version, moduleBytes: module.length, setupBytes, setupMs,
  meanMs: times.reduce((a, b) => a + b) / times.length, p95Ms: times[Math.ceil(times.length * 0.95) - 1],
  verifiedPositions: trace.length / 4,
};
console.log(report);
writeFileSync(dir + "/crowd-wasm.json", JSON.stringify(report, null, 2) + "\n");
