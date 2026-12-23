/**
 * Original music for Hafenkrone: eight hand-written songs in old modes for a small harbour
 * orchestra. Each has a melody, a contrasting bridge and a written countermelody, arranged
 * into a piece with an introduction, the theme for one player, a second verse in another
 * voice, the bridge, a full return where the cello answers the tune, and a slowing coda
 * that settles on a held chord. Short silences separate the verses. A seed and an
 * intensity choose the players, ornaments, accompaniment figures and dynamics, so every
 * playthrough of a theme is a little different. The hour and the season choose the song.
 */

import { Rng, TAU } from "./dsp.ts";
import { INSTRUMENTS, type InstrumentName, type Phrasing } from "./instruments.ts";

export interface NoteEvent extends Phrasing {
  /** Seconds from the start of the piece. */
  time: number;
  /** Written length in seconds; the instrument's release follows it. */
  duration: number;
  midi: number;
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

export type ThemeId =
  | "morgenhafen" | "marktgassen" | "abendsegel" | "leuchtfeuer" | "fischerweise"
  | "hafenfest" | "winterlicht" | "nachtwache";

/** The part of the day, or the season, a song belongs to. */
export type Mood = "dawn" | "day" | "dusk" | "night" | "winter";

/** A melody step: a scale degree (0 = tonic, 7 = octave, null = rest) and its length in beats. */
type Step = readonly [degree: number | null, beats: number];

/** A triad by its root degree, optionally over another bass degree for a singing bass line. */
type Chord = number | readonly [root: number, bass: number];

/** Instruments that can play the accompaniment figures; the rest sustain. */
type Plucked = "harp" | "lute";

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
  /** Eight bars for the cello that move while the melody rests, sung under its return. */
  counter: readonly Step[];
  /** One chord for each bar of the introduction, of a + b, and of the bridge. */
  chordsIntro: readonly Chord[];
  chordsA: readonly Chord[];
  chordsB: readonly Chord[];
  /** When the island plays this song. */
  moods: readonly Mood[];
  /** The players this song suits. The first verse, second verse, bridge and return each pick one. */
  pluck: readonly Plucked[];
  first: readonly InstrumentName[];
  second: readonly InstrumentName[];
  middle: readonly InstrumentName[];
  finale: readonly InstrumentName[];
  /** Sings under the tune in the return, in thirds and sixths. */
  partner: readonly InstrumentName[];
  /** A plucked bass, and drums in a lively town. */
  dance?: boolean;
  /** Small bells answer the harp and mark the phrases. */
  bells?: "glock" | "chimes";
  /** How often each verse is played before the next one begins. */
  rounds?: number;
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MIXOLYDIAN = [0, 2, 4, 5, 7, 9, 10];
const AEOLIAN = [0, 2, 3, 5, 7, 8, 10];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];

