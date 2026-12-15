import * as THREE from "three";
import type { GameState } from "../engine/types.ts";
import { SpatialIndexChunks, type SpatialIndexChunk } from "./threeBatch.ts";
import { createSparkleTexture } from "./threeTextures.ts";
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

export function sculptedSurfaceY(rawH: number): number {
  return rawH > 0.36 ? LAND_ELEVATION + Math.max(0, rawH - LAND_ELEVATION) * 0.45 : rawH;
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
  waterMesh: THREE.Mesh;
  waterBaseY: Float32Array;
  waterAnimatedIndices: Uint32Array;
  waterAnimX?: Float32Array;
  waterAnimZ?: Float32Array;
  waterAnimAmp?: Float32Array;
  waterTexture?: THREE.Texture | null;
  waterBumpTexture?: THREE.Texture | null;
  foamMesh?: THREE.Mesh;
  foamTexture?: THREE.Texture | null;
  rippleMesh?: THREE.Mesh;
  rippleTexture?: THREE.Texture | null;
  sparkleMesh?: THREE.InstancedMesh;
  sparkleSpecs?: SparkleSpec[];
  sparkleTexture?: THREE.Texture | null;
  sampleHeight: (gx: number, gy: number) => number;
}

const SPARKLE_DUMMY = new THREE.Object3D();

interface ShoreRibbonOptions {
  iso: number;
  landInset: number;
  seaExtentMin: number;
  seaExtentMax: number;
  yShore: number;
  ySea: number;
  uvScale: number;
  baseColor: number;
  opacity: number;
  renderOrder: number;
  seedOffset: number;
  texture: THREE.Texture | null;
}

/**
 * Extracts a smooth, single-draw-call coastal surf/ripple contour ribbon along a target
 * elevation isoline using marching squares with an exact tile-bounds early reject so
 * large 128x128 and 160x160 maps build quickly while preserving crisp shoreline curves.
 */
