import { beforeEach, expect, it } from "vitest";
import { addUp, clockShare, grade, PaceMeter, perSecond, type Frame } from "./pace.ts";

const town = {};
let events: string[];
let meter: PaceMeter;
let at: Frame;
const MINUTE = 60_000;

/** Runs the island with a picture every `wait` ms. `clock` is the share of the promised speed it reaches. */
function run(ms: number, wait: number, { speed = 1, clock = 1, drawn = true } = {}) {
  for (const end = at.now + ms; at.now < end;) {
    at = { now: at.now + wait, town: at.town, island: at.island + wait * speed * clock, speed, drawn };
    meter.frame(at);
  }
}
beforeEach(() => {
  events = [];
  meter = new PaceMeter((event) => events.push(event), () => ({ dpr: 200, graphics: "webgl" }));
  at = { now: 1000, town, island: 0, speed: 1, drawn: true };
  meter.frame(at);
});

it("adds up pictures and time, so one long hitch weighs what it lasted", () => {
  run(2000, 20);
  meter.restart();
  run(1000, 10);
  run(1000, 200);
  const pace = meter.report()!;
  expect(pace).toMatchObject({ time: 2000, frames: 105, slow: 1000, clock: 2000, dpr: 200, graphics: "webgl" });
  // The mean of the momentary rates would claim 95 pictures a second.
  expect(perSecond(pace)).toBe(52.5);
});

it("measures the clock against the chosen speed, beyond the 100 ms the loop allows", () => {
  run(2000, 150);
  meter.restart();
  run(6000, 150, { speed: 3, clock: 2 / 3 });
  expect(clockShare(meter.report()!)).toBeCloseTo(2 / 3, 2);
});

it("ignores pauses, dialogs, settled frames, hidden tabs, sleep and another island", () => {
  run(2000, 20);
  meter.restart();
  run(2000, 20);
  const before = meter.report();
  run(60_000, 1000, { speed: 0 }); // a dialog
  run(60_000, 1000, { drawn: false }); // nothing changed on screen
  meter.suspend(); // the tab went away
  at.now += 400;
  meter.frame(at);
  at = { ...at, now: at.now + 3_600_000 }; // the device slept
  meter.frame(at);
  at = { ...at, now: at.now + 900, town: {}, island: 9e9 }; // another island opened
  meter.frame(at);
  expect(meter.report()).toEqual(before);
});

it("counts a stall that drew nothing as one long wait", () => {
  run(2000, 20);
  meter.restart();
  run(2000, 20);
  // The loop drops a wait over a second and has nothing new to show until the next picture.
  at = { ...at, now: at.now + 1500, drawn: false };
  meter.frame(at);
  at = { ...at, now: at.now + 20, island: at.island + 20, drawn: true };
  meter.frame(at);
  expect(meter.report()).toMatchObject({ time: 3520, frames: 101, slow: 1520, clock: 2020 });
});

it("leaves out the first two seconds after opening an island or coming back", () => {
  meter.restart();
  run(1500, 500);
  run(500, 500);
  expect(meter.report()).toBeUndefined();
  run(1000, 20);
  expect(meter.report()).toMatchObject({ slow: 0 });
  meter.suspend();
  meter.frame((at = { ...at, now: at.now + 20 }));
  run(2000, 500);
  expect(meter.report()).toMatchObject({ slow: 0 });
});

it("grades three minutes once, and again at minute 20 without the easy beginning", () => {
  run(2 * MINUTE, 16);
  expect(events).toEqual([]);
  run(2 * MINUTE, 16);
  expect(events).toEqual(["pace-smooth"]);
  run(30 * MINUTE, 150, { clock: 0.65 });
  expect(events).toEqual(["pace-smooth", "later-slow", "later-clock"]);
});

it("tells smooth, choppy and slow apart", () => {
  const tally = (wait: number, hitches = 0) =>
    addUp([
      { time: 100_000, frames: 100_000 / wait, slow: 0, clock: 100_000 },
      { time: hitches * 200, frames: hitches, slow: hitches * 200, clock: hitches * 200 },
    ]);
  expect([16.7, 33.4, 45, 90].map((wait) => grade(tally(wait)))).toEqual(["smooth", "smooth", "choppy", "slow"]);
  expect(grade(tally(16.7, 200))).toBe("choppy");
});
