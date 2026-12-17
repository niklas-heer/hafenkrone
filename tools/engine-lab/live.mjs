import { TICK_MS } from "../../src/engine/buildings.ts";
import { RESIDENT_RIG } from "../../src/render/residentAppearance.ts";
import { computeResidentPose } from "../../src/render/threeResidentsSim.ts";
import { createCharacters } from "./characters.mjs";
import {
  COMMUTER_COATS,
  COMMUTER_HATS,
  COMMUTER_LEGS,
  COMMUTER_SKINS,
  ContactShadowBuffer,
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
import { createBuildingPicker } from "./picking.mjs";
import { waitForWebGL } from "./webglRecovery.mjs";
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

// Both builds use the game's controls, clock and saves. Only the development
// lab exposes diagnostic switches and legacy comparison modes.
export async function install(host, options = {}) {
  const preview = import.meta.env.PROD || Boolean(options.fallback || options.webgl);
  const webgl = Boolean(options.webgl);
  const streets = preview || Boolean(options.streets);
  const { cpu, cpuBypass } = resolveCpuMode(preview ? "" : location.search, streets);
  const r = host.renderer;
  const source = r.canvas;
  const canvas = webgl ? source : document.createElement("canvas");
  if (!webgl) {
    canvas.id = "wgpu-view";
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
    canvas.width = source.width;
    canvas.height = source.height;
  }
  const driver = webgl
    ? await import("../../.lab/engine-lab/pkg/harbor_gl.js")
    : await import("../../.lab/engine-lab/pkg/harbor_probe.js");
  await driver.default();
  let viewer;
  const flags = new URLSearchParams(preview ? "" : location.search);
  const showEffects = streets && flags.get("effects") !== "0";
  const animate = streets && flags.get("motion") !== "0";
  const canFallback = preview && !webgl && typeof options.fallback === "function";
  let closed = false;
  let faultCheck;
  let picking;
  const failed = (error, retry) => {
    console.error("Could not restore the island renderer", error);
    host.renderFailed?.(retry);
  };
  function loseContext(event) {
    // Drop resources while the lost context still owns them. Deleting the
    // old handles after WebGL restores the canvas raises INVALID_OPERATION.
    event.preventDefault();
    detach();
    waitForWebGL(canvas, () => install(host, options), failed, host.renderRestored);
  }
  function detach() {
    if (closed) return;
    closed = true;
    clearInterval(faultCheck);
    if (webgl) {
      canvas.removeEventListener("webglcontextlost", loseContext);
    }
    try { picking?.dispose(); } catch (error) { console.warn("Picker cleanup failed", error); }
    r.setPresenter();
    if (cpuBypass) r.setExternalRender(false);
    if (!webgl) canvas.remove();
    try { viewer?.free(); } catch (error) { console.warn("Renderer cleanup failed", error); }
  }
  function fallback(error) {
    if (!canFallback) return;
    console.warn("WebGPU interrupted, restoring WebGL", error);
    detach();
    Promise.resolve().then(options.fallback).catch(failed);
  }
  // Register before WebGL can create a context. Loss is cancelable even
  // while the adapter or an optional shader module is still loading.
  if (webgl) canvas.addEventListener("webglcontextlost", loseContext);
  try {
    viewer = webgl ? await driver.init_view_webgl(canvas) : await driver.init_view(canvas);
    if (closed) {
      viewer.free();
      return;
    }
    return await connect();
  } catch (error) {
    if (closed) return; // The context-loss listener already owns recovery.
    detach();
    throw error;
  }

  async function connect() {
    if (cpuBypass) r.setExternalRender(true, showEffects);
    let viewW = canvas.width;
    let viewH = canvas.height;
    const syncViewport = () => {
      const viewport = r.externalViewport ?? source;
      const width = Math.max(1, viewport.width);
      const height = Math.max(1, viewport.height);
      if (width !== viewW || height !== viewH) {
        viewW = width;
        viewH = height;
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        viewer.resize(width, height);
      }
    };
    if (webgl && r.externalViewport && (r.externalViewport.width > 1 || r.externalViewport.height > 1)) {
      syncViewport();
    }
    const commute = !preview && !streets && new URLSearchParams(location.search).has("commute") ? await commuters() : null;
    if (!webgl) source.after(canvas);
    let district;
    if (!import.meta.env.PROD && !streets) {
      const { districtView } = await import("./crowd/view.mjs");
      district = await districtView(host);
    }
    const frame = new Float32Array(LIVE_FRAME_FLOATS);
    const fillLiveFrame = createFramePacker();
    const walkers = new FigureBuffer(256);
    const walkerHeights = cpuBypass ? new WalkerHeightCache(1024) : null;
    const carts = new FigureBuffer(64);
    const contactShadows = new ContactShadowBuffer(192);
    const itemsBuf = new ItemsBuffer(128);
    const cartMeta = new Map();
    const { update, stats, textureLayer } = stream(viewer, flags.get("split") !== "0", animate, flags.get("split") !== "js");
    const characters = streets && flags.get("characters") !== "0"
      ? createCharacters(viewer, textureLayer, { computeResidentPose, rig: RESIDENT_RIG })
      : null;
    const [fx, sea] = await Promise.all([
      showEffects ? import("./wgpu/effects.mjs") : null,
      streets && flags.get("sea") !== "classic" ? import("./wgpu/ocean.mjs") : null,
    ]);
    if (closed) return;
    const effects = fx?.islandEffects(viewer, r, stats, textureLayer);
    const ocean = sea?.coastalWater(viewer, r, stats);
    picking = streets && flags.get("pick") !== "legacy" && typeof viewer.pick_building === "function"
      ? createBuildingPicker(viewer)
      : null;
    if (picking) {
      Object.defineProperty(stats, "picking", { enumerable: true, get() { return picking.stats(); } });
    }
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
    stats.mode = webgl
      ? (streets ? "wgpu-webgl-streets" : "wgpu-webgl")
      : (streets ? "wgpu-streets" : "wgpu");
    stats.backend = typeof viewer.backend === "function" ? viewer.backend() : (webgl ? "webgl" : "webgpu");
    if (!preview && typeof document !== "undefined") {
      document.documentElement.dataset.renderer = stats.backend === "webgpu" ? "Rust · WebGPU" : "WebGL";
    }
    stats.cpu = cpu;
    stats.cpuBypass = cpuBypass;
    stats.walkers = 0;
    stats.carts = 0;
    stats.uploadBytes = 0;
    stats.timing = { hostMs: 0, sceneMs: 0, packMs: 0, submitMs: 0 };
    if (!preview) window.engineLab = stats;
    const draw = (timeMs, renderStart) => {
      const islandTicks = timeMs / TICK_MS;
      const seconds = timeMs / 1000;
      const t0 = performance.now();
      const hostMs = renderStart ? t0 - renderStart : 0;
      syncViewport();
      const state = host.state();
      picking?.onFrame(r);
      // Production roads in wgpu-streets already include built-in footways.
      const legacyDistrict = !preview && !streets && __hk.scenario() === "district";
      const fixtures = update(r, state, frame, legacyDistrict);
      const t1 = performance.now();
      walkers.reset();
      carts.reset();
      contactShadows.reset();
      let itemData;
      let charStats = null;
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
        characters?.begin(r);
        packLiveWalkers(r, walkers, walkerHeights, characters, state.trader, contactShadows);
        packLiveCarts(r, state, seconds, carts, cartMeta, characters, contactShadows);
        charStats = characters?.commit() ?? null;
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
      effects?.(state, seconds, contactShadows);
      const walkerData = walkers.view();
      const cartData = carts.view();
      const t2 = performance.now();
      if (viewer.draw_live_crowd(frame, itemData, walkerData, cartData) === false) {
        // The game clears sceneDirty after draw returns. A paused island
        // still needs another frame when the canvas becomes available.
        queueMicrotask(host.invalidateScene);
        return;
      }
      const t3 = performance.now();
      stats.walkers = walkers.count + (charStats?.walkers ?? 0);
      stats.carts = carts.count + (charStats?.carts ?? 0);
      stats.uploadBytes = walkerData.byteLength + cartData.byteLength + (charStats?.uploadBytes ?? 0);
      if (charStats) stats.characters = charStats;
      stats.draws++;
      recordTiming(stats.timing, stats.draws, hostMs, t1 - t0, t2 - t1, t3 - t2);
    };
    r.setPresenter({dispose: detach,
      // Tighter 6x6 blocks cull dense cities cleanly on both WebGPU and WebGL.
      townBlockSize: 6,
      pickBuilding: picking ? (...args) => picking.screenToBuildingId(r, ...args) : undefined,
      screenToGrid: picking && typeof viewer.pick_plane === "function"
        ? (...args) => picking.screenToGrid(r, ...args)
        : undefined,
      framePoint: picking && typeof viewer.pick_plane === "function"
        ? (...args) => picking.framePoint(r, ...args)
        : undefined,
      frameFacing: picking && typeof viewer.project_world_point === "function" && typeof viewer.pick_plane === "function"
        ? (...args) => picking.frameFacing(r, ...args)
        : undefined,
      pickLandmark: picking && typeof viewer.pick_landmark === "function"
        ? (...args) => picking.pickLandmark(r, ...args)
        : undefined,
      screenHitsTrader: picking && typeof viewer.pick_trader === "function"
        ? (...args) => picking.screenHitsTrader(r, ...args)
        : undefined,
      telemetry() {
        const c = stats.culling;
        return {
          draws: c.main.draws,
          shadowDraws: c.shadow.draws,
          triangles: c.main.triangles,
          walkers: stats.walkers,
          carts: stats.carts,
          submitMs: stats.timing.submitMs,
        };
      },
      draw(timeMs, start) {
        if (closed) return;
        if (!webgl && !canFallback) return draw(timeMs, start);
        try {
          if (viewer.gpu_failed()) throw Error(webgl ? "WebGL device lost" : "WebGPU device lost");
          draw(timeMs, start);
        } catch (error) {
          if (canFallback) return fallback(error);
          // A failed draw can precede the browser's contextlost event. Leave
          // its listener in charge of that case, including preventDefault().
          if (canvas.getContext("webgl2")?.isContextLost()) return;
          detach();
          failed(error);
        }
      },
    });
    // A paused island might not request another draw after the GPU is lost.
    if (canFallback) faultCheck = setInterval(() => {
      if (!closed && viewer.gpu_failed()) fallback(Error("WebGPU device lost"));
    }, 1000);
    host.invalidateScene();
    return district;
  }
}
