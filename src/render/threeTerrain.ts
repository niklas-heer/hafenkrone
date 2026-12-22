import type { Ocean } from "./threeOcean.ts";
import { sampleWaveY, waveGrid } from "./threeWaves.ts";
import * as THREE from "#island-scene";
import type { GameState } from "../engine/types.ts";
import { buildingCenter } from "../engine/pathfinding.ts";
import { SpatialIndexChunks, type SpatialIndexChunk } from "./threeBatch.ts";
import { createSparkleTexture } from "./threeTextures.ts";
import { shapeShore } from "./shoreShape.ts";
import {
  buildChainedShoreContourMesh,
  computeCoastalFields,
} from "./threeTerrainCoast.ts";
import {
  applyShoreRibbonShader,
  applyTerrainSurfaceShader,
  applyWaterSurfaceShader,
  type ShaderTimeHandle,
} from "./threeTerrainShaders.ts";
import {
  createCoastalRippleTexture,
  createLacyFoamTexture,
  createPainterlyTerrainMap,
  createPainterlyWaterMap,
  createTerrainBumpMap,
  createWaterRippleBumpMap,
} from "./threeTerrainTextures.ts";

/** Ground elevation height of flat buildable island meadow in 3D world units (1 tile = 1 unit). */
export const LAND_ELEVATION = 0.52;

/**
 * Maps raw terrain height onto a smooth C1 sculpted island profile:
 * - Preserves seabed and wet/dry sandy beaches below 0.28
 * - Smoothly curves up coastal berms and bluffs across [0.28, 0.45] with zero cliff discontinuity
 * - Gives meadows gentle continuous rolling relief around LAND_ELEVATION and soft wooded knolls
 */
export function sculptedSurfaceY(rawH: number): number {
  if (rawH <= 0.28) return rawH;
  if (rawH < 0.45) {
    const span = 0.17;
    const t = (rawH - 0.28) / span;
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    const y1 = LAND_ELEVATION - 0.008;
    return h00 * 0.28 + h10 * (1.0 * span) + h01 * y1 + h11 * (0.37 * span);
  }
  const u = rawH - 0.45;
  const above = Math.max(0, rawH - 0.56);
  const forestLift = ((above * above) / (above + 0.06)) * 0.18;
  return LAND_ELEVATION - 0.008 + u * 0.37 + forestLift;
}

export const WATER_LEVEL = 0.0;
export const HORIZON_FOG_COLOR = 0x9acbe2;
export const OCEAN_OUTER_RADIUS = 320;

const DEEP_SEABED_HEX = 0x133e54;
const MAX_TERRAIN_SEGS = 240;
const MAX_ANIMATED_WATER_VERTS = 2600;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function terrainHeight(terrain: GameState["tiles"][number]["terrain"]): number {
  switch (terrain) {
    case "deep_water":
      return -0.9;
    case "shallow_water":
      return -0.22;
    case "sand":
      return 0.24;
    case "grass":
      return LAND_ELEVATION;
    case "forest":
      return LAND_ELEVATION + 0.14;
  }
}

export function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

export function smoothNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

interface SparkleSpec {
  x: number;
  z: number;
  phase: number;
  speed: number;
  baseScale: number;
  rotY: number;
}

export interface TerrainRig {
  terrainMesh: THREE.Mesh;
  terrainChunks?: SpatialIndexChunks;
  group: THREE.Group;
  skyMesh?: THREE.Mesh;
  skyDirs?: Float32Array;
  starsMesh?: THREE.Points;
  terrainBumpTexture?: THREE.Texture | null;
  groundWear: THREE.DataTexture;
  harbourLight: THREE.Vector3;
  waterMesh: THREE.Mesh;
  seabedMesh: THREE.Mesh;
  waterBaseY: Float32Array;
  waterAnimatedIndices: Uint32Array;
  updateWaves: ReturnType<typeof waveGrid>;
  waterTexture?: THREE.Texture | null;
  waterBumpTexture?: THREE.Texture | null;
  waterTimeUniform?: ShaderTimeHandle;
  foamMesh?: THREE.Mesh;
  foamTexture?: THREE.Texture | null;
  foamTimeUniform?: ShaderTimeHandle;
  rippleMesh?: THREE.Mesh;
  rippleTexture?: THREE.Texture | null;
  rippleTimeUniform?: ShaderTimeHandle;
  sparkleMesh?: THREE.InstancedMesh;
  sparkleSpecs?: SparkleSpec[];
  sparkleTexture?: THREE.Texture | null;
  sampleHeight: (gx: number, gy: number) => number;
}

const SPARKLE_DUMMY = new THREE.Object3D();

/**
 * Builds a single-draw-call instanced layer of gentle sunlit water sparkles over open harbor water.
 */
function buildWaterSparkles(
  mw: number,
  mh: number,
  seed: number,
  sampleHeight: (gx: number, gy: number) => number,
): { mesh: THREE.InstancedMesh; specs: SparkleSpec[]; texture: THREE.Texture | null } {
  const specs: SparkleSpec[] = [];
  const centerX = mw / 2 - 0.5;
  const centerZ = mh / 2 - 0.5;
  const mapSpan = Math.max(mw, mh);
  const maxSparkles = Math.min(220, Math.round(145 + Math.max(0, mapSpan - 48) * 0.65));
  const maxAttempts = maxSparkles * 3;

  for (let i = 0; i < maxAttempts && specs.length < maxSparkles; i++) {
    const rx = hash2D(i * 3 + 11, seed + 17, seed + 101);
    const rz = hash2D(i * 5 + 23, seed + 29, seed + 211);
    // Concentrate sparkles naturally around harbor bays, coves, and surrounding coastal sea
    const angle = rx * Math.PI * 2;
    const radius = 10 + Math.sqrt(rz) * (mapSpan * 0.74);
    const x = centerX + Math.cos(angle) * radius;
    const z = centerZ + Math.sin(angle) * radius;

    const inBounds = x >= 0 && x < mw && z >= 0 && z < mh;
    if (inBounds && sampleHeight(x, z) > -0.07) continue;

    const phase = hash2D(i + 7, 13, seed + 307) * Math.PI * 2;
    const speed = 1.1 + hash2D(i + 19, 31, seed + 409) * 1.45;
    const baseScale = 0.16 + hash2D(i + 37, 43, seed + 503) * 0.25;
    const rotY = hash2D(i + 59, 61, seed + 601) * Math.PI;
    specs.push({ x, z, phase, speed, baseScale, rotY });
  }

  const geo = new THREE.PlaneGeometry(0.46, 0.46);
  geo.rotateX(-Math.PI / 2);
  const texture = createSparkleTexture();
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    color: 0xfff8dc,
    transparent: true,
    opacity: 0.76,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, specs.length));
  mesh.count = specs.length;
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;

  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i]!;
    SPARKLE_DUMMY.position.set(sp.x, WATER_LEVEL + 0.04, sp.z);
    SPARKLE_DUMMY.rotation.set(0, sp.rotY, 0);
    SPARKLE_DUMMY.scale.setScalar(sp.baseScale);
    SPARKLE_DUMMY.updateMatrix();
    mesh.setMatrixAt(i, SPARKLE_DUMMY.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;

  return { mesh, specs, texture };
}

