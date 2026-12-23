import * as THREE from "#island-scene";
import { createLocalRng, StaticMeshBuilder } from "./threeIndustryGeo.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

/**
 * Parts for the buildings in the bay: the council's landmarks and the floating exhibition.
 *
 * Every shape carries texture coordinates in tiles, so a stone or a plank has the same size everywhere,
 * and the grain of the wood runs along each beam. Edges are bevelled, round things are round, and
 * `settle` darkens the corners the sky does not reach.
 */

export type V3 = readonly [x: number, y: number, z: number];
export type V2 = readonly [number, number];
type Mat = THREE.Material;
/** Multiplies the paint of a material, in linear light. */
export type Tint = readonly [r: number, g: number, b: number];

const TURN = Math.PI * 2;
const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgb = (hex: number): Tint => [linear(((hex >> 16) & 255) / 255), linear(((hex >> 8) & 255) / 255), linear((hex & 255) / 255)];
const CREAM = rgb(0xf7eed8);
/** Cream woodwork takes any colour. This is the tint that turns `pennantCream` into `hex`. */
export function paint(hex: number): Tint {
  const c = rgb(hex);
  return [c[0] / CREAM[0], c[1] / CREAM[1], c[2] / CREAM[2]];
}
export const shade = (t: Tint, by: number): Tint => [t[0] * by, t[1] * by, t[2] * by];

/** Aged brass. The plain gold of the bank is brighter and suits small knobs only. */
export const BRASS: Tint = [0.86, 0.8, 0.72];
export const BRONZE: Tint = [0.5, 0.36, 0.26];
/** Dressed stone without joints, for everything that is carved from one block. Goes on `pennantCream`. */
export const CARVED: Tint = [0.8, 0.77, 0.72];
/** Cast iron with a coat of dark green paint. Goes on `pennantCream`. */
const LAMP_GREEN: Tint = [0.05, 0.085, 0.075];
/** Weathered piles and beams. */
export const DRIFTWOOD: Tint = [1.5, 1.42, 1.32];
/** Turns the pale masonry into brick. */
export const BRICK: Tint = [0.86, 0.44, 0.34];

export interface Put {
  pos?: V3;
  rot?: V3;
  scale?: number | V3;
  tint?: Tint;
  /** `grain` follows the longest side, `world` lines courses up across parts, `keep` trusts the shape. `lit` is a plain bright pane. */
  uv?: "grain" | "world" | "keep" | "lit";
  /** Repeats the artwork more often than once per tile. */
  tile?: number;
}

// ---------------------------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------------------------

class Shape {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];
  readonly index: number[] = [];

  vertex(p: V3, n: V3, u: number, v: number, c: Tint = [1, 1, 1]): number {
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n[0] / l, n[1] / l, n[2] / l);
    this.uv.push(u, v);
    this.col.push(c[0], c[1], c[2]);
    return this.pos.length / 3 - 1;
  }

  /** The corner order is free: the normals say which side is visible. */
  face(a: number, b: number, c: number): void {
    const { pos: p, nor: n } = this;
    const [i, j, k] = [a * 3, b * 3, c * 3];
    const ux = p[j]! - p[i]!, uy = p[j + 1]! - p[i + 1]!, uz = p[j + 2]! - p[i + 2]!;
    const vx = p[k]! - p[i]!, vy = p[k + 1]! - p[i + 1]!, vz = p[k + 2]! - p[i + 2]!;
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz < 1e-16) return;
    const facing = cx * (n[i]! + n[j]! + n[k]!) + cy * (n[i + 1]! + n[j + 1]! + n[k + 1]!) + cz * (n[i + 2]! + n[j + 2]! + n[k + 2]!);
    if (facing < 0) this.index.push(a, c, b);
    else this.index.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.face(a, b, c);
    this.face(a, c, d);
  }

  /** A flat four-sided piece with its own corners. */
  plate(a: V3, b: V3, c: V3, d: V3, n: V3, uv: readonly [V2, V2, V2, V2], tint?: Tint): void {
    this.quad(
      this.vertex(a, n, ...uv[0], tint), this.vertex(b, n, ...uv[1], tint),
      this.vertex(c, n, ...uv[2], tint), this.vertex(d, n, ...uv[3], tint),
    );
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(this.col), 3));
    g.setIndex(this.index);
    return g;
  }
}

/** A block whose edges catch the light. The faces share their corners with the bevel, so it reads as rounded. */
export function block(w: number, h: number, d: number, bevel = 0.012): THREE.BufferGeometry {
  const s = new Shape();
  const half = [w / 2, h / 2, d / 2];
  const e = Math.min(bevel, w * 0.32, h * 0.32, d * 0.32);
  const id = (axis: number, x: number, y: number, z: number): number => axis * 8 + (x > 0 ? 4 : 0) + (y > 0 ? 2 : 0) + (z > 0 ? 1 : 0);
  for (let axis = 0; axis < 3; axis++) for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
    const sign = [x, y, z];
    const p = sign.map((v, i) => v * (half[i]! - (i === axis ? 0 : e))) as unknown as V3;
    const n = sign.map((v, i) => (i === axis ? v : 0)) as unknown as V3;
    s.vertex(p, n, 0, 0);
  }
  // Nobody sees the rounding of a glazing bar.
  const slim = [w, h, d].sort((a, b) => a - b)[1]! < 0.03;
  if (slim) for (let i = 0; i < 24; i++) for (let k = 0; k < 3; k++) s.pos[i * 3 + k] = Math.sign(s.pos[i * 3 + k]!) * half[k]!;
  for (const a of [-1, 1]) {
    s.quad(id(0, a, -1, -1), id(0, a, 1, -1), id(0, a, 1, 1), id(0, a, -1, 1));
    s.quad(id(1, -1, a, -1), id(1, 1, a, -1), id(1, 1, a, 1), id(1, -1, a, 1));
    s.quad(id(2, -1, -1, a), id(2, 1, -1, a), id(2, 1, 1, a), id(2, -1, 1, a));
    if (!slim) for (const b of [-1, 1]) {
      s.quad(id(0, a, b, -1), id(1, a, b, -1), id(1, a, b, 1), id(0, a, b, 1));
      s.quad(id(1, -1, a, b), id(2, -1, a, b), id(2, 1, a, b), id(1, 1, a, b));
      s.quad(id(0, a, -1, b), id(2, a, -1, b), id(2, a, 1, b), id(0, a, 1, b));
      for (const c of [-1, 1]) s.face(id(0, a, b, c), id(1, a, b, c), id(2, a, b, c));
    }
  }
  return s.build();
}

interface Column { x: number; z: number; nx: number; nz: number; mx: number; mz: number; u: number; edge: number }
/** A closed plan, seen from above. Sharp corners keep separate normals. */
export interface Plan { columns: Column[]; edges: V2[] }

/** A plan from its corners. Corners below about 34 degrees count as part of a curve. */
export function plan(points: readonly V2[]): Plan {
  let area = 0;
  points.forEach(([x, z], i) => { const [a, b] = points[(i + 1) % points.length]!; area += x * b - a * z; });
  const p = area > 0 ? points : [...points].reverse();
  const n = p.length;
  const edges = p.map(([x, z], i): V2 => { const [a, b] = p[(i + 1) % n]!; const l = Math.hypot(a - x, b - z) || 1; return [(b - z) / l, -(a - x) / l]; });
  const columns: Column[] = [];
  let u = 0;
  for (let i = 0; i <= n; i++) {
    const [x, z] = p[i % n]!;
    const before = edges[(i + n - 1) % n]!, after = edges[i % n]!;
    const dot = before[0] * after[0] + before[1] * after[1];
    const m = 1 / Math.max(0.2, 1 + dot);
    const mx = (before[0] + after[0]) * m, mz = (before[1] + after[1]) * m;
    if (i) u += Math.hypot(x - p[i - 1]![0], z - p[i - 1]![1]);
    if (dot > 0.83) columns.push({ x, z, nx: mx, nz: mz, mx, mz, u, edge: -1 });
    else {
      if (i) columns.push({ x, z, nx: before[0], nz: before[1], mx, mz, u, edge: i - 1 });
      if (i < n) columns.push({ x, z, nx: after[0], nz: after[1], mx, mz, u, edge: i });
    }
  }
  return { columns, edges };
}

export const circle = (r: number, sides = 16, from = 0): Plan => {
  const columns: Column[] = [];
  for (let i = 0; i <= sides; i++) {
    const a = from + (i / sides) * TURN;
    const [nx, nz] = [Math.sin(a), Math.cos(a)];
    columns.push({ x: nx * r, z: nz * r, nx, nz, mx: nx, mz: nz, u: a, edge: -2 });
  }
  return { columns, edges: [] };
};
export const rect = (rx: number, rz: number): Plan => plan([[-rx, -rz], [rx, -rz], [rx, rz], [-rx, rz]]);
export const polygon = (r: number, sides: number, from = Math.PI / sides): Plan =>
  plan(Array.from({ length: sides }, (_, i): V2 => [Math.sin(from + (i / sides) * TURN) * r, Math.cos(from + (i / sides) * TURN) * r]));
export function roundRect(rx: number, rz: number, r: number, steps = 5): Plan {
  const points: V2[] = [];
  for (const [sx, sz, from] of [[1, 1, 0], [1, -1, 0.25], [-1, -1, 0.5], [-1, 1, 0.75]] as const) {
    for (let i = 0; i <= steps; i++) {
      const a = (from + (i / steps) * 0.25) * TURN;
      points.push([sx * (rx - r) + Math.sin(a) * r, sz * (rz - r) + Math.cos(a) * r]);
    }
  }
  return plan(points);
}
export const chamfered = (rx: number, rz: number, c: number): Plan =>
  plan([[-rx + c, -rz], [rx - c, -rz], [rx, -rz + c], [rx, rz - c], [rx - c, rz], [-rx + c, rz], [-rx, rz - c], [-rx, -rz + c]]);

/**
 * Runs a moulding around a plan. `profile` lists [distance outside the plan, height] from the bottom up,
 * and folds sharper than about 35 degrees stay crisp unless it is `smooth`.
 * Plinths, cornices, hipped roofs, spires, domes, columns and bells are all courses.
 */
export function course(around: Plan, profile: readonly V2[], o: { cap?: boolean; smooth?: boolean; tint?: (y: number, i: number) => Tint } = {}): THREE.BufferGeometry {
  const s = new Shape();
  const { columns, edges } = around;
  const reach = Math.max(...profile.map(([r]) => Math.abs(r)));
  const slopes = profile.slice(1).map(([r, y], i): V2 => {
    const [a, b] = profile[i]!;
    const l = Math.hypot(r - a, y - b) || 1;
    return [(y - b) / l, -(r - a) / l];
  });
  let v = 0;
  for (let i = 0; i < slopes.length; i++) {
    const here = slopes[i]!;
    const blend = (other: V2 | undefined): V2 =>
      other && (o.smooth || here[0] * other[0] + here[1] * other[1] > 0.82) ? [here[0] + other[0], here[1] + other[1]] : here;
    const [r0, y0] = profile[i]!, [r1, y1] = profile[i + 1]!;
    const length = Math.hypot(r1 - r0, y1 - y0);
    if (length < 1e-6) continue;
    const row = (r: number, y: number, slope: V2, at: number): number[] => columns.map((c) => {
      const x = c.x + c.mx * r, z = c.z + c.mz * r;
      const e = c.edge >= 0 ? edges[c.edge]! : null;
      const u = e ? -x * e[1] + z * e[0] : c.edge === -2 ? c.u * (Math.hypot(c.x, c.z) + reach * 0.8) : c.u;
      return s.vertex([x, y, z], [c.nx * slope[0], slope[1], c.nz * slope[0]], u, at, o.tint?.(y, i));
    });
    const low = row(r0, y0, blend(slopes[i - 1]), v);
    v += length;
    const high = row(r1, y1, blend(slopes[i + 1]), v);
    for (let k = 0; k + 1 < columns.length; k++) if (!(columns[k]!.edge !== columns[k + 1]!.edge && columns[k]!.x === columns[k + 1]!.x && columns[k]!.z === columns[k + 1]!.z)) {
      s.quad(low[k]!, low[k + 1]!, high[k + 1]!, high[k]!);
    }
  }
  if (o.cap) {
    const [r, y] = profile[profile.length - 1]!;
    const tint = o.tint?.(y, slopes.length);
    let x = 0, z = 0;
    const rim = columns.slice(0, -1);
    for (const c of rim) { x += (c.x + c.mx * r) / rim.length; z += (c.z + c.mz * r) / rim.length; }
    const middle = s.vertex([x, y, z], [0, 1, 0], x, -z, tint);
    const ring = columns.map((c) => s.vertex([c.x + c.mx * r, y, c.z + c.mz * r], [0, 1, 0], c.x + c.mx * r, -(c.z + c.mz * r), tint));
    for (let k = 0; k + 1 < ring.length; k++) s.face(middle, ring[k]!, ring[k + 1]!);
  }
  return s.build();
}