export const THEMES: Record<ThemeId, Theme> = {
  // Morning on the quay: an unhurried waltz in D major. Each phrase leans on its first
  // note, and the answer opens upwards to the octave like mist lifting off the water.
  morgenhafen: {
    id: "morgenhafen",
    tonic: 62,
    scale: MAJOR,
    beatsPerBar: 3,
    beatSeconds: 60 / 69,
    a: [[4, 2], [5, 1], [7, 1.5], [6, 0.5], [5, 1], [4, 2], [2, 1], [1, 2], [null, 1]],
    b: [[4, 2], [5, 1], [7, 1.5], [8, 0.5], [9, 1], [8, 1.5], [5, 0.5], [6, 1], [7, 2], [null, 1]],
    bridge: [
      [9, 2], [8, 1], [6, 2], [4, 1], [7, 1.5], [6, 0.5], [5, 1], [4, 2], [null, 1],
      [5, 1.5], [7, 0.5], [8, 1], [9, 2], [7, 1], [8, 1.5], [7, 0.5], [5, 1], [6, 1], [4, 1], [null, 1],
    ],
    counter: [
      [2, 1], [1, 1], [0, 1], [-4, 3], [0, 2], [-2, 1], [-3, 1], [-1, 1], [1, 1],
      [2, 2], [1, 1], [0, 1], [-1, 1], [-2, 1], [-1, 2], [-3, 1], [-5, 3],
    ],
    chordsIntro: [0, [3, 0], 0, [3, 0]],
    chordsA: [0, [3, 5], [0, 2], 4, 0, 5, 4, 0],
    chordsB: [5, 2, 3, 0, 1, 5, 3, 4],
    moods: ["dawn", "day"],
    pluck: ["harp"],
    first: ["flute", "clarinet"],
    second: ["oboe", "fiddle"],
    middle: ["cello", "horn"],
    finale: ["violins"],
    partner: ["flute", "clarinet"],
  },
  // Market lanes: an easy 6/8 stroll in G mixolydian, counted in eighths.
  marktgassen: {
    id: "marktgassen",
    tonic: 67,
    scale: MIXOLYDIAN,
    beatsPerBar: 6,
    beatSeconds: 0.3,
    a: [[0, 2], [1, 1], [2, 2], [4, 1], [3, 2], [2, 1], [1, 3], [3, 2], [4, 1], [5, 2], [3, 1], [4, 4], [null, 2]],
    b: [[0, 2], [1, 1], [2, 2], [4, 1], [6, 2], [5, 1], [4, 2], [3, 1], [1, 3], [-1, 2], [1, 1], [0, 4], [null, 2]],
    bridge: [
      [7, 3], [6, 2], [5, 1], [4, 2], [5, 1], [3, 3], [3, 2], [4, 1], [5, 2], [6, 1], [4, 4], [null, 2],
      [7, 3], [8, 2], [7, 1], [5, 2], [7, 1], [5, 3], [3, 2], [2, 1], [1, 2], [3, 1], [4, 3], [null, 3],
    ],
    counter: [
      [-3, 6], [-1, 6], [-2, 3], [-4, 3], [-5, 2], [-4, 1], [-3, 3],
      [-5, 3], [-3, 3], [-4, 3], [-2, 3], [-4, 6], [-5, 6],
    ],
    chordsIntro: [0, [6, 0], 0, [6, 0]],
    chordsA: [0, 6, 3, 0, 0, 3, [6, 1], 0],
    chordsB: [5, 3, 6, 4, 5, 3, 1, 4],
    moods: ["day"],
    pluck: ["lute"],
    first: ["recorder", "fiddle"],
    second: ["clarinet", "oboe", "flute"],
    middle: ["oboe", "violins"],
    finale: ["fiddle"],
    partner: ["recorder", "flute"],
    dance: true,
  },
  // Evening sails: a slow song in A aeolian. A falling sigh repeats a step lower over a
  // bass that walks down with it.
  abendsegel: {
    id: "abendsegel",
    tonic: 69,
    scale: AEOLIAN,
    beatsPerBar: 4,
    beatSeconds: 60 / 60,
    a: [[2, 1.5], [1, 0.5], [0, 2], [1, 1.5], [0, 0.5], [-1, 2], [0, 1], [2, 1], [5, 1.5], [4, 0.5], [3, 2], [1, 1], [null, 1]],
    b: [[2, 1.5], [1, 0.5], [0, 1], [2, 1], [3, 1.5], [4, 0.5], [5, 2], [4, 1], [3, 0.5], [2, 0.5], [1, 2], [0, 3], [null, 1]],
    bridge: [
      [4, 2], [2, 1], [4, 1], [3, 2], [1, 1], [3, 1], [2, 1], [4, 1], [7, 1.5], [6, 0.5], [4, 3], [null, 1],
      [5, 1.5], [6, 0.5], [7, 2], [6, 1], [4, 1], [2, 2], [3, 1], [4, 1], [5, 1], [3, 1], [1, 3], [null, 1],
    ],
    counter: [
      [-3, 2], [-5, 2], [-6, 2], [-3, 2], [-2, 2], [0, 2], [-1, 2], [-4, 2],
      [-5, 2], [-3, 2], [-2, 2], [-4, 2], [-1, 2], [-3, 2], [-5, 4],
    ],
    chordsIntro: [0, [5, 0]],
    chordsA: [0, [4, 6], 5, 6, 0, 3, 4, 0],
    chordsB: [2, [6, 1], 0, [4, 6], 5, [2, 4], 3, 4],
    moods: ["dusk", "night"],
    pluck: ["harp"],
    first: ["oboe", "clarinet"],
    second: ["flute", "cello"],
    middle: ["cello", "violins"],
    finale: ["violins", "flute"],
    partner: ["clarinet", "horn"],
  },
  // The lighthouse fire: a hopeful, hymn-like air in F major that opens with a rising fifth.
  leuchtfeuer: {
    id: "leuchtfeuer",
    tonic: 65,
    scale: MAJOR,
    beatsPerBar: 4,
    beatSeconds: 60 / 66,
    a: [[0, 1], [4, 2], [5, 1], [3, 1.5], [2, 0.5], [1, 2], [1, 1], [2, 0.5], [3, 0.5], [4, 2], [2, 3], [null, 1]],
    b: [[0, 1], [4, 2], [5, 1], [7, 2], [6, 0.5], [5, 0.5], [4, 1], [3, 1], [2, 1], [1, 1.5], [-1, 0.5], [0, 3], [null, 1]],
    bridge: [
      [7, 2], [5, 1], [7, 1], [6, 2], [4, 2], [5, 1.5], [4, 0.5], [3, 1], [5, 1], [4, 3], [null, 1],
      [3, 1], [4, 1], [5, 2], [7, 1.5], [8, 0.5], [9, 2], [8, 1], [7, 1], [5, 2], [6, 1], [4, 2], [null, 1],
    ],
    counter: [
      [-5, 4], [-6, 2], [-4, 2], [-3, 2], [-1, 2], [0, 2], [-1, 1], [-2, 1],
      [-3, 2], [-5, 2], [-2, 2], [-4, 2], [-6, 2], [-3, 2], [-5, 4],
    ],
    chordsIntro: [0, [3, 0]],
    chordsA: [0, 1, [4, 6], 0, 0, 3, 4, 0],
    chordsB: [5, 2, 3, [0, 2], 1, 5, 3, 4],
    moods: ["day", "dusk", "night"],
    pluck: ["harp"],
    first: ["horn", "clarinet"],
    second: ["oboe", "flute", "violins"],
    middle: ["oboe", "cello"],
    finale: ["violins"],
    partner: ["horn"],
  },
  // A fisher's tune: a rocking boat song in E dorian, counted in slow eighths.
  fischerweise: {
    id: "fischerweise",
    tonic: 64,
    scale: DORIAN,
    beatsPerBar: 6,
    beatSeconds: 0.38,
    a: [[0, 2], [2, 1], [4, 3], [5, 2], [4, 1], [3, 3], [3, 2], [4, 1], [6, 3], [4, 4], [null, 2]],
    b: [[0, 2], [2, 1], [4, 3], [5, 2], [6, 1], [7, 3], [6, 2], [4, 1], [3, 2], [1, 1], [0, 4], [null, 2]],
    bridge: [
      [6, 3], [4, 2], [6, 1], [3, 3], [1, 2], [3, 1], [2, 2], [4, 1], [7, 3], [6, 4], [null, 2],
      [4, 2], [5, 1], [6, 3], [7, 3], [5, 2], [4, 1], [3, 2], [4, 1], [3, 2], [2, 1], [1, 4], [null, 2],
    ],
    counter: [
      [-5, 3], [0, 3], [0, 3], [-2, 3], [-1, 3], [-4, 3], [-6, 3], [-3, 3],
      [-5, 3], [0, 3], [0, 3], [-2, 3], [-4, 3], [-1, 3], [-5, 6],
    ],
    chordsIntro: [0, [3, 0], 0, [3, 0]],
    chordsA: [0, 3, [6, 1], 4, 0, [3, 5], 6, 0],
    chordsB: [2, [6, 1], 0, 4, 2, [3, 5], [6, 1], 4],
    moods: ["dawn", "day"],
    pluck: ["lute", "harp"],
    first: ["fiddle", "recorder", "oboe"],
    second: ["flute", "cello"],
    middle: ["clarinet", "cello"],
    finale: ["fiddle", "violins"],
    partner: ["flute", "oboe"],
    dance: true,
  },
  // Harbour fair: a bright jig in A major. Fiddle and recorder chase each other over a
  // plucked bass, and everybody gets the tune twice.
  hafenfest: {
    id: "hafenfest",
    tonic: 69,
    scale: MAJOR,
    beatsPerBar: 6,
    beatSeconds: 0.21,
    a: [
      [0, 1], [1, 1], [2, 1], [4, 2], [2, 1], [3, 1], [2, 1], [1, 1], [3, 2], [1, 1],
      [2, 1], [1, 1], [0, 1], [2, 1], [3, 1], [4, 1], [1, 4], [null, 2],
    ],
    b: [
      [0, 1], [1, 1], [2, 1], [4, 2], [2, 1], [5, 1], [4, 1], [3, 1], [5, 2], [3, 1],
      [4, 2], [2, 1], [1, 2], [-1, 1], [0, 4], [null, 2],
    ],
    bridge: [
      [7, 1], [6, 1], [5, 1], [7, 2], [5, 1], [6, 1], [5, 1], [4, 1], [6, 2], [4, 1],
      [5, 1], [4, 1], [3, 1], [5, 2], [7, 1], [4, 4], [null, 2],
      [5, 1], [6, 1], [7, 1], [5, 2], [2, 1], [3, 1], [4, 1], [5, 1], [3, 2], [1, 1],
      [5, 1], [4, 1], [3, 1], [5, 2], [3, 1], [4, 2], [6, 1], [4, 2], [null, 1],
    ],
    counter: [
      [-3, 3], [-5, 3], [-6, 3], [-4, 3], [-5, 3], [-3, 3], [-6, 3], [-3, 3],
      [-7, 3], [-5, 3], [-4, 3], [-2, 3], [-3, 3], [-6, 3], [-7, 6],
    ],
    chordsIntro: [0, [3, 0], 0, 4],
    chordsA: [0, 1, 0, 4, 0, 3, 4, 0],
    chordsB: [5, 2, 3, 0, 5, 1, 3, 4],
    moods: ["day"],
    pluck: ["lute"],
    first: ["fiddle"],
    second: ["recorder", "clarinet"],
    middle: ["flute", "oboe"],
    finale: ["fiddle"],
    partner: ["recorder", "flute"],
    dance: true,
    rounds: 2,
  },
  // Winter light: a still waltz in G major for snow on the roofs, with bells like frost.
  winterlicht: {
    id: "winterlicht",
    tonic: 67,
    scale: MAJOR,
    beatsPerBar: 3,
    beatSeconds: 60 / 76,
    a: [[4, 2], [2, 1], [3, 1], [2, 1], [1, 1], [2, 2], [0, 1], [1, 2], [null, 1]],
    b: [[4, 2], [5, 1], [7, 1.5], [6, 0.5], [5, 1], [4, 1], [2, 1], [1, 1], [0, 2], [null, 1]],
    bridge: [
      [7, 2], [5, 1], [6, 2], [4, 1], [5, 1.5], [4, 0.5], [3, 1], [4, 2], [null, 1],
      [5, 2], [3, 1], [7, 1.5], [6, 0.5], [5, 1], [5, 1], [4, 1], [3, 1], [4, 1], [6, 1], [null, 1],
    ],
    counter: [
      [-3, 3], [-6, 3], [-5, 3], [-6, 2], [-3, 1],
      [-5, 2], [-3, 1], [-2, 3], [-3, 2], [-6, 1], [-7, 3],
    ],
    chordsIntro: [0, [3, 0], 0, [3, 0]],
    chordsA: [0, 1, [0, 2], 4, 0, 3, 4, 0],
    chordsB: [5, 2, 3, 0, 1, 5, 3, 4],
    moods: ["winter"],
    pluck: ["harp"],
    first: ["clarinet", "chimes"],
    second: ["recorder", "flute"],
    middle: ["cello", "oboe"],
    finale: ["violins"],
    partner: ["clarinet", "horn"],
    bells: "glock",
  },
  // The night watch: a cradle song in E flat major. Everything moves by small steps.
  nachtwache: {
    id: "nachtwache",
    tonic: 63,
    scale: MAJOR,
    beatsPerBar: 4,
    beatSeconds: 60 / 58,
    a: [[2, 3], [1, 1], [0, 2], [4, 2], [3, 1.5], [2, 0.5], [1, 2], [2, 3], [null, 1]],
    b: [[2, 3], [1, 1], [0, 2], [5, 2], [4, 1.5], [2, 0.5], [1, 2], [0, 3], [null, 1]],
    bridge: [
      [5, 2], [7, 2], [4, 3], [2, 1], [3, 2], [5, 1], [3, 1], [4, 3], [null, 1],
      [7, 2], [5, 1], [4, 1], [6, 2], [4, 2], [5, 1.5], [4, 0.5], [3, 1], [5, 1], [4, 3], [null, 1],
    ],
    counter: [
      [-3, 4], [-5, 2], [-3, 2], [-6, 2], [-4, 2], [-7, 2], [-5, 2],
      [-3, 2], [-5, 2], [-4, 2], [-2, 2], [-3, 2], [-6, 2], [-7, 4],
    ],
    chordsIntro: [0, [3, 0]],
    chordsA: [0, [0, 2], 1, 5, 0, 3, 4, 0],
    chordsB: [3, [0, 2], 1, 4, 5, 2, 3, 4],
    moods: ["night"],
    pluck: ["harp"],
    first: ["clarinet", "horn"],
    second: ["cello", "oboe"],
    middle: ["violins", "flute"],
    finale: ["flute", "clarinet"],
    partner: ["violins", "clarinet"],
    bells: "chimes",
  },
};