/**
 * Builds a sunlit gradient coastal sky dome so the distant horizon dissolves softly into sky.
 */
function buildSkyDome(centerX: number, centerZ: number): { mesh: THREE.Mesh; dirs: Float32Array } {
  const radius = OCEAN_OUTER_RADIUS + 8;
  const skyGeo = new THREE.SphereGeometry(radius, 28, 16);
  const pos = skyGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const dirs = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const horizonCol = new THREE.Color(HORIZON_FOG_COLOR);
  const warmHaze = new THREE.Color(0xc5e3ef);
  const zenithCol = new THREE.Color(0x579ec7);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const invLen = 1 / (Math.hypot(x, y, z) || 1);
    dirs[i * 3] = x * invLen;
    dirs[i * 3 + 1] = y * invLen;
    dirs[i * 3 + 2] = z * invLen;

    const t = Math.max(0, Math.min(1, y / radius));
    if (t < 0.14) {
      c.copy(horizonCol).lerp(warmHaze, t / 0.14);
    } else {
      c.copy(warmHaze).lerp(zenithCol, Math.pow((t - 0.14) / 0.86, 0.75));
    }
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  skyGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  const skyMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(skyGeo, skyMat);
  mesh.position.set(centerX, 0, centerZ);
  // Draw opaque foreground first so depth testing rejects hidden sky and seabed.
  mesh.renderOrder = 2;
  return { mesh, dirs };
}

/**
 * Builds a subtle seeded starfield inside the upper sky dome, hidden during daylight
 * and gently revealed on clear moonlit nights.
 */
function buildNightStars(centerX: number, centerZ: number, seed: number): THREE.Points {
  const count = 160;
  const radius = OCEAN_OUTER_RADIUS + 4;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const az = hash2D(i * 7 + 3, seed + 19, seed + 701) * Math.PI * 2;
    const elev = 0.06 + Math.pow(hash2D(i * 11 + 5, seed + 41, seed + 809), 1.35) * 0.72;
    const horiz = Math.cos(elev) * radius;
    positions[i * 3] = Math.cos(az) * horiz;
    positions[i * 3 + 1] = Math.sin(elev) * radius;
    positions[i * 3 + 2] = Math.sin(az) * horiz;

    const tint = hash2D(i * 13 + 7, seed + 67, seed + 907);
    const bright = 0.62 + hash2D(i * 17 + 9, seed + 83, seed + 971) * 0.38;
    if (tint < 0.25) {
      c.setRGB(0.84 * bright, 0.92 * bright, 1.0 * bright, THREE.SRGBColorSpace);
    } else if (tint > 0.84) {
      c.setRGB(1.0 * bright, 0.94 * bright, 0.82 * bright, THREE.SRGBColorSpace);
    } else {
      c.setRGB(0.92 * bright, 0.96 * bright, 1.0 * bright, THREE.SRGBColorSpace);
    }
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size: 2.1,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0,
    fog: false,
    depthWrite: false,
  });
  const stars = new THREE.Points(geo, mat);
  stars.name = "night-stars";
  stars.position.set(centerX, 0, centerZ);
  stars.renderOrder = -1;
  stars.visible = false;
  return stars;
}

export function updateGroundWear(texture: THREE.DataTexture, state: GameState) {
  const mask = texture.image.data as Uint8Array;
  const { mapWidth: width, mapHeight: height, tiles } = state;
  mask.fill(0);
  // Neighbouring lots contribute to the same yard. A single isolated
  // building gets a worn verge, a dense block gets continuous setts.
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i]!.buildingId === null) continue;
    mask[i] = 255;
    const x = i % width, z = Math.floor(i / width);
    for (let dz = -1; dz <= 1; dz++) {
      if (z + dz < 0 || z + dz >= height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (x + dx < 0 || x + dx >= width) continue;
        const n = i + dz * width + dx;
        if (tiles[n]!.buildingId === null) mask[n] = mask[n]! + (dx && dz ? 17 : 37);
      }
    }
  }
  texture.needsUpdate = true;
}

/**
 * Builds a continuous, smoothly sculpted 3D island mesh with varied painterly meadows,
 * mossy woodland floors, weathered rocky bluffs, naturally graduated wet-and-dry beaches,
 * turquoise coastal reef shallows, seamless circular horizon ocean, dual-layer tide foam
 * and coastal ripples, and shimmering sunlit water sparkles.
 */
