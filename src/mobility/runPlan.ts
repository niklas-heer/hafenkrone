import { TICKS_PER_DAY } from "../engine/calendar.ts";
import { nextRandom } from "../engine/rng.ts";
import { District, initSync } from "./generated/district.js";
import { bytes } from "./generated/bytes.ts";
import type { Day } from "./types.ts";

export interface PlanInput {
  streets: string;
  buildings: string;
  seed: number;
  population: number;
  surfaces?: Uint16Array;
  streetCount?: number;
}

const slots = TICKS_PER_DAY * 2;
const indoors = new Float32Array(0);
let loaded = false;
let cachedSurfaces: Uint16Array | null = null;
let cachedStreetCount = -1;
let cachedStreets = "";

function decodeBase64(encoded: string): Uint8Array<ArrayBuffer> {
  const fromBase64 = (Uint8Array as typeof Uint8Array & {
    fromBase64?: (input: string) => Uint8Array<ArrayBuffer>;
  }).fromBase64;
  if (fromBase64) return fromBase64.call(Uint8Array, encoded);
  const raw = atob(encoded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function sameSurfaces(a: Uint16Array, b: Uint16Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function resolveStreets(data: PlanInput): string {
  const { surfaces } = data;
  if (!surfaces) return data.streets;
  const streetCount = data.streetCount ?? 0;
  if (cachedSurfaces && cachedStreetCount === streetCount && sameSurfaces(cachedSurfaces, surfaces)) {
    return cachedStreets;
  }
  const count = surfaces.length >> 1;
  const lines = new Array<string>(count);
  for (let i = 0; i < streetCount; i++) {
    const offset = i * 2;
    lines[i] = `${surfaces[offset]} ${surfaces[offset + 1]}`;
  }
  for (let i = streetCount; i < count; i++) {
    const offset = i * 2;
    lines[i] = `${surfaces[offset]} ${surfaces[offset + 1]} ground`;
  }
  cachedStreets = lines.join("\n");
  cachedSurfaces = surfaces.slice();
  cachedStreetCount = streetCount;
  return cachedStreets;
}

export function runPlan(data: PlanInput): Day {
  const started = performance.now();
  const counts = { working: new Int32Array(slots), shopping: new Int32Array(slots) };
  const arrivals = Array.from({length:slots}, (): number[] => []);
  const frames = Array<Float32Array>(slots).fill(indoors);
  if (!data.population) {
    return { routines: new Uint32Array(0), frames, counts, arrivals, size:0, unserved:0, wait:0 };
  }
  if (!loaded) {
    initSync({ module: decodeBase64(bytes) });
    loaded = true;
  }
  // Draw shifts and market dwell times from a repeatable island stream.
  // Rebuilding a plan must never consume randomness from the simulation.
  let seed = data.seed;
  const draws = new Uint32Array(data.population * 2);
  for (let i = 0; i < draws.length; i++) {
    const sample = nextRandom(seed);
    seed = sample.nextState;
    draws[i] = sample.value * 4294967296;
  }
  const city = District.plan(resolveStreets(data), data.buildings, draws);
  try {
    const size = city.assigned();
    const routines = new Uint32Array(size * 10);
    for (let i = 0; i < size; i++) {
      const row = city.routine(i);
      routines.set(row, i * 10);
      if (row[0] !== row[1]) {
        counts.working[row[5]!]!++;
        counts.working[row[6]!]!--;
      }
      if (row[0] !== row[2]) {
        counts.shopping[row[7]!]!++;
        counts.shopping[row[8]!]!--;
        arrivals[row[7]!]!.push(i);
      }
    }
    for (let slot = 0; slot < slots; slot++) {
      if (slot) {
        counts.working[slot]! += counts.working[slot - 1]!;
        counts.shopping[slot]! += counts.shopping[slot - 1]!;
      }
      const frame = city.frame(slot);
      if (frame.length) frames[slot] = frame;
    }
    return { routines, frames, counts, arrivals, size, unserved: city.unserved(),
      wait: city.wait_slots() / 2, planMs: performance.now() - started };
  } finally {
    city.free();
  }
}
