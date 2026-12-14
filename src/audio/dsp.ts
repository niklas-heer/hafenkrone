/**
 * Small, pure DSP toolkit for Hafenkrone's synthesized instruments and sound effects.
 * Everything here renders into plain Float32Arrays without Web Audio, so the same
 * code runs in the browser and in unit tests that inspect the actual signal.
 */

import { nextRandom } from "../engine/rng.ts";

export const TAU = Math.PI * 2;

export function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

/** Seeded random source so a rendered sound is identical for the same seed. */
export class Rng {
  private state: number;

  constructor(seed: number) {
    this.state = seed | 0;
  }

  public next(): number {
    const { value, nextState } = nextRandom(this.state);
    this.state = nextState;
    return value;
  }

  public range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** White noise in [-1, 1). */
  public noise(): number {
    return this.next() * 2 - 1;
  }

  public chance(p: number): boolean {
    return this.next() < p;
  }

  public pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)]!;
  }
}

/** RBJ cookbook biquad in transposed direct form II. */
export class Biquad {
  private z1 = 0;
  private z2 = 0;

  private constructor(
    private readonly b0: number,
    private readonly b1: number,
    private readonly b2: number,
    private readonly a1: number,
    private readonly a2: number,
  ) {}

  private static make(b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): Biquad {
    return new Biquad(b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0);
  }

  private static omega(sr: number, freq: number): { cos: number; sin: number } {
    const w = (TAU * Math.min(freq, sr * 0.49)) / sr;
    return { cos: Math.cos(w), sin: Math.sin(w) };
  }

  public static lowpass(sr: number, freq: number, q = Math.SQRT1_2): Biquad {
    const { cos, sin } = Biquad.omega(sr, freq);
    const alpha = sin / (2 * q);
    return Biquad.make((1 - cos) / 2, 1 - cos, (1 - cos) / 2, 1 + alpha, -2 * cos, 1 - alpha);
  }

  public static highpass(sr: number, freq: number, q = Math.SQRT1_2): Biquad {
    const { cos, sin } = Biquad.omega(sr, freq);
    const alpha = sin / (2 * q);
    return Biquad.make((1 + cos) / 2, -(1 + cos), (1 + cos) / 2, 1 + alpha, -2 * cos, 1 - alpha);
  }

  /** Band-pass with 0 dB peak gain. */
  public static bandpass(sr: number, freq: number, q = 1): Biquad {
    const { cos, sin } = Biquad.omega(sr, freq);
    const alpha = sin / (2 * q);
    return Biquad.make(alpha, 0, -alpha, 1 + alpha, -2 * cos, 1 - alpha);
  }

  public static peaking(sr: number, freq: number, q: number, gainDb: number): Biquad {
    const { cos, sin } = Biquad.omega(sr, freq);
    const a = 10 ** (gainDb / 40);
    const alpha = sin / (2 * q);
    return Biquad.make(1 + alpha * a, -2 * cos, 1 - alpha * a, 1 + alpha / a, -2 * cos, 1 - alpha / a);
  }

  public process(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }

  public run(data: Float32Array, from = 0, to = data.length): void {
    for (let i = from; i < to; i++) data[i] = this.process(data[i]!);
  }
}

/** Runs a chain of filters over a buffer in place. */
export function filterChain(data: Float32Array, filters: Biquad[]): void {
  for (const filter of filters) filter.run(data);
}

/** Band-limited sawtooth correction (polyBLEP) for a phase in [0, 1) advancing by dt. */
export function polyBlep(phase: number, dt: number): number {
  if (phase < dt) {
    const t = phase / dt;
    return t + t - t * t - 1;
  }
  if (phase > 1 - dt) {
    const t = (phase - 1) / dt;
    return t * t + t + t + 1;
  }
  return 0;
}

export function samples(sr: number, seconds: number): number {
  return Math.max(1, Math.round(sr * seconds));
}

/** Scales a buffer so its absolute peak equals `peak` (no-op on silence). */
export function normalize(data: Float32Array, peak: number): Float32Array {
  let max = 0;
  for (let i = 0; i < data.length; i++) max = Math.max(max, Math.abs(data[i]!));
  if (max < 1e-9) return data;
  const scale = peak / max;
  for (let i = 0; i < data.length; i++) data[i]! *= scale;
  return data;
}

