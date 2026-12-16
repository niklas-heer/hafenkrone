import { describe, expect, it } from "vitest";
import { Rng, peak, rms } from "./dsp.ts";
import { INSTRUMENTS, INSTRUMENT_MIX, noteShape, sampleFor, type RenderedSample } from "./instruments.ts";
import { THEMES, THEME_IDS, composePiece, degreeToMidi, nextTheme, splitBars, type NoteEvent, type Piece } from "./music.ts";
import { MUSIC_LEVEL } from "./sound.ts";
import { isFinite32 } from "./testing/signal.ts";

const RANGES: Record<string, [number, number]> = {
  harp: [41, 81],
  lute: [41, 81],
  // The woodwinds stay out of their piercing top octaves.
  flute: [60, 84],
  oboe: [58, 82],
  strings: [48, 84],
  // The cello sings in its tenor range and never reaches for the thumb positions.
  cello: [36, 71],
};

function sectionEvents(piece: Piece, name: string, from = 0, to = 1): NoteEvent[] {
  const section = piece.sections.find((s) => s.name === name)!;
  const a = section.start + (section.end - section.start) * from;
  const b = section.start + (section.end - section.start) * to;
  return piece.events.filter((e) => e.time >= a && e.time < b);
}

function mean(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / Math.max(1, values.length);
}

describe("original themes are well-formed folk tunes", () => {
  it("fills every bar exactly and pairs each bar with a chord", () => {
    for (const theme of Object.values(THEMES)) {
      for (const [phrase, bars] of [
        [theme.a, 4],
        [theme.b, 4],
        [theme.bridge, 8],
      ] as const) {
        const split = splitBars(phrase, theme.beatsPerBar);
        expect(split.length, `${theme.id}`).toBe(bars);
        for (const bar of split) expect(bar.reduce((sum, [, beats]) => sum + beats, 0), `${theme.id}`).toBeCloseTo(theme.beatsPerBar);
      }
      expect(theme.chordsA.length).toBe(8);
      expect(theme.chordsB.length).toBe(8);
    }
  });

  it("lets every phrase breathe with a rest and ends the theme on the tonic", () => {
    for (const theme of Object.values(THEMES)) {
      expect(theme.a[theme.a.length - 1]![0], theme.id).toBeNull();
      expect(theme.b[theme.b.length - 1]![0], theme.id).toBeNull();
      expect(theme.bridge.some(([d]) => d === null), theme.id).toBe(true);
      const lastNote = [...theme.b].reverse().find(([d]) => d !== null)!;
      expect(lastNote[0]! % 7, theme.id).toBe(0);
    }
  });

  it("pairs each theme with a cello line that fills its eight bars and never clashes on a held note", () => {
    for (const theme of Object.values(THEMES)) {
      const bars = splitBars(theme.counter, theme.beatsPerBar);
      expect(bars.length, theme.id).toBe(8);
      for (const bar of bars) expect(bar.reduce((sum, [, beats]) => sum + beats, 0), theme.id).toBeCloseTo(theme.beatsPerBar);

      const timed = (steps: typeof theme.counter) => {
        let at = 0;
        return steps.map(([degree, beats]) => ({ degree, from: at, to: (at += beats) }));
      };
      for (const tune of timed([...theme.a, ...theme.b])) {
        for (const low of timed(theme.counter)) {
          if (tune.degree === null || low.degree === null) continue;
          const interval = degreeToMidi(theme, tune.degree) - degreeToMidi(theme, low.degree);
          const seconds = (Math.min(tune.to, low.to) - Math.max(tune.from, low.from)) * theme.beatSeconds;
          if (seconds <= 0) continue;
          expect(interval, `${theme.id} crosses its tune at beat ${tune.from}`).toBeGreaterThan(0);
          if (seconds >= 0.6) expect([1, 6, 11], `${theme.id} at beat ${tune.from}`).not.toContain(interval % 12);
        }
      }
    }
  });

  it("gives each theme its own key, mode or metre", () => {
    const signatures = new Set(Object.values(THEMES).map((t) => `${t.tonic % 12}/${t.scale.join(",")}/${t.beatsPerBar}`));
    expect(signatures.size).toBe(THEME_IDS.length);
    const melodies = new Set(Object.values(THEMES).map((t) => t.a.map(([d, b]) => `${d}:${b}`).join(" ")));
    expect(melodies.size).toBe(THEME_IDS.length);
  });
});