export function buildThreeTerrain(state: GameState, paving?: THREE.Texture | null, ocean?: Ocean): TerrainRig {
  const mw = state.mapWidth;
  const mh = state.mapHeight;
  const seed = state.seed;
  const centerX = mw / 2 - 0.5;
  const centerZ = mh / 2 - 0.5;
  const mapSpan = Math.max(mw, mh);

  const hGrid = new Float32Array(mw * mh);
  const forestGrid = new Float32Array(mw * mh);
  for (let i = 0; i < state.tiles.length; i++) {
    const t = state.tiles[i]!;
    hGrid[i] = terrainHeight(t.terrain);
    forestGrid[i] = t.terrain === "forest" ? 1 : 0;
  }

  const coastalFields = computeCoastalFields(mw, mh, hGrid, forestGrid, seed, hash2D);

  const shore = shapeShore(state, coastalFields.waterRatioGrid, smoothNoise2D);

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
    const r0 = y0 * mw;
    const r1 = y1 * mw;
    const v00 = grid[r0 + x0] ?? -0.9;
    const v10 = grid[r0 + x1] ?? -0.9;
    const v01 = grid[r1 + x0] ?? -0.9;
    const v11 = grid[r1 + x1] ?? -0.9;
    return v00 + (v10 - v00) * sx + (v01 - v00) * sy + (v00 - v10 - v01 + v11) * sx * sy;
  };

  const sampleExposure = (gx: number, gy: number): number =>
    sampleGrid(coastalFields.exposureGrid, gx, gy);

  const sampleHeight = (gx: number, gy: number): number => {
    // Tiles only say what grows where. The ground itself follows smooth outlines:
    // a beach that rises from the waterline, a bank up to the meadow, a shelf out to sea.
    const inland = shore.land(gx, gy);
    let base: number;
    if (inland < 0) {
      const shelf = 0.24 * (Math.exp(2.2 * inland) - 1);
      const drop = smoothstep(-0.35, 0.9, shore.deep(gx, gy)) * smoothstep(-0.15, -1.1, inland);
      base = shelf + (-0.9 - shelf) * drop;
      if (base <= -0.84) return -0.9;
    } else {
      // Some beaches lie flat and wide, others climb quickly to dry sand.
      const steep = 1.5 + 2.6 * smoothNoise2D(gx * 0.21, gy * 0.21, seed + 23);
      const beach = 0.25 * (1 - Math.exp(-steep * inland));
      const bank = smoothstep(-0.9, 0.5, shore.meadow(gx, gy)) * smoothstep(0, 0.55, inland);
      base = beach + (LAND_ELEVATION + 0.14 * sampleGrid(forestGrid, gx, gy) - beach) * bank;
    }

    // Broad swells and smaller humps. They fade at the waterline, which already has its shape.
    const relief = 0.3 + 0.7 * smoothstep(0.1, 1.2, Math.abs(inland));
    const swell = (smoothNoise2D(gx * 0.13, gy * 0.13, seed + 41) - 0.5) * 0.088;
    const organic = (smoothNoise2D(gx * 0.43, gy * 0.43, seed + 7) - 0.5) * 0.072;
    const coastBand = smoothstep(-0.22, 0.04, base) * (1 - smoothstep(0.36, 0.5, base));
    const crag =
      coastBand > 0.01 ? (smoothNoise2D(gx * 0.92, gy * 0.92, seed + 89) - 0.5) * 0.022 * coastBand : 0;

    return base + (swell + organic) * relief + crag;
  };

  const group = new THREE.Group();

  // Sunlit sky dome & subtle nocturnal stars matching horizon fog seamlessly
  const surface = ocean?.surface(state, sampleHeight);
  const sky = surface
    ? {mesh: new THREE.Mesh(new THREE.SphereGeometry(OCEAN_OUTER_RADIUS+8,28,16),surface.sky), dirs: undefined}
    : buildSkyDome(centerX, centerZ);
  if (surface) {
    sky.mesh.position.set(centerX,0,centerZ);
    sky.mesh.renderOrder = 2;
  }
  group.add(sky.mesh);
  const starsMesh = buildNightStars(centerX, centerZ, seed);
  group.add(starsMesh);

  // Continuous deep seabed disc beneath the ocean so no square terrain edge shows through water
  const seabedGeo = new THREE.CircleGeometry(OCEAN_OUTER_RADIUS + 6, 48);
  seabedGeo.rotateX(-Math.PI / 2);
  seabedGeo.translate(centerX, -1.12, centerZ);
  const seabedMat = new THREE.MeshStandardMaterial({
    color: DEEP_SEABED_HEX,
    roughness: 1.0,
    metalness: 0.0,
  });
  const seabedMesh = new THREE.Mesh(seabedGeo, seabedMat);
  seabedMesh.renderOrder = 1;
  group.add(seabedMesh);

  // Adaptive terrain subdivision keeps crisp coastal detail on 48-96 maps while bounding
  // triangles tightly on large 128x128 and 160x160 islands.
  const perTile = mapSpan <= 80 ? 3 : 2;
  const segX = Math.min(mw * perTile, MAX_TERRAIN_SEGS);
  const segZ = Math.min(mh * perTile, MAX_TERRAIN_SEGS);
  const colsVerts = segX + 1;
  const rowsVerts = segZ + 1;
  const stepX = mw / segX;
  const stepZ = mh / segZ;

  // The waterline and the meadow's edge need far smaller triangles than open ground.
  // Cells near them split into sub x sub, their neighbours into fans that meet every new corner.
  const sub = Math.max(stepX, stepZ) > 0.38 ? 4 : 2;
  const fineCols = segX * sub + 1;
  const fineRows = segZ * sub + 1;
  const fineX = (i: number): number => -0.5 + (i * stepX) / sub;
  const fineZ = (j: number): number => -0.5 + (j * stepZ) / sub;
  const dense = new Uint8Array(segX * segZ);
  for (let r = 0; r < segZ; r++) {
    for (let col = 0; col < segX; col++) {
      const x = fineX((col + 0.5) * sub);
      const z = fineZ((r + 0.5) * sub);
      const inland = shore.land(x, z);
      if ((inland > -0.36 && inland < 0.5) || (inland > 0 && Math.abs(shore.meadow(x, z) + 0.05) < 0.25)) {
        dense[r * segX + col] = 1;
      }
    }
  }
  const isFine = (r: number, col: number): boolean =>
    r >= 0 && col >= 0 && r < segZ && col < segX && dense[r * segX + col] === 1;

  // Heights on the fine lattice, sampled when first needed.
  const heights = new Float32Array(fineCols * fineRows).fill(Number.NaN);
  const heightAt = (i: number, j: number): number => {
    const o = Math.max(0, Math.min(fineRows - 1, j)) * fineCols + Math.max(0, Math.min(fineCols - 1, i));
    const known = heights[o]!;
    if (known === known) return known;
    const h = sampleHeight(fineX(o % fineCols), fineZ(Math.floor(o / fineCols)));
    return (heights[o] = h <= -0.86 ? -0.9 : h);
  };
  const groundY = (h: number): number => {
    if (h <= -0.86) return -1.16;
    const y = sculptedSurfaceY(h);
    return h < -0.52 ? y + (-1.16 - y) * smoothstep(-0.52, -0.74, h) : y;
  };

  // Vertices as lattice positions: the coarse grid first, then the extra corners.
  const vertexAt = new Int32Array(fineCols * fineRows).fill(-1);
  const lattice: number[] = [];
  const vertex = (i: number, j: number): number => {
    const o = j * fineCols + i;
    if (vertexAt[o]! < 0) {
      vertexAt[o] = lattice.length;
      lattice.push(o);
    }
    return vertexAt[o]!;
  };
  for (let r = 0; r < rowsVerts; r++) for (let col = 0; col < colsVerts; col++) vertex(col * sub, r * sub);

  // Cull seabed that lies beneath seabedMesh and sort the rest into 12x12 world
  // chunks, so the camera only draws the ground it can see.
  const CHUNK_TILES = 12;
  const chunkCols = Math.max(1, Math.ceil(mw / CHUNK_TILES));
  const chunkRows = Math.max(1, Math.ceil(mh / CHUNK_TILES));
  const chunkBuckets: number[][] = Array.from({ length: chunkCols * chunkRows }, () => []);
  // Split a square along the diagonal that bends less. Contours then run smoother.
  const square = (out: number[], i: number, j: number, n: number): void => {
    const a = vertex(i, j);
    const b = vertex(i, j + n);
    const e = vertex(i + n, j + n);
    const d = vertex(i + n, j);
    if (Math.abs(heightAt(i, j) - heightAt(i + n, j + n)) < Math.abs(heightAt(i, j + n) - heightAt(i + n, j))) {
      out.push(a, b, e, a, e, d);
    } else {
      out.push(a, b, d, b, e, d);
    }
  };
  let keptTotal = 0;
  for (let r = 0; r < segZ; r++) {
    for (let col = 0; col < segX; col++) {
      const i = col * sub;
      const j = r * sub;
      if (
        heightAt(i, j) <= -0.76 &&
        heightAt(i, j + sub) <= -0.76 &&
        heightAt(i + sub, j + sub) <= -0.76 &&
        heightAt(i + sub, j) <= -0.76
      ) {
        continue;
      }
      const cx = Math.max(0, Math.min(chunkCols - 1, Math.floor(fineX(i + sub / 2) / CHUNK_TILES)));
      const cz = Math.max(0, Math.min(chunkRows - 1, Math.floor(fineZ(j + sub / 2) / CHUNK_TILES)));
      const out = chunkBuckets[cz * chunkCols + cx]!;
      const before = out.length;
      if (dense[r * segX + col]) {
        for (let v = 0; v < sub; v++) for (let u = 0; u < sub; u++) square(out, i + u, j + v, 1);
      } else {
        const north = isFine(r - 1, col);
        const west = isFine(r, col - 1);
        const south = isFine(r + 1, col);
        const east = isFine(r, col + 1);
        if (!north && !west && !south && !east) {
          square(out, i, j, sub);
        } else {
          const rim: number[] = [];
          for (let k = 0; k < sub; k++) if (!k || west) rim.push(vertex(i, j + k));
          for (let k = 0; k < sub; k++) if (!k || south) rim.push(vertex(i + k, j + sub));
          for (let k = 0; k < sub; k++) if (!k || east) rim.push(vertex(i + sub, j + sub - k));
          for (let k = 0; k < sub; k++) if (!k || north) rim.push(vertex(i + sub - k, j));
          const hub = vertex(i + sub / 2, j + sub / 2);
          for (let k = 0; k < rim.length; k++) out.push(hub, rim[k]!, rim[(k + 1) % rim.length]!);
        }
      }
      keptTotal += out.length - before;
    }
  }

  const vertCount = lattice.length;
  const colors = new Float32Array(vertCount * 3);
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  // Per-vertex biome & surface-sheen mask: (wetness, sandShingle, rockBluff, forestFloor)
  const terrainMasks = new Float32Array(vertCount * 4);

  // Scratch colors for allocation-free multi-biome blending (all authored in sRGB)
  const c = new THREE.Color();
  const cA = new THREE.Color();
  const cB = new THREE.Color();
  const cDeepSeabed = new THREE.Color(DEEP_SEABED_HEX);
  const cReefDark = new THREE.Color().setRGB(0.1, 0.35, 0.4, THREE.SRGBColorSpace);
  const cReefKelp = new THREE.Color().setRGB(0.14, 0.34, 0.28, THREE.SRGBColorSpace);
  const cShoalAqua = new THREE.Color().setRGB(0.3, 0.67, 0.65, THREE.SRGBColorSpace);
  const cSubmergedSand = new THREE.Color().setRGB(0.69, 0.63, 0.44, THREE.SRGBColorSpace);
  const cWetSand = new THREE.Color().setRGB(0.67, 0.57, 0.38, THREE.SRGBColorSpace);
  const cMidSand = new THREE.Color().setRGB(0.87, 0.78, 0.56, THREE.SRGBColorSpace);
  const cDryDune = new THREE.Color().setRGB(0.94, 0.87, 0.68, THREE.SRGBColorSpace);
  const cShingleWet = new THREE.Color().setRGB(0.49, 0.46, 0.4, THREE.SRGBColorSpace);
  const cShingleDry = new THREE.Color().setRGB(0.71, 0.66, 0.55, THREE.SRGBColorSpace);
  const cTideWrack = new THREE.Color().setRGB(0.39, 0.41, 0.27, THREE.SRGBColorSpace);
  const cWetTideRock = new THREE.Color().setRGB(0.35, 0.34, 0.31, THREE.SRGBColorSpace);
  const cBluffRock = new THREE.Color().setRGB(0.54, 0.5, 0.42, THREE.SRGBColorSpace);
  const cBluffLight = new THREE.Color().setRGB(0.69, 0.64, 0.53, THREE.SRGBColorSpace);
  const cDuneGrass = new THREE.Color().setRGB(0.58, 0.66, 0.38, THREE.SRGBColorSpace);
  const cMeadowBase = new THREE.Color().setRGB(0.44, 0.64, 0.27, THREE.SRGBColorSpace);
  const cMeadowLush = new THREE.Color().setRGB(0.32, 0.55, 0.22, THREE.SRGBColorSpace);
  const cMeadowGolden = new THREE.Color().setRGB(0.58, 0.71, 0.3, THREE.SRGBColorSpace);
  const cMeadowSage = new THREE.Color().setRGB(0.37, 0.58, 0.32, THREE.SRGBColorSpace);
  const cForestEdge = new THREE.Color().setRGB(0.28, 0.47, 0.2, THREE.SRGBColorSpace);
  const cForestLoam = new THREE.Color().setRGB(0.33, 0.37, 0.2, THREE.SRGBColorSpace);

  // Slope- and exposure-aware painterly biome coloring + surface material masks
  for (let i = 0; i < vertCount; i++) {
    const o = lattice[i]!;
    const fi = o % fineCols;
    const fj = Math.floor(o / fineCols);
    const gx = fineX(fi);
    const gy = fineZ(fj);
    const h = heightAt(fi, fj);
    const mOff = i * 4;
    positions[i * 3] = gx;
    positions[i * 3 + 1] = groundY(h);
    positions[i * 3 + 2] = gy;
    normals[i * 3 + 1] = 1;
    uvs[i * 2] = (gx + 0.5) / mw;
    uvs[i * 2 + 1] = 1 - (gy + 0.5) / mh;
    if (h <= -0.78) {
      colors[i * 3] = cDeepSeabed.r;
      colors[i * 3 + 1] = cDeepSeabed.g;
      colors[i * 3 + 2] = cDeepSeabed.b;
      continue;
    }

    // Slope and hollows from the height field itself, over the size of the triangles around.
    const cellR = Math.min(segZ - 1, Math.floor(fj / sub));
    const cellC = Math.min(segX - 1, Math.floor(fi / sub));
    const back = fi % sub === 0 ? 1 : 0;
    const up = fj % sub === 0 ? 1 : 0;
    const reach =
      isFine(cellR, cellC) || isFine(cellR - up, cellC) || isFine(cellR, cellC - back) || isFine(cellR - up, cellC - back)
        ? 1
        : sub;
    const hL = heightAt(fi - reach, fj);
    const hR = heightAt(fi + reach, fj);
    const hU = heightAt(fi, fj - reach);
    const hD = heightAt(fi, fj + reach);
    const spanX = (2 * reach * stepX) / sub;
    const spanZ = (2 * reach * stepZ) / sub;
    const slope = Math.hypot((hR - hL) / spanX, (hD - hU) / spanZ);
    const curvature = (h - (hL + hR + hU + hD) * 0.25) * (sub / reach);
    const tiltX = (groundY(hL) - groundY(hR)) / spanX;
    const tiltZ = (groundY(hU) - groundY(hD)) / spanZ;
    const tilt = 1 / Math.hypot(tiltX, 1, tiltZ);
    normals[i * 3] = tiltX * tilt;
    normals[i * 3 + 1] = tilt;
    normals[i * 3 + 2] = tiltZ * tilt;

    const macro = smoothNoise2D(gx * 0.14, gy * 0.14, seed + 79);
    const brush = smoothNoise2D(gx * 0.56, gy * 0.56, seed + 31);
    const fine = smoothNoise2D(gx * 1.85, gy * 1.85, seed + 131);
    const coastStyle = smoothNoise2D(gx * 0.085, gy * 0.085, seed + 409);
    const exposure = sampleExposure(gx, gy);

    // Domain-warped organic elevation so shoreline & bluff edges curve like painted watercolor
    const hWarp = h + (macro - 0.5) * 0.048 + (brush - 0.5) * 0.025;

    // 1. Underwater seabed, kelp/reef shelf (stronger off headlands) & sunlit sandy coves
    const reefMottle = smoothNoise2D(gx * 0.34, gy * 0.34, seed + 191);
    cA.copy(cReefDark)
      .lerp(cReefKelp, smoothstep(0.42, 0.84, reefMottle) * (0.28 + exposure * 0.45))
      .lerp(cShoalAqua, smoothstep(0.24, 0.78, reefMottle * 0.65 + brush * 0.35) * (1 - exposure * 0.28));
    const shelfT = smoothstep(-0.62, -0.18, hWarp);
    c.copy(cDeepSeabed).lerp(cA, shelfT);
    const shoalSandT = smoothstep(-0.2, 0.02, hWarp) * (0.86 - exposure * 0.34);
    c.lerp(cSubmergedSand, shoalSandT * 0.8);

    // 2. Varied graduated beaches: golden coves, coastal shingle strands, and tidal wrack arcs
    const wetT = smoothstep(-0.025, 0.068, hWarp);
    const shingleWeight =
      smoothstep(0.42, 0.78, coastStyle * 0.72 + macro * 0.28) *
      smoothstep(0.22, 0.68, exposure) *
      (1 - smoothstep(0.32, 0.44, hWarp));

    if (wetT > 0) {
      const dryT = smoothstep(0.085, 0.22, hWarp);
      const crestT = smoothstep(0.2, 0.33, hWarp);
      cB.copy(cWetSand).lerp(cMidSand, dryT).lerp(cDryDune, crestT * (0.65 + brush * 0.35));

      if (shingleWeight > 0.01) {
        cA.copy(cShingleWet).lerp(cShingleDry, dryT * 0.85 + fine * 0.15);
        cB.lerp(cA, shingleWeight * 0.66);
      }

      // Organic broken high-tide wrack / drift-kelp band along selected mid-beach coves
      const wrackBand =
        Math.exp(-Math.pow((hWarp - 0.105) / 0.026, 2)) *
        smoothstep(0.56, 0.84, brush * 0.65 + macro * 0.35) *
        (1 - exposure * 0.45);
      if (wrackBand > 0.02) {
        cB.lerp(cTideWrack, wrackBand * 0.48);
      }

      const sandLift = (fine - 0.5) * 0.05 + (macro - 0.5) * 0.032;
      cB.offsetHSL(sandLift * 0.08, sandLift * 0.18, sandLift);
      c.lerp(cB, wetT);
    }

    // 3. Coastal transition & varied sculpted organic meadows + woodland floors
    const landT = smoothstep(0.24, 0.43, hWarp);
    let forestAmt = 0;
    if (landT > 0) {
      const forest = sampleGrid(forestGrid, gx, gy);
      const forestDepth = sampleGrid(coastalFields.forestDepthGrid, gx, gy);
      const sandNear = 0.5 - shore.meadow(gx, gy);
      forestAmt = forest;

      // Five harmonious painterly meadow sub-biomes blended smoothly across rolling terrain
      const cloverPatch = smoothNoise2D(gx * 0.1 + macro * 0.45, gy * 0.1 - macro * 0.45, seed + 263);
      const heathPatch = smoothNoise2D(gx * 0.19, gy * 0.19, seed + 317);
      const swellWarm = smoothstep(-0.015, 0.035, h - LAND_ELEVATION);

      cB.copy(cMeadowBase)
        .lerp(cMeadowLush, smoothstep(0.42, 0.8, cloverPatch) * (1 - swellWarm * 0.35))
        .lerp(
          cMeadowGolden,
          smoothstep(0.46, 0.84, macro * 0.58 + brush * 0.28 + swellWarm * 0.22) * (1 - forest * 0.78),
        )
        .lerp(cMeadowSage, smoothstep(0.52, 0.86, heathPatch + exposure * 0.18) * 0.64);

      // Pale sun-washed marram dune-grass transition along sandy fringes
      const duneEdge = smoothstep(0.18, 0.62, sandNear) * (1 - smoothstep(0.4, 0.53, hWarp));
      if (duneEdge > 0.01) {
        cB.lerp(cDuneGrass, duneEdge * 0.76);
      }

      // Rich mossy-fern & pine-needle loam woodland floor under forests with soft canopy edge grounding
      if (forest > 0.01 || forestDepth > 0.04) {
        const edgeBlend = smoothstep(0.03, 0.46, forest * 0.85 + forestDepth * 0.25);
        const deepBlend = smoothstep(0.38, 0.88, forest * 0.7 + forestDepth * 0.45);
        const loamDab = smoothstep(0.28, 0.76, brush * 0.58 + fine * 0.42);
        cA.copy(cForestEdge).lerp(cForestLoam, deepBlend * (0.32 + loamDab * 0.46));
        cB.lerp(cA, edgeBlend * 0.9);
      }

      // Sculpted micro-topography shading: sunlit rises, gently shaded swales, painterly brushwork
      const curvLift = Math.max(-0.045, Math.min(0.045, curvature * 1.35));
      const meadowVar = (brush - 0.5) * 0.075 + (fine - 0.5) * 0.038 + curvLift;
      cB.offsetHSL(meadowVar * 0.1, meadowVar * 0.16, meadowVar * 0.46);
      c.lerp(cB, landT);
    }

    // 4. Weathered coastal rock ledges & mossy stone bluffs (steeper coasts + exposed headlands)
    let rockMask = 0;
    const headlandRockDrive =
      smoothstep(0.48, 0.82, exposure) * smoothstep(0.34, 0.74, 1 - coastStyle * 0.55 + macro * 0.45);
    const rockSlopeThreshold = 0.22 - headlandRockDrive * 0.085;
    if (h > 0.01 && h < 0.51 && slope > rockSlopeThreshold) {
      const slopeFactor = smoothstep(rockSlopeThreshold, rockSlopeThreshold + 0.3, slope);
      const heightFactor = smoothstep(0.01, 0.14, h) * (1 - smoothstep(0.39, 0.51, h));
      // Rock shows where meadow meets the sea without a beach, and here and there on headlands.
      const strand = smoothstep(0.45, 1.2, shore.land(gx, gy) - shore.meadow(gx, gy));
      const bare = 1 - strand * (1 - 0.6 * headlandRockDrive * smoothstep(0.5, 0.75, brush));
      rockMask = slopeFactor * heightFactor * bare * (0.82 + headlandRockDrive * 0.28);
      if (rockMask > 0.01) {
        const wetRockT = 1 - smoothstep(0.03, 0.17 + exposure * 0.06, h);
        cA.copy(cBluffRock)
          .lerp(cBluffLight, brush * 0.62 + fine * 0.38)
          .lerp(cWetTideRock, wetRockT * 0.72);
        // Mossy coastal patina & lichen toward upper bluff rim
        if (h > 0.34) {
          cA.lerp(cDuneGrass, smoothstep(0.34, 0.48, h) * 0.34);
        }
        c.lerp(cA, Math.min(0.92, rockMask * 0.9));
      }
    }

    // Compute per-vertex shader surface masks: (wetness, sandShingle, rockBluff, forestFloor)
    const tideWet =
      smoothstep(-0.04, 0.015, hWarp) *
      // The last tide reached further up some beaches than others.
      (1 - smoothstep(0.02 + brush * 0.06, 0.07 + brush * 0.1 + exposure * 0.05, hWarp));
    const splashWet = rockMask * (1 - smoothstep(0.05, 0.22, h)) * (0.45 + exposure * 0.55);
    const wetness = Math.min(1, Math.max(tideWet * 0.95, splashWet));
    const sandMask = Math.max(0, Math.min(1, wetT * (1 - landT) * (1 - Math.min(1, rockMask * 1.1))));
    const rockOut = Math.max(0, Math.min(1, rockMask));
    const forestOut = Math.max(0, Math.min(1, landT * smoothstep(0.05, 0.72, forestAmt)));

    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
    terrainMasks[mOff] = wetness;
    terrainMasks[mOff + 1] = sandMask;
    terrainMasks[mOff + 2] = rockOut;
    terrainMasks[mOff + 3] = forestOut;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("aTerrainMask", new THREE.BufferAttribute(terrainMasks, 4));
  const useUint32 = vertCount > 65535;
  const fullIndices = useUint32 ? new Uint32Array(keptTotal) : new Uint16Array(keptTotal);
  const gpuIndices = useUint32 ? new Uint32Array(keptTotal) : new Uint16Array(keptTotal);
  const terrainChunkList: SpatialIndexChunk[] = [];
  const corner = new THREE.Vector3();
  let writeIdx = 0;
  for (let bi = 0; bi < chunkBuckets.length; bi++) {
    const arr = chunkBuckets[bi]!;
    if (arr.length === 0) continue;
    const start = writeIdx;
    const box = new THREE.Box3();
    for (const v of arr) {
      fullIndices[writeIdx++] = v;
      box.expandByPoint(corner.fromArray(positions, v * 3));
    }
    terrainChunkList.push({ box, start, count: arr.length });
  }
  gpuIndices.set(fullIndices);
  geo.setIndex(new THREE.BufferAttribute(gpuIndices, 1));

  const terrainMap = createPainterlyTerrainMap(seed);
  terrainMap.repeat.set(mw / 11, mh / 11);
  const terrainBumpTexture = THREE.nativeScene ? null : createTerrainBumpMap(seed);
  terrainBumpTexture?.repeat.set(mw / 7.5, mh / 7.5);

  const terrainMat = new THREE.MeshStandardMaterial({
    map: terrainMap,
    bumpMap: terrainBumpTexture,
    bumpScale: 0.086,
    vertexColors: true,
    roughness: 0.93,
    metalness: 0.0,
  });
  // One byte per tile. Linear filtering fades the worn earth beyond each
  // footprint without overlay meshes, depth offsets or extra draw calls.
  const groundWear = new THREE.DataTexture(new Uint8Array(mw * mh), mw, mh, THREE.RedFormat);
  groundWear.magFilter = groundWear.minFilter = THREE.LinearFilter;
  updateGroundWear(groundWear, state);
  if (!THREE.nativeScene) applyTerrainSurfaceShader(terrainMat, seed, groundWear, paving ?? terrainMap);
  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.frustumCulled = false;
  terrainMesh.matrixAutoUpdate = false;
  terrainMesh.updateMatrix();
  group.add(terrainMesh);
  const terrainChunks =
    terrainChunkList.length > 1 ? new SpatialIndexChunks(terrainMesh, terrainChunkList, fullIndices, false) : undefined;

  // Seamless radial-projected circular ocean plane (high density near island, circular horizon at R=320)
  const gridSegs = mapSpan <= 56 ? 72 : mapSpan <= 80 ? 78 : mapSpan <= 104 ? 84 : mapSpan <= 136 ? 88 : 92;
  const waterGeo = new THREE.PlaneGeometry(2, 2, gridSegs, gridSegs);
  waterGeo.rotateX(-Math.PI / 2);

  const wPos = waterGeo.attributes.position as THREE.BufferAttribute;
  const wUv = waterGeo.attributes.uv as THREE.BufferAttribute;
  const waterBaseY = new Float32Array(wPos.count);
  const wColors = new Float32Array(wPos.count * 3);

  const innerLimit = 0.72;
  const halfInner = mapSpan * 0.68;
  const animOuterRadius = Math.min(OCEAN_OUTER_RADIUS * 0.66, Math.max(halfInner * 1.12, 42));
  const horizonFadeStart = Math.min(OCEAN_OUTER_RADIUS * 0.56, Math.max(85, halfInner * 1.04));

  const horizonColor = new THREE.Color(HORIZON_FOG_COLOR);
  const surfEdgeCol = new THREE.Color().setRGB(0.42, 0.82, 0.8, THREE.SRGBColorSpace);
  const shallowCol = new THREE.Color().setRGB(0.24, 0.72, 0.74, THREE.SRGBColorSpace);
  const reefCol = new THREE.Color().setRGB(0.14, 0.55, 0.6, THREE.SRGBColorSpace);
  const midCol = new THREE.Color().setRGB(0.13, 0.48, 0.64, THREE.SRGBColorSpace);
  const deepCol = new THREE.Color().setRGB(0.09, 0.35, 0.53, THREE.SRGBColorSpace);

  const animCandidates: Array<{ idx: number; x: number; z: number; dist: number; amp: number }> = [];

  for (let i = 0; i < wPos.count; i++) {
    const u = wPos.getX(i); // [-1, 1]
    const v = wPos.getZ(i); // [-1, 1]
    const s = Math.max(Math.abs(u), Math.abs(v));

    let ox: number;
    let oz: number;
    if (s <= innerLimit) {
      ox = (u / innerLimit) * halfInner;
      oz = (v / innerLimit) * halfInner;
    } else {
      const t = (s - innerLimit) / (1 - innerLimit);
      const stretch = Math.pow(t, 2.35);
      const sqX = (u / s) * halfInner;
      const sqZ = (v / s) * halfInner;
      const len = Math.hypot(u, v) || 1;
      const cirX = (u / len) * OCEAN_OUTER_RADIUS;
      const cirZ = (v / len) * OCEAN_OUTER_RADIUS;
      ox = sqX + (cirX - sqX) * stretch;
      oz = sqZ + (cirZ - sqZ) * stretch;
    }

    const gx = centerX + ox;
    const gz = centerZ + oz;
    wPos.setXYZ(i, gx, WATER_LEVEL, gz);
    waterBaseY[i] = WATER_LEVEL;

    // Consistent world-space UVs so water ripples never stretch at the horizon
    wUv.setXY(i, gx / 14, gz / 14);
    if (THREE.nativeScene) continue;

    const dist = Math.hypot(ox, oz);
    const inMap = gx >= 0 && gx <= mw - 1 && gz >= 0 && gz <= mh - 1;
    const h = inMap ? sampleHeight(gx, gz) : -0.9;

    // Only animate visible water vertices (skip deep-inland vertices hidden beneath solid terrain)
    if (dist < animOuterRadius && (!inMap || h < 0.18)) {
      const outerFade = 1 - smoothstep(animOuterRadius * 0.72, animOuterRadius, dist);
      // Gentler lapping right along shallow beaches, fuller swell in deeper harbor/sea
      const shoreDamp = 0.52 + 0.48 * smoothstep(0.08, -0.35, h);
      const amp = outerFade * shoreDamp;
      if (amp > 0.02) {
        animCandidates.push({ idx: i, x: gx, z: gz, dist, amp });
      }
    }

    if (surface) continue;
    const currentVar = (smoothNoise2D(gx * 0.11, gz * 0.11, seed + 53) - 0.5) * 0.08;
    const reefPatch = smoothNoise2D(gx * 0.26, gz * 0.26, seed + 173);
    const coastExp = inMap ? sampleExposure(gx, gz) : 0.7;

    // Rich coastal bathymetry: luminous sandy-turquoise coves vs emerald-teal headland reefs -> deep sea
    if (h > -0.26) {
      const k = smoothstep(-0.26, 0.04, h);
      const reefMix = smoothstep(0.28, 0.76, reefPatch) * (0.42 + coastExp * 0.3);
      cA.copy(shallowCol).lerp(reefCol, reefMix);
      c.copy(midCol)
        .lerp(cA, smoothstep(-0.26, -0.05, h))
        .lerp(surfEdgeCol, k * (0.74 - coastExp * 0.16));
    } else if (h > -0.76) {
      const k = smoothstep(-0.76, -0.26, h);
      c.copy(deepCol).lerp(midCol, k);
      // Subtle submerged shoal/reef sheen near the shelf edge
      const shelfGlow = smoothstep(-0.52, -0.26, h) * smoothstep(0.45, 0.85, reefPatch);
      if (shelfGlow > 0.01) c.lerp(reefCol, shelfGlow * 0.45);
    } else {
      c.copy(deepCol);
    }

    // Gentle sunlit current tint variation
    c.offsetHSL(currentVar * 0.12, currentVar * 0.18, currentVar * 0.2);

    // Smooth atmospheric dissolve into coastal horizon mist far beyond the island
    if (dist > horizonFadeStart) {
      const fade = Math.max(0, Math.min(1, (dist - horizonFadeStart) / (OCEAN_OUTER_RADIUS - horizonFadeStart)));
      c.lerp(horizonColor, Math.pow(fade, 1.25));
    }

    wColors[i * 3] = c.r;
    wColors[i * 3 + 1] = c.g;
    wColors[i * 3 + 2] = c.b;
  }

  // Strictly bound per-frame CPU wave vertices even on watery 160x160 maps, prioritizing coastal/harbor water
  let finalAnim = animCandidates;
  if (animCandidates.length > MAX_ANIMATED_WATER_VERTS) {
    animCandidates.sort((a, b) => a.dist - b.dist);
    const cutoffDist = animCandidates[MAX_ANIMATED_WATER_VERTS - 1]!.dist;
    const fadeStart = cutoffDist * 0.75;
    finalAnim = animCandidates.slice(0, MAX_ANIMATED_WATER_VERTS);
    for (let i = 0; i < finalAnim.length; i++) {
      const item = finalAnim[i]!;
      if (item.dist > fadeStart) {
        item.amp *= 1 - smoothstep(fadeStart, cutoffDist, item.dist);
      }
    }
  }

  const waterAnimatedIndices = Uint32Array.from(finalAnim, item => item.idx);
  const updateWaves = waveGrid(finalAnim);

  const harbourLight = new THREE.Vector3(-1000, -1000, 0);
  // Both wgpu backends generate wave heights, foam and colour in the ocean
  // shader. Keep the shared radial grid and glints, skip the legacy ribbons,
  // canvas textures, GLSL hooks and CPU wave tables.
  if (THREE.nativeScene || surface) {
    const waterMesh = new THREE.Mesh(waterGeo, surface?.water ?? new THREE.MeshStandardMaterial());
    waterMesh.receiveShadow = true;
    waterMesh.renderOrder = 1;
    group.add(waterMesh);
    const sparkles = THREE.nativeScene ? buildWaterSparkles(mw, mh, seed, sampleHeight) : null;
    if (sparkles) group.add(sparkles.mesh);
    return {
      sparkleMesh: sparkles?.mesh, sparkleSpecs: sparkles?.specs, sparkleTexture: sparkles?.texture,
      group, terrainMesh, terrainChunks, skyMesh: sky.mesh, starsMesh, terrainBumpTexture,
      groundWear, harbourLight, waterMesh, seabedMesh, waterBaseY, waterAnimatedIndices, updateWaves, sampleHeight,
    };
  }

  // The simplified surface remains available for the geometry replay and
  // alternative renderers that read the original vertex colours and maps.
  waterGeo.setAttribute("color", new THREE.BufferAttribute(wColors, 3));
  waterGeo.computeVertexNormals();

  const waterTexture = createPainterlyWaterMap(seed);
  waterTexture.repeat.set(1.8, 3.8);
  const waterBumpTexture = createWaterRippleBumpMap(seed);
  waterBumpTexture.repeat.set(3.2, 5.6);

  const waterMat = new THREE.MeshStandardMaterial({
    map: waterTexture,
    bumpMap: waterBumpTexture,
    bumpScale: 0.052,
    vertexColors: true,
    roughness: 0.28,
    metalness: 0.16,
    transparent: true,
    opacity: 0.96,
  });
  // Resolve rotated anti-tiled crests up close and fade cleanly to painted bathymetry at chart scale.
  const port = state.buildings.find(b => b.type === "kontor");
  const waterTimeUniform = applyWaterSurfaceShader(waterMat, harbourLight, port && buildingCenter(port));
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.receiveShadow = true;
  waterMesh.renderOrder = 1;
  group.add(waterMesh);

  // Dual-layer seamless chained coastal surf: lacy breaking tide-line foam + out-of-phase receding ripples
  const foamTex = createLacyFoamTexture(seed);
  const foam = buildChainedShoreContourMesh(
    mw,
    mh,
    seed,
    hGrid,
    coastalFields,
    sampleHeight,
    sampleExposure,
    smoothNoise2D,
    {
      iso: 0.028,
      heightMargin: 0.13,
      landInset: -0.15,
      seaExtentMin: 0.44,
      seaExtentMax: 0.96,
      // The tallest crest is .07 above sea level. Leave room for the
      // downward part of the lap as well, so passing crests never cut holes.
      yShore: WATER_LEVEL + .094,
      ySea: WATER_LEVEL + .084,
      uvScale: 0.16,
      baseColor: 0xf4fbff,
      opacity: 0.66,
      renderOrder: 2,
      seedOffset: 521,
      texture: foamTex,
    },
  );
  let foamTimeUniform: ShaderTimeHandle | undefined;
  if (foam) {
    foamTimeUniform = applyShoreRibbonShader(foam.mesh.material as THREE.MeshBasicMaterial, {
      waveSpeed: 1.55,
      swashAmp: 0.085,
      breakStrength: 0.72,
      cacheKey: "hk-shore-foam-v1",
    });
    group.add(foam.mesh);
  } else {
    foamTex.dispose();
  }

  const rippleTex = createCoastalRippleTexture(seed);
  const ripple = buildChainedShoreContourMesh(
    mw,
    mh,
    seed,
    hGrid,
    coastalFields,
    sampleHeight,
    sampleExposure,
    smoothNoise2D,
    {
      iso: -0.105,
      heightMargin: 0.13,
      landInset: -0.14,
      seaExtentMin: 0.62,
      seaExtentMax: 1.18,
      yShore: WATER_LEVEL + .089,
      ySea: WATER_LEVEL + .081,
      uvScale: 0.13,
      baseColor: 0xe2f6fc,
      opacity: 0.42,
      renderOrder: 2,
      seedOffset: 563,
      texture: rippleTex,
    },
  );
  let rippleTimeUniform: ShaderTimeHandle | undefined;
  if (ripple) {
    rippleTimeUniform = applyShoreRibbonShader(ripple.mesh.material as THREE.MeshBasicMaterial, {
      waveSpeed: 1.32,
      swashAmp: 0.095,
      breakStrength: 0.62,
      cacheKey: "hk-shore-ripple-v1",
    });
    group.add(ripple.mesh);
  } else {
    rippleTex.dispose();
  }

  // Twinkling sunlit harbor water sparkles (1 draw call)
  const sparkles = buildWaterSparkles(mw, mh, seed, sampleHeight);
  group.add(sparkles.mesh);

  return {
    group,
    terrainMesh,
    terrainChunks,
    skyMesh: sky.mesh,
    skyDirs: sky.dirs,
    starsMesh,
    terrainBumpTexture,
    groundWear,
    harbourLight,
    waterMesh,
    seabedMesh,
    waterBaseY,
    waterAnimatedIndices,
    updateWaves,
    waterTexture,
    waterBumpTexture,
    waterTimeUniform,
    foamMesh: foam?.mesh,
    foamTexture: foam?.texture,
    foamTimeUniform,
    rippleMesh: ripple?.mesh,
    rippleTexture: ripple?.texture,
    rippleTimeUniform,
    sparkleMesh: sparkles.mesh,
    sparkleSpecs: sparkles.specs,
    sparkleTexture: sparkles.texture,
    sampleHeight,
  };
}

