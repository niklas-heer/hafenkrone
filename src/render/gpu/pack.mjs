import { identity, product, shadowView, sphereInPlanes } from "./transforms.mjs";
export const LIVE_FRAME_FLOATS = 120;
export const SHADOW_MAP_SIZE = 2048;
export const FIGURE_STRIDE = 12;
export const MAX_LOCAL_RESIDENTS = 96;

const PROP_CODE = { none: 0, basket: 1, sack: 2, satchel: 3, lantern: 4 };

const CARGO_STYLE = {
  wood: [0x7a5230, 0x5c3a1e, 1.0],
  fish: [0x9a754c, 0x4f789a, 0.95],
  wool: [0xd8d2c2, 0xf2ede0, 1.15],
  cloth: [0xb8463a, 0xd4a448, 1.05],
  tools: [0x4f555c, 0xc99c3c, 0.9],
  grain: [0xcfa144, 0xe5be5c, 1.1],
  flour: [0xe6decb, 0xf6f1e4, 1.05],
  bread: [0xb88b52, 0x9c5a2c, 0.95],
  ore: [0x4b4e54, 0x6a6e76, 0.95],
  apples: [0x9a7248, 0xb8382e, 0.95],
  cider: [0x8f6239, 0xc89a42, 1.05],
};

export const COMMUTER_COATS = [0x2a6676, 0xa83b2a, 0x457348, 0xc98b34, 0x5f4276, 0x366094];
export const COMMUTER_SKINS = [0xf2ccb0, 0xe7bc98, 0xd8a37c, 0xf6d8be, 0xc98e67];
export const COMMUTER_HATS = [0x4b3322, 0x7a5432, 0xc89b52, 0x3e4d5e, 0x6e4d30, 0x8b4236];
export const COMMUTER_LEGS = [0x4c3a2c, 0x3b383c, 0x5d4530, 0x364352];

/** Someone far away has dark, brown, fair or grey hair (0 to 3). */
function hairTone(rgb) {
  const r = rgb >> 16, b = rgb & 0xff;
  if (r > 120 && r - b < 45) return 3;
  return r > 150 ? 2 : r > 95 ? 1 : 0;
}

export class FigureBuffer {
  constructor(initialCapacity = 128) {
    this.capacity = initialCapacity;
    this.buf = new ArrayBuffer(initialCapacity * FIGURE_STRIDE * 4);
    this.f32 = new Float32Array(this.buf);
    this.u32 = new Uint32Array(this.buf);
    this.count = 0;
  }

  reset() {
    this.count = 0;
  }

  grow(minCapacity) {
    let next = this.capacity;
    while (next < minCapacity) next *= 2;
    const buf = new ArrayBuffer(next * FIGURE_STRIDE * 4);
    const f32 = new Float32Array(buf);
    f32.set(this.f32.subarray(0, this.count * FIGURE_STRIDE));
    this.capacity = next;
    this.buf = buf;
    this.f32 = f32;
    this.u32 = new Uint32Array(buf);
  }

  pushWalker(
    x,
    y,
    z,
    yaw,
    widthScale,
    heightScale,
    gaitPhase,
    strideAmp,
    garmentRgb,
    skinRgb,
    hatRgb,
    legRgb,
    propCode,
    hasHat,
    headYaw,
    propTint,
    torsoStyle = 0,
    hatStyle = 0,
    hairRgb = 0x46301f,
    beard = false,
  ) {
    if (this.count >= this.capacity) this.grow(this.count + 1);
    const o = this.count++ * FIGURE_STRIDE;
    const { f32, u32 } = this;
    f32[o] = x;
    f32[o + 1] = y;
    f32[o + 2] = z;
    f32[o + 3] = yaw;
    f32[o + 4] = widthScale;
    f32[o + 5] = heightScale;
    f32[o + 6] = gaitPhase;
    f32[o + 7] = strideAmp;
    // Clamp top bytes to <= 0x7e (bit 30 = 0 on RGB+flags words) so packed u32 values never produce NaN patterns via Float32Array.
    const headU7 = Math.max(0, Math.min(126, Math.round((headYaw / 0.9 + 0.5) * 126)));
    const tintU7 = propTint & 0x7e;
    const hair = hairTone(hairRgb);
    u32[o + 8] = (
      (garmentRgb & 0xffffff) |
      ((propCode & 7) << 24) |
      ((hasHat & 1) << 27) |
      ((torsoStyle & 3) << 28)
    ) >>> 0;
    u32[o + 9] = ((skinRgb & 0xffffff) | (headU7 << 24)) >>> 0;
    u32[o + 10] = ((hatRgb & 0xffffff) | ((hatStyle & 7) << 24) | (((torsoStyle >> 2) & 1) << 27) |
      ((beard ? 1 : 0) << 28) | ((hair & 1) << 29) | ((hair >> 1) << 31)) >>> 0;
    u32[o + 11] = ((legRgb & 0xffffff) | (tintU7 << 24)) >>> 0;
  }

