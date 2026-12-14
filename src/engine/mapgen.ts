import { nextRandom } from "./rng.ts";
import type { GridPos, TerrainType, Tile } from "./types.ts";

export const DEFAULT_MAP_SIZE = 30;

export interface GeneratedIsland {
  width: number;
  height: number;
  tiles: Tile[];
  kontorPos: GridPos;
  starterRoadPositions: GridPos[];
  rngState: number;
}

/**
 * Generates a natural, cozy coastal island with a calm southern bay,
 * sandy shoreline, open building meadows, and dense pine/oak woods.
 */
export function generateIsland(seed: number, size = DEFAULT_MAP_SIZE): GeneratedIsland {
  let rng = seed | 0;
  const rand = (): number => {
    const r = nextRandom(rng);
    rng = r.nextState;
    return r.value;
  };

  // Randomize a few gentle harmonic lobes so every seed has its own silhouette
  const phase1 = rand() * Math.PI * 2;
  const phase2 = rand() * Math.PI * 2;
  const phase3 = rand() * Math.PI * 2;
  const forestOffsetX = (rand() - 0.5) * 4;
  const forestOffsetY = -2 - rand() * 3;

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

      // Gentle cove on the south-west shore for a natural harbor
      const covePull =
        Math.exp(-Math.pow(angle - Math.PI * 0.52, 2) / 0.22) * 0.14;

      const h = 1.0 - dist + wobble - covePull;
      row.push(h);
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
        // Place lush forest groves mainly in the northern and eastern uplands
        const forestDist = Math.hypot(x - (cx + forestOffsetX), y - (cy + forestOffsetY));
        const groveFactor =
          Math.sin(x * 0.52 + phase1) * Math.cos(y * 0.52 + phase2) +
          (forestDist < size * 0.26 ? 0.35 : -0.15);
        if (h > 0.28 && groveFactor + (noise - 0.5) * 0.45 > 0.32) {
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

  // Find a great southern coastal spot for the starting Kontor:
  // a beach/land tile adjacent to water on the south (+y) and walkable land on the north (-y).
  let kontorPos: GridPos | null = null;
  let bestScore = -Infinity;

  for (let y = Math.floor(size * 0.5); y < size - 3; y++) {
    for (let x = Math.floor(size * 0.25); x < Math.floor(size * 0.75); x++) {
      const tile = getTile(x, y);
      const south = getTile(x, y + 1);
      const north = getTile(x, y - 1);
      const north2 = getTile(x, y - 2);
      if (isLand(tile) && isWater(south) && isLand(north) && isLand(north2)) {
        const centerBias = -Math.abs(x - cx) * 1.4;
        const sandBonus = tile?.terrain === "sand" ? 3 : 0;
        const score = centerBias + sandBonus + y * 0.2;
        if (score > bestScore) {
          bestScore = score;
          kontorPos = { x, y };
        }
      }
    }
  }

  // Fallback: carve a small southern landing if a weird seed had no ideal tile
  if (!kontorPos) {
    kontorPos = { x: Math.floor(cx), y: Math.floor(cy + baseRadius * 0.75) };
    const kTile = getTile(kontorPos.x, kontorPos.y);
    if (kTile) {
      kTile.terrain = "sand";
      kTile.elevation = 1;
    }
    const sTile = getTile(kontorPos.x, kontorPos.y + 1);
    if (sTile) {
      sTile.terrain = "shallow_water";
      sTile.elevation = 0;
    }
  }

  // Clear a small sunny meadow right behind the Kontor so the player has immediate building room
  const starterRoadPositions: GridPos[] = [];
  for (let dy = -3; dy <= -1; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const t = getTile(kontorPos.x + dx, kontorPos.y + dy);
      if (t && (t.terrain === "forest" || t.terrain === "sand")) {
        t.terrain = "grass";
        t.elevation = 2;
      }
    }
  }

  // Ensure at least a nearby forest cluster within walking range of the Kontor
  let nearbyTrees = 0;
  for (let dy = -8; dy <= -2; dy++) {
    for (let dx = -7; dx <= 7; dx++) {
      const t = getTile(kontorPos.x + dx, kontorPos.y + dy);
      if (t?.terrain === "forest") nearbyTrees++;
    }
  }
  if (nearbyTrees < 10) {
    for (let dy = -6; dy <= -4; dy++) {
      for (let dx = 3; dx <= 6; dx++) {
        const t = getTile(kontorPos.x + dx, kontorPos.y + dy);
        if (t && t.terrain === "grass") {
          t.terrain = "forest";
        }
      }
    }
  }

  // Add a 2-tile starter road leading inland from the Kontor
  for (let step = 1; step <= 2; step++) {
    const pos = { x: kontorPos.x, y: kontorPos.y - step };
    const t = getTile(pos.x, pos.y);
    if (t && isLand(t)) {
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
