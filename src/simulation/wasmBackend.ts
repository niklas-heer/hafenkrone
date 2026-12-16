import type { Day, Motion } from "../mobility/types.ts";
import type {
  ProsperityDetailResult,
  SimulationBackend,
  TrafficBackendSession,
  TrafficRouteResult,
} from "../engine/backendTypes.ts";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import { START_HOUR, TICKS_PER_DAY, TICKS_PER_HOUR } from "../engine/calendar.ts";
import { hasDiscovery } from "../engine/discoveries.ts";
import { bonuses } from "../engine/neighborhood.ts";
import type { Building, Cart, EconomySummary, GameState, GridPos } from "../engine/types.ts";
import { bytes } from "./generated/bytes.ts";
import {
  initSync,
  wasm_economy_summary,
  wasm_prosperity_detail,
  WasmPathfinder,
  WasmTraffic,
} from "./generated/simulation.js";

const SLOTS = TICKS_PER_DAY * 2;
const BUILDING_STRIDE = 8;
const CART_INT_STRIDE = 10;
const CART_FLOAT_STRIDE = 3;

const KIND_OTHER = 0;
const KIND_HOUSE = 1;
const KIND_TAVERN = 2;
const KIND_GUILDHALL = 3;
const KIND_KONTOR = 4;

const FLAG_FINISHED = 1 << 0;
const FLAG_PAUSED = 1 << 1;
const FLAG_ON_FIRE = 1 << 2;
const FLAG_SICK = 1 << 3;

let initialized = false;
let initPromise: Promise<SimulationBackend> | null = null;
let singleton: SimulationBackend | null = null;

// Reused scratch buffers to avoid per-call typed array allocations.
let surfaceScratch = new Uint8Array(0);
let startsScratch = new Uint32Array(0);
let goalsScratch = new Uint32Array(0);
let buildingScratch = new Int32Array(0);
let cartIntsScratch = new Int32Array(0);
let cartFloatsScratch = new Float64Array(0);
let cartPathsScratch = new Uint32Array(0);
let sharedPathfinder: WasmPathfinder | null = null;
let cachedPfState: GameState | null = null;
let cachedPfWidth = -1;
let cachedPfHeight = -1;
let cachedPfTilesRef: GameState["tiles"] | null = null;
let cachedPfTilesLen = -1;
let cachedPfBuildingsRef: Building[] | null = null;
let cachedPfBuildingsLen = -1;
let cachedPfRevision = -1;

