/**
 * Original music for Hafenkrone: five hand-written folk themes in old modes, each
 * arranged into a full piece with an introduction, the theme, an ornamented variation,
 * a contrasting bridge, a fuller return, and a slowing coda that settles on a held
 * chord. A seed and an intensity choose the instruments, ornaments, accompaniment
 * figures and dynamics, so every playthrough of a theme is a little different.
 */

import { Rng, TAU } from "./dsp.ts";
import type { InstrumentName } from "./instruments.ts";

export interface NoteEvent {
  /** Seconds from the start of the piece. */
  time: number;
  /** Written length in seconds; the instrument's release follows it. */
  duration: number;
  midi: number;
  instrument: InstrumentName;
  /** Loudness from 0 to 1 before the music bus level. */
  velocity: number;
}

export type SectionName = "intro" | "theme" | "variation" | "bridge" | "return" | "coda";

export interface Section {
  name: SectionName;
  start: number;
  end: number;
}

export interface Piece {
  themeId: ThemeId;
  events: NoteEvent[];
  sections: Section[];
  /** Seconds until the last note and its reverb tail have faded. */
  duration: number;
}

export type ThemeId = "morgenhafen" | "marktgassen" | "abendsegel" | "leuchtfeuer" | "fischerweise";

/** A melody step: a scale degree (0 = tonic, 7 = octave, null = rest) and its length in beats. */
type Step = readonly [degree: number | null, beats: number];

export interface Theme {
  id: ThemeId;
  /** MIDI pitch of scale degree 0 in the melody register. */
  tonic: number;
  scale: readonly number[];
  beatsPerBar: number;
  beatSeconds: number;
  /** Antecedent and consequent phrases, four bars each. */
  a: readonly Step[];
  b: readonly Step[];
  /** Eight contrasting bars that lead back to the theme. */
  bridge: readonly Step[];
  /** Chord root degree for each bar of a + b, then for each bar of the bridge. */
  chordsA: readonly number[];
  chordsB: readonly number[];
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MIXOLYDIAN = [0, 2, 4, 5, 7, 9, 10];
const AEOLIAN = [0, 2, 3, 5, 7, 8, 10];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];

