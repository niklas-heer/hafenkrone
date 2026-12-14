import { hexNeighbors, hexToWorld } from "./hex.ts";
import { nextRandom } from "./rng.ts";
import type { GridPos, TerrainType, Tile } from "./types.ts";

export const DEFAULT_MAP_SIZE = 28;

export interface GeneratedIsland {
  width: number;
  height: number;
  tiles: Tile[];
  kontorPos: GridPos;
  starterRoadPositions: GridPos[];
  rngState: number;
}

/**
 * Generates a natural coastal hex island with a calm southern harbor bay,
 * curved sandy coves, open building meadows, and dense pine/oak woods.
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
  const forestOffsetX = (rand() - 0.5) * 4;
  const forestOffsetY = -2.2 - rand() * 2.5;

  const centerWorld = hexToWorld(size / 2, size / 2);
  const baseRadius = size * 0.34 * 86;

  const heightMap: number[][] = [];
  for (let y = 0; y < size; y++) {
    const row: number[] = [];
    for (let x = 0; x < size; x++) {
      const wp = hexToWorld(x, y);
      // Normalize using circular visual world coordinates so the hex island is truly round
      const dx = (wp.x - centerWorld.x) / baseRadius;
      const dy = (wp.y - centerWorld.y) / (baseRadius * 0.62);
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);

      const wobble =
        0.13 * Math.sin(angle * 3 + phase1) +
        0.09 * Math.cos(angle * 5 + phase2) +
        0.05 * Math.sin(angle * 2 + phase3);

      // Calm harbor cove along the south-west shore
      const covePull = Math.exp(-Math.pow(angle - Math.PI * 0.56, 2) / 0.24) * 0.14;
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
      } else if (h < 0.05) {
        terrain = "shallow_water";
        elevation = 0;
      } else if (h < 0.18) {
        terrain = "sand";
        elevation = 1;
      } else {
        const forestDist = Math.hypot(x - (size / 2 + forestOffsetX), y - (size / 2 + forestOffsetY));
        const groveFactor =
          Math.sin(x * 0.55 + phase1) * Math.cos(y * 0.55 + phase2) +
          (forestDist < size * 0.28 ? 0.36 : -0.14);
        if (h > 0.28 && groveFactor + (noise - 0.5) * 0.42 > 0.3) {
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

  // Pick a great southern coastal hex for the Kontor with water to the south and land inland
  let kontorPos: GridPos | null = null;
  let bestScore = -Infinity;
  for (let y = Math.floor(size * 0.52); y < size - 3; y++) {
    for (let x = Math.floor(size * 0.25); x < Math.floor(size * 0.75); x++) {
      const tile = getTile(x, y);
      if (!isLand(tile)) continue;
      const neighbors = hexNeighbors(x, y).map((p) => getTile(p.x, p.y));
      const southWater = neighbors.some((n) => n && n.y > y && isWater(n));
      const northLand = neighbors.filter((n) => n && n.y < y && isLand(n)).length >= 2;
      if (southWater && northLand) {
        const centerBias = -Math.abs(x - size / 2) * 1.4;
        const sandBonus = tile?.terrain === "sand" ? 3 : 0;
        const score = centerBias + sandBonus + y * 0.25;
        if (score > bestScore) {
          bestScore = score;
          kontorPos = { x, y };
        }
      }
    }
  }

  if (!kontorPos) {
    kontorPos = { x: Math.floor(size / 2), y: Math.floor(size * 0.72) };
    const kTile = getTile(kontorPos.x, kontorPos.y);
    if (kTile) {
      kTile.terrain = "sand";
      kTile.elevation = 1;
    }
    const southN = hexNeighbors(kontorPos.x, kontorPos.y).find((p) => p.y > kontorPos!.y);
    if (southN) {
      const sTile = getTile(southN.x, southN.y);
      if (sTile) {
        sTile.terrain = "shallow_water";
        sTile.elevation = 0;
      }
    }
  }

  // Clear a sunny meadow behind the Kontor for comfortable initial town planning
  for (let dy = -3; dy <= -1; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const t = getTile(kontorPos.x + dx, kontorPos.y + dy);
      if (t && (t.terrain === "forest" || t.terrain === "sand")) {
        t.terrain = "grass";
        t.elevation = 2;
      }
    }
  }

  // Guarantee a rich nearby forest grove within walking range
  let nearbyTrees = 0;
  for (let dy = -7; dy <= -2; dy++) {
    for (let dx = -6; dx <= 6; dx++) {
      const t = getTile(kontorPos.x + dx, kontorPos.y + dy);
      if (t?.terrain === "forest") nearbyTrees++;
    }
  }
  if (nearbyTrees < 10) {
    for (let dy = -5; dy <= -3; dy++) {
      for (let dx = 3; dx <= 5; dx++) {
        const t = getTile(kontorPos.x + dx, kontorPos.y + dy);
        if (t && t.terrain === "grass") t.terrain = "forest";
      }
    }
  }

  // Place a 2-hex starter lane leading inland from the Kontor
  const starterRoadPositions: GridPos[] = [];
  let cursor = kontorPos;
  for (let step = 0; step < 2; step++) {
    const next = hexNeighbors(cursor.x, cursor.y).find((p) => {
      const t = getTile(p.x, p.y);
      return p.y < cursor.y && isLand(t);
    });
    if (next) {
      starterRoadPositions.push(next);
      cursor = next;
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
