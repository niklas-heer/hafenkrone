import init, { init_view } from "../../.lab/engine-lab/pkg/harbor_probe.js";
import { TICK_MS } from "../../src/engine/buildings.ts";
import {
  COMMUTER_COATS,
  COMMUTER_HATS,
  COMMUTER_LEGS,
  COMMUTER_SKINS,
  FigureBuffer,
  ItemsBuffer,
  LIVE_FRAME_FLOATS,
  WalkerHeightCache,
  createFramePacker,
  packLiveCarts,
  packLiveWalkers,
  recordTiming,
  resolveCpuMode,
} from "./live-pack.mjs";
import { stream } from "./scene.mjs";

// Separate commuting clock, starting at morning rush hour. Restart the
// synthetic cohort on road edits. No simulation or archive fields change.
async function commuters() {
  const wasm = "../../.lab/engine-lab/pkg/harbor_crowd.js";
  const { default: initCrowd, City } = await import(/* @vite-ignore */ wasm);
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

// Keep the lab's game loop, ray casting, DOM controls and saves.
// In wgpu-streets, bypass Three.js-only culling, particles and GPU animation matrices
// unless ?cpu=legacy is passed for baseline comparisons. No hook runs in production.
export async function install(host, options = {}) {
  const streets = Boolean(options.streets);
  const { cpu, cpuBypass } = resolveCpuMode(location.search, streets);
  const r = host.renderer;
  const source = r.renderer.domElement;
  const canvas = document.createElement("canvas");
  canvas.id = "wgpu-view";
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  canvas.width = source.width;
  canvas.height = source.height;
  await init();
  const viewer = await init_view(canvas);
  const flags = new URLSearchParams(location.search);
  const showEffects = streets && flags.get("effects") !== "0";
  const animate = streets && flags.get("motion") !== "0";
  if (cpuBypass) r.setExternalRender(true, showEffects);
  const dispose = r.renderer.dispose.bind(r.renderer);
  r.renderer.dispose = () => {
    if (cpuBypass) r.setExternalRender(false);
    canvas.remove();
    viewer.free();
    dispose();
  };
  const commute = !streets && new URLSearchParams(location.search).has("commute") ? await commuters() : null;
  source.after(canvas);
  let district;
  if (!streets) {
    const { districtView } = await import("./crowd/view.mjs");
    district = await districtView(host);
  }
  const frame = new Float32Array(LIVE_FRAME_FLOATS);
  const fillLiveFrame = createFramePacker();
  const walkers = new FigureBuffer(256);
  const walkerHeights = cpuBypass ? new WalkerHeightCache(1024) : null;
  const carts = new FigureBuffer(64);
  const itemsBuf = new ItemsBuffer(128);
  const cartMeta = new Map();
  const { update, stats, textureLayer } = stream(viewer, flags.get("split") !== "0", animate);
  const effects = showEffects
    ? (await import("./wgpu/effects.mjs")).islandEffects(viewer, r, stats, textureLayer)
    : null;
  const ocean = streets && flags.get("sea") !== "classic"
    ? (await import("./wgpu/ocean.mjs")).coastalWater(viewer, r, stats)
    : null;
  // Read CPU-side statistics only when a test requests them.
  viewer.set_culling(flags.get("cull") !== "0");
  Object.defineProperty(stats, "culling", {enumerable: true, get() {
    const [mainWorld, skippedWorld, mainBatches, skippedBatches,
      shadowWorld, skippedCasters, shadowBatches, skippedShadowBatches,
      mainTriangles, skippedTriangles, shadowTriangles, skippedShadowTriangles] = viewer.cull_stats();
    return {
      main: {draws:mainWorld + mainBatches, skipped:skippedWorld + skippedBatches,
        triangles:mainTriangles, saved:skippedTriangles},
      shadow: {draws:shadowWorld + shadowBatches, skipped:skippedCasters + skippedShadowBatches,
        triangles:shadowTriangles, saved:skippedShadowTriangles},
    };
  }});
  stats.mode = streets ? "wgpu-streets" : "wgpu";
  stats.cpu = cpu;
  stats.cpuBypass = cpuBypass;
  stats.walkers = 0;
  stats.carts = 0;
  stats.uploadBytes = 0;
  stats.timing = { hostMs: 0, sceneMs: 0, packMs: 0, submitMs: 0 };
  window.engineLab = stats;
  const render = r.render.bind(r);
  let islandTicks = 0;
  let seconds = 0;
  let renderStart = 0;
  r.render = (...args) => {
    renderStart = performance.now();
    islandTicks = args[3] / TICK_MS;
    seconds = args[3] / 1000;
    render(...args);
  };
  r.renderer.render = () => {
    const t0 = performance.now();
    const hostMs = renderStart ? t0 - renderStart : 0;
    if (canvas.width !== source.width || canvas.height !== source.height) {
      canvas.width = source.width;
      canvas.height = source.height;
      viewer.resize(canvas.width, canvas.height);
    }
    const state = host.state();
    // Production roads in wgpu-streets already include built-in footways.
    const legacyDistrict = !streets && __hk.scenario() === "district";
    const fixtures = update(r, state, frame, legacyDistrict);
    const t1 = performance.now();
    walkers.reset();
    carts.reset();
    let itemData;
    let active = false;
    if (district) {
      const items = fixtures.slice();
      active = district.draw(r, state, islandTicks, items, stats);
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
      itemData = new Float32Array(items);
    } else {
      packLiveWalkers(r, walkers, walkerHeights);
      packLiveCarts(r, state, seconds, carts, cartMeta);
      itemData = cpuBypass || effects
        ? itemsBuf.pack(fixtures, effects ? null : r.overlayGroup.children)
        : (() => {
            const items = fixtures.slice();
            for (const m of r.overlayGroup.children) {
              if (m.geometry?.type !== "PlaneGeometry") continue;
              const { x, y, z } = m.position;
              items.push(x, y, z, m.material.color.g > m.material.color.r ? 3 : 4);
            }
            return new Float32Array(items);
          })();
    }
    fillLiveFrame(frame, r, state, seconds, textureLayer);
    ocean?.(state, frame, seconds);
    effects?.(state, seconds);
    const walkerData = walkers.view();
    const cartData = carts.view();
    const t2 = performance.now();
    viewer.draw_live_crowd(frame, itemData, walkerData, cartData);
    const t3 = performance.now();
    stats.walkers = walkers.count;
    stats.carts = carts.count;
    stats.uploadBytes = walkerData.byteLength + cartData.byteLength;
    stats.draws++;
    recordTiming(stats.timing, stats.draws, hostMs, t1 - t0, t2 - t1, t3 - t2);
  };
  host.invalidateScene();
  return district;
}
