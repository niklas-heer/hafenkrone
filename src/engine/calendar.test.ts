import { describe, expect, it } from "vitest";
import { TICK_MS } from "./buildings.ts";
import {
  advanceIslandClock,
  endPlanAt,
  finishIslandFrame,
  interpolatePendingTick,
  islandTime,
  MAX_CAMERA_DT_MS,
  MAX_CARRY_DEBT_MS,
  MAX_PLANNING_DEBT_MS,
  MAX_STEPS_PER_FRAME,
  phaseForHour,
  planIslandFrame,
  STALL_FRAME_MS,
  TICKS_PER_DAY,
  yearProgress,
  type IslandClockState,
} from "./calendar.ts";

const at = (day: number, hour: number) => (day - 1) * TICKS_PER_DAY + (hour - 9) * 60;

describe("advanceIslandClock", () => {
  it("keeps animating during a slow replan without spending another simulation tick", () => {
    expect(interpolatePendingTick(0, 100)).toBe(100);
    let ms = 0;
    for (let frame = 0; frame < 60; frame++) {
      const next = interpolatePendingTick(ms, ms + 20);
      expect(next).toBeGreaterThan(ms);
      expect(next).toBeLessThan(250);
      ms = next;
    }
    expect(ms).toBeCloseTo(interpolatePendingTick(0, 1200), 9);
    expect(interpolatePendingTick(ms, ms)).toBe(ms);
    expect(advanceIslandClock(224, ms, 20, 1).steps).toBe(1);
    // At 3×, the first step of a two-step frame may have opened a house.
    const fast = advanceIslandClock(223, 210, 100, 3);
    expect(interpolatePendingTick(0, 250 + fast.remainderMs)).toBeLessThan(250);
  });

  it("holds the exact frame during a mid-tick pause and resumes without catch-up", () => {
    const running = advanceIslandClock(100, 220, 30, 2);
    expect(running).toEqual({ steps: 1, remainderMs: 30, islandMs: 25_280 });
    const paused = advanceIslandClock(101, running.remainderMs, 60_000, 0);
    expect(paused).toEqual({ ...running, steps: 0 });
    const resumed = advanceIslandClock(101, paused.remainderMs, 75, 3);
    expect(resumed).toEqual({ steps: 1, remainderMs: 5, islandMs: 25_505 });
  });

  it("reaches the same animation time at every speed, including two ticks in one frame", () => {
    const normal = advanceIslandClock(19, 210, 300, 1);
    expect(normal).toEqual({ steps: 2, remainderMs: 10, islandMs: 5260 });
    expect(advanceIslandClock(19, 210, 150, 2)).toEqual(normal);
    expect(advanceIslandClock(19, 210, 100, 3)).toEqual(normal);
  });
});

