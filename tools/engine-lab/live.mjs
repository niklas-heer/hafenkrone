import init, { init_view } from "../../.lab/engine-lab/pkg/harbor_probe.js";
import { TICK_MS } from "../../src/engine/buildings.ts";
import { districtView } from "./crowd/view.mjs";
import { stream } from "./scene.mjs";

const LIVE_FRAME_FLOATS = 116;
const SHADOW_MAP_SIZE = 2048;
const FIGURE_STRIDE = 12;
const MAX_LOCAL_RESIDENTS = 96;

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

const COMMUTER_COATS = [0x2a6676, 0xa83b2a, 0x457348, 0xc98b34, 0x5f4276, 0x366094];
const COMMUTER_SKINS = [0xf2ccb0, 0xe7bc98, 0xd8a37c, 0xf6d8be, 0xc98e67];
const COMMUTER_HATS = [0x4b3322, 0x7a5432, 0xc89b52, 0x3e4d5e, 0x6e4d30, 0x8b4236];
const COMMUTER_LEGS = [0x4c3a2c, 0x3b383c, 0x5d4530, 0x364352];

class FigureBuffer {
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
    // Clamp top bytes to <= 0x7e so packed u32 values never produce NaN patterns when passed via Float32Array.
    const headU7 = Math.max(0, Math.min(126, Math.round((headYaw / 0.9 + 0.5) * 126)));
    const tintU7 = propTint & 0x7e;
    u32[o + 8] = ((garmentRgb & 0xffffff) | ((propCode & 7) << 24) | ((hasHat & 1) << 27)) >>> 0;
    u32[o + 9] = ((skinRgb & 0xffffff) | (headU7 << 24)) >>> 0;
    u32[o + 10] = (hatRgb & 0xffffff) >>> 0;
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

// Separate commuting clock, starting at morning rush hour. Restart the
// synthetic cohort on road edits. No simulation or archive fields change.
async function commuters() {
  const { default: initCrowd, City } = await import("../../.lab/engine-lab/pkg/harbor_crowd.js");
  await initCrowd();
  let city, network, tick, from, to;
  return (r, state, seconds, walkers) => {
    if (state.seed !== 1492 || state.mapWidth !== 160) return 0;
    const time = seconds * 4;
    const target = Math.floor(time);
    if (network !== r.roadTopologyVersion || tick > target || target - tick > 1440) {
      network = r.roadTopologyVersion;
      city?.free();
      city = null;
      const roads = state.buildings.filter(b => b.type === "road").map(b => b.x + " " + b.y);
      if (roads.length < 3 || roads.length > 2048) return 0;
      try {
        city = new City(roads.join("\n"));
      } catch (error) {
        if (String(error).includes("three connected road tiles")) return 0;
        throw error;
      }
      tick = target;
      for (let i = 0; i < (400 + target) % 1440; i++) city.tick();
      from = city.positions();
      city.tick();
      to = city.positions();
    }
    if (!city) return 0;
    while (tick < target) {
      city.tick();
      from = to;
      to = city.positions();
      tick++;
    }
    const start = walkers.count;
    const t = time - target;
    for (let i = 0; i < from.length; i += 2) {
      const dx = to[i] - from[i];
      const dz = to[i + 1] - from[i + 1];
      if (dx === 0 && dz === 0) continue;
      const id = i >> 1;
      const x = from[i] + dx * t;
      const z = from[i + 1] + dz * t;
      const yaw = Math.atan2(dx, dz);
      walkers.pushWalker(
        x,
        r.walkingHeight(x, z),
        z,
        yaw,
        0.62,
        0.64,
        seconds * 12 + (id & 255),
        1.0,
        COMMUTER_COATS[id % COMMUTER_COATS.length],
        COMMUTER_SKINS[id % COMMUTER_SKINS.length],
        COMMUTER_HATS[id % COMMUTER_HATS.length],
        COMMUTER_LEGS[id % COMMUTER_LEGS.length],
        0,
        (id % 3) === 0 ? 1 : 0,
        0,
        id,
      );
    }
    return walkers.count - start;
  };
}

function packLiveWalkers(r, walkers) {
  if (r.crowd?.group && !r.crowd.group.visible) return;
  const agents = r.pedestrians;
  const inView = r.walkerInView;
  for (let i = 0; i < agents.length; i++) {
    const p = agents[i];
    if (!p.active || p.activity === "indoors") continue;
    const scheduled = i >= MAX_LOCAL_RESIDENTS;
    const y = r.walkingHeight(p.x, p.z) + (scheduled ? 0.028 : 0);
    if (inView && !inView(p.x, y, p.z)) continue;
    const app = p.appearance;
    const widthScale = app.buildScale * (scheduled ? 0.62 : 1.0);
    const heightScale = app.heightScale * (scheduled ? 0.64 : 1.0);
    const strideAmp = p.activity === "walking" ? Math.min(1.0, p.speed * 0.65) : 0.0;
    const propCode = PROP_CODE[p.prop] ?? 0;
    const hasHat = app.hatStyle !== null ? 1 : 0;
    const hatRgb = hasHat ? app.hatColor : app.hairColor;
    walkers.pushWalker(
      p.x,
      y,
      p.z,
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
    );
  }
}

function packLiveCarts(r, state, seconds, carts, cartMeta) {
  cartMeta.clear();
  const street = r.street;
  if (street) {
    if (street.carts) {
      for (const c of street.carts) {
        cartMeta.set(c.id, {
          cargo: c.cargo ?? null,
          stationary: c.stationary,
          arrived: c.arrived,
        });
      }
    } else {
      for (const c of state.carts) {
        cartMeta.set(c.id, {
          cargo: c.amount > 0 ? c.good : null,
          stationary: true,
          arrived: false,
        });
      }
    }
    for (const [id, entry] of r.carrierEntries) {
      const meta = cartMeta.get(id);
      if (meta?.arrived && street.cartFraction >= 1) continue;
      const yaw = entry.displayYaw;
      const x = entry.displayX + Math.sin(yaw) * 0.075;
      const z = entry.displayZ + Math.cos(yaw) * 0.075;
      const y = r.sampleOverlayY ? r.sampleOverlayY(x, z, 0.058) : r.walkingHeight(x, z);
      carts.pushCart(
        x,
        y,
        z,
        yaw,
        0.78,
        entry.moveElapsed,
        meta?.stationary ? 0.0 : 1.0,
        meta?.cargo ?? null,
      );
    }
    return;
  }

  for (const c of state.carts) {
    const carrying =
      (c.role === "collect" && c.state === "to_home" && c.amount > 0) ||
      (c.role !== "collect" && c.state === "to_target" && c.amount > 0);
    cartMeta.set(c.id, { cargo: carrying ? c.good : null, stationary: false, arrived: false });
  }
  for (const [id, entry] of r.carrierEntries) {
    const meta = cartMeta.get(id);
    const x = entry.displayX;
    const z = entry.displayZ;
    const y = r.sampleOverlayY ? r.sampleOverlayY(x, z, 0.05) : r.walkingHeight(x, z);
    carts.pushCart(x, y, z, entry.displayYaw, 1.0, seconds + id, 1.0, meta?.cargo ?? null);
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

function fillLiveFrame(frame, r, state, seconds, textureLayer) {
  const cam = r.camera;
  cam.updateMatrixWorld();
  const vpMat = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse);
  const invVpMat = vpMat.clone().invert();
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
    const offset = (sun.position.x - ax) * x + sun.position.y * y + (sun.position.z - az) * z;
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
  const lightVp = sc.projectionMatrix.clone().multiply(sc.matrixWorldInverse);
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
  setColor4(frame, 64, d.hemiGround, r.renderer.toneMappingExposure || d.exposure);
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
}

// Keep the lab's game loop, Three scene updates, ray casting, DOM controls and saves.
// Replace only the final WebGL submission. No hook runs in a production build.
export async function install(host, options = {}) {
  const streets = Boolean(options.streets);
  const r = host.renderer;
  const source = r.renderer.domElement;
  const canvas = document.createElement("canvas");
  canvas.id = "wgpu-view";
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  canvas.width = source.width;
  canvas.height = source.height;
  await init();
  const viewer = await init_view(canvas);
  const dispose = r.renderer.dispose.bind(r.renderer);
  r.renderer.dispose = () => {
    canvas.remove();
    viewer.free();
    dispose();
  };
  const commute = !streets && new URLSearchParams(location.search).has("commute") ? await commuters() : null;
  source.after(canvas);
  const district = streets ? undefined : await districtView(host);
  const frame = new Float32Array(LIVE_FRAME_FLOATS);
  const walkers = new FigureBuffer(256);
  const carts = new FigureBuffer(64);
  const cartMeta = new Map();
  const { update, stats, textureLayer } = stream(viewer);
  stats.mode = streets ? "wgpu-streets" : "wgpu";
  stats.walkers = 0;
  stats.carts = 0;
  stats.uploadBytes = 0;
  const flags = new URLSearchParams(location.search);
  const ocean = streets && flags.get("sea") !== "classic"
    ? (await import("./wgpu/ocean.mjs")).coastalWater(viewer, r, stats)
    : null;
  window.engineLab = stats;
  const render = r.render.bind(r);
  let islandTicks = 0;
  let seconds = 0;
  r.render = (...args) => {
    islandTicks = args[3] / TICK_MS;
    seconds = args[3] / 1000;
    render(...args);
  };
  r.renderer.render = () => {
    if (canvas.width !== source.width || canvas.height !== source.height) {
      canvas.width = source.width;
      canvas.height = source.height;
      viewer.resize(canvas.width, canvas.height);
    }
    const state = host.state();
    // Production roads in wgpu-streets already include built-in footways.
    const legacyDistrict = !streets && __hk.scenario() === "district";
    const items = update(r, state, frame, legacyDistrict).slice();
    walkers.reset();
    carts.reset();
    const active = district ? district.draw(r, state, islandTicks, items, stats) : false;
    if (!active && commute) stats.moving = commute(r, state, seconds, walkers);
    if (!active) {
      packLiveWalkers(r, walkers);
      packLiveCarts(r, state, seconds, carts, cartMeta);
    }
    for (const m of r.overlayGroup.children) {
      if (m.geometry?.type !== "PlaneGeometry") continue;
      const { x, y, z } = m.position;
      items.push(x, y, z, m.material.color.g > m.material.color.r ? 3 : 4);
    }
    fillLiveFrame(frame, r, state, seconds, textureLayer);
    ocean?.(state, frame, seconds);
    const walkerData = walkers.view();
    const cartData = carts.view();
    viewer.draw_live_crowd(frame, new Float32Array(items), walkerData, cartData);
    stats.walkers = walkers.count;
    stats.carts = carts.count;
    stats.uploadBytes = (walkerData.byteLength + cartData.byteLength);
    stats.draws++;
  };
  host.invalidateScene();
  return district;
}
