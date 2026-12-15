/**
 * Original synthesized acoustic instruments for Hafenkrone's music: a double-coursed
 * plucked lute (extended Karplus-Strong with a wooden body), a breathy wooden flute,
 * a small bowed string ensemble, and a soft frame drum. Each renders one note per
 * root pitch into a Float32Array; the player resamples roots to nearby pitches.
 * Sustained instruments come with a phase-matched loop region for long notes.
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
  makeLoopable,
  midiToHz,
  normalize,
  polyBlep,
  removeDc,
  samples,
} from "./dsp.ts";

export type InstrumentName = "lute" | "flute" | "strings" | "drum" | "tap";

export interface RenderedSample {
  data: Float32Array;
  sampleRate: number;
  /** Seconds; when set, the region between loopStart and loopEnd repeats seamlessly. */
  loopStart?: number;
  loopEnd?: number;
}

export interface InstrumentSpec {
  /** MIDI notes rendered as samples; other notes resample the nearest root. */
  roots: readonly number[];
  sampleRate: number;
  /** Seconds the note takes to fade after its written length ends. */
  release: number;
  /** Fixed-pitch instruments ignore the note's MIDI pitch. */
  pitched: boolean;
  render(root: number, sampleRate: number, seed: number): RenderedSample;
}

const LOOP_SECONDS = 2;

/** Snaps a frequency so it completes a whole number of cycles in the loop region. */
function loopTuned(freq: number, offsetCycles = 0): number {
  return (Math.round(freq * LOOP_SECONDS) + offsetCycles) / LOOP_SECONDS;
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

/**
 * A wooden transverse flute: soft harmonics, breath, a gentle chiff, and a late singing
 * vibrato. A slow wander in breath pressure keeps long notes alive; every modulation
 * completes whole cycles in the loop so the sustain repeats seamlessly.
 */
export function renderFlute(midi: number, sr: number, seed: number): RenderedSample {
  const rng = new Rng(seed * 104729 + midi);
  const seconds = 1.2 + LOOP_SECONDS;
  const freq = loopTuned(midiToHz(midi));
  const len = samples(sr, seconds);
  const out = new Float32Array(len);

  const bright = clamp((midi - 62) / 24, 0, 1);
  // Wooden flutes keep a hollow third harmonic; the top register rounds off rather than whistling.
  const low = [1, 0.46, 0.26, 0.09, 0.05];
  const high = [1, 0.32, 0.12, 0.03, 0.01];
  const amps = low.map((a, k) => a + (high[k]! - a) * bright);
  const vibHz = 5;

  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const depth = (0.0042 - 0.0012 * bright) * clamp((t - 0.4) / 0.7, 0, 1) ** 2;
    const vib = Math.sin(TAU * vibHz * t);
    const wander = 1 + 0.05 * Math.sin(TAU * 0.5 * t + 1.3) + 0.03 * Math.sin(TAU * 1.5 * t);
    phase += (freq * (1 + depth * vib)) / sr;
    if (phase >= 1) phase -= 1;
    let tone = 0;
    for (let k = 0; k < amps.length; k++) {
      if ((k + 1) * freq > sr * 0.45) break;
      tone += amps[k]! * Math.sin(TAU * (k + 1) * phase);
    }
    const attack = 1 - Math.exp(-t / 0.04);
    const tremolo = 1 + (depth / 0.0045) * 0.04 * vib;
    out[i] = tone * attack * tremolo * wander * 0.6;
  }

  // Breath sits under the tone; the chiff is the short puff as the note speaks.
  addNoise(out, sr, rng, 0, seconds, [Biquad.bandpass(sr, Math.min(freq * 2, 3200), 0.8)], (t) => (t * seconds < 0.08 ? 1.6 : 1), 0.07);
  addNoise(out, sr, rng, 0, 0.07, [Biquad.bandpass(sr, Math.min(freq * 2.5, 3800), 1.6)], hit(0.15, 4), 0.26);
  filterChain(out, [Biquad.lowpass(sr, 5200, 0.7)]);
  removeDc(out, sr);

  const loopStart = Math.round(1.2 * sr);
  makeLoopable(out, loopStart, len, samples(sr, 0.05));
  fadeEdges(out, sr, 0.003, 0);
  normalize(out, 0.8);
  return { data: out, sampleRate: sr, loopStart: loopStart / sr, loopEnd: len / sr };
}