export const THEME_IDS = Object.keys(THEMES) as ThemeId[];

/** How much each four-bar phrase broadens into its last bar, in beats per beat. */
const BREATH = 0.09;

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
      // A passing note fills the third, late in the note so the written rhythm still speaks.
      const passing = Math.min(1, beats / 2);
      out.push([degree, beats - passing], [(degree + nextDegree) / 2, passing]);
    } else if (beats >= 2 && nextDegree !== null && rng.chance(amount * 0.6)) {
      out.push([degree, beats - 1], [degree + 1, 0.5], [degree, 0.5]);
    } else if (beats === 1 && nextBeats === 1 && nextDegree !== null && i + 1 < protectedFrom && rng.chance(amount * 0.4)) {
      out.push([degree, 1.5], [nextDegree, 0.5]);
      i++;
    } else {
      out.push(steps[i]!);
    }
  }
  return out;
}

/** Chord tones upwards from the bass: 0 is the bass, 1 to 4 the tones above an open gap. */
type Tone = 0 | 1 | 2 | 3 | 4;
type Figure = ReadonlyArray<readonly [beat: number, tone: Tone, beats: number]>;
type Density = "sparse" | "simple" | "flow";

/**
 * Broken-chord figures per metre and density. Each density has two shapes that the
 * arranger alternates within a phrase. Strings ring to the end of the bar, and most
 * shapes leave its last beat empty so the melody has air around it.
 */
