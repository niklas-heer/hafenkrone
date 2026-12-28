import { linearRgbFromHex } from "./color.mjs";
// Close-up articulated resident and handcart parity for wgpu-streets.
// Reuses the game's actual resident geometries (`threeResidentsGeo.ts`),
// pose solver (`computeResidentPose`), and compacted handcart rig (`CarrierFleet`)
// for characters near the camera, while distant crowds remain in the compact
// 48-byte `FigureBuffer` path. Rust composes every part matrix with one
// `Viewer.pose_walkers` and one `Viewer.pose_carts` call per frame. A Wasm build
// without a method keeps those characters in the compact path at every distance.
// The Three.js reference matrices live in `characters.test.mjs`. No lab or
// `window.__hk` globals are referenced so production `import.meta.env.MODE === "rust"`
// preview runs identically.

import { richGeometry } from "./scene.mjs";

export const CHARACTER_KEY_BASE = 0x50000000;
export const MAX_DETAIL_WALKERS = 96;
export const MAX_DETAIL_CARTS = 32;
export const WALKER_DETAIL_RANGE = 16;
export const WALKER_FOCUS_DETAIL_RANGE = 14;
export const CART_DETAIL_RANGE = 20;
// People closer than this show their buttons, eyelids and every fold.
export const FINE_RANGE_SQ = 7 * 7;

const INSTANCE_FLOATS = 20;
const WHITE_RGB = [1, 1, 1];
// Keep the order in step with `DYES` in `figureSculpt.ts`. Lot 1 keeps its own colours.
const DYE_COLORS = ["garmentColor", null, "legColor", "skinColor", "trimColor", "shirtColor", "hairColor", "hatColor", "propColor"];
// The sleeves that go with each outfit, as in `SLEEVES_OF`.
const SLEEVES = [0, 3, 1, 0, 0, 2, 3, 1];

