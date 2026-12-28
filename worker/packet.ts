import { isTarget } from "../src/recording/targets.ts";
import { actions, type Input, type Packet, type PlayEvent, type SessionPace, type SessionStats } from "../src/recording/types.ts";

const MAX_MS = 48 * 60 * 60 * 1000;
const MAX_TICK = 1e10;
const MAX_COUNT = 1e7;
const MAX_POPULATION = 1e7;
const MAX_VALUE = 2_147_483_647;
const MAX_SEQ = 1_000_000;
const MAX_EVENTS = 80;

// Lowercase only, as crypto.randomUUID writes it: one session has exactly one spelling.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const BUILD = /^[A-Za-z0-9_-]{5,24}$/;

// Record types make the compiler demand every field and option of the shared format.
const keys = <T extends string>(all: Record<T, true>): ReadonlySet<unknown> => new Set(Object.keys(all));
const PACKET = keys<keyof Packet>({ version: true, seq: true, stats: true, events: true });
const STATS = keys<keyof SessionStats>({
  id: true, elapsed: true, visible: true, active: true, playing: true, stage: true, tick: true,
  population: true, layout: true, mode: true, counts: true, last: true, lastTarget: true, build: true, pace: true,
});
const PACE = keys<keyof SessionPace>({
  time: true, frames: true, slow: true, clock: true, dpr: true, drawn: true, quality: true, graphics: true,
});
const GRAPHICS = keys<SessionPace["graphics"]>({ webgpu: true, webgl: true });
const EVENT = keys<keyof PlayEvent>({
  at: true, tick: true, action: true, target: true, input: true, x: true, y: true, value: true,
});
const INPUTS = keys<Input>({ touch: true, mouse: true, keyboard: true, pen: true, system: true });
const LAYOUTS = keys<SessionStats["layout"]>({ phone: true, portrait: true, landscape: true, desktop: true });
const MODES = keys<SessionStats["mode"]>({ cozy: true, classic: true, challenge: true, legacy: true });
const ACTIONS: ReadonlySet<unknown> = new Set(actions);

/** A plain object whose own fields are all known. */
function record(value: unknown, allowed: ReadonlySet<unknown>): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  for (const key of Object.keys(value)) if (!allowed.has(key)) return false;
  return true;
}

function within(value: unknown, min: number, max: number): value is number {
  return Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max;
}

const matches = (value: unknown, pattern: RegExp) => typeof value === "string" && pattern.test(value);

function isPace(p: unknown): p is SessionPace {
  return (
    record(p, PACE) &&
    within(p.time, 0, MAX_MS) &&
    within(p.frames, 0, MAX_COUNT * 10) &&
    within(p.slow, 0, p.time) &&
    // A clock that catches up after a hitch can run slightly ahead of the measured time.
    within(p.clock, 0, MAX_MS * 2) &&
    within(p.dpr, 1, 10_000) &&
    (p.drawn === undefined || within(p.drawn, 1, 10_000)) &&
    (p.quality === undefined || within(p.quality, 0, 5)) &&
    GRAPHICS.has(p.graphics)
  );
}

function isStats(s: unknown): s is SessionStats {
  if (
    !record(s, STATS) ||
    !matches(s.id, UUID) ||
    !matches(s.build, BUILD) ||
    !within(s.elapsed, 0, MAX_MS) ||
    !within(s.visible, 0, s.elapsed) ||
    !within(s.active, 0, s.visible) ||
    !within(s.playing, 0, s.visible) ||
    !within(s.stage, 0, 5) ||
    !within(s.tick, 0, MAX_TICK) ||
    !within(s.population, 0, MAX_POPULATION) ||
    !LAYOUTS.has(s.layout) ||
    !MODES.has(s.mode) ||
    !ACTIONS.has(s.last) ||
    (s.lastTarget !== undefined && !isTarget(s.lastTarget)) ||
    (s.pace !== undefined && !isPace(s.pace)) ||
    !record(s.counts, ACTIONS)
  )
    return false;
  for (const count of Object.values(s.counts)) if (!within(count, 0, MAX_COUNT)) return false;
  return true;
}

function isEvent(e: unknown, from: number, to: number): e is PlayEvent {
  return (
    record(e, EVENT) &&
    within(e.at, from, to) &&
    within(e.tick, 0, MAX_TICK) &&
    ACTIONS.has(e.action) &&
    (e.target === undefined || isTarget(e.target)) &&
    (e.input === undefined || INPUTS.has(e.input)) &&
    (e.x === undefined || within(e.x, 0, 255)) &&
    (e.y === undefined || within(e.y, 0, 255)) &&
    (e.value === undefined || within(e.value, -MAX_VALUE, MAX_VALUE))
  );
}

/** Accepts a decoded JSON packet only when every field is known and in range. Never repairs one. */
export function parsePacket(value: unknown): Packet | null {
  if (!record(value, PACKET) || value.version !== 1 || !within(value.seq, 1, MAX_SEQ)) return null;
  const { stats, events } = value;
  if (!Array.isArray(events) || events.length > MAX_EVENTS || !isStats(stats)) return null;
  let at = 0;
  for (const event of events) {
    if (!isEvent(event, at, stats.elapsed)) return null;
    at = event.at;
  }
  return value as unknown as Packet;
}
