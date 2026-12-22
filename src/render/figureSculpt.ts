import * as THREE from "#island-scene";

// The sculptor's bench for people. Every shape is one smooth sheet of points,
// so cloth hangs in folds and nothing shows a facet.

export type Point = readonly [x: number, y: number, z: number];
/** What a surface is made of. The shader lights each one differently. */
export const STUFF = { cloth: 0, skin: 1, hair: 2, metal: 3 } as const;
export type Stuff = keyof typeof STUFF;

/** What a wearer chooses the colour of. Everything else keeps its own colour. */
export const DYES = ["cloth", "own", "legs", "skin", "trim", "shirt", "hair", "hat", "prop"] as const;
export type Dye = Exclude<(typeof DYES)[number], "own">;
export type Palette = Record<Dye, number>;

/** Brightness, or one factor per colour channel. */
export type Light = number | readonly [r: number, g: number, b: number];

export interface Part {
  geo: THREE.BufferGeometry;
  color: Dye | number;
  stuff: Stuff;
  /** Matters at any distance, however small it is. */
  key?: boolean;
}

export const TURN = Math.PI * 2;
export const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));
export const ease = (from: number, to: number, v: number): number => {
  const t = clamp01((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const bell = (d: number, width: number): number => Math.exp(-(d * d) / (width * width));

export interface SheetOptions {
  /** Joins the last column to the first. */
  closed?: boolean;
  /** Close the first or last row with one point, moved out along the axis by this much. */
  start?: number;
  end?: number;
  /** Turn the visible side around. */
  inside?: boolean;
  light?: (u: number, v: number, p: Point) => Light;
}

let rough = false;
/** Sculpts the same figure with about a quarter of the triangles, for people further away. */
export function roughly<T>(make: () => T): T {
  rough = true;
  try {
    return make();
  } finally {
    rough = false;
  }
}

/** A grid of points: u runs around, v runs along. */
export function sheet(wantedCols: number, wantedRows: number, at: (u: number, v: number) => Point, o: SheetOptions = {}): THREE.BufferGeometry {
  const closed = o.closed ?? true;
  const cols = rough ? Math.max(Math.min(wantedCols, closed ? 4 : 2), Math.round(wantedCols * 0.42)) : wantedCols;
  const rows = rough && wantedRows > 3 ? Math.max(2, Math.round(wantedRows * 0.46)) : wantedRows;
  const wide = cols + 1;
  const points: Point[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const put = (p: Point, u: number, v: number): number => {
    const c = o.light ? o.light(u, v, p) : 1;
    points.push(p);
    if (typeof c === "number") colors.push(c, c, c);
    else colors.push(c[0], c[1], c[2]);
    uvs.push(u, v);
    return points.length - 1;
  };
  for (let j = 0; j <= rows; j++) for (let i = 0; i < wide; i++) put(at(closed ? (i % cols) / cols : i / cols, j / rows), i / cols, j / rows);
  const id = (i: number, j: number): number => j * wide + i;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = id(i, j), b = id(i + 1, j), c = id(i, j + 1), d = id(i + 1, j + 1);
      index.push(a, b, c, b, d, c);
    }
  }
  const close = (row: number, next: number, out: number, v: number): void => {
    const mean = (r: number): [number, number, number] => {
      const m: [number, number, number] = [0, 0, 0];
      for (let i = 0; i < cols; i++) for (let k = 0; k < 3; k++) m[k]! += points[id(i, r)]![k]! / cols;
      return m;
    };
    const m = mean(row), n = mean(next);
    const axis = [m[0] - n[0], m[1] - n[1], m[2] - n[2]];
    const l = Math.hypot(...axis) || 1;
    const pole = put([m[0] + (axis[0]! / l) * out, m[1] + (axis[1]! / l) * out, m[2] + (axis[2]! / l) * out], 0.5, v);
    for (let i = 0; i < cols; i++) {
      if (row) index.push(id(i, row), id(i + 1, row), pole);
      else index.push(id(i + 1, row), id(i, row), pole);
    }
  };
  if (o.start !== undefined) close(0, 1, o.start, 0);
  if (o.end !== undefined) close(rows, rows - 1, o.end, 1);

  // Face away from the middle, whichever way the caller walked along the shape.
  const mid = [0, 0, 0];
  for (const p of points) for (let k = 0; k < 3; k++) mid[k]! += p[k]! / points.length;
  let facing = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [points[index[i]!]!, points[index[i + 1]!]!, points[index[i + 2]!]!];
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    facing += (uy * vz - uz * vy) * (a[0] - mid[0]!) + (uz * vx - ux * vz) * (a[1] - mid[1]!) + (ux * vy - uy * vx) * (a[2] - mid[2]!);
  }
  if (facing < 0 !== !!o.inside) for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1]!, index[i]!];

  // Texture coordinates measure the cloth, so its threads are equally fine on every part.
  const span = (from: number, to: number): number => Math.hypot(
    points[from]![0] - points[to]![0], points[from]![1] - points[to]![1], points[from]![2] - points[to]![2]);
  const middle = Math.floor(rows / 2);
  let around = 0, down = 0;
  for (let i = 0; i < cols; i++) around += span(id(i, middle), id(i + 1, middle));
  for (let j = 0; j < rows; j++) down += span(id(0, j), id(0, j + 1));
  for (let i = 0; i < uvs.length; i += 2) {
    uvs[i]! *= around;
    uvs[i + 1]! *= down;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(points.flat()), 3));
  geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(colors), 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uvs), 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  if (closed) {
    // The first and last column meet, so they share one normal.
    const n = geo.getAttribute("normal").array;
    for (let j = 0; j <= rows; j++) {
      const a = id(0, j) * 3, b = id(cols, j) * 3;
      const sum = [n[a]! + n[b]!, n[a + 1]! + n[b + 1]!, n[a + 2]! + n[b + 2]!];
      const l = Math.hypot(...sum) || 1;
      for (let k = 0; k < 3; k++) n[a + k] = n[b + k] = sum[k]! / l;
    }
  }
  return geo;
}