/** Anything made on a lathe. The profile lists [radius, height] from the bottom up. */
export const turned = (profile: readonly V2[], sides = 12, smooth = false, tint?: (y: number, i: number) => Tint): THREE.BufferGeometry =>
  course(circle(0, sides), profile, { smooth, ...(tint ? { tint } : {}) });

/** Rounds off a list of radii so a few points give a flowing outline. */
export function flowing(points: readonly V2[], steps: number): V2[] {
  const out: V2[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, d] = [points[Math.max(0, i - 1)]!, points[i]!, points[i + 1]!, points[Math.min(points.length - 1, i + 2)]!];
    for (let k = 0; k < steps; k++) {
      const f = k / steps;
      const at = (j: 0 | 1): number => 0.5 * (2 * b[j] + (c[j] - a[j]) * f + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * f * f + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * f ** 3);
      out.push([at(0), at(1)]);
    }
  }
  out.push(points[points.length - 1]!);
  return out;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** A round bar, rope or handrail through points. */
export function tube(points: readonly V3[], radius: number | ((t: number) => number), sides = 6): THREE.BufferGeometry {
  const s = new Shape();
  const r = typeof radius === "number" ? () => radius : radius;
  let side: V3 | null = null;
  let along = 0;
  const rows = points.map((p, i) => {
    const t = norm(sub(points[Math.min(points.length - 1, i + 1)]!, points[Math.max(0, i - 1)]!));
    const from: V3 = side ?? (Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
    const b = norm(cross(t, from));
    side = cross(b, t);
    if (i) along += Math.hypot(...sub(p, points[i - 1]!));
    const n = side;
    return Array.from({ length: sides + 1 }, (_, k) => {
      const a = (k / sides) * TURN, w = r(i / (points.length - 1));
      const d: V3 = [n[0] * Math.cos(a) + b[0] * Math.sin(a), n[1] * Math.cos(a) + b[1] * Math.sin(a), n[2] * Math.cos(a) + b[2] * Math.sin(a)];
      return s.vertex([p[0] + d[0] * w, p[1] + d[1] * w, p[2] + d[2] * w], d, along, (k / sides) * TURN * w);
    });
  });
  for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k < sides; k++) s.quad(rows[i]![k]!, rows[i + 1]![k]!, rows[i + 1]![k + 1]!, rows[i]![k + 1]!);
  return s.build();
}

/** A hanging rope or garland line. */
export const sagging = (a: V3, b: V3, sag: number, steps = 8): V3[] =>
  Array.from({ length: steps + 1 }, (_, i): V3 => {
    const t = i / steps;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 4 * t * (1 - t) * sag, a[2] + (b[2] - a[2]) * t];
  });

/**
 * Bends a rectangular bar through points in the xy plane: arches, bargeboards, brackets.
 * It is `wide` across the curve and `deep` along z, with softened edges.
 */
export function bar(points: readonly V2[], wide: number | ((t: number) => number), deep: number, o: { closed?: boolean; bevel?: number } = {}): THREE.BufferGeometry {
  const s = new Shape();
  const n = points.length;
  const dirs = points.map((p, i): V2 => {
    const a = points[o.closed ? (i + n - 1) % n : Math.max(0, i - 1)]!, b = points[o.closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!;
    const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1, l2 = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
    const t: V2 = [(p[0] - a[0]) / l1 + (b[0] - p[0]) / l2, (p[1] - a[1]) / l1 + (b[1] - p[1]) / l2];
    const l = Math.hypot(...t) || 1;
    // Stretch the corner so the bar keeps its width around a sharp bend.
    return [(-t[1] / l) * (i && i < n - 1 ? Math.min(1.8, 2 / l) : 1), (t[0] / l) * (i && i < n - 1 ? Math.min(1.8, 2 / l) : 1)];
  });
  const size = typeof wide === "number" ? () => wide : wide;
  const slim = deep < 0.03 && size(0.5) < 0.03;
  const e = slim ? 0 : o.bevel ?? 0.008;
  const rows: number[][] = [];
  let along = 0;
  const count = o.closed ? n + 1 : n;
  for (let i = 0; i < count; i++) {
    const p = points[i % n]!, d = dirs[i % n]!;
    if (i) along += Math.hypot(p[0] - points[(i - 1) % n]![0], p[1] - points[(i - 1) % n]![1]);
    const h = size(i / (count - 1)) / 2, z = deep / 2, b = Math.min(e, h * 0.4, z * 0.4);
    const at = (w: number, q: number, nw: number, nz: number, v: number): number =>
      s.vertex([p[0] + d[0] * w, p[1] + d[1] * w, q], [d[0] * nw, d[1] * nw, nz], along, v);
    rows.push([
      at(-h + b, z, 0, 1, 0), at(h - b, z, 0, 1, h * 2), at(h, z - b, 1, 0, h * 2), at(h, -z + b, 1, 0, h * 2 + deep),
      at(h - b, -z, 0, -1, h * 2), at(-h + b, -z, 0, -1, 0), at(-h, -z + b, -1, 0, 0), at(-h, z - b, -1, 0, deep),
    ]);
  }
  for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k < 8; k += slim ? 2 : 1) s.quad(rows[i]![k]!, rows[i]![(k + 1) % 8]!, rows[i + 1]![(k + 1) % 8]!, rows[i + 1]![k]!);
  if (!o.closed) for (const [i, j] of [[0, 1], [n - 1, n - 2]] as const) {
    const out: V3 = [points[i]![0] - points[j]![0], points[i]![1] - points[j]![1], 0];
    const ring = rows[i]!.map((k) => s.vertex([s.pos[k * 3]!, s.pos[k * 3 + 1]!, s.pos[k * 3 + 2]!], out, s.uv[k * 2]!, s.uv[k * 2 + 1]!));
    for (let k = 1; k < 7; k++) s.face(ring[0]!, ring[k]!, ring[k + 1]!);
  }
  return s.build();
}

export const arc = (r: number, steps: number, from = 0, to = Math.PI, squash = 1): V2[] =>
  Array.from({ length: steps + 1 }, (_, i): V2 => { const a = from + ((to - from) * i) / steps; return [Math.cos(a) * r, Math.sin(a) * r * squash]; });

/** A flat outline in the xy plane, facing +z. The outline has to be visible from its centre. */
export function sheetOf(points: readonly V2[], o: { uv?: (x: number, y: number) => V2; thick?: number } = {}): THREE.BufferGeometry {
  const s = new Shape();
  const uv = o.uv ?? ((x: number, y: number): V2 => [x, y]);
  let x = 0, y = 0;
  for (const p of points) { x += p[0] / points.length; y += p[1] / points.length; }
  for (const [z, n] of (o.thick ? [[o.thick, 1], [0, -1]] : [[0, 1]]) as readonly V2[]) {
    const m = s.vertex([x, y, z], [0, 0, n], ...uv(x, y));
    const ring = points.map((p) => s.vertex([p[0], p[1], z], [0, 0, n], ...uv(p[0], p[1])));
    ring.forEach((a, i) => s.face(m, a, ring[(i + 1) % ring.length]!));
  }
  if (o.thick) points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]!;
    let n: V3 = [q[1] - p[1], p[0] - q[0], 0];
    if (n[0] * (p[0] - x) + n[1] * (p[1] - y) < 0) n = [-n[0], -n[1], 0];
    s.plate([p[0], p[1], 0], [q[0], q[1], 0], [q[0], q[1], o.thick!], [p[0], p[1], o.thick!], n, [[0, 0], [0.1, 0], [0.1, 0.05], [0, 0.05]]);
  });
  return s.build();
}

/** A doorway outline: straight sides and a round, flat or pointed head. */
export function archOutline(w: number, h: number, steps = 8, head = 0.5): V2[] {
  const r = w / 2, rise = w * head, spring = h - rise;
  return [[-r, 0], [r, 0], ...arc(r, steps, 0, Math.PI, rise / r).map(([x, y]): V2 => [x, y + spring])];
}

/** A wall of `deep` around z = 0 with an arched opening, which starts at the ground. */
export function archWall(w: number, h: number, open: number, tall: number, deep: number, steps = 10): THREE.BufferGeometry {
  const s = new Shape();
  const r = open / 2, spring = tall - r;
  const line: V2[] = [[r, 0], ...arc(r, steps).map(([x, y]): V2 => [x, y + spring]), [-r, 0]];
  for (const z of [-deep / 2, deep / 2]) {
    const n: V3 = [0, 0, z];
    const put = (x: number, y: number): number => s.vertex([x, y, z], n, x, y);
    for (const side of [-1, 1]) s.quad(put(side * r, 0), put((side * w) / 2, 0), put((side * w) / 2, h), put(side * r, h));
    for (let i = 1; i < line.length - 2; i++) { const [a, b] = [line[i]!, line[i + 1]!]; s.quad(put(...a), put(...b), put(b[0], h), put(a[0], h)); }
  }
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i]!, line[i + 1]!], d = deep / 2;
    s.plate([...a, -d], [...b, -d], [...b, d], [...a, d], [a[1] - b[1], b[0] - a[0], 0], [[0, a[1]], [0, b[1]], [deep, b[1]], [deep, a[1]]]);
  }
  for (const side of [-1, 1]) s.plate([(side * w) / 2, 0, -deep / 2], [(side * w) / 2, 0, deep / 2], [(side * w) / 2, h, deep / 2], [(side * w) / 2, h, -deep / 2], [side, 0, 0], [[0, 0], [deep, 0], [deep, h], [0, h]]);
  s.plate([-w / 2, h, -deep / 2], [w / 2, h, -deep / 2], [w / 2, h, deep / 2], [-w / 2, h, deep / 2], [0, 1, 0], [[0, 0], [w, 0], [w, deep], [0, deep]]);
  return s.build();
}

/**
 * Rows of tiles seen from the side: every row lies a little over the one below. Starts at the eave.
 * `line` is the surface of the roof as [distance, height] from the eave to the ridge.
 */
export function tiled(line: readonly V2[], row = 1 / 12, lip = 0.011): V2[] {
  const lengths = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i]![0], p[1] - line[i]![1]));
  const total = lengths.reduce((a, b) => a + b, 0);
  const rows = Math.max(2, Math.round(total / row));
  const at = (d: number): { p: V2; n: V2 } => {
    let i = 0;
    while (i < lengths.length - 1 && d > lengths[i]!) d -= lengths[i++]!;
    const [a, b] = [line[i]!, line[i + 1]!], f = Math.min(1, d / lengths[i]!), l = lengths[i]!;
    const t: V2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    return { p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], n: [t[1], -t[0]] };
  };
  const out: V2[] = [];
  for (let i = 0; i < rows; i++) {
    const a = at((i / rows) * total + 1e-5), b = at(((i + 1) / rows) * total - 1e-5);
    out.push(a.p, [a.p[0] + a.n[0] * lip, a.p[1] + a.n[1] * lip], b.p);
  }
  return out;
}

/** A roof line that sweeps out at the eave. Returns [distance from the ridge, height], eave first. */
export function bellcast(span: number, height: number, flare = 0.35, steps = 6): V2[] {
  return Array.from({ length: steps + 1 }, (_, i): V2 => {
    const t = 1 - i / steps;
    return [span * t, height * ((1 - t) * (1 - flare) + flare * (1 - t) ** 2)];
  });
}

/** Extrudes a line of [z, y] along x, facing up and out. Used for tiles, weatherboards and awnings. */
export function draped(line: readonly V2[], x0: number, x1: number, o: { tint?: (i: number) => Tint; u?: number; steps?: number } = {}): THREE.BufferGeometry {
  const s = new Shape();
  const steps = o.steps ?? 1;
  let v = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const [z0, y0] = line[i]!, [z1, y1] = line[i + 1]!;
    const l = Math.hypot(z1 - z0, y1 - y0);
    if (l < 1e-6) continue;
    const n: V3 = [0, -(z1 - z0) / l, (y1 - y0) / l];
    const t = o.tint?.(i);
    for (let k = 0; k < steps; k++) {
      const a = x0 + ((x1 - x0) * k) / steps, b = x0 + ((x1 - x0) * (k + 1)) / steps;
      const f = o.u ?? 1;
      s.plate([a, y0, z0], [b, y0, z0], [b, y1, z1], [a, y1, z1], n, [[a * f, v], [b * f, v], [b * f, v + l], [a * f, v + l]], t);
    }
    v += l;
  }
  return s.build();
}

