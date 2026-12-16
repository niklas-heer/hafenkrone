// Close-up articulated resident and handcart parity for wgpu-streets.
// Reuses the game's actual Three.js resident geometries (`threeResidentsGeo.ts`),
// pose solver (`computeResidentPose`), and compacted handcart rig (`CarrierFleet`)
// for characters near the camera, while distant crowds remain in the compact
// 48-byte `FigureBuffer` path. Rust composes every walker's part matrices in one
// `Viewer.pose_walkers` call per frame; `composeWalkers` is the Three.js reference
// and the fallback for a Wasm build without that method. No lab or `window.__hk` globals are referenced so
// production `import.meta.env.MODE === "rust"` preview runs identically.

import * as THREE from "three";
import { richGeometry } from "./scene.mjs";

export const CHARACTER_KEY_BASE = 0x50000000;
export const MAX_DETAIL_WALKERS = 96;
export const MAX_DETAIL_CARTS = 32;
export const WALKER_DETAIL_RANGE = 22;
export const WALKER_FOCUS_DETAIL_RANGE = 14;
export const CART_DETAIL_RANGE = 26;

const INSTANCE_FLOATS = 20;
const WHITE_RGB = [1, 1, 1];

const DEFAULT_RIG = {
  hipY: 0.195,
  hipHalfWidth: 0.052,
  shoulderX: 0.124,
  shoulderY: 0.212,
  neckY: 0.268,
  neckZ: 0.004,
  collarY: 0.242,
  handOffsetY: -0.194,
  handOffsetZ: 0.022,
};

// Keep this layout in step with `wgpu/src/poses.rs`.
// Input row: x, y, z, yaw, width, height, the 12 solved joint values, prop code.
export const WALKER_INPUT_FLOATS = 19;
// Output: eight column-major mat4 per walker. The prop matrix is zero without a prop.
export const WALKER_PARTS = 8;
export const WALKER_TRANSFORM_FLOATS = WALKER_PARTS * 16;
const LEFT_LEG = 0;
const RIGHT_LEG = 1;
const TORSO = 2;
const COLLAR = 3;
const LEFT_ARM = 4;
const RIGHT_ARM = 5;
const HEAD = 6;
const PROP = 7;
const PROP_CODES = { none: 0, basket: 1, sack: 2, satchel: 3, lantern: 4 };

/** Rig offsets in the order `pose_walkers` expects. */
export function packRig(rig) {
  return Float64Array.of(
    rig.hipY,
    rig.hipHalfWidth,
    rig.shoulderX,
    rig.shoulderY,
    rig.neckY,
    rig.neckZ,
    rig.collarY,
    rig.handOffsetY,
    rig.handOffsetZ,
  );
}

const rootMat = new THREE.Matrix4();
const localMat = new THREE.Matrix4();
const torsoMat = new THREE.Matrix4();
const armMat = new THREE.Matrix4();
const partMat = new THREE.Matrix4();
const tmpPos = new THREE.Vector3();
const tmpScale = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler(0, 0, 0, "YXZ");

function composeLocal(tx, ty, tz, rx, ry, rz) {
  tmpPos.set(tx, ty, tz);
  tmpEuler.set(rx, ry, rz, "YXZ");
  tmpQuat.setFromEuler(tmpEuler);
  tmpScale.set(1, 1, 1);
  return localMat.compose(tmpPos, tmpQuat, tmpScale);
}