type Turned = readonly [x: number, y: number, z: number];
/** Turns a point around X, then Y, then Z, and moves it. */
export function place(p: Point, at: Point, turn: Turned = [0, 0, 0]): Point {
  let [x, y, z] = p;
  let [s, c] = [Math.sin(turn[0]), Math.cos(turn[0])];
  [y, z] = [y * c - z * s, y * s + z * c];
  [s, c] = [Math.sin(turn[1]), Math.cos(turn[1])];
  [x, z] = [x * c + z * s, -x * s + z * c];
  [s, c] = [Math.sin(turn[2]), Math.cos(turn[2])];
  [x, y] = [x * c - y * s, x * s + y * c];
  return [x + at[0], y + at[1], z + at[2]];
}

const power = (v: number, k: number): number => Math.sign(v) * Math.abs(v) ** k;

/** An egg, or with a small `k` a rounded block. */
export function blob(
  size: Point, at: Point, turn: Turned = [0, 0, 0], k = 1, cols = 8, rows = 5, light?: SheetOptions["light"],
): THREE.BufferGeometry {
  return sheet(cols, rows - 2, (u, v) => {
    const a = (u + 0.5 / cols) * TURN;
    const p = Math.PI * (1 - (v * (rows - 2) + 1) / rows);
    const ring = power(Math.sin(p), k);
    return place([size[0] * power(Math.sin(a), k) * ring, size[1] * power(Math.cos(p), k), size[2] * power(Math.cos(a), k) * ring], at, turn);
  }, { start: size[1] * (1 - Math.cos(Math.PI / rows) ** k), end: size[1] * (1 - Math.cos(Math.PI / rows) ** k), ...(light ? { light } : {}) });
}