const FIGURES: Record<number, Record<Density, readonly Figure[]>> = {
  3: {
    sparse: [
      [[0, 0, 3], [1, 1, 2]],
      [[0, 0, 3], [1, 2, 2]],
    ],
    simple: [
      [[0, 0, 3], [1, 1, 2], [2, 2, 1]],
      [[0, 0, 3], [0.5, 1, 2.5], [1, 2, 2], [2, 3, 1]],
    ],
    flow: [
      [[0, 0, 3], [0.5, 1, 2.5], [1, 2, 2], [1.5, 3, 1.5], [2, 4, 1]],
      [[0, 0, 3], [0.5, 1, 2.5], [1, 3, 2], [2, 2, 1]],
    ],
  },
  4: {
    sparse: [
      [[0, 0, 4], [2, 1, 2]],
      [[0, 0, 4], [1, 1, 3], [2, 2, 2]],
    ],
    simple: [
      [[0, 0, 4], [1, 1, 3], [2, 3, 2], [3, 2, 1]],
      [[0, 0, 4], [0.5, 1, 3.5], [1, 2, 3], [2, 3, 2]],
    ],
    flow: [
      [[0, 0, 4], [0.5, 1, 3.5], [1, 2, 3], [1.5, 3, 2.5], [2, 4, 2], [3, 3, 1]],
      [[0, 0, 4], [0.5, 1, 3.5], [1, 3, 3], [2, 2, 2], [2.5, 4, 1.5]],
    ],
  },
  6: {
    sparse: [
      [[0, 0, 6], [3, 1, 3]],
      [[0, 0, 6], [2, 1, 4], [3, 2, 3]],
    ],
    simple: [
      [[0, 0, 6], [2, 1, 4], [3, 2, 3], [5, 3, 1]],
      [[0, 0, 6], [1, 1, 5], [2, 2, 4], [3, 3, 3]],
    ],
    flow: [
      [[0, 0, 6], [1, 1, 5], [2, 2, 4], [3, 3, 3], [4, 2, 2]],
      [[0, 0, 6], [1, 1, 5], [2, 3, 4], [3, 2, 3], [5, 4, 1]],
    ],
  },
};

