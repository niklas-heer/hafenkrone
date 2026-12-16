/**
 * Original synthesized acoustic instruments for Hafenkrone's music: a double-coursed
 * plucked lute and a gut-strung harp (extended Karplus-Strong with wooden bodies), a
 * breathy wooden flute, a mellow oboe, a solo cello, a small bowed string ensemble,
 * and a soft frame drum. Each renders one note per root pitch into a Float32Array; the
 * player resamples roots to nearby pitches. Sustained instruments come with a
 * phase-matched loop region for long notes, and `noteShape` gives every note its
 * phrasing: a fresh breath or a slur, a swell, and a gentle release.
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

export type InstrumentName = "harp" | "flute" | "strings" | "cello" | "oboe" | "lute" | "drum" | "tap";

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
  /** Seconds into the sample where a slurred note enters, past the chiff or the bow's first bite. */
  slurFrom?: number;
  render(root: number, sampleRate: number, seed: number): RenderedSample;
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

/**
 * A small gut-strung harp: one string plucked near its middle by a fingertip, so the tone
 * is round and dark, with the octave string above ringing faintly in sympathy.
 */
export function renderHarp(midi: number, sr: number, seed: number): RenderedSample {
  const rng = new Rng(seed * 6271 + midi);
  const freq = midiToHz(midi);
  const seconds = clamp(4.4 - (midi - 40) * 0.06, 1.8, 4.2);
  const t60 = clamp(4.6 * (110 / freq) ** 0.5, 1.1, 4.8);
  const raw = new Float32Array(samples(sr, seconds));
  addString(raw, sr, rng, freq, 0, 1, t60, 0.36, 0.62);
  if (freq * 2 < sr * 0.2) addString(raw, sr, rng, freq * 2, 0.006, 0.1, t60 * 0.7, 0.45, 0.7);

  const board = [
    { f: Biquad.bandpass(sr, 165, 1.8), g: 0.3 },
    { f: Biquad.bandpass(sr, 390, 1.6), g: 0.22 },
  ];
  const out = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    const x = raw[i]!;
    let res = 0;
    for (const b of board) res += b.f.process(x) * b.g;
    out[i] = x * 0.85 + res;
  }
  filterChain(out, [Biquad.highpass(sr, 55), Biquad.lowpass(sr, clamp(freq * 10, 2400, 4600), 0.6)]);
  fadeEdges(out, sr, 0.004, 0.4);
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

/**
 * A mellow old oboe, closer to an oboe d'amore than a bright modern one: a veiled
 * fundamental, a warm vowel-like resonance near 900 Hz, and little above 3 kHz.
 */
export function renderOboe(midi: number, sr: number, seed: number): RenderedSample {
  const rng = new Rng(seed * 611953 + midi);
  const seconds = 1 + LOOP_SECONDS;
  const freq = loopTuned(midiToHz(midi));
  const out = new Float32Array(samples(sr, seconds));
  const amps: number[] = [];
  for (let k = 1; k * freq < 4200; k++) {
    const hz = k * freq;
    const vowel = 1 + 1.5 * Math.exp(-(((hz - 920) / 420) ** 2)) + 0.35 * Math.exp(-(((hz - 2300) / 500) ** 2));
    amps.push((k === 1 ? 0.8 : 1) * k ** -1.15 * vowel * Math.exp(-((hz / 3000) ** 2)));
  }
  const vib = vibrato(freq, 15, 0.0034, 0.3, 0.8, rng.range(0, TAU));
  addWind(out, sr, freq, { amps, vibrato: vib, speak: 0.035, open: 0.09, scoop: 0 });
  addNoise(out, sr, rng, 0, seconds, [Biquad.bandpass(sr, 1800, 0.7)], () => 1, 0.025);
  filterChain(out, [Biquad.lowpass(sr, 4000, 0.7)]);
  removeDc(out, sr);
  return finishSustained(out, sr, 1, 0.75);
}

interface Bow {
  freq: number;
  amp: number;
  /** Vibrato turns per loop. */
  cycles: number;
  depth: number;
}

