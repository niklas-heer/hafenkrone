import { BUILDING_DEFS } from "../engine/buildings.ts";
import { isLandTile } from "../engine/pathfinding.ts";
import type { GameState } from "../engine/types.ts";
import { runPlan, type PlanInput } from "./runPlan.ts";
import type { Day } from "./types.ts";

// Reusable main-thread scratch buffers avoid per-replan terrain string
// allocations. They are overwritten on every snapshot and never shared.
let tileBuffer = new Int32Array(0);
let surfaceBuffer = new Uint16Array(0);
const streetDoors: number[] = [];
const footpathDoors: number[] = [];

// Keep at most one idle worker warm across replans so Wasm compiles once per
// session. Aborted or errored workers are terminated immediately.
let idleWorker: Worker | null = null;
let idleWorkerCtor: typeof Worker | undefined;

function acquireWorker(): Worker {
  const ctor = globalThis.Worker;
  if (idleWorker && idleWorkerCtor === ctor) {
    const worker = idleWorker;
    idleWorker = null;
    return worker;
  }
  if (idleWorker) {
    idleWorker.terminate();
    idleWorker = null;
    idleWorkerCtor = undefined;
  }
  const worker = new Worker(new URL("./planner.worker.ts", import.meta.url), { type: "module" });
  idleWorkerCtor = ctor;
  return worker;
}

function discardWorker(worker: Worker): void {
  worker.onmessage = null;
  worker.onerror = null;
  worker.onmessageerror = null;
  worker.terminate();
}

function releaseWorker(worker: Worker, ctor: typeof Worker | undefined): void {
  worker.onmessage = null;
  worker.onerror = null;
  worker.onmessageerror = null;
  if (!idleWorker && globalThis.Worker === ctor) {
    idleWorker = worker;
    idleWorkerCtor = ctor;
  } else {
    worker.terminate();
  }
}

// Even unfinished building sites block open ground. Stock, work progress
// and other routine changes leave walking routes intact.
export function planKey(state: GameState): number {
  let key = state.seed;
  const list = state.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    const active = b.buildProgress >= 100 && !b.onFire && !b.paused;
    key = Math.imul(key ^ b.id, 16777619);
    key = Math.imul(key ^ (b.x + (b.y << 8) + (active ? 65536 : 0) +
      (b.type === "house" ? Math.floor(b.residents) * 131072 : 0)), 16777619);
  }
  return key;
}

function snapshot(state: GameState): PlanInput {
  if (!state.buildings.some(b =>
    b.type === "house" && b.buildProgress >= 100 && !b.onFire && !b.paused && b.residents >= 1
  )) {
    return { streets: "", buildings: "", population: 0, seed: state.seed };
  }
  const tileCount = state.tiles.length;
  const width = state.mapWidth;
  const height = state.mapHeight;
  if (tileBuffer.length < tileCount) tileBuffer = new Int32Array(tileCount);
  const tiles = tileBuffer.subarray(0, tileCount);
  tiles.fill(-1);
  const maxSurfaces = tileCount + state.buildings.length;
  if (surfaceBuffer.length < maxSurfaces * 2) surfaceBuffer = new Uint16Array(maxSurfaces * 2);

  let surfaceCount = 0;
  for (const b of state.buildings) {
    if (b.type !== "road" || b.buildProgress < 100) continue;
    tiles[b.y * width + b.x] = surfaceCount;
    const offset = surfaceCount * 2;
    surfaceBuffer[offset] = b.x;
    surfaceBuffer[offset + 1] = b.y;
    surfaceCount++;
  }
  const streetCount = surfaceCount;
  for (let i = 0; i < tileCount; i++) {
    const t = state.tiles[i]!;
    if (t.buildingId !== null || !isLandTile(t)) continue;
    tiles[t.y * width + t.x] = surfaceCount;
    const offset = surfaceCount * 2;
    surfaceBuffer[offset] = t.x;
    surfaceBuffer[offset + 1] = t.y;
    surfaceCount++;
  }
  let population = 0;
  const buildings: string[] = [];
  for (const b of state.buildings) {
    if (b.buildProgress < 100 || b.onFire || b.paused) continue;
    const def = BUILDING_DEFS[b.type];
    const kind = b.type === "house" ? 0 : b.type === "market" ? 2 : b.type === "kontor" ? 3 :
      def.category === "production" ? 1 : -1;
    if (kind < 0) continue;
    const residents = kind === 0 ? Math.floor(b.residents) : 0;
    population += residents;
    streetDoors.length = 0;
    footpathDoors.length = 0;
    const fp = def.footprint;
    for (let dy = -1; dy <= fp; dy++) {
      const ty = b.y + dy;
      if (ty < 0 || ty >= height) continue;
      const inY = dy >= 0 && dy < fp;
      const row = ty * width;
      for (let dx = -1; dx <= fp; dx++) {
        const inX = dx >= 0 && dx < fp;
        if (inX === inY) continue;
        const tx = b.x + dx;
        if (tx < 0 || tx >= width) continue;
        const idx = row + tx;
        const tile = tiles[idx]!;
        if (tile < 0 || !isLandTile(state.tiles[idx])) continue;
        const heading = dx >= fp ? 0 : dy < 0 ? 1 : dx < 0 ? 2 : 3;
        (tile < streetCount ? streetDoors : footpathDoors).push(tile * 4 + heading);
      }
    }
    const doors = streetDoors.length ? streetDoors : footpathDoors;
    let line = `${b.id} ${kind} ${residents}`;
    for (let i = 0; i < doors.length; i++) line += ` ${doors[i]}`;
    buildings.push(line);
  }
  return {
    streets: "",
    surfaces: surfaceBuffer.slice(0, surfaceCount * 2),
    streetCount,
    buildings: buildings.join("\n"),
    population,
    seed: state.seed,
  };
}

export function planTownSync(state: GameState): Day {
  return runPlan(snapshot(state));
}

export async function planTown(state: GameState, signal: AbortSignal): Promise<Day> {
  signal.throwIfAborted();
  const data = snapshot(state);
  if (!data.population) return runPlan(data);
  const ctor = globalThis.Worker;
  const worker = acquireWorker();
  return await new Promise<Day>((resolve, reject) => {
    let settled = false;
    const cancel = () => {
      if (settled) return;
      settled = true;
      discardWorker(worker);
      reject(signal.reason);
    };
    signal.addEventListener("abort", cancel, { once: true });
    worker.onmessage = ({ data: result }: MessageEvent<Day | { error: string }>) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", cancel);
      if ("error" in result) {
        discardWorker(worker);
        reject(new Error(result.error));
      } else {
        releaseWorker(worker, ctor);
        resolve(result);
      }
    };
    worker.onerror = event => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", cancel);
      discardWorker(worker);
      reject(new Error(event.message));
    };
    worker.onmessageerror = () => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", cancel);
      discardWorker(worker);
      reject(new Error("Cannot read street plan"));
    };
    try {
      if (data.surfaces) worker.postMessage(data, [data.surfaces.buffer]);
      else worker.postMessage(data);
    } catch (error) {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", cancel);
      discardWorker(worker);
      reject(error);
    }
  });
}
