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
  | "select_roses"
  | "select_linden"
  | "select_fountain"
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
  | "buskers"
  | "rotate"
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
  rose_garden: "select_roses",
  linden: "select_linden",
  fountain: "select_fountain",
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

/** A brief damped pitch-drop thud: contact weight of struck wood, stone or earth. */
function thump(out: Float32Array, sr: number, at: number, fStart: number, fEnd: number, seconds: number, gain: number): void {
  const start = Math.round(at * sr);
  const len = Math.min(out.length - start, samples(sr, seconds));
  const attack = Math.max(1, Math.round(0.002 * sr));
  const decay = Math.exp(-5.8 / Math.max(1, len));
  let phase = 0;
  let env = gain;
  for (let i = 0; i < len; i++) {
    const pos = i / len;
    const freq = fEnd + (fStart - fEnd) * Math.exp(-6 * pos);
    phase += freq / sr;
    const rise = i < attack ? i / attack : 1;
    out[start + i]! += Math.sin(TAU * phase) * env * rise;
    env *= decay;
  }
}

function woodKnock(
  out: Float32Array,
  sr: number,
  rng: Rng,
  at: number,
  pitch: number,
  gain: number,
  brightness = 1,
): void {
  const p = pitch * rng.range(0.96, 1.04);
  const grain = rng.range(0.96, 1.05);
  const modes: Mode[] = [
    { freq: 168 * p, amp: 0.92, t60: 0.125 },
    { freq: 378 * p * grain, amp: 0.62, t60: 0.085 },
    { freq: 710 * p, amp: 0.34 * brightness, t60: 0.052 },
    { freq: 1240 * p * (2 - grain), amp: 0.15 * brightness, t60: 0.032 },
    { freq: 2050 * p, amp: 0.055 * brightness, t60: 0.018 },
  ];
  addModes(out, sr, at, modes, gain, 0.0022);
  const weight = Math.min(p, 1.35);
  thump(out, sr, at, 230 * weight, 118 * weight, 0.038, gain * 0.45);
  addNoise(out, sr, rng, at, 0.008, [Biquad.bandpass(sr, Math.min(1450 * p, 2600), 0.9)], hit(0.16, 6), gain * 0.36 * brightness);
  addNoise(out, sr, rng, at, 0.042, [Biquad.lowpass(sr, 210)], hit(0.08, 4.5), gain * 0.85);
}

function stoneClack(out: Float32Array, sr: number, rng: Rng, at: number, pitch: number, gain: number): void {
  const p = pitch * rng.range(0.93, 1.07);
  const spread = rng.range(0.96, 1.05);
  addModes(
    out,
    sr,
    at,
    [
      { freq: 440 * p, amp: 0.55, t60: 0.055 },
      { freq: 940 * p * spread, amp: 0.85, t60: 0.048 },
      { freq: 1860 * p, amp: 0.32, t60: 0.03 },
      { freq: 2920 * p, amp: 0.11, t60: 0.018 },
    ],
    gain,
    0.002,
  );
  const weight = Math.min(p, 1.25);
  thump(out, sr, at, 220 * weight, 98 * weight, 0.036, gain * 0.55);
  addNoise(out, sr, rng, at, 0.016, [Biquad.bandpass(sr, Math.min(1850 * p, 2600), 0.8)], hit(0.15, 5.5), gain * 0.48);
}

/** A small metal plate, coin or anvil: inharmonic partials with warm shimmer and gentle upper rolloff. */
function metal(
  out: Float32Array,
  sr: number,
  at: number,
  base: number,
  gain: number,
  ratios: number[],
  t60: number,
  shimmerHz = 0,
): void {
  const modes: Mode[] = [];
  ratios.forEach((r, i) => {
    const freq = base * r;
    if (freq > 5800) return;
    const amp = 1 / (1 + i * 1.15);
    const life = t60 / (1 + i * 0.55);
    if (shimmerHz > 0 && i < 2) {
      const detune = shimmerHz * (1 + i * 0.35);
      modes.push({ freq: freq - detune, amp: amp * 0.52, t60: life }, { freq: freq + detune, amp: amp * 0.48, t60: life });
    } else {
      modes.push({ freq, amp, t60: life });
    }
  });
  addModes(out, sr, at, modes, gain, 0.0022);
}

