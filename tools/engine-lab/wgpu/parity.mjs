import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { frames, withLab, watch } from "../../browser-kit.mjs";
import { buildWasm } from "../build.mjs";
import { viewport } from "../extract.mjs";

const outDir = ".lab/engine-lab/wgpu-parity/";
mkdirSync(outDir, { recursive: true });

buildWasm("wgpu", "harbor_probe");

function stripPlanMs(traffic) {
  if (!traffic) return traffic;
  const { planMs: _planMs, ...rest } = traffic;
  return rest;
}

async function runMode(browser, url, engine) {
  const page = await browser.newPage({ viewport, hasTouch: true });
  const clean = watch(page);
  const warnings = [];
  page.on("console", m => {
    if (m.type() === "warning" && /invalid|error|failed|uncaptured|device lost/i.test(m.text())) {
      warnings.push(m.text().slice(0, 400));
    }
  });
  page.setDefaultTimeout(90000);

  const reference = engine === "three";
  await page.goto(`${url}?scenario=district&panel=0&engine=${engine}${reference ? "&simulation=ts" : ""}`);
  await page.waitForFunction(() => window.__hk?.error || (window.__hk?.ready && !__hk.planning));
  assert.equal(await page.evaluate(() => __hk.error), "");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.simulation), reference ? "ts" : "rust");

  const snapshotState = () =>
    page.evaluate(() => {
      const s = __hk.state();
      const activeResidents = __hk.residents().filter(p => p.activity !== "indoors");
      const samplePos = activeResidents.slice(0, 24).map(p => [p.slot, Math.round(p.x * 100), Math.round(p.z * 100)]);
      return {
        tick: s.tick,
        seed: s.seed,
        buildings: s.buildings.length,
        population: s.buildings.reduce((sum, b) => sum + b.residents, 0),
        goods: { ...s.goods },
        stats: { ...s.stats },
        cartsTotal: s.carts.length,
        activeWalkers: activeResidents.length,
        traffic: __hk.streetStats(),
        samplePos,
        lab: window.engineLab ? { ...window.engineLab } : null,
      };
    });

  // 1. Midday freight check (tick 200): active carts delivering across lanes.
  await page.evaluate(() => {
    __hk.hold = true;
    __hk.lightHour = 11;
    __hk.step(200);
    __hk.camera({ targetX: 81, targetZ: 76, yaw: 0.34, pitchOffset: 0.2, distance: 32 });
    document.getElementById("hud-root").style.visibility = "hidden";
  });
  await frames(page, 6);
  const tick200 = await snapshotState();

  // Frame a close-up of an active cart during freight if one is present.
  const cartFocus = await page.evaluate(() => {
    const s = __hk.state();
    const cart = s.carts.find(c => c.amount > 0) ?? s.carts[0];
    if (!cart) return null;
    __hk.camera({ targetX: cart.x, targetZ: cart.y, yaw: 0.55, pitchOffset: 0.16, distance: 10 });
    return { x: cart.x, z: cart.y, good: cart.good, amount: cart.amount };
  });
  await frames(page, 6);
  const freight = await page.evaluate(() => window.engineLab?.characters);
  const freightShot = await page.screenshot({ path: `${outDir}parity-${engine}-freight.png` });

  // 2. Afternoon shopping rush (tick 390): matches render-lab district view.
  await page.evaluate(() => {
    __hk.step(190);
    __hk.camera({ targetX: 81, targetZ: 76, yaw: 0.34, pitchOffset: 0.2, distance: 56 });
  });
  await frames(page, 6);
  const tick390 = await snapshotState();
  await page.screenshot({ path: `${outDir}parity-${engine}-district.png` });

  // Close street-level view of shoppers & carts at tick 390.
  await page.evaluate(() => {
    const walkers = __hk.residents().filter(p => p.activity !== "indoors");
    const focus = walkers[Math.floor(walkers.length / 2)];
    if (focus) {
      __hk.camera({ targetX: focus.x, targetZ: focus.z, yaw: 0.48, pitchOffset: 0.12, distance: 9.5 });
    } else {
      __hk.camera({ targetX: 81, targetZ: 76, yaw: 0.48, pitchOffset: 0.12, distance: 11 });
    }
  });
  await frames(page, 6);
  await page.screenshot({ path: `${outDir}parity-${engine}-closeup.png` });

  const closeup = await page.evaluate(() => window.engineLab?.characters);

  // 3. Deterministic advance (40 more ticks to tick 430).
  await page.evaluate(() => {
    __hk.camera({ targetX: 81, targetZ: 76, yaw: 0.34, pitchOffset: 0.2, distance: 36 });
    __hk.step(40);
  });
  await frames(page, 6);
  const tick430 = await snapshotState();

  // 4. Visible movement check with live clock running.
  await page.evaluate(() => {
    __hk.camera({ targetX: 81, targetZ: 76, yaw: 0.42, pitchOffset: 0.16, distance: 18 });
    __hk.hold = false;
    __hk.speed(1);
  });
  await frames(page, 8);
  const moveBefore = await snapshotState();
  const shotA = await page.screenshot();
  await frames(page, 45);
  const shotB = await page.screenshot();
  const moveAfter = await snapshotState();
  await page.evaluate(() => {
    __hk.speed(0);
    __hk.hold = true;
  });

  assert.ok(!shotA.equals(shotB), `${engine}: expected visible movement pixels to change while clock runs`);
  assert.ok(moveAfter.tick > moveBefore.tick, `${engine}: expected simulation ticks to advance`);
  const movedWalkers = moveBefore.samplePos.some(([slot, x, z]) => {
    const after = moveAfter.samplePos.find(([s]) => s === slot);
    return !after || after[1] !== x || after[2] !== z;
  });
  assert.ok(movedWalkers, `${engine}: expected sampled walkers to move across live frames`);

  if (engine === "wgpu-streets") {
    assert.equal(tick390.lab?.mode, "wgpu-streets");
    assert.ok(tick200.lab.carts > 0, `wgpu-streets expected visible carts at tick 200, got ${tick200.lab.carts}`);
    assert.ok(tick390.lab.walkers > 0, `wgpu-streets expected visible walkers at tick 390, got ${tick390.lab.walkers}`);
    assert.ok(freight?.carts > 0, "loaded cart should use the close-up rig");
    assert.ok(closeup?.walkers > 0, "close shoppers should use the resident models");
    const { walkers, carts, characters, uploadBytes } = tick390.lab;
    assert.equal(uploadBytes, (walkers + carts - characters.walkers - characters.carts) * 48
      + characters.uploadBytes, "wgpu-streets uploadBytes mismatch");
    assert.ok(freightShot.length > 5000, "freight screenshot unexpectedly small");
  }

  clean();
  assert.deepEqual(warnings, [], `Unexpected warnings on ${engine}: ${warnings.join("; ")}`);
  await page.close();

  return {
    engine,
    cartFocus,
    freight, closeup,
    tick200,
    tick390,
    tick430,
    liveDeltaTicks: moveAfter.tick - moveBefore.tick,
    liveWalkers: moveAfter.lab?.walkers ?? moveAfter.activeWalkers,
    liveCarts: moveAfter.lab?.carts ?? moveAfter.traffic.carts,
  };
}