  pushCart(x, y, z, yaw, scale, wheelPhase, movingAmp, cargoGood, carrierLift = 0, coatRgb = 0x3f6e99, skinRgb = 0xe7bc98) {
    if (this.count >= this.capacity) this.grow(this.count + 1);
    const o = this.count++ * FIGURE_STRIDE;
    const { f32, u32 } = this;
    const style = cargoGood ? CARGO_STYLE[cargoGood] ?? CARGO_STYLE.wood : null;
    // Pack signed world-space carrierLift in [-0.25, +0.25] into top byte of colors.y (127 = 0.0, capped at 254 to avoid NaN)
    const liftByte = Math.max(0, Math.min(254, Math.round(((carrierLift + 0.25) / 0.5) * 254)));
    f32[o] = x;
    f32[o + 1] = y;
    f32[o + 2] = z;
    f32[o + 3] = yaw;
    f32[o + 4] = scale;
    f32[o + 5] = wheelPhase;
    f32[o + 6] = movingAmp;
    f32[o + 7] = style ? style[2] : 0;
    u32[o + 8] = (style ? ((style[0] & 0xffffff) | (1 << 24)) : 0) >>> 0;
    u32[o + 9] = (((style ? style[1] & 0xffffff : 0) | (liftByte << 24))) >>> 0;
    u32[o + 10] = (coatRgb & 0xffffff) >>> 0;
    u32[o + 11] = (skinRgb & 0xffffff) >>> 0;
  }

  view() {
    return this.f32.subarray(0, this.count * FIGURE_STRIDE);
  }
}

/** Reuses a cached Float32Array for static fixture markers and appends active overlay pads without per-frame allocations. */
export class ItemsBuffer {
  constructor(initialFloats = 128) {
    this.cachedRef = null;
    this.cachedF32 = new Float32Array(0);
    this.scratch = new Float32Array(initialFloats);
  }

  pack(fixtures, overlayChildren) {
    if (this.cachedRef !== fixtures) {
      this.cachedRef = fixtures;
      this.cachedF32 = new Float32Array(fixtures);
    }
    const childCount = overlayChildren ? overlayChildren.length : 0;
    if (childCount === 0) return this.cachedF32;

    let overlayCount = 0;
    for (let i = 0; i < childCount; i++) {
      if (overlayChildren[i].geometry?.type === "PlaneGeometry") overlayCount++;
    }
    if (overlayCount === 0) return this.cachedF32;

    const baseLen = this.cachedF32.length;
    const needed = baseLen + overlayCount * 4;
    if (this.scratch.length < needed) {
      let next = Math.max(64, this.scratch.length);
      while (next < needed) next *= 2;
      this.scratch = new Float32Array(next);
    }
    const out = this.scratch;
    if (baseLen) out.set(this.cachedF32, 0);
    let o = baseLen;
    for (let i = 0; i < childCount; i++) {
      const m = overlayChildren[i];
      if (m.geometry?.type !== "PlaneGeometry") continue;
      const { x, y, z } = m.position;
      out[o++] = x;
      out[o++] = y;
      out[o++] = z;
      out[o++] = m.material.color.g > m.material.color.r ? 3 : 4;
    }
    return out.subarray(0, o);
  }
}

/** Reusable flat buffer of feathered ground contact shadow ovals `(x, y, z, rx, rz, yaw, opacity)`. */
export class ContactShadowBuffer {
  constructor(initialCapacity = 192) {
    this.capacity = initialCapacity;
    this.data = new Float32Array(initialCapacity * 7);
    this.count = 0;
  }

  reset() {
    this.count = 0;
  }

