// Focused hitch harness for resuming a paused island and running its first simulation ticks.
// Separates real player hitches (un-warmed SFX synthesis, first-tick routing/HUD) from
// Chromium's cold AudioContext / userActivation benchmark interaction. Uses existing prebuilt Wasm.
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { withLab, frames } from "../../browser-kit.mjs";
import { runFolder, json } from "../../runs.mjs";
import { viewport } from "../extract.mjs";
import { monitor } from "../replay.mjs";

const { values } = parseArgs({
  options: {
    engines: { type: "string", default: "three" },
    scenes: { type: "string", default: "city" },
    modes: { type: "string", default: "warm-audio,muted,cold-audio" },
    frames: { type: "string", default: "90" },
  },
});

const count = Number(values.frames);
assert.ok(Number.isInteger(count) && count >= 30 && count <= 300);

async function runCase(browser, url, engine, scene, mode) {
  const page = await browser.newPage({ viewport, hasTouch: true });
  const clean = monitor(page);
  try {
    // Observe real playback so a failed audio worker cannot look like a faster run.
    await page.addInitScript(() => {
      const probe = window.audioProbe = { opened: 0, deviceMs: 0, surf: 0, cues: 0 };
      window.AudioContext = class extends AudioContext {
        constructor(...args) {
          const start = performance.now();
          super(...args);
          probe.deviceMs += performance.now() - start;
          probe.opened++;
        }
        createBufferSource() {
          const source = super.createBufferSource();
          const start = source.start.bind(source);
          source.start = (...args) => {
            start(...args);
            if (source.loop) probe.surf++;
            else if (source.buffer?.sampleRate === 32000) probe.cues++;
          };
          return source;
        }
      };
    });
    if (mode === "muted") {
      await page.addInitScript(() => localStorage.setItem("hafenkrone.sound.enabled.v1", "false"));
    }
    const query = new URLSearchParams({ scenario: scene, panel: "0", engine });
    await page.goto(url + "?" + query);
    await page.waitForFunction(() => window.__hk?.error || (window.__hk?.ready && !__hk.planning), null, { timeout: 90000 });
    const pose = await page.evaluate((s) => {
      if (__hk.error) throw Error(__hk.error);
      __hk.hold = true;
      __hk.lightHour = 11;
      if (s === "district") {
        __hk.step(390);
        __hk.camera({ targetX: 81, targetZ: 76, yaw: 0.34, pitchOffset: 0.2, distance: 56 });
      } else if (s === "city") {
        __hk.camera({ targetX: 75, targetZ: 78, yaw: 0.7, pitchOffset: 0, distance: 40 });
      } else {
        __hk.preset("harbor");
        __hk.camera({ distance: 12, yaw: 0.44, pitchOffset: 0.08 });
      }
      document.getElementById("hud-root").style.visibility = "hidden";
      return JSON.parse(__hk.export()).lab.camera;
    }, scene);

    if (mode === "warm-audio") {
      // Simulate a real player who already interacted with the page before resuming speed.
      await page.mouse.click(20, 20);
      await frames(page, 10);
    } else {
      await frames(page, 5);
    }
    clean();

    const data = await page.evaluate(
      async ({ count, pose }) => {
        const raf = () => new Promise(requestAnimationFrame);
        const orbit = (i) =>
          __hk.camera({ yaw: pose.yaw + i * 0.009, distance: pose.distance * (1 - 0.18 * Math.sin((Math.PI * i) / count)) });
        for (let i = -20; i < 0; i++) {
          orbit(i);
          await raf();
        }
        __hk.samples.length = 0;
        const startTick = __hk.state().tick;
        const before = {...window.audioProbe};
        const t0 = performance.now();
        __hk.hold = false;
        __hk.speed(1);
        const resumeMs = performance.now() - t0;
        for (let i = 0; i < count; i++) {
          orbit(i);
          await raf();
        }
        const endTick = __hk.state().tick;
        __hk.speed(0);
        return { startTick, endTick, resumeMs, before, audio: {...window.audioProbe}, samples: __hk.samples.slice() };
      },
      { count, pose },
    );
    clean();
    assert.ok(data.endTick > data.startTick, "Island clock failed to advance");

    assert.equal(data.before.opened, Number(mode === "warm-audio"), "Unexpected audio state before resume");
    assert.equal(data.audio.opened, Number(mode !== "muted"));
    assert.equal(data.audio.surf, mode === "muted" ? 0 : 2);
    if (mode !== "muted") assert.ok(data.audio.cues > data.before.cues, "No speed or ship sound played");
    const samples = data.samples;
    const stepSamples = samples.map((s, i) => ({ i, ...s })).filter((s) => s.steps > 0);
    const firstStep = stepSamples[0] ?? null;
    const laterSteps = stepSamples.slice(1);
    const meanLater = (k) => (laterSteps.length ? laterSteps.reduce((a, s) => a + s[k], 0) / laterSteps.length : 0);
    const maxDt = Math.max(...samples.map((s) => s.dt));
    const maxCpu = Math.max(...samples.map((s) => s.cpu));
    const over25 = samples.filter((s) => s.dt > 25).length;

    const summary = {
      engine,
      scene,
      mode,
      deviceMs: +data.audio.deviceMs.toFixed(2),
      cues: data.audio.cues - data.before.cues,
      ticks: data.endTick - data.startTick,
      resumeMs: +data.resumeMs.toFixed(2),
      firstFrameDt: +(samples[0]?.dt ?? 0).toFixed(2),
      firstFrameCpu: +(samples[0]?.cpu ?? 0).toFixed(2),
      firstStepFrame: firstStep?.i ?? -1,
      firstStepCpu: +(firstStep?.cpu ?? 0).toFixed(2),
      firstStepSim: +(firstStep?.simulation ?? 0).toFixed(2),
      laterStepMeanCpu: +meanLater("cpu").toFixed(2),
      laterStepMeanSim: +meanLater("simulation").toFixed(2),
      maxDt: +maxDt.toFixed(2),
      maxCpu: +maxCpu.toFixed(2),
      over25,
    };
    console.log(
      `${engine}/${scene}/${mode}:`,
      `resume=${summary.resumeMs}ms`,
      `f0.dt=${summary.firstFrameDt}ms`,
      `tick1@${summary.firstStepFrame}(cpu=${summary.firstStepCpu}ms,sim=${summary.firstStepSim}ms)`,
      `later(cpu=${summary.laterStepMeanCpu}ms,sim=${summary.laterStepMeanSim}ms)`,
      `maxDt=${summary.maxDt}ms over25=${summary.over25}`,
    );
    return { summary, samples };
  } finally {
    await page.close();
  }
}

const out = runFolder("hitch-check");
await withLab(async (browser, url) => {
  const results = [];
  for (const engine of values.engines.split(",")) {
    for (const scene of values.scenes.split(",")) {
      for (const mode of values.modes.split(",")) {
        const res = await runCase(browser, url, engine, scene, mode);
        results.push(res.summary);
        json(`${out}/${engine}-${scene}-${mode}.json`, res);
      }
    }
  }
  json(`${out}/results.json`, { count, results });
});