/** A small bowed ensemble: three players slightly apart in tune, vibrato and bow pressure. */
export function renderStrings(midi: number, sr: number, seed: number): RenderedSample {
  const rng = new Rng(seed * 15485863 + midi);
  const seconds = 1 + LOOP_SECONDS;
  const len = samples(sr, seconds);
  const out = new Float32Array(len);
  const base = midiToHz(midi);

  const players = [
    { freq: loopTuned(base, -1), amp: 0.8, vibHz: 4.5 },
    { freq: loopTuned(base, 0), amp: 1, vibHz: 5 },
    { freq: loopTuned(base, 1), amp: 0.85, vibHz: 5.5 },
  ];
  for (const player of players) {
    const vibPhase = rng.range(0, TAU);
    const onset = rng.range(0.15, 0.35);
    let phase = rng.next();
    // Each player's bow pressure ebbs and flows a little (whole cycles in the loop).
    const bowPhase = rng.range(0, TAU);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const bow = 1 + 0.08 * Math.sin(TAU * 0.5 * t + bowPhase);
      const depth = 0.0038 * clamp((t - onset) / 0.5, 0, 1);
      const f = player.freq * (1 + depth * Math.sin(TAU * player.vibHz * t + vibPhase));
      const dt = f / sr;
      phase += dt;
      if (phase >= 1) phase -= 1;
      out[i]! += (2 * phase - 1 - polyBlep(phase, dt)) * player.amp * bow;
    }
  }

  addNoise(out, sr, rng, 0, seconds, [Biquad.bandpass(sr, 2800, 0.6)], () => 1, 0.05);
  const cutoff = Math.min(4600, base * 6 + 800);
  filterChain(out, [
    Biquad.lowpass(sr, cutoff, 0.6),
    Biquad.lowpass(sr, cutoff * 1.4, 0.6),
    Biquad.peaking(sr, 290, 1, 4),
    Biquad.peaking(sr, 1150, 1.2, 2.5),
    Biquad.peaking(sr, 3000, 1, -4),
    Biquad.highpass(sr, 55),
  ]);
  removeDc(out, sr);

  // The bow digs in gradually rather than starting with a hard edge.
  const attack = samples(sr, 0.42);
  for (let i = 0; i < attack; i++) out[i]! *= (i / attack) ** 1.6;

  const loopStart = Math.round(1 * sr);
  makeLoopable(out, loopStart, len, samples(sr, 0.05));
  normalize(out, 0.7);
  return { data: out, sampleRate: sr, loopStart: loopStart / sr, loopEnd: len / sr };
}

const SKIN = [1, 1.59, 2.14, 2.3, 2.65, 2.92];

/** A frame drum: a soft low "dum" from the centre, or a light finger "tek" at the rim. */
export function renderDrum(tap: boolean, sr: number, seed: number): RenderedSample {
  const rng = new Rng(seed * 2741 + (tap ? 1 : 0));
  const seconds = tap ? 0.4 : 1;
  const out = new Float32Array(samples(sr, seconds));
  const f0 = tap ? 205 : 74;
  const decay = tap ? 0.16 : 0.6;
  addModes(
    out,
    sr,
    0,
    SKIN.map((r, i) => ({ freq: f0 * r * rng.range(0.99, 1.01), amp: [1, 0.5, 0.32, 0.2, 0.14, 0.08][i]!, t60: decay / (1 + i * 0.5) })),
    1,
    0.002,
  );
  if (!tap) {
    // The skin's pitch sags just after the strike.
    const sag = new Float32Array(out.length);
    addModes(sag, sr, 0, [{ freq: f0 * 1.25, amp: 0.5, t60: 0.06 }]);
    for (let i = 0; i < out.length; i++) out[i]! += sag[i]!;
  }
  addNoise(out, sr, rng, 0, tap ? 0.012 : 0.02, [tap ? Biquad.bandpass(sr, 2400, 0.9) : Biquad.lowpass(sr, 900)], hit(0.1, 5), tap ? 0.35 : 0.25);
  filterChain(out, [Biquad.lowpass(sr, tap ? 5000 : 2500, 0.7)]);
  fadeEdges(out, sr, 0.001, 0.05);
  normalize(out, tap ? 0.55 : 0.85);
  return { data: out, sampleRate: sr };
}

export const INSTRUMENTS: Record<InstrumentName, InstrumentSpec> = {
  lute: {
    roots: [43, 50, 57, 64, 71, 78],
    sampleRate: 32000,
    release: 0.35,
    pitched: true,
    render: renderLute,
  },
  flute: {
    roots: [62, 69, 76, 83, 90],
    sampleRate: 24000,
    release: 0.16,
    pitched: true,
    render: renderFlute,
  },
  strings: {
    roots: [40, 47, 54, 61, 68, 75, 82],
    sampleRate: 24000,
    release: 0.7,
    pitched: true,
    render: renderStrings,
  },
  drum: {
    roots: [0],
    sampleRate: 24000,
    release: 0.2,
    pitched: false,
    render: (_root, sr, seed) => renderDrum(false, sr, seed),
  },
  tap: {
    roots: [0],
    sampleRate: 24000,
    release: 0.1,
    pitched: false,
    render: (_root, sr, seed) => renderDrum(true, sr, seed),
  },
};

/** Each instrument's level, stereo position and note attack in the music mix. */
export const INSTRUMENT_MIX: Record<InstrumentName, { level: number; pan: number; attack: number }> = {
  lute: { level: 0.95, pan: -0.26, attack: 0.003 },
  flute: { level: 0.56, pan: 0.2, attack: 0.03 },
  strings: { level: 0.42, pan: 0.08, attack: 0.06 },
  drum: { level: 0.55, pan: -0.06, attack: 0.002 },
  tap: { level: 0.42, pan: 0.12, attack: 0.002 },
};

/** Picks the rendered root closest to a note and the playback rate that reaches it. */
export function sampleFor(instrument: InstrumentName, midi: number): { root: number; rate: number } {
  const spec = INSTRUMENTS[instrument];
  if (!spec.pitched) return { root: spec.roots[0]!, rate: 1 };
  let root = spec.roots[0]!;
  for (const r of spec.roots) if (Math.abs(r - midi) < Math.abs(root - midi)) root = r;
  return { root, rate: 2 ** ((midi - root) / 12) };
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
