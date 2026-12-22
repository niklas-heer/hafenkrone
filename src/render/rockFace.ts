import * as THREE from "#island-scene";

/** Keeps the points where nx*x + ny*y + nz*z <= h. */
type Plane = [nx: number, ny: number, nz: number, h: number];
type Point = [x: number, y: number, z: number];
interface Face {
  plane: Plane;
  points: Point[];
}

function dice(seed: number): () => number {
  let state = (Math.imul(seed | 0, 0x9e3779b1) ^ 0x5bd1e995) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Math.hypot guards against overflow, which makes it far slower than this. */
const size3 = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z);

function plane(x: number, y: number, z: number, h: number): Plane {
  const l = size3(x, y, z);
  return [x / l, y / l, z / l, h / l];
}
const reach = (p: Plane, v: Point): number => p[0] * v[0] + p[1] * v[1] + p[2] * v[2];

/** Cuts away the part of a flat outline in front of a plane. */
function clip(points: Point[], p: Plane): Point[] {
  // Most planes miss most faces.
  if (points.every((v) => reach(p, v) <= p[3] + 1e-7)) return points;
  const out: Point[] = [];
  let a = points[points.length - 1]!;
  let da = reach(p, a) - p[3];
  for (const b of points) {
    const db = reach(p, b) - p[3];
    if ((da > 1e-7 && db < -1e-7) || (da < -1e-7 && db > 1e-7)) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
    if (db <= 1e-7) out.push(b);
    a = b;
    da = db;
  }
  return out;
}

/** Drops corners that fall on top of each other. */
function tidy(points: Point[]): Point[] {
  return points.filter((v, k) => {
    const o = points[(k || points.length) - 1]!;
    return size3(o[0] - v[0], o[1] - v[1], o[2] - v[2]) > 1e-6;
  });
}

/** Faces of the solid behind all planes. Each starts as a huge square that the others trim. */
function solid(planes: Plane[]): Face[] {
  const faces: Face[] = [];
  for (const p of planes) {
    const [nx, ny, nz, h] = p;
    const side = plane(Math.abs(ny) < 0.9 ? nz : 0, Math.abs(ny) < 0.9 ? 0 : -nz, Math.abs(ny) < 0.9 ? -nx : ny, 0);
    const up: Point = [ny * side[2] - nz * side[1], nz * side[0] - nx * side[2], nx * side[1] - ny * side[0]];
    let points = [[-9, -9], [9, -9], [9, 9], [-9, 9]].map(([u, v]): Point => [
      nx * h + side[0] * u! + up[0] * v!,
      ny * h + side[1] * u! + up[1] * v!,
      nz * h + side[2] * u! + up[2] * v!,
    ]);
    for (const q of planes) {
      if (q !== p) points = clip(points, q);
      if (points.length < 3) break;
    }
    points = tidy(points);
    if (points.length >= 3) faces.push({ plane: p, points });
  }
  return faces;
}

function middle(points: Point[]): Point {
  const m: Point = [0, 0, 0];
  for (const p of points) for (let k = 0; k < 3; k++) m[k]! += p[k]! / points.length;
  return m;
}

/** Knocks off a few corners, up to `depth` deep, and wears every edge down to a narrow slope. */
function weather(planes: Plane[], wear: number, chips: number, depth: number, random: () => number): Plane[] {
  const rough = planes.slice();
  for (let n = 0; n < chips; n++) {
    const faces = solid(rough);
    if (!faces.length) return planes;
    const face = faces[Math.floor(random() * faces.length)]!;
    const corner = face.points[Math.floor(random() * face.points.length)]!;
    const normal: Point = [0, 0, 0];
    for (const p of rough) {
      if (Math.abs(reach(p, corner) - p[3]) > 1e-5) continue;
      const w = 0.35 + random();
      for (let k = 0; k < 3; k++) normal[k]! += p[k]! * w;
    }
    const cut = plane(normal[0], normal[1], normal[2], 0);
    cut[3] = reach(cut, corner) - depth * (0.2 + 0.8 * random() * random());
    rough.push(cut);
  }
  const faces = solid(rough);
  const out = faces.map((f) => f.plane);
  const cuts = out.length;
  for (let i = 0; i < cuts; i++) {
    for (let j = i + 1; j < cuts; j++) {
      const a = faces[i]!;
      const b = faces[j]!;
      const edge = a.points.filter((v) => Math.abs(reach(b.plane, v) - b.plane[3]) < 1e-5);
      if (edge.length < 2 || reach(a.plane, [b.plane[0], b.plane[1], b.plane[2]]) > 0.86) continue;
      const slope = plane(a.plane[0] + b.plane[0], a.plane[1] + b.plane[1], a.plane[2] + b.plane[2], 0);
      slope[3] = reach(slope, edge[0]!) - wear * (0.5 + random());
      out.push(slope);
    }
  }
  return out;
}

interface Slab {
  planes: Plane[];
  faces: Face[];
  /** 0 = plain rock, 1 = ore. */
  ore: number;
  tint: number;
  middle: Point;
  radius: number;
}