function decodeBase64(encoded: string): Uint8Array<ArrayBuffer> {
  const fromBase64 = (
    Uint8Array as typeof Uint8Array & {
      fromBase64?: (input: string) => Uint8Array<ArrayBuffer>;
    }
  ).fromBase64;
  if (fromBase64) return fromBase64.call(Uint8Array, encoded);
  const raw = atob(encoded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function clockSlot(tick: number): number {
  return (((tick + START_HOUR * TICKS_PER_HOUR) * 2) % SLOTS + SLOTS) % SLOTS;
}

function encodeSurface(state: GameState): Uint8Array {
  const width = state.mapWidth;
  const count = width * state.mapHeight;
  if (surfaceScratch.length < count) {
    surfaceScratch = new Uint8Array(count);
  }
  const out = surfaceScratch.subarray(0, count);
  const tiles = state.tiles;
  for (let i = 0; i < count; i++) {
    const t = tiles[i];
    if (!t || t.terrain === "deep_water" || t.terrain === "shallow_water") {
      out[i] = 0;
    } else {
      out[i] = t.buildingId === null ? 6 : 7;
    }
  }
  const buildings = state.buildings;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!;
    if (b.type === "road") {
      const idx = b.y * width + b.x;
      if (idx >= 0 && idx < count && out[idx] !== 0) {
        out[idx] = (b.roadKind === "stone" ? 1 : 2) | (b.buildProgress >= 100 ? 8 : 0);
      }
    }
  }
  return out;
}

function ensurePathfinder(state: GameState, revision: number): WasmPathfinder {
  if (
    sharedPathfinder &&
    cachedPfState === state &&
    cachedPfWidth === state.mapWidth &&
    cachedPfHeight === state.mapHeight &&
    cachedPfTilesRef === state.tiles &&
    cachedPfTilesLen === state.tiles.length &&
    cachedPfBuildingsRef === state.buildings &&
    cachedPfBuildingsLen === state.buildings.length &&
    cachedPfRevision === revision
  ) {
    return sharedPathfinder;
  }
  const surface = encodeSurface(state);
  if (!sharedPathfinder) {
    sharedPathfinder = new WasmPathfinder(state.mapWidth, state.mapHeight, surface);
  } else {
    sharedPathfinder.update_grid(state.mapWidth, state.mapHeight, surface);
  }
  cachedPfState = state;
  cachedPfWidth = state.mapWidth;
  cachedPfHeight = state.mapHeight;
  cachedPfTilesRef = state.tiles;
  cachedPfTilesLen = state.tiles.length;
  cachedPfBuildingsRef = state.buildings;
  cachedPfBuildingsLen = state.buildings.length;
  cachedPfRevision = revision;
  return sharedPathfinder;
}

function decodeTilePath(indices: Uint32Array, width: number): GridPos[] | null {
  if (indices.length === 0) return null;
  const path = new Array<GridPos>(indices.length);
  for (let i = 0; i < indices.length; i++) {
    const k = indices[i]!;
    const x = k % width;
    path[i] = { x, y: (k - x) / width };
  }
  return path;
}

function encodeBuildings(state: GameState): Int32Array | null {
  const buildings = state.buildings;
  const needed = buildings.length * BUILDING_STRIDE;
  if (buildingScratch.length < needed) {
    buildingScratch = new Int32Array(Math.max(needed, 128 * BUILDING_STRIDE));
  }
  const out = buildingScratch.subarray(0, needed);
  let count = 0;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!;
    if (b.buildProgress < 100 || b.type === "road") continue;
    if (b.type === "house" && !Number.isInteger(b.residents)) {
      // Fall back to TS if a synthetic test injects non-integer residents.
      return null;
    }
    const def = BUILDING_DEFS[b.type];
    const kind =
      b.type === "house"
        ? KIND_HOUSE
        : b.type === "tavern"
          ? KIND_TAVERN
          : b.type === "guildhall"
            ? KIND_GUILDHALL
            : b.type === "kontor"
              ? KIND_KONTOR
              : KIND_OTHER;
    let flags = FLAG_FINISHED;
    if (b.paused) flags |= FLAG_PAUSED;
    if (b.onFire) flags |= FLAG_ON_FIRE;
    if (b.sick) flags |= FLAG_SICK;

    const base = count * BUILDING_STRIDE;
    out[base] = kind;
    out[base + 1] = b.x;
    out[base + 2] = b.y;
    out[base + 3] = b.residents;
    out[base + 4] = b.tier;
    out[base + 5] = def.upkeep;
    out[base + 6] = def.storageBonus ?? 0;
    out[base + 7] = flags;
    count++;
  }
  return out.subarray(0, count * BUILDING_STRIDE);
}

function encodePauses(pauses: Map<number, number[]>): Int32Array {
  let len = 0;
  for (const stops of pauses.values()) len += 2 + stops.length;
  const out = new Int32Array(len);
  let o = 0;
  for (const [id, stops] of pauses) {
    out[o++] = id;
    out[o++] = stops.length;
    for (let i = 0; i < stops.length; i++) out[o++] = stops[i]!;
  }
  return out;
}

function decodePauses(flat: Int32Array): Map<number, number[]> {
  const pauses = new Map<number, number[]>();
  let i = 0;
  while (i + 1 < flat.length) {
    const id = flat[i++]!;
    const count = flat[i++]!;
    const stops = new Array<number>(count);
    for (let j = 0; j < count; j++) stops[j] = flat[i++]!;
    pauses.set(id, stops);
  }
  return pauses;
}

