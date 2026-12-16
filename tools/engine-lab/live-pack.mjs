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
    u32[o + 8] = (
      (garmentRgb & 0xffffff) |
      ((propCode & 7) << 24) |
      ((hasHat & 1) << 27) |
      ((torsoStyle & 3) << 28)
    ) >>> 0;
    u32[o + 9] = ((skinRgb & 0xffffff) | (headU7 << 24)) >>> 0;
    u32[o + 10] = ((hatRgb & 0xffffff) | ((hatStyle & 3) << 24)) >>> 0;
    u32[o + 11] = ((legRgb & 0xffffff) | (tintU7 << 24)) >>> 0;
  }

  pushCart(x, y, z, yaw, scale, wheelPhase, movingAmp, cargoGood, coatRgb = 0x3f6e99, skinRgb = 0xe7bc98) {
    if (this.count >= this.capacity) this.grow(this.count + 1);
    const o = this.count++ * FIGURE_STRIDE;
    const { f32, u32 } = this;
    const style = cargoGood ? CARGO_STYLE[cargoGood] ?? CARGO_STYLE.wood : null;
    f32[o] = x;
    f32[o + 1] = y;
    f32[o + 2] = z;
    f32[o + 3] = yaw;
    f32[o + 4] = scale;
    f32[o + 5] = wheelPhase;
    f32[o + 6] = movingAmp;
    f32[o + 7] = style ? style[2] : 0;
    u32[o + 8] = (style ? ((style[0] & 0xffffff) | (1 << 24)) : 0) >>> 0;
    u32[o + 9] = (style ? style[1] & 0xffffff : 0) >>> 0;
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

/** Per-slot terrain height cache so stationary/paused walkers skip smoothNoise2D lookups. */
export class WalkerHeightCache {
  constructor(initialCapacity = 512) {
    this.terrainRef = null;
    this.capacity = initialCapacity;
    this.x = new Float64Array(initialCapacity);
    this.z = new Float64Array(initialCapacity);
    this.y = new Float64Array(initialCapacity);
    this.x.fill(Number.NaN);
  }

  prepare(terrainRef, minLength) {
    if (this.terrainRef !== terrainRef) {
      this.terrainRef = terrainRef;
      this.x.fill(Number.NaN);
    }
    if (minLength > this.capacity) {
      let next = this.capacity;
      while (next < minLength) next *= 2;
      const nx = new Float64Array(next);
      const nz = new Float64Array(next);
      const ny = new Float64Array(next);
      nx.fill(Number.NaN);
      nx.set(this.x);
      nz.set(this.z);
      ny.set(this.y);
      this.capacity = next;
      this.x = nx;
      this.z = nz;
      this.y = ny;
    }
  }
}

function sphereInPlanes(planes, x, y, z, negRadius) {
  for (let p = 0; p < 6; p++) {
    const pl = planes[p];
    const n = pl.normal;
    if (n.x * x + n.y * y + n.z * z + pl.constant < negRadius) return false;
  }
  return true;
}

export function packLiveWalkers(r, walkers, heightCache = null, detail = null, trader = undefined) {
  if (r.crowd?.group && !r.crowd.group.visible) return;
  const agents = r.pedestrians;
  const inView = r.walkerInView;
  const camPlanes = inView ? r.camFrustum?.planes : null;
  const shdPlanes = inView ? r.shadowFrustum?.planes : null;
  const useInlineFrustum = Boolean(camPlanes && shdPlanes && camPlanes.length === 6 && shdPlanes.length === 6);
  let cxArr = null, czArr = null, cyArr = null;
  if (heightCache) {
    heightCache.prepare(r.terrainRig ?? null, agents.length);
    cxArr = heightCache.x;
    czArr = heightCache.z;
    cyArr = heightCache.y;
  }
  const camPos = detail ? r.camera?.position ?? null : null;
  const detailRangeSq = detail ? detail.walkerRangeSq(r) : 0;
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
    let y;
    if (cxArr) {
      if (cxArr[i] === px && czArr[i] === pz) {
        y = cyArr[i];
      } else {
        y = r.walkingHeight(px, pz) + (scheduled ? 0.028 : 0);
        cxArr[i] = px;
        czArr[i] = pz;
        cyArr[i] = y;
      }
    } else {
      y = r.walkingHeight(px, pz) + (scheduled ? 0.028 : 0);
    }
    if (useInlineFrustum) {
      const cy = y + 0.4;
      if (!sphereInPlanes(camPlanes, px, cy, pz, -0.95)) {
        if (!sphereInPlanes(shdPlanes, px, cy, pz, -0.95) || !inView(px, y, pz)) continue;
      }
    } else if (inView && !inView(px, y, pz)) {
      continue;
    }
    if (detail && detail.canAddWalker()) {
      const isFocused = i === focusIndex;
      let near = isFocused;
      if (!near && camPos) {
        const dx = camPos.x - px;
        const dy = camPos.y - y;
        const dz = camPos.z - pz;
        near = dx * dx + dy * dy + dz * dz <= detailRangeSq;
      }
      if (near && detail.addWalker(p, y, scheduled, trader)) {
        continue;
      }
    }
    const app = p.appearance;
    const widthScale = app.buildScale * (scheduled ? 0.62 : 1.0);
    const heightScale = app.heightScale * (scheduled ? 0.64 : 1.0);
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
      app.garmentColor,
      app.skinColor,
      hatRgb,
      app.legColor,
      propCode,
      hasHat,
      p.headYaw ?? 0,
      p.seed & 0x7e,
      app.torsoStyle ?? 0,
      hasHat ? (app.hatStyle ?? 0) : 0,
    );
  }
}

