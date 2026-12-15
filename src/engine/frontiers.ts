/**
 * Freie Inseln ("frontiers"): large, seeded islands in five geographic styles and four sizes.
 *
 * A frontier seed packs its settings into the reserved range 1_000_000_000..1_999_999_999
 * as decimal digits `1 Z S NNNNNNN`: Z is the size index, S the shape index and N the
 * island number (1..999999). Every seed outside that pattern keeps the classic generator.
 *
 * Generation is pure and deterministic: all randomness flows from `nextRandom`, seeded
 * with the frontier seed itself. Each style combines domain-warped value noise with
 * explicitly drawn features (fjords, rivers, lakes, a lagoon), then enforces the same
 * hard guarantees on every island: a safe southern Kontor on open sea, a cleared
 * merchant approach, a starter meadow, nearby woodland, and one large connected
 * playable region.
 */
import type { GeneratedIsland } from "./mapgen.ts";
import { nextRandom } from "./rng.ts";
import type { GridPos, TerrainType, Tile } from "./types.ts";

export type FrontierShape = "fjord" | "delta" | "lagoon" | "lake" | "cape";

export interface FrontierSettings {
  size: 72 | 96 | 128 | 160;
  shape: FrontierShape;
  number: number;
}

// New sizes and shapes are only ever appended: their index is part of every saved seed.
export const FRONTIER_SIZES: readonly FrontierSettings["size"][] = [72, 96, 128, 160];
export const FRONTIER_SHAPES: readonly FrontierShape[] = ["fjord", "delta", "lagoon", "lake", "cape"];
export const FRONTIER_SEED_MIN = 1_000_000_000;
export const FRONTIER_SEED_MAX = 1_999_999_999;
export const FRONTIER_NUMBER_MAX = 999_999;

const SIZE_DIGIT = 100_000_000;
const SHAPE_DIGIT = 10_000_000;

/** Packs frontier settings into a seed in the reserved range. Throws on invalid settings. */
export function encodeFrontierSeed(settings: FrontierSettings): number {
  const sizeIndex = FRONTIER_SIZES.indexOf(settings.size);
  const shapeIndex = FRONTIER_SHAPES.indexOf(settings.shape);
  if (sizeIndex < 0) throw new RangeError(`unsupported frontier size ${String(settings.size)}`);
  if (shapeIndex < 0) throw new RangeError(`unsupported frontier shape ${String(settings.shape)}`);
  if (!Number.isInteger(settings.number) || settings.number < 1 || settings.number > FRONTIER_NUMBER_MAX) {
    throw new RangeError(`frontier number must be an integer in 1..${FRONTIER_NUMBER_MAX}`);
  }
  return FRONTIER_SEED_MIN + sizeIndex * SIZE_DIGIT + shapeIndex * SHAPE_DIGIT + settings.number;
}

/** Decodes a frontier seed, or returns null for every seed that is not one. */
export function frontierSettings(seed: number): FrontierSettings | null {
  if (!Number.isInteger(seed) || seed < FRONTIER_SEED_MIN || seed > FRONTIER_SEED_MAX) return null;
  const rest = seed - FRONTIER_SEED_MIN;
  const size = FRONTIER_SIZES[Math.floor(rest / SIZE_DIGIT)];
  const shape = FRONTIER_SHAPES[Math.floor((rest % SIZE_DIGIT) / SHAPE_DIGIT)];
  const number = rest % SHAPE_DIGIT;
  if (size === undefined || shape === undefined || number < 1 || number > FRONTIER_NUMBER_MAX) return null;
  return { size, shape, number };
}

// --- Style table -------------------------------------------------------------------

interface StyleSpec {
  /** Domain warp strength in tiles (per 72 tiles of map). */
  warp: number;
  /** Cell size of the coastline noise in tiles (per 72). */
  coastCell: number;
  coastAmp: number;
  lobes: [number, number];
  lobeLength: [number, number];
  lobeWidth: [number, number];
  bites: [number, number];
  /** Island margin to the map edge in tiles (per 72). */
  margin: [number, number];
  /** Beach width in tiles and its noisy variation. */
  beach: number;
  beachVariation: number;
  /** Share of open land that grows forest. */
  forest: number;
}

const STYLES: Record<FrontierShape, StyleSpec> = {
  // Fjordküste: a rugged, wooded mainland split by long, deep sea arms and fringed by skerries.
  fjord: {
    warp: 5,
    coastCell: 7,
    coastAmp: 0.26,
    lobes: [3, 6],
    lobeLength: [0.25, 0.5],
    lobeWidth: [0.06, 0.1],
    bites: [2, 4],
    margin: [6, 9],
    beach: 0.2,
    beachVariation: 1.3,
    forest: 0.42,
  },
  // Flussdelta: northern wooded highlands drained by a meandering river that fans into a delta.
  delta: {
    warp: 3.5,
    coastCell: 11,
    coastAmp: 0.16,
    lobes: [1, 3],
    lobeLength: [0.2, 0.35],
    lobeWidth: [0.1, 0.16],
    bites: [1, 3],
    margin: [5, 8],
    beach: 1.3,
    beachVariation: 1,
    forest: 0.27,
  },
  // Lagune: a sandy crescent around a wide shallow lagoon with a single pass and coral islets.
  lagoon: {
    warp: 3.5,
    coastCell: 10,
    coastAmp: 0.18,
    lobes: [1, 3],
    lobeLength: [0.18, 0.32],
    lobeWidth: [0.08, 0.13],
    bites: [0, 2],
    margin: [5, 8],
    beach: 2.2,
    beachVariation: 1.2,
    forest: 0.22,
  },
  // Seenplatte: a broad, rolling island of forest-ringed lakes joined by quiet streams.
  lake: {
    warp: 4,
    coastCell: 10,
    coastAmp: 0.2,
    lobes: [2, 4],
    lobeLength: [0.2, 0.38],
    lobeWidth: [0.08, 0.14],
    bites: [1, 3],
    margin: [5, 8],
    beach: 1,
    beachVariation: 1,
    forest: 0.36,
  },
  // Kapland: broad, gently rolling headlands reach into the sea between sandy coves,
  // leaving wide open meadows to build on and wind-shorn copses out on the capes.
  cape: {
    warp: 3,
    coastCell: 12,
    coastAmp: 0.13,
    lobes: [0, 0],
    lobeLength: [0, 0],
    lobeWidth: [0, 0],
    bites: [0, 0],
    margin: [4, 6],
    beach: 1.5,
    beachVariation: 1.1,
    forest: 0.2,
  },
};

// --- Generation --------------------------------------------------------------------

/** What a cell holds while the island is drawn: land or one kind of water. */
const Water = { Land: 0, Sea: 1, Fjord: 2, River: 3, Lake: 4, Lagoon: 5 } as const;
type Water = (typeof Water)[keyof typeof Water];

/** Half width of the cleared merchant sea south of the Kontor, measured from its centre. */
const HARBOR_HALF_WIDTH = 21;

const smoothstep = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

type Noise = (x: number, y: number) => number;

/**
 * Generates a frontier island. Map size comes from the settings; the seed drives all
 * randomness, so equal seeds always yield identical islands.
 */