function slabOf(planes: Plane[], ore: number, tint: number): Slab | null {
  const faces = solid(planes);
  if (faces.length < 4) return null;
  const center = middle(faces.map((f) => middle(f.points)));
  let radius = 0;
  for (const f of faces) {
    for (const v of f.points) radius = Math.max(radius, size3(v[0] - center[0], v[1] - center[1], v[2] - center[2]));
  }
  return { planes, faces, ore, tint, middle: center, radius };
}

/** Nothing may lean over the neighbour's ground. */
const PLOT: readonly Plane[] = [plane(1, 0.1, 0, 1.06), plane(-1, 0.1, 0, 1.06), plane(0, 0.1, -1, 1.06)];

/** A rock standing on the ground: middle, half size, height, and where it starts. */
export type RockColumn = readonly [x: number, z: number, halfX: number, halfZ: number, top: number, bottom?: number];

export interface RockFace {
  /** Grey country rock. */
  rock: THREE.BufferGeometry;
  /** The seam of ore that runs through it. */
  ore: THREE.BufferGeometry;
}

/**
 * A cliff that breaks the way bedded rock does. It is one mass of many-sided
 * columns that lean into each other. Tilted layers, shared by all columns, cut
 * them into beds. A bed never juts out over the one below, it only steps back.
 */
export function createRockFace(columns: readonly RockColumn[], seed: number): RockFace {
  const random = dice(seed);
  // Thick and thin beds, each from its foot to its top.
  const beds = [0, 0.42, 0.74, 0.88, 1.22, 1.5, 2.2];
  const dip = plane((random() - 0.5) * 0.1 + 0.16, 1, 0.08 + random() * 0.08, 0);
  // The ore filled a later crack that cuts across the beds.
  const slant = random() < 0.5 ? -1 : 1;
  const vein = plane(slant * (0.42 + random() * 0.2), 1, -0.25 + random() * 0.3, 0);
  vein[3] = reach(vein, [0, 0.62 + random() * 0.16, -0.3]);
  const width = 0.11 + random() * 0.04;
  const slabs: Slab[] = [];
  for (const [x, z, halfX, halfZ, top, bottom = 0] of columns) {
    const count = random() < 0.5 ? 5 : 6;
    const start = random() * Math.PI * 2;
    const walls = Array.from({ length: count }, (_, k) => {
      const a = start + ((k + (random() - 0.5) * 0.55) * Math.PI * 2) / count;
      const [nx, nz] = [Math.cos(a), Math.sin(a)];
      const wall = plane(nx, (0.03 + random() * 0.13) / Math.max(1, top), nz, 0);
      // Distance to the wall as in an ellipse, measured at the ground.
      wall[3] = reach(wall, [x + nx * nx * nx * halfX + nx * nz * nz * halfX, bottom, z + nz * nz * nz * halfZ + nz * nx * nx * halfZ]);
      return wall;
    });
    // Two slopes meet in the crown, so the skyline is a ridge and not a table.
    const ridge = random() * Math.PI * 2;
    const crowns = [0, Math.PI * (0.7 + random() * 0.6)].map((turn, k) => {
      const steep = k ? 0.3 + random() * 0.45 : 0.08 + random() * 0.25;
      const p = plane(Math.cos(ridge + turn) * steep, 1, Math.sin(ridge + turn) * steep, 0);
      p[3] = reach(p, [x + (random() - 0.5) * halfX, top, z + (random() - 0.5) * halfZ]);
      return p;
    });
    const foot = reach(dip, [x, 0, z]);
    let back = 0;
    for (let bed = 0; bed + 1 < beds.length; bed++) {
      const low = Math.max(beds[bed]!, bottom);
      if (beds[bed + 1]! <= bottom) continue;
      // The last bed must stay thick enough to belong to the cliff.
      if (low > top - 0.14) break;
      const last = beds[bed + 1]! > top - 0.14;
      back += random() * random() * 0.05;
      const planes: Plane[] = walls.map(([nx, ny, nz, h]) => [nx, ny, nz, h - back - random() * 0.012]);
      planes.push(...crowns, ...PLOT);
      if (!last) planes.push([dip[0], dip[1], dip[2], foot + beds[bed + 1]!]);
      // The lowest bed stands on level ground, whatever its tilt.
      planes.push(low === bottom ? [0, -1, 0, -bottom] : [-dip[0], -dip[1], -dip[2], -(foot + low)]);
      const worn = weather(planes, 0.012, random() < 0.5 ? 1 : 2, 0.2, random);
      const tint = 0.92 + random() * 0.14;
      // The blocks have shifted since, so the vein jogs and swells from one to the next.
      const [nx, ny, nz] = vein;
      const h = vein[3] + (random() - 0.5) * 0.07;
      const thick = width * (0.6 + random() * 0.8);
      const parts: [ore: number, cut: Plane[]][] = [
        [0, [[nx, ny, nz, h]]],
        // The softer ore wears back, so a shallow groove marks the vein.
        [1, [[-nx, -ny, -nz, -h], [nx, ny, nz, h + thick]]],
        [0, [[-nx, -ny, -nz, -(h + thick)]]],
      ];
      const whole = slabOf(worn, 0, tint);
      if (!whole) continue;
      const depth = reach(vein, whole.middle) - h;
      if (depth + whole.radius < 0 || depth - whole.radius > thick) {
        slabs.push(whole);
        continue;
      }
      for (const [ore, cut] of parts) {
        const piece = worn.map((p): Plane => [p[0], p[1], p[2], p[3] - (ore && Math.abs(p[1]) < 0.9 ? 0.01 : 0)]);
        piece.push(...cut);
        const slab = slabOf(piece, ore, tint);
        if (slab) slabs.push(slab);
      }
    }
  }
  return { rock: mesh(slabs.filter((s) => !s.ore), slabs), ore: mesh(slabs.filter((s) => s.ore), slabs) };
}

