/**
 * Layered, tactile sound effects built from small physical recipes: struck wood,
 * stone and metal modes, filtered noise for gravel, water and canvas, stick-slip
 * creaks, bubbles, birdsong and the music's own lute, flute and bells. Each effect
 * renders once per variant into a Float32Array and is then replayed from memory.
 */

import {
  Biquad,
  Rng,
  TAU,
  addModes,
  addNoise,
  fadeEdges,
  filterChain,
  hit,
  midiToHz,
  normalize,
  polyBlep,
  removeDc,
  samples,
  swell,
  type Mode,
} from "./dsp.ts";
import { renderFlute, renderLute } from "./instruments.ts";

export const SFX_SAMPLE_RATE = 32000;

export type SelectSfx =
  | "select_harbor"
  | "select_road"
  | "select_wood"
  | "select_water"
  | "select_sheep"
  | "select_loom"
  | "select_grain"
  | "select_mill"
  | "select_hearth"
  | "select_mine"
  | "select_anvil"
  | "select_orchard"
  | "select_press"
  | "select_market"
  | "select_chapel"
  | "select_firebell"
  | "select_herbs"
  | "select_tavern"
  | "select_school"
  | "select_library"
  | "select_observatory"
  | "select_guild"
  | "select_house";

export type SfxName =
  | "tap"
  | "build"
  | "road"
  | "demolish"
  | "coin"
  | "upgrade"
  | "alert"
  | "danger"
  | "ship"
  | "sail"
  | SelectSfx
  | SpeedSfx;

/** Game speed as the player sets it: 0 is paused, 1–3 run the island faster. */
export type GameSpeed = 0 | 1 | 2 | 3;
type SpeedPair = Exclude<`${GameSpeed}${GameSpeed}`, "00" | "11" | "22" | "33">;
export type SpeedSfx = `speed_${SpeedPair}`;

const SPEEDS: readonly GameSpeed[] = [0, 1, 2, 3];

/** The cue for a deliberate speed change; null when nothing changes or a speed is unknown. */
export function speedSfxFor(from: GameSpeed, to: GameSpeed): SpeedSfx | null {
  if (from === to || !SPEEDS.includes(from) || !SPEEDS.includes(to)) return null;
  return `speed_${from}${to}` as SpeedSfx;
}

/** Contextual select sound per building type; unknown types fall back to the soft tap. */
const SELECT_BY_TYPE: Record<string, SelectSfx> = {
  kontor: "select_harbor",
  road: "select_road",
  woodcutter: "select_wood",
  fishery: "select_water",
  sheep_farm: "select_sheep",
  weaver: "select_loom",
  grain_farm: "select_grain",
  windmill: "select_mill",
  bakery: "select_hearth",
  iron_mine: "select_mine",
  smithy: "select_anvil",
  orchard: "select_orchard",
  cider_press: "select_press",
  market: "select_market",
  chapel: "select_chapel",
  fire_station: "select_firebell",
  healer: "select_herbs",
  tavern: "select_tavern",
  school: "select_school",
  library: "select_library",
  observatory: "select_observatory",
  guildhall: "select_guild",
  house: "select_house",
};

export function selectSfxFor(type: string): SfxName {
  return SELECT_BY_TYPE[type] ?? "tap";
}

interface Recipe {
  seconds: number;
  /** Target peak after normalization; sets the effect's place in the mix. */
  level: number;
  build(out: Float32Array, sr: number, rng: Rng): void;
}

// ----- Physical building blocks -------------------------------------------------

function mix(out: Float32Array, sr: number, data: Float32Array, atSec: number, gain: number, maxSec = Infinity, releaseSec = 0.1): void {
  const start = Math.round(atSec * sr);
  const len = Math.min(data.length, out.length - start, Math.round(Math.min(maxSec + releaseSec, 99) * sr));
  const releaseFrom = Math.round(maxSec * sr);
  const releaseLen = Math.max(1, Math.round(releaseSec * sr));
  for (let i = 0; i < len; i++) {
    const fade = i < releaseFrom ? 1 : Math.max(0, 1 - (i - releaseFrom) / releaseLen);
    out[start + i]! += data[i]! * gain * fade;
  }
}

