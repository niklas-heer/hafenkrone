import { describe, expect, it } from "vitest";
import type { BufferGeometry } from "./geometry.ts";
import * as solids from "./solids.ts";

/** Every position counts with its own weight, so swapped vertices show up. */
const weighted = (values: ArrayLike<number>) =>
  Array.from(values).reduce((sum, value, i) => sum + value * (i * 37 % 101 + 1), 0);

type Shape = [vertices: number, indices: number, position: number, normal: number, uv: number, index: number];
function expectShape(geometry: BufferGeometry, [vertices, indices, position, normal, uv, index]: Shape) {
  expect(geometry.getAttribute("position").count).toBe(vertices);
  expect(geometry.index?.count ?? 0).toBe(indices);
  expect(weighted(geometry.getAttribute("position").array)).toBeCloseTo(position, 3);
  expect(weighted(geometry.getAttribute("normal").array)).toBeCloseTo(normal, 2);
  expect(weighted(geometry.getAttribute("uv").array)).toBeCloseTo(uv, 2);
  expect(weighted(geometry.index?.array ?? [])).toBe(index);
}

/** Recorded from Three.js 0.187, which the artwork was modelled with. Models
 * edit single vertices and index ranges, so the order has to stay the same. */
const RECORDED: [keyof typeof solids, (number | boolean)[], Shape][] = [
  ["BoxGeometry", [1.4, 0.72, 1.26], [24, 36, -36.39, -379, 1157, 22348]],
  ["BoxGeometry", [1, 2, 3, 2, 3, 4], [94, 312, 126.1667, -14, 4831, 708985]],
  ["PlaneGeometry", [0.24, 0.54, 2, 4], [15, 48, 1.095, 761, 707.5, 17194]],
  ["SphereGeometry", [0.067, 8, 4], [45, 144, 3.685, 55, 2265.625, 160364]],
  ["SphereGeometry", [0.065, 6, 4, 0, 6.283185307179586, 0, 2.1362830044410597], [35, 126, 31.4564, 483.9441, 1851.25, 118858]],
  ["CylinderGeometry", [0.072, 0.052, 0.094, 8, 5], [88, 288, 34.6552, -296.9617, 4536.4, 492202]],
  ["CylinderGeometry", [0.066, 0.096, 0.175, 5, 1, true, -0.78, 1.56], [12, 30, 60.2939, 686.4984, 526.6, 8573]],
  ["ConeGeometry", [0.2, 0.6, 5], [23, 30, -96.9525, -340.1402, 1071.3201, 18946]],
  ["TorusGeometry", [0.24, 0.022, 6, 12, 1.7592918860102844], [91, 432, 1355.1736, 623.1943, 4787.75, 992720]],
  ["CircleGeometry", [0.245, 3], [5, 9, 4.2482, 273, 310.9413, 538]],
  ["RingGeometry", [0.43, 0.56, 32], [66, 192, -9.3132, 3372, 3416.9601, 312772]],
  ["OctahedronGeometry", [0.055, 1], [96, 0, 20.3046, 369.1751, 4951, 0]],
  ["IcosahedronGeometry", [0.36, 1], [240, 0, 131.6777, 365.7715, 12451.5156, 0]],
  ["DodecahedronGeometry", [0.042, 0], [108, 0, 0.3676, -289.8434, 5699.0216, 0]],
  ["DodecahedronGeometry", [0.19, 1], [432, 0, -55.619, -292.7315, 22834.7076, 0]],
];

describe("solids", () => {
  it.each(RECORDED)("%s(%j) keeps the vertex order of the artwork", (name, args, shape) => {
    const Solid = solids[name] as unknown as new (...args: (number | boolean)[]) => BufferGeometry;
    const geometry = new Solid(...args);
    expect(geometry.type).toBe(name);
    expectShape(geometry, shape);
  });

  it("turns a lathe profile and remembers its points", () => {
    const points = [{ x: 0.1, y: 0 }, { x: 0.2, y: 0.1 }, { x: 0.15, y: 0.3 }, { x: 0, y: 0.4 }];
    const lathe = new solids.LatheGeometry(points, 10);
    expect(lathe.parameters.points).toBe(points);
    expectShape(lathe, [44, 180, 485.6199, 558.6183, 2180.2667, 196991]);
  });

  it("faces every triangle of a closed solid outwards", () => {
    for (const geometry of [
      new solids.BoxGeometry(1, 2, 3), new solids.SphereGeometry(1, 8, 5), new solids.CylinderGeometry(0.4, 0.7, 1, 7),
      new solids.ConeGeometry(0.5, 1, 6), new solids.OctahedronGeometry(1, 1), new solids.IcosahedronGeometry(1),
      new solids.DodecahedronGeometry(1),
    ]) {
      const position = geometry.getAttribute("position"), { index } = geometry;
      for (let i = 0; i < (index?.count ?? position.count); i += 3) {
        const [a, b, c] = [0, 1, 2].map(k => {
          const at = index ? index.getX(i + k) : i + k;
          return [position.getX(at), position.getY(at), position.getZ(at)] as const;
        }) as [Point, Point, Point];
        const volume = a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) +
          a[2] * (b[0] * c[1] - b[1] * c[0]);
        expect(volume, geometry.type).toBeGreaterThan(0);
      }
    }
  });

  it("offers box faces and cylinder caps as groups", () => {
    expect(new solids.BoxGeometry().groups.map(g => g.start)).toEqual([0, 6, 12, 18, 24, 30]);
    expect(new solids.CylinderGeometry(1, 1, 1, 8).groups.map(g => [g.start, g.count, g.materialIndex]))
      .toEqual([[0, 48, 0], [48, 24, 1], [72, 24, 2]]);
    expect(new solids.ConeGeometry(1, 1, 8).groups.map(g => g.materialIndex)).toEqual([0, 2]);
    expect(new solids.CylinderGeometry(1, 1, 1, 8, 1, true).groups).toHaveLength(1);
  });

  it("switches to 32-bit indices once 16 bits run out", () => {
    expect(new solids.PlaneGeometry(1, 1, 254, 256).index!.array).toBeInstanceOf(Uint16Array);
    expect(new solids.PlaneGeometry(1, 1, 255, 255).index!.array).toBeInstanceOf(Uint32Array);
  });
});

type Point = readonly [number, number, number];