const COIN = [1, 2.18, 3.64, 5.15];
const ANVIL = [1, 2.74, 5.28, 7.8];

/** A cast bronze bell: hum, prime, minor tierce, quint and nominal, each a slow doublet. */
function bell(out: Float32Array, sr: number, rng: Rng, at: number, freq: number, gain: number, t60: number): void {
  const partials = [
    [0.5, 0.38],
    [1, 1],
    [1.19, 0.46],
    [1.5, 0.28],
    [2, 0.44],
    [2.51, 0.13],
    [2.66, 0.1],
    [3.01, 0.06],
  ] as const;
  const modes: Mode[] = [];
  for (const [ratio, amp] of partials) {
    const f = freq * ratio;
    const rolloff = f > 3600 ? 0.5 : 1;
    const life = t60 * Math.min(1.4, 1 / ratio ** 0.62);
    modes.push(
      { freq: f - 0.35, amp: amp * 0.5 * rolloff, t60: life },
      { freq: f + 0.35, amp: amp * 0.5 * rolloff, t60: life },
    );
  }
  addModes(out, sr, at, modes, gain, 0.003);
  addNoise(out, sr, rng, at, 0.012, [Biquad.bandpass(sr, Math.min(freq * 2.5, 2500), 1.1)], hit(0.18, 6), gain * 0.12);
}

/** Stick-slip friction pulses through wooden resonances: ropes, hinges, beams. */
function creak(out: Float32Array, sr: number, rng: Rng, at: number, seconds: number, pitch: number, gain: number): void {
  const len = samples(sr, seconds);
  const pulses = new Float32Array(len);
  let t = 0;
  while (t < seconds) {
    const pos = t / seconds;
    const rate = (30 + 24 * Math.sin(Math.PI * pos)) * pitch;
    t += (1 / rate) * rng.range(0.82, 1.18);
    const i = Math.round(t * sr);
    if (i < len) pulses[i] = rng.range(0.6, 1);
  }
  const res = [
    { f: Biquad.bandpass(sr, 360 * pitch, 11), g: 1 },
    { f: Biquad.bandpass(sr, 790 * pitch, 9), g: 0.65 },
    { f: Biquad.bandpass(sr, 1420 * pitch, 7), g: 0.3 },
  ];
  const warm = Biquad.lowpass(sr, 2300, 0.7);
  const env = swell(0.45);
  const start = Math.round(at * sr);
  for (let i = 0; i < len && start + i < out.length; i++) {
    let y = 0;
    for (const r of res) y += r.f.process(pulses[i]!) * r.g;
    out[start + i]! += warm.process(y) * env(i / len) * gain * 4;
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
    const flutter = flutterHz > 0 ? 1 + 0.32 * Math.sin(TAU * flutterHz * (i / sr)) : 1;
    out[start + i]! += band * env(pos) * flutter * gain;
  }
}

function bubbles(out: Float32Array, sr: number, rng: Rng, at: number, spread: number, count: number, gain: number): void {
  for (let k = 0; k < count; k++) {
    const t0 = at + rng.range(0, spread);
    const f0 = rng.range(360, 820);
    const dur = rng.range(0.038, 0.082);
    const bend = rng.range(0.65, 1.05);
    const start = Math.round(t0 * sr);
    const len = samples(sr, dur);
    const amp = gain * rng.range(0.45, 1);
    let phase = 0;
    for (let i = 0; i < len && start + i < out.length; i++) {
      const pos = i / len;
      phase += (f0 * (1 + bend * pos)) / sr;
      out[start + i]! += Math.sin(TAU * phase) * Math.sin(Math.PI * pos) ** 1.6 * amp;
    }
  }
}