function woodKnock(out: Float32Array, sr: number, rng: Rng, at: number, pitch: number, gain: number): void {
  const p = pitch * rng.range(0.97, 1.03);
  const modes: Mode[] = [
    { freq: 182 * p, amp: 0.9, t60: 0.13 },
    { freq: 412 * p, amp: 0.65, t60: 0.09 },
    { freq: 768 * p, amp: 0.4, t60: 0.06 },
    { freq: 1352 * p, amp: 0.22, t60: 0.04 },
    { freq: 2290 * p, amp: 0.1, t60: 0.025 },
  ];
  addModes(out, sr, at, modes, gain);
  addNoise(out, sr, rng, at, 0.006, [Biquad.bandpass(sr, 1900 * p, 0.8)], hit(0.1, 6), gain * 0.5);
  addNoise(out, sr, rng, at, 0.04, [Biquad.lowpass(sr, 220)], hit(0.05, 4), gain * 1.2);
}

function stoneClack(out: Float32Array, sr: number, rng: Rng, at: number, pitch: number, gain: number): void {
  const p = pitch * rng.range(0.94, 1.06);
  addModes(
    out,
    sr,
    at,
    [
      { freq: 1150 * p, amp: 1, t60: 0.06 },
      { freq: 2640 * p, amp: 0.45, t60: 0.04 },
      { freq: 3870 * p, amp: 0.2, t60: 0.03 },
    ],
    gain,
  );
  addNoise(out, sr, rng, at, 0.012, [Biquad.bandpass(sr, 2400, 0.7)], hit(0.1, 5), gain * 0.6);
}

/** A small metal plate or coin: inharmonic partials with long shimmering decays. */
function metal(out: Float32Array, sr: number, at: number, base: number, gain: number, ratios: number[], t60: number): void {
  addModes(
    out,
    sr,
    at,
    ratios.map((r, i) => ({ freq: base * r, amp: 1 / (1 + i * 0.9), t60: t60 / (1 + i * 0.45) })),
    gain,
    0.001,
  );
}

const COIN = [1, 2.32, 4.25, 6.63];
const ANVIL = [1, 2.76, 5.4, 8.93];

/** A cast bronze bell: hum, prime, minor tierce, quint and nominal, each a slow doublet. */
function bell(out: Float32Array, sr: number, rng: Rng, at: number, freq: number, gain: number, t60: number): void {
  const partials = [
    [0.5, 0.35],
    [1, 1],
    [1.19, 0.5],
    [1.5, 0.28],
    [2, 0.5],
    [2.51, 0.16],
    [2.66, 0.14],
    [3.01, 0.08],
  ] as const;
  const modes: Mode[] = [];
  for (const [ratio, amp] of partials) {
    const life = t60 * Math.min(1.4, 1 / ratio ** 0.6);
    modes.push({ freq: freq * ratio - 0.35, amp: amp * 0.5, t60: life }, { freq: freq * ratio + 0.35, amp: amp * 0.5, t60: life });
  }
  addModes(out, sr, at, modes, gain, 0.002);
  addNoise(out, sr, rng, at, 0.01, [Biquad.bandpass(sr, freq * 3, 1)], hit(0.1, 6), gain * 0.15);
}

/** Stick-slip friction pulses through wooden resonances: ropes, hinges, beams. */
function creak(out: Float32Array, sr: number, rng: Rng, at: number, seconds: number, pitch: number, gain: number): void {
  const len = samples(sr, seconds);
  const pulses = new Float32Array(len);
  let t = 0;
  while (t < seconds) {
    const pos = t / seconds;
    const rate = (32 + 26 * Math.sin(Math.PI * pos)) * pitch;
    t += (1 / rate) * rng.range(0.8, 1.2);
    const i = Math.round(t * sr);
    if (i < len) pulses[i] = rng.range(0.6, 1);
  }
  const res = [
    { f: Biquad.bandpass(sr, 380 * pitch, 12), g: 1 },
    { f: Biquad.bandpass(sr, 830 * pitch, 10), g: 0.7 },
    { f: Biquad.bandpass(sr, 1520 * pitch, 8), g: 0.35 },
  ];
  const env = swell(0.45);
  const start = Math.round(at * sr);
  for (let i = 0; i < len && start + i < out.length; i++) {
    let y = 0;
    for (const r of res) y += r.f.process(pulses[i]!) * r.g;
    out[start + i]! += y * env(i / len) * gain * 4;
  }
}