export function generateFrontierIsland(seed: number, settings: FrontierSettings): GeneratedIsland {
  const N = settings.size;
  const scale = N / 72;
  const spec = STYLES[settings.shape];
  const shape = settings.shape;

  let rngState = seed | 0;
  const rand = (): number => {
    const r = nextRandom(rngState);
    rngState = r.nextState;
    return r.value;
  };
  const range = (a: number, b: number): number => a + (b - a) * rand();
  const int = (a: number, b: number): number => a + Math.floor(rand() * (b - a + 1));

  /** Smooth value noise in [-1, 1] on a lattice of the given cell size in tiles. */
  const valueNoise = (cell: number): Noise => {
    const cols = Math.ceil(N / cell) + 3;
    const lattice = new Float32Array(cols * cols);
    for (let i = 0; i < lattice.length; i++) lattice[i] = rand() * 2 - 1;
    return (x, y) => {
      const gx = Math.max(0, Math.min(cols - 1.001, x / cell + 1));
      const gy = Math.max(0, Math.min(cols - 1.001, y / cell + 1));
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      const fx = gx - ix;
      const fy = gy - iy;
      const sx = fx * fx * (3 - 2 * fx);
      const sy = fy * fy * (3 - 2 * fy);
      const a = lattice[iy * cols + ix]!;
      const b = lattice[iy * cols + ix + 1]!;
      const c = lattice[(iy + 1) * cols + ix]!;
      const d = lattice[(iy + 1) * cols + ix + 1]!;
      return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    };
  };
  /** Fractal sum of octaves, normalised back to roughly [-1, 1]. */
  const fbm = (cell: number, octaves: number): Noise => {
    const layers: Noise[] = [];
    for (let o = 0; o < octaves; o++) layers.push(valueNoise(Math.max(1.5, cell / 2 ** o)));
    let norm = 0;
    for (let o = 0; o < octaves; o++) norm += 0.5 ** o;
    return (x, y) => {
      let v = 0;
      for (let o = 0; o < octaves; o++) v += layers[o]!(x, y) * 0.5 ** o;
      return v / norm;
    };
  };

  const idx = (x: number, y: number): number => y * N + x;
  const inMap = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < N && y < N;

  // --- Harbor layout: the Kontor always sits on the southern coast facing open sea.
  const kx = Math.round(N / 2 - 1 + range(-0.09, 0.09) * N);
  // The merchant lane runs 7.5 tiles south of the Kontor centre and must stay on the map.
  const ky = N - int(11, Math.round(11 + 3 * scale));
  const kcx = kx + 1;
  const kcy = ky + 1;
  const inHarbor = (x: number, y: number): boolean => y >= ky + 3 && Math.abs(x - kcx) <= HARBOR_HALF_WIDTH;
  /** Starter village square kept as open meadow, as on the classic island. */
  const inStarterMeadow = (x: number, y: number): boolean =>
    x >= kx - 4 && x <= kx + 6 && y >= ky - 6 && y <= ky - 1;
  const inKontor = (x: number, y: number): boolean => x >= kx && x <= kx + 2 && y >= ky && y <= ky + 2;
  /** Features keep clear of the Kontor, its meadow and the harbor water. */
  const inKeepout = (x: number, y: number): boolean =>
    (x >= kx - 7 && x <= kx + 9 && y >= ky - 10 && y <= ky + 2) || inHarbor(x, y);
  const keepoutCentre = { x: kcx, y: ky - 4 };

  // --- Island silhouette: a tilted, warped core, a few secondary land masses,
  // ridged peninsulas and bitten bays, so no two islands share an outline.
  const top = range(spec.margin[0], spec.margin[1]) * scale;
  const left = range(spec.margin[0], spec.margin[1]) * scale;
  const right = N - range(spec.margin[0], spec.margin[1]) * scale;
  const bottom = ky + 5;
  const ecx = (left + right) / 2;
  const ecy = (top + bottom) / 2;
  const erx = ((right - left) / 2) * range(0.78, 0.92);
  const ery = ((bottom - top) / 2) * range(0.78, 0.92);
  const tilt = range(-0.35, 0.35);
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);

  const warpX = fbm(14 * scale, 2);
  const warpY = fbm(14 * scale, 2);
  const broad = valueNoise(20 * scale);
  const coast = fbm(spec.coastCell * scale, 3);
  const shoreNoise = valueNoise(6 * scale);
  const shoreWarp = valueNoise(5 * scale);

  interface Stroke {
    ax: number;
    ay: number;
    bx: number;
    by: number;
    width: number;
    amp: number;
  }
  const strokes: Stroke[] = [];
  const angleFromSouth = (a: number): number => Math.abs(Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2)));
  const coastAngle = (minFromSouth: number): number => {
    for (let tries = 0; tries < 20; tries++) {
      const a = range(-Math.PI, Math.PI);
      if (angleFromSouth(a) >= minFromSouth) return a;
    }
    return -Math.PI / 2;
  };
  // Secondary land masses give the core an irregular, many-lobed outline.
  const masses = int(1, 3);
  for (let i = 0; i < masses; i++) {
    const a = coastAngle(0.5);
    const d = range(0.35, 0.65);
    strokes.push({
      ax: Math.cos(a) * d,
      ay: Math.sin(a) * d,
      bx: Math.cos(a) * d,
      by: Math.sin(a) * d,
      width: range(0.3, 0.5),
      amp: range(0.25, 0.45),
    });
  }
  // Peninsulas: gently bent ridges that reach beyond the main coast.
  const lobeCount = shape === "cape" ? 0 : int(spec.lobes[0], spec.lobes[1]) + (N > 72 ? 1 : 0) + (N >= 128 ? 1 : 0);
  for (let i = 0; i < lobeCount; i++) {
    const a = coastAngle(0.45);
    const root = range(0.5, 0.7);
    const len = range(spec.lobeLength[0], spec.lobeLength[1]);
    const bend = a + range(-0.45, 0.45);
    strokes.push({
      ax: Math.cos(a) * root,
      ay: Math.sin(a) * root,
      bx: Math.cos(a) * root + Math.cos(bend) * len,
      by: Math.sin(a) * root + Math.sin(bend) * len,
      width: range(spec.lobeWidth[0], spec.lobeWidth[1]),
      amp: 0.55,
    });
  }
  // Bays: soft bites out of the coast.
  const biteCount = shape === "cape" ? 0 : int(spec.bites[0], spec.bites[1]);
  for (let i = 0; i < biteCount; i++) {
    const a = coastAngle(0.9);
    const r = range(0.8, 1);
    strokes.push({
      ax: Math.cos(a) * r,
      ay: Math.sin(a) * r,
      bx: Math.cos(a) * (r + 0.15),
      by: Math.sin(a) * (r + 0.15),
      width: range(0.1, 0.2),
      amp: -0.65,
    });
  }

  /** Tile position of a point given in the island's normalised (u, v) frame. */
  const fromFrame = (r: number, a: number): GridPos => {
    const u = Math.cos(a) * r;
    const v = Math.sin(a) * r;
    return { x: ecx + (u * cosT - v * sinT) * erx, y: ecy + (u * sinT + v * cosT) * ery };
  };
  // A delta builds a broad, low lobe out into the east or west sea.
  const deltaAngle = rand() < 0.5 ? -range(-0.3, 0.6) : Math.PI + range(-0.3, 0.6);
  if (shape === "delta") {
    strokes.push({
      ax: Math.cos(deltaAngle) * 0.7,
      ay: Math.sin(deltaAngle) * 0.7,
      bx: Math.cos(deltaAngle) * 1.12,
      by: Math.sin(deltaAngle) * 1.12,
      width: range(0.2, 0.28),
      amp: 0.42,
    });
  }
  // A Kapland splits its coast into broad headlands fanned around the north, east and
  // west: deep, rounded coves bite in between them, and each headland swells a little
  // past the core coastline into a blunt, buildable cape.
  if (shape === "cape") {
    const count = int(3, 4) + (N >= 128 ? 1 : 0);
    // The sector facing the Kontor (measured in the tilted island frame) stays free of coves.
    const hx = (kcx - ecx) / erx;
    const hy = (ky - ecy) / ery;
    const harborAngle = Math.atan2(-hx * sinT + hy * cosT, hx * cosT + hy * sinT);
    const span = range(3.9, 4.3);
    const start = harborAngle + (2 * Math.PI - span) / 2 + range(-0.12, 0.12);
    for (let i = 0; i <= count; i++) {
      const a = start + (span * i) / count + range(-0.1, 0.1);
      const flank = i === 0 || i === count;
      const r = flank ? range(0.8, 0.9) : range(0.5, 0.62);
      strokes.push({
        ax: Math.cos(a) * r,
        ay: Math.sin(a) * r,
        bx: Math.cos(a) * 1.3,
        by: Math.sin(a) * 1.3,
        width: range(0.12, 0.17),
        amp: -range(0.8, 1),
      });
    }
    for (let i = 0; i < count; i++) {
      const a = start + (span * (i + 0.5)) / count + range(-0.12, 0.12);
      const bend = a + range(-0.3, 0.3);
      const len = range(0.22, 0.38);
      strokes.push({
        ax: Math.cos(a) * 0.62,
        ay: Math.sin(a) * 0.62,
        bx: Math.cos(a) * 0.62 + Math.cos(bend) * len,
        by: Math.sin(a) * 0.62 + Math.sin(bend) * len,
        width: range(0.2, 0.28),
        amp: range(0.35, 0.5),
      });
    }
  }

  // Lagoon basins, drawn in tile space. An "atoll" lagoon sits inside a closed rim
  // and gets one carved pass; a "barrier" lagoon breaks through the coast and is
  // fenced off from the sea by a chain of thin sand islands with inlets between them.
  interface Basin {
    x: number;
    y: number;
    rx: number;
    ry: number;
    rot: number;
  }
  const basins: Basin[] = [];
  const motus: { x: number; y: number; r: number }[] = [];
  let lagoonAngle = 0;
  const barrier = shape === "lagoon" && rand() < 0.45;
  const inlets: number[] = [];
  if (shape === "lagoon") {
    lagoonAngle = range(-2.55, -0.6);
    const dist = barrier ? range(0.42, 0.55) : range(0.2, 0.34);
    const r = barrier ? range(0.4, 0.48) : range(0.42, 0.52);
    const main = {
      x: ecx + Math.cos(lagoonAngle) * dist * erx,
      y: ecy + Math.sin(lagoonAngle) * dist * ery,
      rx: r * erx * range(0.85, 1.15),
      ry: r * ery * range(0.75, 1),
      rot: range(-0.6, 0.6),
    };
    basins.push(main);
    if (rand() < 0.5) {
      const a = lagoonAngle + (rand() < 0.5 ? -1 : 1) * range(0.8, 1.5);
      basins.push({
        x: main.x + Math.cos(a) * main.rx * 0.8,
        y: main.y + Math.sin(a) * main.ry * 0.8,
        rx: main.rx * range(0.4, 0.65),
        ry: main.ry * range(0.4, 0.65),
        rot: range(-1, 1),
      });
    }
    // Coral islets dot the lagoon towards its rim, leaving open water in the middle.
    const motuCount = int(1, 4) + (N > 72 ? 2 : 0) + (N >= 128 ? 2 : 0);
    for (let i = 0; i < motuCount; i++) {
      const b = basins[int(0, basins.length - 1)]!;
      const a = range(0, Math.PI * 2);
      const d = range(0.45, 0.75);
      motus.push({ x: b.x + Math.cos(a) * b.rx * d, y: b.y + Math.sin(a) * b.ry * d, r: range(0.9, 2.2) });
    }
    if (barrier) {
      inlets.push(range(-0.9, 0.9));
      if (rand() < 0.5) inlets.push(inlets[0]! + (inlets[0]! < 0 ? 1 : -1) * range(0.6, 1));
    }
  }
  const basinNoise = valueNoise(5 * scale);
  const basinDepth = (x: number, y: number): number => {
    let q = Infinity;
    for (const b of basins) {
      const dx = x - b.x;
      const dy = y - b.y;
      const u = (dx * Math.cos(b.rot) + dy * Math.sin(b.rot)) / b.rx;
      const v = (-dx * Math.sin(b.rot) + dy * Math.cos(b.rot)) / b.ry;
      q = Math.min(q, Math.hypot(u, v));
    }
    return q + basinNoise(x, y) * 0.16;
  };
  /** Barrier-island ridge around the seaward rim of the main lagoon basin. */
  const ridge = (x: number, y: number): "land" | "inlet" | null => {
    const b = basins[0];
    if (!barrier || !b) return null;
    const dx = x - b.x;
    const dy = y - b.y;
    const u = (dx * Math.cos(b.rot) + dy * Math.sin(b.rot)) / b.rx;
    const v = (-dx * Math.sin(b.rot) + dy * Math.cos(b.rot)) / b.ry;
    const q = Math.hypot(u, v);
    const along = Math.atan2(Math.sin(Math.atan2(dy, dx) - lagoonAngle), Math.cos(Math.atan2(dy, dx) - lagoonAngle));
    if (Math.abs(along) > 1.35 || q < 0.85 || q > 2) return null;
    // Inlets cut clean through the rim to the open sea.
    if (inlets.some((g) => Math.abs(along - g) * q < 1.7 / Math.min(b.rx, b.ry))) return "inlet";
    return Math.abs(q - 1.04) <= 1.6 / Math.min(b.rx, b.ry) ? "land" : null;
  };

  // Southern shoreline around the harbor: the Kontor sits on a point between two coves;
  // past the cleared merchant approach the coast may sweep south into headlands.
  const side = (dx: number): 0 | 1 => (dx < 0 ? 0 : 1);
  const recess = [range(0.5, 6.5), range(0.5, 6.5)];
  const recessWidth = [range(3, 10), range(3, 10)];
  const headland = [range(-2, 9) * scale, range(-2, 9) * scale];
  const shoreAt = (x: number): number => {
    const dx = x - kcx;
    const ad = Math.abs(dx);
    const s = side(dx);
    let y = ky + 2.5 - recess[s]! * smoothstep(2.5, 2.5 + recessWidth[s]!, ad);
    y += shoreNoise(x, 0) * 2 * smoothstep(4, 9, ad);
    if (ad <= HARBOR_HALF_WIDTH + 0.5) y = Math.min(y, ky + 2.5);
    return y + headland[s]! * smoothstep(HARBOR_HALF_WIDTH - 1, HARBOR_HALF_WIDTH + 6, ad);
  };

  const height = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const px = x + warpX(x, y) * spec.warp * scale;
      const py = y + warpY(x, y) * spec.warp * scale;
      const ex = (px - ecx) / erx;
      const ey = (py - ecy) / ery;
      const u = ex * cosT + ey * sinT;
      const v = -ex * sinT + ey * cosT;
      let h = 0.85 * (1 - Math.hypot(u, v)) + broad(px, py) * 0.2 + coast(px, py) * spec.coastAmp;
      for (const s of strokes) {
        const vx = s.bx - s.ax;
        const vy = s.by - s.ay;
        const len2 = vx * vx + vy * vy;
        const t = len2 > 0 ? Math.max(0, Math.min(1, ((u - s.ax) * vx + (v - s.ay) * vy) / len2)) : 0;
        const d = Math.hypot(u - s.ax - vx * t, v - s.ay - vy * t);
        h += s.amp * Math.exp(-((d / s.width) ** 2)) * (s.amp > 0 ? 1 - 0.35 * t : 1);
      }
      if (basins.length > 0) {
        h -= 1.6 * smoothstep(1.12, 0.78, basinDepth(x, y));
        for (const m of motus) h += 0.9 * Math.exp(-((Math.hypot(x - m.x, y - m.y) / m.r) ** 2));
        const r = ridge(x, y);
        if (r === "land") h = Math.max(h, 0.2);
        else if (r === "inlet") h = Math.min(h, -0.2);
      }
      // The harbor hinterland always rises into the island's heart.
      {
        const vx = ecx - kcx;
        const vy = ecy - (ky - 2);
        const t = Math.max(0, Math.min(1, ((x - kcx) * vx + (y - ky + 2) * vy) / (vx * vx + vy * vy)));
        const d = Math.hypot(x - kcx - vx * t, y - ky + 2 - vy * t);
        h += 0.35 * Math.exp(-((d / (6 * scale)) ** 2));
      }
      // Southern harbor coast; headlands keep the island's own outline.
      const ad = Math.abs(x - kcx);
      const outside = smoothstep(HARBOR_HALF_WIDTH, HARBOR_HALF_WIDTH + 4, ad);
      const wobble = shoreWarp(x, y) * 2.5 * outside;
      const shore = shoreAt(x);
      if (y + wobble > shore) h = Math.min(h, -0.2 - 0.05 * (y + wobble - shore));
      else if (outside > 0 && headland[side(x - kcx)]! > 2 && y > shore - 6) h += 0.25 * outside;
      // Open sea along the map edge
      const edge = Math.min(x, y, N - 1 - x, N - 1 - y);
      h -= 0.06 * Math.max(0, 9 * scale - edge);
      if (edge < 2) h = Math.min(h, -0.3);
      height[idx(x, y)] = h;
    }
  }

  // --- Land and water mask
  const water = new Uint8Array(N * N);
  for (let i = 0; i < water.length; i++) water[i] = height[i]! > 0 ? Water.Land : Water.Sea;
  if (shape === "lagoon") {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        if (water[idx(x, y)] !== Water.Land && basinDepth(x, y) < 1.15) water[idx(x, y)] = Water.Lagoon;
      }
    }
  }
  const isLand = (x: number, y: number): boolean => inMap(x, y) && water[idx(x, y)] === Water.Land;

  // Two smoothing passes remove ragged single-tile noise from the coastline.
  for (let pass = 0; pass < 2; pass++) {
    const next = water.slice();
    for (let y = 1; y < N - 1; y++) {
      for (let x = 1; x < N - 1; x++) {
        let land = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && isLand(x + dx, y + dy)) land++;
        }
        const i = idx(x, y);
        if (water[i] === Water.Land && land <= 2) next[i] = Water.Sea;
        else if (water[i] !== Water.Land && land >= 6 && !inHarbor(x, y) && ridge(x, y) !== "inlet") next[i] = Water.Land;
      }
    }
    water.set(next);
  }

  /** Chebyshev distance from every land tile to the nearest water tile (0 on water). */
  const distanceToWater = (): Int16Array => {
    const dist = new Int16Array(N * N).fill(-1);
    const queue: number[] = [];
    for (let i = 0; i < water.length; i++) {
      if (water[i] !== Water.Land) {
        dist[i] = 0;
        queue.push(i);
      }
    }
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head]!;
      const x = i % N;
      const y = (i - x) / N;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (!inMap(nx, ny)) continue;
          const j = idx(nx, ny);
          if (dist[j] === -1) {
            dist[j] = dist[i]! + 1;
            queue.push(j);
          }
        }
      }
    }
    return dist;
  };

  const protectedWater = new Uint8Array(N * N);

  /** Carves a channel along a polyline with a width (radius) that may vary with progress. */
  const carve = (points: GridPos[], width: (t: number) => number, kind: Water, allow?: (x: number, y: number) => boolean): void => {
    for (let p = 0; p < points.length; p++) {
      const pt = points[p]!;
      const w = width(points.length > 1 ? p / (points.length - 1) : 0);
      const r = Math.ceil(w);
      for (let y = Math.floor(pt.y - r); y <= Math.ceil(pt.y + r); y++) {
        for (let x = Math.floor(pt.x - r); x <= Math.ceil(pt.x + r); x++) {
          if (!inMap(x, y) || inKeepout(x, y)) continue;
          if (Math.hypot(x - pt.x, y - pt.y) > w) continue;
          if (allow && !allow(x, y)) continue;
          const i = idx(x, y);
          if (water[i] === Water.Land) water[i] = kind;
        }
      }
    }
  };

  /** A meandering walk from `from` to `to` that steers around the Kontor. */
  const meander = (from: GridPos, to: GridPos, wiggle: number, maxSteps = 4 * N): GridPos[] => {
    const points: GridPos[] = [{ ...from }];
    let x = from.x;
    let y = from.y;
    let dir = Math.atan2(to.y - y, to.x - x);
    const phase = range(0, Math.PI * 2);
    const freq = range(0.12, 0.24);
    for (let step = 0; step < maxSteps; step++) {
      const toGoal = Math.atan2(to.y - y, to.x - x);
      const remaining = Math.hypot(to.x - x, to.y - y);
      if (remaining < 1) break;
      // Meanders fade as the walk closes in on its goal, so it always arrives.
      const fade = Math.min(1, remaining / 8);
      let want = toGoal + Math.sin(step * freq + phase) * wiggle * fade + (rand() - 0.5) * 0.5 * fade;
      const kd = Math.hypot(x - keepoutCentre.x, y - keepoutCentre.y);
      if (kd < 12) {
        const away = Math.atan2(y - keepoutCentre.y, x - keepoutCentre.x);
        const push = smoothstep(12, 6, kd);
        want = Math.atan2(Math.sin(want) * (1 - push) + Math.sin(away) * push, Math.cos(want) * (1 - push) + Math.cos(away) * push);
      }
      let turn = Math.atan2(Math.sin(want - dir), Math.cos(want - dir));
      turn = Math.max(-0.45, Math.min(0.45, turn));
      dir += turn;
      x += Math.cos(dir) * 0.7;
      y += Math.sin(dir) * 0.7;
      points.push({ x, y });
    }
    points.push({ ...to });
    return points;
  };

  /** A random land tile at least `minCoast` tiles from any water and clear of the Kontor. */
  const inlandPoint = (dist: Int16Array, minCoast: number, accept: (x: number, y: number) => boolean): GridPos | null => {
    for (let tries = 0; tries < 400; tries++) {
      const x = int(2, N - 3);
      const y = int(2, N - 3);
      if (dist[idx(x, y)]! >= minCoast && !inKeepout(x, y) && accept(x, y)) return { x, y };
    }
    return null;
  };

  // --- Style features
  if (shape === "fjord") carveFjords();
  else if (shape === "delta") carveDelta();
  else if (shape === "lagoon") {
    if (barrier) protectInlets();
    else carveLagoonPass();
  }
  else if (shape === "lake") carveLakes();
  else carveCapeBrooks();

  function carveFjords(): void {
    const count = int(4, 6) + (N > 72 ? 2 : 0) + (N >= 128 ? 2 : 0) + (N >= 160 ? 1 : 0);
    const base = range(0, Math.PI * 2);
    const carved: GridPos[] = [];
    /** Cuts a walk short where it would run into an earlier fjord. */
    const clip = (path: GridPos[], skip: number): GridPos[] => {
      for (let p = skip; p < path.length; p++) {
        if (carved.some((q) => Math.hypot(q.x - path[p]!.x, q.y - path[p]!.y) < 5)) return path.slice(0, p);
      }
      return path;
    };
    for (let f = 0; f < count; f++) {
      // Spread fjords around the north, east and west; never into the harbor.
      let a = base + (f / count) * Math.PI * 2 + range(-0.3, 0.3);
      a = Math.atan2(Math.sin(a), Math.cos(a));
      if (angleFromSouth(a) < 0.95) continue;
      // Walk outward from the island centre to find the coast in this direction.
      let cx = ecx;
      let cy = ecy;
      let seaRun = 0;
      for (let s = 0; s < N; s++) {
        cx += Math.cos(a);
        cy += Math.sin(a);
        if (!inMap(Math.round(cx), Math.round(cy))) break;
        seaRun = isLand(Math.round(cx), Math.round(cy)) ? 0 : seaRun + 1;
        if (seaRun >= 3) break;
      }
      const mouth = { x: cx, y: cy };
      const headAngle = a + Math.PI + range(-0.55, 0.55);
      const length = Math.hypot(mouth.x - ecx, mouth.y - ecy) * range(0.55, 0.9);
      let head = { x: mouth.x + Math.cos(headAngle) * length, y: mouth.y + Math.sin(headAngle) * length };
      const toKontor = Math.hypot(head.x - keepoutCentre.x, head.y - keepoutCentre.y);
      if (toKontor < 14) {
        const t = (14 - toKontor) / Math.max(1, length);
        head = { x: head.x + (mouth.x - head.x) * t, y: head.y + (mouth.y - head.y) * t };
      }
      const path = clip(meander(mouth, head, range(0.4, 0.9)), 6);
      if (path.length < 6) continue;
      const w0 = range(1.6, 2.6) * Math.min(1.25, scale);
      carve(path, (t) => w0 + (0.7 - w0) * t ** 1.2, Water.Fjord);
      // Some fjords fork into a side arm.
      if (rand() < 0.5 && path.length > 14) {
        const from = path[Math.floor(path.length * range(0.35, 0.6))]!;
        const armAngle = headAngle + (rand() < 0.5 ? -1 : 1) * range(0.6, 1.2);
        const armLength = length * range(0.3, 0.5);
        const end = { x: from.x + Math.cos(armAngle) * armLength, y: from.y + Math.sin(armAngle) * armLength };
        if (Math.hypot(end.x - keepoutCentre.x, end.y - keepoutCentre.y) >= 14) {
          const arm = clip(meander(from, end, range(0.3, 0.6)), 4);
          carve(arm, (t) => 1.2 - 0.5 * t, Water.Fjord);
          carved.push(...arm);
        }
      }
      carved.push(...path);
    }
  }

  function carveDelta(): void {
    const dist = distanceToWater();
    const apex = fromFrame(range(0.55, 0.66), deltaAngle + range(-0.1, 0.1));
    const opposite = deltaAngle + Math.PI + range(-0.7, 0.7);
    const want = fromFrame(range(0.4, 0.62), opposite);
    let source: GridPos | null = null;
    let best = Infinity;
    for (let y = 2; y < N - 2; y++) {
      for (let x = 2; x < N - 2; x++) {
        if (dist[idx(x, y)]! < 4 * scale || inKeepout(x, y)) continue;
        if (Math.hypot(x - keepoutCentre.x, y - keepoutCentre.y) < 14) continue;
        const d = Math.hypot(x - want.x, y - want.y);
        if (d < best) {
          best = d;
          source = { x, y };
        }
      }
    }
    if (!source) return;
    const main = meander(source, apex, range(0.6, 1));
    carve(main, (t) => (0.6 + 0.7 * t) * Math.min(1.25, scale), Water.River);
    // Distributaries fan out across the delta lobe, split again, and run into the sea.
    const arms = int(3, 5) + (N >= 128 ? 1 : 0);
    const fan = range(0.3, 0.5);
    for (let i = 0; i < arms; i++) {
      const raw = fromFrame(range(1.3, 1.45), deltaAngle - fan + (2 * fan * i) / (arms - 1) + range(-0.05, 0.05));
      const target = { x: Math.max(3, Math.min(N - 4, raw.x)), y: Math.max(3, Math.min(N - 4, raw.y)) };
      const arm = meander(apex, target, range(0.3, 0.7));
      carve(arm, () => range(0.75, 1.05), Water.River);
      if (rand() < 0.5 && arm.length > 10) {
        const k = Math.floor(arm.length * range(0.35, 0.6));
        const from = arm[k]!;
        const ahead = arm[Math.min(arm.length - 1, k + 8)]!;
        const turn = (rand() < 0.5 ? -1 : 1) * range(0.5, 0.9);
        const heading = Math.atan2(ahead.y - from.y, ahead.x - from.x) + turn;
        const len = Math.hypot(target.x - from.x, target.y - from.y);
        const end = {
          x: Math.max(3, Math.min(N - 4, from.x + Math.cos(heading) * len)),
          y: Math.max(3, Math.min(N - 4, from.y + Math.sin(heading) * len)),
        };
        carve(meander(from, end, 0.4), () => 0.7, Water.River);
      }
    }
    // Tributaries join from inland springs.
    const tributaries = int(1, 3) + (N >= 128 ? 1 : 0);
    for (let i = 0; i < tributaries; i++) {
      const spring = inlandPoint(dist, 4, (x, y) => {
        let near = Infinity;
        for (const p of main) near = Math.min(near, Math.hypot(p.x - x, p.y - y));
        return near > 9 * scale;
      });
      if (!spring) continue;
      const join = main[Math.floor(main.length * range(0.25, 0.7))]!;
      carve(meander(spring, join, range(0.5, 0.9)), (t) => 0.55 + 0.3 * t, Water.River);
    }
    // Oxbow ponds beside the main river.
    const oxbows = int(1, 3);
    for (let i = 0; i < oxbows; i++) {
      const k = Math.floor(main.length * range(0.3, 0.85));
      const p = main[k]!;
      const q = main[Math.min(main.length - 1, k + 2)]!;
      const along = Math.atan2(q.y - p.y, q.x - p.x);
      const off = (rand() < 0.5 ? -1 : 1) * range(3.5, 5);
      const ox = p.x + Math.cos(along + Math.PI / 2) * off;
      const oy = p.y + Math.sin(along + Math.PI / 2) * off;
      const rx = range(1.6, 2.6);
      const ry = range(0.8, 1.3);
      for (let y = Math.floor(oy - 3); y <= Math.ceil(oy + 3); y++) {
        for (let x = Math.floor(ox - 3); x <= Math.ceil(ox + 3); x++) {
          if (!isLand(x, y) || inKeepout(x, y)) continue;
          const dx = x - ox;
          const dy = y - oy;
          const u = (dx * Math.cos(along) + dy * Math.sin(along)) / rx;
          const v = (-dx * Math.sin(along) + dy * Math.cos(along)) / ry;
          if (u * u + v * v <= 1 && dist[idx(x, y)]! >= 2) water[idx(x, y)] = Water.Lake;
        }
      }
    }
  }

  function carveLagoonPass(): void {
    const main = basins[0];
    if (!main) return;
    const dir = lagoonAngle + range(-0.45, 0.45);
    const w = range(1.2, 1.9) * Math.min(1.2, scale);
    let x = main.x;
    let y = main.y;
    let seaRun = 0;
    const path: GridPos[] = [];
    for (let s = 0; s < 2 * N && seaRun < 3; s++) {
      x += Math.cos(dir) * 0.7;
      y += Math.sin(dir) * 0.7;
      const rx = Math.round(x);
      const ry = Math.round(y);
      if (!inMap(rx, ry) || Math.min(rx, ry, N - 1 - rx, N - 1 - ry) < 2) break;
      path.push({ x, y });
      const outside = basinDepth(rx, ry) > 1.2;
      seaRun = outside && water[idx(rx, ry)] === Water.Sea ? seaRun + 1 : 0;
    }
    carve(path, () => w, Water.Sea);
    for (const p of path) {
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const px = Math.round(p.x) + dx;
          const py = Math.round(p.y) + dy;
          if (inMap(px, py) && water[idx(px, py)] !== Water.Land) protectedWater[idx(px, py)] = 1;
        }
      }
    }
  }

  function protectInlets(): void {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (ridge(x + dx, y + dy) === "inlet" && water[idx(x, y)] !== Water.Land) protectedWater[idx(x, y)] = 1;
          }
        }
      }
    }
  }

  function carveLakes(): void {
    const dist = distanceToWater();
    const lakeNoise = valueNoise(4 * scale);
    const lakes: { x: number; y: number; r: number }[] = [];
    const count = int(3, 5) + (N > 72 ? 2 : 0) + (N >= 128 ? 2 : 0);
    for (let i = 0; i < count; i++) {
      let r = (i === 0 ? range(0.08, 0.12) : range(0.035, 0.07)) * N;
      let centre: GridPos | null = null;
      // Shrink a lake that finds no room rather than dropping it.
      for (let attempt = 0; attempt < 3 && !centre; attempt++) {
        if (attempt > 0) r *= 0.75;
        const size = r;
        centre = inlandPoint(dist, Math.max(4, Math.round(size * 0.6)), (x, y) =>
          lakes.every((l) => Math.hypot(l.x - x, l.y - y) > l.r + size + 4) && Math.hypot(x - kcx, y - kcy) > size + 12,
        );
      }
      if (!centre) continue;
      lakes.push({ ...centre, r });
      const rot = range(0, Math.PI);
      const stretch = range(0.55, 1);
      const rx = r;
      const ry = r * stretch;
      const reach = Math.ceil(r * 1.5);
      for (let y = centre.y - reach; y <= centre.y + reach; y++) {
        for (let x = centre.x - reach; x <= centre.x + reach; x++) {
          if (!isLand(x, y) || inKeepout(x, y) || dist[idx(x, y)]! < 3) continue;
          const dx = x - centre.x;
          const dy = y - centre.y;
          const u = (dx * Math.cos(rot) + dy * Math.sin(rot)) / rx;
          const v = (-dx * Math.sin(rot) + dy * Math.cos(rot)) / ry;
          if (Math.hypot(u, v) < 1 + lakeNoise(x, y) * 0.35) water[idx(x, y)] = Water.Lake;
        }
      }
      // The largest lake often keeps a small wooded island.
      if (i === 0 && rand() < 0.6) {
        const a = range(0, Math.PI * 2);
        const ix = centre.x + Math.cos(a) * r * 0.3;
        const iy = centre.y + Math.sin(a) * r * 0.3 * stretch;
        const ir = range(1.2, 2);
        for (let y = Math.floor(iy - 3); y <= Math.ceil(iy + 3); y++) {
          for (let x = Math.floor(ix - 3); x <= Math.ceil(ix + 3); x++) {
            if (inMap(x, y) && water[idx(x, y)] === Water.Lake && Math.hypot(x - ix, y - iy) <= ir) {
              water[idx(x, y)] = Water.Land;
            }
          }
        }
      }
    }
    // Streams link neighbouring lakes; only the first chain drains to the sea.
    for (let i = 1; i < lakes.length; i++) {
      const a = lakes[i]!;
      let nearest = lakes[0]!;
      for (let j = 0; j < i; j++) {
        if (Math.hypot(lakes[j]!.x - a.x, lakes[j]!.y - a.y) < Math.hypot(nearest.x - a.x, nearest.y - a.y)) nearest = lakes[j]!;
      }
      if (Math.hypot(nearest.x - a.x, nearest.y - a.y) < 0.4 * N && rand() < 0.7) {
        carve(meander(a, nearest, range(0.4, 0.8)), () => 0.6, Water.River, (x, y) => dist[idx(x, y)]! >= 2);
      }
    }
    const outflow = lakes[int(0, Math.max(0, lakes.length - 1))];
    if (!outflow) return;
    let mouth: GridPos | null = null;
    let best = Infinity;
    for (let y = 1; y < N - 1; y++) {
      for (let x = 1; x < N - 1; x++) {
        if (water[idx(x, y)] !== Water.Sea || inKeepout(x, y) || Math.abs(x - kcx) <= HARBOR_HALF_WIDTH + 2) continue;
        const d = Math.hypot(x - outflow.x, y - outflow.y);
        if (d < best) {
          best = d;
          mouth = { x, y };
        }
      }
    }
    if (mouth) carve(meander(outflow, mouth, range(0.5, 0.9)), (t) => 0.6 + 0.4 * t, Water.River);
  }

  /** Kapland: one or two short brooks run from the uplands down into the coves. */
  function carveCapeBrooks(): void {
    const dist = distanceToWater();
    const brooks = int(1, 2) + (N >= 128 ? 1 : 0);
    for (let i = 0; i < brooks; i++) {
      const spring = inlandPoint(dist, Math.max(5, Math.round(5 * scale)), () => true);
      if (!spring) continue;
      let mouth: GridPos | null = null;
      let best = Infinity;
      for (let y = 1; y < N - 1; y++) {
        for (let x = 1; x < N - 1; x++) {
          if (water[idx(x, y)] !== Water.Sea || inKeepout(x, y) || Math.abs(x - kcx) <= HARBOR_HALF_WIDTH + 2) continue;
          const d = Math.hypot(x - spring.x, y - spring.y);
          if (d < best) {
            best = d;
            mouth = { x, y };
          }
        }
      }
      if (mouth && best < 0.35 * N) carve(meander(spring, mouth, range(0.5, 0.9)), (t) => 0.55 + 0.35 * t, Water.River);
    }
  }

  // --- Offshore islets: skerries off fjords, sandy cays elsewhere.
  {
    const dist = distanceToSeaFromLand();
    const count =
      shape === "fjord" ? int(10, 18) * scale : shape === "lagoon" ? int(2, 6) : shape === "lake" ? int(0, 3) : int(0, 2);
    const isletNoise = valueNoise(2.5);
    for (let i = 0; i < count; i++) {
      for (let tries = 0; tries < 40; tries++) {
        const x = int(3, N - 4);
        const y = int(3, N - 4);
        const d = dist[idx(x, y)]!;
        if (water[idx(x, y)] !== Water.Sea || d < 3 || d > (shape === "fjord" ? 7 : 6)) continue;
        if (Math.abs(x - kcx) <= HARBOR_HALF_WIDTH + 4 && y >= ky - 3) continue;
        const r = range(0.7, shape === "fjord" ? 2 : 2.4);
        for (let yy = y - 3; yy <= y + 3; yy++) {
          for (let xx = x - 3; xx <= x + 3; xx++) {
            if (!inMap(xx, yy) || Math.min(xx, yy, N - 1 - xx, N - 1 - yy) < 2) continue;
            if (Math.hypot(xx - x, yy - y) <= r + isletNoise(xx, yy) * 0.6 && water[idx(xx, yy)] === Water.Sea) {
              water[idx(xx, yy)] = Water.Land;
            }
          }
        }
        break;
      }
    }
  }

  /** Water-side distance to the nearest land tile (0 on land). */
  function distanceToSeaFromLand(): Int16Array {
    const dist = new Int16Array(N * N).fill(-1);
    const queue: number[] = [];
    for (let i = 0; i < water.length; i++) {
      if (water[i] === Water.Land) {
        dist[i] = 0;
        queue.push(i);
      }
    }
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head]!;
      const x = i % N;
      const y = (i - x) / N;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!inMap(x + dx, y + dy)) continue;
          const j = idx(x + dx, y + dy);
          if (dist[j] === -1) {
            dist[j] = dist[i]! + 1;
            queue.push(j);
          }
        }
      }
    }
    for (let i = 0; i < dist.length; i++) if (dist[i] === -1) dist[i] = 99;
    return dist;
  }

  // --- Hard harbor guarantees
  const enforceHarbor = (): void => {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = idx(x, y);
        if (inHarbor(x, y)) {
          water[i] = Water.Sea;
          protectedWater[i] = 1;
        } else if (inKontor(x, y) || inStarterMeadow(x, y)) {
          water[i] = Water.Land;
        }
      }
    }
  };
  enforceHarbor();

  // --- Tidy tiny bits, then join larger land pieces to the mainland with sand bars.
  const fords = new Uint8Array(N * N);
  const components = (): { label: Int32Array; sizes: number[] } => {
    const label = new Int32Array(N * N).fill(-1);
    const sizes: number[] = [];
    for (let start = 0; start < label.length; start++) {
      if (water[start] !== Water.Land || label[start] !== -1) continue;
      const id = sizes.length;
      const stack = [start];
      label[start] = id;
      let size = 0;
      while (stack.length > 0) {
        const i = stack.pop()!;
        size++;
        const x = i % N;
        const y = (i - x) / N;
        for (const [nx, ny] of [
          [x + 1, y],
          [x - 1, y],
          [x, y + 1],
          [x, y - 1],
        ] as const) {
          if (!isLand(nx, ny)) continue;
          const j = idx(nx, ny);
          if (label[j] === -1) {
            label[j] = id;
            stack.push(j);
          }
        }
      }
      sizes.push(size);
    }
    return { label, sizes };
  };

  // Fill one- and two-tile ponds, drop one- and two-tile specks.
  {
    const seen = new Uint8Array(N * N);
    for (let start = 0; start < water.length; start++) {
      if (water[start] === Water.Land || seen[start]) continue;
      const stack = [start];
      const body: number[] = [];
      seen[start] = 1;
      let open = false;
      while (stack.length > 0) {
        const i = stack.pop()!;
        body.push(i);
        const x = i % N;
        const y = (i - x) / N;
        if (x === 0 || y === 0 || x === N - 1 || y === N - 1) open = true;
        for (const [nx, ny] of [
          [x + 1, y],
          [x - 1, y],
          [x, y + 1],
          [x, y - 1],
        ] as const) {
          if (!inMap(nx, ny)) continue;
          const j = idx(nx, ny);
          if (water[j] !== Water.Land && !seen[j]) {
            seen[j] = 1;
            stack.push(j);
          }
        }
      }
      if (!open && body.length < 3) for (const i of body) water[i] = Water.Land;
    }
    const { label, sizes } = components();
    for (let i = 0; i < water.length; i++) {
      if (water[i] === Water.Land && sizes[label[i]!]! < 3) water[i] = Water.Sea;
    }
  }

  // Should the Kontor's land not be the mainland, raise an isthmus to the largest land mass.
  {
    const { label, sizes } = components();
    const mainId = label[idx(kcx, kcy)]!;
    let largest = mainId;
    for (let c = 0; c < sizes.length; c++) if (sizes[c]! > sizes[largest]!) largest = c;
    if (largest !== mainId) {
      const parent = new Int32Array(N * N).fill(-2);
      const queue: number[] = [];
      for (let i = 0; i < label.length; i++) {
        if (label[i] === mainId) {
          parent[i] = -1;
          queue.push(i);
        }
      }
      let hit = -1;
      for (let head = 0; head < queue.length && hit < 0; head++) {
        const i = queue[head]!;
        const x = i % N;
        const y = (i - x) / N;
        for (const [nx, ny] of [
          [x + 1, y],
          [x - 1, y],
          [x, y + 1],
          [x, y - 1],
        ] as const) {
          if (!inMap(nx, ny) || Math.min(nx, ny, N - 1 - nx, N - 1 - ny) < 2) continue;
          const j = idx(nx, ny);
          if (parent[j] !== -2 || inHarbor(nx, ny)) continue;
          parent[j] = i;
          if (label[j] === largest) {
            hit = j;
            break;
          }
          queue.push(j);
        }
      }
      for (let k = hit; k >= 0; k = parent[k]!) {
        const x = k % N;
        const y = (k - x) / N;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (inMap(x + dx, y + dy) && !inHarbor(x + dx, y + dy) && !protectedWater[idx(x + dx, y + dy)]) {
              water[idx(x + dx, y + dy)] = Water.Land;
            }
          }
        }
      }
    }
  }

  const minBridged = Math.round(20 * scale);
  for (let round = 0; round < 16; round++) {
    const { label, sizes } = components();
    const mainId = label[idx(kcx, kcy)]!;
    const parent = new Int32Array(N * N).fill(-2);
    const depth = new Uint8Array(N * N);
    const queue: number[] = [];
    for (let i = 0; i < label.length; i++) {
      if (label[i] === mainId) {
        parent[i] = -1;
        queue.push(i);
      }
    }
    const joined = new Set<number>();
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head]!;
      if (depth[i]! >= 4) continue;
      const x = i % N;
      const y = (i - x) / N;
      for (const [nx, ny] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ] as const) {
        if (!inMap(nx, ny)) continue;
        const j = idx(nx, ny);
        if (parent[j] !== -2) continue;
        if (water[j] === Water.Land) {
          const comp = label[j]!;
          if (comp === mainId || joined.has(comp) || sizes[comp]! < minBridged) continue;
          // Lay a sand bar back along the search path.
          joined.add(comp);
          for (let k = i; k >= 0 && water[k] !== Water.Land; k = parent[k]!) {
            water[k] = Water.Land;
            fords[k] = 1;
          }
          continue;
        }
        if (protectedWater[j] || inKeepout(nx, ny)) continue;
        parent[j] = i;
        depth[j] = depth[i]! + 1;
        queue.push(j);
      }
    }
    if (joined.size === 0) break;
  }
  enforceHarbor();

  // --- Terrain typing
  const ocean = new Uint8Array(N * N);
  {
    const queue: number[] = [];
    for (let k = 0; k < N; k++) {
      for (const i of [idx(k, 0), idx(k, N - 1), idx(0, k), idx(N - 1, k)]) {
        if (water[i] !== Water.Land && !ocean[i]) {
          ocean[i] = 1;
          queue.push(i);
        }
      }
    }
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head]!;
      const x = i % N;
      const y = (i - x) / N;
      for (const [nx, ny] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ] as const) {
        if (!inMap(nx, ny)) continue;
        const j = idx(nx, ny);
        if (water[j] !== Water.Land && !ocean[j]) {
          ocean[j] = 1;
          queue.push(j);
        }
      }
    }
  }
  // Land distance to the ocean shore and to any water.
  const oceanDistance = new Int16Array(N * N).fill(99);
  {
    const queue: number[] = [];
    for (let i = 0; i < water.length; i++) {
      if (ocean[i]) {
        oceanDistance[i] = 0;
        queue.push(i);
      }
    }
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head]!;
      const x = i % N;
      const y = (i - x) / N;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!inMap(x + dx, y + dy)) continue;
          const j = idx(x + dx, y + dy);
          if (oceanDistance[j]! > oceanDistance[i]! + 1) {
            oceanDistance[j] = oceanDistance[i]! + 1;
            queue.push(j);
          }
        }
      }
    }
  }
  const waterDistance = distanceToWater();
  const landDistance = distanceToSeaFromLand();

  const terrain: TerrainType[] = new Array<TerrainType>(N * N);
  // Sandy coasts on the largest charts widen with the map so they keep their character;
  // rocky fjord shores stay rocky.
  const beachScale = N >= 128 && spec.beach >= 1 ? N / 96 : 1;
  const beachNoise = valueNoise(6 * scale);
  const depthNoise = valueNoise(4 * scale);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = idx(x, y);
      const kind = water[i]!;
      if (kind !== Water.Land) {
        const d = landDistance[i]!;
        let deep: boolean;
        if (kind === Water.Lagoon || (kind === Water.River && d < 3)) deep = false;
        else if (kind === Water.Fjord) deep = d >= 2;
        else if (kind === Water.Lake) deep = d >= 3;
        else deep = d + depthNoise(x, y) * 1.2 >= 3.2;
        // Inside the lagoon the water stays shallow right up to its pass.
        if (kind === Water.Sea && shape === "lagoon" && basinDepth(x, y) < 1.1) deep = false;
        terrain[i] = deep ? "deep_water" : "shallow_water";
        continue;
      }
      const beach = (spec.beach + beachNoise(x, y) * spec.beachVariation) * beachScale;
      const shore = oceanDistance[i]!;
      terrain[i] = fords[i] || shore <= beach ? "sand" : "grass";
    }
  }
  // River mouths and delta lowlands carry sand banks.
  const deltaMouth = fromFrame(1, deltaAngle);
  if (shape === "delta") {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = idx(x, y);
        if (terrain[i] !== "grass" || waterDistance[i]! > 1) continue;
        if (Math.hypot(x - deltaMouth.x, y - deltaMouth.y) > 16 * scale) continue;
        let river = false;
        for (let dy = -1; dy <= 1 && !river; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (inMap(x + dx, y + dy) && water[idx(x + dx, y + dy)] === Water.River) river = true;
          }
        }
        if (river && beachNoise(x * 1.7, y * 1.7) > -0.2) terrain[i] = "sand";
      }
    }
  }

  // Forest stands: smooth clustered noise plus style-specific terrain preferences,
  // thresholded at a quantile so every island gets a dependable share of timber.
  const stands = fbm(11 * scale, 3);
  // The village green around the starter meadow fades out organically instead of in a rectangle.
  const greenEdge = valueNoise(3 * scale);
  const onVillageGreen = (x: number, y: number): boolean =>
    Math.hypot((x - kcx) / 8.5, (y - (ky - 3.5)) / 6) < 1 + greenEdge(x, y) * 0.25;
  const clearings = valueNoise(22 * scale);
  const forestScore = new Float32Array(N * N).fill(-Infinity);
  const candidates: number[] = [];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = idx(x, y);
      if (terrain[i] !== "grass" || onVillageGreen(x, y) || inKontor(x, y)) continue;
      const wd = Math.min(waterDistance[i]!, 8);
      let f = stands(x, y) - 0.6 * Math.max(0, clearings(x, y) - 0.25);
      if (shape === "fjord") f += 0.05 * wd;
      else if (shape === "delta") {
        // Wooded uplands far from the mouth, open water meadows along the channels.
        f += 0.7 * smoothstep(10 * scale, 34 * scale, Math.hypot(x - deltaMouth.x, y - deltaMouth.y));
        if (wd >= 2 && wd <= 3) f -= 0.2;
      }
      else if (shape === "lagoon") f += 0.05 * Math.min(oceanDistance[i]!, 8);
      else if (shape === "cape") {
        // Copses cluster out on the capes; the rolling heartland stays open meadow.
        const ex = (x - ecx) / erx;
        const ey = (y - ecy) / ery;
        f += 0.9 * smoothstep(0.75, 1.35, Math.hypot(ex * cosT + ey * sinT, -ex * sinT + ey * cosT));
      }
      else {
        let nearLake = false;
        for (let dy = -3; dy <= 3 && !nearLake; dy++) {
          for (let dx = -3; dx <= 3; dx++) {
            if (inMap(x + dx, y + dy) && water[idx(x + dx, y + dy)] === Water.Lake) {
              nearLake = true;
              break;
            }
          }
        }
        if (nearLake) f += 0.3;
      }
      forestScore[i] = f;
      candidates.push(i);
    }
  }
  if (candidates.length > 0) {
    const share = Math.max(0.12, Math.min(0.55, spec.forest + range(-0.04, 0.04)));
    const sorted = candidates.map((i) => forestScore[i]!).sort((a, b) => a - b);
    const threshold = sorted[Math.min(sorted.length - 1, Math.floor((1 - share) * sorted.length))]!;
    for (const i of candidates) if (forestScore[i]! >= threshold) terrain[i] = "forest";
  }
  // Soften stand edges: drop lone trees, close small gaps inside woods.
  {
    const next = terrain.slice();
    for (let y = 1; y < N - 1; y++) {
      for (let x = 1; x < N - 1; x++) {
        const i = idx(x, y);
        if (terrain[i] !== "forest" && terrain[i] !== "grass") continue;
        let trees = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && terrain[idx(x + dx, y + dy)] === "forest") trees++;
        }
        if (terrain[i] === "forest" && trees === 0) next[i] = "grass";
        else if (terrain[i] === "grass" && trees >= 7 && !onVillageGreen(x, y) && !inKontor(x, y)) next[i] = "forest";
      }
    }
    for (let i = 0; i < terrain.length; i++) terrain[i] = next[i]!;
  }

  // Woodland guarantee: a full-speed woodcutter site well inside the starting territory.
  const treesAround = (ax: number, ay: number): number => {
    const cx = ax + 0.5;
    const cy = ay + 0.5;
    let trees = 0;
    for (let ty = Math.floor(cy - 6); ty <= Math.ceil(cy + 6); ty++) {
      for (let tx = Math.floor(cx - 6); tx <= Math.ceil(cx + 6); tx++) {
        if (tx >= ax && tx < ax + 2 && ty >= ay && ty < ay + 2) continue;
        if (Math.hypot(tx - cx, ty - cy) > 6.25 || !inMap(tx, ty)) continue;
        if (terrain[idx(tx, ty)] === "forest") trees++;
      }
    }
    return trees;
  };
  const isLandTerrain = (t: TerrainType | undefined): boolean => t === "sand" || t === "grass" || t === "forest";
  const goodWoodSite = (): boolean => {
    for (let ay = kcy - 17; ay <= kcy + 1; ay++) {
      for (let ax = kcx - 17; ax <= kcx + 16; ax++) {
        if (Math.hypot(ax + 0.5 - kcx, ay + 0.5 - kcy) > 15) continue;
        let ok = true;
        for (let dy = 0; dy < 2 && ok; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const x = ax + dx;
            const y = ay + dy;
            if (!inMap(x, y) || !isLandTerrain(terrain[idx(x, y)]) || inKontor(x, y) || (x === kcx && y < ky && y >= ky - 4)) {
              ok = false;
              break;
            }
          }
        }
        if (ok && treesAround(ax, ay) >= 20) return true;
      }
    }
    return false;
  };
  if (!goodWoodSite()) {
    // Grow a natural stand on the meadow with the most land nearby, north of the Kontor.
    let best: GridPos | null = null;
    let bestScore = -Infinity;
    for (let y = kcy - 14; y <= kcy - 6; y++) {
      for (let x = kcx - 12; x <= kcx + 12; x++) {
        const d = Math.hypot(x - kcx, y - kcy);
        if (d < 8 || d > 13 || !inMap(x, y) || inStarterMeadow(x, y)) continue;
        let land = 0;
        for (let dy = -4; dy <= 4; dy++) {
          for (let dx = -4; dx <= 4; dx++) if (inMap(x + dx, y + dy) && terrain[idx(x + dx, y + dy)] === "grass") land++;
        }
        const score = land + range(0, 6);
        if (score > bestScore) {
          bestScore = score;
          best = { x, y };
        }
      }
    }
    if (best) {
      const edge = valueNoise(2.5);
      for (let y = best.y - 7; y <= best.y + 7; y++) {
        for (let x = best.x - 7; x <= best.x + 7; x++) {
          if (!inMap(x, y) || terrain[idx(x, y)] !== "grass" || inStarterMeadow(x, y) || inKontor(x, y)) continue;
          if (x === kcx && y >= ky - 4) continue;
          if (Math.hypot(x - best.x, y - best.y) <= 5 + edge(x, y) * 1.3) terrain[idx(x, y)] = "forest";
        }
      }
    }
  }

  // The starter meadow and the Kontor ground stay open.
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = idx(x, y);
      if (inStarterMeadow(x, y)) terrain[i] = "grass";
      else if (inKontor(x, y) && terrain[i] === "forest") terrain[i] = "grass";
    }
  }

  const tiles: Tile[] = [];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const t = terrain[idx(x, y)]!;
      tiles.push({
        x,
        y,
        terrain: t,
        elevation: t === "deep_water" || t === "shallow_water" ? 0 : t === "sand" ? 1 : 2,
        variant: Math.floor(rand() * 4),
        buildingId: null,
      });
    }
  }

  const starterRoadPositions: GridPos[] = [];
  for (let step = 1; step <= 4; step++) starterRoadPositions.push({ x: kcx, y: ky - step });

  return {
    width: N,
    height: N,
    tiles,
    kontorPos: { x: kx, y: ky },
    starterRoadPositions,
    rngState,
  };
}
