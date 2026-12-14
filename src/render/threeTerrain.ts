import * as THREE from "three";
import type { GameState } from "../engine/types.ts";
import {
  createSeafoamTexture,
  createSparkleTexture,
  createWaterDetailTexture,
} from "./threeTextures.ts";

/** Ground elevation height of flat buildable island meadow in 3D world units (1 tile = 1 unit). */
export const LAND_ELEVATION = 0.52;

export function sculptedSurfaceY(rawH: number): number {
  return rawH > 0.36 ? LAND_ELEVATION + Math.max(0, rawH - LAND_ELEVATION) * 0.45 : rawH;
}

export const WATER_LEVEL = 0.0;
export const HORIZON_FOG_COLOR = 0x9acbe2;
export const OCEAN_OUTER_RADIUS = 320;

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
  group: THREE.Group;
  skyMesh?: THREE.Mesh;
  skyDirs?: Float32Array;
  starsMesh?: THREE.Points;
  waterMesh: THREE.Mesh;
  waterBaseY: Float32Array;
  waterAnimatedIndices: Uint32Array;
  waterTexture?: THREE.Texture | null;
  foamMesh?: THREE.Mesh;
  foamTexture?: THREE.Texture | null;
  sparkleMesh?: THREE.InstancedMesh;
  sparkleSpecs?: SparkleSpec[];
  sparkleTexture?: THREE.Texture | null;
  sampleHeight: (gx: number, gy: number) => number;
}

const SPARKLE_DUMMY = new THREE.Object3D();

/**
 * Extracts a smooth, single-draw-call shoreline seafoam ribbon along the water-meets-sand
 * contour using marching squares on the continuous heightfield.
 */