/** Accompaniment loudness by position in the bar: a clear downbeat, lighter offbeats. */
function metricWeight(offset: number, bpb: number): number {
  if (offset === 0) return 0.5;
  if (offset % 1 !== 0) return 0.3;
  return offset === bpb / 2 ? 0.4 : 0.35;
}

type Drum = "drum" | "tap" | "jingle";

/** A soft pulse for the 6/8 dances. The second shape answers the first. */
const DRUMS: ReadonlyArray<ReadonlyArray<readonly [beat: number, kind: Drum, level: number]>> = [
  [[0, "drum", 0.8], [2, "tap", 0.3], [3, "tap", 0.55], [3, "jingle", 0.45]],
  [[0, "drum", 0.8], [3, "tap", 0.55], [3, "jingle", 0.45], [5, "tap", 0.35]],
];

/** Places a pitch class at or above `low`. */
function placeAbove(pitchClass: number, low: number): number {
  return low + ((((pitchClass - low) % 12) + 12) % 12);
}

interface Voicing {
  bass: number;
  /** The chord's fifth, at or above the bass where the double bass can reach it. */
  fifth: number;
  /** Plucked tones, indexed by `Tone`. */
  tones: number[];
  /** Three string parts from low to high. */
  pad: number[];
}

interface SectionPlan {
  /** Steps that fill `chords.length` bars. */
  melody: readonly Step[] | null;
  chords: readonly Chord[];
  lead: InstrumentName;
  /** Null leaves the harmony to the strings alone. */
  pluck: Plucked | null;
  density: Density;
  /** Violins and violas hold the harmony. */
  pad: boolean;
  /** The cello holds the bass line. */
  bass: boolean;
  /** A double bass plucks the first beat, and the middle of longer bars. */
  pizz?: boolean;
  counter?: boolean;
  /** Joins the melody from below. */
  partner?: InstrumentName | null;
  /** The horn holds the fifth, for a warm middle. */
  horn?: boolean;
  bells?: boolean;
  drums?: boolean;
  /** Chance that a long downbeat note gets a short grace note from above. */
  grace?: number;
  /** Maps the section position (0 to 1) to loudness. */
  dyn: (pos: number) => number;
  /** Slows the last bars by up to this factor. */
  ritard?: number;
  /** Beats of silence after the section, while its last notes ring out. */
  rest?: number;
}

const RINGING: readonly InstrumentName[] = ["harp", "lute", "glock", "chimes"];
const isPlucked = (instrument: InstrumentName): boolean => RINGING.includes(instrument);

/** The lute has no strings as low as the harp's. */
const reach = (player: InstrumentName, midi: number): number => (midi < INSTRUMENTS[player].range[0] ? midi + 12 : midi);

/** Moves a line by whole octaves to where the player reaches most of it, as near as possible to where it is written. */
function home(theme: Theme, steps: readonly Step[], player: InstrumentName): number {
  const [low, high] = INSTRUMENTS[player].range;
  const notes = steps.flatMap(([d]) => (d === null ? [] : [degreeToMidi(theme, d)]));
  // Ornaments reach one step higher than the written line.
  const top = Math.max(...notes) + 2, bottom = Math.min(...notes);
  const beyond = (octave: number) => Math.max(0, low - bottom - 12 * octave) + Math.max(0, top + 12 * octave - high);
  let best = 0;
  for (const octave of [-1, 1, -2]) if (beyond(octave) < beyond(best)) best = octave;
  return 7 * best;
}

/** Converts a melody section in beats into timed events with a tempo map and dynamics. */
class Arranger {
  public readonly events: NoteEvent[] = [];
  public readonly sections: Section[] = [];
  private time = 0;
  private lastPad: number[] = [];

  constructor(
    private readonly theme: Theme,
    private readonly rng: Rng,
    private readonly intensity: number,
  ) {}

  public get now(): number {
    return this.time;
  }

  private voice(chord: Chord): Voicing {
    const [rootDegree, bassDegree] = typeof chord === "number" ? [chord, chord] : chord;
    const pc = (degree: number) => degreeToMidi(this.theme, degree) % 12;
    const triad = [pc(rootDegree), pc(rootDegree + 2), pc(rootDegree + 4)];
    const bass = placeAbove(pc(bassDegree), 41);
    const tones = [bass];
    // An open gap above the bass keeps low plucked chords clear.
    for (let midi = bass + 5; tones.length < 5; midi++) if (triad.includes(midi % 12)) tones.push(midi);
    // Choose the string voicing that moves least from the previous chord.
    let pad: number[] = [];
    let bestCost = Infinity;
    for (let low = 50; low <= 61; low++) {
      const voicing = triad.map((p) => placeAbove(p, low)).sort((x, y) => x - y);
      const cost = this.lastPad.length === 0 ? Math.abs(voicing[0]! - 55) : voicing.reduce((sum, n, i) => sum + Math.abs(n - this.lastPad[i]!), 0);
      if (cost < bestCost) {
        bestCost = cost;
        pad = voicing;
      }
    }
    const fifth = placeAbove(pc(rootDegree + 4), 40);
    return { bass, fifth, tones, pad };
  }

