import { existsSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INSTRUMENTS, noteShape, recordingFor, type InstrumentName } from "./instruments.ts";
import { MARK, RECORDINGS } from "./recordings.ts";
import { instrumentPath } from "./orchestra.ts";

const names = Object.keys(INSTRUMENTS) as InstrumentName[];

/** Length of a constant-rate-agnostic MP3 stream from its frame headers. */
function mp3Seconds(bytes: Uint8Array): number {
  const kbps = [[0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]];
  let at = 0, seconds = 0;
  if (String.fromCharCode(...bytes.subarray(0, 3)) === "ID3") at = 10 + ((bytes[6]! << 21) | (bytes[7]! << 14) | (bytes[8]! << 7) | bytes[9]!);
  while (at + 4 < bytes.length && bytes[at] === 0xff && (bytes[at + 1]! & 0xe0) === 0xe0) {
    const mpeg1 = (bytes[at + 1]! & 0x18) === 0x18;
    const rate = [44100, 48000, 32000][(bytes[at + 2]! >> 2) & 3]! / (mpeg1 ? 1 : 2);
    const samples = mpeg1 ? 1152 : 576;
    seconds += samples / rate;
    at += Math.floor((samples / 8) * kbps[mpeg1 ? 0 : 1]![bytes[at + 2]! >> 4]! * 1000 / rate) + ((bytes[at + 2]! >> 1) & 1);
  }
  return seconds;
}

describe("the recorded orchestra", () => {
  it("ships one small file per instrument that holds every note in its table", () => {
    let bytes = 0;
    for (const name of names) {
      const path = `public/${instrumentPath(name)}`;
      expect(existsSync(path), name).toBe(true);
      bytes += statSync(path).size;
      const last = RECORDINGS[name].reduce((a, b) => (a.at > b.at ? a : b));
      expect(mp3Seconds(readFileSync(path)), name).toBeGreaterThan(last.at + last.seconds);
    }
    expect(bytes / 1e6).toBeLessThan(4);
  });

  it("keeps notes apart, behind the opening click, with loops inside their own note", () => {
    for (const name of names) {
      const takes = [...RECORDINGS[name]].sort((a, b) => a.at - b.at);
      takes.forEach((take, i) => {
        expect(take.at, name).toBeGreaterThan(MARK + 0.1);
        const next = takes[i + 1];
        if (next) expect(next.at - take.at - take.seconds, name).toBeGreaterThan(0.1);
        if (!take.loop) return;
        expect(take.loop[0], name).toBeGreaterThan(take.at + 0.5);
        expect(take.loop[1] - take.loop[0], name).toBeGreaterThan(0.8);
        // Decoders may shift the sound by a few hundredths of a second.
        expect(take.loop[1], name).toBeLessThan(take.at + take.seconds - 0.04);
      });
    }
  });

  it("holds winds and bowed strings and lets everything else ring out", () => {
    for (const name of names) {
      const held = INSTRUMENTS[name].slurFrom !== undefined;
      for (const take of RECORDINGS[name]) expect(take.loop !== undefined, name).toBe(held);
    }
  });

  it("covers every playable note with a small change of speed", () => {
    for (const name of names) {
      const [low, high] = INSTRUMENTS[name].range;
      for (let midi = low; midi <= high; midi++) {
        const { rate } = recordingFor(name, midi);
        expect(Math.abs(12 * Math.log2(rate)), `${name} ${midi}`).toBeLessThanOrEqual(name === "horn" ? 7.1 : 4.2);
      }
    }
  });

  it("gives repeated drum strokes a different take", () => {
    expect(recordingFor("drum", 0, 0).take).not.toBe(recordingFor("drum", 0, 1).take);
    expect(recordingFor("drum", 0, 1).rate).toBe(1);
  });

  it("darkens soft notes", () => {
    const loud = noteShape({ instrument: "violins", duration: 1, velocity: 0.8 });
    const soft = noteShape({ instrument: "violins", duration: 1, velocity: 0.2 });
    expect(soft.tone).toBeLessThan(loud.tone * 0.5);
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
});