export const THEMES: Record<ThemeId, Theme> = {
  // Morning on the quay: a lyrical waltz in D major. The opening rise of a fourth
  // returns a step higher in the answer, so the tune is easy to remember.
  morgenhafen: {
    id: "morgenhafen",
    tonic: 62,
    scale: MAJOR,
    beatsPerBar: 3,
    beatSeconds: 60 / 78,
    a: [[4, 1], [7, 1.5], [6, 0.5], [5, 1.5], [4, 0.5], [2, 1], [3, 1], [5, 1], [4, 0.5], [3, 0.5], [1, 2], [null, 1]],
    b: [[4, 1], [7, 1.5], [6, 0.5], [5, 1], [8, 1.5], [7, 0.5], [6, 1], [5, 0.5], [4, 0.5], [1, 1], [0, 2], [null, 1]],
    bridge: [
      [7, 1.5], [5, 0.5], [4, 1], [6, 1.5], [4, 0.5], [3, 1], [5, 1.5], [3, 0.5], [4, 1], [2, 2], [null, 1],
      [2, 1], [5, 1], [7, 1], [8, 1.5], [7, 0.5], [5, 1], [6, 1.5], [5, 0.5], [4, 1], [1, 2], [null, 1],
    ],
    chordsA: [0, 5, 3, 4, 0, 3, 4, 0],
    chordsB: [5, 2, 3, 0, 5, 1, 4, 4],
  },
  // Market lanes: a lilting jig in G mixolydian, counted in eighths.
  marktgassen: {
    id: "marktgassen",
    tonic: 67,
    scale: MIXOLYDIAN,
    beatsPerBar: 6,
    beatSeconds: 0.25,
    a: [[4, 2], [4, 1], [5, 2], [4, 1], [3, 2], [2, 1], [1, 3], [2, 2], [3, 1], [4, 2], [5, 1], [4, 4], [null, 2]],
    b: [[4, 2], [4, 1], [5, 2], [6, 1], [7, 2], [6, 1], [5, 2], [4, 1], [3, 2], [1, 1], [2, 2], [1, 1], [0, 4], [null, 2]],
    bridge: [
      [6, 2], [5, 1], [4, 2], [5, 1], [6, 3], [4, 3], [5, 2], [4, 1], [3, 2], [2, 1], [1, 3], [4, 3],
      [6, 2], [7, 1], [8, 2], [7, 1], [6, 2], [5, 1], [4, 3], [3, 2], [2, 1], [1, 2], [2, 1], [4, 4], [null, 2],
    ],
    chordsA: [0, 3, 0, 4, 4, 0, 3, 0],
    chordsB: [6, 4, 3, 4, 6, 4, 3, 4],
  },
  // Evening sails: a slow song in A aeolian.
  abendsegel: {
    id: "abendsegel",
    tonic: 69,
    scale: AEOLIAN,
    beatsPerBar: 4,
    beatSeconds: 60 / 63,
    a: [[4, 2], [3, 1], [2, 1], [1, 1.5], [2, 0.5], [0, 2], [-1, 1], [0, 1], [2, 1], [4, 1], [3, 3], [null, 1]],
    b: [[4, 2], [5, 1], [4, 1], [7, 1.5], [6, 0.5], [5, 2], [4, 1], [3, 1], [2, 1], [1, 1], [0, 3], [null, 1]],
    bridge: [
      [2, 1], [4, 1], [7, 2], [6, 1], [5, 1], [4, 2], [5, 1], [4, 1], [3, 1], [2, 1], [1, 2], [4, 2],
      [2, 1], [4, 1], [7, 1.5], [8, 0.5], [9, 2], [7, 2], [6, 1], [5, 1], [4, 1], [3, 1], [4, 3], [null, 1],
    ],
    chordsA: [0, 6, 0, 3, 0, 5, 4, 0],
    chordsB: [2, 6, 3, 4, 0, 5, 6, 4],
  },
  // The lighthouse fire: a hopeful hymn-like air in F major.
  leuchtfeuer: {
    id: "leuchtfeuer",
    tonic: 65,
    scale: MAJOR,
    beatsPerBar: 4,
    beatSeconds: 60 / 76,
    a: [[0, 1], [2, 1], [4, 1.5], [5, 0.5], [4, 2], [2, 2], [3, 1], [2, 1], [1, 1], [2, 0.5], [3, 0.5], [1, 3], [null, 1]],
    b: [[0, 1], [2, 1], [4, 1.5], [5, 0.5], [7, 2], [6, 1], [5, 1], [4, 1], [5, 0.5], [4, 0.5], [2, 1], [1, 1], [0, 3], [null, 1]],
    bridge: [
      [5, 2], [4, 1], [5, 1], [6, 1], [7, 1], [5, 2], [4, 2], [3, 1], [2, 1], [1, 3], [null, 1],
      [5, 2], [4, 1], [5, 1], [7, 1.5], [8, 0.5], [9, 2], [8, 1], [7, 1], [6, 1], [5, 1], [4, 3], [null, 1],
    ],
    chordsA: [0, 2, 3, 4, 0, 5, 4, 0],
    chordsB: [5, 2, 0, 1, 5, 0, 1, 4],
  },
  // A fisher's tune: a plain-spoken song in E dorian.
  fischerweise: {
    id: "fischerweise",
    tonic: 64,
    scale: DORIAN,
    beatsPerBar: 4,
    beatSeconds: 60 / 70,
    a: [[0, 1], [2, 1], [3, 1], [4, 1], [5, 1.5], [4, 0.5], [3, 2], [2, 1], [3, 1], [4, 1], [2, 1], [1, 3], [null, 1]],
    b: [[0, 1], [2, 1], [3, 1], [4, 1], [7, 1.5], [6, 0.5], [5, 1], [4, 1], [3, 1], [2, 1], [1, 1], [-1, 1], [0, 3], [null, 1]],
    bridge: [
      [4, 1], [6, 1], [7, 2], [6, 1], [5, 1], [4, 2], [3, 1], [4, 1], [5, 1], [4, 1], [3, 3], [null, 1],
      [4, 1], [6, 1], [7, 1.5], [8, 0.5], [9, 2], [7, 2], [6, 1], [5, 1], [4, 1], [2, 1], [1, 3], [null, 1],
    ],
    chordsA: [0, 3, 0, 6, 0, 3, 6, 0],
    chordsB: [4, 6, 3, 1, 4, 0, 2, 4],
  },
};