describe("planIslandFrame and finishIslandFrame", () => {
  function runFrames(fps: number, durationSec: number, speed: 0 | 1 | 2 | 3) {
    const dt = 1000 / fps;
    const totalFrames = Math.round(fps * durationSec);
    let tick = 0;
    let clock: IslandClockState = { debtMs: 0, renderMs: 0 };
    let lastIslandMs = 0;
    let maxSteps = 0;
    for (let i = 0; i < totalFrames; i++) {
      const plan = planIslandFrame(clock, dt, speed, false);
      maxSteps = Math.max(maxSteps, plan.steps);
      tick += plan.steps;
      const settled = finishIslandFrame(tick, clock, plan, plan.steps, false);
      clock = settled.clock;
      expect(clock.renderMs).toBeGreaterThanOrEqual(0);
      expect(clock.renderMs).toBeLessThan(TICK_MS);
      expect(settled.islandMs).toBeGreaterThanOrEqual(lastIslandMs);
      lastIslandMs = settled.islandMs;
    }
    return { tick, clock, islandMs: lastIslandMs, maxSteps };
  }

  it.each([60, 30, 10, 6, 3, 2])("keeps real time at %i fps across 1x, 2x, and 3x", (fps) => {
    for (const speed of [1, 2, 3] as const) {
      const { tick, islandMs, maxSteps } = runFrames(fps, 10, speed);
      const expectedTicks = 40 * speed;
      // Within 1 tick of exact real time over 10 seconds (accounts for sub-tick remainder).
      expect(Math.abs(tick - expectedTicks)).toBeLessThanOrEqual(1);
      expect(islandMs).toBeCloseTo(10_000 * speed, 1);
      expect(maxSteps).toBeLessThanOrEqual(MAX_STEPS_PER_FRAME);
    }
  });

  it("separates uncapped quality time, 100 ms camera clamp, and bounded simulation time", () => {
    const clock: IslandClockState = { debtMs: 0, renderMs: 0 };
    const slow = planIslandFrame(clock, 333, 1, false);
    expect(slow.cameraDtMs).toBe(MAX_CAMERA_DT_MS);
    expect(slow.qualityDtMs).toBe(333);
    expect(slow.steps).toBe(1);
    expect(slow.availableMs).toBe(333);

    const verySlow = planIslandFrame(clock, 750, 1, false);
    expect(verySlow.cameraDtMs).toBe(MAX_CAMERA_DT_MS);
    expect(verySlow.qualityDtMs).toBe(750);
    expect(verySlow.availableMs).toBe(500);
    expect(verySlow.steps).toBe(2);
  });

  it("discards long stalls, device sleep, hidden tabs, and dialogs without fast-forwarding", () => {
    const start: IslandClockState = { debtMs: 420, renderMs: 120 };
    for (const [elapsed, speed, stopped] of [
      [STALL_FRAME_MS + 1, 1, false],
      [60_000, 3, false],
      [400, 1, true],
      [400, 0, false],
    ] as const) {
      const plan = planIslandFrame(start, elapsed, speed, stopped);
      expect(plan.discarded).toBe(true);
      expect(plan.steps).toBe(0);
      expect(plan.qualityDtMs).toBe(0);
      const settled = finishIslandFrame(50, start, plan, 0, false);
      expect(settled.clock.renderMs).toBe(120);
      expect(settled.clock.debtMs).toBe(120);
      expect(settled.islandMs).toBe(50 * TICK_MS + 120);
    }
  });

  it("bounds work per frame and carried debt when CPU budget interrupts stepping", () => {
    let tick = 10;
    let clock: IslandClockState = { debtMs: 0, renderMs: 0 };
    let lastIslandMs = tick * TICK_MS;
    // Simulate a slow CPU that can only complete 1 tick per 300 ms frame at 3x.
    for (let i = 0; i < 20; i++) {
      const plan = planIslandFrame(clock, 300, 3, false);
      expect(plan.steps).toBeLessThanOrEqual(MAX_STEPS_PER_FRAME);
      const executed = Math.min(1, plan.steps);
      tick += executed;
      const settled = finishIslandFrame(tick, clock, plan, executed, false);
      clock = settled.clock;
      expect(clock.debtMs).toBeLessThanOrEqual(MAX_CARRY_DEBT_MS);
      expect(clock.renderMs).toBeGreaterThanOrEqual(0);
      expect(clock.renderMs).toBeLessThan(TICK_MS);
      expect(settled.islandMs).toBeGreaterThanOrEqual(lastIslandMs);
      lastIslandMs = settled.islandMs;
    }
    expect(tick).toBe(30);
  });

  it("holds small bounded catch-up during short street planner waits and eases animation smoothly", () => {
    let tick = 224;
    let clock: IslandClockState = { debtMs: 180, renderMs: 180 };
    let lastIslandMs = tick * TICK_MS + clock.renderMs;

    // 100 ms async route wait at 1x: no ticks run, render eases < TICK_MS, debt carries 280 ms.
    const wait1 = planIslandFrame(clock, 100, 1, false);
    const s1 = finishIslandFrame(tick, clock, wait1, 0, true);
    expect(s1.clock.renderMs).toBeGreaterThan(180);
    expect(s1.clock.renderMs).toBeLessThan(TICK_MS);
    expect(s1.clock.debtMs).toBe(280);
    expect(s1.islandMs).toBeGreaterThan(lastIslandMs);
    clock = s1.clock;
    lastIslandMs = s1.islandMs;

    // Once the fresh plan arrives on the next 16 ms frame, the missed tick catches up cleanly.
    const resume = planIslandFrame(clock, 16, 1, false);
    expect(resume.steps).toBe(1);
    tick += resume.steps;
    const s2 = finishIslandFrame(tick, clock, resume, resume.steps, false);
    expect(s2.clock.renderMs).toBeCloseTo(46, 5);
    expect(s2.clock.debtMs).toBeCloseTo(46, 5);
    expect(s2.islandMs).toBeGreaterThan(lastIslandMs);

    // Long route waits stay bounded at MAX_PLANNING_DEBT_MS and never burst after a pause.
    let longClock: IslandClockState = { debtMs: 0, renderMs: 0 };
    for (let i = 0; i < 10; i++) {
      const p = planIslandFrame(longClock, 200, 3, false);
      longClock = finishIslandFrame(tick, longClock, p, 0, true).clock;
      expect(longClock.renderMs).toBeLessThan(TICK_MS);
      expect(longClock.debtMs).toBeLessThanOrEqual(MAX_PLANNING_DEBT_MS);
    }
    const paused = planIslandFrame(longClock, 16, 0, false);
    const afterPause = finishIslandFrame(tick, longClock, paused, 0, true);
    expect(afterPause.clock.debtMs).toBe(afterPause.clock.renderMs);
  });

  it("keeps nothing of a fast stretch that a fire or ship ended early", () => {
    const clock: IslandClockState = { debtMs: 200, renderMs: 200 };
    const plan = planIslandFrame(clock, 500, 3, false);
    expect(plan.steps).toBe(6);
    const settled = finishIslandFrame(11, clock, endPlanAt(plan, 1), 1, false);
    expect(settled.clock).toEqual({ debtMs: 0, renderMs: 0 });
    // One whole tick later, so nothing on screen jumps back.
    expect(settled.islandMs).toBe(11 * TICK_MS);
  });

  it("changes speed smoothly mid-tick without jumping backwards or ahead", () => {
    let tick = 10;
    let clock: IslandClockState = { debtMs: 100, renderMs: 100 };
    let lastIslandMs = tick * TICK_MS + 100;
    for (const [dt, speed] of [[166, 1], [166, 3], [50, 0], [166, 2], [16, 1]] as const) {
      const plan = planIslandFrame(clock, dt, speed, false);
      tick += plan.steps;
      const settled = finishIslandFrame(tick, clock, plan, plan.steps, false);
      clock = settled.clock;
      expect(settled.islandMs).toBeGreaterThanOrEqual(lastIslandMs);
      expect(clock.renderMs).toBeGreaterThanOrEqual(0);
      expect(clock.renderMs).toBeLessThan(TICK_MS);
      lastIslandMs = settled.islandMs;
    }
  });
});