const lastWaterAnim = new WeakMap<TerrainRig, { timeSec: number; foamOpacityScale: number }>();

export function cullTerrainToFrustum(rig: TerrainRig, camFrustum: THREE.Frustum): void {
  rig.terrainChunks?.cull(camFrustum, null);
}

export function animateWater(rig: TerrainRig, timeSec: number, foamOpacityScale = 1): void {
  const prev = lastWaterAnim.get(rig);
  if (prev && prev.timeSec === timeSec && prev.foamOpacityScale === foamOpacityScale) {
    return;
  }
  if (prev) {
    prev.timeSec = timeSec;
    prev.foamOpacityScale = foamOpacityScale;
  } else {
    lastWaterAnim.set(rig, { timeSec, foamOpacityScale });
  }

  const pos = rig.waterMesh.geometry.attributes.position as THREE.BufferAttribute;
  rig.updateWaves(timeSec, rig.waterAnimatedIndices, rig.waterBaseY, pos.array as Float32Array);
  pos.needsUpdate = true;

  if (rig.waterTexture) {
    rig.waterTexture.offset.set(
      (timeSec * 0.024) % 1,
      (Math.sin(timeSec * 0.18) * 0.055 + timeSec * 0.014) % 1,
    );
  }
  if (rig.waterBumpTexture) {
    // Gentle counter-drifting capillary ripples for lively specular shimmer
    rig.waterBumpTexture.offset.set(
      (-timeSec * 0.017) % 1,
      (timeSec * 0.021 + Math.cos(timeSec * 0.15) * 0.04) % 1,
    );
  }

  if (rig.waterTimeUniform) {
    rig.waterTimeUniform.value = timeSec;
  }
  if (rig.foamTimeUniform) {
    rig.foamTimeUniform.value = timeSec;
  }
  if (rig.rippleTimeUniform) {
    rig.rippleTimeUniform.value = timeSec;
  }

  const lap = Math.sin(timeSec * 1.55);
  if (rig.foamMesh) {
    rig.foamMesh.position.y = lap * 0.012;
    const foamMat = rig.foamMesh.material as THREE.MeshBasicMaterial;
    foamMat.opacity = (0.5 + (lap * 0.5 + 0.5) * 0.24) * foamOpacityScale;
    if (rig.foamTexture) {
      rig.foamTexture.offset.x = (timeSec * 0.022) % 1;
      rig.foamTexture.offset.y = lap * 0.035;
    }
  }

  if (rig.rippleMesh) {
    const outerLap = Math.sin(timeSec * 1.55 - 1.45);
    rig.rippleMesh.position.y = outerLap * 0.009;
    const rippleMat = rig.rippleMesh.material as THREE.MeshBasicMaterial;
    rippleMat.opacity = (0.26 + (outerLap * 0.5 + 0.5) * 0.22) * foamOpacityScale;
    if (rig.rippleTexture) {
      rig.rippleTexture.offset.x = (-timeSec * 0.016) % 1;
      rig.rippleTexture.offset.y = outerLap * 0.04;
    }
  }

  animateSparkles(rig, timeSec);
}

