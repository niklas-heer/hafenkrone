import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Vector2, Vector3 } from "./math.ts";
import { CatmullRomCurve3, ExtrudeGeometry, Shape, ShapeGeometry, TubeGeometry } from "./shapes.ts";

type Attributes = { getAttribute(name: string): { array: ArrayLike<number>; count: number }; index?: { array: ArrayLike<number> } | null };
type Pen = Pick<Shape, "moveTo" | "lineTo" | "quadraticCurveTo" | "absarc" | "closePath">;

/** Triangles as rows of position, normal and uv, so vertex order and indexing do not matter. */
function triangles(geometry: object): number[][] {
  const geo = geometry as Attributes;
  const [position, normal, uv] = ["position", "normal", "uv"].map(name => geo.getAttribute(name).array) as [ArrayLike<number>, ArrayLike<number>, ArrayLike<number>];
  const corners = geo.index ? Array.from(geo.index.array) : Array.from({ length: position.length / 3 }, (_, i) => i);
  const rows: number[][] = [];
  for (let i = 0; i < corners.length; i += 3) {
    const three = corners.slice(i, i + 3).map(v =>
      [0, 1, 2].map(k => position[v * 3 + k]!).concat([0, 1, 2].map(k => normal[v * 3 + k]!), [0, 1].map(k => uv[v * 2 + k]!)));
    // Start at the same corner without changing the winding.
    const key = three.map(c => c.slice(0, 3).map(n => (Math.round(n * 1e5) + 0).toString().padStart(9)).join());
    const first = key.indexOf([...key].sort()[0]!);
    rows.push([0, 1, 2].flatMap(k => three[(first + k) % 3]!));
  }
  const name = (row: number[]) => row.map(n => (Math.round(n * 1e4) + 0).toString().padStart(9)).join();
  return rows.map(row => [name(row), row] as const).sort(([a], [b]) => a < b ? -1 : 1).map(([, row]) => row);
}

function expectClose(actual: number[][], expected: number[][]) {
  expect(actual.length).toBe(expected.length);
  let worst = 0;
  actual.forEach((row, i) => row.forEach((n, k) => { worst = Math.max(worst, Math.abs(n - expected[i]![k]!)); }));
  expect(worst).toBeLessThan(1e-5);
}

const facesZ = (row: number[]) => Math.abs(row[5]!) > .99999;
/** Signed area seen from +Z. */
const area = (rows: number[][]) => rows.reduce((sum, r) =>
  sum + ((r[8]! - r[0]!) * (r[17]! - r[1]!) - (r[9]! - r[1]!) * (r[16]! - r[0]!)) / 2, 0);

/** Any diagonals may split a flat face. Its area, paint and triangle count may not change. */
function expectSameFace(actual: number[][], expected: number[][]) {
  expect(actual.length).toBe(expected.length);
  expect(area(actual)).toBeCloseTo(area(expected), 5);
  const sign = Math.sign(area(expected));
  for (const row of actual) {
    expect(Math.sign(area([row]))).toBe(sign);
    for (let c = 0; c < 24; c += 8) {
      expect(row[c + 5]).toBeCloseTo(sign, 5);
      expect([row[c + 6], row[c + 7]]).toEqual([row[c], row[c + 1]]);
    }
  }
}

const outlines: Record<string, (s: Pen) => void> = {
  pediment: s => { s.moveTo(-1, 0); s.lineTo(1, 0); s.lineTo(0, .6); s.closePath(); },
  "clockwise gable": s => { s.moveTo(-.8, 0); s.lineTo(-.4, .5); s.lineTo(0, .7); s.lineTo(.4, .5); s.lineTo(.8, 0); s.closePath(); },
  "door surround": s => {
    s.moveTo(-.3, 0); s.lineTo(-.3, .5); s.absarc(0, .5, .3, Math.PI, 0, true); s.lineTo(.3, 0);
    s.lineTo(.22, 0); s.lineTo(.22, .5); s.absarc(0, .5, .22, 0, Math.PI, false); s.lineTo(-.22, 0); s.closePath();
  },
  "archway with corners on its straight base": s => {
    s.moveTo(-.6, 0); s.lineTo(-.5, 0); s.lineTo(-.4, 0); s.lineTo(-.4, .5); s.absarc(0, .5, .4, Math.PI, 0, true);
    s.lineTo(.4, 0); s.lineTo(.6, 0); s.lineTo(.6, 1); s.lineTo(-.6, 1); s.closePath();
  },
  shield: s => {
    s.moveTo(-.3, .4); s.lineTo(.3, .4); s.lineTo(.3, -.05); s.quadraticCurveTo(.25, -.29, 0, -.4);
    s.quadraticCurveTo(-.25, -.29, -.3, -.05); s.closePath();
  },
  "planning arrow": s => { s.moveTo(0, .71); s.lineTo(-.57, -.5); s.lineTo(0, -.22); s.lineTo(.57, -.5); s.closePath(); },
  "gable with a doubled peak": s => {
    s.moveTo(1, 0); s.lineTo(1, .24); s.lineTo(.5, .24); s.lineTo(.5, .6); s.lineTo(0, 1); s.lineTo(-0, 1);
    s.lineTo(-.5, .6); s.lineTo(-.5, .24); s.lineTo(-1, .24); s.lineTo(-1, 0);
  },
  fish: s => [[-.64, 0], [-.2, -.3], [.26, -.08], [.6, -.3], [.48, 0], [.6, .3], [.26, .08], [-.2, .3]]
    .forEach(([x, y], i) => i ? s.lineTo(x!, y!) : s.moveTo(x!, y!)),
};