/** A state-variable band-pass sweeping over time: canvas, wind, swishes. */
function whoosh(out: Float32Array, sr: number, rng: Rng, at: number, seconds: number, from: number, to: number, flutterHz: number, gain: number): void {
  const len = samples(sr, seconds);
  const start = Math.round(at * sr);
  const env = swell(0.35);
  let low = 0;
  let band = 0;
  for (let i = 0; i < len && start + i < out.length; i++) {
    const pos = i / len;
    const fc = Math.min(from * (to / from) ** pos, sr / 7);
    const f = 2 * Math.sin((Math.PI * fc) / sr);
    low += f * band;
    const high = rng.noise() - low - 0.8 * band;
    band += f * high;
    const flutter = flutterHz > 0 ? 1 + 0.35 * Math.sin(TAU * flutterHz * (i / sr)) : 1;
    out[start + i]! += band * env(pos) * flutter * gain;
  }
}

function bubbles(out: Float32Array, sr: number, rng: Rng, at: number, spread: number, count: number, gain: number): void {
  for (let k = 0; k < count; k++) {
    const t0 = at + rng.range(0, spread);
    const f0 = rng.range(480, 1150);
    const dur = rng.range(0.035, 0.075);
    const start = Math.round(t0 * sr);
    const len = samples(sr, dur);
    const amp = gain * rng.range(0.5, 1);
    let phase = 0;
    for (let i = 0; i < len && start + i < out.length; i++) {
      const pos = i / len;
      phase += (f0 * (1 + 1.8 * pos)) / sr;
      out[start + i]! += Math.sin(TAU * phase) * Math.sin(Math.PI * pos) * amp;
    }
  }
}

function chirps(out: Float32Array, sr: number, at: number, count: number, gain: number): void {
  for (let k = 0; k < count; k++) {
    const start = Math.round((at + k * 0.095) * sr);
    const len = samples(sr, 0.055);
    const [from, to] = k === count - 1 ? [3900, 2700] : [2700, 4100];
    let phase = 0;
    for (let i = 0; i < len && start + i < out.length; i++) {
      const pos = i / len;
      phase += (from + (to - from) * pos) / sr;
      out[start + i]! += Math.sin(TAU * phase) * Math.sin(Math.PI * pos) ** 2 * gain;
    }
  }
}

function rustle(out: Float32Array, sr: number, rng: Rng, at: number, seconds: number, centre: number, gain: number): void {
  let grain = 1;
  let counter = 0;
  const shape = swell(0.3);
  addNoise(
    out,
    sr,
    rng,
    at,
    seconds,
    [Biquad.bandpass(sr, centre, 0.8), Biquad.lowpass(sr, Math.min(centre * 2.2, 9000))],
    (t) => {
      if (counter-- <= 0) {
        counter = Math.round(sr * 0.012);
        grain = rng.range(0.2, 1);
      }
      return shape(t) * grain;
    },
    gain,
  );
}

function crackle(out: Float32Array, sr: number, rng: Rng, at: number, seconds: number, count: number, gain: number): void {
  for (let k = 0; k < count; k++) {
    const t = at + rng.range(0, seconds);
    addNoise(out, sr, rng, t, rng.range(0.002, 0.006), [Biquad.bandpass(sr, rng.range(1200, 3600), 1.2)], hit(0.1, 4), gain * rng.range(0.3, 1));
  }
}

function bleat(out: Float32Array, sr: number, at: number, seconds: number, pitch: number, gain: number): void {
  const formants = [
    { f: Biquad.bandpass(sr, 720, 6), g: 1 },
    { f: Biquad.bandpass(sr, 1240, 8), g: 0.6 },
    { f: Biquad.bandpass(sr, 2550, 10), g: 0.22 },
  ];
  const start = Math.round(at * sr);
  const len = samples(sr, seconds);
  const env = swell(0.22);
  let phase = 0;
  for (let i = 0; i < len && start + i < out.length; i++) {
    const t = i / sr;
    const f = pitch * (1 + 0.04 * Math.sin(TAU * 7.5 * t)) * (1 - 0.07 * (i / len));
    const dt = f / sr;
    phase += dt;
    if (phase >= 1) phase -= 1;
    const saw = 2 * phase - 1 - polyBlep(phase, dt);
    let y = 0;
    for (const fm of formants) y += fm.f.process(saw) * fm.g;
    out[start + i]! += y * env(i / len) * gain;
  }
}