describe("composed pieces are arranged with form, variation and dynamics", () => {
  it("follows intro, theme, variation, bridge, return and coda without gaps", () => {
    for (const id of THEME_IDS) {
      const piece = composePiece(id, 11, 0.7);
      expect(piece.sections.map((s) => s.name)).toEqual(["intro", "theme", "variation", "bridge", "return", "coda"]);
      piece.sections.forEach((s, i) => {
        expect(s.end).toBeGreaterThan(s.start);
        if (i > 0) expect(s.start).toBeCloseTo(piece.sections[i - 1]!.end);
      });
      expect(piece.duration).toBeGreaterThan(60);
      expect(piece.duration).toBeLessThan(240);
    }
  });

  it("stays in the theme's mode and in each instrument's comfortable range", () => {
    for (const id of THEME_IDS) {
      const theme = THEMES[id];
      const modePitches = new Set(theme.scale.map((step) => (theme.tonic + step) % 12));
      for (const seed of [1, 2, 3]) {
        for (const e of composePiece(id, seed, seed / 3).events) {
          if (e.instrument === "drum" || e.instrument === "tap") continue;
          expect(modePitches.has(e.midi % 12), `${id} ${e.instrument} ${e.midi}`).toBe(true);
          const [low, high] = RANGES[e.instrument]!;
          expect(e.midi, `${id} ${e.instrument}`).toBeGreaterThanOrEqual(low);
          expect(e.midi, `${id} ${e.instrument}`).toBeLessThanOrEqual(high);
          expect(e.velocity).toBeGreaterThan(0);
          expect(e.velocity).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("opens a new town with strings, then introduces the waltz on flute over a moving bass", () => {
    const dawn = composePiece("morgenhafen", 3, 0);
    expect(sectionEvents(dawn, "intro").some(e => e.instrument === "strings")).toBe(true);
    const theme = sectionEvents(dawn, "theme");
    expect(theme.some(e => e.instrument === "flute")).toBe(true);
    expect(new Set(theme.filter(e => e.instrument === "cello").map(e => e.midi)).size).toBeGreaterThan(2);
  });

  it("lets each melody breathe: phrases start afresh, slur within, and end in a shared silence", () => {
    for (const id of THEME_IDS) {
      const piece = composePiece(id, 12, 0.6);
      const flute = sectionEvents(piece, "return").filter((e) => e.instrument === "flute");
      const slurred = flute.filter((e) => e.slur).length;
      expect(slurred, id).toBeGreaterThan(flute.length / 2);
      expect(flute.length - slurred, id).toBeGreaterThanOrEqual(2);
      expect(flute.some((e) => (e.swell ?? 0) > 0), id).toBe(true);
      // Nothing new sounds for at least a second before the bridge and before the return.
      for (const name of ["bridge", "return"]) {
        const start = piece.sections.find((s) => s.name === name)!.start;
        const last = Math.max(...piece.events.filter((e) => e.time < start - 0.02).map((e) => e.time));
        expect(start - last, `${id} before ${name}`).toBeGreaterThan(1);
      }
    }
  });

  it("answers the returning tune with the cello and varies the players between visits", () => {
    for (const id of THEME_IDS) {
      const cello = sectionEvents(composePiece(id, 4, 0.6), "return").filter((e) => e.instrument === "cello");
      expect(cello.length, id).toBe(THEMES[id].counter.length);
      const casts = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => [...new Set(composePiece(id, seed, 0.6).events.map((e) => e.instrument))].sort().join()));
      const textures = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => sectionEvents(composePiece(id, seed, 0.6), "variation").map((e) => e.instrument).join()));
      expect(casts.size + textures.size, id).toBeGreaterThan(4);
    }
  });

  it("stays light enough for a tablet: few voices at once, even in the fullest town", () => {
    for (const id of THEME_IDS) {
      for (const seed of [1, 2, 3, 4]) {
        const edges = composePiece(id, seed, 1).events.flatMap((e) => [[e.time, 1], [e.time + noteShape(e, 4.5).end, -1]] as const);
        edges.sort((x, y) => x[0] - y[0]);
        let voices = 0;
        let most = 0;
        for (const [, change] of edges) most = Math.max(most, (voices += change));
        expect(most, `${id} ${seed}`).toBeLessThanOrEqual(26);
      }
    }
  });

  it("is reproducible per seed and varies between seeds", () => {
    const a = composePiece("abendsegel", 5, 0.5);
    expect(composePiece("abendsegel", 5, 0.5)).toEqual(a);
    const variants = new Set([1, 2, 3, 4, 5, 6].map((seed) => JSON.stringify(composePiece("abendsegel", seed, 0.5).events.map((e) => [e.midi, e.instrument]))));
    expect(variants.size).toBe(6);
  });

  it("ornaments the variation so it differs from the plain statement of the theme", () => {
    for (const id of THEME_IDS) {
      const piece = composePiece(id, 21, 0.6);
      const theme = sectionEvents(piece, "theme");
      const variation = sectionEvents(piece, "variation");
      const leadOf = (events: NoteEvent[]) => events.filter((e) => e.midi >= degreeToMidi(THEMES[id], -2) && e.instrument !== "strings").length;
      expect(leadOf(variation)).not.toBe(leadOf(theme));
    }
  });

  it("swells into the return and falls away in the coda", () => {
    for (const id of THEME_IDS) {
      const piece = composePiece(id, 8, 0.6);
      const intro = mean(sectionEvents(piece, "intro").map((e) => e.velocity));
      const climax = mean(sectionEvents(piece, "return", 0, 0.5).map((e) => e.velocity));
      const coda = mean(sectionEvents(piece, "coda").map((e) => e.velocity));
      expect(climax, id).toBeGreaterThan(intro * 1.4);
      expect(coda, id).toBeLessThan(climax * 0.75);
    }
  });

  it("slows down at the end instead of stopping abruptly", () => {
    const piece = composePiece("leuchtfeuer", 3, 0.5);
    const coda = piece.sections.find((s) => s.name === "coda")!;
    const bars = coda.end - coda.start - 4.6;
    const theme = THEMES.leuchtfeuer;
    expect(bars).toBeGreaterThan(2 * theme.beatsPerBar * theme.beatSeconds * 1.2);
  });

  it("brings drums and fuller textures as the island grows livelier", () => {
    let quiet = 0;
    let lively = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const calm = composePiece("marktgassen", seed, 0);
      const busy = composePiece("marktgassen", seed, 1);
      quiet += calm.events.length;
      lively += busy.events.length;
      expect(busy.events.some((e) => e.instrument === "drum")).toBe(true);
    }
    expect(lively).toBeGreaterThan(quiet * 1.1);
  });

  it("plays for a long session without repeating a theme back to back", () => {
    const rng = new Rng(99);
    let previous: (typeof THEME_IDS)[number] | null = null;
    const seen = new Set<string>();
    const pieces = new Set<string>();
    let seconds = 0;
    for (let i = 0; i < 24; i++) {
      const id = nextTheme(previous, rng);
      expect(id).not.toBe(previous);
      const piece = composePiece(id, i + 1, (i % 5) / 4);
      seen.add(id);
      pieces.add(JSON.stringify(piece.events));
      seconds += piece.duration;
      previous = id;
    }
    expect(seen.size).toBe(THEME_IDS.length);
    expect(pieces.size).toBe(24);
    expect(seconds / 60).toBeGreaterThan(40);
  });
});

