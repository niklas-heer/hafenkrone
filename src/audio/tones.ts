/**
 * Synthesized tones for the short musical cues in the sound effects: a plucked lute
 * (extended Karplus-Strong with a wooden body) and a breathy wooden flute. The hall that
 * music and effects share is rendered here too. The score itself plays recorded
 * instruments; see `orchestra.ts`.
 */

import {
  Biquad,
  Rng,
  TAU,
  addNoise,
  fadeEdges,
  filterChain,
  hit,
  makeLoopable,
  midiToHz,
  normalize,
  removeDc,
  samples,
} from "./dsp.ts";

export interface RenderedSample {
  data: Float32Array;
  sampleRate: number;
  /** Seconds; when set, the region between loopStart and loopEnd repeats seamlessly. */
  loopStart?: number;
  loopEnd?: number;
}

/** Every modulation below repeats a whole number of times in this span, so sustains loop unnoticed. */
const LOOP_SECONDS = 3;

/** Snaps a frequency so it completes a whole number of cycles in the loop region. */
function loopTuned(freq: number): number {
  return Math.round(freq * LOOP_SECONDS) / LOOP_SECONDS;
}

/**
 * A player's vibrato as a phase offset in cycles for the fundamental. It starts late,
 * grows gradually, and its speed drifts a little, like a hand or a breath rather than a
 * motor. Because it offsets the phase instead of the frequency, it never drifts out of tune.
 */
function vibrato(freq: number, cycles: number, depth: number, delay: number, grow: number, phase: number): (t: number) => { offset: number; wave: number } {
  const hz = cycles / LOOP_SECONDS;
  return (t) => {
    const amount = depth * clamp((t - delay) / grow, 0, 1) ** 2;
    const angle = TAU * hz * t + 0.7 * Math.sin((TAU * t) / LOOP_SECONDS + phase) + phase;
    return { offset: (-amount * freq * Math.cos(angle)) / (TAU * hz), wave: (amount / depth) * Math.sin(angle) };
  };
}

const SLOW_STEP = 32;

/** Samples a slow control curve about 750 times a second and joins the points, which keeps rendering cheap. */
function slowCurve(length: number, sr: number, curve: (t: number) => number): Float32Array {
  const out = new Float32Array(length);
  let from = curve(0);
  for (let start = 0; start < length; start += SLOW_STEP) {
    const to = curve((start + SLOW_STEP) / sr);
    const stop = Math.min(SLOW_STEP, length - start);
    for (let i = 0; i < stop; i++) out[start + i] = from + ((to - from) * i) / SLOW_STEP;
    from = to;
  }
  return out;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * One plucked string: a fractional delay line with a lowpass loss filter. The noise
 * excitation is darkened and comb-filtered by the pluck position near the bridge.
 */
function addString(
  out: Float32Array,
  sr: number,
  rng: Rng,
  freq: number,
  startSec: number,
  amp: number,
  t60: number,
  pluckPos: number,
  darkness: number,
): void {
  const period = sr / freq;
  let n = Math.floor(period - 0.5);
  let frac = period - 0.5 - n;
  if (frac < 0.15) {
    n -= 1;
    frac += 1;
  }
  const c = (1 - frac) / (1 + frac); // First-order allpass tunes the fractional delay.
  const loss = 10 ** (-3 / (freq * t60));

  const line = new Float32Array(n);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    lp += (rng.noise() - lp) * (1 - darkness);
    line[i] = lp;
  }
  const comb = Math.max(1, Math.round(n * pluckPos));
  for (let i = n - 1; i >= comb; i--) line[i]! -= line[i - comb]!;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += line[i]!;
  mean /= n;
  for (let i = 0; i < n; i++) line[i] = (line[i]! - mean) * amp;

  const start = Math.round(startSec * sr);
  let p = 0;
  let prev = 0;
  let apIn = 0;
  let apOut = 0;
  for (let i = start; i < out.length; i++) {
    const y = line[p]!;
    out[i]! += y;
    const avg = loss * 0.5 * (y + prev);
    const ap = c * avg + apIn - c * apOut;
    apIn = avg;
    apOut = ap;
    line[p] = ap;
    prev = y;
    p = p + 1 === n ? 0 : p + 1;
  }
}

