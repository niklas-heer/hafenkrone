// Written by tools/instruments.mjs. Do not edit by hand.
import type { InstrumentName } from "./instruments.ts";

export interface Recording {
  /** The played pitch as a MIDI number with its tuning error, or 0 for a drum. */
  root: number;
  /** Where the note begins in the instrument's file, and how long it sounds, in seconds. */
  at: number;
  seconds: number;
  /** The stretch that repeats while a wind or string note is held. */
  loop?: readonly [from: number, to: number];
}

/** Position of the click that opens every file, in seconds. */
export const MARK = 0.05;

export const RECORDINGS: Record<InstrumentName, readonly Recording[]> = {
  flute: [
    { root: 59.99, at: 0.25, seconds: 3.1, loop: [2.13316, 3.3] },
    { root: 64, at: 3.47, seconds: 3.1, loop: [4.65809, 6.52] },
    { root: 69.02, at: 6.69, seconds: 3.1, loop: [8.73928, 9.74] },
    { root: 72.02, at: 9.91, seconds: 3.1, loop: [11.875, 12.96] },
    { root: 76, at: 13.13, seconds: 3.1, loop: [14.48666, 16.18] },
    { root: 81.01, at: 16.35, seconds: 3.1, loop: [18.12159, 19.4] },
    { root: 83.96, at: 19.57, seconds: 3.1, loop: [21.23491, 22.62] },
  ],
  recorder: [
    { root: 65.03, at: 0.25, seconds: 3.1, loop: [1.64009, 3.3] },
    { root: 68.04, at: 3.47, seconds: 3.1, loop: [4.87241, 6.52] },
    { root: 72.02, at: 6.69, seconds: 3.1, loop: [8.43534, 9.74] },
    { root: 76.03, at: 9.91, seconds: 3.1, loop: [11.88531, 12.96] },
    { root: 80.02, at: 13.13, seconds: 3.1, loop: [14.83278, 16.18] },
    { root: 84.02, at: 16.35, seconds: 3.1, loop: [17.40328, 19.4] },
  ],
  oboe: [
    { root: 58.02, at: 0.25, seconds: 3.1, loop: [2.18087, 3.3] },
    { root: 62, at: 3.47, seconds: 3.1, loop: [5.34809, 6.52] },
    { root: 65, at: 6.69, seconds: 3.1, loop: [7.77778, 9.74] },
    { root: 70, at: 9.91, seconds: 3.1, loop: [11.36406, 12.96] },
    { root: 74, at: 13.13, seconds: 3.1, loop: [15.06162, 16.18] },
    { root: 77.02, at: 16.35, seconds: 3.1, loop: [17.56012, 19.4] },
    { root: 82, at: 19.57, seconds: 3.1, loop: [21.17069, 22.62] },
  ],
  clarinet: [
    { root: 49.99, at: 0.25, seconds: 3.1, loop: [2.28437, 3.3] },
    { root: 52.99, at: 3.47, seconds: 3.1, loop: [5.33956, 6.52] },
    { root: 58.03, at: 6.69, seconds: 3.1, loop: [8.66887, 9.74] },
    { root: 62.05, at: 9.91, seconds: 3.1, loop: [10.96412, 12.96] },
    { root: 65, at: 13.13, seconds: 3.1, loop: [15.07447, 16.18] },
    { root: 70.01, at: 16.35, seconds: 3.1, loop: [18.49903, 19.4] },
    { root: 74.01, at: 19.57, seconds: 3.1, loop: [21.55487, 22.62] },
    { root: 77.01, at: 22.79, seconds: 3.1, loop: [24.75434, 25.84] },
  ],
  horn: [
    { root: 43, at: 0.25, seconds: 3.1, loop: [2.10534, 3.3] },
    { root: 46.01, at: 3.47, seconds: 3.1, loop: [5.54103, 6.52] },
    { root: 49.99, at: 6.69, seconds: 3.1, loop: [8.30822, 9.74] },
    { root: 53, at: 9.91, seconds: 3.1, loop: [11.99209, 12.96] },
    { root: 56.98, at: 13.13, seconds: 3.1, loop: [15.24266, 16.18] },
    { root: 60.02, at: 16.35, seconds: 3.1, loop: [17.51766, 19.4] },
    { root: 74, at: 19.57, seconds: 3.1, loop: [21.09962, 22.62] },
  ],
  fiddle: [
    { root: 54.97, at: 0.25, seconds: 3.1, loop: [1.97603, 3.3] },
    { root: 60.22, at: 3.47, seconds: 3.1, loop: [5.23663, 6.52] },
    { root: 64.04, at: 6.69, seconds: 3.1, loop: [8.63738, 9.74] },
    { root: 66.98, at: 9.91, seconds: 3.1, loop: [11.87631, 12.96] },
    { root: 71.98, at: 13.13, seconds: 3.1, loop: [14.48666, 16.18] },
    { root: 76.08, at: 16.35, seconds: 3.1, loop: [17.98097, 19.4] },
    { root: 81.04, at: 19.57, seconds: 3.1, loop: [21.52994, 22.62] },
    { root: 83.95, at: 22.79, seconds: 3.1, loop: [23.92831, 25.84] },
  ],
  violins: [
    { root: 55.01, at: 0.25, seconds: 3.45, loop: [1.97444, 3.65] },
    { root: 58.98, at: 3.82, seconds: 3.45, loop: [5.51566, 7.22] },
    { root: 62.01, at: 7.39, seconds: 3.45, loop: [8.64975, 10.79] },
    { root: 66, at: 10.96, seconds: 3.45, loop: [12.05697, 14.36] },
    { root: 68.99, at: 14.53, seconds: 3.45, loop: [15.70394, 17.93] },
    { root: 71.99, at: 18.1, seconds: 3.45, loop: [19.58172, 21.5] },
    { root: 76, at: 21.67, seconds: 3.45, loop: [22.95869, 25.07] },
    { root: 78.99, at: 25.24, seconds: 3.45, loop: [26.92366, 28.64] },
    { root: 83, at: 28.81, seconds: 3.45, loop: [30.46159, 32.21] },
  ],
  violas: [
    { root: 48.01, at: 0.25, seconds: 3.45, loop: [1.33506, 3.65] },
    { root: 52, at: 3.82, seconds: 3.45, loop: [5.28344, 7.22] },
    { root: 55.01, at: 7.39, seconds: 3.45, loop: [8.50481, 10.79] },
    { root: 59.01, at: 10.96, seconds: 3.45, loop: [12.67356, 14.36] },
    { root: 62.01, at: 14.53, seconds: 3.45, loop: [16.07378, 17.93] },
    { root: 65.01, at: 18.1, seconds: 3.45, loop: [19.61875, 21.5] },
    { root: 69, at: 21.67, seconds: 3.45, loop: [22.73509, 25.07] },
    { root: 72, at: 25.24, seconds: 3.45, loop: [26.36481, 28.64] },
  ],
  cello: [
    { root: 36, at: 0.25, seconds: 3.45, loop: [1.30844, 3.65] },
    { root: 39.92, at: 3.82, seconds: 3.45, loop: [5.20197, 7.22] },
    { root: 43, at: 7.39, seconds: 3.45, loop: [8.49219, 10.79] },
    { root: 47.01, at: 10.96, seconds: 3.45, loop: [12.14294, 14.36] },
    { root: 50.01, at: 14.53, seconds: 3.45, loop: [16.17419, 17.93] },
    { root: 53, at: 18.1, seconds: 3.45, loop: [19.62175, 21.5] },
    { root: 56.99, at: 21.67, seconds: 3.45, loop: [23.33809, 25.07] },
    { root: 60, at: 25.24, seconds: 3.45, loop: [26.52212, 28.64] },
    { root: 63.98, at: 28.81, seconds: 3.45, loop: [30.50613, 32.21] },
    { root: 67.01, at: 32.38, seconds: 3.45, loop: [34.08494, 35.78] },
    { root: 70.99, at: 35.95, seconds: 3.45, loop: [37.53091, 39.35] },
  ],
  bass: [
    { root: 27.97, at: 0.25, seconds: 2.4 },
    { root: 30.86, at: 2.77, seconds: 0.96109 },
    { root: 34.03, at: 3.85109, seconds: 1.94944 },
    { root: 38.07, at: 5.92053, seconds: 2.4 },
    { root: 42.31, at: 8.44053, seconds: 2.4 },
    { root: 45.14, at: 10.96053, seconds: 2.4 },
    { root: 49.03, at: 13.48053, seconds: 2.4 },
    { root: 52.01, at: 16.00053, seconds: 2.4 },
  ],
  harp: [
    { root: 37.95, at: 0.25, seconds: 3.2 },
    { root: 40.93, at: 3.57, seconds: 3.2 },
    { root: 44.96, at: 6.89, seconds: 3.2 },
    { root: 47.97, at: 10.21, seconds: 3.2 },
    { root: 51.96, at: 13.53, seconds: 3.2 },
    { root: 54.92, at: 16.85, seconds: 3.2 },
    { root: 58.87, at: 20.17, seconds: 3.2 },
    { root: 61.88, at: 23.49, seconds: 3.2 },
    { root: 64.99, at: 26.81, seconds: 3.2 },
    { root: 68.9, at: 30.13, seconds: 3.2 },
    { root: 71.89, at: 33.45, seconds: 3.2 },
  ],
  lute: [
    { root: 50.02, at: 0.25, seconds: 2.6 },
    { root: 54.99, at: 2.97, seconds: 2.6 },
    { root: 57.01, at: 5.69, seconds: 2.6 },
    { root: 59.03, at: 8.41, seconds: 2.6 },
    { root: 62.01, at: 11.13, seconds: 2.6 },
    { root: 63.98, at: 13.85, seconds: 2.6 },
    { root: 67, at: 16.57, seconds: 2.6 },
    { root: 69, at: 19.29, seconds: 2.6 },
    { root: 71, at: 22.01, seconds: 2.6 },
    { root: 74, at: 24.73, seconds: 2.6 },
  ],
  glock: [
    { root: 79.07, at: 0.25, seconds: 2.6 },
    { root: 84.12, at: 2.97, seconds: 2.6 },
    { root: 91.12, at: 5.69, seconds: 2.6 },
    { root: 96.16, at: 8.41, seconds: 2.6 },
  ],
  chimes: [
    { root: 62.12, at: 0.25, seconds: 3 },
    { root: 66.12, at: 3.37, seconds: 3 },
    { root: 70.03, at: 6.49, seconds: 3 },
    { root: 74, at: 9.61, seconds: 3 },
    { root: 78.05, at: 12.73, seconds: 3 },
    { root: 81.1, at: 15.85, seconds: 3 },
    { root: 85.98, at: 18.97, seconds: 3 },
  ],
  drum: [
    { root: 0, at: 0.25, seconds: 1.4 },
    { root: 0, at: 1.77, seconds: 1.4 },
    { root: 0, at: 3.29, seconds: 1.4 },
    { root: 0, at: 4.81, seconds: 1.4 },
  ],
  tap: [
    { root: 0, at: 0.25, seconds: 0.7 },
    { root: 0, at: 1.07, seconds: 0.7 },
    { root: 0, at: 1.89, seconds: 0.7 },
    { root: 0, at: 2.71, seconds: 0.7 },
  ],
  jingle: [
    { root: 0, at: 0.25, seconds: 0.9 },
    { root: 0, at: 1.27, seconds: 0.9 },
  ],
};