/** One loose broken block, resting on y=0. */
export function createRubble(size: number, seed: number): THREE.BufferGeometry {
  const random = dice(seed);
  const planes: Plane[] = [];
  const yaw = random() * Math.PI;
  for (let k = 0; k < 4; k++) {
    const a = yaw + (k * Math.PI) / 2 + (random() - 0.5) * 0.5;
    planes.push(plane(Math.cos(a), (random() - 0.4) * 0.5, Math.sin(a), size * (0.62 + random() * 0.4)));
  }
  planes.push(plane((random() - 0.5) * 0.7, 1, (random() - 0.5) * 0.7, size * (0.75 + random() * 0.35)), [0, -1, 0, 0]);
  const worn = weather(planes, size * 0.08, 2, size * 0.5, random);
  return mesh([slabOf(worn, 0, 1)!], []);
}

/** Rough width of a face: its area over its longest reach. */
function faceWidth(points: Point[]): number {
  let area = 0;
  let length = 0;
  const o = points[0]!;
  for (let k = 1; k < points.length; k++) {
    const a = points[k]!;
    const b = points[(k + 1) % points.length]!;
    const u: Point = [a[0] - o[0], a[1] - o[1], a[2] - o[2]];
    const v: Point = [b[0] - o[0], b[1] - o[1], b[2] - o[2]];
    area += size3(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
    length = Math.max(length, size3(u[0], u[1], u[2]));
  }
  return length ? area / length : 0;
}

function mesh(parts: Slab[], around: Slab[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  let near: Slab[] = [];
  const inside = (p: Point): boolean =>
    near.some(
      (s) =>
        size3(p[0] - s.middle[0], p[1] - s.middle[1], p[2] - s.middle[2]) < s.radius &&
        s.planes.every((q) => reach(q, p) < q[3]),
    );
  for (const slab of parts) {
    near = around.filter((s) => {
      const gap = size3(s.middle[0] - slab.middle[0], s.middle[1] - slab.middle[1], s.middle[2] - slab.middle[2]);
      return s !== slab && gap < s.radius + slab.radius + 0.16;
    });
    for (const { plane: p, points } of slab.faces) {
      if (p[1] < -0.95) continue;
      const mid = middle(points);
      // Faces buried in the neighbouring rock never show.
      const probe = (v: Point, out: number, pull: number): Point => [
        v[0] + (mid[0] - v[0]) * pull + p[0] * out,
        v[1] + (mid[1] - v[1]) * pull + p[1] * out,
        v[2] + (mid[2] - v[2]) * pull + p[2] * out,
      ];
      if (inside(probe(mid, 0.004, 0)) && points.every((v) => inside(probe(v, 0.004, 0.02)))) continue;
      const shade = (v: Point): number => {
        let open = 1;
        for (const out of [0.03, 0.08, 0.16]) if (inside(probe(v, out, 0.04))) open -= 0.17;
        // Crevices and the foot of the cliff stay dark.
        return slab.tint * open * (0.72 + 0.28 * Math.min(1, Math.max(0, v[1]) / 0.35));
      };
      // No two breaks catch the light alike.
      const tone = 0.93 + 0.14 * dice(Math.round((mid[0] * 7 + mid[1] * 13 + mid[2] * 29) * 1000))();
      const lit = points.map(shade);
      const core = shade(mid);
      const put = (v: Point, light: number): void => {
        positions.push(...v);
        normals.push(p[0], p[1], p[2]);
        colors.push(light * tone, light * tone, light * tone * 0.99);
        uvs.push(v[0] + v[2], v[1]);
      };
      // Broad faces shade towards their middle. Worn edges are too narrow for that.
      const broad = points.some((v) => size3(v[0] - mid[0], v[1] - mid[1], v[2] - mid[2]) > 0.08) && faceWidth(points) > 0.05;
      for (let k = broad ? 0 : 1; k < points.length - (broad ? 0 : 1); k++) {
        const next = (k + 1) % points.length;
        if (broad) put(mid, core);
        else put(points[0]!, lit[0]!);
        put(points[k]!, lit[k]!);
        put(points[next]!, lit[next]!);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(normals), 3));
  geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(colors), 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uvs), 2));
  return geo;
}
