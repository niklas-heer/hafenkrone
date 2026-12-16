import init, { init_view } from "../../.lab/engine-lab/pkg/harbor_probe.js";
import { TICK_MS } from "../../src/engine/buildings.ts";
import { districtView } from "./crowd/view.mjs";
import { stream } from "./scene.mjs";

const LIVE_FRAME_FLOATS = 116;
const SHADOW_MAP_SIZE = 2048;

// Separate commuting clock, starting at morning rush hour. Restart the
// synthetic cohort on road edits. No simulation or archive fields change.
async function commuters() {
  const { default: initCrowd, City } = await import("../../.lab/engine-lab/pkg/harbor_crowd.js");
  await initCrowd();
  let city, network, tick, from, to;
  return (r, state, seconds, items) => {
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
    const start = items.length, t = time - target;
    for (let i = 0; i < from.length; i += 2) {
      if (from[i] === to[i] && from[i + 1] === to[i + 1]) continue;
      const x = from[i] + (to[i] - from[i]) * t, z = from[i + 1] + (to[i + 1] - from[i + 1]) * t;
      items.push(x, r.walkingHeight(x, z), z, 5 + (i / 2 % 256) / 256);
    }
    return (items.length - start) / 4;
  };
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
export async function install(host) {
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
  const commute = new URLSearchParams(location.search).has("commute") ? await commuters() : null;
  source.after(canvas);
  const district = await districtView(host);
  const frame = new Float32Array(LIVE_FRAME_FLOATS);
  const { update, stats, textureLayer } = stream(viewer);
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
    const items = update(r, state, frame, __hk.scenario() === "district").slice();
    const active = district.draw(r, state, islandTicks, items, stats);
    if (!active && commute) stats.moving = commute(r, state, seconds, items);
    if (!active) for (const p of r.pedestrians) {
      if (p.active && p.activity !== "indoors") items.push(p.x, r.walkingHeight(p.x, p.z), p.z, 0);
    }
    if (!active) for (const { displayX: x, displayZ: z } of r.carrierEntries.values()) {
      items.push(x, r.walkingHeight(x, z), z, 1);
    }
    for (const m of r.overlayGroup.children) {
      if (m.geometry?.type !== "PlaneGeometry") continue;
      const { x, y, z } = m.position;
      items.push(x, y, z, m.material.color.g > m.material.color.r ? 3 : 4);
    }
    fillLiveFrame(frame, r, state, seconds, textureLayer);
    viewer.draw_live(frame, new Float32Array(items));
    stats.draws++;
  };
  host.invalidateScene();
  return district;
}