  push(x, y, z, rx, rz, yaw = 0, opacity = 0.28) {
    if (this.count >= this.capacity) {
      const next = this.capacity * 2;
      const grown = new Float32Array(next * 7);
      grown.set(this.data);
      this.data = grown;
      this.capacity = next;
    }
    const o = this.count++ * 7;
    const d = this.data;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = rx;
    d[o + 4] = rz;
    d[o + 5] = yaw;
    d[o + 6] = opacity;
  }
}

/** Direct-mapped per-slot terrain height cache so compacted visible walkers stay cache-hot. */
export class WalkerHeightCache {
  constructor(initialCapacity = 512) {
    this.terrainRef = null;
    this.roadVersion = -1;
    let cap = 1;
    while (cap < initialCapacity) cap *= 2;
    this.capacity = cap;
    this.mask = cap - 1;
    this.slot = new Int32Array(cap).fill(-1);
    this.x = new Float64Array(cap);
    this.z = new Float64Array(cap);
    this.y = new Float64Array(cap);
  }

  prepare(terrainRef, minLength = 0, roadVersion = 0) {
    if (this.terrainRef !== terrainRef || this.roadVersion !== roadVersion) {
      this.terrainRef = terrainRef;
      this.roadVersion = roadVersion;
      this.slot.fill(-1);
    }
    if (minLength > this.capacity) {
      let next = this.capacity;
      while (next < minLength) next *= 2;
      const nSlot = new Int32Array(next).fill(-1);
      const nx = new Float64Array(next);
      const nz = new Float64Array(next);
      const ny = new Float64Array(next);
      const nextMask = next - 1;
      for (let i = 0; i < this.capacity; i++) {
        const s = this.slot[i];
        if (s < 0) continue;
        const h = s & nextMask;
        nSlot[h] = s;
        nx[h] = this.x[i];
        nz[h] = this.z[i];
        ny[h] = this.y[i];
      }
      this.capacity = next;
      this.mask = nextMask;
      this.slot = nSlot;
      this.x = nx;
      this.z = nz;
      this.y = ny;
    }
  }
}