/** A gut-strung lute course: two strings a few cents apart, a plectrum tick, a wooden body. */
export function renderLute(midi: number, sr: number, seed: number): RenderedSample {
  const rng = new Rng(seed * 7919 + midi);
  const freq = midiToHz(midi);
  const seconds = clamp(3.8 - (midi - 40) * 0.045, 1.8, 3.8);
  const t60 = clamp(3.4 * (110 / freq) ** 0.42, 0.9, 3.6);
  const raw = new Float32Array(samples(sr, seconds));

  addString(raw, sr, rng, freq, 0, 1, t60, 0.14, 0.55);
  addString(raw, sr, rng, freq * 2 ** (3.2 / 1200), 0.0045, 0.72, t60 * 0.9, 0.16, 0.6);
  addNoise(raw, sr, rng, 0, 0.005, [Biquad.bandpass(sr, 2200, 0.9)], hit(0.12, 7), 0.08);

  // Parallel body resonances colour the strings like a hollow wooden bowl.
  const body = [
    { f: Biquad.bandpass(sr, 118, 3.2), g: 0.55 },
    { f: Biquad.bandpass(sr, 262, 2.8), g: 0.38 },
    { f: Biquad.bandpass(sr, 545, 2.4), g: 0.2 },
    { f: Biquad.bandpass(sr, 1320, 2), g: 0.08 },
  ];
  const out = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    const x = raw[i]!;
    let res = 0;
    for (const b of body) res += b.f.process(x) * b.g;
    out[i] = x * 0.78 + res;
  }
  filterChain(out, [Biquad.highpass(sr, 62), Biquad.peaking(sr, 2600, 1, -2.5), Biquad.lowpass(sr, 4600, 0.6)]);
  fadeEdges(out, sr, 0.0015, 0.15);
  normalize(out, 0.9);
  return { data: out, sampleRate: sr };
}

interface Reed {
  /** Harmonic amplitudes from the fundamental up. */
  amps: readonly number[];
  vibrato: ReturnType<typeof vibrato>;
  /** Seconds for the note to speak, then for its upper harmonics to open. */
  speak: number;
  open: number;
  /** How far the note starts flat, as a share of its pitch, settling as the breath steadies. */
  scoop: number;
}

/** Adds one wind voice. Breath pressure brightens the tone as well as raising it, and slowly wanders. */
function addWind(out: Float32Array, sr: number, freq: number, { amps, vibrato: vib, speak, open, scoop }: Reed): void {
  const wander = (t: number) => 1 + 0.05 * Math.sin((TAU * t) / LOOP_SECONDS + 1.3) + 0.03 * Math.sin((TAU * 4 * t) / LOOP_SECONDS);
  const offsets = slowCurve(out.length, sr, (t) => vib(t).offset + freq * scoop * 0.05 * Math.exp(-t / 0.05));
  const colours = slowCurve(out.length, sr, (t) => (1 - Math.exp(-t / open)) * wander(t) * (1 + 0.15 * vib(t).wave));
  const levels = slowCurve(out.length, sr, (t) => (1 - Math.exp(-t / speak)) * wander(t) * (1 + 0.05 * vib(t).wave) * 0.6);
  for (let i = 0; i < out.length; i++) {
    const angle = TAU * ((freq * i) / sr + offsets[i]!);
    const colour = colours[i]!;
    // Each harmonic's sine follows from the two below it, which needs only one sin and cos per sample.
    const twoCos = 2 * Math.cos(angle);
    let below = 0;
    let sine = Math.sin(angle);
    let tone = amps[0]! * sine;
    for (let k = 1; k < amps.length; k++) {
      const next = twoCos * sine - below;
      below = sine;
      sine = next;
      tone += amps[k]! * colour * sine;
    }
    out[i]! += tone * levels[i]!;
  }
}