  public section(name: SectionName, plan: SectionPlan): void {
    const t = this.theme;
    const bpb = t.beatsPerBar;
    const totalBeats = plan.chords.length * bpb;
    const ritard = plan.ritard ?? 0;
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
    const scale = 0.8 + 0.2 * this.intensity;
    const dynAt = (beat: number) => plan.dyn(beat / totalBeats) * scale;
    const human = (beat: number) => Math.max(start, at(beat) + this.rng.range(-0.009, 0.009));

    if (plan.melody) {
      const octave = home(t, plan.melody, plan.lead);
      this.sing(plan.melody, plan.lead, octave, 0.74, at, dynAt, plan.grace ?? 0);
      if (plan.partner) {
        const below = this.second(plan.melody, plan.chords);
        this.sing(below, plan.partner, home(t, below, plan.partner), 0.44, at, dynAt, 0);
      }
    }
    if (plan.counter) this.sing(this.repeat(t.counter, plan.chords.length / 8), "cello", 0, 0.5, at, dynAt, 0);

    const voicings: Voicing[] = [];
    for (const chord of plan.chords) {
      const voicing = this.voice(chord);
      this.lastPad = voicing.pad;
      voicings.push(voicing);
    }

    if (plan.pluck) {
      const shapes = FIGURES[bpb]!;
      const variant = this.rng.chance(0.5) ? 1 : 0;
      voicings.forEach((voicing, bar) => {
        // Alternate two shapes within a phrase and thin out at the cadence so the melody can breathe.
        const figure = bar % 4 === 3 ? shapes.sparse[bar % 8 === 7 ? 0 : 1]! : shapes[plan.density][(variant + (bar % 4 >= 2 ? 1 : 0)) % 2]!;
        for (const [offset, tone, beats] of figure) {
          const beat = bar * bpb + offset;
          this.note({
            time: human(beat),
            duration: at(beat + beats) - at(beat),
            midi: reach(plan.pluck!, voicing.tones[tone]!),
            instrument: plan.pluck!,
            velocity: metricWeight(offset, bpb) * dynAt(beat),
          });
        }
      });
    }

    // Each string part holds a tone its next chord shares and moves only when it must.
    // The players change bow, and breathe, at the end of every four-bar phrase.
    const sustain = (instrument: InstrumentName, parts: number[][], level: number) => {
      for (const part of parts) {
        for (let bar = 0; bar < part.length; ) {
          let next = bar + 1;
          while (next < part.length && next % 4 !== 0 && part[next] === part[bar]) next++;
          const phraseEnd = next % 4 === 0 || next === part.length;
          const from = at(bar * bpb);
          this.note({
            time: from,
            duration: at(next * bpb - (phraseEnd ? bpb * 0.2 : 0)) - from + (phraseEnd ? 0 : 0.1),
            midi: part[bar]!,
            instrument,
            velocity: level * dynAt(bar * bpb),
            slur: bar % 4 !== 0,
            swell: 0.6,
          });
          bar = next;
        }
      }
    };
    if (plan.pad) {
      sustain("violas", [0, 1].map((i) => voicings.map((v) => v.pad[i]!)), 0.34);
      sustain("violins", [voicings.map((v) => v.pad[2]!)], 0.36);
    }
    if (plan.bass) sustain("cello", [voicings.map((v) => v.bass)], 0.4);
    if (plan.horn) sustain("horn", [voicings.map((v) => v.pad[1]!)], 0.34);

    if (plan.pizz) {
      voicings.forEach(({ bass, fifth }, bar) => {
        const beats: Array<[offset: number, midi: number, level: number]> = [[0, bass - 12, 0.62]];
        if (bpb > 3 && bar % 4 !== 3) beats.push([bpb / 2, fifth - 12, 0.46]);
        for (const [offset, midi, level] of beats) {
          const beat = bar * bpb + offset;
          this.note({ time: human(beat), duration: t.beatSeconds * bpb * 0.45, midi, instrument: "bass", velocity: level * dynAt(beat) });
        }
      });
    }

    if (plan.bells && t.bells) {
      const bell = t.bells;
      voicings.forEach(({ tones }, bar) => {
        // One bell opens every second bar; three fall like frost where a phrase takes its breath.
        const high = tones.slice(2).map((midi) => placeAbove(midi % 12, INSTRUMENTS[bell].range[0]));
        const strokes = bar % 4 === 3 ? high.map((midi, i) => [bpb - 1.5 + i * 0.5, midi] as const) : bar % 2 === 0 ? [[0, high[0]!] as const] : [];
        for (const [offset, midi] of strokes) {
          const beat = bar * bpb + offset;
          this.note({ time: human(beat), duration: 1.5, midi, instrument: bell, velocity: 0.5 * dynAt(beat) });
        }
      });
    }

    if (plan.drums) {
      plan.chords.forEach((_, bar) => {
        // The last bar of each phrase belongs to the cadence.
        if (bar % 4 === 3) return;
        for (const [offset, kind, level] of DRUMS[bar % 4 === 2 ? 1 : 0]!) {
          const beat = bar * bpb + offset;
          this.note({ time: human(beat), duration: 0.3, midi: 0, instrument: kind, velocity: level * 0.45 * dynAt(beat) });
        }
      });
    }

    this.time = at(totalBeats) + (plan.rest ?? 0) * t.beatSeconds;
    this.sections.push({ name, start, end: this.time });
  }

  private repeat(steps: readonly Step[], times: number): Step[] {
    return Array.from({ length: Math.max(1, Math.round(times)) }, () => steps).flat();
  }

