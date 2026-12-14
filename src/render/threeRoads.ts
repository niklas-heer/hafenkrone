import * as THREE from "three";
import { getTile } from "../engine/pathfinding.ts";
import type { Building, GameState } from "../engine/types.ts";
import { hash2D } from "./threeTerrain.ts";

/** One continuous cobbled surface. Round exposed corners and bend the stone
 * apron down to meet the earth. Neighboring tiles share UVs and heights. */
export function roadSurface(
  state: GameState,
  roads: Building[],
  height: (x: number, z: number, lift: number) => number,
) {
  const vertices: number[] = [],
    colors: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  const point = (x: number, z: number, shade: number, lift: number) => {
    vertices.push(x, height(x, z, lift), z);
    uv.push(x * 0.68, z * 0.68);
    colors.push(shade, shade * 0.95, shade * 0.83);
  };
  const joined = (x: number, y: number) => getTile(state, x, y)?.buildingId != null;
  for (const { x, y } of roads) {
    const base = vertices.length / 3;
    point(x, y, 1.12, 0.049);
    // Four sides, starting on the northern edge. Neighbor checks include building entrances.
    const sides = [joined(x, y - 1), joined(x + 1, y), joined(x, y + 1), joined(x - 1, y)];
    const pieces = 8,
      total = pieces * 4;
    for (let i = 0; i < total; i++) {
      const side = Math.floor(i / pieces);
      const turn = (side * Math.PI) / 2;
      const t = ((i % pieces) / pieces) * 2 - 1;
      const other = sides[(side + (t < 0 ? 3 : 1)) % 4];
      const edge = sides[side];
      const noise = hash2D(x * 23 + i, y, state.seed);
      const w = 0.335 + noise * 0.024;
      // Shoulders narrow as the street approaches an open edge.
      const offset = edge ? 0.5 : other ? 0.318 : w * (1 - 0.27 * Math.pow(t, 4));
      const span = other ? 0.5 : edge ? 0.318 : 0.258;
      const dx = Math.cos(turn) * span * t + Math.sin(turn) * offset;
      const dz = Math.sin(turn) * span * t - Math.cos(turn) * offset;
      const verge = !edge || (!other && Math.abs(t) === 1);
      const lane = 0.98 + 0.12 * noise;
      for (const [scale, shade, lift] of [
        [0.56, lane, 0.05],
        [0.92, verge ? 0.84 : lane, 0.044],
        [1, verge ? 0.49 : lane, verge ? 0.016 : 0.044],
      ] as const) {
        point(x + dx * scale, y + dz * scale, shade, lift);
      }
      const a = base + 1 + i * 3,
        b = base + 1 + ((i + 1) % total) * 3;
      indices.push(base, b, a, a, b, b + 1, a, b + 1, a + 1, a + 1, b + 1, b + 2, a + 1, b + 2, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
