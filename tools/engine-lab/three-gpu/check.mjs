import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { frames, sizes, watch, withLab } from "../../browser-kit.mjs";

const OUT_DIR = new URL("../../../.lab/three-gpu/", import.meta.url);
mkdirSync(OUT_DIR, { recursive: true });
const out = (name) => new URL(name, OUT_DIR).pathname;

function watchWebGPU(page) {
  const baseClean = watch(page);
  const gpuErrors = [];
  page.on("console", (msg) => {
    const text = msg.text();
    if (/WebGPU|WGSL|GPUValidationError|GPUInternalError|NodeMaterial|TSL/i.test(text) && msg.type() !== "info" && msg.type() !== "log") {
      gpuErrors.push(`[${msg.type()}] ${text}`);
    }
  });
  return () => {
    baseClean();
    assert.deepEqual(gpuErrors, [], "Unexpected WebGPU/TSL warnings or errors");
  };
}

async function captureShots(page, prefix) {
  // 1. Daylight harbor/town view (10:00)
  await page.evaluate(() => {
    __hk.lightHour = 10;
    __hk.preset("harbor");
    __hk.camera({ distance: 20, yaw: Math.PI / 4, pitchOffset: 0.02 });
  });
  await frames(page, 6);
  await page.screenshot({ path: out(`${prefix}-day.png`) });

  // 2. Moonlit night harbor view (22:30) — windows, beacon, water glimmer, stars
  await page.evaluate(() => {
    __hk.lightHour = 22.5;
    __hk.preset("harbor");
    __hk.camera({ distance: 20, yaw: Math.PI / 4, pitchOffset: 0.02 });
  });
  await frames(page, 6);
  await page.screenshot({ path: out(`${prefix}-night.png`) });

  // 3. Close-up town street view (10:00) — buildings, roads, yard paving, residents, shadows, smoke
  await page.evaluate(() => {
    __hk.lightHour = 10;
    __hk.preset("close");
    __hk.camera({ distance: 10.5, yaw: Math.PI / 4 + 0.25, pitchOffset: 0.05 });
  });
  await frames(page, 6);
  await page.screenshot({ path: out(`${prefix}-close.png`) });

  // 4. Overview shot (16:15 golden afternoon) — coastline, foam, water dissolve, sky dome
  await page.evaluate(() => {
    __hk.lightHour = 16.25;
    __hk.preset("overview");
    __hk.camera({ distance: 52, yaw: Math.PI / 4, pitchOffset: 0 });
  });
  await frames(page, 6);
  await page.screenshot({ path: out(`${prefix}-overview.png`) });
}

const report = {
  timestamp: new Date().toISOString(),
  webgl: null,
  webgpu: null,
  fallback: null,
};

