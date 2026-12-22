import * as THREE from "#island-scene";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import type { GameState } from "../engine/types.ts";
import {
  createBotanicalShrubGeometry,
  createCoastalRockGeometry,
  createFlowerBlossomGeometry,
  createFlowerStemGeometry,
  createGrassTuftGeometry,
} from "./threeNatureGeo.ts";
import {
  SpatialInstancePool,
  type SpatialInstanceCell,
} from "./threeBatch.ts";
import { hash2D, sculptedSurfaceY, smoothNoise2D } from "./threeTerrain.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";
import { buildWoodlandForest } from "./threeWoodland.ts";

export interface NatureLayer {
  group: THREE.Group;
  swayMeshes: THREE.Object3D[];
  instanceCount: number;
  rockCount: number;
  grassCount: number;
  flowerCount: number;
  shrubCount: number;
  /** Recorded world XZ positions of all placed details (for verification/tests). */
  detailPositions: Array<{ x: number; z: number; kind: "rock" | "grass" | "flower" | "shrub" }>;
  cullToFrusta?: (camFrustum: THREE.Frustum, shadowFrustum: THREE.Frustum | null) => void;
}

export interface InstancedForestLayer {
  group: THREE.Group;
  canopyGroup: THREE.Group;
  treeCount: number;
  /** Current canopy wind clock (seconds) driving the foliage and shadow shaders. */
  readonly windTime: number;
  /** Updates per-tree canopy wind and matching shadow shaders from simulation time. */
  setWindTime: (timeSec: number) => void;
  /** Returns true when the trees changed size and need fresh shadows. */
  setPlanningMode: (active: boolean) => boolean;
  cullToFrusta?: (camFrustum: THREE.Frustum, shadowFrustum: THREE.Frustum | null) => void;
}

const DUMMY = new THREE.Object3D();
const COLOR = new THREE.Color();

const MAX_ROCKS = 850;
const MAX_SHRUBS = 520;
const MAX_GRASS = 2100;
const MAX_FLOWERS = 950;

export { sculptedSurfaceY };

/** Fast deterministic FNV-1a hash of unoccupied forest tile positions, variants, and adjacent built edges. */
export function computeForestHash(state: GameState): number {
  let h = (2166136261 ^ state.seed) >>> 0;
  for (let i = 0; i < state.tiles.length; i++) {
    const t = state.tiles[i]!;
    if (t.terrain === "forest" && t.buildingId === null) {
      h = Math.imul(h ^ (i * 31 + t.variant + 1), 16777619) >>> 0;
    }
  }
  const mw = state.mapWidth;
  const mh = state.mapHeight;
  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i]!;
    const fp = BUILDING_DEFS[b.type].footprint;
    const x0 = Math.max(0, b.x - 1);
    const x1 = Math.min(mw - 1, b.x + fp);
    const y0 = Math.max(0, b.y - 1);
    const y1 = Math.min(mh - 1, b.y + fp);
    let nearForest = false;
    for (let ty = y0; ty <= y1 && !nearForest; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const tile = state.tiles[ty * mw + tx];
        if (tile && tile.terrain === "forest" && tile.buildingId === null) {
          nearForest = true;
          break;
        }
      }
    }
    if (nearForest) {
      h = Math.imul(h ^ ((b.x << 12) ^ (b.y << 4) ^ fp ^ 0x5a5), 16777619) >>> 0;
    }
  }
  return h;
}

/** Fast deterministic hash of building/road footprints & terrain occupancy for ground detail caching. */
export function computeOccupancyHash(state: GameState): number {
  let h = (2166136261 ^ state.seed) >>> 0;
  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i]!;
    const fp = BUILDING_DEFS[b.type].footprint;
    h = Math.imul(h ^ ((b.x << 12) ^ (b.y << 4) ^ fp), 16777619) >>> 0;
  }
  for (let i = 0; i < state.tiles.length; i++) {
    const t = state.tiles[i]!;
    if (t.terrain === "forest") {
      h = Math.imul(h ^ (i + 7), 16777619) >>> 0;
    }
  }
  return h;
}