/** Three.js reference for Rust's `pose_walkers`: same inputs, same output layout. */
export function composeWalkers(inputs, rig) {
  const [hip, hipHalfWidth, shoulderX, shoulderY, neckY, neckZ, collarY, handY, handZ] = rig;
  const walkers = inputs.length / WALKER_INPUT_FLOATS;
  const out = new Float32Array(walkers * WALKER_TRANSFORM_FLOATS);
  for (let w = 0; w < walkers; w++) {
    const i = w * WALKER_INPUT_FLOATS;
    const o = w * WALKER_TRANSFORM_FLOATS;
    const width = inputs[i + 4];
    const hipY = hip + inputs[i + 6];
    const rightArmX = inputs[i + 14];

    tmpPos.set(inputs[i], inputs[i + 1], inputs[i + 2]);
    tmpEuler.set(0, inputs[i + 3], 0, "YXZ");
    tmpQuat.setFromEuler(tmpEuler);
    tmpScale.set(width, inputs[i + 5], width);
    rootMat.compose(tmpPos, tmpQuat, tmpScale);

    // Left & right hip-pivoted booted legs
    composeLocal(-hipHalfWidth, hipY, 0, inputs[i + 10], 0, 0);
    partMat.multiplyMatrices(rootMat, localMat).toArray(out, o + LEFT_LEG * 16);
    composeLocal(hipHalfWidth, hipY, 0, inputs[i + 11], 0, 0);
    partMat.multiplyMatrices(rootMat, localMat).toArray(out, o + RIGHT_LEG * 16);

    // Articulated upper torso with collar, arms and head hanging off it
    composeLocal(0, hipY, 0, inputs[i + 7], inputs[i + 9], inputs[i + 8]);
    torsoMat.multiplyMatrices(rootMat, localMat).toArray(out, o + TORSO * 16);
    composeLocal(0, collarY, 0, 0, 0, 0);
    partMat.multiplyMatrices(torsoMat, localMat).toArray(out, o + COLLAR * 16);
    composeLocal(-shoulderX, shoulderY, 0, inputs[i + 12], 0, inputs[i + 13]);
    partMat.multiplyMatrices(torsoMat, localMat).toArray(out, o + LEFT_ARM * 16);
    composeLocal(shoulderX, shoulderY, 0, rightArmX, 0, inputs[i + 15]);
    armMat.multiplyMatrices(torsoMat, localMat).toArray(out, o + RIGHT_ARM * 16);
    composeLocal(0, neckY, neckZ, inputs[i + 17], inputs[i + 16], 0);
    partMat.multiplyMatrices(torsoMat, localMat).toArray(out, o + HEAD * 16);

    // Carried prop (basket / sack / satchel / evening lantern)
    let parent = armMat;
    switch (inputs[i + 18]) {
      case PROP_CODES.basket: {
        const tilt = -rightArmX * 0.82;
        composeLocal(0.022, handY - 0.056 * Math.cos(tilt), handZ - 0.056 * Math.sin(tilt), tilt, 0, 0.14);
        break;
      }
      case PROP_CODES.sack:
        composeLocal(0.115, 0.165, 0.038, 0.14, 0.18, -0.22);
        parent = torsoMat;
        break;
      case PROP_CODES.satchel:
        composeLocal(0.032, handY + 0.008, handZ, -rightArmX * 0.5, 0, 0);
        break;
      case PROP_CODES.lantern:
        composeLocal(0, handY, handZ + 0.014, -rightArmX * 0.85, 0, 0);
        break;
      default:
        continue;
    }
    partMat.multiplyMatrices(parent, localMat).toArray(out, o + PROP * 16);
  }
  return out;
}

function compactRichMesh(srcVerts, rawIndices) {
  const vertCount = srcVerts.length / 12;
  const remap = new Int32Array(vertCount).fill(-1);
  let nextVert = 0;
  const indices = new Uint32Array(rawIndices.length);
  for (let i = 0; i < rawIndices.length; i++) {
    const oldIdx = rawIndices[i];
    let mapped = remap[oldIdx];
    if (mapped === -1) {
      mapped = nextVert++;
      remap[oldIdx] = mapped;
    }
    indices[i] = mapped;
  }
  const verts = new Float32Array(nextVert * 12);
  const srcU32 = new Uint32Array(srcVerts.buffer, srcVerts.byteOffset, srcVerts.length);
  const dstU32 = new Uint32Array(verts.buffer);
  for (let oldIdx = 0; oldIdx < vertCount; oldIdx++) {
    const mapped = remap[oldIdx];
    if (mapped === -1) continue;
    const so = oldIdx * 12;
    const doff = mapped * 12;
    for (let k = 0; k < 11; k++) verts[doff + k] = srcVerts[so + k];
    dstU32[doff + 11] = srcU32[so + 11];
  }
  return { verts, indices };
}