export function packLiveWalkers(r, walkers, heightCache = null, detail = null, trader = undefined, contactShadows = null) {
  if (r.crowd?.group && !r.crowd.group.visible) return;
  const agents = r.pedestrians;
  const inView = r.walkerInView;
  const camPlanes = inView ? r.camFrustum?.planes : null;
  const shdPlanes = inView ? r.shadowFrustum?.planes : null;
  const useInlineFrustum = Boolean(camPlanes && shdPlanes && camPlanes.length === 6 && shdPlanes.length === 6);
  let cSlot = null, cxArr = null, czArr = null, cyArr = null, cMask = 0;
  if (heightCache) {
    heightCache.prepare(r.terrainRig ?? null, agents.length, r.roadTopologyVersion ?? 0);
    cSlot = heightCache.slot;
    cxArr = heightCache.x;
    czArr = heightCache.z;
    cyArr = heightCache.y;
    cMask = heightCache.mask;
  }
  const camPos = (detail || contactShadows) ? r.camera?.position ?? null : null;
  const detailRangeSq = detail ? detail.walkerRangeSq(r) : 0;
  const shadowRangeSq = 34 * 34;
  const focusWalkerId = detail ? r.street?.focus?.walkerId : undefined;
  const focusSlot = focusWalkerId !== undefined ? MAX_LOCAL_RESIDENTS + focusWalkerId : -1;
  let focusIndex = -1;
  if (focusSlot >= 0) {
    for (let i = MAX_LOCAL_RESIDENTS; i < agents.length; i++) {
      if (agents[i].slot === focusSlot) {
        focusIndex = i;
        break;
      }
    }
  }
  for (let order = focusIndex < 0 ? 0 : -1; order < agents.length; order++) {
    if (order === focusIndex && order >= 0) continue;
    const i = order < 0 ? focusIndex : order;
    const p = agents[i];
    if (!p.active || p.activity === "indoors") continue;
    const scheduled = i >= MAX_LOCAL_RESIDENTS;
    const px = p.x;
    const pz = p.z;
    if (useInlineFrustum) {
      if (!sphereInPlanes(camPlanes, px, 1.0, pz, -2.5) && !sphereInPlanes(shdPlanes, px, 1.0, pz, -2.5)) {
        continue;
      }
    }
    let y;
    if (cxArr) {
      const key = p.slot ?? i;
      const h = key & cMask;
      if (cSlot[h] === key && cxArr[h] === px && czArr[h] === pz) {
        y = cyArr[h];
      } else {
        y = r.walkingHeight(px, pz);
        cSlot[h] = key;
        cxArr[h] = px;
        czArr[h] = pz;
        cyArr[h] = y;
      }
    } else {
      y = r.walkingHeight(px, pz);
    }
    if (useInlineFrustum) {
      const cy = y + 0.4;
      if (!sphereInPlanes(camPlanes, px, cy, pz, -0.95)) {
        if (!sphereInPlanes(shdPlanes, px, cy, pz, -0.95) || !inView(px, y, pz)) continue;
      }
    } else if (inView && !inView(px, y, pz)) {
      continue;
    }
    let distSq = Infinity;
    if (camPos) {
      const dx = camPos.x - px;
      const dy = camPos.y - y;
      const dz = camPos.z - pz;
      distSq = dx * dx + dy * dy + dz * dz;
    }
    if (detail && detail.canAddWalker()) {
      const isFocused = i === focusIndex;
      const near = isFocused || distSq <= detailRangeSq;
      if (near && detail.addWalker(p, y, scheduled, trader, distSq)) {
        if (contactShadows) {
          const w = p.appearance.buildScale * (scheduled ? 0.62 : 1);
          contactShadows.push(px, y + 0.005, pz, 0.21 * w, 0.23 * w, p.yaw, 0.26);
        }
        continue;
      }
    }
    const app = p.appearance;
    const widthScale = app.buildScale * (scheduled ? 0.62 : 1.0);
    const heightScale = app.heightScale * (scheduled ? 0.64 : 1.0);
    if (contactShadows && distSq <= shadowRangeSq) {
      contactShadows.push(px, y + 0.005, pz, 0.20 * widthScale, 0.22 * widthScale, p.yaw, 0.23);
    }
    const strideAmp = p.activity === "walking" ? Math.min(1.0, p.speed * 0.65) : 0.0;
    const propCode = PROP_CODE[p.prop] ?? 0;
    const hasHat = app.hatStyle !== null && app.hatStyle !== undefined ? 1 : 0;
    const hatRgb = hasHat ? app.hatColor : app.hairColor;
    walkers.pushWalker(
      px,
      y,
      pz,
      p.yaw,
      widthScale,
      heightScale,
      p.gaitPhase,
      strideAmp,
      // A shirt is all there is to see of a labourer, and a shawl hides more than the legs.
      app.torsoStyle === 0 ? app.shirtColor ?? app.garmentColor : app.garmentColor,
      app.skinColor,
      hatRgb,
      app.torsoStyle === 6 ? app.trimColor : app.legColor,
      propCode,
      hasHat,
      p.headYaw ?? 0,
      p.seed & 0x7e,
      app.torsoStyle ?? 0,
      hasHat ? (app.hatStyle ?? 0) : 0,
      app.hairColor,
      app.hairStyle === 3 || app.hairStyle === 6,
    );
  }
}