function buildShoreContourMesh(
  mw: number,
  mh: number,
  seed: number,
  hGrid: Float32Array,
  sampleHeight: (gx: number, gy: number) => number,
  opts: ShoreRibbonOptions,
): { mesh: THREE.Mesh; texture: THREE.Texture | null } | null {
  const step = 0.5;
  const iso = opts.iso;
  const cols = Math.floor((mw - 1) / step);
  const rows = Math.floor((mh - 1) / step);
  const stride = cols + 1;

  // Exact early-reject mask: organic noise is bounded by +/-0.07, so a tile whose 4 corners
  // are all strictly below iso-0.09 or strictly above iso+0.09 cannot cross the isoline.
  const tileActive = new Uint8Array((mw - 1) * (mh - 1));
  let anyActive = false;
  for (let ty = 0; ty < mh - 1; ty++) {
    const r0 = ty * mw;
    const r1 = (ty + 1) * mw;
    for (let tx = 0; tx < mw - 1; tx++) {
      const h00 = hGrid[r0 + tx] ?? -0.9;
      const h10 = hGrid[r0 + tx + 1] ?? -0.9;
      const h01 = hGrid[r1 + tx] ?? -0.9;
      const h11 = hGrid[r1 + tx + 1] ?? -0.9;
      const lo = Math.min(h00, h10, h01, h11);
      const hi = Math.max(h00, h10, h01, h11);
      if (lo <= iso + 0.09 && hi >= iso - 0.09) {
        tileActive[ty * (mw - 1) + tx] = 1;
        anyActive = true;
      }
    }
  }
  if (!anyActive) return null;

  // Lazily sample only grid corners touched by active coastal tiles
  const samples = new Float32Array((cols + 1) * (rows + 1));
  samples.fill(Number.NaN);
  const getSample = (c: number, r: number): number => {
    const idx = r * stride + c;
    let v = samples[idx]!;
    if (Number.isNaN(v)) {
      v = sampleHeight(c * step, r * step);
      samples[idx] = v;
    }
    return v;
  };

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  let vertCount = 0;
  let uAccum = 0;

  const interpEdge = (
    x0: number,
    z0: number,
    h0: number,
    x1: number,
    z1: number,
    h1: number,
  ): [number, number] => {
    const denom = h1 - h0;
    const t = Math.abs(denom) > 1e-5 ? Math.max(0, Math.min(1, (iso - h0) / denom)) : 0.5;
    return [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t];
  };

  const addFoamQuad = (ax: number, az: number, bx: number, bz: number): void => {
    const segLen = Math.hypot(bx - ax, bz - az);
    if (segLen < 0.04) return;

    const mx = (ax + bx) * 0.5;
    const mz = (az + bz) * 0.5;
    const eps = 0.25;
    const gx = sampleHeight(mx + eps, mz) - sampleHeight(mx - eps, mz);
    const gz = sampleHeight(mx, mz + eps) - sampleHeight(mx, mz - eps);
    let nx = -gx;
    let nz = -gz;
    const nLen = Math.hypot(nx, nz);
    if (nLen < 1e-4) {
      nx = -(bz - az) / segLen;
      nz = (bx - ax) / segLen;
    } else {
      nx /= nLen;
      nz /= nLen;
    }

    // Vary foam width and froth intensity naturally along coves vs exposed headlands
    const surfNoise = smoothNoise2D(mx * 0.28, mz * 0.28, seed + opts.seedOffset);
    const seaExtent = opts.seaExtentMin + (opts.seaExtentMax - opts.seaExtentMin) * surfNoise;
    const shoreLuma = 0.86 + surfNoise * 0.14;
    const seaLuma = 0.76 + surfNoise * 0.18;

    const u0 = uAccum;
    const u1 = uAccum + segLen * opts.uvScale;
    uAccum = u1;

    positions.push(
      ax + nx * opts.landInset,
      opts.yShore,
      az + nz * opts.landInset,
      bx + nx * opts.landInset,
      opts.yShore,
      bz + nz * opts.landInset,
      ax + nx * seaExtent,
      opts.ySea,
      az + nz * seaExtent,
      bx + nx * seaExtent,
      opts.ySea,
      bz + nz * seaExtent,
    );
    uvs.push(u0, 0, u1, 0, u0, 1, u1, 1);
    colors.push(
      shoreLuma,
      shoreLuma,
      shoreLuma,
      shoreLuma,
      shoreLuma,
      shoreLuma,
      seaLuma * 0.94,
      seaLuma,
      seaLuma,
      seaLuma * 0.94,
      seaLuma,
      seaLuma,
    );

    const base = vertCount;
    indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    vertCount += 4;
  };

  // Edge indices: 0=top(NW-NE), 1=right(NE-SE), 2=bottom(SW-SE), 3=left(NW-SW)
  const cases: Record<number, Array<[number, number]>> = {
    1: [[3, 2]],
    2: [[2, 1]],
    3: [[3, 1]],
    4: [[0, 1]],
    5: [
      [3, 0],
      [2, 1],
    ],
    6: [[0, 2]],
    7: [[3, 0]],
    8: [[0, 3]],
    9: [[0, 2]],
    10: [
      [0, 1],
      [3, 2],
    ],
    11: [[0, 1]],
    12: [[1, 3]],
    13: [[1, 2]],
    14: [[2, 3]],
  };

  for (let r = 0; r < rows; r++) {
    const z0 = r * step;
    const z1 = z0 + step;
    const ty = Math.min(mh - 2, Math.floor(z0));
    const tileRowOff = ty * (mw - 1);
    for (let c = 0; c < cols; c++) {
      const x0 = c * step;
      const tx = Math.min(mw - 2, Math.floor(x0));
      if (!tileActive[tileRowOff + tx]) continue;

      const x1 = x0 + step;
      const hNW = getSample(c, r);
      const hNE = getSample(c + 1, r);
      const hSE = getSample(c + 1, r + 1);
      const hSW = getSample(c, r + 1);

      let mask = 0;
      if (hSW > iso) mask |= 1;
      if (hSE > iso) mask |= 2;
      if (hNE > iso) mask |= 4;
      if (hNW > iso) mask |= 8;
      if (mask === 0 || mask === 15) continue;

      const segs = cases[mask];
      if (!segs) continue;

      const edgePt = (e: number): [number, number] => {
        switch (e) {
          case 0:
            return interpEdge(x0, z0, hNW, x1, z0, hNE);
          case 1:
            return interpEdge(x1, z0, hNE, x1, z1, hSE);
          case 2:
            return interpEdge(x0, z1, hSW, x1, z1, hSE);
          default:
            return interpEdge(x0, z0, hNW, x0, z1, hSW);
        }
      };

      for (const [eA, eB] of segs) {
        const pA = edgePt(eA);
        const pB = edgePt(eB);
        addFoamQuad(pA[0], pA[1], pB[0], pB[1]);
      }
    }
  }

  if (vertCount === 0) return null;

  const foamGeo = new THREE.BufferGeometry();
  foamGeo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  foamGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  foamGeo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  foamGeo.setIndex(indices);
  foamGeo.computeVertexNormals();

  const foamMat = new THREE.MeshBasicMaterial({
    map: opts.texture,
    color: opts.baseColor,
    vertexColors: true,
    transparent: true,
    opacity: opts.opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(foamGeo, foamMat);
  mesh.renderOrder = opts.renderOrder;
  return { mesh, texture: opts.texture };
}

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
    const baseScale = 0.52 + hash2D(i + 37, 43, seed + 503) * 0.72;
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
  mesh.renderOrder = -2;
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

/**
 * Builds a continuous, smoothly sculpted 3D island mesh with varied painterly meadows,
 * mossy woodland floors, weathered rocky bluffs, naturally graduated wet-and-dry beaches,
 * turquoise coastal reef shallows, seamless circular horizon ocean, dual-layer tide foam
 * and coastal ripples, and shimmering sunlit water sparkles.
 */
export function buildThreeTerrain(state: GameState): TerrainRig {
  const mw = state.mapWidth;
  const mh = state.mapHeight;
  const seed = state.seed;
  const centerX = mw / 2 - 0.5;
  const centerZ = mh / 2 - 0.5;
  const mapSpan = Math.max(mw, mh);

  const hGrid = new Float32Array(mw * mh);
  const forestGrid = new Float32Array(mw * mh);
  const sandGrid = new Float32Array(mw * mh);
  for (let i = 0; i < state.tiles.length; i++) {
    const t = state.tiles[i]!;
    hGrid[i] = terrainHeight(t.terrain);
    forestGrid[i] = t.terrain === "forest" ? 1 : 0;
    sandGrid[i] = t.terrain === "sand" ? 1 : 0;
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
    const r0 = y0 * mw;
    const r1 = y1 * mw;
    const v00 = grid[r0 + x0] ?? -0.9;
    const v10 = grid[r0 + x1] ?? -0.9;
    const v01 = grid[r1 + x0] ?? -0.9;
    const v11 = grid[r1 + x1] ?? -0.9;
    return v00 + (v10 - v00) * sx + (v01 - v00) * sy + (v00 - v10 - v01 + v11) * sx * sy;
  };

  const sampleHeight = (gx: number, gy: number): number => {
    const base = sampleGrid(hGrid, gx, gy);
    const organic = (smoothNoise2D(gx * 0.45, gy * 0.45, seed + 7) - 0.5) * 0.14;
    return base + organic;
  };

  const group = new THREE.Group();

  // Sunlit sky dome & subtle nocturnal stars matching horizon fog seamlessly
  const sky = buildSkyDome(centerX, centerZ);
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
  seabedMesh.renderOrder = -1;
  group.add(seabedMesh);

  // Adaptive terrain subdivision keeps crisp coastal detail on 48-96 maps while bounding
  // triangles tightly on large 128x128 and 160x160 islands.
  const segX = Math.min(mw * 3, MAX_TERRAIN_SEGS);
  const segZ = Math.min(mh * 3, MAX_TERRAIN_SEGS);
  const geo = new THREE.PlaneGeometry(mw, mh, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate(centerX, 0, centerZ);

  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const vertCount = posAttr.count;
  const rawHeights = new Float32Array(vertCount);
  const colors = new Float32Array(vertCount * 3);

  // Scratch colors for allocation-free multi-biome blending (all authored in sRGB)
  const c = new THREE.Color();
  const cA = new THREE.Color();
  const cB = new THREE.Color();
  const cDeepSeabed = new THREE.Color(DEEP_SEABED_HEX);
  const cReefDark = new THREE.Color().setRGB(0.11, 0.37, 0.41, THREE.SRGBColorSpace);
  const cShoalAqua = new THREE.Color().setRGB(0.29, 0.66, 0.65, THREE.SRGBColorSpace);
  const cSubmergedSand = new THREE.Color().setRGB(0.68, 0.62, 0.43, THREE.SRGBColorSpace);
  const cWetSand = new THREE.Color().setRGB(0.71, 0.61, 0.41, THREE.SRGBColorSpace);
  const cMidSand = new THREE.Color().setRGB(0.87, 0.78, 0.56, THREE.SRGBColorSpace);
  const cDryDune = new THREE.Color().setRGB(0.93, 0.86, 0.67, THREE.SRGBColorSpace);
  const cBluffRock = new THREE.Color().setRGB(0.55, 0.51, 0.43, THREE.SRGBColorSpace);
  const cBluffLight = new THREE.Color().setRGB(0.67, 0.62, 0.51, THREE.SRGBColorSpace);
  const cDuneGrass = new THREE.Color().setRGB(0.62, 0.67, 0.4, THREE.SRGBColorSpace);
  const cMeadowBase = new THREE.Color().setRGB(0.45, 0.64, 0.27, THREE.SRGBColorSpace);
  const cMeadowLush = new THREE.Color().setRGB(0.34, 0.55, 0.23, THREE.SRGBColorSpace);
  const cMeadowGolden = new THREE.Color().setRGB(0.61, 0.72, 0.32, THREE.SRGBColorSpace);
  const cMeadowSage = new THREE.Color().setRGB(0.38, 0.58, 0.33, THREE.SRGBColorSpace);
  const cForestEdge = new THREE.Color().setRGB(0.3, 0.48, 0.21, THREE.SRGBColorSpace);
  const cForestLoam = new THREE.Color().setRGB(0.35, 0.36, 0.2, THREE.SRGBColorSpace);

  const colsVerts = segX + 1;
  const rowsVerts = segZ + 1;
  const stepX = mw / segX;
  const stepZ = mh / segZ;

  // Pass 1: Evaluate heights (fast-skipping deep ocean vertices below seabed disc)
  for (let i = 0; i < vertCount; i++) {
    const gx = posAttr.getX(i);
    const gy = posAttr.getZ(i);
    const base = sampleGrid(hGrid, gx, gy);
    if (base <= -0.83) {
      rawHeights[i] = -0.9;
      posAttr.setY(i, -1.16);
      continue;
    }
    const organic = (smoothNoise2D(gx * 0.45, gy * 0.45, seed + 7) - 0.5) * 0.14;
    const h = base + organic;
    rawHeights[i] = h;

    const sculptedY = sculptedSurfaceY(h);
    if (h < -0.52) {
      const deepT = smoothstep(-0.52, -0.74, h);
      posAttr.setY(i, sculptedY * (1 - deepT) + -1.16 * deepT);
    } else {
      posAttr.setY(i, sculptedY);
    }
  }

  // Pass 2: Smooth slope-aware painterly biome coloring (zero harsh elevation steps)
  for (let r = 0; r < rowsVerts; r++) {
    const rPrev = Math.max(0, r - 1);
    const rNext = Math.min(rowsVerts - 1, r + 1);
    const rowOff = r * colsVerts;
    for (let col = 0; col < colsVerts; col++) {
      const i = rowOff + col;
      const h = rawHeights[i]!;
      if (h <= -0.78) {
        colors[i * 3] = cDeepSeabed.r;
        colors[i * 3 + 1] = cDeepSeabed.g;
        colors[i * 3 + 2] = cDeepSeabed.b;
        continue;
      }

      const gx = posAttr.getX(i);
      const gy = posAttr.getZ(i);

      // Finite-difference local coastal slope from cached heights
      const cPrev = Math.max(0, col - 1);
      const cNext = Math.min(colsVerts - 1, col + 1);
      const dhdx = (rawHeights[rowOff + cNext]! - rawHeights[rowOff + cPrev]!) / (Math.max(1, cNext - cPrev) * stepX);
      const dhdz =
        (rawHeights[rNext * colsVerts + col]! - rawHeights[rPrev * colsVerts + col]!) /
        (Math.max(1, rNext - rPrev) * stepZ);
      const slope = Math.hypot(dhdx, dhdz);

      const macro = smoothNoise2D(gx * 0.16, gy * 0.16, seed + 79);
      const brush = smoothNoise2D(gx * 0.58, gy * 0.58, seed + 31);
      const fine = smoothNoise2D(gx * 1.85, gy * 1.85, seed + 131);

      // Domain-warped organic elevation so shoreline & bluff edges curve like painted watercolor
      const hWarp = h + (macro - 0.5) * 0.045 + (brush - 0.5) * 0.025;

      // 1. Underwater seabed, kelp/reef shelf & sunlit sandy shallows
      const reefMottle = smoothNoise2D(gx * 0.34, gy * 0.34, seed + 191);
      cA.copy(cReefDark).lerp(cShoalAqua, smoothstep(0.24, 0.78, reefMottle * 0.72 + brush * 0.28));
      const shelfT = smoothstep(-0.62, -0.2, hWarp);
      c.copy(cDeepSeabed).lerp(cA, shelfT);
      const shoalSandT = smoothstep(-0.18, 0.02, hWarp);
      c.lerp(cSubmergedSand, shoalSandT * 0.75);

      // 2. Naturally graduated beach: wet tide-line sand -> golden mid beach -> dry sunlit dunes
      const wetT = smoothstep(-0.02, 0.07, hWarp);
      if (wetT > 0) {
        const dryT = smoothstep(0.08, 0.22, hWarp);
        const crestT = smoothstep(0.2, 0.33, hWarp);
        cB.copy(cWetSand).lerp(cMidSand, dryT).lerp(cDryDune, crestT * (0.62 + brush * 0.38));
        // Subtle warm ochre/shell variation in beach sand
        const sandLift = (fine - 0.5) * 0.045 + (macro - 0.5) * 0.03;
        cB.offsetHSL(sandLift * 0.1, sandLift * 0.2, sandLift);
        c.lerp(cB, wetT);
      }

      // 3. Coastal transition & varied organic meadows
      const landT = smoothstep(0.25, 0.45, hWarp);
      if (landT > 0) {
        const forest = sampleGrid(forestGrid, gx, gy);
        const sandNear = sampleGrid(sandGrid, gx, gy);

        // Four harmonious painterly meadow sub-biomes blended smoothly across the island
        const cloverPatch = smoothNoise2D(gx * 0.11 + macro * 0.4, gy * 0.11 - macro * 0.4, seed + 263);
        const heathPatch = smoothNoise2D(gx * 0.21, gy * 0.21, seed + 317);

        cB.copy(cMeadowBase)
          .lerp(cMeadowLush, smoothstep(0.46, 0.82, cloverPatch))
          .lerp(cMeadowGolden, smoothstep(0.52, 0.86, macro * 0.65 + brush * 0.35) * (1 - forest * 0.75))
          .lerp(cMeadowSage, smoothstep(0.56, 0.88, heathPatch) * 0.62);

        // Pale sun-washed marram dune-grass transition along sandy fringes
        const duneEdge = smoothstep(0.18, 0.62, sandNear) * (1 - smoothstep(0.42, 0.54, hWarp));
        if (duneEdge > 0.01) {
          cB.lerp(cDuneGrass, duneEdge * 0.78);
        }

        // Rich mossy-fern & pine-needle loam woodland floor under forests
        if (forest > 0.01) {
          const edgeBlend = smoothstep(0.04, 0.48, forest);
          const deepBlend = smoothstep(0.45, 0.92, forest);
          const loamDab = smoothstep(0.32, 0.76, brush * 0.6 + fine * 0.4);
          cA.copy(cForestEdge).lerp(cForestLoam, deepBlend * (0.35 + loamDab * 0.5));
          cB.lerp(cA, edgeBlend * 0.9);
        }

        // Subtle sunlit brushwork & micro-relief lift on meadow swells
        const meadowVar = (brush - 0.5) * 0.07 + (fine - 0.5) * 0.035;
        cB.offsetHSL(meadowVar * 0.12, meadowVar * 0.18, meadowVar * 0.42);
        c.lerp(cB, landT);
      }

      // 4. Weathered coastal rock / mossy stone bluffs on steeper shore transitions
      if (h > 0.06 && h < 0.5 && slope > 0.24) {
        const bluffMask =
          smoothstep(0.24, 0.56, slope) *
          smoothstep(0.06, 0.2, h) *
          (1 - smoothstep(0.4, 0.51, h));
        if (bluffMask > 0.01) {
          cA.copy(cBluffRock).lerp(cBluffLight, brush * 0.65 + fine * 0.35);
          // Slight mossy patina toward upper bluff edge
          if (h > 0.34) {
            cA.lerp(cDuneGrass, smoothstep(0.34, 0.48, h) * 0.32);
          }
          c.lerp(cA, bluffMask * 0.84);
        }
      }

      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
  }

  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  // Cull deep-seabed quads tucked entirely beneath seabedMesh (saves ~35% terrain tris on large maps)
  // and bucket surviving quads into 12x12 world chunks with tight Box3 bounds for frustum compaction.
  const CHUNK_TILES = 12;
  const chunkCols = Math.max(1, Math.ceil(mw / CHUNK_TILES));
  const chunkRows = Math.max(1, Math.ceil(mh / CHUNK_TILES));
  const chunkBuckets: number[][] = Array.from({ length: chunkCols * chunkRows }, () => []);
  const chunkMinX = new Float32Array(chunkCols * chunkRows).fill(Infinity);
  const chunkMaxX = new Float32Array(chunkCols * chunkRows).fill(-Infinity);
  const chunkMinY = new Float32Array(chunkCols * chunkRows).fill(Infinity);
  const chunkMaxY = new Float32Array(chunkCols * chunkRows).fill(-Infinity);
  const chunkMinZ = new Float32Array(chunkCols * chunkRows).fill(Infinity);
  const chunkMaxZ = new Float32Array(chunkCols * chunkRows).fill(-Infinity);

  let keptTotal = 0;
  for (let r = 0; r < segZ; r++) {
    const r0 = r * colsVerts;
    const r1 = (r + 1) * colsVerts;
    for (let col = 0; col < segX; col++) {
      const a = r0 + col;
      const b = r1 + col;
      const cIdx = r1 + col + 1;
      const d = r0 + col + 1;
      if (
        rawHeights[a]! <= -0.76 &&
        rawHeights[b]! <= -0.76 &&
        rawHeights[cIdx]! <= -0.76 &&
        rawHeights[d]! <= -0.76
      ) {
        continue;
      }
      const qx = (posAttr.getX(a) + posAttr.getX(cIdx)) * 0.5;
      const qz = (posAttr.getZ(a) + posAttr.getZ(cIdx)) * 0.5;
      const cx = Math.max(0, Math.min(chunkCols - 1, Math.floor(qx / CHUNK_TILES)));
      const cz = Math.max(0, Math.min(chunkRows - 1, Math.floor(qz / CHUNK_TILES)));
      const bi = cz * chunkCols + cx;
      chunkBuckets[bi]!.push(a, b, d, b, cIdx, d);
      keptTotal += 6;

      for (const vi of [a, b, cIdx, d]) {
        const vx = posAttr.getX(vi);
        const vy = posAttr.getY(vi);
        const vz = posAttr.getZ(vi);
        if (vx < chunkMinX[bi]!) chunkMinX[bi] = vx;
        if (vx > chunkMaxX[bi]!) chunkMaxX[bi] = vx;
        if (vy < chunkMinY[bi]!) chunkMinY[bi] = vy;
        if (vy > chunkMaxY[bi]!) chunkMaxY[bi] = vy;
        if (vz < chunkMinZ[bi]!) chunkMinZ[bi] = vz;
        if (vz > chunkMaxZ[bi]!) chunkMaxZ[bi] = vz;
      }
    }
  }

  const useUint32 = vertCount > 65535;
  const fullIndices = useUint32 ? new Uint32Array(keptTotal) : new Uint16Array(keptTotal);
  const gpuIndices = useUint32 ? new Uint32Array(keptTotal) : new Uint16Array(keptTotal);
  const terrainChunkList: SpatialIndexChunk[] = [];
  let writeIdx = 0;
  for (let bi = 0; bi < chunkBuckets.length; bi++) {
    const arr = chunkBuckets[bi]!;
    if (arr.length === 0) continue;
    const start = writeIdx;
    for (let k = 0; k < arr.length; k++) {
      fullIndices[writeIdx++] = arr[k]!;
    }
    terrainChunkList.push({
      box: new THREE.Box3(
        new THREE.Vector3(chunkMinX[bi]!, chunkMinY[bi]!, chunkMinZ[bi]!),
        new THREE.Vector3(chunkMaxX[bi]!, chunkMaxY[bi]!, chunkMaxZ[bi]!),
      ),
      start,
      count: arr.length,
    });
  }
  gpuIndices.set(fullIndices);
  geo.setIndex(new THREE.BufferAttribute(gpuIndices, 1));

  const terrainMap = createPainterlyTerrainMap(seed);
  terrainMap.repeat.set(mw / 11, mh / 11);
  const terrainBumpTexture = createTerrainBumpMap(seed);
  terrainBumpTexture.repeat.set(mw / 8, mh / 8);

  const terrainMat = new THREE.MeshStandardMaterial({
    map: terrainMap,
    bumpMap: terrainBumpTexture,
    bumpScale: 0.042,
    vertexColors: true,
    roughness: 0.93,
    metalness: 0.0,
  });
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

    const currentVar = (smoothNoise2D(gx * 0.11, gz * 0.11, seed + 53) - 0.5) * 0.08;
    const reefPatch = smoothNoise2D(gx * 0.26, gz * 0.26, seed + 173);

    // Rich coastal bathymetry: luminous surf aqua -> reef-mottled turquoise shallows -> mid teal-blue -> deep sea
    if (h > -0.26) {
      const k = smoothstep(-0.26, 0.04, h);
      cA.copy(shallowCol).lerp(reefCol, smoothstep(0.32, 0.76, reefPatch) * 0.55);
      c.copy(midCol).lerp(cA, smoothstep(-0.26, -0.06, h)).lerp(surfEdgeCol, k * 0.68);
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

  const animCount = finalAnim.length;
  const waterAnimatedIndices = new Uint32Array(animCount);
  const waterAnimX = new Float32Array(animCount);
  const waterAnimZ = new Float32Array(animCount);
  const waterAnimAmp = new Float32Array(animCount);
  for (let i = 0; i < animCount; i++) {
    const item = finalAnim[i]!;
    waterAnimatedIndices[i] = item.idx;
    waterAnimX[i] = item.x;
    waterAnimZ[i] = item.z;
    waterAnimAmp[i] = item.amp;
  }

  waterGeo.setAttribute("color", new THREE.BufferAttribute(wColors, 3));
  waterGeo.computeVertexNormals();

  const waterTexture = createPainterlyWaterMap(seed);
  const waterBumpTexture = createWaterRippleBumpMap(seed);
  waterBumpTexture.repeat.set(1.35, 1.35);

  const waterMat = new THREE.MeshStandardMaterial({
    map: waterTexture,
    bumpMap: waterBumpTexture,
    bumpScale: 0.052,
    vertexColors: true,
    roughness: 0.28,
    metalness: 0.16,
    transparent: true,
    opacity: 0.83,
  });
  // Resolve the small crests up close. At chart scale their repeating highlights
  // form bands, so fade to the texture's mean over the painted depth colors.
  waterMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", `
      vec3 calmWater = diffuseColor.rgb * vec3(0.69, 0.81, 0.89);
      #include <map_fragment>
      diffuseColor.rgb = mix(diffuseColor.rgb, calmWater, smoothstep(36.0, 115.0, vViewPosition.z));
    `);
  };
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.receiveShadow = true;
  waterMesh.renderOrder = 1;
  group.add(waterMesh);

  // Dual-layer coastal surf: lacy breaking tide-line foam + out-of-phase receding coastal ripples
  const foamTex = createLacyFoamTexture(seed);
  const foam = buildShoreContourMesh(mw, mh, seed, hGrid, sampleHeight, {
    iso: 0.028,
    landInset: -0.15,
    seaExtentMin: 0.56,
    seaExtentMax: 0.86,
    yShore: WATER_LEVEL + 0.064,
    ySea: WATER_LEVEL + 0.05,
    uvScale: 0.4,
    baseColor: 0xf4fbff,
    opacity: 0.66,
    renderOrder: 2,
    seedOffset: 521,
    texture: foamTex,
  });
  if (foam) {
    group.add(foam.mesh);
  } else {
    foamTex.dispose();
  }

  const rippleTex = createCoastalRippleTexture(seed);
  const ripple = buildShoreContourMesh(mw, mh, seed, hGrid, sampleHeight, {
    iso: -0.105,
    landInset: -0.14,
    seaExtentMin: 0.72,
    seaExtentMax: 1.08,
    yShore: WATER_LEVEL + 0.048,
    ySea: WATER_LEVEL + 0.036,
    uvScale: 0.32,
    baseColor: 0xe2f6fc,
    opacity: 0.42,
    renderOrder: 2,
    seedOffset: 563,
    texture: rippleTex,
  });
  if (ripple) {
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
    waterMesh,
    waterBaseY,
    waterAnimatedIndices,
    waterAnimX,
    waterAnimZ,
    waterAnimAmp,
    waterTexture,
    waterBumpTexture,
    foamMesh: foam?.mesh,
    foamTexture: foam?.texture,
    rippleMesh: ripple?.mesh,
    rippleTexture: ripple?.texture,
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
  const posArr = pos.array as Float32Array;
  const indices = rig.waterAnimatedIndices;
  const animX = rig.waterAnimX;
  const animZ = rig.waterAnimZ;
  const animAmp = rig.waterAnimAmp;
  const baseY = rig.waterBaseY;

  const t1 = timeSec * 1.35;
  const t2 = timeSec * 1.05;
  const t3 = timeSec * 0.85;

  if (animX && animZ && animAmp) {
    for (let idx = 0; idx < indices.length; idx++) {
      const i = indices[idx]!;
      const x = animX[idx]!;
      const z = animZ[idx]!;
      const wave =
        Math.sin(x * 0.44 + t1) * 0.032 +
        Math.cos(z * 0.36 + t2) * 0.024 +
        Math.sin((x + z) * 0.28 - t3) * 0.014;
      posArr[i * 3 + 1] = (baseY[i] ?? 0) + wave * animAmp[idx]!;
    }
  } else {
    for (let idx = 0; idx < indices.length; idx++) {
      const i = indices[idx]!;
      const x = posArr[i * 3]!;
      const z = posArr[i * 3 + 2]!;
      const wave =
        Math.sin(x * 0.44 + t1) * 0.032 +
        Math.cos(z * 0.36 + t2) * 0.024 +
        Math.sin((x + z) * 0.28 - t3) * 0.014;
      posArr[i * 3 + 1] = (baseY[i] ?? 0) + wave;
    }
  }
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

  const lap = Math.sin(timeSec * 1.55);
  if (rig.foamMesh) {
    rig.foamMesh.position.y = lap * 0.012;
    const foamMat = rig.foamMesh.material as THREE.MeshBasicMaterial;
    foamMat.opacity = (0.5 + (lap * 0.5 + 0.5) * 0.24) * foamOpacityScale;
    if (rig.foamTexture) {
      rig.foamTexture.offset.x = (timeSec * 0.048) % 1;
      rig.foamTexture.offset.y = lap * 0.065;
    }
  }

  if (rig.rippleMesh) {
    const outerLap = Math.sin(timeSec * 1.55 - 1.45);
    rig.rippleMesh.position.y = outerLap * 0.009;
    const rippleMat = rig.rippleMesh.material as THREE.MeshBasicMaterial;
    rippleMat.opacity = (0.26 + (outerLap * 0.5 + 0.5) * 0.22) * foamOpacityScale;
    if (rig.rippleTexture) {
      rig.rippleTexture.offset.x = (-timeSec * 0.032) % 1;
      rig.rippleTexture.offset.y = outerLap * 0.075;
    }
  }

  if (rig.sparkleMesh && rig.sparkleSpecs && rig.sparkleSpecs.length > 0) {
    const arr = rig.sparkleMesh.instanceMatrix.array as Float32Array;
    const specs = rig.sparkleSpecs;
    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i]!;
      const waveY =
        Math.sin(sp.x * 0.44 + t1) * 0.03 +
        Math.cos(sp.z * 0.36 + t2) * 0.02;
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