function buildShoreFoamMesh(
  mw: number,
  mh: number,
  sampleHeight: (gx: number, gy: number) => number,
): { mesh: THREE.Mesh; texture: THREE.Texture | null } | null {
  const step = 0.5;
  const iso = 0.025;
  const cols = Math.floor((mw - 1) / step);
  const rows = Math.floor((mh - 1) / step);

  // Pre-sample heightfield grid for fast marching squares
  const stride = cols + 1;
  const samples = new Float32Array((cols + 1) * (rows + 1));
  for (let r = 0; r <= rows; r++) {
    const z = r * step;
    for (let c = 0; c <= cols; c++) {
      samples[r * stride + c] = sampleHeight(c * step, z);
    }
  }

  const positions: number[] = [];
  const uvs: number[] = [];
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

    // Outward normal pointing toward lower elevation (seaward)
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

    const landInset = -0.14;
    const seaExtent = 0.66;
    const yShore = WATER_LEVEL + 0.064;
    const ySea = WATER_LEVEL + 0.052;

    const u0 = uAccum;
    const u1 = uAccum + segLen * 0.42;
    uAccum = u1;

    positions.push(
      ax + nx * landInset,
      yShore,
      az + nz * landInset,
      bx + nx * landInset,
      yShore,
      bz + nz * landInset,
      ax + nx * seaExtent,
      ySea,
      az + nz * seaExtent,
      bx + nx * seaExtent,
      ySea,
      bz + nz * seaExtent,
    );
    uvs.push(u0, 0, u1, 0, u0, 1, u1, 1);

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
    for (let c = 0; c < cols; c++) {
      const x0 = c * step;
      const x1 = x0 + step;

      const hNW = samples[r * stride + c] ?? -0.9;
      const hNE = samples[r * stride + c + 1] ?? -0.9;
      const hSE = samples[(r + 1) * stride + c + 1] ?? -0.9;
      const hSW = samples[(r + 1) * stride + c] ?? -0.9;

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
  foamGeo.setIndex(indices);
  foamGeo.computeVertexNormals();

  const texture = createSeafoamTexture();
  const foamMat = new THREE.MeshBasicMaterial({
    map: texture,
    color: 0xf4fbff,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(foamGeo, foamMat);
  mesh.renderOrder = 2;
  return { mesh, texture };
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
  const maxSparkles = 150;

  for (let i = 0; i < 420 && specs.length < maxSparkles; i++) {
    const rx = hash2D(i * 3 + 11, seed + 17, seed + 101);
    const rz = hash2D(i * 5 + 23, seed + 29, seed + 211);
    // Concentrate sparkles naturally around harbor and coastal bays
    const angle = rx * Math.PI * 2;
    const radius = 10 + Math.sqrt(rz) * (Math.max(mw, mh) * 0.72);
    const x = centerX + Math.cos(angle) * radius;
    const z = centerZ + Math.sin(angle) * radius;

    const inBounds = x >= 0 && x < mw && z >= 0 && z < mh;
    if (inBounds && sampleHeight(x, z) > -0.08) continue;

    const phase = hash2D(i + 7, 13, seed + 307) * Math.PI * 2;
    const speed = 1.15 + hash2D(i + 19, 31, seed + 409) * 1.45;
    const baseScale = 0.55 + hash2D(i + 37, 43, seed + 503) * 0.75;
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
  const skyGeo = new THREE.SphereGeometry(radius, 24, 14);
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
  const count = 150;
  const radius = OCEAN_OUTER_RADIUS + 4;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const az = hash2D(i * 7 + 3, seed + 19, seed + 701) * Math.PI * 2;
    // Bias stars across the low-to-mid sky band visible when pitching near the horizon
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
 * Builds a continuous, smoothly sculpted 3D island mesh with warm sunlit meadows,
 * rocky coastal bluffs, wet-and-dry sandy coves, seamless circular horizon ocean,
 * lacy coastal foam, and shimmering sunlit water sparkles.
 */
export function buildThreeTerrain(state: GameState): TerrainRig {
  const mw = state.mapWidth;
  const mh = state.mapHeight;
  const seed = state.seed;
  const centerX = mw / 2 - 0.5;
  const centerZ = mh / 2 - 0.5;

  const hGrid = new Float32Array(mw * mh);
  const forestGrid = new Float32Array(mw * mh);
  for (let i = 0; i < state.tiles.length; i++) {
    const t = state.tiles[i]!;
    hGrid[i] = terrainHeight(t.terrain);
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
    const v00 = grid[y0 * mw + x0] ?? -0.9;
    const v10 = grid[y0 * mw + x1] ?? -0.9;
    const v01 = grid[y1 * mw + x0] ?? -0.9;
    const v11 = grid[y1 * mw + x1] ?? -0.9;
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
    color: 0x15455d,
    roughness: 1.0,
    metalness: 0.0,
  });
  const seabedMesh = new THREE.Mesh(seabedGeo, seabedMat);
  seabedMesh.renderOrder = -1;
  group.add(seabedMesh);

  // Subdivided terrain plane covering [0..mw] x [0..mh] in XZ
  const segX = mw * 3;
  const segZ = mh * 3;
  const geo = new THREE.PlaneGeometry(mw, mh, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate(centerX, 0, centerZ);

  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const gx = posAttr.getX(i);
    const gy = posAttr.getZ(i);
    const h = sampleHeight(gx, gy);
    const forest = sampleGrid(forestGrid, gx, gy);
    const brush = smoothNoise2D(gx * 0.95, gy * 0.95, seed + 31);
    const macro = smoothNoise2D(gx * 0.24, gy * 0.24, seed + 79);
    const fine = smoothNoise2D(gx * 2.2, gy * 2.2, seed + 131);

    // Keep flat buildable meadows gently level so buildings sit cleanly grounded
    const sculptedY = sculptedSurfaceY(h);
    posAttr.setY(i, sculptedY);

    if (h < -0.25) {
      c.setRGB(0.1, 0.32, 0.44, THREE.SRGBColorSpace); // deep seabed matching seabed disc
    } else if (h < 0.02) {
      c.setRGB(0.26, 0.57, 0.62, THREE.SRGBColorSpace); // sandy turquoise shallows
    } else if (h < 0.13) {
      // Wet shoreline sand darkened by lapping tide
      c.setRGB(
        0.74 + brush * 0.05,
        0.65 + brush * 0.04,
        0.44 + brush * 0.04,
        THREE.SRGBColorSpace,
      );
    } else if (h < 0.3) {
      // Sunlit golden dry sandy beach
      c.setRGB(
        0.88 + brush * 0.05,
        0.79 + brush * 0.05,
        0.55 + brush * 0.04,
        THREE.SRGBColorSpace,
      );
    } else if (h < 0.4) {
      // Warm rocky coastal bluff transition
      c.setRGB(
        0.57 + brush * 0.08,
        0.52 + brush * 0.06,
        0.37 + brush * 0.05,
        THREE.SRGBColorSpace,
      );
    } else {
      // Lush sunlit olive-emerald meadow with painterly warm-clover & forest-shade variation
      const warmth = (macro - 0.5) * 0.09 + (fine - 0.5) * 0.04;
      const r = Math.max(0.25, Math.min(0.75, 0.44 + brush * 0.13 + warmth - forest * 0.11));
      const g = Math.max(0.35, Math.min(0.84, 0.63 + brush * 0.11 + warmth * 0.5 - forest * 0.11));
      const b = Math.max(0.16, Math.min(0.45, 0.24 + brush * 0.06 - warmth * 0.3 - forest * 0.04));
      c.setRGB(r, g, b, THREE.SRGBColorSpace);
    }

    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  // A seamless field of fine strokes breaks up the large flat meadow patches.
  // Keep the modulation subtle on pale sand and allow mipmaps to soften it at a distance.
  const side=256;
  const pixels=new Uint8Array(side*side*4);
  for(let i=0;i<side*side;i++){
    const x=i%side,z=Math.floor(i/side);
    const dab=hash2D(x>>1,z,seed);
    const fleck=hash2D(x,z,seed+7);
    const hue=0.6*dab+0.4*fleck;
    pixels[i*4]=Math.min(255,178+72*hue+24*dab);
    pixels[i*4+1]=Math.min(255,181+86*hue);
    pixels[i*4+2]=Math.min(255,170+96*hue);
    pixels[i*4+3]=255;
  }
  const grain=new THREE.DataTexture(pixels,side,side);
  grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
  grain.repeat.set(mw/9,mh/9);
  grain.generateMipmaps=true;
  grain.minFilter=THREE.LinearMipmapLinearFilter;
  grain.magFilter=THREE.LinearFilter;
  grain.needsUpdate=true;
  const terrainMat = new THREE.MeshStandardMaterial({
    map:grain,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
  });
  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // Seamless radial-projected circular ocean plane (high density near island, circular horizon at R=265)
  const gridSegs = 68;
  const waterGeo = new THREE.PlaneGeometry(2, 2, gridSegs, gridSegs);
  waterGeo.rotateX(-Math.PI / 2);

  const wPos = waterGeo.attributes.position as THREE.BufferAttribute;
  const wUv = waterGeo.attributes.uv as THREE.BufferAttribute;
  const waterBaseY = new Float32Array(wPos.count);
  const wColors = new Float32Array(wPos.count * 3);
  const animatedList: number[] = [];

  const innerLimit = 0.72;
  const halfInner = Math.max(mw, mh) * 0.68;
  const horizonColor = new THREE.Color(HORIZON_FOG_COLOR);
  const shallowCol = new THREE.Color().setRGB(0.25, 0.7, 0.74, THREE.SRGBColorSpace);
  const midCol = new THREE.Color().setRGB(0.14, 0.48, 0.63, THREE.SRGBColorSpace);
  const deepCol = new THREE.Color().setRGB(0.1, 0.36, 0.54, THREE.SRGBColorSpace);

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
    wUv.setXY(i, gx / 16, gz / 16);

    const dist = Math.hypot(ox, oz);
    if (dist <= halfInner * 1.18) {
      animatedList.push(i);
    }

    const inMap = gx >= 0 && gx <= mw - 1 && gz >= 0 && gz <= mh - 1;
    const h = inMap ? sampleGrid(hGrid, gx, gz) : -0.9;
    const currentVar = (smoothNoise2D(gx * 0.12, gz * 0.12, seed + 53) - 0.5) * 0.08;

    if (h > -0.22) {
      const k = Math.max(0, Math.min(1, (h + 0.22) / 0.34));
      c.copy(midCol).lerp(shallowCol, k);
    } else if (h > -0.78) {
      const k = Math.max(0, Math.min(1, (h + 0.78) / 0.56));
      c.copy(deepCol).lerp(midCol, k);
    } else {
      c.copy(deepCol);
    }

    // Gentle sunlit current tint variation
    c.offsetHSL(currentVar * 0.14, currentVar * 0.18, currentVar * 0.22);

    // Smooth atmospheric dissolve into coastal horizon mist far from the island
    if (dist > 85) {
      const fade = Math.max(0, Math.min(1, (dist - 85) / (OCEAN_OUTER_RADIUS - 85)));
      c.lerp(horizonColor, Math.pow(fade, 1.25));
    }

    wColors[i * 3] = c.r;
    wColors[i * 3 + 1] = c.g;
    wColors[i * 3 + 2] = c.b;
  }

  waterGeo.setAttribute("color", new THREE.BufferAttribute(wColors, 3));
  waterGeo.computeVertexNormals();

  const waterTexture = createWaterDetailTexture();
  if (waterTexture) {
    waterTexture.repeat.set(1, 1);
  }
  const waterMat = new THREE.MeshStandardMaterial({
    map: waterTexture,
    vertexColors: true,
    roughness: 0.32,
    metalness: 0.14,
    transparent: true,
    opacity: 0.88,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.receiveShadow = true;
  waterMesh.renderOrder = 1;
  group.add(waterMesh);

  // Lacy animated coastal shoreline foam ribbon
  const foam = buildShoreFoamMesh(mw, mh, sampleHeight);
  if (foam) {
    group.add(foam.mesh);
  }

  // Twinkling sunlit harbor water sparkles (1 draw call)
  const sparkles = buildWaterSparkles(mw, mh, seed, sampleHeight);
  group.add(sparkles.mesh);

  return {
    group,
    skyMesh: sky.mesh,
    skyDirs: sky.dirs,
    starsMesh,
    waterMesh,
    waterBaseY,
    waterAnimatedIndices: Uint32Array.from(animatedList),
    waterTexture,
    foamMesh: foam?.mesh,
    foamTexture: foam?.texture,
    sparkleMesh: sparkles.mesh,
    sparkleSpecs: sparkles.specs,
    sparkleTexture: sparkles.texture,
    sampleHeight,
  };
}

export function animateWater(rig: TerrainRig, timeSec: number, foamOpacityScale = 1): void {
  const pos = rig.waterMesh.geometry.attributes.position as THREE.BufferAttribute;
  const indices = rig.waterAnimatedIndices;
  for (let idx = 0; idx < indices.length; idx++) {
    const i = indices[idx]!;
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const wave =
      Math.sin(x * 0.44 + timeSec * 1.35) * 0.032 +
      Math.cos(z * 0.36 + timeSec * 1.05) * 0.024 +
      Math.sin((x + z) * 0.28 - timeSec * 0.85) * 0.014;
    pos.setY(i, (rig.waterBaseY[i] ?? 0) + wave);
  }
  pos.needsUpdate = true;

  if (rig.waterTexture) {
    rig.waterTexture.offset.set(
      (timeSec * 0.024) % 1,
      (Math.sin(timeSec * 0.18) * 0.06 + timeSec * 0.014) % 1,
    );
  }

  if (rig.foamMesh) {
    const lap = Math.sin(timeSec * 1.55);
    rig.foamMesh.position.y = lap * 0.012;
    const foamMat = rig.foamMesh.material as THREE.MeshBasicMaterial;
    foamMat.opacity = (0.48 + (lap * 0.5 + 0.5) * 0.24) * foamOpacityScale;
    if (rig.foamTexture) {
      rig.foamTexture.offset.x = (timeSec * 0.055) % 1;
      rig.foamTexture.offset.y = lap * 0.08;
    }
  }

  if (rig.sparkleMesh && rig.sparkleSpecs && rig.sparkleSpecs.length > 0) {
    for (let i = 0; i < rig.sparkleSpecs.length; i++) {
      const sp = rig.sparkleSpecs[i]!;
      const waveY =
        Math.sin(sp.x * 0.44 + timeSec * 1.35) * 0.03 +
        Math.cos(sp.z * 0.36 + timeSec * 1.05) * 0.02;
      const glint = Math.pow(0.5 + 0.5 * Math.sin(timeSec * sp.speed + sp.phase), 4);
      const scale = sp.baseScale * (0.06 + glint * 1.15);
      SPARKLE_DUMMY.position.set(
        sp.x + Math.sin(timeSec * 0.5 + sp.phase) * 0.08,
        WATER_LEVEL + 0.042 + waveY,
        sp.z + Math.cos(timeSec * 0.42 + sp.phase) * 0.08,
      );
      SPARKLE_DUMMY.rotation.set(0, sp.rotY + timeSec * 0.15, 0);
      SPARKLE_DUMMY.scale.setScalar(scale);
      SPARKLE_DUMMY.updateMatrix();
      rig.sparkleMesh.setMatrixAt(i, SPARKLE_DUMMY.matrix);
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

  disposeTex(rig.waterTexture);
  disposeTex(rig.foamTexture);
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
        m.dispose();
      }
    }
  });
}
