import * as THREE from "three";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import type { GameState } from "../engine/types.ts";
import { hash2D, LAND_ELEVATION, smoothNoise2D } from "./threeTerrain.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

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
  setPlanningMode: (active:boolean)=>void;
}

// Layered, drooping boughs. Each irregular skirt is shared by every pine.
function pineWhorl(radius: number, height: number, bottom: number, seed: number) {
  const geo = new THREE.CylinderGeometry(0.018, radius, height, 24, 3);
  const pos = geo.getAttribute("position");
  for (let i=0;i<pos.count;i++) {
    const x=pos.getX(i), z=pos.getZ(i), t=0.5-pos.getY(i)/height;
    const a=Math.atan2(z,x);
    const branch=Math.cos(a*8+seed+t*1.5);
    const wave=0.78+0.12*branch+0.1*Math.sin(a*5+seed)+0.04*Math.sin(a*3+seed*3);
    const r=(1-t*0.52)+t*0.62*wave+0.19*t*branch;
    const drape=t*t*(0.16-branch*0.12+Math.sin(3*a)*0.07);
    pos.setXYZ(i,x*r,bottom+height*(1-t+drape),z*r);
  }
  geo.computeVertexNormals();
  return geo;
}

// The same displacement at seams keeps leaf clusters closed under sunlight.
function oakCrown(radius:number, x:number,y:number,z:number, seed:number) {
  const geo=new THREE.IcosahedronGeometry(1,2);
  const pos=geo.getAttribute("position");
  for(let i=0;i<pos.count;i++){
    const u=pos.getX(i), v=pos.getY(i), w=pos.getZ(i);
    const r=radius*(1+0.13*Math.sin(u*8+seed)*Math.cos(6*w)+0.085*Math.cos(8*v+3*w)+0.07*Math.sin(10*w+4*v));
    pos.setXYZ(i,x+u*r*1.09,y+v*r*0.86,z+w*r);
  }
  geo.computeVertexNormals();
  return geo;
}

const DUMMY = new THREE.Object3D();
const COLOR = new THREE.Color();

export function sculptedSurfaceY(rawH: number): number {
  return rawH > 0.36 ? LAND_ELEVATION + Math.max(0, rawH - LAND_ELEVATION) * 0.45 : rawH;
}

