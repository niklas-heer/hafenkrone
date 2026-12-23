/**
 * The orchestra behind Hafenkrone's music. Every note is a recording of a real instrument
 * (see `recordings.ts`); this table says where each player sits, how loud they are and how
 * their notes begin and end. `noteShape` gives every note its phrasing: a fresh breath or a
 * slur, a swell, and a gentle release.
 */

import { RECORDINGS, type Recording } from "./recordings.ts";

export type InstrumentName =
  | "flute" | "recorder" | "oboe" | "clarinet" | "horn"
  | "fiddle" | "violins" | "violas" | "cello" | "bass"
  | "harp" | "lute" | "glock" | "chimes"
  | "drum" | "tap" | "jingle";

export interface Instrument {
  level: number;
  /** Place on the stage, from -1 (left) to 1 (right). */
  pan: number;
  /** Seconds until a fresh note reaches its full level. */
  attack: number;
  /** Seconds the note takes to fade after its written length ends. */
  release: number;
  /** Seconds into the recording where a slurred note enters, past the first breath or bite of the bow. */
  slurFrom?: number;
  /** Lowest and highest MIDI note the arranger may write. */
  range: readonly [low: number, high: number];
}

/** Strings sit in a half circle, woodwinds behind them, plucked strings and drums at the sides. */
export const INSTRUMENTS: Record<InstrumentName, Instrument> = {
  flute: { level: 0.62, pan: 0.12, attack: 0.03, release: 0.22, slurFrom: 0.16, range: [60, 84] },
  recorder: { level: 0.54, pan: 0.2, attack: 0.02, release: 0.16, slurFrom: 0.12, range: [64, 86] },
  oboe: { level: 0.5, pan: 0.04, attack: 0.03, release: 0.18, slurFrom: 0.14, range: [58, 82] },
  clarinet: { level: 0.6, pan: -0.08, attack: 0.03, release: 0.2, slurFrom: 0.14, range: [50, 81] },
  horn: { level: 0.75, pan: -0.24, attack: 0.05, release: 0.35, slurFrom: 0.18, range: [43, 74] },
  fiddle: { level: 0.58, pan: -0.14, attack: 0.025, release: 0.2, slurFrom: 0.16, range: [55, 84] },
  violins: { level: 0.5, pan: -0.42, attack: 0.09, release: 0.6, slurFrom: 0.25, range: [55, 84] },
  violas: { level: 0.5, pan: 0.24, attack: 0.1, release: 0.6, slurFrom: 0.25, range: [48, 74] },
  cello: { level: 0.6, pan: 0.42, attack: 0.07, release: 0.5, slurFrom: 0.22, range: [36, 71] },
  bass: { level: 0.6, pan: 0.3, attack: 0.004, release: 0.35, range: [28, 52] },
  harp: { level: 0.72, pan: -0.34, attack: 0.003, release: 0.9, range: [41, 76] },
  lute: { level: 0.6, pan: 0.3, attack: 0.003, release: 0.4, range: [47, 76] },
  glock: { level: 0.32, pan: -0.2, attack: 0.002, release: 1.2, range: [77, 98] },
  chimes: { level: 0.4, pan: 0.16, attack: 0.003, release: 1.2, range: [60, 88] },
  drum: { level: 0.95, pan: -0.06, attack: 0.002, release: 0.4, range: [0, 0] },
  tap: { level: 0.75, pan: 0.12, attack: 0.002, release: 0.2, range: [0, 0] },
  jingle: { level: 0.7, pan: 0.24, attack: 0.002, release: 0.2, range: [0, 0] },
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
  /** Where playback enters the recording, in recorded seconds. */
  offset: number;
  /** Gain corner points in seconds from the note's start, joined by straight ramps. */
  points: Array<[time: number, gain: number]>;
  /** Seconds from the note's start until it is silent. */
  end: number;
  /** Softer notes are also darker: the highest frequency that passes, in hertz. */
  tone: number;
}

const SLUR_ATTACK = 0.07;

/**
 * The loudness curve of one note. Wind and string notes swell towards their middle and
 * taper, the way a player leans into a long note. `ringSeconds` is how long an unlooped
 * recording sounds at the note's pitch.
 */
export function noteShape(note: Phrasing, ringSeconds = Infinity): NoteShape {
  const spec = INSTRUMENTS[note.instrument];
  const level = note.velocity ** 1.4;
  const slurred = note.slur === true && spec.slurFrom !== undefined;
  const attack = slurred ? SLUR_ATTACK : spec.attack;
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
  return { offset: slurred ? spec.slurFrom! : 0, points, end, tone: 1800 + 11000 * note.velocity };
}

/** Picks the recording closest to a note and the playback rate that reaches it. Drums take turns. */
export function recordingFor(instrument: InstrumentName, midi: number, turn = 0): { take: Recording; rate: number } {
  const takes = RECORDINGS[instrument];
  if (!takes[0]!.root) return { take: takes[turn % takes.length]!, rate: 1 };
  let take = takes[0]!;
  for (const t of takes) if (Math.abs(t.root - midi) < Math.abs(take.root - midi)) take = t;
  return { take, rate: 2 ** ((midi - take.root) / 12) };
}