export const THEME_IDS = Object.keys(THEMES) as ThemeId[];

/** How much each four-bar phrase broadens into its last bar, in beats per beat. */
const BREATH = 0.07;

export function degreeToMidi(theme: Theme, degree: number): number {
  const octave = Math.floor(degree / 7);
  const index = ((degree % 7) + 7) % 7;
  return theme.tonic + 12 * octave + theme.scale[index]!;
}

/** Splits a phrase into bars; every bar must add up to the theme's beats per bar. */
export function splitBars(steps: readonly Step[], beatsPerBar: number): Step[][] {
  const bars: Step[][] = [];
  let bar: Step[] = [];
  let beats = 0;
  for (const step of steps) {
    bar.push(step);
    beats += step[1];
    if (beats >= beatsPerBar - 1e-9) {
      bars.push(bar);
      bar = [];
      beats = 0;
    }
  }
  if (bar.length > 0) bars.push(bar);
  return bars;
}

/** Ornaments a phrase the way a folk player varies a repeat: passing notes, turns, dotted lilts. */
export function ornament(steps: readonly Step[], rng: Rng, amount: number): Step[] {
  const out: Step[] = [];
  // The final two steps form the cadence and stay as written.
  const protectedFrom = steps.length - 2;
  for (let i = 0; i < steps.length; i++) {
    const [degree, beats] = steps[i]!;
    const next = steps[i + 1];
    if (degree === null || i >= protectedFrom || !next) {
      out.push(steps[i]!);
      continue;
    }
    const [nextDegree, nextBeats] = next;
    if (nextDegree !== null && Math.abs(nextDegree - degree) === 2 && beats >= 1 && rng.chance(amount)) {
      out.push([degree, beats / 2], [(degree + nextDegree) / 2, beats / 2]);
    } else if (beats >= 2 && rng.chance(amount * 0.6)) {
      out.push([degree, beats - 0.5], [degree + 1, 0.25], [degree, 0.25]);
    } else if (beats === 1 && nextBeats === 1 && nextDegree !== null && i + 1 < protectedFrom && rng.chance(amount * 0.4)) {
      out.push([degree, 1.5], [nextDegree, 0.5]);
      i++;
    } else {
      out.push(steps[i]!);
    }
  }
  return out;
}

type Tone = "B" | "F" | "O" | "T" | "F2";
type Figure = ReadonlyArray<readonly [beat: number, tone: Tone, beats: number]>;
type Density = "sparse" | "simple" | "flow";

/**
 * Broken-chord figures per metre and density. Each density has two shapes that the
 * arranger alternates within a phrase; the notes ring on like a real lute's strings.
 */