/** A soft, slightly uneven ball for shrubs, bread or fruit. */
export function puff(rx: number, ry: number, rz: number, sides = 9, rows = 6, seed = 0, rough = 0): THREE.BufferGeometry {
  const s = new Shape();
  const wobble = (a: number, b: number): number => 1 + rough * (Math.sin(a * 3 + seed) * 0.5 + Math.sin(b * 4 + a * 2 + seed * 1.7) * 0.5);
  const grid: number[][] = [];
  for (let j = 0; j <= rows; j++) {
    const b = (j / rows) * Math.PI;
    grid.push(Array.from({ length: sides + 1 }, (_, i) => {
      const a = ((i % sides) / sides) * TURN, w = j && j < rows ? wobble(a, b) : 1;
      const d: V3 = [Math.sin(b) * Math.sin(a), Math.cos(b), Math.sin(b) * Math.cos(a)];
      return s.vertex([d[0] * rx * w, d[1] * ry * w, d[2] * rz * w], [d[0] / rx, d[1] / ry, d[2] / rz], (i / sides) * TURN * rx, b * ry);
    }));
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < sides; i++) s.quad(grid[j]![i]!, grid[j]![i + 1]!, grid[j + 1]![i + 1]!, grid[j + 1]![i]!);
  return s.build();
}

/** A long narrow leaf that arches over, as on a palm or an agave. */
function frond(reach: number, rise: number, drop: number, width: number, steps = 6): THREE.BufferGeometry {
  const s = new Shape();
  let last: number[] | null = null;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = rise * Math.sin(t * 2.2) - drop * t * t;
    const w = width * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.88)) ** 0.7;
    const c: Tint = [0.75 + 0.5 * t, 0.8 + 0.35 * t, 0.75 + 0.2 * t];
    const row = [
      s.vertex([-w, y - w * 0.55, t * reach], [-0.55, 1, 0.1], 0, t, c), s.vertex([0, y, t * reach], [0, 1, 0.1], 0.5, t, [c[0] * 1.2, c[1] * 1.2, c[2]]),
      s.vertex([w, y - w * 0.55, t * reach], [0.55, 1, 0.1], 1, t, c),
    ];
    if (last) for (const k of [0, 1]) s.quad(last[k]!, last[k + 1]!, row[k + 1]!, row[k]!);
    last = row;
  }
  return s.build();
}

// ---------------------------------------------------------------------------------------------
// The builder
// ---------------------------------------------------------------------------------------------

/** The bank's diamond panes sit between y .30 and .19 of the artwork. Windows with real bars use this clear, warm spot. */
const PANE: readonly V2[] = [[0.585, 0.21], [0.665, 0.21], [0.665, 0.29], [0.585, 0.29]];
const pane = (w: number, h: number): ((x: number, y: number) => V2) => (x, y) => [
  PANE[0]![0] + (PANE[1]![0] - PANE[0]![0]) * (x / w + 0.5),
  PANE[0]![1] + (PANE[2]![1] - PANE[0]![1]) * Math.min(1, Math.max(0, y / h)),
];

export interface Glazing {
  cols?: number;
  rows?: number;
  arch?: boolean;
  /** Paint of the sash. */
  sash?: Tint;
  /** Surround: a timber or stone frame. */
  frame?: Mat;
  frameTint?: Tint;
  sill?: Mat;
  shutters?: Tint;
  /** Seen from both sides, without a wall behind. */
  open?: boolean;
}

export class Yard {
  readonly mats: PaintedMaterialBank;
  private readonly batch = new StaticMeshBuilder();
  private frame = new THREE.Matrix4();
  private readonly own = new THREE.Matrix4();
  private readonly quaternion = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly random: () => number;

  constructor(mats: PaintedMaterialBank, seed = 7) {
    this.mats = mats;
    this.random = createLocalRng(seed);
  }

