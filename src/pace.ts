/** How fast pictures arrive and whether the island clock keeps time. Pure arithmetic on what the main loop reports. */
import type { SessionPace } from "./recording/types.ts";
import type { PlayEventName } from "./site-events.ts";

/** Pictures further apart than this (fewer than 20 a second) look like stutter. */
const STUTTER = 50;
/** A longer gap means the device or the tab slept. */
const ASLEEP = 5000;
/** Shaders, textures and the picture quality settle in the first moments after an island opens or comes back. */
const WARM_UP = 2000;
/** Running time that makes one anonymous grade, and when a page load gets its two grades. */
const FAIR = 3 * 60_000;
const GRADES = [
  { name: "pace", at: FAIR },
  { name: "later", at: 20 * 60_000 },
] as const;

export interface Frame {
  now: number; // raw timestamp, never capped
  town: object; // identity of the open island
  island: number; // island time in ms, including the unfinished tick
  speed: number; // 0 while a dialog, a pause or the title screen stops the island
  drawn: boolean;
}

/** Sums only. Averaging momentary rates would overweight the fast frames. */
export interface Tally {
  time: number; // ms with a running, visible island
  frames: number;
  slow: number; // ms of `time` spent waiting more than 50 ms for a picture
  clock: number; // ms the island clock advanced, at the chosen speed
}
const empty = (): Tally => ({ time: 0, frames: 0, slow: 0, clock: 0 });

export const perSecond = (t: Tally) => (t.time ? (t.frames * 1000) / t.time : 0);
/** Share of the promised speed that the island really reached. */
export const clockShare = (t: Tally) => (t.time ? t.clock / t.time : 0);
export const clockLate = (t: Tally) => clockShare(t) < 0.9;

export type Grade = "smooth" | "choppy" | "slow";
export function grade(t: Tally): Grade {
  const rate = perSecond(t);
  if (rate < 15) return "slow";
  return rate < 25 || t.slow > t.time * 0.15 ? "choppy" : "smooth";
}

export function addUp(tallies: Tally[]): Tally {
  const sum = empty();
  for (const t of tallies) for (const key of Object.keys(sum) as (keyof Tally)[]) sum[key] += t[key];
  return sum;
}

export class PaceMeter {
  private sample = empty();
  private session = empty();
  private last?: Frame;
  private warm = 0;
  private running = 0;
  private graded = 0;

  private readonly emit: (event: PlayEventName) => void;
  private readonly device: () => Pick<SessionPace, "dpr" | "drawn" | "quality" | "graphics">;

  // Plain assignments, because tools/recordings.mjs loads this file without a build.
  constructor(emit: PaceMeter["emit"], device: PaceMeter["device"]) {
    this.emit = emit;
    this.device = device;
  }

  /** Call once per animation frame. Only the time between two running, drawn frames of one island counts. */
  frame(frame: Frame) {
    const last = this.last;
    // A running island that shows nothing new is a stall. The wait goes on until the next picture.
    if (last?.speed && last.drawn && frame.speed && !frame.drawn && last.town === frame.town) return;
    this.last = frame;
    if (last?.town !== frame.town) this.warm = 0;
    if (!last || !last.speed || !frame.speed || !last.drawn || !frame.drawn || last.town !== frame.town) return;
    const wait = frame.now - last.now;
    if (wait <= 0 || wait > ASLEEP) return;
    if (this.warm < WARM_UP) {
      this.warm += wait;
      return;
    }
    const next = GRADES[this.graded];
    this.running += wait;
    // Each grade covers the three minutes before it, never the whole time since the page opened.
    const sampled = next && this.running > next.at - FAIR;
    for (const tally of sampled ? [this.sample, this.session] : [this.session]) {
      tally.time += wait;
      tally.frames++;
      if (wait > STUTTER) tally.slow += wait;
      tally.clock += (frame.island - last.island) / frame.speed;
    }
    if (!next || this.running < next.at) return;
    this.emit(`${next.name}-${grade(this.sample)}`);
    if (clockLate(this.sample)) this.emit(`${next.name}-clock`);
    this.sample = empty();
    this.graded++;
  }

  /** The tab was hidden. The next picture has nothing to be compared with. */
  suspend() {
    this.last = undefined;
    this.warm = 0;
  }

  /** A new voluntary recording begins. */
  restart() {
    this.session = empty();
  }

  /** The recording's numbers so far, or nothing before the island has run. */
  report(): SessionPace | undefined {
    const { time, frames, slow, clock } = this.session;
    if (time < 1000) return undefined;
    return {
      time: Math.round(time), frames, slow: Math.round(slow), clock: Math.max(0, Math.round(clock)), ...this.device(),
    };
  }
}
