import { withLab, watch, start, sizes, frames } from "./browser-kit.mjs";
import { json, runFolder } from "./runs.mjs";
import os from "node:os";
import { parseArgs } from "node:util";
import { execFileSync } from "node:child_process";
const { values } = parseArgs({
  options: {
    frames: { type: "string", default: "120" },
    slowdown: { type: "string", default: "1" },
    layout: { type: "string", default: "landscape" },
    scenes: { type: "string", default: "settlement,town,city" },
  },
});
const slowdown = Number(values.slowdown);
if (!Number.isFinite(slowdown) || slowdown < 1 || slowdown > 20) throw Error("Choose a CPU slowdown from 1 to 20");
const count = Number(values.frames);
if (!Number.isInteger(count) || count < 10 || count > 500) throw Error("Choose 10–500 frames");
const dir = runFolder("bench");
const [width, height] = sizes[values.layout];
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const round = (n) => Math.round(n * 100) / 100;
await withLab(async (browser, url) => {
  const page = await browser.newPage({ viewport: { width, height } });
  const clean = watch(page);
  await start(page, url);
  const cdp = slowdown > 1 ? await page.context().newCDPSession(page) : null;
  const settings = {
    slowdown,
    mode: "Vite lab",
    viewport: { width, height },
    sampleCount: count,
    dirty: !!execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim(),
    browser: browser.version(),
    os: os.platform() + " " + os.release(),
    cpu: os.cpus()[0].model,
    ram: os.totalmem(),
    revision: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    ...(await page.evaluate(() => __hk.graphics())),
  };
  json(dir + "/settings.json", settings);
  for (const scene of values.scenes.split(",")) {
    const modes = scene === "rush" ? ["follow"] : ["normal", "moving", "close", "overview", "night", "paused"];
    for (const mode of modes) {
      if (mode === "follow") {
        await page.goto(url + "?scenario=district&showcase=routes&panel=0");
        await page.locator(".street-stops button").first().waitFor({ timeout: 90000 });
        await page.locator('[data-action="visit-control"][data-id="pause"]').click();
        await page.waitForFunction(() => __hk.state().tick > 390);
      } else {
        await page.evaluate(
          async ({ scene, mode }) => {
            await __hk.load(scene);
            __hk.lightHour = mode === "night" ? 22 : 11;
            __hk.preset(mode);
            if (mode !== "paused") __hk.speed(1);
            __hk.camera({});
          },
          { scene, mode },
        );
        await page.waitForFunction(() => !__hk.planning);
      }
      await cdp?.send("Emulation.setCPUThrottlingRate", { rate: slowdown });
      await frames(page, 15);
      const { samples, heap, tick, buildings, seed, traffic } = await page.evaluate(
        async ({ count, mode }) => {
          __hk.samples.length = 0;
          const s = __hk.state(),
            tick = s.tick,
            traffic = __hk.streetStats();
          for (let i = 0; i < count; i++) {
            if (mode === "moving") __hk.camera({ yaw: Math.PI / 4 + i * 0.012 });
            await new Promise(requestAnimationFrame);
          }
          return {
            samples: __hk.samples.slice(),
            traffic,
            tick,
            heap: performance.memory?.usedJSHeapSize ?? null,
            buildings: s.buildings.length,
            seed: s.seed,
          };
        },
        { count, mode },
      );
      clean();
      await cdp?.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      const framesMs = samples.map((f) => f.dt).sort((a, b) => a - b);
      const by = (key) => round(mean(samples.map((f) => f[key])));
      const drawn = samples.filter((f) => f.drawn).length;
      const summary = {
        scene,
        mode,
        seed,
        simulationSteps: samples.reduce((n, f) => n + f.steps, 0),
        tick,
        buildings,
        drawn,
        callbacks: samples.length,
        callbackHz: round(1000 / mean(framesMs)),
        fps: round((1000 * drawn) / samples.length / mean(framesMs)),
        medianMs: framesMs[Math.floor(0.5 * framesMs.length)],
        p95Ms: framesMs[Math.ceil(0.95 * framesMs.length) - 1],
        cpuMs: by("cpu"),
        simulationMs: by("simulation"),
        calls: by("calls"),
        triangles: by("triangles"),
        heap,
      };
      console.log(scene, mode, summary.fps, "fps", summary.calls, "calls", summary.triangles, "triangles");
      json(dir + "/" + scene + "-" + mode + ".json", { summary, traffic, samples });
    }
  }
});