function chirps(out: Float32Array, sr: number, rng: Rng, at: number, count: number, gain: number): void {
  const base = rng.range(0.93, 1.06);
  for (let k = 0; k < count; k++) {
    const start = Math.round((at + k * rng.range(0.095, 0.115)) * sr);
    const len = samples(sr, 0.068);
    const [from, to] = k === count - 1 ? [2750 * base, 1920 * base] : [1950 * base, 2820 * base];
    let phase = 0;
    for (let i = 0; i < len && start + i < out.length; i++) {
      const pos = i / len;
      const curve = Math.sin((Math.PI * pos) / 2);
      const f = from + (to - from) * curve;
      phase += f / sr;
      const env = Math.sin(Math.PI * pos) ** 2;
      out[start + i]! += (Math.sin(TAU * phase) + 0.14 * Math.sin(2 * TAU * phase)) * env * gain;
    }
  }
}

function rustle(out: Float32Array, sr: number, rng: Rng, at: number, seconds: number, centre: number, gain: number): void {
  let target = 0.7;
  let grain = 0.7;
  let counter = 0;
  const shape = swell(0.32);
  addNoise(
    out,
    sr,
    rng,
    at,
    seconds,
    [Biquad.bandpass(sr, centre, 0.8), Biquad.lowpass(sr, Math.min(centre * 2, 5400))],
    (t) => {
      if (counter-- <= 0) {
        counter = Math.round(sr * 0.015);
        target = rng.range(0.25, 1);
      }
      grain += (target - grain) * 0.02;
      return shape(t) * grain;
    },
    gain,
  );
}

function crackle(out: Float32Array, sr: number, rng: Rng, at: number, seconds: number, count: number, gain: number): void {
  for (let k = 0; k < count; k++) {
    const t = at + rng.range(0, seconds);
    addNoise(out, sr, rng, t, rng.range(0.003, 0.007), [Biquad.bandpass(sr, rng.range(950, 2400), 1.1)], hit(0.18, 4.5), gain * rng.range(0.3, 0.95));
  }
}

function bleat(out: Float32Array, sr: number, at: number, seconds: number, pitch: number, gain: number): void {
  const formants = [
    { f: Biquad.bandpass(sr, 690, 6), g: 1 },
    { f: Biquad.bandpass(sr, 1180, 7.5), g: 0.58 },
    { f: Biquad.bandpass(sr, 2150, 9), g: 0.18 },
  ];
  const warm = Biquad.lowpass(sr, 2100, 0.7);
  const start = Math.round(at * sr);
  const len = samples(sr, seconds);
  const env = swell(0.24);
  let phase = 0;
  for (let i = 0; i < len && start + i < out.length; i++) {
    const t = i / sr;
    const f = pitch * (1 + 0.036 * Math.sin(TAU * 7.2 * t)) * (1 - 0.07 * (i / len));
    const dt = f / sr;
    phase += dt;
    if (phase >= 1) phase -= 1;
    const saw = 2 * phase - 1 - polyBlep(phase, dt);
    let y = 0;
    for (const fm of formants) y += fm.f.process(saw) * fm.g;
    out[start + i]! += warm.process(y) * env(i / len) * gain;
  }
}