/** Mixes a piece offline the way the player does: resampled roots, loops and each note's shape. */
function renderPiece(piece: Piece, sr: number): Float32Array {
  const out = new Float32Array(Math.ceil(piece.duration * sr));
  const cache = new Map<string, RenderedSample>();
  for (const e of piece.events) {
    const spec = INSTRUMENTS[e.instrument];
    const { root, rate } = sampleFor(e.instrument, e.midi);
    const key = `${e.instrument}:${root}`;
    let sample = cache.get(key);
    if (!sample) cache.set(key, (sample = spec.render(root, spec.sampleRate, 1)));
    const step = (rate * sample.sampleRate) / sr;
    const loopStart = sample.loopStart !== undefined ? sample.loopStart * sample.sampleRate : -1;
    const loopLen = sample.loopEnd !== undefined ? sample.loopEnd * sample.sampleRate - loopStart : 0;
    const level = INSTRUMENT_MIX[e.instrument].level * MUSIC_LEVEL;
    const { offset, points, end } = noteShape(e, loopLen > 0 ? Infinity : sample.data.length / sample.sampleRate / rate);
    const start = Math.round(e.time * sr);
    let pos = offset * sample.sampleRate;
    let corner = 0;
    for (let i = 0; start + i < out.length; i++) {
      const t = i / sr;
      if (t >= end) break;
      if (loopLen > 0 && pos >= loopStart + loopLen) pos -= loopLen;
      const index = Math.floor(pos);
      if (index + 1 >= sample.data.length) break;
      const frac = pos - index;
      const value = sample.data[index]! * (1 - frac) + sample.data[index + 1]! * frac;
      while (corner + 1 < points.length && t >= points[corner + 1]![0]) corner++;
      const [fromTime, from] = points[corner]!;
      const [toTime, to] = points[corner + 1] ?? [Infinity, from];
      out[start + i]! += value * level * (from + ((to - from) * (t - fromTime)) / (toTime - fromTime));
      pos += step;
    }
  }
  return out;
}

describe("a rendered piece sounds balanced", () => {
  it("mixes without clipping, carries its dynamic arc, and fades to silence", () => {
    const sr = 16000;
    const piece = composePiece("morgenhafen", 4, 0.7);
    const audio = renderPiece(piece, sr);
    expect(isFinite32(audio)).toBe(true);
    expect(peak(audio)).toBeLessThan(0.95);

    const window = (name: string, from: number, to: number) => {
      const s = piece.sections.find((x) => x.name === name)!;
      const span = s.end - s.start;
      return rms(audio, Math.round((s.start + span * from) * sr), Math.round((s.start + span * to) * sr));
    };
    const intro = window("intro", 0, 1);
    const climax = window("return", 0, 0.5);
    expect(intro).toBeGreaterThan(0.005);
    expect(climax).toBeGreaterThan(intro * 1.6);
    expect(rms(audio, audio.length - Math.round(0.5 * sr))).toBeLessThan(climax * 0.02);
  });
});