/**
 * Builds an iPad-friendly batched woodland forest using at most 8 InstancedMeshes
 * across four distinct conifer and deciduous tree archetypes.
 */
export function buildInstancedForest(
  state: GameState,
  mats: PaintedMaterialBank,
  sampleHeight: (gx: number, gy: number) => number,
): InstancedForestLayer {
  return buildWoodlandForest(state, mats, sampleHeight);
}

/**
 * Builds clustered, habitat-aware natural ground details (stratified coastal rock
 * outcrops, dune & woodland shrubs, arching meadow & marram dune grass tufts, and
 * multi-blossom wildflower bouquets) using at most 5 InstancedMeshes total.
 * Strictly excludes all building & road footprints with O(1) spatial clearance checks.
 */
export function buildGroundDetails(
  state: GameState,
  sampleHeight: (gx: number, gy: number) => number,
): NatureLayer {
  const group = new THREE.Group();
  const swayMeshes: THREE.Object3D[] = [];
  const seed = state.seed;
  const mw = state.mapWidth;
  const mh = state.mapHeight;
  const mapSpan = Math.max(mw, mh);

  // Smoothly scale spawn probability on large 128x128 / 160x160 maps while keeping
  // individual clusters slightly fuller so close and middle zoom stay lush and fast.
  const densityScale = mapSpan <= 64 ? 1.0 : Math.max(0.32, Math.pow(64 / mapSpan, 1.12));
  const largeSizeBoost = 1 + (1 - densityScale) * 0.14;

  // Spatial bucket index (8x8 tile cells) for O(1) building & road exclusion checks
  interface ExclusionBox {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  }
  const CELL = 8;
  const gridCols = Math.ceil(mw / CELL);
  const gridRows = Math.ceil(mh / CELL);
  const exclCells: ExclusionBox[][] = Array.from({ length: gridCols * gridRows }, () => []);

  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i]!;
    const fp = BUILDING_DEFS[b.type].footprint;
    const pad = b.type === "road" ? 0.14 : b.type === "kontor" ? 0.48 : 0.3;
    const box: ExclusionBox = {
      minX: b.x - 0.5 - pad,
      maxX: b.x + fp - 0.5 + pad,
      minZ: b.y - 0.5 - pad,
      maxZ: b.y + fp - 0.5 + pad,
    };
    const c0 = Math.max(0, Math.min(gridCols - 1, Math.floor(box.minX / CELL)));
    const c1 = Math.max(0, Math.min(gridCols - 1, Math.floor(box.maxX / CELL)));
    const r0 = Math.max(0, Math.min(gridRows - 1, Math.floor(box.minZ / CELL)));
    const r1 = Math.max(0, Math.min(gridRows - 1, Math.floor(box.maxZ / CELL)));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        exclCells[r * gridCols + c]!.push(box);
      }
    }
  }

  const isBlocked = (wx: number, wz: number): boolean => {
    const tx = Math.round(wx);
    const tz = Math.round(wz);
    if (tx < 0 || tz < 0 || tx >= mw || tz >= mh) return true;
    const tile = state.tiles[tz * mw + tx];
    if (!tile || tile.buildingId !== null) return true;
    const cx = Math.max(0, Math.min(gridCols - 1, Math.floor(wx / CELL)));
    const cz = Math.max(0, Math.min(gridRows - 1, Math.floor(wz / CELL)));
    const list = exclCells[cz * gridCols + cx]!;
    for (let i = 0; i < list.length; i++) {
      const ex = list[i]!;
      if (wx >= ex.minX && wx <= ex.maxX && wz >= ex.minZ && wz <= ex.maxZ) {
        return true;
      }
    }
    return false;
  };

  interface RockItem {
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    rx: number;
    ry: number;
    rz: number;
    color: number;
  }
  interface GrassItem {
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    rot: number;
    color: number;
  }
  interface FlowerItem {
    x: number;
    y: number;
    z: number;
    scale: number;
    rot: number;
    blossomColor: number;
  }
  interface ShrubItem {
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    rot: number;
    color: number;
  }

  const rocks: RockItem[] = [];
  const grasses: GrassItem[] = [];
  const flowers: FlowerItem[] = [];
  const shrubs: ShrubItem[] = [];
  const detailPositions: NatureLayer["detailPositions"] = [];

  // Habitat-tuned painterly palettes
  const coastalRockPalette = [0xa89d88, 0xb7ac96, 0x918876, 0xa2947e, 0x857f72];
  const wetReefRockPalette = [0x6d6c67, 0x7a766c, 0x606562, 0x76746b];
  const mossyRockPalette = [0x888473, 0x7c7e6a, 0x948e7c, 0x737664];

  const meadowGrassPalette = [0x6ea344, 0x7eb54e, 0x5d903a, 0x8cc056, 0x679a40];
  const marramGrassPalette = [0xa6ac6a, 0x97a25f, 0xb4b574, 0x8c9a5a];
  const woodlandGrassPalette = [0x4c7e34, 0x56893a, 0x43702e, 0x5e903e];

  const flowerPalette = [0xfdf8e6, 0xf7cf48, 0xe86e54, 0x6ea6de, 0xc996d8, 0xf2a6be];
  const duneShrubPalette = [0x6c8d56, 0x7b985d, 0x5e814d, 0x879f62];
  const woodlandShrubPalette = [0x4b7e38, 0x5c8e3e, 0x3f6e30, 0x6c9a46];

  const terrainAt = (tx: number, ty: number) => state.tiles[ty * mw + tx]?.terrain;

  for (let ty = 1; ty < mh - 1; ty++) {
    for (let tx = 1; tx < mw - 1; tx++) {
      const tile = state.tiles[ty * mw + tx];
      if (!tile || tile.buildingId !== null) continue;
      if (tile.terrain === "deep_water") continue;

      const r0 = hash2D(tx, ty, seed + 17);
      const rGate = hash2D(tx + 71, ty + 37, seed + 911);
      if (rGate > densityScale) continue;

      const nTerrain = terrainAt(tx, ty - 1);
      const sTerrain = terrainAt(tx, ty + 1);
      const wTerrain = terrainAt(tx - 1, ty);
      const eTerrain = terrainAt(tx + 1, ty);

      const adjSand = nTerrain === "sand" || sTerrain === "sand" || wTerrain === "sand" || eTerrain === "sand";
      const adjForest =
        nTerrain === "forest" || sTerrain === "forest" || wTerrain === "forest" || eTerrain === "forest";
      const adjWater =
        nTerrain === "shallow_water" ||
        sTerrain === "shallow_water" ||
        wTerrain === "shallow_water" ||
        eTerrain === "shallow_water";

      const meadowCluster = smoothNoise2D(tx * 0.25, ty * 0.25, seed + 61);
      const flowerCluster = smoothNoise2D(tx * 0.3, ty * 0.3, seed + 149);
      const rockCluster = smoothNoise2D(tx * 0.38, ty * 0.38, seed + 223);

      // 0. Partially submerged coastal tide-line reef boulders right beside sandy coves
      if (tile.terrain === "shallow_water") {
        if (adjSand && rockCluster > 0.72 && r0 < 0.26 && rocks.length + 2 <= MAX_ROCKS) {
          const ox = (hash2D(tx * 3, ty * 7, seed + 271) - 0.5) * 0.55;
          const oz = (hash2D(tx * 7, ty * 3, seed + 277) - 0.5) * 0.55;
          const wx = tx + ox;
          const wz = ty + oz;
          if (!isBlocked(wx, wz)) {
            const rawH = sampleHeight(wx, wz);
            if (rawH > -0.14 && rawH < 0.08) {
              const baseS = (0.19 + hash2D(tx, ty, seed + 281) * 0.14) * largeSizeBoost;
              const surfY = sculptedSurfaceY(rawH);
              rocks.push({
                x: wx,
                y: surfY + baseS * 0.26,
                z: wz,
                sx: baseS * (1.2 + hash2D(tx + 1, ty, seed + 283) * 0.45),
                sy: baseS * (0.64 + hash2D(tx, ty + 1, seed + 293) * 0.3),
                sz: baseS * (1.05 + hash2D(tx + 2, ty, seed + 307) * 0.45),
                rx: (hash2D(tx, ty + 2, seed + 311) - 0.5) * 0.24,
                ry: hash2D(tx + 3, ty, seed + 313) * Math.PI * 2,
                rz: (hash2D(tx + 1, ty + 3, seed + 317) - 0.5) * 0.24,
                color:
                  wetReefRockPalette[Math.floor(hash2D(tx, ty, seed + 331) * wetReefRockPalette.length)] ?? 0x6d6c67,
              });
              detailPositions.push({ x: wx, z: wz, kind: "rock" });
            }
          }
        }
        continue;
      }

      // 1. Coastal rock outcrops, headland clusters & mossy woodland boulders
      const spawnRock =
        (tile.terrain === "sand" && rockCluster > 0.54 && r0 < 0.38) ||
        (tile.terrain === "grass" && ((adjForest && rockCluster > 0.64 && r0 < 0.24) || (rockCluster > 0.74 && r0 < 0.14))) ||
        (tile.terrain === "forest" && rockCluster > 0.66 && r0 < 0.22);

      if (spawnRock && rocks.length < MAX_ROCKS) {
        const count = r0 < 0.16 ? 3 : 2;
        const anchorOx = (hash2D(tx * 3, ty * 5, seed + 301) - 0.5) * 0.52;
        const anchorOz = (hash2D(tx * 7, ty * 3, seed + 307) - 0.5) * 0.52;
        const palette =
          tile.terrain === "sand"
            ? adjWater
              ? wetReefRockPalette
              : coastalRockPalette
            : mossyRockPalette;

        for (let k = 0; k < count && rocks.length < MAX_ROCKS; k++) {
          // Cluster satellite stones snugly around the hero boulder to form authentic vignettes
          const ang = hash2D(tx + k * 7, ty + k * 11, seed + 349) * Math.PI * 2;
          const dist = k === 0 ? 0 : 0.18 + hash2D(tx * 5 + k, ty * 3, seed + 353) * 0.22;
          const wx = tx + anchorOx + Math.cos(ang) * dist;
          const wz = ty + anchorOz + Math.sin(ang) * dist;
          if (isBlocked(wx, wz)) continue;
          const rawH = sampleHeight(wx, wz);
          if (rawH < 0.04) continue;

          const baseS =
            (k === 0
              ? 0.18 + hash2D(tx, ty + k, seed + 313) * 0.14
              : 0.09 + hash2D(tx + k, ty, seed + 317) * 0.085) * largeSizeBoost;
          const surfY = sculptedSurfaceY(rawH);
          rocks.push({
            x: wx,
            y: surfY + baseS * 0.24,
            z: wz,
            sx: baseS * (1.1 + hash2D(tx + k, ty * 2, seed + 331) * 0.5),
            sy: baseS * (0.56 + hash2D(tx * 2, ty + k, seed + 337) * 0.36),
            sz: baseS * (0.98 + hash2D(tx + k * 3, ty, seed + 347) * 0.48),
            rx: (hash2D(tx, ty + k * 2, seed + 353) - 0.5) * 0.28,
            ry: hash2D(tx + k, ty, seed + 359) * Math.PI * 2,
            rz: (hash2D(tx * 2, ty + k, seed + 367) - 0.5) * 0.28,
            color: palette[Math.floor(hash2D(tx + k, ty + k, seed + 373) * palette.length)] ?? 0x9e9583,
          });
          detailPositions.push({ x: wx, z: wz, kind: "rock" });
        }
      }

      // 2. Coastal dune shrubs & lush woodland-border understory bushes
      const spawnDuneShrub = tile.terrain === "sand" && meadowCluster > 0.46 && r0 > 0.58 && r0 < 0.88;
      const spawnEdgeShrub = tile.terrain === "grass" && adjForest && meadowCluster > 0.52 && r0 > 0.62 && r0 < 0.86;
      if ((spawnDuneShrub || spawnEdgeShrub) && shrubs.length < MAX_SHRUBS) {
        const pairCount = r0 > 0.76 && shrubs.length + 2 <= MAX_SHRUBS ? 2 : 1;
        const baseOx = (hash2D(tx + 5, ty, seed + 401) - 0.5) * 0.54;
        const baseOz = (hash2D(tx, ty + 5, seed + 409) - 0.5) * 0.54;
        const palette = spawnDuneShrub ? duneShrubPalette : woodlandShrubPalette;

        for (let k = 0; k < pairCount; k++) {
          const ang = hash2D(tx + k * 5, ty + 9, seed + 415) * Math.PI * 2;
          const dist = k === 0 ? 0 : 0.2 + hash2D(tx, ty + k * 7, seed + 417) * 0.16;
          const wx = tx + baseOx + Math.cos(ang) * dist;
          const wz = ty + baseOz + Math.sin(ang) * dist;
          if (isBlocked(wx, wz)) continue;
          const rawH = sampleHeight(wx, wz);
          if (rawH < (spawnDuneShrub ? 0.16 : 0.4)) continue;

          const s = (k === 0 ? 0.18 + hash2D(tx, ty, seed + 419) * 0.13 : 0.12 + hash2D(tx + 2, ty, seed + 423) * 0.08) * largeSizeBoost;
          shrubs.push({
            x: wx,
            y: sculptedSurfaceY(rawH) + s * 0.34,
            z: wz,
            sx: s * 1.28,
            sy: s * 0.84,
            sz: s * 1.18,
            rot: hash2D(tx + k, ty, seed + 421) * Math.PI * 2,
            color: palette[Math.floor(hash2D(tx + k, ty, seed + 431) * palette.length)] ?? 0x588a40,
          });
          detailPositions.push({ x: wx, z: wz, kind: "shrub" });
        }
      }

      // 3. Coastal marram dune grass on dry sand crests & clustered meadow/woodland tufts
      if (tile.terrain === "sand" && meadowCluster > 0.44 && r0 < 0.46 && grasses.length < MAX_GRASS) {
        const tufts = meadowCluster > 0.65 ? 3 : 2;
        for (let k = 0; k < tufts && grasses.length < MAX_GRASS; k++) {
          const ox = (hash2D(tx * 5 + k, ty * 7, seed + 487) - 0.5) * 0.72;
          const oz = (hash2D(tx * 7, ty * 5 + k, seed + 491) - 0.5) * 0.72;
          const wx = tx + ox;
          const wz = ty + oz;
          if (isBlocked(wx, wz)) continue;
          const rawH = sampleHeight(wx, wz);
          if (rawH < 0.17) continue;

          const baseScale = (0.85 + hash2D(tx + k, ty, seed + 499) * 0.52) * largeSizeBoost;
          grasses.push({
            x: wx,
            y: sculptedSurfaceY(rawH) - 0.012,
            z: wz,
            sx: baseScale * 0.92,
            sy: baseScale * 1.24, // Taller arching marram dune grass
            rot: hash2D(tx, ty + k, seed + 501) * Math.PI * 2,
            color: marramGrassPalette[Math.floor(hash2D(tx + k, ty + k, seed + 507) * marramGrassPalette.length)] ?? 0xa6ac6a,
          });
          detailPositions.push({ x: wx, z: wz, kind: "grass" });
        }
      } else if (tile.terrain === "grass" && meadowCluster > 0.42 && r0 < 0.58 && grasses.length < MAX_GRASS) {
        // Suppress tall spiky grass tufts on town plazas/courtyards directly bordered by buildings or roads
        let adjBuilt = false;
        for (let bdy = -1; bdy <= 1 && !adjBuilt; bdy++) {
          for (let bdx = -1; bdx <= 1; bdx++) {
            const nt = state.tiles[(ty + bdy) * mw + (tx + bdx)];
            if (nt && nt.buildingId !== null) {
              adjBuilt = true;
              break;
            }
          }
        }
        if (!adjBuilt) {
          const tufts = meadowCluster > 0.64 ? 3 : 2;
          const gPal = adjForest ? woodlandGrassPalette : adjSand ? marramGrassPalette : meadowGrassPalette;
          for (let k = 0; k < tufts && grasses.length < MAX_GRASS; k++) {
            const ox = (hash2D(tx * 5 + k, ty * 7, seed + 503) - 0.5) * 0.78;
            const oz = (hash2D(tx * 7, ty * 5 + k, seed + 509) - 0.5) * 0.78;
            const wx = tx + ox;
            const wz = ty + oz;
            if (isBlocked(wx, wz)) continue;
            const rawH = sampleHeight(wx, wz);
            if (rawH < 0.36) continue;

            const baseScale = (0.68 + hash2D(tx + k, ty, seed + 521) * 0.40) * largeSizeBoost;
            grasses.push({
              x: wx,
              y: sculptedSurfaceY(rawH) - 0.01,
              z: wz,
              sx: baseScale,
              sy: baseScale * (adjForest ? 0.92 : 0.82),
              rot: hash2D(tx, ty + k, seed + 523) * Math.PI * 2,
              color: gPal[Math.floor(hash2D(tx + k, ty + k, seed + 541) * gPal.length)] ?? 0x6da142,
            });
            detailPositions.push({ x: wx, z: wz, kind: "grass" });
          }
        }
      }

      // 4. Coherent impressionist wildflower drifts across sunny meadows & coastal grass bluffs
      if (tile.terrain === "grass" && flowerCluster > 0.54 && r0 > 0.22 && r0 < 0.74 && flowers.length < MAX_FLOWERS) {
        const patchColor =
          flowerPalette[Math.floor(hash2D(Math.floor(tx / 3), Math.floor(ty / 3), seed + 607) * flowerPalette.length)] ??
          0xfdf8e6;
        const count = flowerCluster > 0.72 ? 3 : 2;
        for (let k = 0; k < count && flowers.length < MAX_FLOWERS; k++) {
          const ox = (hash2D(tx * 11 + k, ty * 3, seed + 613) - 0.5) * 0.7;
          const oz = (hash2D(tx * 3, ty * 11 + k, seed + 617) - 0.5) * 0.7;
          const wx = tx + ox;
          const wz = ty + oz;
          if (isBlocked(wx, wz)) continue;
          const rawH = sampleHeight(wx, wz);
          if (rawH < 0.38) continue;

          const useAlt = hash2D(tx + k, ty, seed + 631) > 0.72;
          const col = useAlt
            ? (flowerPalette[Math.floor(hash2D(tx, ty + k, seed + 641) * flowerPalette.length)] ?? patchColor)
            : patchColor;
          flowers.push({
            x: wx,
            y: sculptedSurfaceY(rawH),
            z: wz,
            scale: (0.82 + hash2D(tx + k, ty, seed + 643) * 0.48) * largeSizeBoost,
            rot: hash2D(tx, ty + k, seed + 647) * Math.PI * 2,
            blossomColor: col,
          });
          detailPositions.push({ x: wx, z: wz, kind: "flower" });
        }
      }
    }
  }

  const buildSpatialCells = <T extends { x: number; y: number; z: number }>(
    items: T[],
    padRadius: number,
  ): SpatialInstanceCell[] => {
    const CELL_SIZE = 12;
    const cellOf = (it: T) => Math.floor(it.z / CELL_SIZE) * 1024 + Math.floor(it.x / CELL_SIZE);
    items.sort((a, b) => cellOf(a) - cellOf(b));
    const cells: SpatialInstanceCell[] = [];
    let i = 0;
    while (i < items.length) {
      const key = cellOf(items[i]!);
      const start = i;
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      while (i < items.length && cellOf(items[i]!) === key) {
        const it = items[i]!;
        if (it.x < minX) minX = it.x;
        if (it.x > maxX) maxX = it.x;
        if (it.y < minY) minY = it.y;
        if (it.y > maxY) maxY = it.y;
        if (it.z < minZ) minZ = it.z;
        if (it.z > maxZ) maxZ = it.z;
        i++;
      }
      const box = new THREE.Box3(
        new THREE.Vector3(minX - padRadius, minY - 0.1, minZ - padRadius),
        new THREE.Vector3(maxX + padRadius, maxY + padRadius, maxZ + padRadius),
      );
      cells.push({ box, start, count: i - start });
    }
    return cells;
  };

  const pools: SpatialInstancePool[] = [];

  // Instantiate stratified coastal rocks (1 draw call)
  if (rocks.length > 0) {
    const rockCells = buildSpatialCells(rocks, 0.7);
    const rockGeo = createCoastalRockGeometry();
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.02,
      userData: { rock: true },
    });
    const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length);
    rockMesh.castShadow = true;
    rockMesh.receiveShadow = true;
    rockMesh.frustumCulled = false;
    rockMesh.matrixAutoUpdate = false;
    rockMesh.updateMatrix();
    for (let i = 0; i < rocks.length; i++) {
      const r = rocks[i]!;
      DUMMY.position.set(r.x, r.y, r.z);
      DUMMY.rotation.set(r.rx, r.ry, r.rz);
      DUMMY.scale.set(r.sx, r.sy, r.sz);
      DUMMY.updateMatrix();
      rockMesh.setMatrixAt(i, DUMMY.matrix);
      COLOR.setHex(r.color);
      rockMesh.setColorAt(i, COLOR);
    }
    rockMesh.instanceMatrix.needsUpdate = true;
    if (rockMesh.instanceColor) rockMesh.instanceColor.needsUpdate = true;
    rockMesh.computeBoundingSphere();
    group.add(rockMesh);
    pools.push(
      new SpatialInstancePool(
        [rockMesh],
        rockCells,
        [new Float32Array(rockMesh.instanceMatrix.array)],
        [rockMesh.instanceColor ? new Float32Array(rockMesh.instanceColor.array) : null],
        true,
      ),
    );
  }

  // Instantiate multi-lobe botanical dune & woodland shrubs (1 draw call)
  if (shrubs.length > 0) {
    const shrubCells = buildSpatialCells(shrubs, 0.7);
    const shrubGeo = createBotanicalShrubGeometry();
    const shrubMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.9,
    });
    shrubMat.userData.leaves = "broad";
    const shrubMesh = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubs.length);
    shrubMesh.castShadow = true;
    shrubMesh.receiveShadow = true;
    shrubMesh.frustumCulled = false;
    shrubMesh.matrixAutoUpdate = false;
    shrubMesh.updateMatrix();
    for (let i = 0; i < shrubs.length; i++) {
      const sh = shrubs[i]!;
      DUMMY.position.set(sh.x, sh.y, sh.z);
      DUMMY.rotation.set(0, sh.rot, 0);
      DUMMY.scale.set(sh.sx, sh.sy, sh.sz);
      DUMMY.updateMatrix();
      shrubMesh.setMatrixAt(i, DUMMY.matrix);
      COLOR.setHex(sh.color);
      shrubMesh.setColorAt(i, COLOR);
    }
    shrubMesh.instanceMatrix.needsUpdate = true;
    if (shrubMesh.instanceColor) shrubMesh.instanceColor.needsUpdate = true;
    shrubMesh.computeBoundingSphere();
    group.add(shrubMesh);
    pools.push(
      new SpatialInstancePool(
        [shrubMesh],
        shrubCells,
        [new Float32Array(shrubMesh.instanceMatrix.array)],
        [shrubMesh.instanceColor ? new Float32Array(shrubMesh.instanceColor.array) : null],
        true,
      ),
    );
  }

  // Instantiate meadow grass & marram dune grass tufts (1 draw call)
  if (grasses.length > 0) {
    const grassCells = buildSpatialCells(grasses, 0.6);
    const grassGeo = createGrassTuftGeometry();
    const grassMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      vertexColors: true,
    });
    const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, grasses.length);
    grassMesh.receiveShadow = true;
    grassMesh.frustumCulled = false;
    for (let i = 0; i < grasses.length; i++) {
      const g = grasses[i]!;
      DUMMY.position.set(g.x, g.y, g.z);
      DUMMY.rotation.set(0, g.rot, 0);
      DUMMY.scale.set(g.sx, g.sy, g.sx);
      DUMMY.updateMatrix();
      grassMesh.setMatrixAt(i, DUMMY.matrix);
      COLOR.setHex(g.color);
      grassMesh.setColorAt(i, COLOR);
    }
    grassMesh.instanceMatrix.needsUpdate = true;
    if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
    grassMesh.computeBoundingSphere();
    group.add(grassMesh);
    swayMeshes.push(grassMesh);
    pools.push(
      new SpatialInstancePool(
        [grassMesh],
        grassCells,
        [new Float32Array(grassMesh.instanceMatrix.array)],
        [grassMesh.instanceColor ? new Float32Array(grassMesh.instanceColor.array) : null],
        false,
      ),
    );
  }

  // Instantiate 3-sprig wildflower stems + basal leaves and multi-blossom heads (2 draw calls)
  if (flowers.length > 0) {
    const flowerCells = buildSpatialCells(flowers, 0.6);
    const stemGeo = createFlowerStemGeometry();
    const stemMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.92,
    });
    const stemMesh = new THREE.InstancedMesh(stemGeo, stemMat, flowers.length);
    stemMesh.frustumCulled = false;

    const headGeo = createFlowerBlossomGeometry();
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.76,
    });
    const headMesh = new THREE.InstancedMesh(headGeo, headMat, flowers.length);
    headMesh.frustumCulled = false;

    for (let i = 0; i < flowers.length; i++) {
      const f = flowers[i]!;
      DUMMY.position.set(f.x, f.y, f.z);
      DUMMY.rotation.set(0, f.rot, 0);
      DUMMY.scale.setScalar(f.scale);
      DUMMY.updateMatrix();
      stemMesh.setMatrixAt(i, DUMMY.matrix);
      headMesh.setMatrixAt(i, DUMMY.matrix);
      COLOR.setHex(f.blossomColor);
      headMesh.setColorAt(i, COLOR);
    }
    stemMesh.instanceMatrix.needsUpdate = true;
    headMesh.instanceMatrix.needsUpdate = true;
    if (headMesh.instanceColor) headMesh.instanceColor.needsUpdate = true;
    stemMesh.computeBoundingSphere();
    headMesh.computeBoundingSphere();
    group.add(stemMesh, headMesh);
    swayMeshes.push(stemMesh, headMesh);
    pools.push(
      new SpatialInstancePool(
        [stemMesh, headMesh],
        flowerCells,
        [
          new Float32Array(stemMesh.instanceMatrix.array),
          new Float32Array(headMesh.instanceMatrix.array),
        ],
        [null, headMesh.instanceColor ? new Float32Array(headMesh.instanceColor.array) : null],
        false,
      ),
    );
  }

  return {
    group,
    swayMeshes,
    instanceCount: rocks.length + grasses.length + flowers.length + shrubs.length,
    rockCount: rocks.length,
    grassCount: grasses.length,
    flowerCount: flowers.length,
    shrubCount: shrubs.length,
    detailPositions,
    cullToFrusta(camFrustum, shadowFrustum) {
      for (let i = 0; i < pools.length; i++) {
        const pool = pools[i]!;
        pool.cull(camFrustum, pool.castShadow ? shadowFrustum : null);
      }
    },
  };
}