/** Adds one bowed string: a band-limited sawtooth with the player's own vibrato and bow pressure. */
function addBow(out: Float32Array, sr: number, rng: Rng, bow: Bow): void {
  const vib = vibrato(bow.freq, bow.cycles, bow.depth, rng.range(0.15, 0.4), 0.8, rng.range(0, TAU));
  const pressure = rng.range(0, TAU);
  const start = rng.next();
  const offsets = slowCurve(out.length, sr, (t) => vib(t).offset);
  const levels = slowCurve(
    out.length,
    sr,
    (t) => bow.amp * (1 + 0.07 * Math.sin((TAU * t) / LOOP_SECONDS + pressure) + 0.04 * Math.sin((TAU * 2 * t) / LOOP_SECONDS + pressure * 2)),
  );
  const step = bow.freq / sr;
  let last = start + offsets[0]! - step;
  for (let i = 0; i < out.length; i++) {
    const position = start + step * i + offsets[i]!;
    const phase = position - Math.floor(position);
    const dt = position - last;
    last = position;
    out[i]! += (2 * phase - 1 - polyBlep(phase, dt)) * levels[i]!;
  }
}

/** Lets the bow dig in gradually rather than starting with a hard edge. */
function bowAttack(out: Float32Array, sr: number, seconds: number): void {
  const attack = samples(sr, seconds);
  for (let i = 0; i < attack; i++) out[i]! *= (i / attack) ** 1.5;
}

/** A small bowed ensemble: five players slightly apart in tune, vibrato and bow pressure. */
export function renderStrings(midi: number, sr: number, seed: number): RenderedSample {
  const rng = new Rng(seed * 15485863 + midi);
  const seconds = 1 + LOOP_SECONDS;
  const out = new Float32Array(samples(sr, seconds));
  const base = midiToHz(midi);
  [-8, -4, 0, 4, 7].forEach((cents, i) =>
    addBow(out, sr, rng, { freq: loopTuned(base * 2 ** (cents / 1200)), amp: i === 2 ? 1 : 0.75, cycles: 13 + i, depth: 0.0034 }),
  );

  addNoise(out, sr, rng, 0, seconds, [Biquad.bandpass(sr, 2200, 0.6)], () => 1, 0.07);
  const cutoff = Math.min(3400, base * 4.5 + 700);
  filterChain(out, [
    Biquad.lowpass(sr, cutoff, 0.6),
    Biquad.lowpass(sr, cutoff * 1.4, 0.6),
    Biquad.peaking(sr, 290, 1, 3.5),
    Biquad.peaking(sr, 1050, 1.2, 2),
    Biquad.peaking(sr, 2600, 0.9, -4),
    Biquad.highpass(sr, 70),
  ]);
  removeDc(out, sr);
  bowAttack(out, sr, 0.42);
  return finishSustained(out, sr, 1, 0.7);
}

/**
 * A solo cello in its singing tenor range. The wooden body is a set of fixed resonances,
 * so the vibrato makes each harmonic glow and dim as it moves through them.
 */
