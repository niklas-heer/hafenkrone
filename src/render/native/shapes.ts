// Outlines, extrusions and ropes for the model builders. Only the parts of the
// path vocabulary that the island art uses exist here: no holes, texture
// generators or closed tubes.
import { BufferGeometry, Float32BufferAttribute } from "./geometry.ts";
import { Vector2, Vector3 } from "./math.ts";

type Point = { x: number; y: number };
type Triple = [number, number, number];

/** One stretch of an outline. Curved stretches take `detail` pieces per curve segment. */
type Stretch = { detail: number; at(t: number): Vector2 };

/** A single closed outline, drawn with canvas-style pen moves. */
export class Shape {
  private start = new Vector2();
  private pen = new Vector2();
  private stretches: Stretch[] = [];

  constructor(points: readonly Point[] = []) {
    points.forEach(({ x, y }, i) => i ? this.lineTo(x, y) : this.moveTo(x, y));
  }

  /** Put the pen down at the start of the outline. A shape holds only one. */
  moveTo(x: number, y: number) {
    if (this.stretches.length) throw new Error("A shape has a single outline");
    this.start = new Vector2(x, y);
    this.pen = new Vector2(x, y);
    return this;
  }

  lineTo(x: number, y: number) {
    const a = this.pen, b = new Vector2(x, y);
    return this.draw(0, t => new Vector2(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t), b);
  }

  quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
    const a = this.pen;
    return this.draw(1, t => {
      const s = 1 - t, u = s * s, v = 2 * s * t, w = t * t;
      return new Vector2(u * a.x + v * cx + w * x, u * a.y + v * cy + w * y);
    }, new Vector2(x, y));
  }

  /** Circular arc, joined to the pen by a straight line. Angles in radians. */
  absarc(cx: number, cy: number, radius: number, from: number, to: number, clockwise = false) {
    const turn = Math.PI * 2;
    // Whole turns drop out, except that two different angles in the same
    // direction ask for a circle.
    let sweep = ((to - from) % turn + turn) % turn;
    if (!sweep && to !== from) sweep = clockwise ? -turn : turn;
    else if (clockwise && sweep) sweep -= turn;
    const at = (t: number) => {
      const angle = from + sweep * t;
      return new Vector2(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle));
    };
    const first = at(0);
    this.lineTo(first.x, first.y);
    return this.draw(2, at, at(1));
  }

  closePath() {
    return this.lineTo(this.start.x, this.start.y);
  }

  /** Points along the outline, without immediate repeats. */
  getPoints(curveSegments = 12): Vector2[] {
    const points = [new Vector2(this.start.x, this.start.y)];
    for (const { detail, at } of this.stretches) {
      const pieces = Math.max(1, detail * curveSegments);
      for (let i = 1; i <= pieces; i++) {
        const p = at(i / pieces), last = points[points.length - 1]!;
        if (p.x !== last.x || p.y !== last.y) points.push(p);
      }
    }
    return points;
  }

  private draw(detail: number, at: Stretch["at"], end: Vector2) {
    this.stretches.push({ detail, at });
    this.pen = end;
    return this;
  }
}

/** Twice the signed area of a triangle, positive when counter-clockwise. */
const cross = (a: Point, b: Point, c: Point) =>
  (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);

/** A counter-clockwise corner list. Arcs end a rounding error away from the
 * line that follows them, so corners that near are one corner. */
function corners(shape: Shape, curveSegments: number): Vector2[] {
  const points: Vector2[] = [];
  const same = (a: Point, b: Point) =>
    Math.hypot(a.x - b.x, a.y - b.y) <= 1e-10 * Math.max(Math.abs(a.x), Math.abs(a.y), Math.abs(b.x), Math.abs(b.y));
  for (const p of shape.getPoints(curveSegments)) {
    if (!points.length || !same(p, points[points.length - 1]!)) points.push(p);
  }
  while (points.length > 1 && same(points[0]!, points[points.length - 1]!)) points.pop();
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!, b = points[(i + 1) % points.length]!;
    area += a.x * b.y - b.x * a.y;
  }
  return area < 0 ? points.reverse() : points;
}