  /** A second voice below the tune: the nearest chord tone a third to a sixth down, and plain thirds in passing. */
  private second(steps: readonly Step[], chords: readonly Chord[]): Step[] {
    let beat = 0;
    return steps.map(([degree, beats]) => {
      const chord = chords[Math.floor(beat / this.theme.beatsPerBar + 1e-9)]!;
      const root = typeof chord === "number" ? chord : chord[0];
      beat += beats;
      if (degree === null) return [null, beats];
      if (beats >= 1) for (const step of [2, 3, 4, 5]) if ([0, 2, 4].includes((((degree - step - root) % 7) + 7) % 7)) return [degree - step, beats];
      return [degree - 2, beats];
    });
  }

  /** Plays one melodic line with phrase arches, slurs between rests, and swells on long notes. */
  private sing(
    steps: readonly Step[],
    instrument: InstrumentName,
    transpose: number,
    level: number,
    at: (beat: number) => number,
    dynAt: (beat: number) => number,
    grace: number,
  ): void {
    const bpb = this.theme.beatsPerBar;
    const degrees = steps.flatMap(([d]) => (d === null ? [] : [d]));
    const lowest = Math.min(...degrees);
    const span = Math.max(1, Math.max(...degrees) - lowest);
    const plucked = isPlucked(instrument);
    let beat = 0;
    let previous: number | null = null;
    for (const [degree, beats] of steps) {
      if (degree === null) {
        previous = null;
        beat += beats;
        continue;
      }
      const phrasePos = (beat % (4 * bpb)) / (4 * bpb);
      // Phrase arch, downbeat stress, a lift for high notes and lighter passing notes.
      const shape =
        0.84 +
        0.16 * Math.sin(Math.PI * phrasePos) +
        (beat % bpb === 0 ? 0.04 : 0) +
        0.12 * ((degree - lowest) / span - 0.5) -
        (beats < 1 ? 0.06 : 0);
      const velocity = level * shape * dynAt(beat);
      const midi = degreeToMidi(this.theme, degree + transpose);
      const end = at(beat + beats);
      let time = Math.max(at(0), at(beat) + this.rng.range(-0.008, 0.012));
      // Players tongue a repeated note or the start of a phrase and slur the rest.
      let slur = !plucked && previous !== null && previous !== degree && Math.abs(degree - previous) <= 4;
      if (grace > 0 && beats >= 1.5 && beat % bpb === 0 && this.rng.chance(grace)) {
        this.note({ time, duration: 0.1, midi: degreeToMidi(this.theme, degree + transpose + 1), instrument, velocity: velocity * 0.7, slur });
        time += 0.11;
        slur = !plucked;
      }
      // Slurred lines overlap slightly; the last note before a rest tapers into it.
      this.note({ time, duration: (end - time) * (plucked ? 1.4 : 1) + (plucked ? 0 : 0.02), midi, instrument, velocity, slur, swell: plucked ? 0 : 0.8 });
      previous = degree;
      beat += beats;
    }
  }

  /** The closing chord: a slow roll under held strings, with a last long note from a wind player. */
  public finalChord(pluck: Plucked, wind: InstrumentName | null): void {
    const voicing = this.voice(0);
    const start = this.time;
    const level = 0.34 * (0.8 + 0.2 * this.intensity);
    voicing.tones.forEach((midi, i) =>
      this.note({ time: start + i * 0.11, duration: 4, midi: reach(pluck, midi), instrument: pluck, velocity: level * (1 - i * 0.07) }),
    );
    voicing.pad.forEach((midi, i) =>
      this.note({ time: start + 0.05, duration: 4.2, midi, instrument: i < 2 ? "violas" : "violins", velocity: level * 0.7, swell: 0.9 }));
    this.note({ time: start + 0.05, duration: 4.2, midi: voicing.bass, instrument: "cello", velocity: level * 0.8, swell: 0.9 });
    this.note({ time: start, duration: 2.5, midi: voicing.bass - 12, instrument: "bass", velocity: level });
    if (wind) this.note({ time: start + 0.5, duration: 3.2, midi: degreeToMidi(this.theme, 4 + home(this.theme, [[4, 1]], wind)), instrument: wind, velocity: level * 0.9, swell: 1 });
    if (this.theme.bells) {
      const bell = this.theme.bells;
      [0, 2, 4].forEach((degree, i) => this.note({ time: start + 0.7 + i * 0.28, duration: 3, midi: placeAbove(degreeToMidi(this.theme, degree) % 12, INSTRUMENTS[bell].range[0]), instrument: bell, velocity: level * 0.8 }));
    }
    this.time = start + 4.6;
    const last = this.sections[this.sections.length - 1];
    if (last?.name === "coda") last.end = this.time;
    else this.sections.push({ name: "coda", start, end: this.time });
  }

  private note(event: NoteEvent): void {
    const velocity = Math.min(1, Math.max(0.02, event.velocity * this.rng.range(0.94, 1.04)));
    this.events.push({ ...event, time: Math.max(0, event.time), duration: Math.max(0.05, event.duration), velocity });
  }
}

/**
 * Composes one full piece for a theme. `intensity` (0 to 1) reflects how lively the
 * island is: higher values bring fuller accompaniment, more players and a wider arc.
 */