/** Also used by the lab renderer, where water displacement runs on the GPU. */
export function animateSparkles(rig: TerrainRig, timeSec: number) {
  if (rig.sparkleMesh && rig.sparkleSpecs && rig.sparkleSpecs.length > 0) {
    const arr = rig.sparkleMesh.instanceMatrix.array as Float32Array;
    const specs = rig.sparkleSpecs;
    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i]!;
      const waveY = sampleWaveY(sp.x, sp.z, timeSec);
      const g = 0.5 + 0.5 * Math.sin(timeSec * sp.speed + sp.phase);
      const g2 = g * g;
      const scale = sp.baseScale * (0.06 + g2 * g2 * 1.15);
      const ry = sp.rotY + timeSec * 0.15;
      const c = Math.cos(ry) * scale;
      const s = Math.sin(ry) * scale;
      const o = i * 16;
      arr[o] = c;
      arr[o + 1] = 0;
      arr[o + 2] = -s;
      arr[o + 3] = 0;
      arr[o + 4] = 0;
      arr[o + 5] = scale;
      arr[o + 6] = 0;
      arr[o + 7] = 0;
      arr[o + 8] = s;
      arr[o + 9] = 0;
      arr[o + 10] = c;
      arr[o + 11] = 0;
      arr[o + 12] = sp.x + Math.sin(timeSec * 0.5 + sp.phase) * 0.08;
      arr[o + 13] = WATER_LEVEL + 0.042 + waveY;
      arr[o + 14] = sp.z + Math.cos(timeSec * 0.42 + sp.phase) * 0.08;
      arr[o + 15] = 1;
    }
    rig.sparkleMesh.instanceMatrix.needsUpdate = true;
  }
}

export function disposeTerrainRig(rig: TerrainRig): void {
  const disposedTex = new Set<THREE.Texture>();
  const disposeTex = (tex?: THREE.Texture | null): void => {
    if (tex && !disposedTex.has(tex)) {
      disposedTex.add(tex);
      tex.dispose();
    }
  };

  disposeTex(rig.terrainBumpTexture);
  disposeTex(rig.groundWear);
  disposeTex(rig.waterTexture);
  disposeTex(rig.waterBumpTexture);
  disposeTex(rig.foamTexture);
  disposeTex(rig.rippleTexture);
  disposeTex(rig.sparkleTexture);

  rig.group.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) obj.dispose();
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        const std = m as THREE.MeshStandardMaterial;
        disposeTex(std.map);
        disposeTex(std.bumpMap);
        disposeTex(std.roughnessMap);
        m.dispose();
      }
    }
  });
}