/** Cut a simple counter-clockwise polygon into counter-clockwise triangles.
 * A corner can go once its triangle holds no other corner. Corners on a
 * straight edge add no area and go without a triangle. */
function triangulate(points: readonly Point[]): Triple[] {
  const left = points.map((_, i) => i);
  const triangles: Triple[] = [];
  let at = 0, misses = 0;
  while (left.length > 2 && misses < left.length) {
    at %= left.length;
    const ia = left[(at + left.length - 1) % left.length]!;
    const ib = left[at]!;
    const ic = left[(at + 1) % left.length]!;
    const a = points[ia]!, b = points[ib]!, c = points[ic]!;
    const turn = cross(a, b, c);
    const free = turn === 0 || turn > 0 && left.every(i => {
      if (i === ia || i === ib || i === ic) return true;
      const p = points[i]!;
      return cross(a, b, p) < 0 || cross(b, c, p) < 0 || cross(c, a, p) < 0;
    });
    if (!free) {
      at++;
      misses++;
      continue;
    }
    if (turn) triangles.push([ia, ib, ic]);
    // The next corner moves into this slot. Step past it, so a round outline
    // does not become a fan of slivers around one corner.
    left.splice(at, 1);
    at++;
    misses = 0;
  }
  if (left.length > 2) throw new Error("Shape outline crosses itself");
  return triangles;
}

/** A flat shape facing +Z. Texture coordinates are the outline's own x and y. */
export class ShapeGeometry extends BufferGeometry {
  constructor(shape: Shape, curveSegments = 12) {
    super();
    const points = corners(shape, curveSegments);
    this.setIndex(triangulate(points).flat());
    this.setAttribute("position", new Float32BufferAttribute(points.flatMap(p => [p.x, p.y, 0]), 3));
    this.setAttribute("normal", new Float32BufferAttribute(points.flatMap(() => [0, 0, 1]), 3));
    this.setAttribute("uv", new Float32BufferAttribute(points.flatMap(p => [p.x, p.y]), 2));
  }
}

export interface ExtrudeGeometryOptions {
  /** Length along +Z, without the bevels (default 1). */
  depth?: number;
  /** Pieces per quadratic curve. Arcs take twice as many (default 12). */
  curveSegments?: number;
  /** Round the rims. On by default. */
  bevelEnabled?: boolean;
  /** How far each bevel reaches past the depth (default 0.2). */
  bevelThickness?: number;
  /** How far the walls move out from the outline (default bevelThickness - 0.1). */
  bevelSize?: number;
  /** Rings in each bevel (default 3). */
  bevelSegments?: number;
}

/** How far each corner moves when every edge moves out by one unit. */
function miters(points: readonly Point[]): Point[] {
  const out = points.map((a, i) => {
    const b = points[(i + 1) % points.length]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    return { x: (b.y - a.y) / length, y: (a.x - b.x) / length };
  });
  return out.map((b, i) => {
    const a = out[(i + out.length - 1) % out.length]!;
    const x = a.x + b.x, y = a.y + b.y;
    // Dividing by 1 + cos keeps both edges one unit out. Corners sharper than
    // a right angle would run away, so their spike stops at sqrt(2).
    const open = 1 + a.x * b.x + a.y * b.y;
    const scale = open >= 1 ? 1 / open : Math.SQRT2 / (Math.hypot(x, y) || 1);
    return { x: x * scale, y: y * scale };
  });
}

/** A shape pulled along +Z into a solid with flat-shaded, unshared triangles.
 * Material group 0 holds the two caps and group 1 the walls. */