const FIGURES: Record<number, Record<Density, readonly Figure[]>> = {
  3: {
    sparse: [
      [[0, "B", 3], [1, "F", 2]],
      [[0, "B", 3], [1.5, "O", 1.5]],
    ],
    simple: [
      [[0, "B", 3], [1, "F", 2], [2, "T", 1]],
      [[0, "B", 3], [1, "O", 1], [1, "T", 1], [2, "F2", 1]],
    ],
    flow: [
      [[0, "B", 3], [0.5, "F", 2.5], [1, "O", 2], [1.5, "T", 1], [2, "F2", 1], [2.5, "T", 0.5]],
      [[0, "B", 3], [1, "F", 2], [1.5, "T", 1.5], [2, "O", 1], [2.5, "F2", 0.5]],
    ],
  },
  4: {
    sparse: [
      [[0, "B", 4], [2, "F", 2]],
      [[0, "B", 4], [1.5, "F", 2.5], [3, "O", 1]],
    ],
    simple: [
      [[0, "B", 4], [1, "F", 3], [2, "O", 2], [3, "T", 1]],
      [[0, "B", 4], [1, "T", 1], [1, "F2", 1], [2, "F", 2], [3, "O", 1]],
    ],
    flow: [
      [[0, "B", 4], [0.5, "F", 1.5], [1, "O", 1], [1.5, "T", 1.5], [2.5, "F2", 1], [3, "O", 1], [3.5, "F", 0.5]],
      [[0, "B", 4], [0.5, "F", 3.5], [1, "O", 3], [1.5, "T", 1], [2, "F2", 2], [3, "T", 1]],
    ],
  },
  6: {
    sparse: [
      [[0, "B", 6], [3, "F", 3]],
      [[0, "B", 6], [2, "O", 1], [3, "F", 3]],
    ],
    simple: [
      [[0, "B", 3], [2, "T", 1], [2, "F2", 1], [3, "F", 3], [5, "T", 1], [5, "F2", 1]],
      [[0, "B", 3], [1, "F", 2], [2, "T", 1], [3, "O", 3], [4, "F2", 1], [5, "T", 1]],
    ],
    flow: [
      [[0, "B", 3], [1, "O", 1], [2, "T", 1], [3, "F", 3], [4, "O", 1], [5, "T", 1]],
      [[0, "B", 3], [1, "F", 2], [2, "O", 1], [3, "F2", 3], [4, "T", 1], [5, "O", 1]],
    ],
  },
};

/** Accompaniment loudness by position in the bar: a strong downbeat, lighter offbeats. */
function metricWeight(offset: number, bpb: number): number {
  if (offset === 0) return 0.54;
  if (offset % 1 !== 0) return 0.31;
  return offset === bpb / 2 ? 0.44 : 0.38;
}

const DRUMS: Record<number, ReadonlyArray<ReadonlyArray<readonly [beat: number, kind: "drum" | "tap", level: number]>>> = {
  3: [
    [[0, "drum", 0.9], [2, "tap", 0.5]],
    [[0, "drum", 0.9], [1.5, "tap", 0.32], [2, "tap", 0.5]],
  ],
  4: [
    [[0, "drum", 0.9], [2, "tap", 0.55], [3.5, "tap", 0.3]],
    [[0, "drum", 0.9], [1.5, "drum", 0.45], [2, "tap", 0.55], [3, "tap", 0.35]],
  ],
  6: [
    [[0, "drum", 0.9], [3, "tap", 0.55], [5, "tap", 0.3]],
    [[0, "drum", 0.9], [2, "tap", 0.3], [3, "drum", 0.5], [5, "tap", 0.35]],
  ],
};

/** Places a pitch class at or above `low`. */
function placeAbove(pitchClass: number, low: number): number {
  return low + ((((pitchClass - low) % 12) + 12) % 12);
}

interface Voicing {
  bass: number;
  tones: Record<Tone, number>;
  pad: number[];
}

/** Converts a melody section in beats into timed events with a tempo map and dynamics. */
class Arranger {
  public readonly events: NoteEvent[] = [];
  public readonly sections: Section[] = [];
  private time = 0;
  private pad: number[] = [];

  constructor(
    private readonly theme: Theme,
    private readonly rng: Rng,
    private readonly intensity: number,
  ) {}

  public get now(): number {
    return this.time;
  }

  public chord(rootDegree: number): Voicing {
    const t = this.theme;
    const pc = (degree: number) => degreeToMidi(t, degree) % 12;
    const [root, third, fifth] = [pc(rootDegree), pc(rootDegree + 2), pc(rootDegree + 4)];
    const bass = placeAbove(root, 41);
    const tones: Record<Tone, number> = {
      B: bass,
      F: placeAbove(fifth, bass + 1),
      O: bass + 12,
      T: placeAbove(third, bass + 13),
      F2: placeAbove(fifth, bass + 13),
    };
    // Choose the string voicing that moves least from the previous chord.
    let best: number[] = [];
    let bestCost = Infinity;
    for (let low = 52; low <= 63; low++) {
      const voicing = [root, third, fifth].map((p) => placeAbove(p, low)).sort((x, y) => x - y);
      const cost = this.pad.length === 0 ? Math.abs(voicing[0]! - 57) : voicing.reduce((sum, n, i) => sum + Math.abs(n - this.pad[i]!), 0);
      if (cost < bestCost) {
        bestCost = cost;
        best = voicing;
      }
    }
    return { bass, tones, pad: best };
  }

