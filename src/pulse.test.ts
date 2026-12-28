import { beforeEach, expect, it } from "vitest";
import { createInitialState } from "./engine/simulation.ts";
import type { GameState } from "./engine/types.ts";
import { languageCodes } from "./i18n/locale.ts";
import { Pulse } from "./pulse.ts";
import { gameEvents } from "./site-events.ts";

let state: GameState;
let events: string[];
let pulse: Pulse;
let now: number;
const step = (playing = true) => pulse.step(now, { state, playing });
/** Plays for some seconds with a sample every second and an input every `every` seconds. */
function play(seconds: number, every = 10) {
  for (let i = 0; i < seconds; i++) {
    now += 1000;
    if (i % every === 0) pulse.touch(now);
    step();
  }
}

beforeEach(() => {
  state = createInitialState(1492);
  events = [];
  now = 0;
  pulse = new Pulse((event) => events.push(event), () => ["desktop", "webgpu"]);
});

it("reports the device once play begins, never from the title screen", () => {
  step(false);
  expect(events).toEqual([]);
  step();
  step();
  expect(events).toEqual(["desktop", "webgpu"]);
});

it("counts only active foreground minutes", () => {
  play(299);
  expect(events).not.toContain("minutes5");
  play(3);
  expect(events).toContain("minutes5");
  // One tap, then the device lies on the table. Only its first minute counts.
  play(3600, 3600);
  expect(events).not.toContain("minutes15");
  // Time on the title screen is a gap, not play.
  step(false);
  now += 3_600_000;
  pulse.touch(now);
  step(false);
  step();
  expect(events).not.toContain("minutes15");
});

it("notes a long game once, after ten active minutes", () => {
  let long = 0;
  pulse = new Pulse(() => {}, () => [], () => long++);
  play(590);
  expect(long).toBe(0);
  play(700);
  expect(long).toBe(1);
});

it("reports what happens now, never what an opened town already had", () => {
  state.stats.harborStage = 3;
  state.stats.festivals = 7;
  state.stats.peakPopulation = 120;
  play(2);
  expect(events).toEqual(["desktop", "webgpu"]);
  events = [];
  state.stats.harborStage = 5;
  state.stats.festivals = 8;
  state.stats.peakPopulation = 201;
  play(1);
  expect(events).toEqual(["step4", "step5", "residents200", "festival"]);
});

it("starts over on another island or an earlier save", () => {
  play(1);
  events = [];
  state = createInitialState(77);
  state.stats.tradesCompleted = 40;
  play(1);
  expect(events).toEqual([]);
  state.tick = 500;
  play(1);
  state = { ...state, tick: 100, stats: { ...state.stats, tradesCompleted: 60 } };
  play(1);
  expect(events).toEqual([]);
  state.stats.tradesCompleted++;
  play(1);
  expect(events).toEqual(["trade"]);
});

it("knows every language the game speaks", () => {
  for (const language of languageCodes) expect(gameEvents).toContain("language-" + language);
});