/** Raised-cosine fades at both ends so a buffer starts and stops without a click. */
export function fadeEdges(data: Float32Array, sr: number, inSeconds: number, outSeconds: number): Float32Array {
  const fin = Math.min(data.length, Math.round(sr * inSeconds));
  const fout = Math.min(data.length, Math.round(sr * outSeconds));
  for (let i = 0; i < fin; i++) data[i]! *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fin);
  for (let i = 0; i < fout; i++) data[data.length - 1 - i]! *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fout);
  return data;
}

/** Removes DC with a gentle one-pole high-pass so loops and tails settle at zero. */
export function removeDc(data: Float32Array, sr: number, cutoff = 18): Float32Array {
  const r = Math.exp((-TAU * cutoff) / sr);
  let prevIn = 0;
  let prevOut = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i]!;
    const y = x - prevIn + r * prevOut;
    prevIn = x;
    prevOut = y;
    data[i] = y;
  }
  return data;
}

/**
 * Crossfades the end of a loop region into the audio just before its start so a
 * source can jump from `loopEnd` back to `loopStart` seamlessly (equal-power blend).
 */
export function makeLoopable(data: Float32Array, loopStart: number, loopEnd: number, fade: number): void {
  const n = Math.min(fade, loopStart, loopEnd - loopStart);
  for (let k = 0; k < n; k++) {
    const idx = loopEnd - n + k;
    const src = loopStart - n + k;
    const a = (k + 0.5) / n;
    data[idx] = data[idx]! * Math.cos((a * Math.PI) / 2) + data[src]! * Math.sin((a * Math.PI) / 2);
  }
}

export interface Mode {
  freq: number;
  amp: number;
  /** Seconds for the mode to fall by 60 dB. */
  t60: number;
}

/**
 * Adds struck resonant modes (wood, stone, metal, drum skin) starting at `startSec`.
 * Each mode is an exponentially decaying sine with a short soft attack.
 */
export function addModes(
  out: Float32Array,
  sr: number,
  startSec: number,
  modes: readonly Mode[],
  gain = 1,
  attackSec = 0.0015,
): void {
  const start = Math.round(startSec * sr);
  const attack = Math.max(1, Math.round(attackSec * sr));
  for (const mode of modes) {
    if (mode.freq >= sr * 0.47) continue;
    const decay = Math.exp(-6.9078 / (mode.t60 * sr));
    const w = (TAU * mode.freq) / sr;
    const len = Math.min(out.length - start, Math.ceil(mode.t60 * sr));
    let env = mode.amp * gain;
    for (let i = 0; i < len; i++) {
      const rise = i < attack ? i / attack : 1;
      out[start + i]! += Math.sin(w * i) * env * rise;
      env *= decay;
    }
  }
}

/**
 * Adds a burst of filtered noise. `shape(t)` returns the amplitude for t in [0, 1]
 * across the burst; filters colour the noise (wind, gravel, splash, breath).
 */
export function addNoise(
  out: Float32Array,
  sr: number,
  rng: Rng,
  startSec: number,
  seconds: number,
  filters: Biquad[],
  shape: (t: number) => number,
  gain = 1,
): void {
  const start = Math.round(startSec * sr);
  const len = Math.min(out.length - start, samples(sr, seconds));
  for (let i = 0; i < len; i++) {
    let x = rng.noise();
    for (const f of filters) x = f.process(x);
    out[start + i]! += x * shape(i / len) * gain;
  }
}

/** Percussive envelope helper: quick rise then exponential fall, for t in [0, 1]. */
export function hit(rise = 0.02, fall = 5): (t: number) => number {
  return (t) => (t < rise ? t / rise : Math.exp(-fall * (t - rise)));
}

/** Smooth bell-shaped swell envelope for t in [0, 1]. */
export function swell(peakAt = 0.4): (t: number) => number {
  return (t) => (t < peakAt ? Math.sin(((t / peakAt) * Math.PI) / 2) ** 2 : Math.cos((((t - peakAt) / (1 - peakAt)) * Math.PI) / 2) ** 2);
}

/** Simple metrics used by tests and sanity checks. */
export function rms(data: Float32Array, from = 0, to = data.length): number {
  let sum = 0;
  const end = Math.min(to, data.length);
  for (let i = from; i < end; i++) sum += data[i]! * data[i]!;
  return Math.sqrt(sum / Math.max(1, end - from));
}

export function peak(data: Float32Array): number {
  let max = 0;
  for (let i = 0; i < data.length; i++) max = Math.max(max, Math.abs(data[i]!));
  return max;
}