describe("islandTime", () => {
  it("starts at Year 1, Day 1, 09:00 in spring daylight", () => {
    expect(islandTime(0)).toEqual({ hour: 9, day: 1, year: 1, season: 0, phase: "day" });
  });

  it("keeps fractional ticks in the hour", () => {
    expect(islandTime(30.5).hour).toBeCloseTo(9 + 30.5 / 60);
  });

  it("rolls the date at midnight", () => {
    const beforeMidnight = 15 * 60 - 1;
    expect(islandTime(beforeMidnight)).toMatchObject({ day: 1, year: 1 });
    expect(islandTime(beforeMidnight).hour).toBeCloseTo(23 + 59 / 60);
    expect(islandTime(15 * 60)).toMatchObject({ hour: 0, day: 2, phase: "night" });
  });

  it("walks three days per season and twelve per year", () => {
    expect(islandTime(at(3, 12)).season).toBe(0);
    expect(islandTime(at(4, 12))).toMatchObject({ day: 4, season: 1 });
    expect(islandTime(at(7, 12)).season).toBe(2);
    expect(islandTime(at(12, 23))).toMatchObject({ day: 12, season: 3, year: 1 });
    expect(islandTime(at(13, 0))).toMatchObject({ day: 1, season: 0, year: 2 });
    expect(islandTime(at(12 * 5 + 1, 10))).toMatchObject({ day: 1, year: 6 });
  });

  it("names the phases at their boundaries", () => {
    expect([4.99, 5, 7.99, 8, 16.99, 17, 19.99, 20].map(phaseForHour)).toEqual([
      "night", "dawn", "dawn", "day", "day", "dusk", "dusk", "night",
    ]);
  });

  it("is deterministic and tolerates invalid ticks", () => {
    expect(islandTime(123_456)).toEqual(islandTime(123_456));
    expect(islandTime(-50)).toEqual(islandTime(0));
    expect(islandTime(Number.NaN)).toEqual(islandTime(0));
  });

  it("reports year progress between 0 and 1", () => {
    expect(yearProgress(islandTime(0))).toBeCloseTo(9 / 24 / 12);
    expect(yearProgress(islandTime(at(12, 23.99)))).toBeLessThan(1);
  });
});