function water(out: Float32Array, sr: number, rng: Rng, at: number, seconds: number, gain: number): void {
  addNoise(out, sr, rng, at, seconds, [Biquad.lowpass(sr, 700), Biquad.highpass(sr, 90)], swell(0.4), gain);
}

// Effects reuse a handful of instrument notes; render each once.
const noteCache = new Map<string, Float32Array>();
function note(kind: "lute" | "flute", midi: number, sr: number): Float32Array {
  const key = `${kind}:${midi}@${sr}`;
  let data = noteCache.get(key);
  if (!data) {
    data = (kind === "lute" ? renderLute : renderFlute)(midi, sr, 3).data;
    noteCache.set(key, data);
  }
  return data;
}

function lute(midi: number, sr: number): Float32Array {
  return note("lute", midi, sr);
}

function strum(out: Float32Array, sr: number, at: number, notes: number[], gain: number, spacing = 0.035, maxSec = 1.6): void {
  notes.forEach((midi, i) => mix(out, sr, lute(midi, sr), at + i * spacing, gain * (1 - i * 0.05), maxSec, 0.3));
}

// ----- Game speed cues ----------------------------------------------------------

/** One note of a speed cue. Accented notes are the destination's strikes: lute plus a small glass bell. */
export interface CueNote {
  at: number;
  midi: number;
  accent: boolean;
}

/**
 * Each speed has its own note of a D major chord, rising with the pace (D5, F♯5, A5).
 * Paused rests on the low D4 an octave and more below.
 */
export const SPEED_MIDI: Record<GameSpeed, number> = { 0: 62, 1: 74, 2: 78, 3: 81 };
const PAUSE_PASSING = 69;
/** Higher speeds strike their bell more often and more briskly, like a ship's bell counting the glasses. */
const STRIKE_GAP: Record<GameSpeed, number> = { 0: 0, 1: 0, 2: 0.13, 3: 0.1 };
const RUN_GAP = 0.085;

/**
 * The score of a speed cue. Pause falls from the old speed's note to low D, slowing as
 * it settles. Resume mirrors it, climbing from low D and quickening. Between running
 * speeds a short run steps through every speed on the way. A cue always ends on the
 * destination's note, struck once per speed level, so 1, 2 and 3 are told apart by
 * pitch, count and pace.
 */
export function speedCuePlan(from: GameSpeed, to: GameSpeed): CueNote[] {
  if (speedSfxFor(from, to) === null) return [];
  if (to === 0) {
    return [
      { at: 0, midi: SPEED_MIDI[from], accent: false },
      { at: 0.1, midi: PAUSE_PASSING, accent: false },
      { at: 0.24, midi: SPEED_MIDI[0], accent: false },
    ];
  }
  const run: CueNote[] = [];
  if (from === 0) {
    run.push({ at: 0, midi: SPEED_MIDI[0], accent: false }, { at: 0.13, midi: PAUSE_PASSING, accent: false });
  } else {
    const step = to > from ? 1 : -1;
    for (let s: number = from; s !== to; s += step) run.push({ at: run.length * RUN_GAP, midi: SPEED_MIDI[s as GameSpeed], accent: false });
  }
  const first = run.length === 0 ? 0 : run[run.length - 1]!.at + (from === 0 ? 0.11 : RUN_GAP + 0.01);
  const strikes = Array.from({ length: to }, (_, k) => ({ at: first + k * STRIKE_GAP[to], midi: SPEED_MIDI[to], accent: true }));
  return [...run, ...strikes];
}

/** A small, sweet ship's-glass chime: a clear fundamental with a soft octave above it. */
function glass(out: Float32Array, sr: number, at: number, midi: number, gain: number): void {
  const f = midiToHz(midi);
  addModes(
    out,
    sr,
    at,
    [
      { freq: f, amp: 1, t60: 0.7 },
      { freq: f * 2.005, amp: 0.3, t60: 0.4 },
      { freq: f * 3.98, amp: 0.08, t60: 0.2 },
    ],
    gain,
    0.001,
  );
}