  /**
   * Adds one section. `melody` steps fill `chords.length` bars; `dyn` maps the section
   * position (0 to 1) to loudness; `ritard` slows the last bars by up to that factor.
   */
  public section(
    name: SectionName,
    opts: {
      melody: readonly Step[] | null;
      chords: readonly number[];
      lead: InstrumentName;
      /** Strings double long melody notes an octave below, for a warm tutti. */
      doubling?: boolean;
      density: Density;
      pad: boolean;
      cello: boolean;
      drums: boolean;
      descant: boolean;
      dyn: (pos: number) => number;
      ritard?: number;
    },
  ): void {
    const t = this.theme;
    const bpb = t.beatsPerBar;
    const totalBeats = opts.chords.length * bpb;
    const ritard = opts.ritard ?? 0;
    const start = this.time;
    // Each complete four-bar phrase broadens smoothly into its last bar and recovers
    // at the barline, the way players breathe at a cadence.
    const phraseBeats = 4 * bpb;
    const breath = (beat: number) => {
      let extra = 0;
      for (let end = phraseBeats; end <= totalBeats; end += phraseBeats) {
        const x = Math.min(1, Math.max(0, (beat - end + bpb) / bpb));
        extra += BREATH * bpb * (x - Math.sin(TAU * x) / TAU);
      }
      return extra;
    };
    // Ritardando: beat length grows linearly from 1 to 1 + ritard across the section.
    const at = (beat: number) => start + t.beatSeconds * (beat + (ritard * beat * beat) / (2 * totalBeats) + breath(beat));
    const scale = 0.78 + 0.22 * this.intensity;
    const dynAt = (beat: number) => opts.dyn(beat / totalBeats) * scale;
    const human = (beat: number) => Math.max(start, at(beat) + this.rng.range(-0.009, 0.009));

    if (opts.melody) {
      const degrees = opts.melody.flatMap(([d]) => (d === null ? [] : [d]));
      const lowest = Math.min(...degrees);
      const span = Math.max(1, Math.max(...degrees) - lowest);
      let beat = 0;
      for (const [degree, beats] of opts.melody) {
        if (degree !== null) {
          const midi = degreeToMidi(t, degree);
          const phrasePos = (beat % phraseBeats) / phraseBeats;
          // Phrase arch, downbeat stress, a lift for high notes and lighter passing notes.
          const shape =
            0.86 +
            0.14 * Math.sin(Math.PI * phrasePos) +
            (beat % bpb === 0 ? 0.04 : 0) +
            0.12 * ((degree - lowest) / span - 0.5) -
            (beats < 1 ? 0.05 : 0);
          const time = human(beat);
          const length = at(beat + beats) - at(beat);
          const legato = opts.lead === "lute" ? 1.15 : beats < 1 ? 0.88 : 0.96;
          this.note(time, length * legato, midi, opts.lead, 0.78 * shape * dynAt(beat));
          if (opts.descant && beats >= 1) {
            // A soft lute line a third below, in the theme's home register.
            this.note(time + 0.02, length, degreeToMidi(t, degree - 2), "lute", 0.3 * dynAt(beat));
          }
          if (opts.doubling && beats >= 1) this.note(time + 0.03, length, midi - 12, "strings", 0.34 * shape * dynAt(beat));
        }
        beat += beats;
      }
    }

    const shapes = FIGURES[bpb]!;
    const variant = this.rng.chance(0.5) ? 1 : 0;
    const drumBars = DRUMS[bpb]!;
    for (let bar = 0; bar < opts.chords.length; bar++) {
      const root = opts.chords[bar]!;
      const next = opts.chords[bar + 1];
      const voicing = this.chord(root);
      const barBeat = bar * bpb;
      // Alternate two shapes within a phrase and thin out at the cadence so the melody can breathe.
      const cadence = bar % 4 === 3 && opts.density !== "sparse";
      const figure = cadence ? shapes.sparse[bar % 8 === 7 ? 0 : 1]! : shapes[opts.density][(variant + (bar % 4 >= 2 ? 1 : 0)) % 2]!;
      // The bass walks by step into a new chord on the bar's last beat.
      const walk = next !== undefined && next !== root && (opts.density !== "sparse" || cadence || bar % 2 === 1);
      const walkAt = bpb - 1;
      for (const [offset, tone, beats] of figure) {
        const beat = barBeat + offset;
        const low = tone === "B" || tone === "F";
        const held = walk && low && offset < walkAt ? Math.min(beats, walkAt - offset) : beats;
        this.note(human(beat), at(beat + held) - at(beat), voicing.tones[tone], "lute", metricWeight(offset, bpb) * dynAt(beat));
      }
      if (walk) {
        const beat = barBeat + walkAt;
        this.note(human(beat), at(beat + 1) - at(beat), this.approach(next, voicing.bass), "lute", 0.4 * dynAt(beat));
      }

      const sameAsPrev = bar > 0 && opts.chords[bar - 1] === root;
      if ((opts.pad || opts.cello) && !sameAsPrev) {
        let bars = 1;
        while (bar + bars < opts.chords.length && opts.chords[bar + bars] === root) bars++;
        const length = at(barBeat + bars * bpb) - at(barBeat) + 0.12;
        if (opts.pad) {
          for (const midi of voicing.pad) this.note(at(barBeat), length, midi, "strings", 0.3 * dynAt(barBeat));
          this.pad = voicing.pad;
        }
        if (opts.cello) this.note(at(barBeat), length, placeAbove(voicing.bass % 12, 36), "strings", 0.34 * dynAt(barBeat));
      }

      if (opts.drums && !(bar === opts.chords.length - 1 && name === "return")) {
        const pattern = drumBars[bar % 4 === 3 ? 1 : 0]!;
        for (const [offset, kind, level] of pattern) {
          const beat = barBeat + offset;
          this.note(human(beat), 0.3, 0, kind, level * 0.5 * dynAt(beat));
        }
      }
    }

    this.time = at(totalBeats);
    this.sections.push({ name, start, end: this.time });
  }