  private matrix(pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], scale: number | V3 = 1): THREE.Matrix4 {
    const s = typeof scale === "number" ? [scale, scale, scale] : scale;
    this.quaternion.setFromEuler(this.euler.set(rot[0], rot[1], rot[2], "XYZ"));
    return this.own.compose(new THREE.Vector3(...pos), this.quaternion, new THREE.Vector3(s[0], s[1], s[2]));
  }

  /** Everything `draw` adds stands at `pos` and is turned by `rot` (a number turns around y). */
  at(pos: V3, rot: number | V3, draw: () => void, scale: number | V3 = 1): this {
    const before = this.frame;
    this.frame = before.clone().multiply(this.matrix(pos, typeof rot === "number" ? [0, rot, 0] : rot, scale));
    draw();
    this.frame = before;
    return this;
  }

  add(g: THREE.BufferGeometry, mat: Mat, o: Put = {}): this {
    const m = this.frame.clone().multiply(this.matrix(o.pos, o.rot, o.scale));
    const { mats } = this;
    const wood = mat === mats.woodPlank || mat === mats.woodDark || mat === mats.timberLog || mat === mats.bark;
    const mode = o.uv ?? (wood ? "grain" : "world");
    if (mode === "lit") { const a = new Float32Array(g.getAttribute("position").count * 2); for (let i = 0; i < a.length; i += 2) { a[i] = 0.625; a[i + 1] = 0.25; } g.setAttribute("uv", new THREE.BufferAttribute(a, 2)); }
    else if (mode !== "keep") this.measure(g, m, mode, o.scale, mat === mats.bark);
    if (o.tile) { const a = g.getAttribute("uv").array; for (let i = 0; i < a.length; i++) a[i] = a[i]! * o.tile; }
    if (o.tint) {
      let c = g.getAttribute("color") as THREE.BufferAttribute | undefined;
      if (!c) g.setAttribute("color", c = new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count * 3).fill(1), 3));
      const a = c.array;
      for (let i = 0; i < a.length; i++) a[i] = a[i]! * o.tint[(i % 3) as 0 | 1 | 2];
    }
    const plain = mat === mats.windowGlow || (mat as THREE.MeshStandardMaterial).transparent;
    this.batch.add(g, mat, { matrix: m, castShadow: !plain, receiveShadow: !plain, ...(this.tiny(g, o.scale) ? { overviewCount: 0 } : {}) });
    return this;
  }

  /** Fittings that cover a pixel or two when the whole island is in view. The renderer leaves them out there. */
  private tiny(g: THREE.BufferGeometry, scale: Put["scale"]): boolean {
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    const k = typeof scale === "number" ? scale : scale ? Math.max(...scale) : 1;
    const [, mid, long] = [max.x - min.x, max.y - min.y, max.z - min.z].sort((a, b) => a - b) as [number, number, number];
    return mid * k < 0.075 && long * k < 0.24;
  }

  /** Lays the artwork on a part in tiles. */
  private measure(g: THREE.BufferGeometry, m: THREE.Matrix4, mode: "grain" | "world", scale: Put["scale"], upright: boolean): void {
    const p = g.getAttribute("position").array, n = g.getAttribute("normal").array;
    const count = p.length / 3;
    const uv = new Float32Array(count * 2);
    const s = scale === undefined ? [1, 1, 1] : typeof scale === "number" ? [scale, scale, scale] : scale;
    if (mode === "grain") {
      const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p.length; i++) { const k = i % 3, v = p[i]! * s[k]!; low[k] = Math.min(low[k]!, v); high[k] = Math.max(high[k]!, v); }
      const size = high.map((h, k) => h - low[k]!);
      const long = size[0]! >= size[1]! && size[0]! >= size[2]! ? 0 : size[1]! >= size[2]! ? 1 : 2;
      // Every beam shows another piece of the sheet, cut so no joint runs along it.
      const [du, dv] = [this.random(), Math.floor(this.random() * 8) / 8 + 0.012];
      const other = [0, 1, 2].filter((k) => k !== long);
      for (let i = 0; i < count; i++) {
        const [a, b] = other as [number, number];
        const across = Math.abs(n[i * 3 + a]!) > Math.abs(n[i * 3 + b]!) ? b : a;
        const u = p[i * 3 + long]! * s[long]! + du, v = (p[i * 3 + across]! * s[across]! - low[across]!) * (size[across]! < 0.13 ? 0.8 : 1) + dv;
        uv[i * 2] = upright ? v : u;
        uv[i * 2 + 1] = upright ? u : v;
      }
    } else {
      const e = m.elements;
      for (let i = 0; i < count; i++) {
        const [x, y, z] = [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
        const [a, b, c] = [n[i * 3]!, n[i * 3 + 1]!, n[i * 3 + 2]!];
        const px = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!, py = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!, pz = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
        const nx = Math.abs(e[0]! * a + e[4]! * b + e[8]! * c), ny = Math.abs(e[1]! * a + e[5]! * b + e[9]! * c), nz = Math.abs(e[2]! * a + e[6]! * b + e[10]! * c);
        const top = ny > nx && ny > nz;
        uv[i * 2] = !top && nx > nz ? pz : px;
        uv[i * 2 + 1] = top ? -pz : py;
      }
    }
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  }

  block(w: number, h: number, d: number, mat: Mat, pos: V3, o: Omit<Put, "pos"> & { bevel?: number } = {}): this {
    return this.add(block(w, h, d, o.bevel), mat, { ...o, pos });
  }

  /** Painted joinery. */
  painted(w: number, h: number, d: number, tint: Tint, pos: V3, rot?: V3): this {
    return this.add(block(w, h, d, 0.008), this.mats.pennantCream, { pos, tint, ...(rot ? { rot } : {}) });
  }

  /** A beam between two points. */
  beam(a: V3, b: V3, wide: number, deep: number, mat: Mat, tint?: Tint): this {
    const d = sub(b, a), l = Math.hypot(...d);
    return this.add(block(wide, l, deep), mat, {
      pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      rot: [Math.atan2(Math.hypot(d[0], d[2]), d[1]) * (d[0] === 0 ? Math.sign(d[2]) || 1 : 0), 0, d[0] === 0 ? 0 : -Math.atan2(d[0], d[1])],
      ...(tint ? { tint } : {}),
    });
  }

  course(p: Plan, profile: readonly V2[], mat: Mat, o: Put & { cap?: boolean; smooth?: boolean } = {}): this {
    const { cap, smooth, ...put } = o;
    return this.add(course(p, profile, { cap: cap ?? false, smooth: smooth ?? false }), mat, { uv: "keep", ...put });
  }

  turned(profile: readonly V2[], mat: Mat, pos: V3, o: Omit<Put, "pos"> & { sides?: number; smooth?: boolean } = {}): this {
    const { sides, smooth, ...put } = o;
    return this.add(turned(profile, sides, smooth), mat, { uv: "keep", ...put, pos });
  }

  rope(a: V3, b: V3, sag = 0.06, r = 0.012, steps = 8): this {
    return this.add(tube(sagging(a, b, sag, steps), r, 5), this.mats.ropeHemp, { uv: "keep" });
  }

  // --- Quays and decks -----------------------------------------------------------------------

  /** Quay wall with a battered foot and a rounded coping, open at the top. The deck lies at `top`. */
  quay(p: Plan, top: number, o: { deep?: number; stone?: Mat; coping?: Mat } = {}): this {
    const { mats } = this;
    this.course(p, [[0.09, o.deep ?? -0.5], [0.045, 0.02], [0.03, top - 0.085]], o.stone ?? mats.stoneDark);
    return this.course(p, [[0.03, top - 0.085], [0.062, top - 0.078], [0.075, top - 0.055], [0.075, top - 0.022], [0.058, top], [-0.09, top], [-0.1, top - 0.03]], o.coping ?? mats.stoneMasonry);
  }

  /** Single boards across a convex outline, with a rim beam. They run along x. */
  planks(outline: readonly V2[], top: number, o: { board?: number; mat?: Mat; rim?: number; tint?: Tint; along?: "x" | "z" } = {}): this {
    const swap = o.along === "z";
    const points = swap ? outline.map(([x, z]): V2 => [z, x]) : outline;
    const board = o.board ?? 0.125, gap = 0.007, s = new Shape();
    const zs = points.map((p) => p[1]);
    const from = Math.min(...zs), to = Math.max(...zs);
    const rows = Math.max(1, Math.round((to - from) / board)), wide = (to - from) / rows;
    const span = (z: number): V2 => {
      const xs: number[] = [];
      points.forEach((a, i) => {
        const b = points[(i + 1) % points.length]!;
        if (Math.min(a[1], b[1]) <= z + 1e-6 && Math.max(a[1], b[1]) >= z - 1e-6) {
          if (Math.abs(a[1] - b[1]) < 1e-6) xs.push(a[0], b[0]);
          else xs.push(a[0] + ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]));
        }
      });
      return [Math.min(...xs), Math.max(...xs)];
    };
    const put = (x: number, y: number, z: number): V3 => (swap ? [z, y, x] : [x, y, z]);
    for (let i = 0; i < rows; i++) {
      const z0 = from + i * wide, z1 = z0 + wide;
      const [a, b] = [span(z0 + 0.001), span(z1 - 0.001)];
      // Boards at a slanted edge are cut to it.
      const cut = (z: number, side: 0 | 1): number => a[side] + ((b[side] - a[side]) * (z - z0)) / wide;
      const x0 = Math.max(a[0], b[0]), x1 = Math.min(a[1], b[1]);
      if (x1 - x0 < 0.03) continue;
      // Most rows are two boards that meet at a joint.
      const joint = x1 - x0 > 1.1 ? x0 + (x1 - x0) * (0.3 + 0.4 * this.random()) : null;
      for (const [p, q] of (joint ? [[x0, joint - gap / 2], [joint + gap / 2, x1]] : [[x0, x1]]) as readonly V2[]) {
        const light = 0.86 + 0.24 * this.random(), lift = (this.random() - 0.5) * 0.005;
        const t: Tint = [light, light * (0.985 + 0.03 * this.random()), light];
        const [du, dv] = [this.random(), Math.floor(this.random() * 8) / 8];
        const y = top + lift, e = 0.007, c = z0 + gap / 2, d = z1 - gap / 2;
        const parts = Math.max(1, Math.round((q - p) / 0.36));
        const rail = (z: number, h: number, n: V3, v: number): number[] => Array.from({ length: parts + 1 }, (_, k) => {
          const from = p === x0 ? cut(z, 0) : p, x = from + (((q === x1 ? cut(z, 1) : q) - from) * k) / parts;
          return s.vertex(put(x, h, z), swap ? [n[2], n[1], n[0]] : n, x + du, dv + v, t);
        });
        const lines = [rail(c, y - 0.03, [0, 0, -1], 0.004), rail(c, y - e, [0, 0, -1], 0.008), rail(c + e, y, [0, 1, 0], 0.012), rail(d - e, y, [0, 1, 0], 0.117), rail(d, y - e, [0, 0, 1], 0.12), rail(d, y - 0.03, [0, 0, 1], 0.122)];
        for (let l = 0; l + 1 < lines.length; l++) for (let k = 0; k < parts; k++) s.quad(lines[l]![k]!, lines[l]![k + 1]!, lines[l + 1]![k + 1]!, lines[l + 1]![k]!);
      }
    }
    this.add(s.build(), o.mat ?? this.mats.woodPlank, { uv: "keep", ...(o.tint ? { tint: o.tint } : {}) });
    const shape = plan(outline);
    // Dark below the gaps, and a beam that carries the ends of the boards.
    this.course(shape, [[-0.03, top - 0.03], [-0.031, top - 0.028]], this.mats.woodDark, { cap: true, tint: [0.4, 0.4, 0.4] });
    const rim = o.rim ?? 0.11;
    if (rim) this.course(shape, [[-0.02, top - rim], [0.028, top - rim], [0.036, top - rim + 0.012], [0.036, top - 0.01], [0.026, top + 0.004], [-0.004, top + 0.004]], this.mats.woodDark, { tint: DRIFTWOOD });
    return this;
  }

  /** A driven pile with a chamfered head. */
  pile(x: number, z: number, top: number, r = 0.075, foot = -0.5): this {
    const lean: V3 = [(this.random() - 0.5) * 0.03, this.random() * 6, (this.random() - 0.5) * 0.03];
    const h = top - foot;
    this.turned([[r * 1.12, 0], [r * 1.03, h * 0.5], [r, h - 0.03], [r * 0.72, h], [0, h + 0.004]], this.mats.bark, [x, foot, z], { sides: 10, rot: lean, tint: [1.75, 1.7, 1.62] });
    return this;
  }

  /** Cast-iron mooring post with a few turns of rope. */
  bollard(x: number, y: number, z: number, scale = 1): this {
    const { mats } = this;
    return this.at([x, y, z], 0, () => {
      this.turned([[0.078, 0], [0.078, 0.016], [0.052, 0.03], [0.042, 0.07], [0.042, 0.125], [0.062, 0.15], [0.068, 0.172], [0.05, 0.194], [0, 0.2]], mats.pennantCream, [0, 0, 0], { sides: 12, tint: [0.075, 0.08, 0.085] });
      for (const [h, r] of [[0.062, 0.052], [0.083, 0.053], [0.104, 0.051]] as const) this.ring(r, 0.0125, mats.ropeHemp, [0, h, 0], [Math.PI / 2, 0, 0], undefined, 12, 5);
    }, scale);
  }

  /** A wreath, hoop or bezel around z. */
  ring(r: number, thick: number, mat: Mat, pos: V3, rot: V3 = [0, 0, 0], tint?: Tint, steps = 20, sides = 6): this {
    const s = new Shape();
    const rows = Array.from({ length: steps + 1 }, (_, i) => {
      const a = (i / steps) * TURN;
      return Array.from({ length: sides + 1 }, (_, k) => {
        const b = (k / sides) * TURN, w = r + Math.cos(b) * thick;
        return s.vertex([Math.cos(a) * w, Math.sin(a) * w, Math.sin(b) * thick], [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)], a * r, b * thick);
      });
    });
    for (let i = 0; i < steps; i++) for (let k = 0; k < sides; k++) s.quad(rows[i]![k]!, rows[i + 1]![k]!, rows[i + 1]![k + 1]!, rows[i]![k + 1]!);
    return this.add(s.build(), mat, { pos, rot, uv: "keep", ...(tint ? { tint } : {}) });
  }

  /** A rope laid down in a flat spiral. */
  coil(x: number, y: number, z: number, r = 0.1): this {
    const p: V3[] = [];
    for (let i = 0; i <= 44; i++) { const t = i / 44; p.push([Math.cos(t * TURN * 3.4) * r * (1 - t * 0.68), 0.012 + (t > 0.5 ? 0.012 : 0), Math.sin(t * TURN * 3.4) * r * (1 - t * 0.68)]); }
    return this.add(tube(p, 0.0135, 5), this.mats.ropeHemp, { pos: [x, y, z], uv: "keep" });
  }

  barrel(x: number, y: number, z: number, h = 0.26, rot: V3 = [0, 0, 0], tint: Tint = [1, 1, 1]): this {
    const { mats } = this, r = h * 0.36;
    return this.at([x, y, z], rot, () => {
      this.turned([[r * 0.8, 0], ...flowing([[r * 0.8, 0], [r * 0.97, h * 0.28], [r * 1.02, h * 0.5], [r * 0.97, h * 0.72], [r * 0.8, h]], 2), [r * 0.72, h], [r * 0.72, h - 0.014], [0, h - 0.014]], mats.woodPlank, [0, 0, 0], { sides: 14, uv: "grain", tint });
      for (const [f, w] of [[0.07, 0.83], [0.27, 0.965], [0.73, 0.965], [0.93, 0.83]] as const) {
        const k = r * w + 0.005;
        this.turned([[k - 0.004, h * f - 0.011], [k + 0.002, h * f - 0.01], [k + 0.002, h * f + 0.01], [k - 0.004, h * f + 0.011]], mats.ironDark, [0, 0, 0], { sides: 14 });
      }
    });
  }

  /** A packing case with boards, corner battens and a lid. */
  crate(x: number, y: number, z: number, s = 0.24, yaw = 0, h = s * 0.82): this {
    const { mats } = this;
    return this.at([x, y, z], yaw, () => {
      this.block(s * 0.94, h, s * 0.94, mats.woodPlank, [0, h / 2, 0]);
      const b = s * 0.13;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.block(b, h + 0.006, b, mats.woodPlank, [sx * (s / 2 - b * 0.42), h / 2, sz * (s / 2 - b * 0.42)], { tint: [0.72, 0.7, 0.66] });
      for (const f of [b / 2, h - b / 2]) for (const side of [-1, 1]) {
        this.block(s, b, 0.018, mats.woodPlank, [0, f, side * s * 0.485], { tint: [0.78, 0.76, 0.72] });
        this.block(0.018, b, s, mats.woodPlank, [side * s * 0.485, f, 0], { tint: [0.78, 0.76, 0.72] });
      }
      this.block(s * 1.03, 0.02, s * 1.03, mats.woodPlank, [0, h + 0.012, 0], { tint: [0.92, 0.9, 0.86] });
    });
  }

  /** A street lantern: turned iron post and a six-sided glass housing. */
  lantern(x: number, y: number, z: number, h = 0.72, tint: Tint = LAMP_GREEN): this {
    const { mats } = this;
    return this.at([x, y, z], 0, () => {
      this.turned([[0.056, 0], [0.056, 0.02], [0.044, 0.034], [0.046, 0.08], [0.03, 0.1], [0.021, 0.13], [0.017, h * 0.72], [0.027, h * 0.74], [0.027, h * 0.765], [0.016, h * 0.79], [0.014, h * 0.97], [0.034, h]], mats.pennantCream, [0, 0, 0], { sides: 9, tint });
      this.lamp([0, h, 0], 1, tint);
    });
  }

  /** The glass housing on its own. It stands on `pos`; `hang` turns it into a hanging lamp with a ring. */
  lamp(pos: V3, scale = 1, tint: Tint = LAMP_GREEN, hang = false): this {
    const { mats } = this;
    return this.at(pos, 0, () => {
      this.course(polygon(0.036, 6), [[0, -0.008], [0.006, 0], [0.004, 0.014], [-0.004, 0.018]], mats.pennantCream, { tint });
      this.course(polygon(0.036, 6), [[-0.003, 0.014], [0.016, 0.115]], mats.windowGlow, { uv: "lit", tint: [0.75, 0.9, 1] });
      for (let i = 0; i < 6; i++) {
        const a = ((i + 0.5) / 6) * TURN;
        this.add(tube([[Math.sin(a) * 0.036, 0.012, Math.cos(a) * 0.036], [Math.sin(a) * 0.054, 0.118, Math.cos(a) * 0.054]], 0.0042, 4), mats.pennantCream, { tint, uv: "keep" });
      }
      this.course(polygon(0.05, 6), [[0, 0.112], [0.014, 0.114], [0.012, 0.126], [-0.008, 0.138], [-0.026, 0.158], [-0.03, 0.172], [-0.05, 0.18]], mats.pennantCream, { tint });
      this.turned([[0.008, 0.172], [0.016, 0.182], [0.016, 0.19], [0.004, 0.2], [0.009, 0.21], [0, 0.222]], mats.gold, [0, 0, 0], { sides: 7, tint: BRASS });
      if (hang) this.ring(0.02, 0.004, mats.pennantCream, [0, 0.236, 0], [0, 0, 0], tint, 8, 4);
    }, scale);
  }

  // --- Walls -----------------------------------------------------------------------------------

  /**
   * A window or glazed door in the plane z = 0, facing +z, standing on y = 0.
   * Real bars divide the glass, so nothing is stretched, whatever its size.
   */
  window(w: number, h: number, o: Glazing = {}): this {
    const { mats } = this;
    const { cols = 2, rows = 3 } = o;
    const sash = o.sash ?? [1, 1, 1];
    const outline = o.arch ? archOutline(w, h) : [[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]] as V2[];
    this.add(sheetOf(outline, { uv: pane(w, h) }), mats.windowGlow, { pos: [0, 0, 0.006], uv: "keep", tint: [0.34, 0.6, 0.86] });
    const t = Math.min(0.022, w * 0.08);
    const wood = mats.pennantCream;
    this.add(bar(outline, t * 1.5, 0.026, { closed: true, bevel: 0.004 }), wood, { pos: [0, 0, 0.012], tint: sash });
    const half = (y: number): number => {
      const spring = h - w / 2;
      return o.arch && y > spring ? Math.sqrt(Math.max(0, (w / 2) ** 2 - (y - spring) ** 2)) : w / 2;
    };
    for (let i = 1; i < cols; i++) {
      const x = -w / 2 + (w * i) / cols;
      const top = o.arch ? h - w / 2 + Math.sqrt(Math.max(0, (w / 2) ** 2 - x * x)) : h;
      this.painted(t * 0.72, top, 0.014, sash, [x, top / 2, 0.012]);
    }
    for (let i = 1; i < rows; i++) {
      const y = ((o.arch ? h - w / 2 : h) * i) / (o.arch ? rows - 1 || 1 : rows);
      if (y < h - 0.01) this.painted(half(y) * 2, t * (o.arch && i === rows - 1 ? 1.2 : 0.72), 0.014, sash, [0, y, 0.013]);
    }
    if (o.frame) {
      const f = Math.min(0.055, w * 0.16);
      const wide: V2[] = o.arch
        ? [[-w / 2 - f / 2, 0], ...arc(w / 2 + f / 2, 10, Math.PI, 0).map(([x, y]): V2 => [x, y + h - w / 2]), [w / 2 + f / 2, 0]]
        : [[-w / 2 - f / 2, 0], [-w / 2 - f / 2, h + f / 2], [w / 2 + f / 2, h + f / 2], [w / 2 + f / 2, 0]];
      this.add(bar(wide, f, 0.05, { bevel: 0.009 }), o.frame, { pos: [0, 0, 0.018], ...(o.frameTint ? { tint: o.frameTint } : {}), uv: "keep" });
      if (o.arch && o.frame !== mats.woodDark) this.add(block(0.055, f * 1.5, 0.07), o.frame, { pos: [0, h + f * 0.55, 0.022], tint: [1.08, 1.08, 1.06] });
    }
    if (o.sill) this.block(w + 0.13, 0.034, 0.085, o.sill, [0, -0.018, 0.035]);
    if (o.shutters) for (const side of [-1, 1]) this.at([side * (w / 2 + 0.035), 0, 0.03], side * -0.16, () => this.shutter(side * w * 0.25, h, w * 0.5, o.shutters!));
    return this;
  }

  /** Ledged shutter with slats, hinged at x = 0. */
  private shutter(cx: number, h: number, w: number, tint: Tint): void {
    for (const side of [-1, 1]) this.painted(0.02, h, 0.018, tint, [cx + side * (w / 2 - 0.01), h / 2, 0]);
    for (const y of [0.012, h / 2, h - 0.012]) this.painted(w, 0.024, 0.018, tint, [cx, y, 0]);
    const n = Math.max(4, Math.round(h / 0.045));
    const line: V2[] = [];
    for (let i = 0; i < n; i++) line.push([0.007, (i / n) * h], [-0.003, ((i + 1) / n) * h - 0.004]);
    this.add(draped(line, cx - w / 2 + 0.01, cx + w / 2 - 0.01), this.mats.pennantCream, { tint: shade(tint, 0.82), uv: "keep" });
  }

  /** A boarded door with ledges, ring and hinges in a stone or timber arch. */
  door(w: number, h: number, tint: Tint, frame: Mat, o: { frameTint?: Tint; double?: boolean; light?: boolean; step?: Mat; head?: number } = {}): this {
    const { mats } = this;
    const head = o.head ?? 0.5;
    const n = Math.max(3, Math.round(w / 0.07));
    const top = (x: number): number => h - w * head + Math.sqrt(Math.max(0, 1 - (x / (w / 2)) ** 2)) * w * head;
    for (let i = 0; i < n; i++) {
      const a = -w / 2 + (w * i) / n + 0.002, b = -w / 2 + (w * (i + 1)) / n - 0.002, k = 0.94 + 0.12 * this.random();
      this.add(sheetOf([[a, 0], [b, 0], [b, top(b)], [(a + b) / 2, top((a + b) / 2)], [a, top(a)]], { thick: 0.014 }), mats.pennantCream, { tint: shade(tint, k), uv: "keep" });
    }
    for (const y of [h * 0.16, h * 0.62]) for (const side of o.double ? [-1, 1] : [0]) {
      this.painted(o.double ? w * 0.42 : w * 0.88, 0.03, 0.02, shade(tint, 0.86), [side * w * 0.24, y, 0.018]);
      for (const hinge of o.double ? [side] : [-1]) this.block(w * 0.22, 0.012, 0.008, mats.ironDark, [hinge * w * 0.36, y, 0.031], { bevel: 0.002 });
    }
    if (o.double) this.painted(0.018, h * 0.98, 0.026, shade(tint, 0.86), [0, h * 0.49, 0.016]);
    if (o.light) this.at([0, h * 0.68, 0.016], 0, () => this.window(w * 0.5, h * 0.2, { cols: 2, rows: 1, sash: shade(tint, 0.86) }));
    this.ring(0.017, 0.004, mats.ironDark, [o.double ? 0.035 : w * 0.34, h * 0.42, 0.028], [0, 0, 0], undefined, 10, 4);
    const f = Math.min(0.08, w * 0.17);
    const line: V2[] = [[-w / 2 - f / 2, 0], ...arc(w / 2 + f / 2, 12, Math.PI, 0, (w * head + f / 2) / (w / 2 + f / 2)).map(([x, y]): V2 => [x, y + h - w * head]), [w / 2 + f / 2, 0]];
    if (frame === mats.woodDark || frame === mats.pennantCream) this.add(bar(line, f, 0.075), frame, { pos: [0, 0, 0.02], uv: "keep", ...(o.frameTint ? { tint: o.frameTint } : {}) });
    else this.voussoirs(line, f, 0.085, frame, o.frameTint);
    if (o.step) this.block(w + 0.24, 0.05, 0.2, o.step, [0, 0.0, 0.1], { bevel: 0.014 });
    return this;
  }

  /** Dressed stones around an opening, one by one. */
  voussoirs(line: readonly V2[], wide: number, deep: number, mat: Mat, tint: Tint = [1, 1, 1]): this {
    const cuts: V2[] = [];
    let owed = 0;
    // Spread the joints evenly along the line.
    const total = line.slice(1).reduce((l, p, i) => l + Math.hypot(p[0] - line[i]![0], p[1] - line[i]![1]), 0);
    const count = Math.max(5, Math.round(total / 0.105)) | 1, step = total / count;
    cuts.push(line[0]!);
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1]!, line[i]!], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let d = step - owed;
      for (; d < l - 1e-6; d += step) cuts.push([a[0] + ((b[0] - a[0]) * d) / l, a[1] + ((b[1] - a[1]) * d) / l]);
      owed = l - (d - step);
    }
    cuts.push(line[line.length - 1]!);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const [a, b] = [cuts[i]!, cuts[i + 1]!], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 0.01) continue;
      const key = i === (cuts.length - 2) / 2, k = 0.9 + 0.2 * this.random();
      this.block(wide * (key ? 1.35 : 1), l - 0.004, deep * (key ? 1.2 : 1), mat, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0.02], {
        rot: [0, 0, Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.PI / 2], tint: shade(tint, k), bevel: 0.01,
      });
    }
    return this;
  }

  /** Post-and-beam frame lying on a wall in the plane z = 0. Lists are in wall coordinates. */
  timber(lines: readonly (readonly [x0: number, y0: number, x1: number, y1: number, wide?: number])[], mat: Mat = this.mats.woodDark, tint: Tint = [1.15, 1.1, 1.05]): this {
    for (const [x0, y0, x1, y1, wide = 0.052] of lines) this.beam([x0, y0, 0.004], [x1, y1, 0.004], wide, 0.036, mat, tint);
    return this;
  }

  /** Weatherboards on a wall in the plane z = 0, from y = 0. */
  boards(w: number, h: number, tint: Tint, o: { row?: number; top?: (x: number) => number } = {}): this {
    const row = o.row ?? 0.062, n = Math.max(1, Math.round(h / row));
    const line: V2[] = [];
    for (let i = 0; i < n; i++) line.push([0.002, (i / n) * h], [0.017, (i / n) * h], [0.003, ((i + 1) / n) * h]);
    const tones = Array.from({ length: n }, () => 0.93 + 0.1 * this.random());
    return this.add(draped(line, -w / 2, w / 2, { tint: (i) => shade(tint, tones[Math.floor(i / 3)]! * (i % 3 === 0 ? 0.7 : 1)), steps: Math.max(1, Math.round(w / 0.5)) }), this.mats.pennantCream, { uv: "keep" });
  }

  /** Turned balusters between a foot rail and a handrail. */
  balustrade(a: V3, b: V3, o: { h?: number; mat?: Mat; tint?: Tint; rail?: Mat; railTint?: Tint; step?: number; sides?: number; posts?: boolean; wood?: boolean } = {}): this {
    const { mats } = this;
    const { h = 0.25, mat = mats.pennantCream, step = 0.105, sides = 7 } = o;
    const d = sub(b, a), l = Math.hypot(d[0], d[2]);
    if (l < 0.04) return this;
    const stone = !o.wood;
    const tint = { tint: o.tint ?? (stone ? CARVED : [1, 1, 1] as Tint) }, railTint = o.railTint ?? o.tint ?? (stone ? CARVED : undefined);
    return this.at(a, Math.atan2(-d[2], d[0]), () => {
      const rail = o.rail ?? mat;
      const w = stone ? 0.075 : 0.05;
      this.block(l + (stone ? 0.02 : 0), stone ? 0.04 : 0.026, w, rail, [l / 2, h - 0.018, 0], { bevel: 0.012, ...(railTint ? { tint: railTint } : {}) });
      this.block(l, 0.028, w * 0.9, rail, [l / 2, 0.034, 0], railTint ? { tint: railTint } : {});
      const n = Math.max(1, Math.round(l / step));
      const [low, high] = [0.046, h - 0.034], tall = high - low, r = stone ? 0.026 : 0.0165;
      const shape = flowing([[r * 0.7, 0], [r * 0.6, tall * 0.1], [r * 1.05, tall * 0.32], [r * 0.55, tall * 0.68], [r * 0.5, tall * 0.86], [r * 0.8, tall]], 1);
      for (let i = 0; i < n; i++) this.turned(shape, mat, [((i + 0.5) / n) * l, low, 0], { sides, smooth: true, ...tint });
      if (o.posts) for (const x of [0, l]) this.newel(x, h, mat, stone, tint.tint);
    });
  }

  private newel(x: number, h: number, mat: Mat, stone: boolean, tint: Tint): void {
    const { mats } = this;
    const w = stone ? 0.1 : 0.058, t = { tint };
    this.block(w, h + 0.02, w, mat, [x, h / 2 + 0.01, 0], t);
    this.block(w * 1.3, 0.026, w * 1.3, mat, [x, h + 0.028, 0], t);
    this.turned([[w * 0.2, 0], [w * 0.42, w * 0.2], [w * 0.5, w * 0.5], [w * 0.36, w * 0.85], [0, w]], stone ? mat : mats.gold, [x, h + 0.04, 0], { sides: 9, smooth: true, ...(stone ? t : { tint: BRASS }) });
  }

  /** A classical column from y = 0. */
  column(x: number, z: number, h: number, r: number, mat: Mat, tint?: Tint): this {
    return this.turned([[r * 1.45, 0], [r * 1.45, r * 0.4], [r * 1.25, r * 0.7], [r * 1.02, r * 0.95], [r, h * 0.3], [r * 0.84, h - r * 1.7], [r * 1.02, h - r * 1.5], [r * 0.86, h - r * 1.25], [r * 1.3, h - r * 0.55], [r * 1.42, h - r * 0.4], [r * 1.42, h]], mat, [x, 0, z], { sides: 12, ...(tint ? { tint } : {}) });
  }

  /** A curved timber bracket below something that sticks out along +z. The wall is z = 0, the top y = 0. */
  bracket(x: number, reach: number, drop: number, mat: Mat, tint?: Tint, wide = 0.05): this {
    const t = tint ? { tint } : {};
    this.at([x, 0, 0], -Math.PI / 2, () => {
      const line = arc(1, 6, Math.PI, Math.PI / 2).map(([a, b]): V2 => [reach + a * reach * 0.94, -drop + b * drop * 0.94]);
      this.add(bar(line, wide * 0.8, wide), mat, { ...t, uv: "keep" });
    });
    this.block(wide, drop, 0.03, mat, [x, -drop / 2, 0.012], t);
    return this.block(wide, 0.034, reach, mat, [x, -0.017, reach / 2], t);
  }

  // --- Roofs ------------------------------------------------------------------------------------

  /** Gable roof on a house of `w` along the ridge (x) and `d` across, resting on y = 0. */
  gable(w: number, d: number, h: number, mat: Mat, o: { eave?: number; verge?: number; board?: Tint; tint?: Tint; flare?: number; boardMat?: Mat; ridge?: Mat; ridgeTint?: Tint; finials?: boolean; scallop?: boolean } = {}): this {
    const { mats } = this;
    const eave = o.eave ?? 0.13, verge = o.verge ?? 0.11, thick = 0.05;
    const span = d / 2 + eave;
    const line = bellcast(span, h + (eave * h) / (d / 2), o.flare ?? 0.24).map(([z, y]): V2 => [z, y - (eave * h) / (d / 2)]);
    const x = w / 2 + verge;
    const lifted = line.map(([z, y]): V2 => [z + 0.012, y + thick]);
    lifted[lifted.length - 1] = [0, lifted[lifted.length - 1]![1]];
    const lay = tiled(lifted, 1 / 12);
    const under = line.map(([z, y]): V2 => [z, y + 0.012]).reverse();
    for (const yaw of [0, Math.PI]) this.at([0, 0, 0], yaw, () => {
      this.add(draped(lay, -x, x, { steps: Math.max(1, Math.round(w / 0.7)) }), mat, { uv: "keep", ...(o.tint ? { tint: o.tint } : {}) });
      this.add(draped(under, -x + 0.01, x - 0.01), mats.woodDark, { uv: "keep", tint: [1.1, 1.05, 1] });
      // The end of the rafters, behind a board.
      const e = line[0]!;
      this.add(block(x * 2, thick + 0.012, 0.02), o.boardMat ?? mats.pennantCream, { pos: [0, e[1] + thick / 2, e[0] + 0.004], tint: o.board ?? [1, 1, 1] });
      for (let i = 0, n = Math.max(3, Math.round(w / 0.2)); i <= n; i++) this.block(0.034, 0.045, eave * 0.95, mats.woodDark, [-w / 2 + (w * i) / n, e[1] + 0.02 + eave * 0.34, d / 2 + eave * 0.45], { rot: [Math.atan2(line[1]![1] - e[1], e[0] - line[1]![0]), 0, 0] });
    });
    const boards = [...line.map(([z, y]): V2 => [z, y + thick * 0.42]), ...line.slice(0, -1).reverse().map(([z, y]): V2 => [-z, y + thick * 0.42])];
    for (const side of [-1, 1]) this.at([side * (x + 0.004), 0, 0], Math.PI / 2, () => this.add(bar(boards, 0.075, 0.026), o.boardMat ?? mats.pennantCream, { tint: o.board ?? [1, 1, 1], uv: "keep" }));
    const top = line[line.length - 1]![1] + thick;
    this.ridge([-x - 0.01, top + 0.004, 0], [x + 0.01, top + 0.004, 0], o.ridge ?? mat, o.ridgeTint ?? o.tint);
    if (o.finials) for (const side of [-1, 1]) this.turned(flowing([[0.016, -0.06], [0.03, 0.02], [0.012, 0.06], [0.026, 0.1], [0.01, 0.16], [0, 0.22]], 2), o.boardMat ?? mats.pennantCream, [side * (x + 0.004), top, 0], { sides: 8, smooth: true, tint: o.board ?? [1, 1, 1] });
    return this;
  }

  /** The wall below a gable roof of the same size and flare, `deep` along the ridge. It faces +z. */
  gableWall(d: number, deep: number, h: number, mat: Mat, tint?: Tint, eave = 0.13, flare = 0.24): this {
    const drop = (eave * h) / (d / 2);
    const side = bellcast(d / 2 + eave, h + drop, flare, 12).map(([z, y]): V2 => [z - 0.004, y - drop]).filter(([z, y]) => y > 0 && z < d / 2 && z > 0);
    return this.add(sheetOf([[-d / 2, 0], [d / 2, 0], ...side, [0, h], ...[...side].reverse().map(([z, y]): V2 => [-z, y])], { thick: deep }), mat, { pos: [0, 0, -deep / 2], ...(tint ? { tint } : {}) });
  }

  /** Half-round tiles along a ridge or hip. */
  ridge(a: V3, b: V3, mat: Mat, tint?: Tint, r = 0.032): this {
    const d = sub(b, a), l = Math.hypot(...d), n = Math.max(2, Math.round(l / 0.15));
    const profile: V2[] = [[0, 0]];
    for (let i = 0; i < n; i++) profile.push([r * 1.08, (i / n) * l], [r * 0.94, ((i + 0.94) / n) * l]);
    profile.push([0, l]);
    const flat = Math.hypot(d[0], d[2]);
    return this.at(a, Math.atan2(d[0], d[2]), () => this.turned(profile, mat, [0, 0, 0], { sides: 8, rot: [Math.atan2(flat, d[1]), 0, 0], uv: "keep", ...(tint ? { tint } : {}) }));
  }

  /** Hipped roof over a rectangle with half sides rx and rz, resting on y = 0. */
  hipped(rx: number, rz: number, h: number, mat: Mat, o: { eave?: number; flare?: number; board?: Tint; tint?: Tint; ridgeMat?: Mat; ridgeTint?: Tint; top?: number } = {}): this {
    const eave = o.eave ?? 0.14, inner = Math.min(rx, rz) - (o.top ?? 0);
    const full = inner + eave, base = -(eave * h) / inner * 0.6;
    const line = bellcast(full, h - base, o.flare ?? 0.3).map(([r, y]): V2 => [r - inner, y + base]);
    const { mats } = this;
    const p = rect(rx, rz);
    this.course(p, [[-0.02, base + 0.004], [eave - 0.012, base - 0.012], [eave + 0.004, base - 0.01], [eave + 0.006, base + 0.04], [eave - 0.02, base + 0.045]], mats.pennantCream, { tint: o.board ?? [1, 1, 1] });
    this.course(p, tiled(line.map(([r, y]): V2 => [r, y + 0.045]), 1 / 12), mat, o.tint ? { tint: o.tint } : {});
    const long = Math.abs(rx - rz), along: V3 = rx > rz ? [long, 0, 0] : [0, 0, long];
    const top = h + 0.045;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      for (let i = 0; i + 1 < line.length; i++) {
        const [a, b] = [line[i]!, line[i + 1]!];
        this.ridge([sx * (rx + a[0]), a[1] + 0.05, sz * (rz + a[0])], [sx * (rx + b[0]), b[1] + 0.05, sz * (rz + b[0])], o.ridgeMat ?? mat, o.ridgeTint ?? o.tint, 0.024);
      }
    }
    if (long > 0.05 && !o.top) this.ridge([-along[0], top + 0.008, -along[2]], [along[0], top + 0.008, along[2]], o.ridgeMat ?? mat, o.ridgeTint ?? o.tint);
    return this;
  }

  /** Curved cloth awning on a wall in the plane z = 0. It hangs from y = 0 and carries a scalloped valance. */
  awning(w: number, reach: number, drop: number, mat: Mat, o: { iron?: Mat; valance?: number } = {}): this {
    const { mats } = this;
    const s = new Shape();
    const cols = Math.max(4, Math.round(w / 0.125)) * 2, valance = o.valance ?? 0.07;
    const line = Array.from({ length: 6 }, (_, i): V2 => { const t = i / 5; return [reach * t, -drop * (t * 0.75 + 0.25 * t * t)]; });
    const puffed = (x: number): number => 0.008 * Math.cos((x / w) * cols * Math.PI);
    const rows: number[][] = line.map(([z, y], j) => Array.from({ length: cols + 1 }, (_, i) => {
      const x = -w / 2 + (w * i) / cols;
      return s.vertex([x, y + puffed(x) * (j / 5), z], [0, reach, drop], (x + w / 2) * (Math.round(w * 4) / w / 4), j * 0.08);
    }));
    const [ez, ey] = line[5]!;
    for (const [y, scallop] of [[0, 0], [-valance, 1]] as const) rows.push(Array.from({ length: cols + 1 }, (_, i) => {
      const x = -w / 2 + (w * i) / cols;
      return s.vertex([x, ey + puffed(x) + y + scallop * (i % 2 ? 0 : 0.03), ez + 0.004], [0, 0.15, 1], (x + w / 2) * (Math.round(w * 4) / w / 4), 0.45 + y);
    }));
    for (let j = 0; j + 1 < rows.length; j++) if (j !== 5) for (let i = 0; i < cols; i++) s.quad(rows[j]![i]!, rows[j]![i + 1]!, rows[j + 1]![i + 1]!, rows[j + 1]![i]!);
    this.add(s.build(), mat, { uv: "keep" });
    const iron = o.iron ?? mats.ironDark;
    this.add(tube([[-w / 2 - 0.01, 0, 0.01], [w / 2 + 0.01, 0, 0.01]], 0.013, 6), iron, { uv: "keep" });
    this.add(tube([[-w / 2, ey, ez], [w / 2, ey, ez]], 0.008, 5), iron, { uv: "keep" });
    for (const side of [-1, 1]) this.add(tube([[side * w * 0.47, -drop - 0.1, 0.005], [side * w * 0.47, ey - 0.005, ez]], 0.007, 5), iron, { uv: "keep" });
    return this;
  }

  // --- Plants -----------------------------------------------------------------------------------

  /** Small round blossoms over an area. */
  blossoms(count: number, at: (r: () => number, i: number) => V3, tints: readonly Tint[], size = 0.02): this {
    for (let i = 0; i < count; i++) {
      const s = size * (0.75 + 0.5 * this.random());
      this.add(puff(s, s * 0.76, s, 5, 3), this.mats.pennantCream, { pos: at(this.random, i), tint: tints[i % tints.length]!, uv: "keep" });
    }
    return this;
  }

  bush(pos: V3, r: number, mat: Mat = this.mats.foliageOak, tall = 0.9): this {
    return this.add(puff(r, r * tall, r, 9, 6, this.random() * 9, 0.12), mat, { pos, uv: "keep" });
  }

  palm(pos: V3, h: number, reach: number, fronds = 9): this {
    const lean = (this.random() - 0.5) * 0.12, turn = this.random() * 6;
    return this.at(pos, [lean, turn, lean], () => {
      const rings: V2[] = [];
      for (let i = 0; i <= 7; i++) rings.push([0.03 - i * 0.0014, (i / 7) * h], [0.024 - i * 0.0012, (i / 7) * h + 0.012]);
      this.turned(rings, this.mats.bark, [0, 0, 0], { sides: 8, uv: "grain", tint: [1.5, 1.4, 1.2] });
      for (let i = 0; i < fronds; i++) {
        const a = (i / fronds) * TURN + this.random() * 0.4, k = 0.8 + 0.35 * this.random(), up = i % 2 ? 0.16 : 0.3;
        this.add(frond(reach * k, up * reach * 1.7, reach * (0.75 - up), 0.036), this.mats.pennantCream, { pos: [0, h, 0], rot: [0, a, 0], tint: paint(i % 3 ? 0x4f8a3f : 0x67a24a), uv: "keep" });
      }
    });
  }

  /** A stone vase with a moulded foot, planted or not. */
  vase(pos: V3, h: number, mat: Mat, tint?: Tint, flowers?: readonly Tint[]): this {
    const r = h * 0.42;
    return this.at(pos, 0, () => {
      this.block(r * 1.5, h * 0.14, r * 1.5, mat, [0, h * 0.07, 0], tint ? { tint } : {});
      this.turned([[r * 0.62, h * 0.14], [r * 0.62, h * 0.18], [r * 0.3, h * 0.26], [r * 0.34, h * 0.34], [r * 0.78, h * 0.5], [r * 0.92, h * 0.7], [r * 0.82, h * 0.88], [r * 1.12, h * 0.96], [r * 1.12, h], [r * 0.86, h], [r * 0.8, h * 0.94]], mat, [0, 0, 0], { sides: 14, ...(tint ? { tint } : {}) });
      if (flowers) {
        this.bush([0, h * 1.06, 0], r * 0.98, this.mats.foliageOak, 0.62);
        this.blossoms(9, (q, i) => { const a = i * 2.4 + q(), d = r * (0.25 + 0.75 * q()); return [Math.sin(a) * d, h * 1.12 + r * 0.62 * Math.sqrt(Math.max(0, 1 - (d / r) ** 2)), Math.cos(a) * d]; }, flowers, r * 0.2);
      }
    });
  }

  // --- Metal, cloth and craft --------------------------------------------------------------------

  /** Small painted flags on a line, in turn. */
  bunting(a: V3, b: V3, sag: number, tints: readonly Tint[], step = 0.13): this {
    const line = sagging(a, b, sag, 14);
    this.add(tube(line, 0.006, 4), this.mats.ropeHemp, { uv: "keep" });
    const l = line.slice(1).reduce((d, p, i) => d + Math.hypot(...sub(p, line[i]!)), 0), n = Math.max(2, Math.floor(l / step));
    const s = new Shape();
    const at = (t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 4 * t * (1 - t) * sag, a[2] + (b[2] - a[2]) * t];
    const out = norm(cross(sub(b, a), [0, 1, 0]));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, w = (step * 0.36) / l, c = tints[i % tints.length]!;
      const [p, q, m] = [at(t - w), at(t + w), at(t)], sway = 0.014 * Math.sin(i * 2.1);
      const drop = step * 0.95;
      const low: V3 = [m[0] + out[0] * sway * 2, m[1] - drop, m[2] + out[2] * sway * 2], mid: V3 = [(p[0] + q[0]) / 2 + out[0] * 0.012, m[1] - drop * 0.4, (p[2] + q[2]) / 2 + out[2] * 0.012];
      const v = [p, q, low, mid].map((x) => s.vertex(x, out, 0, 0, c));
      s.face(v[0]!, v[1]!, v[3]!);
      s.face(v[1]!, v[2]!, v[3]!);
      s.face(v[2]!, v[0]!, v[3]!);
    }
    return this.add(s.build(), this.mats.pennantCream, { uv: "keep" });
  }

  /** Merges everything into one mesh per material. A name that ends in `-static` marks parts that never move. */
  build(parent: THREE.Object3D, name: string): THREE.Mesh[] {
    return this.batch.buildInto(parent, name);
  }
}