/** Shared finish for sustained notes: a seamless loop from `loopFrom` seconds to the end. */
function finishSustained(out: Float32Array, sr: number, loopFrom: number, level: number): RenderedSample {
  const loopStart = Math.round(loopFrom * sr);
  makeLoopable(out, loopStart, out.length, samples(sr, 0.05));
  fadeEdges(out, sr, 0.003, 0);
  normalize(out, level);
  return { data: out, sampleRate: sr, loopStart: loopStart / sr, loopEnd: out.length / sr };
}

/**
 * A wooden transverse flute: soft harmonics that open after the fundamental, breath, a
 * gentle chiff, and a late singing vibrato.
 */
export function renderFlute(midi: number, sr: number, seed: number): RenderedSample {
  const rng = new Rng(seed * 104729 + midi);
  const seconds = 1.2 + LOOP_SECONDS;
  const freq = loopTuned(midiToHz(midi));
  const out = new Float32Array(samples(sr, seconds));

  const bright = clamp((midi - 62) / 24, 0, 1);
  // Wooden flutes keep a hollow third harmonic; the top register rounds off rather than whistling.
  const low = [1, 0.42, 0.25, 0.08, 0.04];
  const high = [1, 0.25, 0.09, 0.02, 0.006];
  const amps = low.map((a, k) => a + (high[k]! - a) * bright).filter((_, k) => (k + 1) * freq < sr * 0.45);
  const vib = vibrato(freq, 14, 0.0042 - 0.0012 * bright, 0.35, 0.75, rng.range(0, TAU));
  addWind(out, sr, freq, { amps, vibrato: vib, speak: 0.045, open: 0.11, scoop: 0.012 });

  // Breath sits under the tone; the chiff is the short puff as the note speaks.
  addNoise(out, sr, rng, 0, seconds, [Biquad.bandpass(sr, Math.min(freq * 2, 3000), 0.7)], (t) => (t * seconds < 0.08 ? 1.5 : 1), 0.06);
  addNoise(out, sr, rng, 0, 0.08, [Biquad.bandpass(sr, Math.min(freq * 2.5, 3400), 1.4)], hit(0.2, 4), 0.2);
  filterChain(out, [Biquad.lowpass(sr, 5200, 0.7)]);
  removeDc(out, sr);
  return finishSustained(out, sr, 1.2, 0.8);
}

/** A warm stereo hall impulse with early reflections and a tail that darkens as it fades. */
export function renderReverbImpulse(sr: number, seconds: number, seed: number): [Float32Array, Float32Array] {
  const rng = new Rng(seed);
  const len = samples(sr, seconds);
  const channels: [Float32Array, Float32Array] = [new Float32Array(len), new Float32Array(len)];
  const predelay = Math.round(0.012 * sr);
  for (const data of channels) {
    for (let k = 0; k < 7; k++) {
      const at = predelay + Math.round(rng.range(0.004, 0.07) * sr);
      if (at < len) data[at]! += rng.range(0.25, 0.6) * (rng.chance(0.5) ? 1 : -1) * (1 - k * 0.08);
    }
    let lp = 0;
    for (let i = predelay; i < len; i++) {
      const t = (i - predelay) / sr;
      const cutoff = 7000 * Math.exp(-t * 1.6) + 900;
      const a = 1 - Math.exp((-TAU * cutoff) / sr);
      lp += (rng.noise() - lp) * a;
      data[i]! += lp * Math.exp((-6.9 * t) / seconds) * 0.5;
    }
    fadeEdges(data, sr, 0.002, 0.08);
  }
  return channels;
}