  /** A scale step next to the coming chord's bass, approached from the side the bass is on. */
  private approach(nextRoot: number, from: number): number {
    const target = this.chord(nextRoot).bass;
    const below = placeAbove(degreeToMidi(this.theme, nextRoot - 1) % 12, target - 3);
    const above = placeAbove(degreeToMidi(this.theme, nextRoot + 1) % 12, target + 1);
    return below >= 41 && (from <= target || above > 52) ? below : above;
  }

  /** The closing chord: a slow lute roll under held strings and, sometimes, the flute's tonic. */
  public finalChord(withFlute: boolean): void {
    const voicing = this.chord(0);
    const start = this.time;
    const level = 0.3 * (0.78 + 0.22 * this.intensity);
    const roll: Tone[] = ["B", "F", "O", "T", "F2"];
    roll.forEach((tone, i) => this.note(start + i * 0.075, 4, voicing.tones[tone], "lute", level * (1 - i * 0.06)));
    for (const midi of voicing.pad) this.note(start + 0.05, 4.6, midi, "strings", level * 0.6);
    this.note(start + 0.05, 4.6, placeAbove(voicing.bass % 12, 36), "strings", level * 0.6);
    if (withFlute) this.note(start + 0.3, 3.6, degreeToMidi(this.theme, 0), "flute", level * 0.9);
    this.time = start + 4.6;
    const last = this.sections[this.sections.length - 1];
    if (last?.name === "coda") last.end = this.time;
    else this.sections.push({ name: "coda", start, end: this.time });
  }

  private note(time: number, duration: number, midi: number, instrument: InstrumentName, velocity: number): void {
    const v = Math.min(1, Math.max(0.02, velocity * this.rng.range(0.94, 1.04)));
    this.events.push({ time: Math.max(0, time), duration: Math.max(0.05, duration), midi, instrument, velocity: v });
  }
}