class WasmTrafficSession implements TrafficBackendSession {
  private readonly state: GameState;
  private readonly day: Day;
  private readonly width: number;
  private readonly loadedSlots = new Uint8Array(SLOTS);
  private byIdBuildings: Building[] | null = null;
  private byIdLength = -1;
  private byId = new Map<number, Building>();
  private wasm: WasmTraffic | null;

  constructor(state: GameState, day: Day, initialPauses: Map<number, number[]>) {
    this.state = state;
    this.day = day;
    this.width = state.mapWidth;
    const surface = encodeSurface(state);
    this.wasm = new WasmTraffic(state.mapWidth, state.mapHeight, surface, encodePauses(initialPauses));
  }

  private buildingLookup(): Map<number, Building> {
    const list = this.state.buildings;
    if (this.byIdBuildings !== list || this.byIdLength !== list.length) {
      const map = new Map<number, Building>();
      for (let i = 0; i < list.length; i++) {
        const b = list[i]!;
        map.set(b.id, b);
      }
      this.byId = map;
      this.byIdBuildings = list;
      this.byIdLength = list.length;
    }
    return this.byId;
  }

  dispose(): void {
    if (this.wasm) {
      this.wasm.free();
      this.wasm = null;
    }
  }

  route(tick: number, carts: Cart[], cartSpeed: number): TrafficRouteResult {
    const wasm = this.wasm;
    if (!wasm) throw new Error("WasmTrafficSession disposed");

    const width = this.width;
    const first = clockSlot(tick - 1);
    const byId = this.buildingLookup();

    const cartById = new Map<number, Cart>();
    let totalPathLen = 0;
    let maxProjectedSteps = 0;
    for (const cart of carts) {
      cartById.set(cart.id, cart);
      totalPathLen += cart.path.length;
      const remaining = Math.max(0, cart.path.length - 1 - cart.pathIndex);
      const underway = cart.pathIndex > 0 || cart.stepProgress > 0;
      let worst = remaining;
      if (!underway && (tick + cart.id) % 4 === 0) {
        const detourBudget = Math.min(72, cart.path.length * 4 + 4);
        if (detourBudget > worst) worst = detourBudget;
      }
      if (worst > maxProjectedSteps) maxProjectedSteps = worst;
    }

    // Lazily upload walker frames for every slot reachable in this tick's search horizon.
    const minStepRate = 0.32 * Math.max(0.05, cartSpeed);
    const horizon =
      carts.length === 0
        ? 2
        : Math.min(SLOTS, Math.ceil(maxProjectedSteps / minStepRate) * 2 + 28);
    for (let offset = 0; offset < horizon; offset++) {
      const slot = (first + offset) % SLOTS;
      if (this.loadedSlots[slot] === 0) {
        const frame = this.day.frames[slot];
        wasm.set_walker_frame(slot, frame ?? new Float32Array(0));
        this.loadedSlots[slot] = 1;
      }
    }

    const intLen = carts.length * CART_INT_STRIDE;
    const floatLen = carts.length * CART_FLOAT_STRIDE;
    if (cartIntsScratch.length < intLen) cartIntsScratch = new Int32Array(Math.max(intLen, 256));
    if (cartFloatsScratch.length < floatLen) {
      cartFloatsScratch = new Float64Array(Math.max(floatLen, 128));
    }
    if (cartPathsScratch.length < totalPathLen) {
      cartPathsScratch = new Uint32Array(Math.max(totalPathLen, 1024));
    }

    const cartInts = cartIntsScratch.subarray(0, intLen);
    const cartFloats = cartFloatsScratch.subarray(0, floatLen);
    const cartPaths = cartPathsScratch.subarray(0, totalPathLen);

    let pathOffset = 0;
    for (let i = 0; i < carts.length; i++) {
      const c = carts[i]!;
      const home = byId.get(c.homeBuildingId);
      const target = byId.get(c.targetBuildingId);
      const ib = i * CART_INT_STRIDE;
      cartInts[ib] = c.id;
      cartInts[ib + 1] = c.pathIndex;
      cartInts[ib + 2] = c.state === "to_target" ? 1 : 0;
      cartInts[ib + 3] = home ? home.x : 0;
      cartInts[ib + 4] = home ? home.y : 0;
      cartInts[ib + 5] = home ? BUILDING_DEFS[home.type].footprint : 0;
      cartInts[ib + 6] = target ? target.x : 0;
      cartInts[ib + 7] = target ? target.y : 0;
      cartInts[ib + 8] = target ? BUILDING_DEFS[target.type].footprint : 0;
      cartInts[ib + 9] = c.path.length;

      const fb = i * CART_FLOAT_STRIDE;
      cartFloats[fb] = c.stepProgress;
      cartFloats[fb + 1] = c.x;
      cartFloats[fb + 2] = c.y;

      for (let j = 0; j < c.path.length; j++) {
        const p = c.path[j]!;
        cartPaths[pathOffset++] = p.y * width + p.x;
      }
    }

    wasm.route_tick(tick, cartSpeed, cartInts, cartFloats, cartPaths);

    // Apply any committed detours back onto the JS cart objects.
    const reroutes = wasm.reroutes();
    let ri = 0;
    while (ri + 1 < reroutes.length) {
      const cartId = reroutes[ri++]!;
      const pathLen = reroutes[ri++]!;
      const cart = cartById.get(cartId);
      const newPath = new Array<GridPos>(pathLen);
      for (let j = 0; j < pathLen; j++) {
        const k = reroutes[ri++]!;
        const x = k % width;
        newPath[j] = { x, y: (k - x) / width };
      }
      if (cart && newPath.length > 0) {
        cart.path = newPath;
        cart.x = newPath[0]!.x;
        cart.y = newPath[0]!.y;
      }
    }

    const allowedArr = wasm.allowed();
    const allowed = new Set<number>();
    for (let i = 0; i < allowedArr.length; i++) allowed.add(allowedArr[i]!);

    const movingFlat = wasm.moving();
    const moving: Motion[] = new Array<Motion>(movingFlat.length / 6);
    for (let i = 0, mi = 0; i < movingFlat.length; i += 6, mi++) {
      const id = movingFlat[i]!;
      const flags = movingFlat[i + 5]!;
      const cart = cartById.get(id);
      const motion: Motion = {
        id,
        x: movingFlat[i + 1]!,
        z: movingFlat[i + 2]!,
        nx: movingFlat[i + 3]!,
        nz: movingFlat[i + 4]!,
        arrived: (flags & 1) !== 0,
        horizontal: (flags & 2) !== 0,
        cargo: cart && cart.amount > 0 ? cart.good : null,
      };
      if ((flags & 4) !== 0) motion.stationary = true;
      moving[mi] = motion;
    }

    const pauses = decodePauses(wasm.pauses());
    const waiting = wasm.waiting();
    const detours = wasm.detours();

    this.loadedSlots[first] = 0;
    if (first + 1 < SLOTS) this.loadedSlots[first + 1] = 0;

    return { allowed, moving, waiting, detours, pauses };
  }
}

