import { expect, it } from "vitest";
import { computeEconomySummary, createInitialState } from "../engine/simulation.ts";
import { renderModal } from "./modals.ts";
import { renderTopBar } from "./panels.ts";
import { FrameWindow, performanceModes } from "./performanceOverlay.ts";

it("counts real drawing intervals, with the same strict threshold as the rush test", () => {
  const meter = new FrameWindow();
  meter.draw(1000, 0);
  expect(meter.report(true)).toBeNull();
  meter.draw(1100, 2);
  meter.draw(1350, 4);
  expect(meter.report(true)).toEqual({ fps: 6, frame: 175, loop: 3, p95: 250, pauses: 1, history: [100, 250] });
  meter.suspend();
  meter.draw(80000, 3);
  meter.draw(80020, 2);
  expect(meter.report(true)).toMatchObject({ fps: 50, p95: 20, pauses: 1, history: [20] });
});

it("keeps a bounded graph and a responsive half-second FPS reading", () => {
  const meter = new FrameWindow();
  meter.draw(0, 0);
  meter.draw(200, 1);
  for (let i=1; i<=120; i++) meter.draw(200 + i*25, 4);
  for (let i=1; i<=50; i++) meter.draw(3200 + i*10, 2);
  const report = meter.report(true)!;
  expect(report.history).toEqual([...Array(70).fill(25), ...Array(50).fill(10)]);
  expect(report).toMatchObject({ fps: 100, loop: 2, frame: 10, p95: 25, pauses: 1 });
  expect(meter.report(false)).toMatchObject({ fps: 100, history: [] });
});

it("offers all four overlay levels in the menu and a direct toggle button in the top bar", () => {
  const town = createInitialState();
  const econ = computeEconomySummary(town);
  for (const trial of [true, false]) for (const performanceMode of performanceModes) {
    const menu = renderModal(town, econ, "menu",
      { trial, bookTab: "goals", confirmNewIsland: false, performanceMode });
    expect(menu.match(/data-action="performance"/g)).toHaveLength(performanceModes.length);
    expect(menu).toContain(`data-action="performance" data-id="${performanceMode}" aria-pressed="true"`);
  }
  const offBar = renderTopBar(town, econ, { music: 40, effects: 40, voice: 0 }, false, "off");
  const activeBar = renderTopBar(town, econ, { music: 40, effects: 40, voice: 0 }, false, "bar");
  expect(offBar).toContain('data-action="cycle-performance" aria-pressed="false"');
  expect(activeBar).toContain('data-action="cycle-performance" aria-pressed="true"');
});
