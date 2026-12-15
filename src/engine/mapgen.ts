import { chartSeed, missionIndex } from "./destinations.ts";
import { frontierSettings, generateFrontierIsland } from "./frontiers.ts";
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
 * Seeds of the hand-shaped voyage islands. Frontier seeds (see `frontiers.ts`) use the
 * reserved range 1_000_000_000..1_999_999_999; every other seed uses the classic shape.
 */
export const VOYAGE_SEEDS = { bucht: 104729, wald: 271828, riff: 314159, krone: 161803 } as const;

/** A soft round bump (h > 0) or dip (h < 0) in island-radius units around the map centre. */
interface Blob {
  x: number;
  y: number;
  r: number;
  h: number;
}

interface IslandProfile {
  /** Island radius as a share of the map size. */
  radius: number;
  /** North-south stretch of the radius. */
  squash: number;
  wobble: number;
  /** Depth of the southern harbor cove. */
  cove: number;
  blobs: readonly Blob[];
  /** Bias for forest groves: positive grows woods, negative leaves open meadows. */
  forest: number;
  /** Height above which sand turns into meadow or forest. */
  sand: number;
}

const CLASSIC: IslandProfile = {
  radius: 0.36,
  squash: 0.94,
  wobble: 1,
  cove: 0.14,
  blobs: [],
  forest: 0,
  sand: 0.16,
};

const VOYAGE_PROFILES: ReadonlyMap<number, IslandProfile> = new Map([
  // Hafenbucht: a horseshoe of meadows around a wide, sheltered southern bay.
  [
    VOYAGE_SEEDS.bucht,
    {
      radius: 0.39,
      squash: 0.86,
      wobble: 0.6,
      cove: 0,
      blobs: [
        { x: 0, y: 0.82, r: 0.52, h: -0.85 },
        { x: -0.72, y: 0.62, r: 0.3, h: 0.3 },
        { x: 0.72, y: 0.62, r: 0.3, h: 0.3 },
      ],
      forest: -0.1,
      sand: 0.16,
    },
  ],
  // Waldinsel: a round, hilly island under dense woods with a few clearings.
  [
    VOYAGE_SEEDS.wald,
    {
      radius: 0.37,
      squash: 1,
      wobble: 0.7,
      cove: 0.14,
      blobs: [{ x: 0, y: -0.45, r: 0.5, h: 0.25 }],
      forest: 0.4,
      sand: 0.12,
    },
  ],
  // Riffinsel: a long, low sandbank between reefs and islets, rich in coast, poor in wood.
  [
    VOYAGE_SEEDS.riff,
    {
      radius: 0.42,
      squash: 0.52,
      wobble: 0.5,
      cove: 0.08,
      blobs: [
        { x: -0.62, y: -1.05, r: 0.14, h: 0.5 },
        { x: 0.25, y: -1.2, r: 0.12, h: 0.45 },
        { x: 0.82, y: -0.95, r: 0.16, h: 0.5 },
        { x: -0.35, y: -0.15, r: 0.32, h: 0.12 },
      ],
      forest: -0.3,
      sand: 0.24,
    },
  ],
  // Kroneninsel: a broad southern shore rising to three wooded northern peaks.
  [
    VOYAGE_SEEDS.krone,
    {
      radius: 0.33,
      squash: 0.8,
      wobble: 0.45,
      cove: 0.1,
      blobs: [
        { x: -0.85, y: -0.95, r: 0.36, h: 0.55 },
        { x: 0, y: -1.2, r: 0.36, h: 0.6 },
        { x: 0.85, y: -0.95, r: 0.36, h: 0.55 },
        { x: -0.42, y: -0.95, r: 0.14, h: -0.35 },
        { x: 0.42, y: -0.95, r: 0.14, h: -0.35 },
        { x: 0, y: 0.35, r: 0.7, h: 0.12 },
      ],
      forest: 0.12,
      sand: 0.16,
    },
  ],
]);

/** Marks every water tile connected to the map edge, so a harbor never opens onto a lake. */
function oceanMask(tiles: Tile[], size: number): Uint8Array {
  const ocean = new Uint8Array(tiles.length);
  const queue: number[] = [];
  const visit = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = y * size + x;
    const t = tiles[i]!;
    if (ocean[i] || (t.terrain !== "deep_water" && t.terrain !== "shallow_water")) return;
    ocean[i] = 1;
    queue.push(i);
  };
  for (let k = 0; k < size; k++) {
    visit(k, 0);
    visit(k, size - 1);
    visit(0, k);
    visit(size - 1, k);
  }
  while (queue.length > 0) {
    const i = queue.pop()!;
    const x = i % size;
    const y = Math.floor(i / size);
    visit(x + 1, y);
    visit(x - 1, y);
    visit(x, y + 1);
    visit(x, y - 1);
  }
  return ocean;
}

/**
 * Generates a rich 48x48 fine-square Anno island with an organic southern harbor bay,
 * sandy beaches, open building meadows for dense town blocks, and lush forest groves.
 */
export function generateIsland(seed: number, size = DEFAULT_MAP_SIZE): GeneratedIsland {
  // Frontier seeds carry their own map size and style.
  const mission = missionIndex(seed);
  if (mission !== null) seed = chartSeed(mission);
  const frontier = frontierSettings(seed);
  if (frontier) return generateFrontierIsland(seed, frontier);
  const voyage = VOYAGE_PROFILES.get(seed);
  const profile = voyage ?? CLASSIC;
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
  const baseRadius = size * profile.radius;

  const heightMap: number[][] = [];
  for (let y = 0; y < size; y++) {
    const row: number[] = [];
    for (let x = 0; x < size; x++) {
      const dx = (x - cx) / baseRadius;
      const dy = (y - cy) / (baseRadius * profile.squash);
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);

      const wobble =
        (0.13 * Math.sin(angle * 3 + phase1) +
          0.09 * Math.cos(angle * 5 + phase2) +
          0.06 * Math.sin(angle * 2 + phase3)) *
        profile.wobble;

      const covePull = Math.exp(-Math.pow(angle - Math.PI * 0.52, 2) / 0.22) * profile.cove;
      let shape = 0;
      for (const b of profile.blobs) {
        shape += b.h * Math.exp(-((dx - b.x) ** 2 + (dy - b.y) ** 2) / (b.r * b.r));
      }
      row.push(1.0 - dist + wobble - covePull + shape);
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
      } else if (h < profile.sand) {
        terrain = "sand";
        elevation = 1;
      } else {
        const forestDist = Math.hypot(x - (cx + forestOffsetX), y - (cy + forestOffsetY));
        const groveFactor =
          Math.sin(x * 0.32 + phase1) * Math.cos(y * 0.32 + phase2) +
          (forestDist < size * 0.27 ? 0.36 : -0.15) +
          profile.forest;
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

  // Voyage islands only dock where the merchant can actually sail in.
  const ocean = voyage ? oceanMask(tiles, size) : null;
  const isHarborWater = (x: number, y: number): boolean =>
    isWater(getTile(x, y)) && (!ocean || ocean[y * size + x] === 1);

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

      const southWater = isHarborWater(x, y + 3) || isHarborWater(x + 1, y + 3) || isHarborWater(x + 2, y + 3);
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