/**
 * Converts a Three.js character mesh into wgpu `WorldIn` vertex/index buffers,
 * splitting `undyed` trim triangles (belts, buckles, aprons, cuffs, ribbons,
 * feathers, leather soles, basket covers) into an untinted sub-mesh so cloth
 * dyes match `threeResidentsGeo.ts`'s `undyed` shader hook bit-for-bit.
 */
export function splitRichGeometryByUndyed(mesh, textureLayer, opts = {}) {
  const g = mesh?.geometry;
  const pos = g?.attributes?.position;
  if (!pos || !pos.count) return { dyed: null, undyed: null };

  const raw = richGeometry([[mesh, null]], textureLayer);
  const verts = raw.verts;
  const vertCount = pos.count;

  if (opts.emissiveGlass) {
    const u32 = new Uint32Array(verts.buffer, verts.byteOffset, verts.length);
    for (let j = 0; j < vertCount; j++) {
      const d = j * 12;
      // Lantern glass vertices are bright (0xffffff * windowGlow); cap & base are dark metal (0x4b4238).
      const emissiveByte = verts[d + 8] > 0.35 ? 100 : 0;
      u32[d + 11] = ((u32[d + 11] & 0xff00ffff) | (emissiveByte << 16)) >>> 0;
    }
  }

  const indexArr = g.index?.array ?? null;
  const idxCount = indexArr ? indexArr.length : vertCount;
  const undyedAttr = g.attributes.undyed;

  if (!undyedAttr) {
    const indices = indexArr
      ? new Uint32Array(indexArr)
      : Uint32Array.from({ length: vertCount }, (_, i) => i);
    return { dyed: { verts, indices }, undyed: null };
  }

  const dyedIdx = [];
  const undyedIdx = [];
  for (let i = 0; i + 2 < idxCount; i += 3) {
    const a = indexArr ? indexArr[i] : i;
    const b = indexArr ? indexArr[i + 1] : i + 1;
    const c = indexArr ? indexArr[i + 2] : i + 2;
    if (undyedAttr.getX(a) > 0.5) {
      undyedIdx.push(a, b, c);
    } else {
      dyedIdx.push(a, b, c);
    }
  }

  if (undyedIdx.length === 0) {
    return { dyed: { verts, indices: new Uint32Array(dyedIdx) }, undyed: null };
  }
  if (dyedIdx.length === 0) {
    return { dyed: null, undyed: { verts, indices: new Uint32Array(undyedIdx) } };
  }
  return {
    dyed: compactRichMesh(verts, dyedIdx),
    undyed: compactRichMesh(verts, undyedIdx),
  };
}

function makeBatch(key, meshData, initialCapacity = 8) {
  return {
    key,
    verts: meshData.verts,
    indices: meshData.indices,
    data: new Float32Array(initialCapacity * INSTANCE_FLOATS),
    // Walker batches: where each instance's matrix starts in the composed transforms.
    sources: new Uint32Array(initialCapacity),
    capacity: initialCapacity,
    count: 0,
    prevCount: 0,
    uploaded: false,
  };
}

