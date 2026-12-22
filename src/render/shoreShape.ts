import type { GameState } from "../engine/types.ts";

/** Samples per tile. Tile centres fall on samples. */
const DETAIL = 4;

export type Noise = (x: number, y: number, seed: number) => number;

/** Signed distance to one kind of ground in tiles, positive inside it. */
export type Shape = (x: number, z: number) => number;

/** Squared distance along one line to the lower envelope of its parabolas. */
function sweep(line: Float64Array, n: number, at: Int32Array, from: Float64Array, out: Float64Array): void {
  let last = 0;
  at[0] = 0;
  from[0] = -Infinity;
  for (let q = 1; q < n; q++) {
    for (;;) {
      const p = at[last]!;
      const cross = 0.5 * (p + q + (line[q]! - line[p]!) / (q - p));
      if (cross > from[last]!) {
        last++;
        at[last] = q;
        from[last] = cross;
        break;
      }
      last--;
    }
  }
  let k = 0;
  for (let q = 0; q < n; q++) {
    while (k < last && from[k + 1]! < q) k++;
    const p = at[k]!;
    out[q] = line[p]! + (q - p) * (q - p);
  }
}

function distances(inside: Uint8Array, cols: number, rows: number): Float32Array {
  const n = Math.max(cols, rows);
  const line = new Float64Array(n);
  const out = new Float64Array(n);
  const at = new Int32Array(n);
  const from = new Float64Array(n);
  const d = new Float64Array(cols * rows);
  for (let x = 0; x < cols; x++) {
    for (let y = 0; y < rows; y++) line[y] = inside[y * cols + x] ? 0 : 1e9;
    sweep(line, rows, at, from, out);
    for (let y = 0; y < rows; y++) d[y * cols + x] = out[y]!;
  }
  const result = new Float32Array(cols * rows);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) line[x] = d[y * cols + x]!;
    sweep(line, cols, at, from, out);
    for (let x = 0; x < cols; x++) result[y * cols + x] = Math.min(8, Math.sqrt(out[x]!) / DETAIL);
  }
  return result;
}

function blur(src: Float32Array, cols: number, rows: number, radius: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const share = 1 / (radius * 2 + 1);
  const pass = (from: Float32Array, to: Float32Array, lines: number, n: number, line: number, step: number) => {
    for (let l = 0; l < lines; l++) {
      const o = l * line;
      let sum = from[o]! * radius;
      for (let k = 0; k <= radius; k++) sum += from[o + Math.min(n - 1, k) * step]!;
      for (let k = 0; k < n; k++) {
        to[o + k * step] = sum * share;
        sum += from[o + Math.min(n - 1, k + radius + 1) * step]! - from[o + Math.max(0, k - radius) * step]!;
      }
    }
  };
  pass(src, tmp, rows, cols, cols, 1);
  pass(tmp, out, cols, rows, 1, cols);
  return out;
}

/** The larger value, with a rounded crease where both are close. */
function softMax(a: number, b: number, k: number): number {
  const h = Math.max(0, k - Math.abs(a - b)) / k;
  return Math.max(a, b) + h * h * k * 0.25;
}

interface Outline {
  /** Blur radius in tiles. Larger values forget more of the tile grid. */
  round: number;
  /** Height of the bays and spits in tiles. */
  sway: number;
  /** How far tile centres stay inside and outside, in tiles. Without it the outline runs free. */
  keep?: { inside: number; outside: (tileX: number, tileY: number) => number };
  seed: number;
}

/**
 * Turns a tile mask into a hand-drawn outline. The outline always runs between
 * the centres of inner and outer tiles, so whatever stands on a tile keeps its ground.
 */