function buildBackend(): SimulationBackend {
  return {
    name: "rust",

    findTilePath(state, starts, goals, maxCost, penalties, revision) {
      if (starts.length === 0 || goals.length === 0 || maxCost < 0) return null;
      const width = state.mapWidth;
      const height = state.mapHeight;
      if (startsScratch.length < starts.length) startsScratch = new Uint32Array(starts.length);
      if (goalsScratch.length < goals.length) goalsScratch = new Uint32Array(goals.length);

      let sc = 0;
      for (let i = 0; i < starts.length; i++) {
        const s = starts[i]!;
        if (s.x >= 0 && s.y >= 0 && s.x < width && s.y < height) {
          startsScratch[sc++] = s.y * width + s.x;
        }
      }
      let gc = 0;
      for (let i = 0; i < goals.length; i++) {
        const g = goals[i]!;
        if (g.x >= 0 && g.y >= 0 && g.x < width && g.y < height) {
          goalsScratch[gc++] = g.y * width + g.x;
        }
      }
      if (sc === 0 || gc === 0) return null;

      const rustMaxCost = Number.isFinite(maxCost) ? Math.min(0x3fff_ffff, Math.floor(maxCost)) : -1;
      const pf = ensurePathfinder(state, revision);
      const indices = pf.find_tile_path(
        startsScratch.subarray(0, sc),
        goalsScratch.subarray(0, gc),
        rustMaxCost,
        penalties ?? null,
      );
      return decodeTilePath(indices, width);
    },

    freightDetour(state, cart, blocked, revision) {
      const width = state.mapWidth;
      let home: Building | undefined;
      let target: Building | undefined;
      for (const b of state.buildings) {
        if (b.id === cart.homeBuildingId) home = b;
        if (b.id === cart.targetBuildingId) target = b;
        if (home && target) break;
      }
      if (!home || !target || cart.path.length === 0) return null;
      if (cartPathsScratch.length < cart.path.length) {
        cartPathsScratch = new Uint32Array(cart.path.length);
      }
      const cartPath = cartPathsScratch.subarray(0, cart.path.length);
      for (let i = 0; i < cart.path.length; i++) {
        const p = cart.path[i]!;
        cartPath[i] = p.y * width + p.x;
      }
      const pf = ensurePathfinder(state, revision);
      const indices = pf.freight_detour(
        home.x,
        home.y,
        BUILDING_DEFS[home.type].footprint,
        target.x,
        target.y,
        BUILDING_DEFS[target.type].footprint,
        cart.state === "to_target",
        cartPath,
        blocked,
      );
      return decodeTilePath(indices, width);
    },

    createTrafficSession(state, day, initialPauses) {
      return new WasmTrafficSession(state, day, initialPauses);
    },

    computeProsperityDetail(state): ProsperityDetailResult | null {
      const packed = encodeBuildings(state);
      if (!packed) return null;
      const bread = state.goods.bread > 0;
      const cider = state.goods.cider > 0;
      const out = wasm_prosperity_detail(packed, bread, cider);
      return {
        bread,
        cider,
        tavernHouses: out[0]!,
        guildhallHouses: out[1]!,
        bonus: out[2]!,
        servedHouses: out[3]!,
        servedResidents: out[4]!,
      };
    },

    computeEconomySummary(state): EconomySummary | null {
      const packed = encodeBuildings(state);
      if (!packed) return null;
      const taxLevel = state.taxLevel === "low" ? 0 : state.taxLevel === "high" ? 2 : 1;
      const modeCode =
        state.mode === "cozy" ? 1 : state.mode === "classic" ? 2 : state.mode === "challenge" ? 3 : 0;
      const nb = state.neighborhood ? bonuses(state) : null;
      const out = wasm_economy_summary(
        packed,
        taxLevel,
        modeCode,
        hasDiscovery(state, "markets"),
        hasDiscovery(state, "depots"),
        state.story?.honors.island !== undefined,
        nb ? nb.taxPerCycle : 0,
        nb ? nb.storage : 0,
        state.goods.bread > 0,
        state.goods.cider > 0,
      );
      return {
        taxIncomePerCycle: out[0]!,
        upkeepPerCycle: out[1]!,
        prosperityPerCycle: out[2]!,
        residentShare: out[3]!,
        netPerCycle: out[4]!,
        populationByTier: {
          1: out[5]!,
          2: out[6]!,
          3: out[7]!,
        },
        totalPopulation: out[8]!,
        storageCapacity: out[9]!,
      };
    },
  };
}

export function createWasmSimulationBackendSync(): SimulationBackend {
  if (!initialized) {
    initSync({ module: decodeBase64(bytes) });
    initialized = true;
  }
  singleton ??= buildBackend();
  return singleton;
}

export async function createWasmSimulationBackendAsync(): Promise<SimulationBackend> {
  if (singleton && initialized) return singleton;
  if (!initPromise) {
    initPromise = (async () => {
      const raw = decodeBase64(bytes);
      const compiled = await WebAssembly.compile(raw);
      if (!initialized) {
        initSync({ module: compiled });
        initialized = true;
      }
      singleton ??= buildBackend();
      return singleton;
    })();
  }
  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}