/** Smooth curve through all points. */
export function along(points: readonly Point[], t: number): Point {
  const s = clamp01(t) * (points.length - 1);
  const i = Math.min(points.length - 2, Math.floor(s));
  const f = s - i;
  const [a, b, c, d] = [points[Math.max(0, i - 1)]!, points[i]!, points[i + 1]!, points[Math.min(points.length - 1, i + 2)]!];
  const at = (k: 0 | 1 | 2): number =>
    0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f * f * f);
  return [at(0), at(1), at(2)];
}

const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Point): Point => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** A lock of hair, ribbon or cord along a curve. `from` is the point it lies around, so it knows which side is flat. */
export function strand(
  points: readonly Point[], width: (t: number) => number, thick: (t: number) => number, from: Point,
  cols = 6, rows = 6, light?: SheetOptions["light"],
): THREE.BufferGeometry {
  return sheet(cols, rows, (u, v) => {
    const c = along(points, v);
    const t = unit(minus(along(points, Math.min(1, v + 0.04)), along(points, Math.max(0, v - 0.04))));
    const side = unit(cross(t, unit(minus(c, from))));
    const out = cross(side, t);
    const a = u * TURN;
    const [w, h] = [Math.cos(a) * width(v), Math.sin(a) * thick(v)];
    return [c[0] + side[0] * w + out[0] * h, c[1] + side[1] * w + out[1] * h, c[2] + side[2] * w + out[2] * h];
  }, { start: 0.0005, end: 0.0005, ...(light ? { light } : {}) });
}

export type Ring = readonly [y: number, rx: number, rz: number, z?: number];

/** A garment as a stack of rings. Belts, aprons and trims lie on the same surface. */
export class Garment {
  constructor(
    private readonly rings: readonly Ring[],
    private readonly fold: (angle: number, y: number) => number = () => 0,
    /** Below 1 the cross-section is a rounded box. */
    private readonly square = 0.86,
  ) {}

  /** Angle 0 is the front. */
  at(angle: number, y: number, off = 0): Point {
    const r = this.rings;
    let i = 0;
    while (i < r.length - 2 && y > r[i + 1]![0]) i++;
    const f = clamp01((y - r[i]![0]) / (r[i + 1]![0] - r[i]![0]));
    const [a, b, c, d] = [r[Math.max(0, i - 1)]!, r[i]!, r[i + 1]!, r[Math.min(r.length - 1, i + 2)]!];
    // Slopes that respect uneven gaps between the rings.
    const curve = (k: 1 | 2): number => {
      const step = c[0] - b[0];
      const m0 = a === b ? (c[k] - b[k]) : ((c[k] - a[k]) / (c[0] - a[0])) * step;
      const m1 = c === d ? (c[k] - b[k]) : ((d[k] - b[k]) / (d[0] - b[0])) * step;
      const f2 = f * f, f3 = f2 * f;
      return (2 * f3 - 3 * f2 + 1) * b[k] + (f3 - 2 * f2 + f) * m0 + (3 * f2 - 2 * f3) * c[k] + (f3 - f2) * m1;
    };
    const more = off + this.fold(angle, y);
    return [
      power(Math.sin(angle), this.square) * (curve(1) + more),
      y,
      power(Math.cos(angle), this.square) * (curve(2) + more) + mix(b[3] ?? 0, c[3] ?? 0, f),
    ];
  }

  /** The whole garment. `heights` is where the rows lie. */
  shell(cols: number, heights: readonly number[], o: SheetOptions & { off?: number; open?: (y: number) => number } = {}): THREE.BufferGeometry {
    const rows = heights.length - 1;
    return sheet(cols, rows, (u, v) => {
      const y = heights[Math.round(v * rows)]!;
      const gap = o.open?.(y) ?? 0;
      return this.at(gap + u * (TURN - 2 * gap), y, o.off);
    }, { ...o, closed: !o.open });
  }