export class ExtrudeGeometry extends BufferGeometry {
  constructor(shape: Shape, options: ExtrudeGeometryOptions = {}) {
    super();
    const { depth = 1, curveSegments = 12, bevelEnabled = true, bevelThickness = .2 } = options;
    const { bevelSize = bevelThickness - .1, bevelSegments = 3 } = options;
    const points = corners(shape, curveSegments);
    const count = points.length;

    // Outlines from back to front, each moved out by its share of the bevel.
    const rings: { z: number; out: number }[] = [{ z: 0, out: 0 }, { z: depth, out: 0 }];
    if (bevelEnabled) {
      for (const ring of rings) ring.out = bevelSize;
      for (let i = bevelSegments - 1; i >= 0; i--) {
        const angle = i / bevelSegments * Math.PI / 2;
        const z = bevelThickness * Math.cos(angle), out = bevelSize * Math.sin(angle);
        rings.unshift({ z: -z, out });
        rings.push({ z: depth + z, out });
      }
    }
    const move = bevelEnabled ? miters(points) : [];
    const solid = rings.map(({ z, out }) => points.map((p, i): Triple =>
      out ? [p.x + move[i]!.x * out, p.y + move[i]!.y * out, z] : [p.x, p.y, z]));

    const position: number[] = [], uv: number[] = [];
    const back = solid[0]!, front = solid[solid.length - 1]!;
    const faces = triangulate(points);
    const cap = (ring: Triple[], face: Triple) => {
      for (const i of face) {
        const [x, y, z] = ring[i]!;
        position.push(x, y, z);
        uv.push(x, y);
      }
    };
    for (const [a, b, c] of faces) cap(back, [c, b, a]);
    for (const face of faces) cap(front, face);
    const capVertices = position.length / 3;

    for (let i = count - 1; i >= 0; i--) {
      const next = (i + 1) % count;
      for (let r = 0; r + 1 < solid.length; r++) {
        const a = solid[r]![i]!, b = solid[r]![next]!;
        const c = solid[r + 1]![next]!, d = solid[r + 1]![i]!;
        // Measure the texture along whichever axis the wall mostly follows.
        const along = Math.abs(a[1] - b[1]) < Math.abs(a[0] - b[0]) ? 0 : 1;
        for (const p of [a, b, d, b, c, d]) {
          position.push(...p);
          uv.push(p[along], 1 - p[2]);
        }
      }
    }

    this.setAttribute("position", new Float32BufferAttribute(position, 3));
    this.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    this.computeVertexNormals();
    this.addGroup(0, capVertices, 0);
    this.addGroup(capVertices, position.length / 3 - capVertices, 1);
  }
}

const dot3 = (a: Triple, b: Triple) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a: Triple, b: Triple): Triple =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit3 = (a: Triple): Triple => {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};

/** Chords that measure a curve's length. */
const LENGTH_STEPS = 200;

/** An open centripetal Catmull-Rom curve. It passes through every point and
 * cannot loop between unevenly spaced ones. */
export class CatmullRomCurve3 {
  readonly points: Vector3[];
  private lengths?: number[];

  constructor(points: Vector3[]) {
    if (points.length < 2) throw new Error("A curve needs at least two points");
    this.points = points;
  }

  /** Position at `t`, where every span between two points takes equal time. */
  getPoint(t: number): Vector3 {
    return new Vector3(...this.sample(t)[0]);
  }

  /** Position at fraction `u` of the curve's length. */
  getPointAt(u: number): Vector3 {
    return this.getPoint(this.timeAt(u));
  }

  /** Unit direction at fraction `u` of the curve's length. */
  getTangentAt(u: number): Vector3 {
    return new Vector3(...unit3(this.sample(this.timeAt(u))[1]));
  }

