import type { GameState } from "../engine/types.ts";

/** Fine classic-Anno isometric square tile dimensions (1x1 road, 2x2 house, 3x3 market/kontor). */
export const FINE_TILE_W = 48;
export const FINE_TILE_H = 24;

export interface PaintedTerrainData {
  width: number;
  height: number;
  originX: number;
  originY: number;
  rgba: Uint8ClampedArray;
}

function terrainScalar(terrain: GameState["tiles"][number]["terrain"]): number {
  switch (terrain) {
    case "deep_water":
      return -0.38;
    case "shallow_water":
      return 0.02;
    case "sand":
      return 0.36;
    case "grass":
      return 0.72;
    case "forest":
      return 0.86;
  }
}

function hash2(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, seed: number): number {
  return (
    smoothNoise(x, y, seed) * 0.55 +
    smoothNoise(x * 2.13, y * 2.13, seed + 17) * 0.3 +
    smoothNoise(x * 4.37, y * 4.37, seed + 41) * 0.15
  );
}

/**
 * Bakes a continuous, organic hand-painted isometric island terrain image
 * directly from the 48x48 fine-square tile grid.
 */
export function bakePaintedTerrain(
  state: GameState,
  scale = 0.5,
): PaintedTerrainData {
  const mw = state.mapWidth;
  const mh = state.mapHeight;

  const elevGrid = new Float32Array(mw * mh);
  const forestGrid = new Float32Array(mw * mh);
  for (let i = 0; i < state.tiles.length; i++) {
    const t = state.tiles[i]!;
    elevGrid[i] = terrainScalar(t.terrain);
    forestGrid[i] = t.terrain === "forest" ? 1 : 0;
  }

  const sampleGrid = (grid: Float32Array, gx: number, gy: number): number => {
    const cx = Math.max(0, Math.min(mw - 1.001, gx));
    const cy = Math.max(0, Math.min(mh - 1.001, gy));
    const x0 = Math.floor(cx);
    const y0 = Math.floor(cy);
    const x1 = Math.min(mw - 1, x0 + 1);
    const y1 = Math.min(mh - 1, y0 + 1);
    const fx = cx - x0;
    const fy = cy - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const v00 = grid[y0 * mw + x0] ?? -0.38;
    const v10 = grid[y0 * mw + x1] ?? -0.38;
    const v01 = grid[y1 * mw + x0] ?? -0.38;
    const v11 = grid[y1 * mw + x1] ?? -0.38;
    const top = v00 + (v10 - v00) * sx;
    const bot = v01 + (v11 - v01) * sx;
    return top + (bot - top) * sy;
  };

  const padX = FINE_TILE_W * 4;
  const padY = FINE_TILE_H * 4;
  const minWorldX = -mh * (FINE_TILE_W / 2) - padX;
  const maxWorldX = mw * (FINE_TILE_W / 2) + padX;
  const minWorldY = -padY;
  const maxWorldY = (mw + mh) * (FINE_TILE_H / 2) + padY;

  const width = Math.ceil((maxWorldX - minWorldX) * scale);
  const height = Math.ceil((maxWorldY - minWorldY) * scale);
  const rgba = new Uint8ClampedArray(width * height * 4);
  const halfW = FINE_TILE_W / 2;
  const halfH = FINE_TILE_H / 2;
  const seed = state.seed;

  for (let py = 0; py < height; py++) {
    const wy = minWorldY + py / scale;
    for (let px = 0; px < width; px++) {
      const wx = minWorldX + px / scale;
      const gx = (wx / halfW + wy / halfH) / 2;
      const gy = (wy / halfH - wx / halfW) / 2;

      const baseH = sampleGrid(elevGrid, gx, gy);
      const forestMix = sampleGrid(forestGrid, gx, gy);

      const coastNoise = (fbm(gx * 0.52, gy * 0.52, seed + 3) - 0.5) * 0.16;
      const brush = fbm(gx * 1.45, gy * 1.45, seed + 99);
      const fine = smoothNoise(gx * 4.0, gy * 4.0, seed + 211);
      const h = baseH + coastNoise;

      const hSouth = sampleGrid(elevGrid, gx + 0.55, gy + 0.55) + coastNoise;
      const slope = h - hSouth;

      let r = 30;
      let g = 82;
      let b = 112;

      if (h < -0.1) {
        const t = Math.max(0, Math.min(1, (h + 0.45) / 0.35)) * 0.85 + brush * 0.2;
        const c = Math.max(0, Math.min(1, t));
        r = 25 + (42 - 25) * c;
        g = 72 + (114 - 72) * c;
        b = 102 + (140 - 102) * c;
      } else if (h < 0.21) {
        const t = (h + 0.1) / 0.31;
        r = 42 + (95 - 42) * t;
        g = 114 + (178 - 114) * t;
        b = 140 + (176 - 140) * t;
        if (h > 0.165) {
          const foam = Math.sin(((h - 0.165) / 0.045) * Math.PI) * (0.45 + brush * 0.55) * 0.78;
          r += (234 - r) * foam;
          g += (246 - g) * foam;
          b += (243 - b) * foam;
        }
      } else if (h < 0.39) {
        const t = ((h - 0.21) / 0.18) * 0.7 + brush * 0.3;
        r = 214 + (232 - 214) * t;
        g = 190 + (211 - 190) * t;
        b = 134 + (154 - 134) * t;
        if (h < 0.25) {
          const wet = (h - 0.21) / 0.04;
          r = 178 + (r - 178) * wet;
          g = 154 + (g - 154) * wet;
          b = 106 + (b - 106) * wet;
        }
      } else if (h < 0.48 && slope > 0.05) {
        const k = Math.min(1, slope * 5) * 0.7 + (1 - fine) * 0.3;
        r = 146 + (106 - 146) * k;
        g = 126 + (92 - 126) * k;
        b = 94 + (68 - 94) * k;
      } else {
        const sunlit = brush * 0.65 + fine * 0.35;
        r = 108 + (155 - 108) * sunlit;
        g = 152 + (188 - 152) * sunlit;
        b = 66 + (92 - 66) * sunlit;

        if (h < 0.45) {
          const edge = (h - 0.39) / 0.06;
          r = 214 + (r - 214) * edge;
          g = 194 + (g - 194) * edge;
          b = 138 + (b - 138) * edge;
        }
        if (forestMix > 0.05) {
          const fm = Math.min(0.85, forestMix * 0.75);
          r += (78 - r) * fm;
          g += (118 - g) * fm;
          b += (52 - b) * fm;
        }
        if (brush > 0.72 && forestMix < 0.2) {
          const gd = Math.min(1, (brush - 0.72) * 1.4);
          r += (178 - r) * gd;
          g += (196 - g) * gd;
          b += (102 - b) * gd;
        }
        if (fine > 0.965 && forestMix < 0.15) {
          r += (245 - r) * 0.75;
          g += (232 - g) * 0.75;
          b += (158 - b) * 0.75;
        }
      }

      const idx = (py * width + px) * 4;
      rgba[idx] = Math.round(r);
      rgba[idx + 1] = Math.round(g);
      rgba[idx + 2] = Math.round(b);
      rgba[idx + 3] = 255;
    }
  }

  return {
    width,
    height,
    originX: minWorldX,
    originY: minWorldY,
    rgba,
  };
}