function reserveInstance(batch, rgb) {
  if (batch.count >= batch.capacity) {
    const nextCap = batch.capacity * 2;
    const nextData = new Float32Array(nextCap * INSTANCE_FLOATS);
    nextData.set(batch.data.subarray(0, batch.count * INSTANCE_FLOATS));
    batch.data = nextData;
    const nextSources = new Uint32Array(nextCap);
    nextSources.set(batch.sources);
    batch.sources = nextSources;
    batch.capacity = nextCap;
  }
  const index = batch.count++;
  const o = index * INSTANCE_FLOATS;
  const d = batch.data;
  d[o + 16] = rgb[0];
  d[o + 17] = rgb[1];
  d[o + 18] = rgb[2];
  d[o + 19] = 0;
  return index;
}

function pushBatchInstance(batch, elements, rgb) {
  const o = reserveInstance(batch, rgb) * INSTANCE_FLOATS;
  const d = batch.data;
  for (let i = 0; i < 16; i++) d[o + i] = elements[i];
}

function pushWalkerInstance(batch, source, rgb) {
  const index = reserveInstance(batch, rgb);
  batch.sources[index] = source;
}

export function createCharacters(viewer, textureLayer, options = {}) {
  const computePose = options.computeResidentPose;
  const rig = options.rig ?? DEFAULT_RIG;
  const walkerRange = options.walkerRange ?? WALKER_DETAIL_RANGE;
  const walkerFocusRange = options.walkerFocusRange ?? WALKER_FOCUS_DETAIL_RANGE;
  const cartRange = options.cartRange ?? CART_DETAIL_RANGE;
  const maxWalkers = options.maxWalkers ?? MAX_DETAIL_WALKERS;
  const maxCarts = options.maxCarts ?? MAX_DETAIL_CARTS;

  let nextKey = CHARACTER_KEY_BASE;
  const freeKeys = [];
  const allocKey = () => (freeKeys.length ? freeKeys.pop() : nextKey++);

  let crowdGroupRef = null;
  let residentRig = null;
  const residentBatches = [];

  let fleetRef = null;
  let cartRig = null;
  const cartBatches = [];

  const colorCache = new Map();
  const tmpColor = new THREE.Color();
  const linearRgb = hex => {
    let rgb = colorCache.get(hex);
    if (!rgb) {
      tmpColor.setHex(hex);
      rgb = [tmpColor.r, tmpColor.g, tmpColor.b];
      colorCache.set(hex, rgb);
    }
    return rgb;
  };

  const pose = {
    bobY: 0,
    torsoPitch: 0,
    torsoRoll: 0,
    torsoYaw: 0,
    leftLegX: 0,
    rightLegX: 0,
    leftArmX: 0,
    leftArmZ: 0,
    rightArmX: 0,
    rightArmZ: 0,
    headYaw: 0,
    headPitch: 0,
  };

  const rigInput = packRig(rig);
  let walkerInputs = new Float64Array(Math.max(1, maxWalkers) * WALKER_INPUT_FLOATS);
  let bulkRanges = new Uint32Array(128);
  let bulkPoses = new Float32Array(256 * INSTANCE_FLOATS);
  let walkerCount = 0;
  let cartCount = 0;

  function releaseBatches(list) {
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.uploaded) viewer.remove_instanced(b.key);
      freeKeys.push(b.key);
    }
    list.length = 0;
  }

  function registerPart(group, name, capacity, opts) {
    const mesh = group.getObjectByName(name);
    if (!mesh) return null;
    const split = splitRichGeometryByUndyed(mesh, textureLayer, opts);
    const dyed = split.dyed ? makeBatch(allocKey(), split.dyed, capacity) : null;
    const undyed = split.undyed ? makeBatch(allocKey(), split.undyed, capacity) : null;
    if (dyed) residentBatches.push(dyed);
    if (undyed) residentBatches.push(undyed);
    return dyed || undyed ? { dyed, undyed } : null;
  }

  function syncResidentRig(group) {
    if (crowdGroupRef === group) return;
    releaseBatches(residentBatches);
    crowdGroupRef = group;
    residentRig = null;
    if (!group || typeof computePose !== "function") return;

    const leg = registerPart(group, "residents-legs", 64);
    const torsos = [
      registerPart(group, "residents-torso-0", 32),
      registerPart(group, "residents-torso-1", 32),
      registerPart(group, "residents-torso-2", 32),
      registerPart(group, "residents-torso-3", 32),
    ];
    const collar = registerPart(group, "residents-collars", 32);
    const sleeve = registerPart(group, "residents-sleeves", 64);
    const hand = registerPart(group, "residents-hands", 64);
    const head = registerPart(group, "residents-heads", 32);
    const hairs = [
      registerPart(group, "residents-hair-0", 32),
      registerPart(group, "residents-hair-1", 32),
      registerPart(group, "residents-hair-2", 32),
    ];
    const hats = [
      registerPart(group, "residents-hat-0", 24),
      registerPart(group, "residents-hat-1", 24),
      registerPart(group, "residents-hat-2", 24),
      registerPart(group, "residents-hat-3", 24),
    ];
    const basket = registerPart(group, "residents-baskets", 24);
    const sack = registerPart(group, "residents-sacks", 24);
    const satchel = registerPart(group, "residents-satchels", 24);
    const lantern = registerPart(group, "residents-lanterns", 24, { emissiveGlass: true });

    if (!leg || !head || !torsos[0]) {
      releaseBatches(residentBatches);
      return;
    }

    residentRig = {
      leg,
      torsos,
      collar,
      sleeve,
      hand,
      head,
      hairs,
      hats,
      basket,
      sack,
      satchel,
      lantern,
    };
  }

  function syncCartRig(fleet) {
    if (fleetRef === fleet) return;
    releaseBatches(cartBatches);
    fleetRef = fleet;
    cartRig = null;
    if (!fleet?.rig || !Array.isArray(fleet.batchDefs) || !Array.isArray(fleet.slots)) return;

    const byKey = new Map();
    for (let i = 0; i < fleet.batchDefs.length; i++) {
      const def = fleet.batchDefs[i];
      if (!def?.geometry || !def.material || Array.isArray(def.material)) continue;
      const meshLike = { geometry: def.geometry, material: def.material };
      const baked = richGeometry([[meshLike, def.geometry.index?.array ?? null]], textureLayer);
      if (!baked.indices.length) continue;
      const cap = Math.max(8, 8 * (def.perCartMultiplier ?? 1));
      const batch = makeBatch(allocKey(), baked, cap);
      cartBatches.push(batch);
      byKey.set(def.key, batch);
    }

    const slots = [];
    for (let i = 0; i < fleet.slots.length; i++) {
      const slot = fleet.slots[i];
      const batch = byKey.get(slot.batchKey);
      if (!batch) continue;
      slots.push({ mesh: slot.mesh, ancestors: slot.ancestors, batch });
    }

    if (!slots.length) {
      releaseBatches(cartBatches);
      return;
    }

    cartRig = { rig: fleet.rig, slots };
  }

  function pushPart(part, source, colorHex) {
    if (!part) return;
    if (part.dyed) {
      pushWalkerInstance(part.dyed, source, colorHex !== undefined ? linearRgb(colorHex) : WHITE_RGB);
    }
    if (part.undyed) {
      pushWalkerInstance(part.undyed, source, WHITE_RGB);
    }
  }

  function begin(r) {
    syncResidentRig(r.crowd?.group ?? null);
    syncCartRig(r.fleet ?? null);
    walkerCount = 0;
    cartCount = 0;
    for (let i = 0; i < residentBatches.length; i++) residentBatches[i].count = 0;
    for (let i = 0; i < cartBatches.length; i++) cartBatches[i].count = 0;
  }

  function walkerRangeSq(r) {
    const dist = r.street?.focus ? walkerFocusRange : walkerRange;
    return dist * dist;
  }

  function cartRangeSq() {
    return cartRange * cartRange;
  }

  function canAddWalker() {
    return residentRig !== null && walkerCount < maxWalkers;
  }

  function canAddCart() {
    return cartRig !== null && cartCount < maxCarts;
  }

  function addWalker(agent, groundY, scheduled, trader) {
    const rr = residentRig;
    if (!rr) return false;
    const walker = walkerCount++;

    const app = agent.appearance;
    const width = app.buildScale * (scheduled ? 0.58 : 1);
    computePose(agent, pose, trader);

    const i = walker * WALKER_INPUT_FLOATS;
    if (i === walkerInputs.length) {
      const grown = new Float64Array(walkerInputs.length * 2);
      grown.set(walkerInputs);
      walkerInputs = grown;
    }
    const d = walkerInputs;
    d[i] = agent.x;
    d[i + 1] = groundY;
    d[i + 2] = agent.z;
    d[i + 3] = agent.yaw;
    d[i + 4] = width;
    d[i + 5] = app.heightScale * (scheduled ? 0.64 : 1);
    d[i + 6] = pose.bobY;
    d[i + 7] = pose.torsoPitch;
    d[i + 8] = pose.torsoRoll;
    d[i + 9] = pose.torsoYaw;
    d[i + 10] = pose.leftLegX;
    d[i + 11] = pose.rightLegX;
    d[i + 12] = pose.leftArmX;
    d[i + 13] = pose.leftArmZ;
    d[i + 14] = pose.rightArmX;
    d[i + 15] = pose.rightArmZ;
    d[i + 16] = pose.headYaw;
    d[i + 17] = pose.headPitch;
    d[i + 18] = PROP_CODES[agent.prop] ?? 0;

    // `commit` fills in the matrices once every near walker is known.
    const o = walker * WALKER_TRANSFORM_FLOATS;
    pushPart(rr.leg, o + LEFT_LEG * 16, app.legColor);
    pushPart(rr.leg, o + RIGHT_LEG * 16, app.legColor);
    pushPart(rr.torsos[app.torsoStyle] ?? rr.torsos[0], o + TORSO * 16, app.garmentColor);
    pushPart(rr.collar, o + COLLAR * 16, app.collarColor ?? 0xf5ecda);
    pushPart(rr.sleeve, o + LEFT_ARM * 16, app.garmentColor);
    pushPart(rr.hand, o + LEFT_ARM * 16, app.skinColor);
    pushPart(rr.sleeve, o + RIGHT_ARM * 16, app.garmentColor);
    pushPart(rr.hand, o + RIGHT_ARM * 16, app.skinColor);

    const propColor = app.propColor ?? 0xc89d60;
    if (agent.prop === "basket") pushPart(rr.basket, o + PROP * 16, propColor);
    else if (agent.prop === "sack") pushPart(rr.sack, o + PROP * 16, propColor);
    else if (agent.prop === "satchel") pushPart(rr.satchel, o + PROP * 16, propColor);
    else if (agent.prop === "lantern") pushPart(rr.lantern, o + PROP * 16);

    pushPart(rr.head, o + HEAD * 16, app.skinColor);
    pushPart(rr.hairs[app.hairStyle] ?? rr.hairs[0], o + HEAD * 16, app.hairColor);
    if (app.hatStyle !== null && app.hatStyle !== undefined) {
      pushPart(rr.hats[app.hatStyle], o + HEAD * 16, app.hatColor);
    }

    return true;
  }

  function fillWalkerMatrices() {
    if (walkerCount === 0) return;
    const inputs = walkerInputs.subarray(0, walkerCount * WALKER_INPUT_FLOATS);
    const transforms = typeof viewer.pose_walkers === "function"
      ? viewer.pose_walkers(inputs, rigInput)
      : composeWalkers(inputs, rigInput);
    for (let b = 0; b < residentBatches.length; b++) {
      const { count, data, sources } = residentBatches[b];
      for (let i = 0; i < count; i++) {
        const o = i * INSTANCE_FLOATS;
        const source = sources[i];
        for (let k = 0; k < 16; k++) data[o + k] = transforms[source + k];
      }
    }
  }

  function addCart(x, y, z, yaw, cargoGood, phase, scale, moving) {
    const cr = cartRig;
    if (!cr) return false;
    cartCount++;

    const { rig: cRig, slots } = cr;
    cRig.group.position.set(x, y, z);
    cRig.group.scale.setScalar(scale);
    cRig.group.rotation.y = yaw;
    cRig.setCargo(cargoGood ?? null);
    cRig.animate(phase, moving);
    cRig.group.updateMatrixWorld(true);

    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const anc = slot.ancestors;
      let vis = true;
      for (let a = 0; a < anc.length; a++) {
        if (!anc[a].visible) {
          vis = false;
          break;
        }
      }
      if (!vis) continue;
      pushBatchInstance(slot.batch, slot.mesh.matrixWorld.elements, WHITE_RGB);
    }
    return true;
  }

  function commit() {
    fillWalkerMatrices();
    const hasBulk = typeof viewer.update_character_batches === "function";
    let draws = 0;
    let instances = 0;
    let uploadBytes = 0;
    let dirtyInstances = 0;

    const lists = [residentBatches, cartBatches];
    const dirty = [];
    for (let l = 0; l < lists.length; l++) {
      const list = lists[l];
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (b.count > 0) {
          draws++;
          instances += b.count;
        }
        if (!b.uploaded) {
          if (b.count === 0) continue;
          const slice = b.data.subarray(0, b.count * INSTANCE_FLOATS);
          viewer.upload_instanced(b.key, b.verts, b.indices, slice);
          b.verts = null;
          b.indices = null;
          b.uploaded = true;
          b.prevCount = b.count;
          uploadBytes += slice.byteLength;
          continue;
        }
        if (b.count > 0 || b.prevCount > 0) {
          dirty.push(b);
          dirtyInstances += b.count;
        }
      }
    }

    if (dirty.length > 0) {
      if (hasBulk) {
        if (bulkRanges.length < dirty.length * 2) {
          bulkRanges = new Uint32Array(Math.max(128, dirty.length * 4));
        }
        const neededFloats = dirtyInstances * INSTANCE_FLOATS;
        if (bulkPoses.length < neededFloats) {
          bulkPoses = new Float32Array(Math.max(256 * INSTANCE_FLOATS, neededFloats * 2));
        }
        let rIdx = 0;
        let pOff = 0;
        for (let i = 0; i < dirty.length; i++) {
          const b = dirty[i];
          bulkRanges[rIdx++] = b.key;
          bulkRanges[rIdx++] = b.count;
          if (b.count > 0) {
            const len = b.count * INSTANCE_FLOATS;
            bulkPoses.set(b.data.subarray(0, len), pOff);
            pOff += len;
            uploadBytes += len * 4;
          }
          b.prevCount = b.count;
        }
        viewer.update_character_batches(bulkRanges.subarray(0, rIdx), bulkPoses.subarray(0, pOff));
      } else {
        for (let i = 0; i < dirty.length; i++) {
          const b = dirty[i];
          const slice = b.data.subarray(0, b.count * INSTANCE_FLOATS);
          viewer.update_instances(b.key, slice);
          uploadBytes += slice.byteLength;
          b.prevCount = b.count;
        }
      }
    }

    return {
      walkers: walkerCount,
      carts: cartCount,
      draws,
      instances,
      uploadBytes,
    };
  }

  function dispose() {
    releaseBatches(residentBatches);
    releaseBatches(cartBatches);
    crowdGroupRef = null;
    residentRig = null;
    fleetRef = null;
    cartRig = null;
  }

  return {
    begin,
    walkerRangeSq,
    cartRangeSq,
    canAddWalker,
    canAddCart,
    addWalker,
    addCart,
    commit,
    dispose,
  };
}