await withLab(async (browser, url) => {
  const viewport = { width: sizes.landscape[0], height: sizes.landscape[1] };

  // --- 1. WebGL baseline captures ---
  {
    const page = await browser.newPage({ viewport, hasTouch: true });
    const clean = watch(page);
    await page.goto(`${url}?scenario=town&panel=0`);
    await page.waitForFunction(() => window.__hk?.ready || window.__hk?.error, null, { timeout: 60000 });
    assert.equal(await page.evaluate(() => window.__hk.error), "");
    await frames(page, 5);
    await captureShots(page, "webgl");
    report.webgl = await page.evaluate(() => ({
      graphics: __hk.graphics(),
      buildings: __hk.state().buildings.length,
    }));
    clean();
    await page.close();
  }

  // --- 2. Live Three.js WebGPU verification + captures + gameplay ---
  {
    const page = await browser.newPage({ viewport, hasTouch: true });
    const clean = watchWebGPU(page);
    await page.goto(`${url}?scenario=town&panel=0&engine=three-gpu`);
    await page.waitForFunction(
      () => (window.__hk?.ready && window.engineLab?.draws > 0) || window.__hk?.error,
      null,
      { timeout: 60000 },
    );
    assert.equal(await page.evaluate(() => window.__hk.error), "");

    const initialLab = await page.evaluate(() => ({
      engineLab: structuredClone(window.engineLab),
      hasCanvas: Boolean(document.getElementById("three-gpu-view")),
    }));
    assert.equal(initialLab.engineLab.mode, "three-gpu");
    assert.equal(initialLab.engineLab.backend, "webgpu", `Expected real WebGPU backend, got ${JSON.stringify(initialLab.engineLab)}`);
    assert.equal(initialLab.engineLab.supported, true);
    assert.equal(initialLab.hasCanvas, true);
    assert.ok(initialLab.engineLab.draws > 0, "Expected draws > 0");
    assert.ok(initialLab.engineLab.upgrades.terrain >= 1, "Expected TSL terrain upgrade");
    assert.ok(initialLab.engineLab.upgrades.water >= 1, "Expected TSL water upgrade");
    assert.ok(initialLab.engineLab.upgrades.shore >= 1, "Expected TSL shore upgrade");
    assert.ok(initialLab.engineLab.upgrades.smoke >= 1, "Expected TSL smoke upgrade");

    // Verify animated frames increment draws and simulation ticks advance cleanly.
    const drawsBefore = await page.evaluate(() => window.engineLab.draws);
    await page.evaluate(async () => {
      __hk.speed(1);
      for (let i = 0; i < 12; i++) await new Promise(requestAnimationFrame);
      __hk.speed(0);
    });
    const drawsAfter = await page.evaluate(() => window.engineLab.draws);
    assert.ok(drawsAfter >= drawsBefore + 8, `Expected draws to increment (${drawsBefore} -> ${drawsAfter})`);

    // Capture side-by-side parity shots (day, night, close, overview).
    await captureShots(page, "webgpu");

    // Verify overlays, build preview, placement confirmation, and 3D building picking.
    const site = await page.evaluate(async () => {
      const { canPlaceBuilding } = await import("/src/engine/simulation.ts");
      const { anchorForTap } = await import("/src/ui/advice.ts");
      __hk.lightHour = 10;
      const state = __hk.state();
      for (const tile of state.tiles) {
        const { x, y } = anchorForTap("house", tile);
        if (!canPlaceBuilding(state, "house", x, y).ok) continue;
        __hk.camera({ targetX: tile.x, targetZ: tile.y, distance: 18, yaw: Math.PI / 4, pitchOffset: 0.36 });
        return { x, y, before: state.buildings.length };
      }
      throw new Error("No legal house placement tile found");
    });
    await frames(page, 5);
    await page.locator('.dock-item[data-tool="house"]').tap();
    await frames(page, 4);
    await page.touchscreen.tap(Math.round(viewport.width / 2), Math.round(viewport.height / 2));
    await frames(page, 5);
    // Capture build preview overlay + grid + confirm button!
    await page.screenshot({ path: out("webgpu-overlay.png") });
    assert.equal(await page.evaluate(() => __hk.state().buildings.length), site.before, "Must confirm before spending resources");

    await page.locator('[data-action="confirm-placement"]').tap({ timeout: 5000 });
    await frames(page, 5);
    const house = await page.evaluate(
      ({ x, y }) => __hk.state().buildings.find((b) => b.type === "house" && b.x === x && b.y === y),
      site,
    );
    assert.ok(house, "House placement failed on WebGPU");

    // Exit build tool, complete construction, and test 3D raycast picking on the placed building.
    await page.keyboard.press("Escape");
    await frames(page, 2);
    await page.evaluate((id) => {
      __hk.step(120);
      const b = __hk.state().buildings.find((item) => item.id === id);
      __hk.camera({ targetX: b.x + 0.5, targetZ: b.y + 0.5, distance: 12, yaw: Math.PI / 4, pitchOffset: 0.43 });
    }, house.id);
    await frames(page, 6);
    const hitPoint = await page.evaluate((id) => {
      const b = __hk.state().buildings.find((item) => item.id === id);
      return __hk.point(b.x + 0.5, b.y + 0.5);
    }, house.id);
    await page.touchscreen.tap(Math.round(hitPoint.x), Math.round(hitPoint.y));
    await frames(page, 5);
    assert.equal(await page.evaluate(() => __hk.selected()), house.id, "3D picking missed placed house");

    report.webgpu = await page.evaluate(() => ({
      engineLab: structuredClone(window.engineLab),
      selected: __hk.selected(),
    }));
    clean();
    await page.close();
  }

  // --- 3. WebGL fallback preservation when navigator.gpu is absent ---
  {
    const page = await browser.newPage({ viewport, hasTouch: true });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "gpu", { value: undefined, configurable: true });
    });
    const clean = watch(page);
    await page.goto(`${url}?scenario=town&panel=0&engine=three-gpu`);
    await page.waitForFunction(
      () => (window.__hk?.ready && window.engineLab?.draws > 0) || window.__hk?.error,
      null,
      { timeout: 60000 },
    );
    assert.equal(await page.evaluate(() => window.__hk.error), "");
    await frames(page, 4);
    const fallback = await page.evaluate(() => ({
      engineLab: structuredClone(window.engineLab),
      hasGpuCanvas: Boolean(document.getElementById("three-gpu-view")),
    }));
    assert.equal(fallback.engineLab.mode, "three-gpu");
    assert.equal(fallback.engineLab.backend, "webgl-fallback");
    assert.equal(fallback.engineLab.supported, false);
    assert.equal(fallback.hasGpuCanvas, false, "Fallback must not mount WebGPU canvas");
    assert.ok(fallback.engineLab.draws > 0, "WebGL fallback must continue rendering");
    report.fallback = fallback;
    clean();
    await page.close();
  }
});

writeFileSync(out("report.json"), JSON.stringify(report, null, 2));
console.log("three-gpu check passed:", JSON.stringify({
  backend: report.webgpu.engineLab.backend,
  adapter: report.webgpu.engineLab.adapter,
  draws: report.webgpu.engineLab.draws,
  calls: report.webgpu.engineLab.calls,
  triangles: report.webgpu.engineLab.triangles,
  upgrades: report.webgpu.engineLab.upgrades,
  fallback: report.fallback.engineLab.backend,
}, null, 2));
