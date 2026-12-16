import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { frames, withLab, watch } from "../../browser-kit.mjs";

const outDir = ".lab/engine-lab/wgpu-visual/";
mkdirSync(outDir, { recursive: true });
const viewport = { width: 1180, height: 820 };

async function capture(browser, url, engine) {
  const page = await browser.newPage({ viewport, hasTouch: true });
  const clean = watch(page);
  const warnings = [];
  page.on("console", m => {
    if (m.type() === "warning" && /invalid|error|failed|uncaptured|device lost/i.test(m.text())) {
      warnings.push(m.text().slice(0, 400));
    }
  });
  await page.goto(`${url}?scenario=city&panel=0&engine=${engine}`);
  await page.waitForFunction(
    eng => window.__hk?.ready && (eng === "three" || window.engineLab?.draws > 0),
    engine,
    { timeout: 60000 },
  );

  // Locate the Kontor harbor pier so we frame water + coastline + piers + buildings together.
  const harbor = await page.evaluate(() => {
    const s = __hk.state();
    const k = s.buildings.find(b => b.type === "kontor");
    return k ? { x: k.x + 1, z: k.y + 1 } : { x: 64, z: 96 };
  });

  // 1. Town close-up (exact live-wgpu camera)
  await page.evaluate(() => {
    __hk.speed(0);
    __hk.lightHour = 11;
    __hk.camera({ targetX: 75, targetZ: 78, distance: 19, yaw: Math.PI / 4 });
  });
  await frames(page, 6);
  await page.screenshot({ path: `${outDir}${engine}-town.png` });

  // 2. Harbor / Coast / Animated water (measure motion across time!)
  await page.evaluate(({ x, z }) => {
    __hk.lightHour = 11;
    __hk.camera({ targetX: x + 2, targetZ: z + 3, distance: 26, yaw: 0.65, pitchOffset: -0.05 });
    __hk.speed(1);
  }, harbor);
  await frames(page, 12);
  const waterA = await page.screenshot({ path: `${outDir}${engine}-harbor.png` });
  await frames(page, 40);
  const waterB = await page.screenshot();
  assert.ok(!waterA.equals(waterB), `${engine}: expected animated harbor/water pixels to change over time`);

  // 3. Dusk / Night lighting (glowing windows, moonlit water, sky dome)
  await page.evaluate(({ x, z }) => {
    __hk.speed(0);
    __hk.lightHour = 21.5;
    __hk.camera({ targetX: x, targetZ: z, distance: 24, yaw: 0.72, pitchOffset: -0.04 });
  }, harbor);
  await frames(page, 6);
  await page.screenshot({ path: `${outDir}${engine}-night.png` });

  // 4. Island overview (horizon fog, sky gradient, foam ribbons, shadow band)
  await page.evaluate(({ x, z }) => {
    __hk.lightHour = 10.5;
    __hk.camera({ targetX: x + 6, targetZ: z - 4, distance: 56, yaw: 0.55, pitchOffset: -0.18 });
  }, harbor);
  await frames(page, 6);
  await page.screenshot({ path: `${outDir}${engine}-overview.png` });

  const stats = await page.evaluate(() => window.engineLab ?? null);
  clean();
  assert.deepEqual(warnings, [], `Unexpected warnings on ${engine}: ${warnings.join("; ")}`);
  await page.close();
  return stats;
}

await withLab(async (browser, url) => {
  const threeStats = await capture(browser, url, "three");
  const wgpuStats = await capture(browser, url, "wgpu");
  console.log("Visual verification complete", { threeStats, wgpuStats });
});
