import type { GameState } from "../engine/types.ts";

/** Isometric tile dimensions for Style A warm painted renderer. */
export const PAINTED_TILE_W = 84;
export const PAINTED_TILE_H = 42;

export interface PaintedTerrainData {
  width: number;
  height: number;
  /** World-space origin (left, top) corresponding to pixel (0, 0) of the baked buffer. */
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

function mixColor(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
  t: number,
): [number, number, number] {
  const c = Math.max(0, Math.min(1, t));
  return [
    Math.round(r1 + (r2 - r1) * c),
    Math.round(g1 + (g2 - g1) * c),
    Math.round(b1 + (b2 - b1) * c),
  ];
}

/**
 * Bakes a continuous, organic hand-painted isometric island terrain image
 * directly from the simulation tile grid (no jagged staircase coastlines).
 */
export function bakePaintedTerrain(
  state: GameState,
  scale = 0.55,
): PaintedTerrainData {
  const mw = state.mapWidth;
  const mh = state.mapHeight;

  // Build scalar elevation & forest grids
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
    // Smoothstep interpolation removes blocky diamond artifacts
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

  // World bounding box of the isometric map with generous sea margin
  const padX = PAINTED_TILE_W * 3;
  const padY = PAINTED_TILE_H * 3;
  const minWorldX = -mh * (PAINTED_TILE_W / 2) - padX;
  const maxWorldX = mw * (PAINTED_TILE_W / 2) + padX;
  const minWorldY = -padY;
  const maxWorldY = (mw + mh) * (PAINTED_TILE_H / 2) + padY;

  const worldW = maxWorldX - minWorldX;
  const worldH = maxWorldY - minWorldY;
  const width = Math.ceil(worldW * scale);
  const height = Math.ceil(worldH * scale);
  const rgba = new Uint8ClampedArray(width * height * 4);

  const halfW = PAINTED_TILE_W / 2;
  const halfH = PAINTED_TILE_H / 2;
  const seed = state.seed;

  for (let py = 0; py < height; py++) {
    const wy = minWorldY + py / scale;
    for (let px = 0; px < width; px++) {
      const wx = minWorldX + px / scale;

      // Invert isometric projection back to continuous tile coordinates
      const gx = (wx / halfW + wy / halfH) / 2;
      const gy = (wy / halfH - wx / halfW) / 2;

      const baseH = sampleGrid(elevGrid, gx, gy);
      const forestMix = sampleGrid(forestGrid, gx, gy);

      // Organic painterly contour perturbation & brushwork grain
      const coastNoise = (fbm(gx * 0.85, gy * 0.85, seed + 3) - 0.5) * 0.16;
      const brush = fbm(gx * 2.4, gy * 2.4, seed + 99);
      const fine = smoothNoise(gx * 6.5, gy * 6.5, seed + 211);
      const h = baseH + coastNoise;

      // Estimate gentle south-east slope for warm rocky coastal bluff shading
      const hSouth = sampleGrid(elevGrid, gx + 0.35, gy + 0.35) + coastNoise;
      const slope = h - hSouth;

      let r = 30;
      let g = 82;
      let b = 112;

      if (h < -0.1) {
        // Deep painterly sea
        const t = Math.max(0, Math.min(1, (h + 0.45) / 0.35));
        [r, g, b] = mixColor(25, 72, 102, 42, 114, 140, t * 0.85 + brush * 0.2);
      } else if (h < 0.21) {
        // Shimmering turquoise coastal shallows
        const t = (h + 0.1) / 0.31;
        [r, g, b] = mixColor(42, 114, 140, 95, 178, 176, t);
        // Gentle painted surf foam right along the curved shoreline
        if (h > 0.165) {
          const foamStrength = Math.sin(((h - 0.165) / 0.045) * Math.PI) * (0.45 + brush * 0.55);
          [r, g, b] = mixColor(r, g, b, 234, 246, 243, foamStrength * 0.78);
        }
      } else if (h < 0.39) {
        // Warm sunlit golden sandy beach with subtle coastal pebbles
        const t = (h - 0.21) / 0.18;
        [r, g, b] = mixColor(214, 190, 134, 232, 211, 154, t * 0.7 + brush * 0.3);
        if (h < 0.25) {
          // Wet sand darkening right by the surf
          [r, g, b] = mixColor(178, 154, 106, r, g, b, (h - 0.21) / 0.04);
        }
        if (fine > 0.88) {
          [r, g, b] = mixColor(r, g, b, 152, 136, 108, 0.35);
        }
      } else if (h < 0.48 && slope > 0.05) {
        // Warm rocky coastal bluff transition between beach and sunlit meadow
        [r, g, b] = mixColor(146, 126, 94, 106, 92, 68, Math.min(1, slope * 5) * 0.7 + (1 - fine) * 0.3);
      } else {
        // Lush warm hand-painted European sunlit meadow grass
        const sunlit = brush * 0.65 + fine * 0.35;
        [r, g, b] = mixColor(108, 152, 66, 155, 188, 92, sunlit);

        // Soft sandy-grass transition along inland beach edge
        if (h < 0.45) {
          const edge = (h - 0.39) / 0.06;
          [r, g, b] = mixColor(214, 194, 138, r, g, b, edge);
        }

        // Deeper mossy green shading under forest groves
        if (forestMix > 0.05) {
          [r, g, b] = mixColor(r, g, b, 78, 118, 52, Math.min(0.85, forestMix * 0.75));
        }

        // Warm golden sunlit patches & occasional wildflowers
        if (brush > 0.72 && forestMix < 0.2) {
          [r, g, b] = mixColor(r, g, b, 178, 196, 102, (brush - 0.72) * 1.4);
        }
        if (fine > 0.965 && forestMix < 0.15) {
          [r, g, b] = mixColor(r, g, b, 245, 232, 158, 0.75);
        }
      }

      const idx = (py * width + px) * 4;
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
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