/** Fast deterministic FNV-1a hash of unoccupied forest tile positions & variants. */
export function computeForestHash(state: GameState): number {
  let h = (2166136261 ^ state.seed) >>> 0;
  for (let i = 0; i < state.tiles.length; i++) {
    const t = state.tiles[i]!;
    if (t.terrain === "forest" && t.buildingId === null) {
      h = Math.imul(h ^ (i * 31 + t.variant + 1), 16777619) >>> 0;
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

  let base = 0;
  for (const b of blades) {
    const ca = Math.cos(b.angle);
    const sa = Math.sin(b.angle);
    const lx = -sa * b.w;
    const lz = ca * b.w;
    const tipX = b.ox + ca * b.lean;
    const tipZ = b.oz + sa * b.lean;

    positions.push(
      b.ox - lx,
      0,
      b.oz - lz,
      b.ox + lx,
      0,
      b.oz + lz,
      tipX,
      b.h,
      tipZ,
    );
    // Point normal mostly upward for soft sunlit meadow shading
    for (let k = 0; k < 3; k++) {
      normals.push(ca * 0.2, 0.96, sa * 0.2);
    }
    indices.push(base, base + 1, base + 2);
    base += 3;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds an iPad-friendly batched forest using 6 InstancedMeshes total
 * (replaces hundreds of per-tree draw calls while keeping lush visual variety).
 */
export function buildInstancedForest(
  state: GameState,
  mats: PaintedMaterialBank,
  sampleHeight: (gx: number, gy: number) => number,
): InstancedForestLayer {
  const group = new THREE.Group();
  const canopyGroup = new THREE.Group();
  group.add(canopyGroup);

  interface PinePlacement {
    x: number;
    y: number;
    z: number;
    s: number;
    rot: number;
    tint: number;
  }
  interface OakPlacement {
    x: number;
    y: number;
    z: number;
    s: number;
    rot: number;
    tint: number;
  }

  const pines: PinePlacement[] = [];
  const oaks: OakPlacement[] = [];

  for (let y = 0; y < state.mapHeight; y++) {
    for (let x = 0; x < state.mapWidth; x++) {
      const tile = state.tiles[y * state.mapWidth + x];
      if (
        !tile ||
        tile.terrain !== "forest" ||
        tile.buildingId !== null ||
        (x + y) % 2 !== 0 ||
        (x % 2 !== 0 && tile.variant !== 1)
      ) {
        continue;
      }

      const rawH = sampleHeight(x, y);
      const baseY = Math.max(LAND_ELEVATION, sculptedSurfaceY(rawH));
      const rot = ((x * 7 + y * 13) % 6) * 1.04;
      const jitter = hash2D(x, y, state.seed + 41);
      const scaleVar = 0.77 + jitter * 0.52;
      const tint = (hash2D(x + 19, y + 7, state.seed + 97) - 0.5) * 0.57;

      if (tile.variant % 2 === 0) {
        const cosR = Math.cos(rot);
        const sinR = Math.sin(rot);
        const offsets = [
          { ox: -0.28, oz: -0.2, s: 0.95 * scaleVar },
          { ox: 0.26, oz: 0.22, s: 0.82 * scaleVar },
        ];
        for (const o of offsets) {
          const wx = x + o.ox * cosR - o.oz * sinR;
          const wz = y + o.ox * sinR + o.oz * cosR;
          pines.push({ x: wx, y: baseY, z: wz, s: o.s, rot, tint });
        }
      } else {
        oaks.push({ x, y: baseY, z: y, s: scaleVar, rot, tint });
      }
    }
  }

  if (pines.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.08, 0.12, 0.55, 6);
    trunkGeo.translate(0, 0.275, 0);
    const c1Geo = pineWhorl(0.55,1.04,0.28,0);
    const c2Geo = pineWhorl(0.45,0.95,0.73,2);
    const c3Geo = pineWhorl(0.32,0.88,1.19,3);

    const pineTrunks = new THREE.InstancedMesh(trunkGeo, mats.bark, pines.length);
    const pineC1 = new THREE.InstancedMesh(c1Geo, mats.foliagePineDark, pines.length);
    const pineC2 = new THREE.InstancedMesh(c2Geo, mats.foliagePineLight, pines.length);
    const pineC3 = new THREE.InstancedMesh(c3Geo, mats.foliageOakSun, pines.length);

    pineTrunks.castShadow = true;
    pineC1.castShadow = true;
    pineC2.castShadow = true;
    pineC1.receiveShadow = true;

    for (let i = 0; i < pines.length; i++) {
      const p = pines[i]!;
      DUMMY.position.set(p.x, p.y, p.z);
      DUMMY.rotation.set(0, p.rot, 0);
      DUMMY.scale.setScalar(p.s);
      DUMMY.updateMatrix();
      pineTrunks.setMatrixAt(i, DUMMY.matrix);
      pineC1.setMatrixAt(i, DUMMY.matrix);
      pineC2.setMatrixAt(i, DUMMY.matrix);
      pineC3.setMatrixAt(i, DUMMY.matrix);

      COLOR.setRGB(0.78 + p.tint * 0.9, 0.91 + p.tint * 0.65, 1.17 - p.tint * 0.48);
      pineC1.setColorAt(i, COLOR);
      pineC2.setColorAt(i, COLOR);
      pineC3.setColorAt(i, COLOR);
    }

    pineTrunks.instanceMatrix.needsUpdate = true;
    pineC1.instanceMatrix.needsUpdate = true;
    pineC2.instanceMatrix.needsUpdate = true;
    pineC3.instanceMatrix.needsUpdate = true;
    if (pineC1.instanceColor) pineC1.instanceColor.needsUpdate = true;
    if (pineC2.instanceColor) pineC2.instanceColor.needsUpdate = true;
    if (pineC3.instanceColor) pineC3.instanceColor.needsUpdate = true;

    group.add(pineTrunks);
    canopyGroup.add(pineC1, pineC2, pineC3);
  }

  if (oaks.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.11, 0.17, 0.65, 7);
    trunkGeo.translate(0, 0.32, 0);
    const crown1Geo = oakCrown(0.58,-0.06,1.00,0,2);
    const crown2Geo = oakCrown(0.45,-0.19,1.33,-0.12,5);
    const crown3Geo = oakCrown(0.37,0.32,1.09,0.21,6);

    const oakTrunks = new THREE.InstancedMesh(trunkGeo, mats.bark, oaks.length);
    const oakC1 = new THREE.InstancedMesh(crown1Geo, mats.foliageOak, oaks.length);
    const oakC2 = new THREE.InstancedMesh(crown2Geo, mats.foliageOakSun, oaks.length);
    const oakC3 = new THREE.InstancedMesh(crown3Geo, mats.foliagePineLight, oaks.length);

    oakTrunks.castShadow = true;
    oakC1.castShadow = true;
    oakC2.castShadow = true;
    oakC1.receiveShadow = true;

    for (let i = 0; i < oaks.length; i++) {
      const o = oaks[i]!;
      DUMMY.position.set(o.x, o.y, o.z);
      DUMMY.rotation.set(0, o.rot, 0);
      DUMMY.scale.setScalar(o.s);
      DUMMY.updateMatrix();
      oakTrunks.setMatrixAt(i, DUMMY.matrix);
      oakC1.setMatrixAt(i, DUMMY.matrix);
      oakC2.setMatrixAt(i, DUMMY.matrix);
      oakC3.setMatrixAt(i, DUMMY.matrix);

      COLOR.setRGB(1 + o.tint * 1.25, 0.94 + o.tint * 0.59, 0.92 - o.tint * 0.51);
      oakC1.setColorAt(i, COLOR);
      oakC2.setColorAt(i, COLOR);
      oakC3.setColorAt(i, COLOR);
    }

    oakTrunks.instanceMatrix.needsUpdate = true;
    oakC1.instanceMatrix.needsUpdate = true;
    oakC2.instanceMatrix.needsUpdate = true;
    oakC3.instanceMatrix.needsUpdate = true;
    if (oakC1.instanceColor) oakC1.instanceColor.needsUpdate = true;
    if (oakC2.instanceColor) oakC2.instanceColor.needsUpdate = true;
    if (oakC3.instanceColor) oakC3.instanceColor.needsUpdate = true;

    group.add(oakTrunks);
    canopyGroup.add(oakC1, oakC2, oakC3);
  }

  // Miniaturize the trees on the survey map. Keep their root coordinates so the
  // player can still see the forest boundary when choosing a woodcutter site.
  let planning=false;
  const originals=new Map<THREE.InstancedMesh,Float32Array>();
  group.traverse(o=>{ if(o instanceof THREE.InstancedMesh)originals.set(o,new Float32Array(o.instanceMatrix.array)); });
  const matrix=new THREE.Matrix4();
  const scale=new THREE.Vector3(0.43,0.43,0.43);
  function setPlanningMode(active:boolean){
    if(planning===active)return;
    planning=active;
    for(const [mesh,transforms] of originals){
      for(let i=0;i<mesh.count;i++){
        matrix.fromArray(transforms,i*16);
        if(active)matrix.scale(scale);
        mesh.setMatrixAt(i,matrix);
      }
      mesh.instanceMatrix.needsUpdate=true;
      mesh.boundingSphere=null;
    }
  }
  return { group, canopyGroup, treeCount: pines.length + oaks.length, setPlanningMode };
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
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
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
    const shrubGeo = new THREE.DodecahedronGeometry(1, 1);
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
      side: THREE.DoubleSide,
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

    const headGeo = new THREE.DodecahedronGeometry(0.055, 0);
    headGeo.scale(1.15, 0.62, 1.15);
    headGeo.translate(0, 0.155, 0);
    const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 });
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
