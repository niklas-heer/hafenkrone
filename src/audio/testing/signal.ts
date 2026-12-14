/** Signal measurements used by the audio tests to check rendered sound, not code paths. */

import { Biquad } from "../dsp.ts";

/** Fundamental frequency by normalized autocorrelation with parabolic refinement. */
export function estimatePitch(data: Float32Array, sr: number, fromSec: number, seconds = 0.25, minHz = 50, maxHz = 2000): number {
  const start = Math.round(fromSec * sr);
  const n = Math.round(seconds * sr);
  const minLag = Math.floor(sr / maxHz);
  const maxLag = Math.ceil(sr / minHz);
  const corr = new Float64Array(maxLag + 2);
  for (let lag = minLag; lag <= maxLag + 1; lag++) {
    let sum = 0;
    let ea = 0;
    let eb = 0;
    for (let i = 0; i < n; i++) {
      const a = data[start + i]!;
      const b = data[start + i + lag] ?? 0;
      sum += a * b;
      ea += a * a;
      eb += b * b;
    }
    corr[lag] = sum / Math.sqrt(ea * eb + 1e-12);
  }
  // The first strong peak avoids octave errors from later, equally strong periods.
  let best = minLag;
  let bestValue = -Infinity;
  for (let lag = minLag + 1; lag <= maxLag; lag++) if (corr[lag]! > bestValue) [best, bestValue] = [lag, corr[lag]!];
  for (let lag = minLag + 1; lag <= maxLag; lag++) {
    if (corr[lag]! > corr[lag - 1]! && corr[lag]! >= corr[lag + 1]! && corr[lag]! > bestValue * 0.92) {
      best = lag;
      break;
    }
  }
  const [y0, y1, y2] = [corr[best - 1]!, corr[best]!, corr[best + 1]!];
  const shift = (y0 - y2) / (2 * (y0 - 2 * y1 + y2) || 1);
  return sr / (best + shift);
}

/** Share of signal energy above `cutoff` Hz: a simple measure of brightness or harshness. */
export function energyAbove(data: Float32Array, sr: number, cutoff: number): number {
  const high = Float32Array.from(data);
  Biquad.highpass(sr, cutoff, 0.7).run(high);
  Biquad.highpass(sr, cutoff, 0.7).run(high);
  let total = 0;
  let top = 0;
  for (let i = 0; i < data.length; i++) {
    total += data[i]! * data[i]!;
    top += high[i]! * high[i]!;
  }
  return top / Math.max(total, 1e-12);
}

export function isFinite32(data: Float32Array): boolean {
  for (let i = 0; i < data.length; i++) if (!Number.isFinite(data[i]!)) return false;
  return true;
}