export function packLiveCarts(r, state, seconds, carts, cartMeta, detail = null, contactShadows = null) {
  const street = r.street;
  const entries = r.carrierEntries;
  const camPos = (detail || contactShadows) ? r.camera?.position ?? null : null;
  const detailRangeSq = detail ? detail.cartRangeSq(r) : 0;
  const shadowRangeSq = 36 * 36;
  const camPlanes = detail ? r.camFrustum?.planes : null;
  const shdPlanes = detail ? r.shadowFrustum?.planes : null;
  const useInlineFrustum = Boolean(camPlanes && shdPlanes && camPlanes.length === 6 && shdPlanes.length === 6);

  const sampleGround = (gx, gz) => (r.walkingHeight ? r.walkingHeight(gx, gz) : r.sampleOverlayY(gx, gz, 0.058));
  const sampleCartHeights = (x, z, yaw, scale) => {
    const sy = Math.sin(yaw);
    const cy = Math.cos(yaw);
    const axleX = x + sy * 0.14 * scale;
    const axleZ = z + cy * 0.14 * scale;
    const carrierX = x - sy * 0.44 * scale;
    const carrierZ = z - cy * 0.44 * scale;
    const axleY = sampleGround(axleX, axleZ);
    const carrierY = sampleGround(carrierX, carrierZ);
    return { axleX, axleZ, axleY, carrierX, carrierZ, carrierY, carrierLift: carrierY - axleY };
  };

  const pushCartContact = (h, yaw, scale) => {
    if (!contactShadows) return;
    // Place cart wheel shadow and carrier boot shadow on their own independent surfaces
    contactShadows.push(h.axleX, h.axleY + 0.005, h.axleZ, 0.34 * scale, 0.40 * scale, yaw, 0.26);
    contactShadows.push(h.carrierX, h.carrierY + 0.005, h.carrierZ, 0.20 * scale, 0.22 * scale, yaw, 0.24);
  };

  const emitCart = (x, z, yaw, scale, wheelPhase, moving, cargoGood, radius) => {
    const h = sampleCartHeights(x, z, yaw, scale);
    const y = h.axleY;
    let distSq = Infinity;
    if (camPos) {
      const dx = camPos.x - x;
      const dy = camPos.y - y;
      const dz = camPos.z - z;
      distSq = dx * dx + dy * dy + dz * dz;
    }
    if (detail && camPos && detail.canAddCart()) {
      if (distSq <= detailRangeSq) {
        const cy = y + 0.24;
        const visible =
          !useInlineFrustum ||
          sphereInPlanes(camPlanes, x, cy, z, -radius) ||
          sphereInPlanes(shdPlanes, x, cy, z, -radius);
        if (!visible) return;
        if (detail.addCart(x, y, z, yaw, cargoGood, wheelPhase, scale, moving, h.carrierLift, distSq)) {
          pushCartContact(h, yaw, scale);
          return;
        }
      }
    }
    if (distSq <= shadowRangeSq) pushCartContact(h, yaw, scale);
    carts.pushCart(x, y, z, yaw, scale, wheelPhase, moving ? 1.0 : 0.0, cargoGood, h.carrierLift);
  };

  if (street) {
    const streetCarts = street.carts;
    if (streetCarts) {
      const doneFraction = street.cartFraction >= 1;
      for (let i = 0; i < streetCarts.length; i++) {
        const c = streetCarts[i];
        if (c.arrived && doneFraction) continue;
        const entry = entries.get(c.id);
        if (!entry) continue;
        const yaw = entry.displayYaw;
        const x = entry.displayX + Math.sin(yaw) * 0.075;
        const z = entry.displayZ + Math.cos(yaw) * 0.075;
        emitCart(x, z, yaw, 0.78 * (entry.size ?? 1), entry.moveElapsed, !c.stationary, c.cargo ?? null, 0.76);
      }
      return;
    }

    cartMeta.clear();
    for (let i = 0; i < state.carts.length; i++) {
      const c = state.carts[i];
      cartMeta.set(c.id, c);
    }
    for (const [id, entry] of entries) {
      const c = cartMeta.get(id);
      const yaw = entry.displayYaw;
      const x = entry.displayX + Math.sin(yaw) * 0.075;
      const z = entry.displayZ + Math.cos(yaw) * 0.075;
      emitCart(x, z, yaw, 0.78, entry.moveElapsed, false, c && c.amount > 0 ? c.good : null, 0.76);
    }
    return;
  }

  cartMeta.clear();
  for (let i = 0; i < state.carts.length; i++) {
    const c = state.carts[i];
    cartMeta.set(c.id, c);
  }
  for (const [id, entry] of entries) {
    const c = cartMeta.get(id);
    const carrying = Boolean(
      c &&
      c.amount > 0 &&
      ((c.role === "collect" && c.state === "to_home") || (c.role !== "collect" && c.state === "to_target")),
    );
    const x = entry.displayX;
    const z = entry.displayZ;
    emitCart(x, z, entry.displayYaw, 1.0, seconds + id, true, carrying ? c.good : null, 1.4);
  }
}

function setVec4(arr, offset, x, y, z, w) {
  arr[offset] = x;
  arr[offset + 1] = y;
  arr[offset + 2] = z;
  arr[offset + 3] = w;
}

function setColor4(arr, offset, color, w) {
  arr[offset] = color.r;
  arr[offset + 1] = color.g;
  arr[offset + 2] = color.b;
  arr[offset + 3] = w;
}

// The point StreetSightline aims at, with its depth along the camera axis.
// The ring already stands on the highest curb beneath it. Zero depth is off.
function packStreetFocus(frame, r, vp) {
  const ring = r.street?.focus && r.followRing?.visible ? r.followRing.position : null;
  if (!ring) {
    setVec4(frame, 116, 0, 0, 0, 0);
    return;
  }
  const y = ring.y + 0.19;
  setVec4(frame, 116, ring.x, y, ring.z, vp[3] * ring.x + vp[7] * y + vp[11] * ring.z + vp[15]);
}

