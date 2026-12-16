import { describe, expect, it } from "vitest";
import { midiToHz, peak, rms } from "./dsp.ts";
import { INSTRUMENTS, noteShape, renderCello, renderDrum, renderFlute, renderHarp, renderLute, renderOboe, renderReverbImpulse, renderStrings, sampleFor, type RenderedSample } from "./instruments.ts";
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
  it.each([["lute", renderLute], ["harp", renderHarp]] as const)("plucks the %s in tune, lets it ring and then fade", (_name, render) => {
    for (const midi of INSTRUMENTS.lute.roots) {
      const { data } = render(midi, SR, 1);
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

  it.each([["oboe", renderOboe, 350], ["cello", renderCello, 250]] as const)("sings the %s in tune without harshness, over a seamless loop", (name, render, warmth) => {
    for (const midi of INSTRUMENTS[name].roots) {
      const sr = INSTRUMENTS[name].sampleRate;
      const sample = render(midi, sr, 1);
      const { data } = sample;
      expect(isFinite32(data)).toBe(true);
      expect(cents(estimatePitch(data, sr, 1.3, 0.25, 60, 1500), midiToHz(midi))).toBeLessThan(15);
      expect(rms(data, 0, Math.round(0.01 * sr))).toBeLessThan(rms(data, Math.round(1.2 * sr), Math.round(1.6 * sr)) * 0.5);
      const { jump, typical } = seamJump(sample);
      expect(jump).toBeLessThanOrEqual(typical * 1.2);
      // A gentle top keeps room for the harbor master's voice.
      expect(energyAbove(data, sr, 4000)).toBeLessThan(0.02);
      expect(energyAbove(data, sr, warmth)).toBeGreaterThan(0.02);
    }
  });

  it("shapes notes: fresh ones speak from the start, slurred ones flow on, held ones swell and taper", () => {
    const fresh = noteShape({ instrument: "flute", duration: 2, velocity: 0.5, swell: 1 });
    const slurred = noteShape({ instrument: "flute", duration: 2, velocity: 0.5, swell: 1, slur: true });
    expect(fresh.offset).toBe(0);
    expect(slurred.offset).toBeGreaterThan(0.1);
    for (const { points, end } of [fresh, slurred]) {
      expect(points.every(([time], i) => i === 0 || time > points[i - 1]![0])).toBe(true);
      expect(points[0]).toEqual([0, 0]);
      expect(points.at(-1)).toEqual([end, 0]);
      const gains = points.map(([, gain]) => gain);
      expect(Math.max(...gains)).toBe(gains[2]);
      expect(gains[3]).toBeLessThan(gains[2]! * 0.8);
    }
    // Short notes stay level, and a plucked string stops when its sample has rung out.
    expect(noteShape({ instrument: "flute", duration: 0.3, velocity: 0.5, swell: 1 }).points[1]![1]).toBeCloseTo(0.5 ** 1.4);
    expect(noteShape({ instrument: "harp", duration: 9, velocity: 0.5, slur: true }, 3)).toMatchObject({ offset: 0, end: 3 });
  });

  it("keeps the whole orchestra small in memory", () => {
    let bytes = 0;
    for (const spec of Object.values(INSTRUMENTS)) {
      for (const root of spec.roots) bytes += spec.render(root, spec.sampleRate, 1).data.byteLength;
    }
    expect(bytes / 1e6).toBeLessThan(12);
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
      ["harp", 41, 81],
      ["lute", 41, 81],
      ["flute", 60, 84],
      ["oboe", 58, 82],
      ["strings", 48, 84],
      ["cello", 36, 71],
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