function speedRecipe(from: GameSpeed, to: GameSpeed): Recipe {
  const plan = speedCuePlan(from, to);
  const end = plan[plan.length - 1]!.at;
  return {
    seconds: end + (to === 0 ? 0.75 : 0.6),
    level: to === 0 || from === 0 ? 0.4 : 0.34,
    build(out, sr, rng) {
      plan.forEach((n, i) => {
        const last = i === plan.length - 1;
        // Run notes are damped so they never smear under the destination's strikes.
        const [gain, hold] = n.accent ? [0.75 - (last && i > 0 ? 0.1 : 0), 0.45] : last ? [0.7, 0.6] : [0.5, 0.11];
        mix(out, sr, lute(n.midi, sr), n.at, gain, hold, n.accent || last ? 0.2 : 0.05);
        if (n.accent) glass(out, sr, n.at + 0.004, n.midi, 0.22);
      });
      if (to === 0) {
        // Dropping anchor: the canvas eases down and the hull settles against the quay.
        whoosh(out, sr, rng, 0, 0.45, 1500, 420, 0, 0.1);
        woodKnock(out, sr, rng, end, 0.55, 0.32);
      } else if (from === 0) {
        // Weighing anchor: the mirror image, a knock off the quay and the canvas filling.
        woodKnock(out, sr, rng, 0, 0.55, 0.28);
        whoosh(out, sr, rng, 0.05, 0.4, 420, 1500, 0, 0.08);
      }
    },
  };
}

function speedRecipes(): Record<SpeedSfx, Recipe> {
  const recipes: Partial<Record<SpeedSfx, Recipe>> = {};
  for (const from of SPEEDS) {
    for (const to of SPEEDS) {
      const name = speedSfxFor(from, to);
      if (name) recipes[name] = speedRecipe(from, to);
    }
  }
  return recipes as Record<SpeedSfx, Recipe>;
}

// ----- Recipes ------------------------------------------------------------------