/** Painted cloth on a mast at x = 0 that flies towards +x, with folds and a notch at the end. Stripes run from top to bottom. */
export function flag(length: number, height: number, stripes: readonly Tint[], mats: PaintedMaterialBank, notch = 0.22): THREE.Mesh {
  const s = new Shape();
  const cols = 9;
  stripes.forEach((tint, j) => {
    for (const half of [0, 1]) {
      const rows = [0, 1].map((k) => (j + (half + k) / 2) / stripes.length);
      const ids = rows.map((v) => Array.from({ length: cols + 1 }, (_, i) => {
        const u = i / cols, y = (0.5 - v) * height * (1 - 0.18 * u);
        const x = u * length * (1 - notch * (1 - Math.abs(v - 0.5) * 2) * u);
        const a = u * 6.4 + v * 0.9, z = Math.sin(a) * 0.075 * length * u ** 0.6;
        const slope = Math.cos(a) * 0.075 * 6.4;
        return s.vertex([x, y - 0.06 * length * u * u, z], [-slope, 0, 1], u, v, shade(tint, 0.94 + 0.12 * Math.cos(a)));
      }));
      for (let i = 0; i < cols; i++) s.quad(ids[0]![i]!, ids[0]![i + 1]!, ids[1]![i + 1]!, ids[1]![i]!);
    }
  });
  const mesh = new THREE.Mesh(s.build(), mats.pennantCream);
  mesh.castShadow = true;
  return mesh;
}