const DEFAULT_RIG = {
  hipY: 0.272,
  hipHalfWidth: 0.045,
  shoulderX: 0.1,
  shoulderY: 0.177,
  neckY: 0.228,
  neckZ: 0.002,
  collarY: 0.207,
  handOffsetY: -0.189,
  handOffsetZ: 0.04,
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

// Keep this layout in step with `wgpu/src/poses/carts.rs`.
// Input row: x, y, z, yaw, scale, animation time, moving, carrierLift.
export const CART_INPUT_FLOATS = 8;
export const CART_PARTS = 10;
export const CART_TRANSFORM_FLOATS = CART_PARTS * 16;

/** The moving groups of the game's `CarrierFleet` prototype, in Rust's part order. */
export function cartPivots(root) {
  const [leftWheel, rightWheel, cargo, carrier] = root.children.filter(child => !child.geometry);
  const [leftLeg, rightLeg, torso] = carrier.children;
  const [, head, leftArm, rightArm] = torso.children;
  return [root, leftWheel, rightWheel, cargo, leftLeg, rightLeg, torso, head, leftArm, rightArm];
}

/** Cart joint offsets in the order `pose_carts` expects, read from the sculpted rig. */
export function packCartRig(rig) {
  // The resting stance puts the hips at their modelled height.
  rig.animate(0, false);
  const pivots = cartPivots(rig.group);
  const [, , wheel, cargo, , leg, , head, , arm] = pivots.map(pivot => pivot.position);
  const carrier = pivots[5].parent.position;
  return Float64Array.of(
    wheel.x,
    wheel.y,
    wheel.z,
    cargo.y,
    cargo.z,
    carrier.z,
    leg.x,
    leg.y,
    head.y,
    arm.x,
    arm.y,
  );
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
 * Converts a character mesh into wgpu `WorldIn` vertex/index buffers, one for each
 * dye the wearer chooses the colour of. Eyes, buttons and leather form a lot of their own.
 */
export function splitRichGeometryByDye(mesh, textureLayer, opts = {}) {
  const g = mesh?.geometry;
  const pos = g?.attributes?.position;
  if (!pos || !pos.count) return [];

  const { verts } = richGeometry([[mesh, null]], textureLayer);
  const vertCount = pos.count;

  if (opts.emissiveGlass) {
    const u32 = new Uint32Array(verts.buffer, verts.byteOffset, verts.length);
    for (let j = 0; j < vertCount; j++) {
      const d = j * 12;
      // Lantern glass vertices are bright (0xffffff * windowGlow); cap & base are dark metal (0x4b4238).
      if (verts[d + 8] > 0.35) u32[d + 11] = ((u32[d + 11] & 0xff00ffff) | (100 << 16)) >>> 0;
    }
  }

  const index = g.index?.array ?? Uint32Array.from({ length: vertCount }, (_, i) => i);
  const dye = g.attributes.dye;
  const lots = new Map();
  for (let i = 0; i + 2 < index.length; i += 3) {
    const lot = dye ? dye.getX(index[i]) : 1;
    let corners = lots.get(lot);
    if (!corners) lots.set(lot, (corners = []));
    corners.push(index[i], index[i + 1], index[i + 2]);
  }
  return [...lots].map(([lot, corners]) => ({ dye: lot, ...compactRichMesh(verts, corners) }));
}

function makeBatch(key, meshData, initialCapacity = 8) {
  return {
    key,
    verts: meshData.verts,
    indices: meshData.indices,
    data: new Float32Array(initialCapacity * INSTANCE_FLOATS),
    // Where each instance's matrix starts in the transforms from Rust.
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

function pushInstance(batch, source, rgb) {
  const index = reserveInstance(batch, rgb);
  batch.sources[index] = source;
}

function fillMatrices(batches, transforms) {
  for (let b = 0; b < batches.length; b++) {
    const { count, data, sources } = batches[b];
    for (let i = 0; i < count; i++) {
      const o = i * INSTANCE_FLOATS;
      const source = sources[i];
      for (let k = 0; k < 16; k++) data[o + k] = transforms[source + k];
    }
  }
}

function growRows(rows) {
  const grown = new Float64Array(rows.length * 2);
  grown.set(rows);
  return grown;
}

export { linearRgbFromHex };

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

  let residentArt = null;
  let residentRig = null;
  const residentBatches = [];

  let fleetRef = null;
  let cartRig = null;
  const cartBatches = [];

  const colorCache = new Map();
  const linearRgb = hex => {
    let rgb = colorCache.get(hex);
    if (!rgb) {
      rgb = linearRgbFromHex(hex);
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
  let cartInputs = new Float64Array(Math.max(1, maxCarts) * CART_INPUT_FLOATS);
  let bulkRanges = new Uint32Array(128);
  let bulkPoses = new Float32Array(256 * INSTANCE_FLOATS);
  let walkerCount = 0;
  let cartCount = 0;
  let activeMaxWalkers = maxWalkers;
  let activeMaxCarts = maxCarts;
  let activeWalkerRange = walkerRange;
  let activeWalkerFocusRange = walkerFocusRange;
  let activeCartRange = cartRange;

  function releaseBatches(list) {
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.uploaded) viewer.remove_instanced(b.key);
      freeKeys.push(b.key);
    }
    list.length = 0;
  }

  function registerPart(geometry, material, capacity, opts) {
    return splitRichGeometryByDye({ geometry, material }, textureLayer, opts).map(lot => {
      const batch = makeBatch(allocKey(), lot, capacity);
      residentBatches.push(batch);
      return { dye: lot.dye, batch };
    });
  }

  function syncResidentRig(art) {
    if (residentArt === art) return;
    releaseBatches(residentBatches);
    residentArt = art;
    residentRig = null;
    if (!art || typeof computePose !== "function" || typeof viewer.pose_walkers !== "function") return;

    const dress = geos => sewParts(geos, art.matBank);
    const fine = dress(art.geos);
    residentRig = { fine, rough: art.rough ? dress(art.rough) : fine };
  }

  function sewParts(geos, mats) {
    const all = (list, material, capacity) => list.map(g => registerPart(g, material, capacity));
    return {
      legs: all(geos.legs, mats.cloth, 32),
      torsos: all(geos.torsos, mats.cloth, 16),
      necks: all(geos.necks, mats.cloth, 32),
      arms: geos.arms.map(pair => all(pair, mats.cloth, 16)),
      heads: all(geos.heads, mats.skin, 32),
      hairs: all(geos.hairs, mats.hair, 16),
      hats: all(geos.hats, mats.cloth, 16),
      basket: registerPart(geos.basket, mats.cloth, 24),
      sack: registerPart(geos.sack, mats.cloth, 24),
      satchel: registerPart(geos.satchel, mats.cloth, 24),
      lantern: registerPart(geos.lantern, mats.lanternGlow, 24, { emissiveGlass: true }),
    };
  }

  function syncCartRig(fleet) {
    if (fleetRef === fleet) return;
    releaseBatches(cartBatches);
    fleetRef = fleet;
    cartRig = null;
    if (typeof viewer.pose_carts !== "function") return;
    if (!fleet?.rig || !Array.isArray(fleet.batchDefs) || !Array.isArray(fleet.slots)) return;

    const byKey = new Map();
    for (let i = 0; i < fleet.batchDefs.length; i++) {
      const def = fleet.batchDefs[i];
      if (!def?.geometry || !def.material || Array.isArray(def.material)) continue;
      const cap = Math.max(8, 8 * (def.perCartMultiplier ?? 1));
      const load = geometry => {
        const baked = richGeometry([[{ geometry, material: def.material }, geometry.index?.array ?? null]], textureLayer);
        if (!baked.indices.length) return null;
        const batch = makeBatch(allocKey(), baked, cap);
        cartBatches.push(batch);
        return batch;
      };
      const rough = load(def.geometry);
      if (!rough) continue;
      byKey.set(def.key, { rough, fine: rough, dress: def.geometry.userData?.fine && (() => load(def.geometry.userData.fine())) });
    }
    for (const batches of byKey.values()) if (batches.dress) batches.fine = batches.dress();

    const pivots = cartPivots(fleet.rig.group);
    const slots = [];
    for (let i = 0; i < fleet.slots.length; i++) {
      const slot = fleet.slots[i];
      const batches = byKey.get(slot.batchKey);
      if (!batches) continue;
      // Meshes keep no offset of their own, so each one moves with its innermost pivot.
      // Nested pivots come later in the part order.
      let part = 0;
      for (const ancestor of slot.ancestors) part = Math.max(part, pivots.indexOf(ancestor));
      slots.push({ offset: part * 16, ancestors: slot.ancestors, rough: batches.rough, fine: batches.fine });
    }

    if (!slots.length) {
      releaseBatches(cartBatches);
      return;
    }

    cartRig = { rig: fleet.rig, rigInput: packCartRig(fleet.rig), slots, loads: new Map() };
  }

  function pushPart(part, source, appearance) {
    for (let i = 0; i < part.length; i++) {
      const color = appearance[DYE_COLORS[part[i].dye]];
      pushInstance(part[i].batch, source, color === undefined ? WHITE_RGB : linearRgb(color));
    }
  }

  function begin(r) {
    syncResidentRig(r.crowd?.art ?? null);
    syncCartRig(r.fleet ?? null);
    const budget = r.qualityProfile?.detailCharacters ?? 1;
    if (budget <= 0) {
      activeMaxWalkers = 0;
      activeMaxCarts = 0;
      activeWalkerRange = 0;
      activeWalkerFocusRange = 0;
      activeCartRange = 0;
    } else if (budget < 1) {
      activeMaxWalkers = Math.max(1, Math.round(maxWalkers * budget));
      activeMaxCarts = Math.max(1, Math.round(maxCarts * budget));
      activeWalkerRange = Math.min(walkerRange, 10);
      activeWalkerFocusRange = Math.min(walkerFocusRange, 10);
      activeCartRange = Math.min(cartRange, 12);
    } else {
      activeMaxWalkers = maxWalkers;
      activeMaxCarts = maxCarts;
      activeWalkerRange = walkerRange;
      activeWalkerFocusRange = walkerFocusRange;
      activeCartRange = cartRange;
    }
    walkerCount = 0;
    cartCount = 0;
    for (let i = 0; i < residentBatches.length; i++) residentBatches[i].count = 0;
    for (let i = 0; i < cartBatches.length; i++) cartBatches[i].count = 0;
  }

  function walkerRangeSq(r) {
    const dist = r.street?.focus ? activeWalkerFocusRange : activeWalkerRange;
    return dist * dist;
  }

  function cartRangeSq() {
    return activeCartRange * activeCartRange;
  }

  function canAddWalker() {
    return residentRig !== null && walkerCount < activeMaxWalkers;
  }

  function canAddCart() {
    return cartRig !== null && cartCount < activeMaxCarts;
  }

  function addWalker(agent, groundY, scheduled, trader, distSq = 0) {
    if (!residentRig) return false;
    const rr = distSq < FINE_RANGE_SQ ? residentRig.fine : residentRig.rough;
    const walker = walkerCount++;

    const app = agent.appearance;
    const width = app.buildScale * (scheduled ? 0.62 : 1);
    computePose(agent, pose, trader);

    const i = walker * WALKER_INPUT_FLOATS;
    if (i === walkerInputs.length) walkerInputs = growRows(walkerInputs);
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
    const arms = rr.arms[SLEEVES[app.torsoStyle] ?? 0];
    pushPart(rr.legs[0], o + LEFT_LEG * 16, app);
    pushPart(rr.legs[1], o + RIGHT_LEG * 16, app);
    pushPart(rr.torsos[app.torsoStyle] ?? rr.torsos[0], o + TORSO * 16, app);
    if (rr.necks[app.neckStyle]) pushPart(rr.necks[app.neckStyle], o + COLLAR * 16, app);
    pushPart(arms[0], o + LEFT_ARM * 16, app);
    pushPart(arms[1], o + RIGHT_ARM * 16, app);
    if (PROP_CODES[agent.prop]) pushPart(rr[agent.prop], o + PROP * 16, app);
    pushPart(rr.heads[app.headStyle] ?? rr.heads[0], o + HEAD * 16, app);
    pushPart(rr.hairs[app.hairStyle] ?? rr.hairs[0], o + HEAD * 16, app);
    if (rr.hats[app.hatStyle]) pushPart(rr.hats[app.hatStyle], o + HEAD * 16, app);

    return true;
  }

  // Only the meshes for this load. The rig decides once per cargo type which ones show.
  function loadSlots(cr, good) {
    let slots = cr.loads.get(good);
    if (!slots) {
      cr.rig.setCargo(good);
      slots = cr.slots.filter(slot => slot.ancestors.every(ancestor => ancestor.visible));
      cr.loads.set(good, slots);
    }
    return slots;
  }

  function addCart(x, y, z, yaw, cargoGood, phase, scale, moving, carrierLift = 0, distSq = 0) {
    const cr = cartRig;
    if (!cr) return false;
    const cart = cartCount++;

    const i = cart * CART_INPUT_FLOATS;
    if (i === cartInputs.length) cartInputs = growRows(cartInputs);
    const d = cartInputs;
    d[i] = x;
    d[i + 1] = y;
    d[i + 2] = z;
    d[i + 3] = yaw;
    d[i + 4] = scale;
    d[i + 5] = phase;
    d[i + 6] = moving ? 1 : 0;
    d[i + 7] = carrierLift;

    const o = cart * CART_TRANSFORM_FLOATS;
    const slots = loadSlots(cr, cargoGood ?? null);
    const close = distSq < FINE_RANGE_SQ;
    for (let s = 0; s < slots.length; s++) {
      pushInstance(close ? slots[s].fine : slots[s].rough, o + slots[s].offset, WHITE_RGB);
    }
    return true;
  }

  function composeMatrices() {
    if (walkerCount > 0) {
      const inputs = walkerInputs.subarray(0, walkerCount * WALKER_INPUT_FLOATS);
      fillMatrices(residentBatches, viewer.pose_walkers(inputs, rigInput));
    }
    if (cartCount > 0) {
      const inputs = cartInputs.subarray(0, cartCount * CART_INPUT_FLOATS);
      fillMatrices(cartBatches, viewer.pose_carts(inputs, cartRig.rigInput));
    }
  }

  function commit() {
    composeMatrices();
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
    residentArt = null;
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
