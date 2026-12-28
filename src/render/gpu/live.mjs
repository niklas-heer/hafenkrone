import { compileInBackground } from "./pipelines.mjs";
import { TICK_MS } from "../../engine/buildings.ts";
import { RESIDENT_RIG } from "../residentAppearance.ts";
import { computeResidentPose } from "../threeResidentsSim.ts";
import { createCharacters } from "./characters.mjs";
import {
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
} from "./pack.mjs";
import { createBuildingPicker } from "./picking.mjs";
import { waitForWebGL } from "./webglRecovery.mjs";
import { stream } from "./scene.mjs";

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
    ? await import("../../../.lab/renderer/pkg/renderer_webgl.js")
    : await import("../../../.lab/renderer/pkg/renderer_webgpu.js");
  await driver.default();
  let viewer;
  let settled = async () => {};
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
    if (webgl) viewer = await driver.init_view_webgl(canvas);
    else ({ result: viewer, settled } = await compileInBackground(() => driver.init_view(canvas)));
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
    // The scene can be smaller than the canvas. The renderer then enlarges it.
    const enlarges = viewer.enlarges?.() ?? false;
    let viewW = canvas.width;
    let viewH = canvas.height;
    let outW = viewW;
    let outH = viewH;
    let appliedQuality = -1;
    const syncViewport = () => {
      const quality = r.qualityLevel ?? 0;
      if (quality !== appliedQuality) {
        appliedQuality = quality;
        viewer.set_quality?.(quality);
      }
      const viewport = r.externalViewport ?? source;
      const width = Math.max(1, viewport.width);
      const height = Math.max(1, viewport.height);
      const fullW = enlarges ? Math.max(width, viewport.canvasWidth ?? 0) : width;
      const fullH = enlarges ? Math.max(height, viewport.canvasHeight ?? 0) : height;
      if (width !== viewW || height !== viewH || fullW !== outW || fullH !== outH) {
        viewW = width;
        viewH = height;
        outW = fullW;
        outH = fullH;
        if (canvas.width !== fullW) canvas.width = fullW;
        if (canvas.height !== fullH) canvas.height = fullH;
        viewer.resize(fullW, fullH, width, height);
      }
    };
    if (webgl && r.externalViewport && (r.externalViewport.width > 1 || r.externalViewport.height > 1)) {
      syncViewport();
    }
    if (!webgl) source.after(canvas);
    const frame = new Float32Array(LIVE_FRAME_FLOATS);
    const fillLiveFrame = createFramePacker();
    const walkers = new FigureBuffer(256);
    const walkerHeights = cpuBypass ? new WalkerHeightCache(1024) : null;
    const carts = new FigureBuffer(64);
    const contactShadows = new ContactShadowBuffer(192);
    const itemsBuf = new ItemsBuffer(128);
    const cartMeta = new Map();
    const { prepare, update, stats, textureLayer } = stream(viewer, flags.get("split") !== "0", animate, flags.get("split") !== "js");
    const characters = streets && flags.get("characters") !== "0"
      ? createCharacters(viewer, textureLayer, { computeResidentPose, rig: RESIDENT_RIG })
      : null;
    const [fx, sea] = await Promise.all([
      showEffects ? import("./effects.mjs") : null,
      streets && flags.get("sea") !== "classic" ? import("./ocean.mjs") : null,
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
    Object.defineProperty(stats, "quality", { enumerable: true, get() { return r.qualityLevel ?? 0; } });
    Object.defineProperty(stats, "sceneSize", { enumerable: true, get() { return [viewW, viewH]; } });
    if (!preview) window.engineLab = stats;
    const draw = (timeMs, renderStart) => {
      const islandTicks = timeMs / TICK_MS;
      const seconds = timeMs / 1000;
      const t0 = performance.now();
      const hostMs = renderStart ? t0 - renderStart : 0;
      syncViewport();
      const state = host.state();
      picking?.onFrame(r);
      const fixtures = update(r, state, frame, false);
      const t1 = performance.now();
      walkers.reset();
      carts.reset();
      contactShadows.reset();
      characters?.begin(r);
      packLiveWalkers(r, walkers, walkerHeights, characters, state.trader, contactShadows);
      packLiveCarts(r, state, seconds, carts, cartMeta, characters, contactShadows);
      const charStats = characters?.commit() ?? null;
      const itemData = cpuBypass || effects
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
      *prepare(state) {
        if (closed) return;
        for (const share of prepare(r)) yield share * .8;
        yield .8;
        ocean?.prepare(state);
        yield 1;
      },
      settled: () => settled(),
      draw(timeMs, start, frameMs, paused) {
        if (closed) return;
        viewer.set_pace?.(frameMs ?? start ?? performance.now(), Boolean(paused));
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
  }
}