/**
 * A sail between four corners: tack and clew at the foot, throat and peak above. The wind fills it
 * towards `belly`. It is sewn from cloths, and `band` colours some of them.
 */
export function canvas(tack: V3, clew: V3, throat: V3, peak: V3, belly: V3, cloths: number, tint: (row: number) => Tint): THREE.BufferGeometry {
  const s = new Shape();
  const cols = 8, fine = 2;
  const at = (u: number, v: number): V3 => {
    const deep = Math.sin(Math.PI * Math.min(1, u) ** 0.75) * Math.sin(Math.PI * (0.12 + v * 0.8)) ** 0.8;
    return [0, 1, 2].map((k) => (tack[k]! * (1 - u) + clew[k]! * u) * (1 - v) + (throat[k]! * (1 - u) + peak[k]! * u) * v + belly[k]! * deep) as unknown as V3;
  };
  const normal = (u: number, v: number): V3 => cross(sub(at(Math.min(1, u + 0.02), v), at(Math.max(0, u - 0.02), v)), sub(at(u, Math.min(1, v + 0.02)), at(u, Math.max(0, v - 0.02))));
  for (let j = 0; j < cloths; j++) for (let f = 0; f < fine; f++) {
    const rows = [0, 1].map((k) => Array.from({ length: cols + 1 }, (_, i) => {
      const u = i / cols, v = (j + (f + k) / fine) / cloths;
      return s.vertex(at(u, v), normal(u, v), u, v, shade(tint(j), (j % 2 ? 0.95 : 1.03) * (u < 0.001 || u > 0.999 ? 0.86 : 1)));
    }));
    for (let i = 0; i < cols; i++) s.quad(rows[0]![i]!, rows[0]![i + 1]!, rows[1]![i + 1]!, rows[1]![i]!);
  }
  return s.build();
}