  /** A piece of cloth or leather that lies on the garment. */
  patch(from: (y: number) => number, to: (y: number) => number, low: number, high: number, off: number, cols: number, rows: number,
    light?: SheetOptions["light"], drop: (u: number) => number = () => 0): THREE.BufferGeometry {
    const geo = sheet(cols, rows, (u, v) => {
      const y = mix(low - drop(u), high, v);
      // A coarse garment cuts its corners, so what lies on or under it needs more room.
      return this.at(mix(from(y), to(y), u), y, rough ? off + 0.0014 * Math.sign(off) : off);
    }, { closed: false, ...(light ? { light } : {}) });
    return geo;
  }

  /** A band with a rounded edge, such as a belt or a hem. */
  band(low: number, high: number, off: number, cols: number, light?: SheetOptions["light"]): THREE.BufferGeometry {
    const lip = Math.min(0.004, (high - low) * 0.3);
    const rows: [number, number][] = [[low, 0], [low + lip, off], [high - lip, off], [high, 0]];
    return sheet(cols, 3, (u, v) => {
      const [y, out] = rows[Math.round(v * 3)]!;
      return this.at(u * TURN, y, out);
    }, light ? { light } : {});
  }
}

/** Buttons, laces and lids that a figure at a distance can do without. */
function tiny(geo: THREE.BufferGeometry): boolean {
  geo.computeBoundingSphere();
  return geo.boundingSphere!.radius < 0.009;
}

/** The other hand, foot or sleeve. */
export function mirrored(parts: Part[]): Part[] {
  for (const { geo } of parts) {
    for (const name of ["position", "normal"] as const) {
      const a = geo.getAttribute(name).array;
      for (let i = 0; i < a.length; i += 3) a[i] = -a[i]!;
    }
    const index = Array.from(geo.getIndex()!.array);
    for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1]!, index[i]!];
    geo.setIndex(index);
  }
  return parts;
}

/** Joins the parts into one mesh. Without a palette the dyed parts stay white, and the game tints them. */
export function assemble(parts: readonly Part[], palette?: Palette): THREE.BufferGeometry {
  let vertices = 0, corners = 0;
  const kept = rough ? parts.filter(({ geo, key }) => key || !tiny(geo)) : parts;
  for (const { geo } of kept) {
    vertices += geo.getAttribute("position").count;
    corners += geo.getIndex()!.count;
  }
  const position = new Float32Array(vertices * 3), normal = new Float32Array(vertices * 3), color = new Float32Array(vertices * 3);
  const uv = new Float32Array(vertices * 2), dye = new Uint8Array(vertices), stuff = new Uint8Array(vertices);
  const index: number[] = [];
  const tint = new THREE.Color();
  let at = 0;
  for (const part of kept) {
    const { geo } = part;
    const count = geo.getAttribute("position").count;
    const n = geo.getAttribute("normal"), c = geo.getAttribute("color");
    position.set(geo.getAttribute("position").array, at * 3);
    normal.set(n.array, at * 3);
    uv.set(geo.getAttribute("uv").array, at * 2);
    tint.setHex(typeof part.color === "number" ? part.color : palette?.[part.color] ?? 0xffffff);
    const lot = DYES.indexOf(typeof part.color === "number" ? "own" : part.color);
    for (let i = 0; i < count; i++) {
      const k = (at + i) * 3;
      color[k] = tint.r * c.getX(i);
      color[k + 1] = tint.g * c.getY(i);
      color[k + 2] = tint.b * c.getZ(i);
      if (Math.abs(normal[k]!) + Math.abs(normal[k + 1]!) + Math.abs(normal[k + 2]!) < 1e-6) normal[k + 1] = 1;
      dye[at + i] = lot;
      stuff[at + i] = STUFF[part.stuff];
    }
    const source = geo.getIndex()!;
    for (let i = 0; i < source.count; i++) index.push(at + source.getX(i));
    at += count;
    geo.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(position, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  out.setAttribute("color", new THREE.BufferAttribute(color, 3));
  out.setAttribute("dye", new THREE.Uint8BufferAttribute(dye, 1));
  out.setAttribute("stuff", new THREE.Uint8BufferAttribute(stuff, 1));
  out.setIndex(index);
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}