const RECIPES: Record<SfxName, Recipe> = {
  tap: {
    seconds: 0.16,
    level: 0.26,
    build(out, sr, rng) {
      const p = rng.range(0.96, 1.04);
      addModes(out, sr, 0, [
        { freq: 1040 * p, amp: 1, t60: 0.05 },
        { freq: 2380 * p, amp: 0.3, t60: 0.03 },
        { freq: 3650 * p, amp: 0.1, t60: 0.02 },
      ]);
      addNoise(out, sr, rng, 0, 0.004, [Biquad.bandpass(sr, 1800, 1)], hit(0.1, 5), 0.25);
    },
  },
  build: {
    seconds: 1.7,
    level: 0.6,
    build(out, sr, rng) {
      woodKnock(out, sr, rng, 0, 1, 0.85);
      woodKnock(out, sr, rng, 0.16, 1.07, 0.7);
      woodKnock(out, sr, rng, 0.31, 0.94, 1);
      addNoise(out, sr, rng, 0.31, 0.12, [Biquad.lowpass(sr, 160)], hit(0.05, 3), 1.4);
      rustle(out, sr, rng, 0.33, 0.5, 1400, 0.12);
      // A quiet open fifth on the lute rounds the placement off.
      strum(out, sr, 0.46, [62, 69], 0.22, 0.05, 1.1);
    },
  },
  road: {
    seconds: 0.5,
    level: 0.36,
    build(out, sr, rng) {
      stoneClack(out, sr, rng, 0, 1, 0.8);
      stoneClack(out, sr, rng, 0.07, 0.88, 0.55);
      rustle(out, sr, rng, 0, 0.18, 3000, 0.35);
      addNoise(out, sr, rng, 0.07, 0.05, [Biquad.lowpass(sr, 260)], hit(0.05, 4), 0.6);
    },
  },
  demolish: {
    seconds: 1.8,
    level: 0.6,
    build(out, sr, rng) {
      creak(out, sr, rng, 0, 0.38, 0.8, 0.6);
      addModes(out, sr, 0.3, [
        { freq: 56, amp: 1, t60: 0.45 },
        { freq: 92, amp: 0.6, t60: 0.3 },
        { freq: 141, amp: 0.3, t60: 0.2 },
      ], 0.9);
      addNoise(out, sr, rng, 0.3, 0.08, [Biquad.lowpass(sr, 400)], hit(0.05, 3), 1);
      // Debris settles: dense at first, then a few last pieces.
      for (let k = 0; k < 26; k++) {
        const t = 0.32 + 0.95 * rng.next() ** 1.8;
        const g = 0.35 * (1 - (t - 0.32) / 1.1) * rng.range(0.4, 1);
        if (rng.chance(0.55)) woodKnock(out, sr, rng, t, rng.range(1.3, 2.4), g);
        else stoneClack(out, sr, rng, t, rng.range(0.7, 1.1), g * 0.6);
      }
      rustle(out, sr, rng, 0.32, 1.3, 900, 0.3);
    },
  },
  coin: {
    seconds: 1,
    level: 0.42,
    build(out, sr, rng) {
      const base = rng.range(1850, 2050);
      metal(out, sr, 0, base, 0.6, COIN, 0.55);
      metal(out, sr, 0.085, base * 1.12, 0.5, COIN, 0.5);
      metal(out, sr, 0.21, base * 0.94, 0.3, COIN, 0.4);
      addNoise(out, sr, rng, 0.27, 0.07, [Biquad.lowpass(sr, 420)], hit(0.08, 4), 0.5);
    },
  },
  upgrade: {
    seconds: 2.6,
    level: 0.55,
    build(out, sr, rng) {
      strum(out, sr, 0, [62, 66, 69, 74], 0.42, 0.11, 1.9);
      bell(out, sr, rng, 0.33, midiToHz(86), 0.18, 1.8);
      mix(out, sr, note("flute", 81, sr), 0.42, 0.3, 1.5, 0.5);
    },
  },
  alert: {
    seconds: 1.8,
    level: 0.45,
    build(out, sr, rng) {
      bell(out, sr, rng, 0, midiToHz(79), 0.5, 1.3);
      bell(out, sr, rng, 0.26, midiToHz(76), 0.42, 1.4);
    },
  },
  danger: {
    seconds: 2.2,
    level: 0.55,
    build(out, sr, rng) {
      bell(out, sr, rng, 0, midiToHz(64), 0.5, 1.6);
      bell(out, sr, rng, 0.3, midiToHz(64), 0.45, 1.6);
      bell(out, sr, rng, 0.62, midiToHz(60), 0.5, 1.8);
      addModes(out, sr, 0, [{ freq: 70, amp: 1, t60: 0.6 }, { freq: 111, amp: 0.4, t60: 0.3 }], 0.35);
    },
  },
  ship: {
    seconds: 2.6,
    level: 0.55,
    build(out, sr, rng) {
      water(out, sr, rng, 0, 2.2, 0.5);
      // A ship's bell rung in a pair, then the hull nudges the quay and ropes take the strain.
      bell(out, sr, rng, 0, 980, 0.35, 1.1);
      bell(out, sr, rng, 0.24, 980, 0.3, 1.2);
      woodKnock(out, sr, rng, 0.72, 0.5, 0.7);
      creak(out, sr, rng, 0.8, 0.7, 0.7, 0.45);
      creak(out, sr, rng, 1.35, 0.5, 0.95, 0.3);
    },
  },
  sail: {
    seconds: 2.8,
    level: 0.5,
    build(out, sr, rng) {
      whoosh(out, sr, rng, 0, 1.1, 380, 2100, 13, 0.5);
      creak(out, sr, rng, 0.15, 0.6, 1.1, 0.4);
      water(out, sr, rng, 0.3, 2.2, 0.35);
      // Setting out: a rising fourth on lute and flute.
      strum(out, sr, 0.7, [57, 64], 0.28, 0.04, 1.6);
      mix(out, sr, note("flute", 69, sr), 0.75, 0.22, 0.45, 0.08);
      mix(out, sr, note("flute", 74, sr), 1.2, 0.26, 1, 0.5);
    },
  },
  select_harbor: {
    seconds: 1.6,
    level: 0.4,
    build(out, sr, rng) {
      bell(out, sr, rng, 0, 1040, 0.3, 1.1);
      water(out, sr, rng, 0, 1.2, 0.5);
    },
  },
  select_road: {
    seconds: 0.35,
    level: 0.3,
    build(out, sr, rng) {
      stoneClack(out, sr, rng, 0, 1.05, 0.8);
      rustle(out, sr, rng, 0, 0.15, 3200, 0.25);
    },
  },
  select_wood: {
    seconds: 1,
    level: 0.4,
    build(out, sr, rng) {
      woodKnock(out, sr, rng, 0, 0.8, 1);
      woodKnock(out, sr, rng, 0.28, 0.86, 0.6);
      rustle(out, sr, rng, 0.35, 0.5, 3500, 0.12);
    },
  },
  select_water: {
    seconds: 0.9,
    level: 0.38,
    build(out, sr, rng) {
      addNoise(out, sr, rng, 0, 0.4, [Biquad.bandpass(sr, 900, 0.7)], hit(0.05, 6), 0.6);
      bubbles(out, sr, rng, 0.05, 0.45, 6, 0.35);
    },
  },
  select_sheep: {
    seconds: 0.8,
    level: 0.34,
    build(out, sr, rng) {
      bleat(out, sr, 0, 0.62, rng.range(300, 340), 1);
    },
  },
  select_loom: {
    seconds: 0.7,
    level: 0.38,
    build(out, sr, rng) {
      woodKnock(out, sr, rng, 0, 1.6, 0.8);
      whoosh(out, sr, rng, 0.04, 0.12, 1500, 3000, 0, 0.4);
      woodKnock(out, sr, rng, 0.16, 1.7, 0.7);
      woodKnock(out, sr, rng, 0.38, 1.5, 0.6);
    },
  },
  select_grain: {
    seconds: 0.9,
    level: 0.32,
    build(out, sr, rng) {
      rustle(out, sr, rng, 0, 0.75, 1900, 0.6);
      whoosh(out, sr, rng, 0.05, 0.6, 900, 2200, 0, 0.25);
    },
  },
  select_mill: {
    seconds: 1.2,
    level: 0.38,
    build(out, sr, rng) {
      creak(out, sr, rng, 0, 0.55, 0.6, 0.6);
      whoosh(out, sr, rng, 0.15, 0.8, 300, 950, 0, 0.6);
    },
  },
  select_hearth: {
    seconds: 1.1,
    level: 0.36,
    build(out, sr, rng) {
      woodKnock(out, sr, rng, 0, 0.65, 0.6);
      addNoise(out, sr, rng, 0, 1, [Biquad.lowpass(sr, 220)], swell(0.3), 0.5);
      crackle(out, sr, rng, 0.05, 0.95, 14, 0.5);
    },
  },
  select_mine: {
    seconds: 0.9,
    level: 0.4,
    build(out, sr, rng) {
      stoneClack(out, sr, rng, 0, 0.8, 0.9);
      metal(out, sr, 0, 1500, 0.25, ANVIL, 0.25);
      stoneClack(out, sr, rng, 0.3, 0.75, 0.75);
      metal(out, sr, 0.3, 1440, 0.2, ANVIL, 0.25);
      for (let k = 0; k < 4; k++) stoneClack(out, sr, rng, 0.38 + k * 0.07, 1.6, 0.18);
    },
  },
  select_anvil: {
    seconds: 1.3,
    level: 0.42,
    build(out, sr) {
      metal(out, sr, 0, 820, 0.8, ANVIL, 0.9);
      metal(out, sr, 0.26, 820, 0.45, ANVIL, 0.8);
    },
  },
  select_orchard: {
    seconds: 0.9,
    level: 0.32,
    build(out, sr, rng) {
      rustle(out, sr, rng, 0, 0.55, 2500, 0.5);
      chirps(out, sr, 0.12, 3, 0.3);
    },
  },
  select_press: {
    seconds: 1,
    level: 0.38,
    build(out, sr, rng) {
      creak(out, sr, rng, 0, 0.55, 0.75, 0.7);
      bubbles(out, sr, rng, 0.45, 0.4, 5, 0.3);
    },
  },
  select_market: {
    seconds: 0.9,
    level: 0.38,
    build(out, sr, rng) {
      woodKnock(out, sr, rng, 0, 1.2, 0.5);
      metal(out, sr, 0.08, 2050, 0.45, COIN, 0.45);
      metal(out, sr, 0.17, 2300, 0.35, COIN, 0.4);
    },
  },
  select_chapel: {
    seconds: 2,
    level: 0.4,
    build(out, sr, rng) {
      bell(out, sr, rng, 0, midiToHz(67), 0.6, 2);
    },
  },
  select_firebell: {
    seconds: 1,
    level: 0.36,
    build(out, sr, rng) {
      for (let k = 0; k < 3; k++) bell(out, sr, rng, k * 0.12, 1250, 0.4 - k * 0.06, 0.55);
      addNoise(out, sr, rng, 0.1, 0.4, [Biquad.lowpass(sr, 900)], swell(0.3), 0.2);
    },
  },
  select_herbs: {
    seconds: 1.3,
    level: 0.32,
    build(out, sr, rng) {
      addModes(out, sr, 0, [
        { freq: 1320, amp: 1, t60: 1 },
        { freq: 2645, amp: 0.25, t60: 0.6 },
      ], 0.4);
      addModes(out, sr, 0.13, [
        { freq: 1980, amp: 1, t60: 0.9 },
        { freq: 3965, amp: 0.2, t60: 0.5 },
      ], 0.3);
      rustle(out, sr, rng, 0, 0.4, 3600, 0.15);
    },
  },
  select_tavern: {
    seconds: 1.4,
    level: 0.42,
    build(out, sr) {
      addModes(out, sr, 0, [
        { freq: 1580, amp: 1, t60: 0.14 },
        { freq: 3460, amp: 0.4, t60: 0.08 },
      ], 0.5);
      addModes(out, sr, 0.035, [
        { freq: 1720, amp: 1, t60: 0.12 },
        { freq: 3710, amp: 0.35, t60: 0.07 },
      ], 0.4);
      strum(out, sr, 0.12, [55, 62, 67, 71], 0.4, 0.03, 1.1);
    },
  },
  select_school: {
    seconds: 1.5,
    level: 0.38,
    build(out, sr, rng) {
      bell(out, sr, rng, 0, midiToHz(76), 0.32, 0.85);
      bell(out, sr, rng, 0.27, midiToHz(72), 0.38, 1.1);
    },
  },
  select_library: {
    seconds: 1,
    level: 0.32,
    build(out, sr, rng) {
      // A leather cover opens, then two pages turn.
      woodKnock(out, sr, rng, 0, 0.45, 0.35);
      rustle(out, sr, rng, 0.07, 0.36, 2100, 0.31);
      rustle(out, sr, rng, 0.4, 0.46, 1700, 0.28);
    },
  },
  select_observatory: {
    seconds: 2,
    level: 0.4,
    build(out, sr, rng) {
      creak(out, sr, rng, 0, 0.35, 0.8, 0.18);
      strum(out, sr, 0.08, [62, 69, 76, 78], 0.33, 0.1, 1.4);
      bell(out, sr, rng, 0.48, midiToHz(81), 0.13, 1.25);
    },
  },
  select_guild: {
    seconds: 2,
    level: 0.44,
    build(out, sr, rng) {
      bell(out, sr, rng, 0, midiToHz(60), 0.45, 1.9);
      strum(out, sr, 0.05, [48, 55, 60, 64], 0.4, 0.045, 1.6);
    },
  },
  select_house: {
    seconds: 0.8,
    level: 0.38,
    build(out, sr, rng) {
      woodKnock(out, sr, rng, 0, 0.7, 0.85);
      woodKnock(out, sr, rng, 0.18, 0.72, 0.7);
      stoneClack(out, sr, rng, 0.45, 1.9, 0.18);
    },
  },
  ...speedRecipes(),
};

export const SFX_NAMES = Object.keys(RECIPES) as SfxName[];

/** Renders one variant of an effect: same name and seed always give the same samples. */
export function renderSfx(name: SfxName, sr: number, seed: number): Float32Array {
  const recipe = RECIPES[name];
  const out = new Float32Array(samples(sr, recipe.seconds));
  recipe.build(out, sr, new Rng(seed * 92821 + name.length));
  // Keep every effect round and free of hiss or harsh edges.
  filterChain(out, [Biquad.lowpass(sr, 7000, 0.6), Biquad.highpass(sr, 40)]);
  removeDc(out, sr);
  fadeEdges(out, sr, 0.001, Math.min(0.15, recipe.seconds * 0.25));
  return normalize(out, recipe.level);
}
