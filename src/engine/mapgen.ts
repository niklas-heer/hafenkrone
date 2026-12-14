import { nextRandom } from "./rng.ts";
import type { GridPos, TerrainType, Tile } from "./types.ts";

export const DEFAULT_MAP_SIZE = 48;

export interface GeneratedIsland {
  width: number;
  height: number;
  tiles: Tile[];
  kontorPos: GridPos;
  starterRoadPositions: GridPos[];
  rngState: number;
}

/**
 * Generates a rich 48x48 fine-square Anno island with an organic southern harbor bay,
 * sandy beaches, open building meadows for dense town blocks, and lush forest groves.
 */
export function generateIsland(seed: number, size = DEFAULT_MAP_SIZE): GeneratedIsland {
  let rng = seed | 0;
  const rand = (): number => {
    const r = nextRandom(rng);
    rng = r.nextState;
    return r.value;
  };

  const phase1 = rand() * Math.PI * 2;
  const phase2 = rand() * Math.PI * 2;
  const phase3 = rand() * Math.PI * 2;
  const forestOffsetX = (rand() - 0.5) * 6;
  const forestOffsetY = -4 - rand() * 4;

  const cx = size / 2;
  const cy = size / 2;
  const baseRadius = size * 0.36;

  const heightMap: number[][] = [];
  for (let y = 0; y < size; y++) {
    const row: number[] = [];
    for (let x = 0; x < size; x++) {
      const dx = (x - cx) / baseRadius;
      const dy = (y - cy) / (baseRadius * 0.94);
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);

      const wobble =
        0.13 * Math.sin(angle * 3 + phase1) +
        0.09 * Math.cos(angle * 5 + phase2) +
        0.06 * Math.sin(angle * 2 + phase3);

      const covePull = Math.exp(-Math.pow(angle - Math.PI * 0.52, 2) / 0.22) * 0.14;
      row.push(1.0 - dist + wobble - covePull);
    }
    heightMap.push(row);
  }

  const tiles: Tile[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const h = heightMap[y]?.[x] ?? -1;
      const noise = rand();
      let terrain: TerrainType;
      let elevation: number;

      if (h < -0.1) {
        terrain = "deep_water";
        elevation = 0;
      } else if (h < 0.04) {
        terrain = "shallow_water";
        elevation = 0;
      } else if (h < 0.16) {
        terrain = "sand";
        elevation = 1;
      } else {
        const forestDist = Math.hypot(x - (cx + forestOffsetX), y - (cy + forestOffsetY));
        const groveFactor =
          Math.sin(x * 0.32 + phase1) * Math.cos(y * 0.32 + phase2) +
          (forestDist < size * 0.27 ? 0.36 : -0.15);
        if (h > 0.28 && groveFactor + (noise - 0.5) * 0.42 > 0.32) {
          terrain = "forest";
        } else {
          terrain = "grass";
        }
        elevation = 2;
      }

      tiles.push({
        x,
        y,
        terrain,
        elevation,
        variant: Math.floor(rand() * 4),
        buildingId: null,
      });
    }
  }

  const getTile = (x: number, y: number): Tile | undefined =>
    x >= 0 && y >= 0 && x < size && y < size ? tiles[y * size + x] : undefined;
  const isWater = (t: Tile | undefined): boolean =>
    t !== undefined && (t.terrain === "deep_water" || t.terrain === "shallow_water");
  const isLand = (t: Tile | undefined): boolean =>
    t !== undefined && (t.terrain === "sand" || t.terrain === "grass" || t.terrain === "forest");

  // Pick a clean southern coastal spot for the 3x3 Kontor
  let kontorPos: GridPos | null = null;
  let bestScore = -Infinity;

  for (let y = Math.floor(size * 0.52); y < size - 6; y++) {
    for (let x = Math.floor(size * 0.25); x < Math.floor(size * 0.72); x++) {
      let footprintLand = true;
      for (let dy = 0; dy < 3 && footprintLand; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          if (!isLand(getTile(x + dx, y + dy))) {
            footprintLand = false;
            break;
          }
        }
      }
      if (!footprintLand) continue;

      const southWater =
        isWater(getTile(x, y + 3)) ||
        isWater(getTile(x + 1, y + 3)) ||
        isWater(getTile(x + 2, y + 3));
      const northLand =
        isLand(getTile(x + 1, y - 1)) &&
        isLand(getTile(x + 1, y - 2)) &&
        isLand(getTile(x + 1, y - 4));

      if (southWater && northLand) {
        const centerBias = -Math.abs(x + 1 - cx) * 1.4;
        const sandBonus = getTile(x + 1, y + 2)?.terrain === "sand" ? 3 : 0;
        const score = centerBias + sandBonus + y * 0.2;
        if (score > bestScore) {
          bestScore = score;
          kontorPos = { x, y };
        }
      }
    }
  }

  if (!kontorPos) {
    kontorPos = { x: Math.floor(cx) - 1, y: Math.floor(cy + baseRadius * 0.68) };
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        const t = getTile(kontorPos.x + dx, kontorPos.y + dy);
        if (t) {
          t.terrain = "sand";
          t.elevation = 1;
        }
      }
    }
    for (let dx = 0; dx < 3; dx++) {
      const s = getTile(kontorPos.x + dx, kontorPos.y + 3);
      if (s) {
        s.terrain = "shallow_water";
        s.elevation = 0;
      }
    }
  }

  // Clear a sunny meadow behind the 3x3 Kontor for the starter village square
  for (let dy = -6; dy <= -1; dy++) {
    for (let dx = -4; dx <= 6; dx++) {
      const t = getTile(kontorPos.x + dx, kontorPos.y + dy);
      if (t && (t.terrain === "forest" || t.terrain === "sand")) {
        t.terrain = "grass";
        t.elevation = 2;
      }
    }
  }

  // Guarantee a lush forest grove within walking distance
  let nearbyTrees = 0;
  for (let dy = -14; dy <= -4; dy++) {
    for (let dx = -12; dx <= 14; dx++) {
      const t = getTile(kontorPos.x + dx, kontorPos.y + dy);
      if (t?.terrain === "forest") nearbyTrees++;
    }
  }
  if (nearbyTrees < 20) {
    for (let dy = -11; dy <= -6; dy++) {
      for (let dx = 7; dx <= 12; dx++) {
        const t = getTile(kontorPos.x + dx, kontorPos.y + dy);
        if (t && t.terrain === "grass") t.terrain = "forest";
      }
    }
  }

  // Add a crisp 4-tile 1x1 starter road leading inland from the Kontor center
  const starterRoadPositions: GridPos[] = [];
  for (let step = 1; step <= 4; step++) {
    const pos = { x: kontorPos.x + 1, y: kontorPos.y - step };
    if (isLand(getTile(pos.x, pos.y))) {
      starterRoadPositions.push(pos);
    }
  }

  return {
    width: size,
    height: size,
    tiles,
    kontorPos,
    starterRoadPositions,
    rngState: rng,
  };
}