/**
 * Composes one full piece for a theme. `intensity` (0 to 1) reflects how lively the
 * island is: higher values bring fuller accompaniment, drums, and a louder arc.
 */
export function composePiece(themeId: ThemeId, seed: number, intensity = 0.5): Piece {
  const theme = THEMES[themeId];
  const rng = new Rng(seed);
  const level = Math.min(1, Math.max(0, intensity));
  const arranger = new Arranger(theme, rng, level);
  const bpb = theme.beatsPerBar;
  const themeSteps = [...theme.a, ...theme.b];
  const slow = theme.beatSeconds * bpb > 3;

  // Introduce the harbor waltz on flute over plucked strings, even in a tiny settlement.
  const harborWaltz = themeId === "morgenhafen";
  const firstLead: InstrumentName = harborWaltz || rng.chance(0.62) ? "flute" : "lute";
  const secondLead: InstrumentName = firstLead === "flute" ? "lute" : "flute";
  const bridgeLead: InstrumentName = slow && rng.chance(0.5) ? "strings" : "flute";
  const withVariation = level > 0.3 || rng.chance(0.5);
  const drums = level > 0.25 || rng.chance(0.3);
  const ramp = (from: number, to: number) => (pos: number) => from + (to - from) * pos;

  arranger.section("intro", {
    melody: null,
    chords: [theme.chordsA[0]!, theme.chordsA[0]!],
    lead: "lute",
    density: "sparse",
    pad: harborWaltz || level > 0.4,
    cello: false,
    drums: false,
    descant: false,
    dyn: ramp(0.32, 0.45),
  });
  arranger.section("theme", {
    melody: themeSteps,
    chords: theme.chordsA,
    lead: firstLead,
    // A plucked melody gets room: only bass and an open fifth beneath it.
    density: firstLead === "lute" ? "sparse" : "simple",
    pad: false,
    cello: harborWaltz || level > 0.6,
    drums: false,
    descant: false,
    dyn: ramp(0.5, 0.56),
  });
  if (withVariation) {
    arranger.section("variation", {
      melody: ornament(themeSteps, rng, 0.45),
      chords: theme.chordsA,
      lead: secondLead,
      density: secondLead === "lute" ? "sparse" : "flow",
      pad: true,
      cello: false,
      drums: false,
      descant: false,
      dyn: ramp(0.56, 0.64),
    });
  }
  arranger.section("bridge", {
    melody: ornament(theme.bridge, rng, 0.2),
    chords: theme.chordsB,
    lead: bridgeLead,
    density: bridgeLead === "strings" ? "flow" : "simple",
    pad: bridgeLead !== "strings",
    cello: level > 0.35,
    drums,
    descant: false,
    dyn: ramp(0.6, 0.82),
  });
  // A lively island hears the strings sing the tune with the flute; otherwise a lute descant answers it.
  const tutti = level > 0.5 && rng.chance(0.6);
  arranger.section("return", {
    melody: ornament(themeSteps, rng, 0.35),
    chords: theme.chordsA,
    lead: "flute",
    doubling: tutti,
    density: "flow",
    pad: true,
    cello: level > 0.35,
    drums,
    descant: level > 0.45 && !tutti,
    // Full for the first half, then a long diminuendo into the coda.
    dyn: (pos) => (pos < 0.5 ? 0.82 : 0.82 - (pos - 0.5) * 0.7),
  });

  const lastBars = splitBars(theme.b, bpb).slice(-2).flat();
  arranger.section("coda", {
    melody: lastBars,
    chords: theme.chordsA.slice(-2),
    lead: "lute",
    density: "sparse",
    pad: false,
    cello: false,
    drums: false,
    descant: false,
    dyn: ramp(0.42, 0.32),
    ritard: 0.6,
  });
  arranger.finalChord(rng.chance(0.6));

  const events = arranger.events.sort((x, y) => x.time - y.time);
  return { themeId, events, sections: arranger.sections, duration: arranger.now + 3 };
}

/** Picks the next theme at random, never repeating the one just played. */
export function nextTheme(previous: ThemeId | null, rng: Rng): ThemeId {
  const options = THEME_IDS.filter((id) => id !== previous);
  return rng.pick(options);
}