export function composePiece(themeId: ThemeId, seed: number, intensity = 0.5): Piece {
  const theme = THEMES[themeId];
  const rng = new Rng(seed);
  const level = Math.min(1, Math.max(0, intensity));
  const arranger = new Arranger(theme, rng, level);
  const bpb = theme.beatsPerBar;
  const verse = [...theme.a, ...theme.b];
  const rounds = theme.rounds ?? 1;
  const turn = <T,>(part: readonly T[]): T[] => Array.from({ length: rounds }, () => part).flat();
  /** The tune as often as the song asks for it, more richly ornamented each time. */
  const tune = (amount: number): Step[] => Array.from({ length: rounds }, (_, i) => (amount + i === 0 ? verse : ornament(verse, rng, amount + i * 0.2))).flat();

  // The harbor waltz greets every new player, so even a tiny settlement hears its strings.
  const harborWaltz = themeId === "morgenhafen";
  const pluck = rng.pick(theme.pluck);
  const first = rng.pick(theme.first);
  const second = rng.pick(theme.second.filter((name) => name !== first));
  const middle = rng.pick(theme.middle.filter((name) => name !== second));
  const finale = rng.pick(theme.finale);
  const partner = rng.pick(theme.partner.filter((name) => name !== finale));
  const ramp = (from: number, to: number) => (pos: number) => from + (to - from) * pos;
  const dance = theme.dance === true;
  const drums = dance && level > 0.4;

  arranger.section("intro", {
    melody: null,
    chords: theme.chordsIntro,
    lead: first,
    pluck,
    density: "simple",
    pad: harborWaltz || level > 0.4,
    bass: false,
    pizz: dance,
    bells: true,
    dyn: ramp(0.48, 0.56),
  });
  // One player alone with the harp or lute, the way a tune is first heard across the water.
  arranger.section("theme", {
    melody: tune(0),
    chords: turn(theme.chordsA),
    lead: first,
    pluck,
    density: isPlucked(first) ? "sparse" : "simple",
    pad: false,
    bass: !dance && (harborWaltz || level > 0.3),
    pizz: dance,
    dyn: ramp(0.54, 0.6),
    rest: bpb / 3,
  });
  // A quiet settlement sometimes goes straight to the bridge.
  if (level > 0.3 || rng.chance(0.5)) {
    const choir = !dance && rng.chance(0.4);
    arranger.section("variation", {
      melody: tune(0.3),
      chords: turn(theme.chordsA),
      lead: second,
      // Sometimes the strings carry the harmony alone and the plucked strings rest.
      pluck: choir ? null : pluck,
      density: "flow",
      pad: true,
      bass: second !== "cello" && choir,
      pizz: !choir,
      grace: 0.2,
      dyn: ramp(0.56, 0.64),
      rest: bpb / 2,
    });
  }
  arranger.section("bridge", {
    melody: ornament(theme.bridge, rng, 0.12),
    chords: theme.chordsB,
    lead: middle,
    pluck,
    density: "simple",
    pad: true,
    bass: middle !== "cello" && level > 0.35,
    pizz: dance || middle === "cello",
    horn: !dance && level > 0.5 && middle !== "horn",
    bells: true,
    drums,
    dyn: ramp(0.6, 0.74),
    // The dominant hangs in the air before the tune comes home.
    rest: bpb / 2,
  });
  const ensemble = level > 0.25 || rng.chance(0.4);
  arranger.section("return", {
    melody: tune(0.2),
    chords: turn(theme.chordsA),
    lead: finale,
    partner: ensemble ? partner : null,
    pluck,
    density: level > 0.25 ? "flow" : "simple",
    pad: ensemble,
    bass: false,
    pizz: ensemble,
    counter: ensemble,
    horn: level > 0.6 && !dance && partner !== "horn",
    bells: true,
    drums,
    grace: 0.2,
    // Full for the first half, then a long diminuendo into the coda.
    dyn: (pos) => (pos < 0.5 ? 0.78 : 0.78 - (pos - 0.5) * 0.45),
    rest: bpb / 3,
  });

  // The first player closes the song alone.
  arranger.section("coda", {
    melody: splitBars(theme.b, bpb).slice(-2).flat(),
    chords: theme.chordsA.slice(-2),
    lead: first,
    pluck,
    density: "sparse",
    pad: false,
    bass: false,
    dyn: ramp(0.4, 0.32),
    ritard: 0.6,
  });
  arranger.finalChord(pluck, rng.chance(0.7) ? rng.pick(["flute", "clarinet", "horn"] as const) : null);

  const events = arranger.events.sort((x, y) => x.time - y.time);
  return { themeId, events, sections: arranger.sections, duration: arranger.now + 3 };
}

export interface Moment {
  phase: "dawn" | "day" | "dusk" | "night";
  winter: boolean;
  /** Fairs need people: 0 is an empty shore, 1 a full town. */
  intensity: number;
}

/** The songs that suit the hour and the season. */
export function songsFor({ phase, winter, intensity }: Moment): ThemeId[] {
  return THEME_IDS.filter((id) => {
    const { moods } = THEMES[id];
    if (id === "hafenfest" && intensity < 0.3) return false;
    return moods.includes(phase) || (winter && moods.includes("winter"));
  });
}

/** Picks a song for the moment. It never repeats the last one and avoids the one before. */
export function nextTheme(recent: readonly ThemeId[], rng: Rng, moment: Moment): ThemeId {
  const songs = songsFor(moment).filter((id) => id !== recent.at(-1));
  const fresh = songs.filter((id) => id !== recent.at(-2));
  return rng.pick(fresh.length ? fresh : songs);
}

/** The players a piece needs, those of its opening first. */
export function castOf(piece: Piece): InstrumentName[] {
  return [...new Set(piece.events.map((event) => event.instrument))];
}