function economyTuple(snap) {
  return {
    tick: snap.tick,
    seed: snap.seed,
    buildings: snap.buildings,
    population: snap.population,
    goods: snap.goods,
    stats: snap.stats,
    cartsTotal: snap.cartsTotal,
    activeWalkers: snap.activeWalkers,
    traffic: stripPlanMs(snap.traffic),
  };
}

await withLab(async (browser, url) => {
  const three = await runMode(browser, url, "three");
  const wgpu = await runMode(browser, url, "wgpu-streets");

  for (const [label, a, b] of [
    ["tick200", three.tick200, wgpu.tick200],
    ["tick390", three.tick390, wgpu.tick390],
    ["tick430", three.tick430, wgpu.tick430],
  ]) {
    assert.deepEqual(
      economyTuple(b),
      economyTuple(a),
      `Gameplay parity mismatch at ${label} between three and wgpu-streets`,
    );
  }

  assert.ok(wgpu.tick390.traffic.assigned >= 10000, "Expected 10,000+ assigned residents in district");
  assert.ok(wgpu.tick430.traffic.purchases > wgpu.tick390.traffic.purchases, "Expected shopping purchases to rise");
  assert.ok(wgpu.tick430.traffic.delivered > wgpu.tick390.traffic.delivered, "Expected baskets delivered home to rise");

  const summary = {
    browser: browser.version(),
    viewport,
    parity: "exact",
    detailed: { freight: wgpu.freight, closeup: wgpu.closeup },
    tick200: {
      traffic: stripPlanMs(wgpu.tick200.traffic),
      wgpuDrawn: { walkers: wgpu.tick200.lab.walkers, carts: wgpu.tick200.lab.carts },
    },
    tick390: {
      population: wgpu.tick390.population,
      activeWalkers: wgpu.tick390.activeWalkers,
      traffic: stripPlanMs(wgpu.tick390.traffic),
      wgpuDrawn: {
        walkers: wgpu.tick390.lab.walkers,
        carts: wgpu.tick390.lab.carts,
        uploadBytes: wgpu.tick390.lab.uploadBytes,
      },
    },
    tick430: {
      population: wgpu.tick430.population,
      traffic: stripPlanMs(wgpu.tick430.traffic),
      goods: { bread: wgpu.tick430.goods.bread, fish: wgpu.tick430.goods.fish },
      wgpuDrawn: { walkers: wgpu.tick430.lab.walkers, carts: wgpu.tick430.lab.carts },
    },
    liveMotion: {
      threeDeltaTicks: three.liveDeltaTicks,
      wgpuDeltaTicks: wgpu.liveDeltaTicks,
      wgpuDrawnWalkers: wgpu.liveWalkers,
      wgpuDrawnCarts: wgpu.liveCarts,
    },
  };
  writeFileSync(`${outDir}parity.json`, JSON.stringify(summary, null, 2));
  console.log("Gameplay parity verified:", JSON.stringify(summary, null, 2));
});
