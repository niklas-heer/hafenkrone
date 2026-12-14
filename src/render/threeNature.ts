import * as THREE from "three";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import type { GameState } from "../engine/types.ts";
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
}

export interface InstancedForestLayer {
  group: THREE.Group;
  canopyGroup: THREE.Group;
  treeCount: number;
  setPlanningMode: (active: boolean) => void;
}

const DUMMY = new THREE.Object3D();
const COLOR = new THREE.Color();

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
 * Builds a single merged 3-blade grass tuft geometry (zero extra draw calls per tuft).
 */
function createGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const blades = [
    { angle: 0.0, lean: 0.07, h: 0.24, w: 0.042, ox: 0, oz: 0 },
    { angle: 2.05, lean: 0.08, h: 0.2, w: 0.038, ox: 0.03, oz: 0.02 },
    { angle: 4.15, lean: 0.075, h: 0.22, w: 0.04, ox: -0.025, oz: 0.025 },
  ];

  const colors: number[] = [];
  for (const { angle, lean, h, w, ox, oz } of blades) {
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const base = positions.length / 3;
    // Arch the blade outward and lighten its tip. Both sides share the same
    // upward normals so a turn of the camera never flips the grass into shade.
    for (const t of [0, 0.6, 1]) {
      const bend = lean * t * t * 1.52;
      for (const side of t === 1 ? [0] : [-1, 1]) {
        const offset = w * (0.8 - 0.45 * t) * side;
        positions.push(ox + ca * bend - sa * offset, h * t, oz + sa * bend + ca * offset);
        normals.push(ca * 0.2, 0.98, sa * 0.2);
        colors.push(0.52 + t, 0.53 + 0.78 * t, 0.42 + 0.55 * t);
      }
    }
    const a = base, b = a + 1, c = a + 2, d = a + 3, tip = a + 4;
    indices.push(a, b, c, b, d, c, c, d, tip, c, b, a, c, d, b, tip, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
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
 * Builds clustered, natural ground details (coastal rocks, meadow grass tufts,
 * wildflowers, and beach shrubs) using 5 InstancedMeshes total.
 * Strictly excludes all building & road footprints with clean edge clearance.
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

  // Build fast axis-aligned exclusion boxes around every building & road footprint
  interface ExclusionBox {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  }
  const exclusions: ExclusionBox[] = [];
  for (const b of state.buildings) {
    const fp = BUILDING_DEFS[b.type].footprint;
    const pad = b.type === "road" ? 0.12 : b.type === "kontor" ? 0.45 : 0.28;
    exclusions.push({
      minX: b.x - 0.5 - pad,
      maxX: b.x + fp - 0.5 + pad,
      minZ: b.y - 0.5 - pad,
      maxZ: b.y + fp - 0.5 + pad,
    });
  }

  const isBlocked = (wx: number, wz: number): boolean => {
    const tx = Math.round(wx);
    const tz = Math.round(wz);
    if (tx < 0 || tz < 0 || tx >= mw || tz >= mh) return true;
    const tile = state.tiles[tz * mw + tx];
    if (!tile || tile.buildingId !== null) return true;
    for (let i = 0; i < exclusions.length; i++) {
      const ex = exclusions[i]!;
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
    scale: number;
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

  const rockPalette = [0x9e9583, 0xb0a793, 0x8a8272, 0xa89b84, 0x7e796d];
  const grassPalette = [0x6da142, 0x7db34b, 0x5c8f38, 0x8bbd54, 0x67983e];
  const flowerPalette = [0xfcf6de, 0xf7cf4a, 0xe87058, 0x6fa6db, 0xf2b5d4];
  const shrubPalette = [0x588a40, 0x6a9a46, 0x4c7a38, 0x78a34c];

  for (let ty = 1; ty < mh - 1; ty++) {
    for (let tx = 1; tx < mw - 1; tx++) {
      const tile = state.tiles[ty * mw + tx];
      if (!tile || tile.buildingId !== null) continue;
      if (tile.terrain === "deep_water" || tile.terrain === "shallow_water") continue;

      const r0 = hash2D(tx, ty, seed + 17);
      const meadowCluster = smoothNoise2D(tx * 0.28, ty * 0.28, seed + 61);
      const flowerCluster = smoothNoise2D(tx * 0.34, ty * 0.34, seed + 149);
      const rockCluster = smoothNoise2D(tx * 0.42, ty * 0.42, seed + 223);

      // 1. Coastal rocks & mossy boulders along sandy coves, bluffs, and forest borders
      if (
        (tile.terrain === "sand" && rockCluster > 0.58 && r0 < 0.34) ||
        (tile.terrain === "grass" && rockCluster > 0.74 && r0 < 0.14) ||
        (tile.terrain === "forest" && rockCluster > 0.68 && r0 < 0.22)
      ) {
        const count = r0 < 0.12 ? 3 : 2;
        for (let k = 0; k < count; k++) {
          const ox = (hash2D(tx * 3 + k, ty * 5, seed + 301) - 0.5) * 0.72;
          const oz = (hash2D(tx * 7, ty * 3 + k, seed + 307) - 0.5) * 0.72;
          const wx = tx + ox;
          const wz = ty + oz;
          if (isBlocked(wx, wz)) continue;
          const rawH = sampleHeight(wx, wz);
          if (rawH < 0.06) continue;

          const baseS = k === 0 ? 0.16 + hash2D(tx, ty + k, seed + 313) * 0.13 : 0.09 + hash2D(tx + k, ty, seed + 317) * 0.08;
          const surfY = sculptedSurfaceY(rawH);
          rocks.push({
            x: wx,
            y: surfY + baseS * 0.28,
            z: wz,
            sx: baseS * (1.05 + hash2D(tx + k, ty * 2, seed + 331) * 0.55),
            sy: baseS * (0.58 + hash2D(tx * 2, ty + k, seed + 337) * 0.36),
            sz: baseS * (0.95 + hash2D(tx + k * 3, ty, seed + 347) * 0.5),
            rx: hash2D(tx, ty + k * 2, seed + 353) * 0.4,
            ry: hash2D(tx + k, ty, seed + 359) * Math.PI * 2,
            rz: hash2D(tx * 2, ty + k, seed + 367) * 0.35,
            color: rockPalette[Math.floor(hash2D(tx + k, ty + k, seed + 373) * rockPalette.length)] ?? 0x9e9583,
          });
          detailPositions.push({ x: wx, z: wz, kind: "rock" });
        }
      }

      // 2. Coastal dune shrubs on sand-to-grass bluffs
      if (tile.terrain === "sand" && meadowCluster > 0.52 && r0 > 0.68 && r0 < 0.86) {
        const ox = (hash2D(tx + 5, ty, seed + 401) - 0.5) * 0.6;
        const oz = (hash2D(tx, ty + 5, seed + 409) - 0.5) * 0.6;
        const wx = tx + ox;
        const wz = ty + oz;
        if (!isBlocked(wx, wz)) {
          const rawH = sampleHeight(wx, wz);
          if (rawH > 0.18) {
            const s = 0.16 + hash2D(tx, ty, seed + 419) * 0.12;
            shrubs.push({
              x: wx,
              y: sculptedSurfaceY(rawH) + s * 0.42,
              z: wz,
              sx: s * 1.25,
              sy: s * 0.85,
              sz: s * 1.15,
              rot: hash2D(tx, ty, seed + 421) * Math.PI * 2,
              color: shrubPalette[Math.floor(hash2D(tx, ty, seed + 431) * shrubPalette.length)] ?? 0x588a40,
            });
            detailPositions.push({ x: wx, z: wz, kind: "shrub" });
          }
        }
      }

      // 3. Clustered sunlit meadow grass tufts
      if (tile.terrain === "grass" && meadowCluster > 0.44 && r0 < 0.56) {
        const tufts = meadowCluster > 0.64 ? 3 : 2;
        for (let k = 0; k < tufts; k++) {
          const ox = (hash2D(tx * 5 + k, ty * 7, seed + 503) - 0.5) * 0.78;
          const oz = (hash2D(tx * 7, ty * 5 + k, seed + 509) - 0.5) * 0.78;
          const wx = tx + ox;
          const wz = ty + oz;
          if (isBlocked(wx, wz)) continue;
          const rawH = sampleHeight(wx, wz);
          if (rawH < 0.38) continue;

          grasses.push({
            x: wx,
            y: sculptedSurfaceY(rawH) - 0.01,
            z: wz,
            scale: 0.78 + hash2D(tx + k, ty, seed + 521) * 0.55,
            rot: hash2D(tx, ty + k, seed + 523) * Math.PI * 2,
            color: grassPalette[Math.floor(hash2D(tx + k, ty + k, seed + 541) * grassPalette.length)] ?? 0x6da142,
          });
          detailPositions.push({ x: wx, z: wz, kind: "grass" });
        }
      }

      // 4. Wildflower patches clustered organically across sunny meadows
      if (tile.terrain === "grass" && flowerCluster > 0.56 && r0 > 0.25 && r0 < 0.72) {
        const patchColor =
          flowerPalette[Math.floor(hash2D(Math.floor(tx / 2), Math.floor(ty / 2), seed + 607) * flowerPalette.length)] ??
          0xfcf6de;
        const count = flowerCluster > 0.7 ? 3 : 2;
        for (let k = 0; k < count; k++) {
          const ox = (hash2D(tx * 11 + k, ty * 3, seed + 613) - 0.5) * 0.68;
          const oz = (hash2D(tx * 3, ty * 11 + k, seed + 617) - 0.5) * 0.68;
          const wx = tx + ox;
          const wz = ty + oz;
          if (isBlocked(wx, wz)) continue;
          const rawH = sampleHeight(wx, wz);
          if (rawH < 0.4) continue;

          const useAlt = hash2D(tx + k, ty, seed + 631) > 0.72;
          const col = useAlt
            ? (flowerPalette[Math.floor(hash2D(tx, ty + k, seed + 641) * flowerPalette.length)] ?? patchColor)
            : patchColor;
          flowers.push({
            x: wx,
            y: sculptedSurfaceY(rawH),
            z: wz,
            scale: 0.78 + hash2D(tx + k, ty, seed + 643) * 0.48,
            rot: hash2D(tx, ty + k, seed + 647) * Math.PI * 2,
            blossomColor: col,
          });
          detailPositions.push({ x: wx, z: wz, kind: "flower" });
        }
      }
    }
  }

  // Instantiate rocks (1 draw call)
  if (rocks.length > 0) {
    const rockGeo = new THREE.IcosahedronGeometry(1, 1);
    const stone = rockGeo.getAttribute("position");
    for (let i = 0; i < stone.count; i++) {
      const x = stone.getX(i), y = stone.getY(i), z = stone.getZ(i);
      // A sloping weathered top with an irregular, broader foot.
      const r = 1 - y * 0.14 + 0.09 * Math.cos(5 * x + 3 * z);
      stone.setXYZ(i, r * x, Math.min(0.72 + x * 0.22, y) + 0.09 * Math.sin(5 * z), z * r);
    }
    rockGeo.computeVertexNormals();
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0.02,
    });
    const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length);
    rockMesh.castShadow = true;
    rockMesh.receiveShadow = true;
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
    group.add(rockMesh);
  }

  // Instantiate coastal shrubs (1 draw call)
  if (shrubs.length > 0) {
    const shrubGeo = new THREE.IcosahedronGeometry(1, 2);
    const leaves = shrubGeo.getAttribute("position");
    for (let i = 0; i < leaves.count; i++) {
      const x = leaves.getX(i), y = leaves.getY(i), z = leaves.getZ(i);
      const r = 1 + 0.21 * Math.cos(x * 8 + z * 2) * Math.sin(z * 7 - y * 4);
      leaves.setXYZ(i, x * r, y * r * 0.84 + x * 0.15, z * r);
    }
    shrubGeo.computeVertexNormals();
    const shrubMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
    });
    const shrubMesh = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubs.length);
    shrubMesh.castShadow = true;
    shrubMesh.receiveShadow = true;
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
    group.add(shrubMesh);
  }

  // Instantiate meadow grass tufts (1 draw call)
  if (grasses.length > 0) {
    const grassGeo = createGrassTuftGeometry();
    const grassMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      vertexColors: true,
    });
    const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, grasses.length);
    grassMesh.receiveShadow = true;
    for (let i = 0; i < grasses.length; i++) {
      const g = grasses[i]!;
      DUMMY.position.set(g.x, g.y, g.z);
      DUMMY.rotation.set(0, g.rot, 0);
      DUMMY.scale.setScalar(g.scale);
      DUMMY.updateMatrix();
      grassMesh.setMatrixAt(i, DUMMY.matrix);
      COLOR.setHex(g.color);
      grassMesh.setColorAt(i, COLOR);
    }
    grassMesh.instanceMatrix.needsUpdate = true;
    if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
    group.add(grassMesh);
    swayMeshes.push(grassMesh);
  }

  // Instantiate wildflower stems + colorful blossoms (2 draw calls)
  if (flowers.length > 0) {
    const stemGeo = new THREE.CylinderGeometry(0.012, 0.018, 0.14, 4);
    stemGeo.translate(0, 0.07, 0);
    const stemMat = new THREE.MeshStandardMaterial({ color: 0x4f8334, roughness: 0.92 });
    const stemMesh = new THREE.InstancedMesh(stemGeo, stemMat, flowers.length);

    // Six cupped petals around the stem. One shared mesh for the entire island.
    const headGeo = new THREE.BufferGeometry();
    const petals: number[] = [];
    const vertex = (angle: number, radius: number, y: number) =>
      [Math.cos(angle) * radius, y, Math.sin(angle) * radius];
    for (let i = 0; i < 6; i++) {
      const angle = i * Math.PI / 3;
      const tip = vertex(angle, 0.077, 0.177 + 0.008 * (i % 2));
      const left = vertex(angle - 0.49, 0.052, 0.161);
      const right = vertex(angle + 0.49, 0.052, 0.161);
      petals.push(0, 0.134, 0, ...right, ...left, ...left, ...right, ...tip);
    }
    headGeo.setAttribute("position", new THREE.Float32BufferAttribute(petals, 3));
    headGeo.computeVertexNormals();
    const headMat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.78 });
    const headMesh = new THREE.InstancedMesh(headGeo, headMat, flowers.length);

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
    group.add(stemMesh, headMesh);
    swayMeshes.push(stemMesh, headMesh);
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
  };
}