/** A long banner that hangs from y = 0, with a coloured border, a device in the middle and a pointed foot. */
export function banner(w: number, h: number, field: Tint, border: Tint, mats: PaintedMaterialBank): THREE.Mesh {
  const s = new Shape();
  const foot = (x: number): number => -h + (Math.abs(x) / (w / 2)) * w * 0.35;
  const cols = [-0.5, -0.4, -0.2, 0, 0.2, 0.4, 0.5].map((x) => x * w);
  const curve = (x: number, y: number): number => 0.018 * Math.cos((x / w) * 7) + 0.022 * Math.sin((y / h) * 4);
  for (let i = 0; i + 1 < cols.length; i++) {
    const edge = i === 0 || i === cols.length - 2, [a, b] = [cols[i]!, cols[i + 1]!];
    const heights = [0, 0.1, 0.35, 0.65, 0.92, 1];
    for (let j = 0; j + 1 < heights.length; j++) {
      const t = edge || j === 0 || j === 4 ? border : field;
      const p = (x: number, f: number): V3 => { const y = foot(x) * f; return [x, y, curve(x, y)]; };
      const n = (x: number): V3 => [0.018 * 7 / w * Math.sin((x / w) * 7), 0.05, 1];
      s.quad(s.vertex(p(a, heights[j]!), n(a), 0, 0, t), s.vertex(p(b, heights[j]!), n(b), 1, 0, t), s.vertex(p(b, heights[j + 1]!), n(b), 1, 1, t), s.vertex(p(a, heights[j + 1]!), n(a), 0, 1, t));
    }
  }
  // A crown above a wave, sewn on.
  const sew = (points: readonly V2[]): void => {
    const c = points.reduce<V2>((m, p) => [m[0] + p[0] / points.length, m[1] + p[1] / points.length], [0, 0]);
    const v = (p: V2): number => s.vertex([p[0] * w, -h * 0.42 + p[1] * w, curve(p[0] * w, -h * 0.42 + p[1] * w) + 0.006], [0, 0, 1], 0, 0, border);
    const m = v(c);
    const ring = points.map(v);
    ring.forEach((a, i) => s.face(m, a, ring[(i + 1) % ring.length]!));
  };
  for (const x of [-0.17, 0, 0.17]) sew([[x - 0.075, 0.02], [x + 0.075, 0.02], [x * 1.15 + 0.03, 0.17], [x * 1.25, 0.24], [x * 1.15 - 0.03, 0.17]]);
  sew([[-0.24, -0.06], [0.24, -0.06], [0.24, 0.01], [-0.24, 0.01]]);
  sew([[-0.26, -0.2], [-0.09, -0.15], [0.09, -0.2], [0.26, -0.15], [0.26, -0.22], [0.09, -0.27], [-0.09, -0.22], [-0.26, -0.27]]);
  const mesh = new THREE.Mesh(s.build(), mats.pennantCream);
  mesh.castShadow = true;
  return mesh;
}

/** A spoked wheel with cut teeth, turning around z. `module` is the size of a tooth, so equal modules mesh. */
export function gearWheel(teeth: number, module: number, thick: number, spokes = 5): THREE.BufferGeometry {
  const s = new Shape();
  const pitch = (teeth * module) / 2, tip = pitch + module * 0.8, root = pitch - module * 0.95, inner = root - Math.max(0.018, module * 1.3);
  const z = thick / 2;
  const at = (r: number, a: number, q: number, n: V3): number => s.vertex([Math.cos(a) * r, Math.sin(a) * r, q], n, r, a);
  const wall = (r0: number, a0: number, r1: number, a1: number, out = 1): void => {
    const p: V3 = [Math.cos(a0) * r0, Math.sin(a0) * r0, 0], q: V3 = [Math.cos(a1) * r1, Math.sin(a1) * r1, 0];
    let n: V3 = [q[1] - p[1], p[0] - q[0], 0];
    if (n[0] * p[0] + n[1] * p[1] < 0) n = [-n[0], -n[1], 0];
    n = [n[0] * out, n[1] * out, 0];
    s.plate([p[0], p[1], -z], [q[0], q[1], -z], [q[0], q[1], z], [p[0], p[1], z], n, [[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]]);
  };
  const step = TURN / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    const cuts: readonly V2[] = [[root, a - step * 0.5], [root, a - step * 0.27], [tip, a - step * 0.13], [tip, a + step * 0.13], [root, a + step * 0.27], [root, a + step * 0.5]];
    for (const q of [-z, z]) {
      const n: V3 = [0, 0, q];
      s.quad(at(inner, a - step / 2, q, n), at(root, a - step / 2, q, n), at(root, a + step / 2, q, n), at(inner, a + step / 2, q, n));
      s.quad(at(root, a - step * 0.27, q, n), at(tip, a - step * 0.13, q, n), at(tip, a + step * 0.13, q, n), at(root, a + step * 0.27, q, n));
    }
    for (let k = 0; k < 5; k++) wall(cuts[k]![0], cuts[k]![1], cuts[k + 1]![0], cuts[k + 1]![1]);
    wall(inner, a - step / 2, inner, a + step / 2, -1);
  }
  const hub = Math.max(0.022, pitch * 0.2);
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * TURN, d: V2 = [Math.cos(a), Math.sin(a)], n: V2 = [-d[1], d[0]], q = z * 0.7;
    const [w0, w1] = [hub * 0.42, hub * 0.26];
    const p = (r: number, w: number, f: number): V3 => [d[0] * r + n[0] * w, d[1] * r + n[1] * w, f];
    for (const f of [-q, q]) s.plate(p(hub * 0.7, -w0, f), p(inner + 0.003, -w1, f), p(inner + 0.003, w1, f), p(hub * 0.7, w0, f), [0, 0, f], [[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]]);
    for (const side of [-1, 1]) s.plate(p(hub * 0.7, side * w0, -q), p(inner + 0.003, side * w1, -q), p(inner + 0.003, side * w1, q), p(hub * 0.7, side * w0, q), [n[0] * side, n[1] * side, 0], [[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]]);
  }
  // The hub stands proud of the wheel on both sides.
  for (const side of [-1, 1]) {
    const rings: readonly V2[] = [[hub, z * 0.4], [hub, z * 1.25], [hub * 0.5, z * 1.45], [hub * 0.42, z * 1.9], [0, z * 1.95]];
    for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < 12; i++) {
      const [a, b] = [(i / 12) * TURN, ((i + 1) / 12) * TURN], [r0, z0] = rings[k]!, [r1, z1] = rings[k + 1]!;
      const nz = side * (r0 - r1), nr = z1 - z0;
      s.quad(at(r0, a, side * z0, [Math.cos(a) * nr, Math.sin(a) * nr, nz]), at(r0, b, side * z0, [Math.cos(b) * nr, Math.sin(b) * nr, nz]), at(r1, b, side * z1, [Math.cos(b) * nr, Math.sin(b) * nr, nz]), at(r1, a, side * z1, [Math.cos(a) * nr, Math.sin(a) * nr, nz]));
    }
  }
  return s.build();
}

/** Keeps wheels in mesh. Wheel `n` touches the one before it in the direction `toward`. */
export function meshing(turn: number, teeth: number, toward: number, next: number): number {
  return -((turn - toward) * teeth) / next + toward + Math.PI + Math.PI / next;
}

/** A cast bell that hangs from y = 0, hollow below. */
export function bell(r: number, sides = 18): THREE.BufferGeometry {
  const h = r * 1.75;
  return turned([
    [r * 0.42, -h * 0.35], [r * 0.7, -h * 0.75], [r * 0.93, -h], [r, -h], [r * 0.99, -h * 0.965], ...flowing([[r * 0.93, -h * 0.9], [r * 0.7, -h * 0.68], [r * 0.56, -h * 0.4], [r * 0.52, -h * 0.2], [r * 0.4, -h * 0.09], [r * 0.14, -h * 0.045]], 3), [r * 0.12, 0], [0, 0],
  ], sides);
}

export interface Hull { length: number; beam: number; depth: number; paint: Tint; band: Tint; transom?: boolean }