  /** Position and direction. Each span is a cubic Hermite curve whose end
   * slopes come from knots spaced by the square root of the distance. */
  private sample(t: number): [Triple, Triple] {
    const { points } = this;
    const spans = points.length - 1;
    const span = Math.min(spans - 1, Math.max(0, Math.floor(t * spans)));
    const s = t * spans - span;
    const p1: Triple = [points[span]!.x, points[span]!.y, points[span]!.z];
    const p2: Triple = [points[span + 1]!.x, points[span + 1]!.y, points[span + 1]!.z];
    // Past either end, continue the last span by its mirror image.
    const beyond = (i: number, near: Triple, far: Triple): Triple => {
      const p = points[i];
      return p ? [p.x, p.y, p.z] : [2 * near[0] - far[0], 2 * near[1] - far[1], 2 * near[2] - far[2]];
    };
    const p0 = beyond(span - 1, p1, p2), p3 = beyond(span + 2, p2, p1);
    const knot = (a: Triple, b: Triple) => Math.sqrt(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
    // Repeated points leave a zero knot. Borrow the span's own spacing instead.
    const mid = knot(p1, p2) || 1, before = knot(p0, p1) || mid, after = knot(p2, p3) || mid;
    const position: Triple = [0, 0, 0], slope: Triple = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      const a = p1[i]!, b = p2[i]!, step = (b - a) / mid;
      const m1 = mid * ((a - p0[i]!) / before - (b - p0[i]!) / (before + mid) + step);
      const m2 = mid * (step - (p3[i]! - a) / (mid + after) + (p3[i]! - b) / after);
      const quad = 3 * (b - a) - 2 * m1 - m2, cubic = 2 * (a - b) + m1 + m2;
      position[i] = a + s * (m1 + s * (quad + s * cubic));
      slope[i] = m1 + s * (2 * quad + s * 3 * cubic);
    }
    return [position, slope];
  }

  private timeAt(u: number): number {
    if (!this.lengths) {
      let last = this.sample(0)[0], total = 0;
      this.lengths = [0];
      for (let i = 1; i <= LENGTH_STEPS; i++) {
        const p = this.sample(i / LENGTH_STEPS)[0];
        total += Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]);
        this.lengths.push(total);
        last = p;
      }
    }
    const { lengths } = this;
    const target = u * lengths[LENGTH_STEPS]!;
    let i = 1;
    while (i < LENGTH_STEPS && lengths[i]! < target) i++;
    const from = lengths[i - 1]!, chord = lengths[i]! - from;
    return (i - 1 + (chord ? (target - from) / chord : 0)) / LENGTH_STEPS;
  }
}

/** A round, open-ended tube along a curve. Neighbouring rings do not twist. */
export class TubeGeometry extends BufferGeometry {
  constructor(path: CatmullRomCurve3, tubularSegments = 64, radius = 1, radialSegments = 8, closed: false = false) {
    super();
    if (closed) throw new Error("Closed tubes are not supported");
    const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
    const row = radialSegments + 1;
    let tangent: Triple = [0, 0, 0], side: Triple = [0, 0, 0];
    for (let i = 0; i <= tubularSegments; i++) {
      const u = i / tubularSegments;
      const { x, y, z } = path.getPointAt(u);
      const d = path.getTangentAt(u);
      const along: Triple = [d.x, d.y, d.z];
      if (i === 0) {
        // Any side will do to begin with. The axis least aligned with the
        // tube gives the steadiest one.
        const size = along.map(Math.abs);
        const least = size.lastIndexOf(Math.min(...size));
        const axis: Triple = [least === 0 ? 1 : 0, least === 1 ? 1 : 0, least === 2 ? 1 : 0];
        side = cross3(along, unit3(cross3(along, axis)));
      } else {
        // Turn the side by the smallest rotation that carries the previous
        // direction onto this one. A full reversal has none, so keep the side.
        const bend = 1 + dot3(tangent, along);
        if (bend > 1e-9) {
          const k = dot3(side, along) / bend;
          side = unit3([0, 1, 2].map(n => side[n]! - k * (tangent[n]! + along[n]!)) as Triple);
        }
      }
      tangent = along;
      const up = cross3(along, side);
      for (let j = 0; j <= radialSegments; j++) {
        const angle = j / radialSegments * Math.PI * 2;
        const sin = Math.sin(angle), cos = -Math.cos(angle);
        const n = unit3([0, 1, 2].map(k => cos * side[k]! + sin * up[k]!) as Triple);
        normal.push(...n);
        position.push(x + radius * n[0], y + radius * n[1], z + radius * n[2]);
        uv.push(u, j / radialSegments);
        if (i && j) {
          const c = i * row + j, b = c - 1, d2 = c - row, a = d2 - 1;
          index.push(a, b, d2, b, c, d2);
        }
      }
    }
    this.setIndex(index);
    this.setAttribute("position", new Float32BufferAttribute(position, 3));
    this.setAttribute("normal", new Float32BufferAttribute(normal, 3));
    this.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  }
}