function draw(name: string): [Shape, THREE.Shape] {
  const shape = new Shape(), oracle = new THREE.Shape();
  outlines[name]!(shape);
  outlines[name]!(oracle as unknown as Pen);
  return [shape, oracle];
}

describe.each(Object.keys(outlines))("%s", name => {
  const [shape, oracle] = draw(name);

  it("samples the outline like the reference", () => {
    const flat = (points: { x: number; y: number }[]) => points.flatMap(p => [p.x, p.y]);
    const actual = flat(shape.getPoints(6)), expected = flat(oracle.getPoints(6));
    expect(actual.length).toBe(expected.length);
    actual.forEach((n, i) => expect(n).toBeCloseTo(expected[i]!, 12));
  });

  it.each([
    { depth: .3, bevelEnabled: false, curveSegments: 6 },
    { depth: .3, bevelEnabled: true, bevelThickness: .1, bevelSize: .03, bevelSegments: 2, curveSegments: 6 },
  ])("extrudes the same walls and caps, bevel $bevelEnabled", options => {
    const geo = new ExtrudeGeometry(shape, options);
    const actual = triangles(geo), expected = triangles(new THREE.ExtrudeGeometry(oracle, options));
    const not = (row: number[]) => !facesZ(row);
    expectClose(actual.filter(not), expected.filter(not));
    for (const side of [-1, 1]) {
      const cap = (row: number[]) => facesZ(row) && Math.sign(row[5]!) === side;
      expectSameFace(actual.filter(cap), expected.filter(cap));
    }
    expect(geo.index).toBeNull();
    expect(geo.groups).toEqual(new THREE.ExtrudeGeometry(oracle, options).groups);
  });

  it("fills a flat shape facing +Z", () => {
    expectSameFace(triangles(new ShapeGeometry(shape)), triangles(new THREE.ShapeGeometry(oracle)));
  });
});

describe("Shape", () => {
  it("takes a list of corners", () => {
    const corners = [[0, 0], [2, 0], [2, 1]] as const;
    const shape = new Shape(corners.map(([x, y]) => new Vector2(x, y)));
    expect(shape.getPoints().map(p => [p.x, p.y])).toEqual(corners);
  });

  it.each([[0, 7, false], [0, -7, true], [1, 1, false], [2, -1, false], [-1, 2, true], [0, Math.PI * 2, false], [0, Math.PI * 2, true]])(
    "sweeps an arc from %s to %s, clockwise %s, like the reference", (from, to, clockwise) => {
      const end = (s: Shape | THREE.Shape) => {
        s.moveTo(1, 2);
        s.lineTo(3, 4);
        s.absarc(0, 0, 2, from, to, clockwise);
        return s.getPoints(4).flatMap(p => [p.x, p.y]);
      };
      const actual = end(new Shape()), expected = end(new THREE.Shape());
      expect(actual.length).toBe(expected.length);
      actual.forEach((n, i) => expect(n).toBeCloseTo(expected[i]!, 10));
    });

  it("rejects an outline that crosses itself instead of leaving a hole in the model", () => {
    const bow = new Shape([[0, 0], [2, 2], [2, 0], [0, 3]].map(([x, y]) => new Vector2(x, y)));
    expect(() => new ExtrudeGeometry(bow, { bevelEnabled: false })).toThrow("crosses itself");
  });
});

describe("ropes", () => {
  const ropes = {
    sagging: [[0, 1, 0], [.25, .9, .1], [.5, .85, .2], [.75, .9, .3], [1, 1, .4]],
    level: [[0, 0, 0], [0, 0, 1], [0, 0, 2]],
    vertical: [[1, 0, 1], [1, 2, 1]],
    "unevenly spaced": [[0, 0, 0], [.1, .4, 0], [2, .5, .7], [2.1, -1, 1]],
  } as const;

  it.each(Object.entries(ropes))("follows a %s rope without twisting", (_, points) => {
    const path = new CatmullRomCurve3(points.map(p => new Vector3(...p)));
    const oracle = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    for (const u of [0, .13, .5, .77, 1]) {
      const p = path.getPointAt(u), q = oracle.getPointAt(u);
      expect(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)).toBeLessThan(1e-9);
    }
    const tube = new TubeGeometry(path, 5, .02, 3, false), expected = new THREE.TubeGeometry(oracle, 5, .02, 3, false);
    expect(Array.from(tube.index!.array)).toEqual(Array.from(expected.index!.array));
    // The reference estimates directions by sampling nearby points, so its
    // normals are only good to about three digits at the ends of a sharp bend.
    for (const [name, tolerance] of [["position", 1e-4], ["normal", 2e-3], ["uv", 1e-7]] as const) {
      const a = tube.getAttribute(name).array, b = expected.getAttribute(name).array;
      expect(a.length).toBe(b.length);
      expect(Math.max(...Array.from(a, (n, i) => Math.abs(n - b[i]!))), name).toBeLessThan(tolerance);
    }
  });

  it("stays finite when points repeat", () => {
    const path = new CatmullRomCurve3([[0, 0, 0], [0, 0, 0], [1, 0, 0]].map(p => new Vector3(p[0], p[1], p[2])));
    expect(Array.from(new TubeGeometry(path, 4, .1, 3).getAttribute("position").array).every(Number.isFinite)).toBe(true);
  });
});