export function packLiveCarts(r, state, seconds, carts, cartMeta, detail = null) {
  const street = r.street;
  const entries = r.carrierEntries;
  const camPos = detail ? r.camera?.position ?? null : null;
  const detailRangeSq = detail ? detail.cartRangeSq(r) : 0;
  const camPlanes = detail ? r.camFrustum?.planes : null;
  const shdPlanes = detail ? r.shadowFrustum?.planes : null;
  const useInlineFrustum = Boolean(camPlanes && shdPlanes && camPlanes.length === 6 && shdPlanes.length === 6);

  const emitCart = (x, y, z, yaw, scale, wheelPhase, moving, cargoGood, radius) => {
    if (detail && camPos && detail.canAddCart()) {
      const dx = camPos.x - x;
      const dy = camPos.y - y;
      const dz = camPos.z - z;
      if (dx * dx + dy * dy + dz * dz <= detailRangeSq) {
        const cy = y + 0.24;
        const visible =
          !useInlineFrustum ||
          sphereInPlanes(camPlanes, x, cy, z, -radius) ||
          sphereInPlanes(shdPlanes, x, cy, z, -radius);
        if (!visible) return;
        if (detail.addCart(x, y, z, yaw, cargoGood, wheelPhase, scale, moving)) {
          return;
        }
      }
    }
    carts.pushCart(x, y, z, yaw, scale, wheelPhase, moving ? 1.0 : 0.0, cargoGood);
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
        const y = r.sampleOverlayY ? r.sampleOverlayY(x, z, 0.058) : r.walkingHeight(x, z);
        emitCart(x, y, z, yaw, 0.78, entry.moveElapsed, !c.stationary, c.cargo ?? null, 0.76);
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
      const y = r.sampleOverlayY ? r.sampleOverlayY(x, z, 0.058) : r.walkingHeight(x, z);
      emitCart(x, y, z, yaw, 0.78, entry.moveElapsed, false, c && c.amount > 0 ? c.good : null, 0.76);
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
    const y = r.sampleOverlayY ? r.sampleOverlayY(x, z, 0.05) : r.walkingHeight(x, z);
    emitCart(x, y, z, entry.displayYaw, 1.0, seconds + id, true, carrying ? c.good : null, 1.4);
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
  let vpMat = null;
  let invVpMat = null;
  let lightVp = null;

  return function fillLiveFrame(frame, r, state, seconds, textureLayer) {
    const cam = r.camera;
    cam.updateMatrixWorld();
    if (!vpMat) {
      vpMat = cam.projectionMatrix.clone();
      invVpMat = cam.projectionMatrix.clone();
      lightVp = cam.projectionMatrix.clone();
    }
    vpMat.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    invVpMat.copy(vpMat).invert();
    frame.set(vpMat.elements, 0);
    frame.set(invVpMat.elements, 16);

    // Sync directional shadow camera from Three.js sun light & snap to shadow texels
    // so shadow edges stay steady while panning.
    const sun = r.sun;
    const sc = sun.shadow.camera;
    sun.updateMatrixWorld(true);
    sun.target.updateMatrixWorld(true);
    sun.shadow.updateMatrices(sun);

    const axes = sc.matrixWorld.elements;
    const ax = state.mapWidth * 0.5;
    const az = state.mapHeight * 0.5;
    const texelX = (sc.right - sc.left) / SHADOW_MAP_SIZE;
    const texelY = (sc.top - sc.bottom) / SHADOW_MAP_SIZE;
    const origPosX = sun.position.x, origPosY = sun.position.y, origPosZ = sun.position.z;
    const origTgtX = sun.target.position.x, origTgtY = sun.target.position.y, origTgtZ = sun.target.position.z;
    for (let i = 0; i <= 4; i += 4) {
      const texel = i === 0 ? texelX : texelY;
      const x = axes[i], y = axes[i + 1], z = axes[i + 2];
      const offset = (sun.position.x - ax) * x + (sun.position.y - 0) * y + (sun.position.z - az) * z;
      const shift = Math.round(offset / texel) * texel - offset;
      sun.position.x += shift * x;
      sun.position.y += shift * y;
      sun.position.z += shift * z;
      sun.target.position.x += shift * x;
      sun.target.position.y += shift * y;
      sun.target.position.z += shift * z;
    }
    sun.updateMatrixWorld(true);
    sun.target.updateMatrixWorld(true);
    sun.shadow.updateMatrices(sun);
    lightVp.multiplyMatrices(sc.projectionMatrix, sc.matrixWorldInverse);
    frame.set(lightVp.elements, 32);
    // Restore sun positions so Three.js state stays untouched
    sun.position.set(origPosX, origPosY, origPosZ);
    sun.target.position.set(origTgtX, origTgtY, origTgtZ);

    const d = r.daylight;
    const sunDx = origPosX - origTgtX;
    const sunDy = origPosY - origTgtY;
    const sunDz = origPosZ - origTgtZ;
    const sunLen = Math.hypot(sunDx, sunDy, sunDz) || 1;

    const fillPos = r.reflected?.position ?? d.fillPosition;
    const fillLen = Math.hypot(fillPos.x, fillPos.y, fillPos.z) || 1;

    const fogDensity = r.scene?.fog?.density ?? (0.0064 * d.fogDensityScale);
    const shadowNormalBias = texelX * 1.45;
    const shadowBias = 0.00035;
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
    packStreetFocus(frame, r, vpMat.elements);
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