function outline(w: number, h: number, mask: (i: number) => boolean, noise: Noise, look: Outline): Shape {
  const cols = (w - 1) * DETAIL + 1;
  const rows = (h - 1) * DETAIL + 1;
  const count = cols * rows;
  const inner = new Uint8Array(count);
  const outer = new Uint8Array(count);
  for (let j = 0; j < rows; j++) {
    const y0 = Math.floor(j / DETAIL);
    const y1 = Math.ceil(j / DETAIL);
    for (let i = 0; i < cols; i++) {
      const x0 = Math.floor(i / DETAIL);
      const x1 = Math.ceil(i / DETAIL);
      const n = +mask(y0 * w + x0) + +mask(y0 * w + x1) + +mask(y1 * w + x0) + +mask(y1 * w + x1);
      if (n === 4) inner[j * cols + i] = 1;
      else if (n === 0) outer[j * cols + i] = 1;
    }
  }
  const toInner = distances(inner, cols, rows);
  const toOuter = distances(outer, cols, rows);
  let field = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const v = (toOuter[i]! - toInner[i]!) / 2;
    field[i] = Math.abs(v) < 0.5 ? v : v * 2 - Math.sign(v) * 0.5;
  }
  const radius = Math.max(1, Math.round((look.round * DETAIL) / 2));
  for (let k = 0; k < 3; k++) field = blur(field, cols, rows, radius) as Float32Array<ArrayBuffer>;

  const { keep, seed, sway } = look;
  for (let j = 0; j < rows; j++) {
    const z = j / DETAIL;
    for (let i = 0; i < cols; i++) {
      const p = j * cols + i;
      if (toInner[p]! > 3 || toOuter[p]! > 3) continue;
      const x = i / DETAIL;
      let v = field[p]!;
      v += sway * ((noise(x * 0.12, z * 0.12, seed) - 0.5) * 0.9 + (noise(x * 0.31, z * 0.31, seed + 5) - 0.5) * 0.8);
      if (keep) {
        const outside = keep.outside(Math.round(x), Math.round(z));
        // Rounding eats headlands and islets. Give back an uneven part of what it took.
        const inside = keep.inside + 0.45 * noise(x * 0.42, z * 0.42, seed + 23);
        v = softMax(v, inside - toInner[p]!, 0.25);
        v = -softMax(-v, outside - toOuter[p]!, 0.25);
      }
      // Small nooks come last. They also break up the stretches held by a limit.
      v += (noise(x * 0.68, z * 0.68, seed + 11) - 0.5) * 0.32 + (noise(x * 1.45, z * 1.45, seed + 17) - 0.5) * 0.13;
      field[p] = v;
    }
  }

  // A quadratic spline has no creases, so the outline bends without corners.
  return (x, z) => {
    const gx = Math.max(0, Math.min(cols - 1, x * DETAIL));
    const gz = Math.max(0, Math.min(rows - 1, z * DETAIL));
    const cx = Math.round(gx);
    const cz = Math.round(gz);
    const fx = gx - cx;
    const fz = gz - cz;
    const x0 = Math.max(0, cx - 1);
    const x2 = Math.min(cols - 1, cx + 1);
    const ax = 0.5 * (0.5 - fx) * (0.5 - fx);
    const bx = 0.75 - fx * fx;
    const ex = 0.5 * (0.5 + fx) * (0.5 + fx);
    const row = (r: number) => field[r * cols + x0]! * ax + field[r * cols + cx]! * bx + field[r * cols + x2]! * ex;
    return (
      row(Math.max(0, cz - 1)) * 0.5 * (0.5 - fz) * (0.5 - fz) +
      row(cz) * (0.75 - fz * fz) +
      row(Math.min(rows - 1, cz + 1)) * 0.5 * (0.5 + fz) * (0.5 + fz)
    );
  };
}

export interface ShoreShape {
  /** Dry land. */
  land: Shape;
  /** Grass and forest. */
  meadow: Shape;
  /** Deep water. */
  deep: Shape;
}

/** Outlines of an island: its waterline, the edge of its meadows and the drop to deep water. */
export function shapeShore(state: GameState, waterRatio: Float32Array, noise: Noise): ShoreShape {
  const { mapWidth: w, mapHeight: h, tiles, seed } = state;
  const kind = (i: number) => tiles[i]!.terrain;
  const water = (i: number) => kind(i) === "shallow_water" || kind(i) === "deep_water";
  return {
    land: outline(w, h, (i) => !water(i), noise, {
      round: 1.6,
      sway: 1.15,
      seed: seed + 503,
      keep: {
        inside: 0.3,
        // Small nooks move the line by up to 0.23 more, and no water tile may silt up.
        outside: (x, y) => 0.33 + 0.1 * Math.max(0, Math.min(1, (0.42 - waterRatio[y * w + x]!) / 0.12)),
      },
    }),
    meadow: outline(w, h, (i) => kind(i) === "grass" || kind(i) === "forest", noise, {
      round: 1.6,
      sway: 1,
      seed: seed + 541,
      keep: { inside: 0.1, outside: () => 0.12 },
    }),
    deep: outline(w, h, (i) => kind(i) === "deep_water", noise, { round: 2.6, sway: 3.4, seed: seed + 577 }),
  };
}