function water(out: Float32Array, sr: number, rng: Rng, at: number, seconds: number, gain: number): void {
  const wash = swell(0.42);
  addNoise(out, sr, rng, at, seconds, [Biquad.lowpass(sr, 520), Biquad.highpass(sr, 75)], wash, gain * 0.9);
  const lapRate = rng.range(1.4, 2.2);
  addNoise(
    out,
    sr,
    rng,
    at,
    seconds,
    [Biquad.bandpass(sr, 940, 0.9), Biquad.lowpass(sr, 2200)],
    (t) => wash(t) * (0.55 + 0.45 * Math.sin(TAU * lapRate * t * seconds)),
    gain * 0.28,
  );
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
    seconds: 0.14,
    level: 0.23,
    build(out, sr, rng) {
      // Smooth boxwood tile tap: warm hollow wood core, soft touch, no shrill ping.
      const p = rng.range(0.95, 1.05);
      const warmth = rng.range(0.94, 1.06);
      addModes(
        out,
        sr,
        0,
        [
          { freq: 485 * p, amp: 1, t60: 0.046 },
          { freq: 1030 * p * warmth, amp: 0.42, t60: 0.03 },
          { freq: 1840 * p, amp: 0.12, t60: 0.016 },
        ],
        0.9,
        0.0024,
      );
      thump(out, sr, 0, 310 * p, 185 * p, 0.018, 0.45);
      addNoise(out, sr, rng, 0, 0.006, [Biquad.bandpass(sr, 1280 * p, 1)], hit(0.2, 5.5), 0.22);
      addNoise(out, sr, rng, 0, 0.016, [Biquad.lowpass(sr, 260)], hit(0.12, 5), 0.35);
    },
  },
  rotate: {
    seconds: 0.22,
    level: 0.29,
    build(out, sr, rng) {
      // A wooden turntable / compass ring gliding a quarter-turn into a cushioned wooden detent.
      const p = rng.range(0.95, 1.05);
      const detentAt = rng.range(0.082, 0.094);
      whoosh(out, sr, rng, 0, detentAt + 0.018, 320 * p, 680 * p, 0, 0.22);
      // Soft wooden pawl whisper midway through the turn.
      woodKnock(out, sr, rng, detentAt * 0.38, 1.42 * p, 0.16, 0.65);
      // The soft detent: rounded hollow beechwood catch settling into its notch.
      addModes(
        out,
        sr,
        detentAt,
        [
          { freq: 248 * p, amp: 0.95, t60: 0.068 },
          { freq: 528 * p, amp: 0.56, t60: 0.044 },
          { freq: 1085 * p, amp: 0.22, t60: 0.024 },
        ],
        0.85,
        0.0025,
      );
      thump(out, sr, detentAt, 265 * p, 132 * p, 0.032, 0.58);
      addNoise(out, sr, rng, detentAt, 0.007, [Biquad.bandpass(sr, 1240 * p, 0.95)], hit(0.18, 6), 0.24);
      // Subtle cushioned settle as the peg rests home.
      woodKnock(out, sr, rng, detentAt + 0.022, 0.82 * p, 0.16, 0.45);
    },
  },
  build: {
    seconds: 1.75,
    level: 0.55,
    build(out, sr, rng) {
      // Three hand-driven carpentry blows with human timing and oak beam weight.
      const t2 = rng.range(0.148, 0.165);
      const t3 = rng.range(0.298, 0.322);
      woodKnock(out, sr, rng, 0, rng.range(0.96, 1.03), 0.8, 0.95);
      woodKnock(out, sr, rng, t2, rng.range(1.05, 1.13), 0.72, 1.05);
      woodKnock(out, sr, rng, t3, rng.range(0.86, 0.94), 0.88, 0.85);
      thump(out, sr, t3, 140, 70, 0.085, 0.3);
      addNoise(out, sr, rng, t3, 0.12, [Biquad.lowpass(sr, 155)], hit(0.08, 3.2), 0.95);
      rustle(out, sr, rng, t3 + 0.02, 0.52, 1150, 0.18);
      // A warm open fifth on the lute rounds the placement off.
      strum(out, sr, 0.46, [62, 69], 0.36, rng.range(0.044, 0.056), 1.15);
    },
  },
  road: {
    seconds: 0.46,
    level: 0.34,
    build(out, sr, rng) {
      const p = rng.range(0.93, 1.07);
      const t2 = rng.range(0.064, 0.082);
      stoneClack(out, sr, rng, 0, p, 0.82);
      stoneClack(out, sr, rng, t2, p * rng.range(0.82, 0.92), 0.52);
      rustle(out, sr, rng, 0.01, 0.2, rng.range(1650, 2050), 0.32);
      addNoise(out, sr, rng, t2, 0.06, [Biquad.lowpass(sr, 230)], hit(0.08, 4.2), 0.58);
    },
  },
  demolish: {
    seconds: 1.8,
    level: 0.52,
    build(out, sr, rng) {
      creak(out, sr, rng, 0, 0.38, 0.8, 0.58);
      addModes(
        out,
        sr,
        0.3,
        [
          { freq: 58, amp: 1, t60: 0.45 },
          { freq: 94, amp: 0.58, t60: 0.3 },
          { freq: 146, amp: 0.28, t60: 0.2 },
        ],
        0.88,
        0.003,
      );
      addNoise(out, sr, rng, 0.3, 0.09, [Biquad.lowpass(sr, 360)], hit(0.08, 3.2), 0.95);
      // Debris settles: dense at first, then a few last pieces.
      for (let k = 0; k < 26; k++) {
        const t = 0.32 + 0.95 * rng.next() ** 1.8;
        const g = 0.34 * (1 - (t - 0.32) / 1.1) * rng.range(0.4, 1);
        if (rng.chance(0.55)) woodKnock(out, sr, rng, t, rng.range(1.2, 2.1), g, 0.78);
        else stoneClack(out, sr, rng, t, rng.range(0.7, 1.08), g * 0.62);
      }
      rustle(out, sr, rng, 0.32, 1.3, 880, 0.28);
    },
  },
  coin: {
    seconds: 1,
    level: 0.38,
    build(out, sr, rng) {
      // Warm brass and silver Taler clinking gently onto a wooden merchant's desk.
      const base = rng.range(1440, 1620);
      const t2 = rng.range(0.075, 0.094);
      const t3 = rng.range(0.185, 0.218);
      metal(out, sr, 0, base, 0.62, COIN, 0.65, 1.8);
      metal(out, sr, t2, base * rng.range(1.09, 1.15), 0.52, COIN, 0.6, 2.1);
      metal(out, sr, t3, base * rng.range(0.92, 0.97), 0.36, COIN, 0.55, 1.5);
      // Soft wooden counter seat and final tiny coin settle.
      woodKnock(out, sr, rng, t3 + 0.035, 0.92, 0.24, 0.6);
      metal(out, sr, t3 + 0.072, base * 1.04, 0.18, COIN, 0.42, 1.4);
    },
  },
  buskers: {
    seconds: 2.95,
    level: 0.37,
    build(out, sr, rng) {
      strum(out, sr, 0, [50, 57, 66], 0.31, 0.085, 1.65);
      strum(out, sr, 1.29, [55, 62, 71], 0.22, 0.09, 1.2);
      for (const [i, pitch] of [69, 74, 73, 71, 69, 67, 66].entries()) {
        mix(out, sr, note("flute", pitch, sr), 0.16 + i * 0.31, rng.range(0.13, 0.2), i === 6 ? 0.78 : 0.33, 0.13);
      }
    },
  },
  upgrade: {
    seconds: 2.6,
    level: 0.52,
    build(out, sr, rng) {
      // Warm D-major celebration: grounded lute arpeggio, mellow bronze chime, breathy flute.
      woodKnock(out, sr, rng, 0, 0.62, 0.2, 0.5);
      strum(out, sr, 0, [62, 66, 69, 74], 0.44, rng.range(0.102, 0.116), 1.95);
      bell(out, sr, rng, 0.33, midiToHz(74), 0.24, 1.75);
      glass(out, sr, 0.34, 86, 0.14);
      mix(out, sr, note("flute", 81, sr), 0.44, 0.28, 1.5, 0.5);
    },
  },
  alert: {
    seconds: 1.8,
    level: 0.4,
    build(out, sr, rng) {
      bell(out, sr, rng, 0, midiToHz(79), 0.48, 1.3);
      bell(out, sr, rng, 0.27, midiToHz(76), 0.42, 1.4);
    },
  },
  danger: {
    seconds: 2.2,
    level: 0.5,
    build(out, sr, rng) {
      bell(out, sr, rng, 0, midiToHz(64), 0.5, 1.6);
      bell(out, sr, rng, 0.31, midiToHz(64), 0.45, 1.6);
      bell(out, sr, rng, 0.64, midiToHz(60), 0.5, 1.8);
      addModes(out, sr, 0, [{ freq: 70, amp: 1, t60: 0.6 }, { freq: 111, amp: 0.4, t60: 0.3 }], 0.35, 0.004);
    },
  },
  ship: {
    seconds: 2.6,
    level: 0.5,
    build(out, sr, rng) {
      const bellHz = rng.range(855, 905);
      const bumpAt = rng.range(0.68, 0.75);
      water(out, sr, rng, 0, 2.35, 0.65);
      bubbles(out, sr, rng, 0.55, 0.85, 4, 0.14);
      // A ship's bronze bell rung in a welcoming pair, then the oak hull nudges the quay and ropes take the strain.
      bell(out, sr, rng, 0, bellHz, 0.36, 1.15);
      bell(out, sr, rng, 0.26, bellHz, 0.3, 1.25);
      woodKnock(out, sr, rng, bumpAt, 0.48, 0.72, 0.65);
      thump(out, sr, bumpAt, 118, 62, 0.11, 0.5);
      creak(out, sr, rng, bumpAt + 0.09, 0.68, 0.68, 0.5);
      creak(out, sr, rng, bumpAt + 0.62, 0.52, 0.92, 0.34);
    },
  },
  sail: {
    seconds: 2.8,
    level: 0.42,
    build(out, sr, rng) {
      whoosh(out, sr, rng, 0, 1.15, 320, 1650, 11, 0.45);
      creak(out, sr, rng, 0.15, 0.6, 1.05, 0.38);
      water(out, sr, rng, 0.3, 2.25, 0.36);
      // Setting out: a rising fourth on lute and wooden flute.
      strum(out, sr, 0.7, [57, 64], 0.32, 0.042, 1.6);
      mix(out, sr, note("flute", 69, sr), 0.75, 0.24, 0.45, 0.08);
      mix(out, sr, note("flute", 74, sr), 1.2, 0.27, 1, 0.5);
    },
  },
  select_harbor: {
    seconds: 1.6,
    level: 0.38,
    build(out, sr, rng) {
      bell(out, sr, rng, 0, rng.range(900, 945), 0.3, 1.15);
      water(out, sr, rng, 0, 1.3, 0.52);
      creak(out, sr, rng, 0.38, 0.42, 0.72, 0.16);
    },
  },
  select_road: {
    seconds: 0.36,
    level: 0.3,
    build(out, sr, rng) {
      stoneClack(out, sr, rng, 0, 1.02, 0.8);
      rustle(out, sr, rng, 0.01, 0.18, 1850, 0.26);
    },
  },
  select_wood: {
    seconds: 1,
    level: 0.38,
    build(out, sr, rng) {
      woodKnock(out, sr, rng, 0, 0.78, 1, 0.95);
      woodKnock(out, sr, rng, 0.27, 0.85, 0.62, 0.9);
      rustle(out, sr, rng, 0.34, 0.5, 2100, 0.14);
    },
  },
  select_water: {
    seconds: 0.9,
    level: 0.36,
    build(out, sr, rng) {
      addNoise(out, sr, rng, 0, 0.42, [Biquad.bandpass(sr, 780, 0.75), Biquad.lowpass(sr, 2100)], hit(0.08, 5.5), 0.56);
      bubbles(out, sr, rng, 0.05, 0.48, 6, 0.34);
    },
  },
  select_sheep: {
    seconds: 0.8,
    level: 0.34,
    build(out, sr, rng) {
      bleat(out, sr, 0, 0.62, rng.range(295, 335), 1);
      rustle(out, sr, rng, 0.05, 0.45, 1600, 0.08);
    },
  },
  select_loom: {
    seconds: 0.7,
    level: 0.36,
    build(out, sr, rng) {
      woodKnock(out, sr, rng, 0, 1.48, 0.78, 0.82);
      whoosh(out, sr, rng, 0.04, 0.13, 1100, 2200, 0, 0.35);
      woodKnock(out, sr, rng, 0.16, 1.56, 0.68, 0.82);
      woodKnock(out, sr, rng, 0.38, 1.4, 0.58, 0.78);
    },
  },
  select_grain: {
    seconds: 0.9,
    level: 0.32,
    build(out, sr, rng) {
      rustle(out, sr, rng, 0, 0.75, 1750, 0.6);
      whoosh(out, sr, rng, 0.05, 0.6, 780, 1850, 0, 0.24);
    },
  },
  select_mill: {
    seconds: 1.2,
    level: 0.36,
    build(out, sr, rng) {
      creak(out, sr, rng, 0, 0.55, 0.6, 0.58);
      whoosh(out, sr, rng, 0.15, 0.82, 280, 860, 0, 0.58);
    },
  },
  select_hearth: {
    seconds: 1.1,
    level: 0.35,
    build(out, sr, rng) {
      woodKnock(out, sr, rng, 0, 0.64, 0.58, 0.72);
      addNoise(out, sr, rng, 0, 1, [Biquad.lowpass(sr, 210)], swell(0.32), 0.52);
      crackle(out, sr, rng, 0.05, 0.95, 14, 0.46);
    },
  },
  select_mine: {
    seconds: 0.9,
    level: 0.38,
    build(out, sr, rng) {
      stoneClack(out, sr, rng, 0, 0.78, 0.88);
      metal(out, sr, 0, 1360, 0.22, ANVIL, 0.24);
      stoneClack(out, sr, rng, 0.3, 0.74, 0.72);
      metal(out, sr, 0.3, 1300, 0.18, ANVIL, 0.24);
      for (let k = 0; k < 4; k++) stoneClack(out, sr, rng, 0.38 + k * 0.07, 1.35, 0.18);
    },
  },
  select_anvil: {
    seconds: 1.3,
    level: 0.4,
    build(out, sr, rng) {
      const f = rng.range(765, 815);
      metal(out, sr, 0, f, 0.78, ANVIL, 0.92, 0.6);
      thump(out, sr, 0, 240, 120, 0.032, 0.22);
      metal(out, sr, 0.26, f * 1.01, 0.46, ANVIL, 0.84, 0.6);
      thump(out, sr, 0.26, 230, 115, 0.028, 0.15);
    },
  },
  select_orchard: {
    seconds: 0.9,
    level: 0.32,
    build(out, sr, rng) {
      rustle(out, sr, rng, 0, 0.58, 1850, 0.5);
      chirps(out, sr, rng, 0.12, 3, 0.28);
    },
  },
  select_press: {
    seconds: 1,
    level: 0.36,
    build(out, sr, rng) {
      creak(out, sr, rng, 0, 0.55, 0.75, 0.68);
      bubbles(out, sr, rng, 0.45, 0.4, 5, 0.3);
    },
  },
  select_market: {
    seconds: 0.9,
    level: 0.36,
    build(out, sr, rng) {
      const base = rng.range(1500, 1680);
      woodKnock(out, sr, rng, 0, 1.12, 0.52, 0.85);
      metal(out, sr, 0.085, base, 0.44, COIN, 0.44, 1.8);
      metal(out, sr, 0.18, base * 1.12, 0.34, COIN, 0.38, 1.6);
      whoosh(out, sr, rng, 0.1, 0.32, 520, 980, 0, 0.1);
    },
  },
  select_chapel: {
    seconds: 2,
    level: 0.38,
    build(out, sr, rng) {
      bell(out, sr, rng, 0, midiToHz(67), 0.6, 2);
    },
  },
  select_firebell: {
    seconds: 1,
    level: 0.35,
    build(out, sr, rng) {
      const f = rng.range(1050, 1110);
      for (let k = 0; k < 3; k++) bell(out, sr, rng, k * 0.125, f, 0.38 - k * 0.05, 0.55);
      addNoise(out, sr, rng, 0.1, 0.4, [Biquad.lowpass(sr, 820)], swell(0.3), 0.2);
    },
  },
  select_roses: {
    seconds: 1.15,
    level: 0.3,
    build(out, sr, rng) {
      rustle(out, sr, rng, 0, 0.55, 1800, 0.13);
      chirps(out, sr, rng, 0.09, 2, 0.21);
    },
  },
  select_linden: {
    seconds: 1.5,
    level: 0.3,
    build(out, sr, rng) {
      rustle(out, sr, rng, 0, 1.3, 1250, 0.19);
      bell(out, sr, rng, 0.08, midiToHz(76), 0.14, 1.05);
      bell(out, sr, rng, 0.32, midiToHz(81), 0.08, 1);
    },
  },
  select_fountain: {
    seconds: 1.45,
    level: 0.34,
    build(out, sr, rng) {
      water(out, sr, rng, 0, 1.42, 0.3);
      bubbles(out, sr, rng, 0.02, 0.98, 21, 0.18);
    },
  },
  select_herbs: {
    seconds: 1.3,
    level: 0.32,
    build(out, sr, rng) {
      const p = rng.range(0.96, 1.04);
      addModes(
        out,
        sr,
        0,
        [
          { freq: 1180 * p, amp: 1, t60: 0.95 },
          { freq: 2365 * p, amp: 0.22, t60: 0.55 },
        ],
        0.4,
        0.0025,
      );
      addModes(
        out,
        sr,
        0.14,
        [
          { freq: 1770 * p, amp: 0.92, t60: 0.85 },
          { freq: 3545 * p, amp: 0.16, t60: 0.45 },
        ],
        0.3,
        0.0025,
      );
      rustle(out, sr, rng, 0, 0.42, 2100, 0.16);
    },
  },
  select_tavern: {
    seconds: 1.4,
    level: 0.4,
    build(out, sr, rng) {
      // Warm stoneware mugs clinking gently, then a welcoming lute chord.
      const p = rng.range(0.96, 1.04);
      addModes(
        out,
        sr,
        0,
        [
          { freq: 1280 * p, amp: 1, t60: 0.14 },
          { freq: 2740 * p, amp: 0.32, t60: 0.075 },
        ],
        0.48,
        0.0022,
      );
      addModes(
        out,
        sr,
        0.038,
        [
          { freq: 1410 * p, amp: 0.95, t60: 0.12 },
          { freq: 3010 * p, amp: 0.28, t60: 0.065 },
        ],
        0.4,
        0.0022,
      );
      strum(out, sr, 0.12, [55, 62, 67, 71], 0.42, 0.032, 1.15);
    },
  },
  select_school: {
    seconds: 1.5,
    level: 0.37,
    build(out, sr, rng) {
      bell(out, sr, rng, 0, midiToHz(76), 0.32, 0.85);
      bell(out, sr, rng, 0.27, midiToHz(72), 0.38, 1.1);
    },
  },
  select_library: {
    seconds: 1,
    level: 0.32,
    build(out, sr, rng) {
      // A leather cover opens, then two parchment pages turn.
      woodKnock(out, sr, rng, 0, 0.46, 0.36, 0.55);
      rustle(out, sr, rng, 0.07, 0.36, 1850, 0.3);
      rustle(out, sr, rng, 0.4, 0.46, 1520, 0.28);
    },
  },
  select_observatory: {
    seconds: 2,
    level: 0.38,
    build(out, sr, rng) {
      creak(out, sr, rng, 0, 0.35, 0.8, 0.18);
      strum(out, sr, 0.08, [62, 69, 76, 78], 0.34, 0.1, 1.4);
      bell(out, sr, rng, 0.48, midiToHz(81), 0.14, 1.25);
    },
  },
  select_guild: {
    seconds: 2,
    level: 0.42,
    build(out, sr, rng) {
      bell(out, sr, rng, 0, midiToHz(60), 0.45, 1.9);
      strum(out, sr, 0.05, [48, 55, 60, 64], 0.4, 0.045, 1.6);
    },
  },
  select_house: {
    seconds: 0.8,
    level: 0.37,
    build(out, sr, rng) {
      // Polite double knock on a timber cottage door, followed by a soft wooden latch settle.
      woodKnock(out, sr, rng, 0, 0.68, 0.88, 0.82);
      woodKnock(out, sr, rng, 0.18, 0.72, 0.72, 0.85);
      woodKnock(out, sr, rng, 0.4, 1.38, 0.2, 0.65);
    },
  },
  ...speedRecipes(),
};

export const SFX_NAMES = Object.keys(RECIPES) as SfxName[];

function hashSeed(name: SfxName, seed: number): number {
  let h = (seed * 92821) | 0;
  for (let i = 0; i < name.length; i++) h = (Math.imul(h, 31) + name.charCodeAt(i)) | 0;
  return h;
}

/** Renders one variant of an effect: same name and seed always give the same samples. */
export function renderSfx(name: SfxName, sr: number, seed: number): Float32Array {
  const recipe = RECIPES[name];
  const out = new Float32Array(samples(sr, recipe.seconds));
  recipe.build(out, sr, new Rng(hashSeed(name, seed)));
  // Keep every effect round, warm, and free of harsh hiss or sharp edges.
  filterChain(out, [
    Biquad.lowpass(sr, 6200, 0.62),
    Biquad.peaking(sr, 3400, 1.1, -2),
    Biquad.highpass(sr, 42),
  ]);
  removeDc(out, sr);
  fadeEdges(out, sr, 0.0015, Math.min(0.15, recipe.seconds * 0.25));
  return normalize(out, recipe.level);
}
