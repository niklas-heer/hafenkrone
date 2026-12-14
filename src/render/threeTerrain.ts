import * as THREE from "three";
import type { GameState } from "../engine/types.ts";

/** Ground elevation height of flat buildable island meadow in 3D world units (1 tile = 1 unit). */
export const LAND_ELEVATION = 0.52;
export const WATER_LEVEL = 0.0;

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

export interface TerrainRig {
  group: THREE.Group;
  waterMesh: THREE.Mesh;
  waterBaseY: Float32Array;
  sampleHeight: (gx: number, gy: number) => number;
}

/**
 * Builds a continuous, smoothly sculpted 3D island mesh with warm sunlit meadows,
 * rocky coastal bluffs, sandy coves, and an animated shimmering ocean plane.
 */
export function buildThreeTerrain(state: GameState): TerrainRig {
  const mw = state.mapWidth;
  const mh = state.mapHeight;
  const seed = state.seed;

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
    const organic = (smoothNoise(gx * 0.45, gy * 0.45, seed + 7) - 0.5) * 0.14;
    return base + organic;
  };

  const group = new THREE.Group();

  // Subdivided terrain plane covering [0..mw] x [0..mh] in XZ
  const segX = mw * 2;
  const segZ = mh * 2;
  const geo = new THREE.PlaneGeometry(mw, mh, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate(mw / 2 - 0.5, 0, mh / 2 - 0.5);

  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const gx = posAttr.getX(i);
    const gy = posAttr.getZ(i);
    const h = sampleHeight(gx, gy);
    const forest = sampleGrid(forestGrid, gx, gy);
    const brush = smoothNoise(gx * 1.1, gy * 1.1, seed + 31);

    // Keep flat buildable meadows gently level so buildings sit cleanly grounded
    const sculptedY = h > 0.36 ? LAND_ELEVATION + Math.max(0, h - LAND_ELEVATION) * 0.45 : h;
    posAttr.setY(i, sculptedY);

    if (h < -0.25) {
      c.setRGB(0.11, 0.34, 0.46, THREE.SRGBColorSpace); // deep seabed
    } else if (h < 0.04) {
      c.setRGB(0.28, 0.58, 0.62, THREE.SRGBColorSpace); // sandy turquoise shallows
    } else if (h < 0.3) {
      // Sunlit golden sandy beach
      c.setRGB(0.86 + brush * 0.06, 0.77 + brush * 0.05, 0.52 + brush * 0.05, THREE.SRGBColorSpace);
    } else if (h < 0.4) {
      // Warm rocky coastal bluff transition
      c.setRGB(0.56 + brush * 0.08, 0.50 + brush * 0.06, 0.37 + brush * 0.05, THREE.SRGBColorSpace);
    } else {
      // Lush sunlit olive-emerald European meadow grass
      const r = 0.45 + brush * 0.14 - forest * 0.11;
      const g = 0.64 + brush * 0.11 - forest * 0.12;
      const b = 0.25 + brush * 0.07 - forest * 0.05;
      c.setRGB(r, g, b, THREE.SRGBColorSpace);
    }

    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
  });
  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // Large animated sunlit ocean plane extending to the horizon
  const waterGeo = new THREE.PlaneGeometry(mw * 3.2, mh * 3.2, 64, 64);
  waterGeo.rotateX(-Math.PI / 2);
  waterGeo.translate(mw / 2 - 0.5, WATER_LEVEL, mh / 2 - 0.5);

  const wPos = waterGeo.attributes.position as THREE.BufferAttribute;
  const waterBaseY = new Float32Array(wPos.count);
  const wColors = new Float32Array(wPos.count * 3);
  for (let i = 0; i < wPos.count; i++) {
    waterBaseY[i] = wPos.getY(i);
    const gx = wPos.getX(i);
    const gy = wPos.getZ(i);
    const h = sampleGrid(hGrid, gx, gy);
    if (h > -0.25) {
      // Glowing coastal turquoise near the beach
      c.setRGB(0.24, 0.64, 0.70, THREE.SRGBColorSpace);
    } else {
      c.setRGB(0.12, 0.38, 0.54, THREE.SRGBColorSpace);
    }
    wColors[i * 3] = c.r;
    wColors[i * 3 + 1] = c.g;
    wColors[i * 3 + 2] = c.b;
  }
  waterGeo.setAttribute("color", new THREE.BufferAttribute(wColors, 3));

  const waterMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.24,
    metalness: 0.12,
    transparent: true,
    opacity: 0.84,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  return { group, waterMesh, waterBaseY, sampleHeight };
}

export function animateWater(rig: TerrainRig, timeSec: number): void {
  const pos = rig.waterMesh.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const wave =
      Math.sin(x * 0.45 + timeSec * 1.4) * 0.035 +
      Math.cos(z * 0.38 + timeSec * 1.1) * 0.025;
    pos.setY(i, (rig.waterBaseY[i] ?? 0) + wave);
  }
  pos.needsUpdate = true;
}