export function renderCello(midi: number, sr: number, seed: number): RenderedSample {
  const rng = new Rng(seed * 32452843 + midi);
  const seconds = 1 + LOOP_SECONDS;
  const out = new Float32Array(samples(sr, seconds));
  const base = midiToHz(midi);
  addBow(out, sr, rng, { freq: loopTuned(base), amp: 1, cycles: 15, depth: 0.0046 });
  addNoise(out, sr, rng, 0, seconds, [Biquad.bandpass(sr, 1700, 0.6)], () => 1, 0.045);
  addNoise(out, sr, rng, 0, 0.12, [Biquad.bandpass(sr, 1300, 1)], hit(0.3, 4), 0.12);
  const cutoff = Math.min(2600, base * 6 + 500);
  filterChain(out, [
    Biquad.lowpass(sr, cutoff, 0.6),
    Biquad.lowpass(sr, cutoff * 1.5, 0.6),
    Biquad.peaking(sr, 118, 2.5, 3),
    Biquad.peaking(sr, 225, 2.5, 4),
    Biquad.peaking(sr, 430, 3, 3.5),
    Biquad.peaking(sr, 700, 2, -3),
    Biquad.peaking(sr, 1250, 2, 2.5),
    Biquad.highpass(sr, 50),
  ]);
  removeDc(out, sr);
  bowAttack(out, sr, 0.22);
  return finishSustained(out, sr, 1, 0.75);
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

/** Background warming follows this order, so the instruments that open a first piece come first. */
export const INSTRUMENTS: Record<InstrumentName, InstrumentSpec> = {
  harp: {
    roots: [43, 50, 57, 64, 71, 78],
    sampleRate: 24000,
    release: 0.9,
    pitched: true,
    render: renderHarp,
  },
  flute: {
    roots: [62, 69, 76, 83],
    sampleRate: 24000,
    release: 0.2,
    pitched: true,
    slurFrom: 0.16,
    render: renderFlute,
  },
  strings: {
    roots: [52, 59, 66, 73, 80],
    sampleRate: 24000,
    release: 0.9,
    pitched: true,
    slurFrom: 0.3,
    render: renderStrings,
  },
  cello: {
    roots: [39, 46, 53, 60, 67],
    sampleRate: 24000,
    release: 0.45,
    pitched: true,
    slurFrom: 0.2,
    render: renderCello,
  },
  oboe: {
    roots: [61, 67, 73, 79],
    sampleRate: 24000,
    release: 0.18,
    pitched: true,
    slurFrom: 0.14,
    render: renderOboe,
  },
  lute: {
    roots: [43, 50, 57, 64, 71, 78],
    sampleRate: 24000,
    release: 0.4,
    pitched: true,
    render: renderLute,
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
  harp: { level: 1.2, pan: -0.28, attack: 0.003 },
  flute: { level: 0.62, pan: 0.16, attack: 0.04 },
  strings: { level: 0.54, pan: -0.1, attack: 0.08 },
  cello: { level: 0.56, pan: 0.3, attack: 0.05 },
  oboe: { level: 0.62, pan: 0.06, attack: 0.035 },
  lute: { level: 1.05, pan: -0.2, attack: 0.003 },
  drum: { level: 0.6, pan: -0.06, attack: 0.002 },
  tap: { level: 0.43, pan: 0.12, attack: 0.002 },
};

/** What the player needs to know about a note to shape it. */
export interface Phrasing {
  instrument: InstrumentName;
  duration: number;
  velocity: number;
  /** Joins the previous note in one breath or bow instead of starting afresh. */
  slur?: boolean;
  /** How far a held note grows and fades, from 0 (level) to 1. */
  swell?: number;
}

export interface NoteShape {
  /** Where playback enters the sample, in sample seconds. */
  offset: number;
  /** Gain corner points in seconds from the note's start, joined by straight ramps. */
  points: Array<[time: number, gain: number]>;
  /** Seconds from the note's start until it is silent. */
  end: number;
}

const SLUR_ATTACK = 0.07;

/**
 * The loudness curve of one note. Wind and string notes swell towards their middle and
 * taper, the way a player leans into a long note. `ringSeconds` is how long an unlooped
 * sample sounds at the note's pitch.
 */
export function noteShape(note: Phrasing, ringSeconds = Infinity): NoteShape {
  const spec = INSTRUMENTS[note.instrument];
  const level = note.velocity ** 1.4;
  const slurred = note.slur === true && spec.slurFrom !== undefined;
  const attack = slurred ? SLUR_ATTACK : INSTRUMENT_MIX[note.instrument].attack;
  const held = Math.max(note.duration, attack + 0.01);
  const end = Math.min(held + spec.release, ringSeconds);
  const points: NoteShape["points"] = [[0, 0]];
  const swell = held > 0.7 ? (note.swell ?? 0) : 0;
  if (swell > 0) {
    points.push([attack, level * (1 - 0.3 * swell)], [held * 0.45, level], [held, level * (1 - 0.4 * swell)]);
  } else {
    points.push([attack, level]);
    if (held < end) points.push([held, level]);
  }
  if (held < end) points.push([end, 0]);
  return { offset: slurred ? spec.slurFrom! : 0, points, end };
}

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
