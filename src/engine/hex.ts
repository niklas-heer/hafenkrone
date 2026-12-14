import type { GridPos } from "./types.ts";

/**
 * Odd-r pointy-top hex grid helpers.
 * Storage stays a compact flat array indexed by (y * width + x),
 * while all neighbors, distances, and rings use true 6-way cube/axial hex math.
 */

export interface CubeCoord {
  q: number;
  r: number;
  s: number;
}

export function offsetToCube(x: number, y: number): CubeCoord {
  const q = x - ((y - (y & 1)) >> 1);
  const r = y;
  const s = -q - r;
  return { q, r, s };
}

export function cubeToOffset(q: number, r: number): GridPos {
  const x = q + ((r - (r & 1)) >> 1);
  return { x, y: r };
}

export function hexDistance(a: GridPos, b: GridPos): number {
  const ca = offsetToCube(a.x, a.y);
  const cb = offsetToCube(b.x, b.y);
  return Math.max(
    Math.abs(ca.q - cb.q),
    Math.abs(ca.r - cb.r),
    Math.abs(ca.s - cb.s),
  );
}

// 6 neighbor deltas for odd-r pointy-top hexes: E, NE, NW, W, SW, SE
const EVEN_ROW_DIRS: readonly GridPos[] = [
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: -1, y: -1 },
  { x: -1, y: 0 },
  { x: -1, y: 1 },
  { x: 0, y: 1 },
];

const ODD_ROW_DIRS: readonly GridPos[] = [
  { x: 1, y: 0 },
  { x: 1, y: -1 },
  { x: 0, y: -1 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 1, y: 1 },
];

export function hexNeighbors(x: number, y: number): GridPos[] {
  const dirs = (y & 1) === 0 ? EVEN_ROW_DIRS : ODD_ROW_DIRS;
  return dirs.map((d) => ({ x: x + d.x, y: y + d.y }));
}

export function cubeRound(fq: number, fr: number): { q: number; r: number } {
  const fs = -fq - fr;
  let rq = Math.round(fq);
  let rr = Math.round(fr);
  const rs = Math.round(fs);

  const dq = Math.abs(rq - fq);
  const dr = Math.abs(rr - fr);
  const ds = Math.abs(rs - fs);

  if (dq > dr && dq > ds) {
    rq = -rr - rs;
  } else if (dr > ds) {
    rr = -rq - rs;
  }
  return { q: rq, r: rr };
}

/**
 * Squashed isometric pointy-top hex layout constants.
 * Width = sqrt(3) * radius; vertical radius is squashed (~0.62) for warm 2.5D tabletop depth.
 */
export const HEX_W = 86;
export const HEX_H = 58;
export const HEX_ROW_STEP = HEX_H * 0.75; // 43.5 px

export function hexToWorld(gx: number, gy: number): { x: number; y: number } {
  // Handle fractional coordinates cleanly for moving carriers, ships, and continuous terrain
  const rowFloor = Math.floor(gy);
  const rowFrac = gy - rowFloor;
  const shift0 = (rowFloor & 1) !== 0 ? 0.5 : 0;
  const shift1 = ((rowFloor + 1) & 1) !== 0 ? 0.5 : 0;
  const rowShift = shift0 + (shift1 - shift0) * rowFrac;
  return {
    x: (gx + rowShift) * HEX_W,
    y: gy * HEX_ROW_STEP,
  };
}

/**
 * Exact continuous world-to-hex inversion using axial rounding.
 */
export function worldToHex(wx: number, wy: number): GridPos {
  // Invert pointy-top hex projection (using axial basis directly)
  const rFloat = wy / HEX_ROW_STEP;
  const qFloat = wx / HEX_W - rFloat * 0.5;
  const rounded = cubeRound(qFloat, rFloat);
  return cubeToOffset(rounded.q, rounded.r);
}

/**
 * Exact continuous fractional offset coordinates for smooth terrain heightfield sampling.
 */
export function worldToFractionalOffset(wx: number, wy: number): { gx: number; gy: number } {
  const gy = wy / HEX_ROW_STEP;
  const rowFloor = Math.floor(gy);
  const rowFrac = gy - rowFloor;
  const shift0 = (rowFloor & 1) !== 0 ? 0.5 : 0;
  const shift1 = ((rowFloor + 1) & 1) !== 0 ? 0.5 : 0;
  const rowShift = shift0 + (shift1 - shift0) * rowFrac;
  const gx = wx / HEX_W - rowShift;
  return { gx, gy };
}

/**
 * Returns the 6 corner vertices of a pointy-top squashed isometric hex centered at (cx, cy).
 */
export function hexPolygonPoints(cx: number, cy: number, scale = 1): Array<[number, number]> {
  const hw = (HEX_W / 2) * scale;
  const hh = (HEX_H / 2) * scale;
  const qh = hh * 0.5;
  return [
    [cx, cy - hh], // top
    [cx + hw, cy - qh], // upper-right
    [cx + hw, cy + qh], // lower-right
    [cx, cy + hh], // bottom
    [cx - hw, cy + qh], // lower-left
    [cx - hw, cy - qh], // upper-left
  ];
}
