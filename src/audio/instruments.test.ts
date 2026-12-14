import { describe, expect, it } from "vitest";
import { midiToHz, peak, rms } from "./dsp.ts";
import { INSTRUMENTS, renderDrum, renderFlute, renderLute, renderReverbImpulse, renderStrings, sampleFor, type RenderedSample } from "./instruments.ts";
import { energyAbove, estimatePitch, isFinite32 } from "./testing/signal.ts";

const SR = 32000;

function cents(measured: number, expected: number): number {
  return Math.abs(1200 * Math.log2(measured / expected));
}

/** The jump at the loop seam compared with the largest ordinary step inside the loop. */
function seamJump(s: RenderedSample): { jump: number; typical: number } {
  const start = Math.round(s.loopStart! * s.sampleRate);
  const end = Math.round(s.loopEnd! * s.sampleRate);
  let typical = 0;
  for (let i = start + 1; i < end; i++) typical = Math.max(typical, Math.abs(s.data[i]! - s.data[i - 1]!));
  return { jump: Math.abs(s.data[start]! - s.data[end - 1]!), typical };
}

describe("synthesized instruments render clean, in-tune acoustic tones", () => {
  it("plucks a lute course in tune that rings and then fades", () => {
    for (const midi of INSTRUMENTS.lute.roots) {
      const { data } = renderLute(midi, SR, 1);
      expect(isFinite32(data)).toBe(true);
      expect(peak(data)).toBeLessThanOrEqual(0.9 + 1e-6);
      expect(cents(estimatePitch(data, SR, 0.15, 0.2, 60, 1500), midiToHz(midi))).toBeLessThan(15);
      const body = rms(data, Math.round(0.05 * SR), Math.round(0.35 * SR));
      expect(rms(data, data.length - Math.round(0.3 * SR))).toBeLessThan(body * 0.15);
      expect(Math.abs(data[0]!)).toBeLessThan(0.01);
      expect(Math.abs(data[data.length - 1]!)).toBeLessThan(0.001);
      // Gut strings and a wooden body: warm, little energy in the top octaves.
      expect(energyAbove(data, SR, 5000)).toBeLessThan(0.03);
    }
  });

  it("gives the flute a soft breathy onset, a steady in-tune tone and a seamless sustain loop", () => {
    for (const midi of INSTRUMENTS.flute.roots) {
      const sr = INSTRUMENTS.flute.sampleRate;
      const sample = renderFlute(midi, sr, 1);
      const { data } = sample;
      expect(isFinite32(data)).toBe(true);
      expect(cents(estimatePitch(data, sr, 1.4, 0.2, 200, 2000), midiToHz(midi))).toBeLessThan(12);
      expect(rms(data, 0, Math.round(0.01 * sr))).toBeLessThan(rms(data, Math.round(0.5 * sr), Math.round(0.8 * sr)) * 0.6);
      const { jump, typical } = seamJump(sample);
      expect(jump).toBeLessThanOrEqual(typical * 1.2);
      expect(energyAbove(data, sr, 6000)).toBeLessThan(0.02);
    }
  });

  it("bows strings with a gradual attack, ensemble warmth and a seamless sustain loop", () => {
    for (const midi of INSTRUMENTS.strings.roots) {
      const sr = INSTRUMENTS.strings.sampleRate;
      const sample = renderStrings(midi, sr, 1);
      const { data } = sample;
      expect(isFinite32(data)).toBe(true);
      expect(cents(estimatePitch(data, sr, 1.3, 0.25, 70, 1500), midiToHz(midi))).toBeLessThan(15);
      const sustain = rms(data, Math.round(1.2 * sr), Math.round(1.6 * sr));
      expect(rms(data, 0, Math.round(0.06 * sr))).toBeLessThan(sustain * 0.2);
      const { jump, typical } = seamJump(sample);
      expect(jump).toBeLessThanOrEqual(typical * 1.2);
      expect(energyAbove(data, sr, 5000)).toBeLessThan(0.02);
    }
  });

  it("keeps the frame drum low and soft and lets it die away", () => {
    for (const tap of [false, true]) {
      const sr = INSTRUMENTS.drum.sampleRate;
      const { data } = renderDrum(tap, sr, 1);
      expect(isFinite32(data)).toBe(true);
      expect(energyAbove(data, sr, tap ? 3000 : 1000)).toBeLessThan(0.12);
      expect(rms(data, data.length - Math.round(0.05 * sr))).toBeLessThan(rms(data, 0, Math.round(0.1 * sr)) * 0.02);
    }
  });

  it("covers the arranged range with small resampling steps", () => {
    const ranges: Array<[keyof typeof INSTRUMENTS, number, number]> = [
      ["lute", 41, 81],
      ["flute", 60, 93],
      ["strings", 36, 86],
    ];
    for (const [instrument, low, high] of ranges) {
      for (let midi = low; midi <= high; midi++) {
        const { rate } = sampleFor(instrument, midi);
        expect(Math.abs(12 * Math.log2(rate))).toBeLessThanOrEqual(4);
      }
    }
  });

  it("builds a decorrelated stereo hall whose tail fades out", () => {
    const sr = 44100;
    const [left, right] = renderReverbImpulse(sr, 1.9, 7);
    expect(isFinite32(left) && isFinite32(right)).toBe(true);
    const head = rms(left, 0, Math.round(0.2 * sr));
    expect(rms(left, left.length - Math.round(0.2 * sr))).toBeLessThan(head * 0.05);
    let lr = 0;
    for (let i = 0; i < left.length; i++) lr += left[i]! * right[i]!;
    expect(Math.abs(lr) / (rms(left) * rms(right) * left.length)).toBeLessThan(0.3);
  });

  it("renders the same seed identically", () => {
    expect(renderLute(57, SR, 4).data).toEqual(renderLute(57, SR, 4).data);
    expect(renderLute(57, SR, 4).data).not.toEqual(renderLute(57, SR, 5).data);
  });
});