export function createFramePacker() {
  const lightView = identity();
  return function fillLiveFrame(frame, r, state, seconds, textureLayer) {
    // The host updates the camera once, before visibility and picking.
    const {camera: cam, sun, daylight: d} = r;
    product(frame, cam.projectionMatrix.elements, cam.matrixWorldInverse.elements);
    product(frame, cam.matrixWorld.elements, cam.projectionMatrixInverse.elements, 16);
    const texelX = shadowView(lightView, sun, state.mapWidth, state.mapHeight, SHADOW_MAP_SIZE);
    product(frame, sun.shadow.camera.projectionMatrix.elements, lightView, 32);
    const sunDx = sun.position.x - sun.target.position.x;
    const sunDy = sun.position.y - sun.target.position.y;
    const sunDz = sun.position.z - sun.target.position.z;
    const sunLen = Math.hypot(sunDx, sunDy, sunDz) || 1;

    const fillPos = r.reflected?.position ?? d.fillPosition;
    const fillLen = Math.hypot(fillPos.x, fillPos.y, fillPos.z) || 1;

    const fogDensity = r.scene?.fog?.density ?? (0.0064 * d.fogDensityScale);
    const shadowSpan = Math.max(20, (sun.shadow.camera.far ?? 110) - (sun.shadow.camera.near ?? 2));
    const shadowNormalBias = texelX * 0.9;
    const shadowBias = Math.min(0.00022, (texelX * 0.4) / shadowSpan);
    const pavingLayer = textureLayer(r.mats?.cobble?.map ?? r.terrainRig?.terrainMesh?.material?.map);
    const waterLayer = textureLayer(r.terrainRig?.waterMesh?.material?.map);
    const seedOffX = ((Math.imul(state.seed, 2654435761) >>> 0) % 1024) * 0.0625;
    const seedOffZ = ((Math.imul(state.seed ^ 0x9e3779b9, 2246822519) >>> 0) % 1024) * 0.0625;

    setVec4(frame, 48, cam.position.x, cam.position.y, cam.position.z, seconds);
    setVec4(frame, 52, sunDx / sunLen, sunDy / sunLen, sunDz / sunLen, sun.intensity);
    setColor4(frame, 56, d.keyColor, d.nightFactor);
    setColor4(frame, 60, d.hemiSky, d.hemiIntensity);
    setColor4(frame, 64, d.hemiGround, r.exposure ?? d.exposure);
    setVec4(frame, 68, fillPos.x / fillLen, fillPos.y / fillLen, fillPos.z / fillLen, d.fillIntensity);
    setColor4(frame, 72, d.fillColor, fogDensity);
    setColor4(frame, 76, d.fogColor, shadowNormalBias);
    setColor4(frame, 80, d.skyHorizon, shadowBias);
    setColor4(frame, 84, d.skyHaze, d.foamOpacityScale);
    setColor4(frame, 88, d.skyZenith, d.skyGlowStrength);
    setColor4(frame, 92, d.skyGlowColor, d.waterEmissiveIntensity);
    setColor4(frame, 96, d.waterTint, pavingLayer);
    setColor4(frame, 100, d.windowEmissive, d.windowEmissiveIntensity);
    setVec4(frame, 104, state.mapWidth, state.mapHeight, seedOffX, seedOffZ);
    setColor4(frame, 108, d.foamColor, waterLayer);
    setColor4(frame, 112, d.waterEmissive, 1.0 / SHADOW_MAP_SIZE);
    packStreetFocus(frame, r, frame);
  };
}

export function resolveCpuMode(search, streets) {
  const params = new URLSearchParams(search);
  const cpuLegacy = params.get("cpu") === "legacy";
  const direct = Boolean(streets) && !cpuLegacy;
  return {
    cpu: direct ? "direct" : "legacy",
    cpuBypass: direct,
    cpuLegacy,
  };
}

export function recordTiming(timing, samples, hostMs, sceneMs, packMs, submitMs) {
  const alpha = samples <= 1 ? 1 : 0.12;
  const blend = (prev, next) => +(prev + (next - prev) * alpha).toFixed(3);
  timing.hostMs = blend(timing.hostMs, hostMs);
  timing.sceneMs = blend(timing.sceneMs, sceneMs);
  timing.packMs = blend(timing.packMs, packMs);
  timing.submitMs = blend(timing.submitMs, submitMs);
}