/** A clinker-built boat with its bow towards +x and the waterline at y = 0. Everything inside is added too. */
export function boat(y: Yard, o: Hull): { deck: number; width: (t: number) => number; rail: (t: number) => number } {
  const { mats } = y;
  const half = o.length / 2;
  // t runs from the stern (0) to the bow (1).
  const width = (t: number): number => (o.beam / 2) * Math.max(0.02, (1 - Math.abs(t * 2 - 0.86) ** (t < 0.43 ? 2.6 : 2.1) / (t < 0.43 ? (o.transom ? 1.75 : 1) * 0.86 ** 2.6 : 1.14 ** 2.1)));
  const rail = (t: number): number => o.depth * (0.52 + 0.42 * Math.max(0, t - 0.4) ** 2 * 2.6 + 0.2 * Math.max(0, 0.4 - t) ** 2 * 5);
  const keel = (t: number): number => -o.depth * 0.5 * (1 - Math.max(0, (t - 0.72) / 0.28) ** 2.4 * 0.9 - Math.max(0, (0.12 - t) / 0.12) ** 2 * 0.35);
  const strakes = 5, stations = 14;
  const hull = (inside: boolean): THREE.BufferGeometry => {
    const s = new Shape();
    for (const side of [-1, 1]) for (let j = 0; j < strakes; j++) {
      const color: Tint = inside ? [1, 1, 1] : j === strakes - 1 ? o.band : shade(o.paint, 0.95 + (j % 2) * 0.06);
      const rows = [j / strakes, (j + 1) / strakes].map((v, k) => Array.from({ length: stations + 1 }, (_, i) => {
        const t = i / stations, w = width(t) - (inside ? 0.016 : 0) + (!inside && !k ? 0.006 : 0);
        const bulge = Math.sin(Math.min(1, v * 1.12) * Math.PI * 0.5) ** 0.72;
        const p: V3 = [-half + t * o.length + (t > 0.85 ? (v - 0.4) * 0.06 * o.length * ((t - 0.85) / 0.15) : 0), keel(t) + (rail(t) - keel(t)) * v + (inside ? 0.012 : 0), side * Math.max(0.004, w * bulge)];
        const slope = (width(Math.min(1, t + 0.04)) - width(Math.max(0, t - 0.04))) / (0.08 * o.length);
        const n: V3 = [-slope, -0.95 * (1 - v) - 0.05, side];
        return s.vertex(p, inside ? [-n[0], -n[1], -n[2]] : n, t * o.length, v * 0.5, color);
      }));
      for (let i = 0; i < stations; i++) s.quad(rows[0]![i]!, rows[0]![i + 1]!, rows[1]![i + 1]!, rows[1]![i]!);
    }
    return s.build();
  };
  y.add(hull(false), mats.pennantCream, { uv: "keep" });
  y.add(hull(true), mats.woodPlank, { uv: "keep", tint: [0.85, 0.82, 0.78] });
  if (o.transom) {
    const w = width(0), pts: V2[] = [];
    for (let i = 0; i <= 8; i++) { const v = i / 8; pts.push([-w * Math.sin(Math.min(1, v * 1.12) * Math.PI * 0.5) ** 0.72, keel(0) + (rail(0) - keel(0)) * v]); }
    y.add(sheetOf([...pts, ...pts.map(([a, b]): V2 => [-a, b]).reverse()], { thick: 0.02 }), mats.pennantCream, { pos: [-half + 0.01, 0, 0], rot: [0, -Math.PI / 2, 0], tint: o.band, uv: "keep" });
  }
  for (const side of [-1, 1]) y.add(tube(Array.from({ length: 13 }, (_, i): V3 => { const t = i / 12; return [-half + t * o.length + (t > 0.85 ? 0.036 * o.length * ((t - 0.85) / 0.15) : 0), rail(t) + 0.004, side * Math.max(0.008, width(t))]; }), 0.0135, 6), mats.woodDark, { uv: "keep", tint: [1.5, 1.4, 1.3] });
  // Stem and keel in one sweep.
  const spine: V2[] = [];
  for (let i = 0; i <= 14; i++) { const t = i / 14; spine.push([-half + t * o.length + (t > 0.85 ? -0.024 * o.length * ((t - 0.85) / 0.15) : 0), keel(t) - 0.008]); }
  spine.push([half + 0.022 * o.length, (keel(1) + rail(1)) / 2], [half + 0.05 * o.length, rail(1) + 0.03]);
  y.add(bar(spine, 0.03, 0.026), mats.woodDark, { uv: "keep", tint: [1.5, 1.4, 1.3] });
  // The boards stay above the water outside, also when the boat rolls.
  const deck = Math.max(keel(0.4) + o.depth * 0.26, 0.04);
  const floor: V2[] = [];
  for (let i = 1; i <= 9; i++) { const t = i / 10; floor.push([-half + t * o.length, width(t) * 0.74]); }
  y.planks([...floor, ...floor.map(([a, b]): V2 => [a, -b]).reverse()], deck, { board: 0.06, rim: 0, tint: [0.8, 0.78, 0.74] });
  return { deck, width, rail };
}

// ---------------------------------------------------------------------------------------------
// Light that does not arrive
// ---------------------------------------------------------------------------------------------

const DIRECTIONS: readonly V3[] = Array.from({ length: 13 }, (_, i): V3 => {
  const z = (i + 0.5) / 13, r = Math.sqrt(1 - z * z), a = i * 2.39996;
  return [r * Math.cos(a), r * Math.sin(a), z];
});
/** The size of a grid cell, how many cells a corner looks away, and the places per unit that share one look. */
const CELL = 0.075, FAR = 11, SHARE = 28;

/** The steps of all looks from a surface that faces `n`, in cells. The first one leads off the surface. */
function looks(n: V3): Float32Array {
  const [nx, ny, nz] = norm(n);
  const t: V3 = norm(Math.abs(ny) > 0.9 ? [ny, -nx, 0] : [nz, 0, -nx]);
  const w = cross([nx, ny, nz], t);
  const steps = new Float32Array(DIRECTIONS.length * FAR * 3);
  DIRECTIONS.forEach((d, i) => {
    for (let q = 0; q < FAR; q++) for (let k = 0; k < 3; k++) {
      steps[(i * FAR + q) * 3 + k] = [nx, ny, nz][k]! * 1.25 + (t[k]! * d[0] + w[k]! * d[1] + [nx, ny, nz][k]! * d[2]) * q * 1.05;
    }
  });
  return steps;
}

/**
 * Darkens corners, soffits and the ground below things, and gives everything at the waterline a wet edge.
 * The whole group is sorted into a coarse grid, and every corner of a mesh looks around in it.
 * People, leaves and glass are left alone. Meshes with `userData.spins` shade others but keep their own light.
 * It runs while an island loads, so the loops below avoid objects.
 */
export function settle(group: THREE.Group): void {
  group.updateMatrixWorld(true);
  const inverse = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const meshes: { mesh: THREE.Mesh; at: Float32Array; m: THREE.Matrix4 }[] = [];
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  let total = 0;
  const visit = (o: THREE.Object3D): void => {
    if (o.userData.isVillager) return;
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && !(mesh.material as THREE.MeshStandardMaterial).transparent) {
      const m = inverse.clone().multiply(mesh.matrixWorld), e = m.elements;
      const p = mesh.geometry.getAttribute("position").array, at = new Float32Array(p.length);
      for (let k = 0; k < 3; k++) {
        const a = e[k]!, b = e[4 + k]!, c = e[8 + k]!, d = e[12 + k]!;
        let min = low[k]!, max = high[k]!;
        for (let i = 0; i < p.length; i += 3) {
          const v = a * p[i]! + b * p[i + 1]! + c * p[i + 2]! + d;
          at[i + k] = v;
          if (v < min) min = v;
          if (v > max) max = v;
        }
        low[k] = min;
        high[k] = max;
      }
      total += p.length / 3;
      meshes.push({ mesh, at, m });
    }
    for (const child of o.children) visit(child);
  };
  visit(group);
  if (!meshes.length) return;
  // The margin is wider than any look, so no step has to check the edge of the grid.
  const margin = Math.ceil(FAR * 1.05) + 3;
  const [sx, sy, sz] = [0, 1, 2].map((k) => Math.ceil((high[k]! - low[k]!) / CELL) + 2 * margin) as [number, number, number];
  const [ox, oy, oz] = low.map((v) => v - margin * CELL) as [number, number, number];
  const grid = new Uint8Array(sx * sy * sz);
  for (const { mesh, at } of meshes) {
    const index = mesh.geometry.getIndex()!.array;
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i]! * 3, b = index[i + 1]! * 3, c = index[i + 2]! * 3;
      const x = (at[a]! - ox) / CELL, y = (at[a + 1]! - oy) / CELL, z = (at[a + 2]! - oz) / CELL;
      const ux = (at[b]! - at[a]!) / CELL, uy = (at[b + 1]! - at[a + 1]!) / CELL, uz = (at[b + 2]! - at[a + 2]!) / CELL;
      const vx = (at[c]! - at[a]!) / CELL, vy = (at[c + 1]! - at[a + 1]!) / CELL, vz = (at[c + 2]! - at[a + 2]!) / CELL;
      const longest = Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, (ux - vx) ** 2 + (uy - vy) ** 2 + (uz - vz) ** 2);
      const n = Math.max(1, Math.ceil(Math.sqrt(longest) / 0.8));
      for (let j = 0; j <= n; j++) for (let k = 0; j + k <= n; k++) {
        const s = j / n, t = k / n;
        grid[((x + ux * s + vx * t) | 0) + sx * (((y + uy * s + vy * t) | 0) + sy * ((z + uz * s + vz * t) | 0))] = 1;
      }
    }
  }
  // Corners in the same place and direction see the same sky. A table with open addressing remembers them.
  const [wide, tall] = [0, 1].map((k) => Math.ceil((high[k]! - low[k]!) * SHARE) + 2) as [number, number];
  const slots = 2 ** Math.ceil(Math.log2(total * 2 + 2));
  const keys = new Int32Array(slots), values = new Float32Array(slots);
  const facing: (Float32Array | undefined)[] = [];
  const weights = Array.from({ length: DIRECTIONS.length * FAR }, (_, i) => (1 - (i % FAR) / FAR) * (0.35 + 0.65 * DIRECTIONS[Math.floor(i / FAR)]![2]));
  for (const { mesh, at, m } of meshes) {
    if (mesh.userData.spins) continue;
    const g = mesh.geometry, count = at.length / 3;
    const material = mesh.material as THREE.MeshStandardMaterial;
    if (material.emissive.getHex() || material.userData.leaves) continue;
    const nor = g.getAttribute("normal").array, e = m.elements;
    let color = g.getAttribute("color") as THREE.BufferAttribute | undefined;
    if (!color) g.setAttribute("color", color = new THREE.BufferAttribute(new Float32Array(count * 3).fill(1), 3));
    const out = color.array;
    for (let i = 0; i < count * 3; i += 3) {
      const x = at[i]!, y = at[i + 1]!, z = at[i + 2]!;
      const a = nor[i]!, b = nor[i + 1]!, c = nor[i + 2]!;
      const nx = Math.round((e[0]! * a + e[4]! * b + e[8]! * c) * 2), ny = Math.round((e[1]! * a + e[5]! * b + e[9]! * c) * 2), nz = Math.round((e[2]! * a + e[6]! * b + e[10]! * c) * 2);
      const side = nx * 25 + ny * 5 + nz + 62;
      const key = 1 + side + 125 * (Math.round((x - low[0]!) * SHARE) + wide * (Math.round((y - low[1]!) * SHARE) + tall * Math.round((z - low[2]!) * SHARE)));
      let slot = Math.imul(key, 0x9e3779b1) >>> 0 & (slots - 1);
      while (keys[slot] !== 0 && keys[slot] !== key) slot = (slot + 1) & (slots - 1);
      if (keys[slot] === 0) {
        const steps = facing[side] ??= looks([nx, ny, nz]);
        const px = (x - ox) / CELL, py = (y - oy) / CELL, pz = (z - oz) / CELL;
        let shut = 0;
        for (let d = 0; d < weights.length; d += FAR) for (let q = d; q < d + FAR; q++) {
          if (grid[((px + steps[q * 3]!) | 0) + sx * (((py + steps[q * 3 + 1]!) | 0) + sy * ((pz + steps[q * 3 + 2]!) | 0))]) { shut += weights[q]!; break; }
        }
        // A few neighbours are normal for a small part. Only real corners get darker.
        keys[slot] = key;
        values[slot] = Math.min(1, 1.28 * (1 - Math.min(1, shut / 6.4)));
      }
      const open = values[slot]!;
      const light = 0.54 + 0.46 * open;
      const wet = y < 0.14 ? Math.min(1, (0.14 - y) / 0.12) : 0;
      out[i] = out[i]! * light * (1 - 0.46 * wet);
      out[i + 1] = out[i + 1]! * (light + 0.012 * (1 - open)) * (1 - 0.36 * wet);
      out[i + 2] = out[i + 2]! * (light + 0.03 * (1 - open)) * (1 - 0.42 * wet);
    }
    color.needsUpdate = true;
  }
}
