import type { BufferGeometry } from "#island-scene";
import { bell, blob, clamp01, ease, Garment, mix, type Part, type Point, sheet, strand, type Stuff, TURN } from "./figureSculpt.ts";

// Clothes, limbs and carried goods for every person on the island. All shapes
// hang from the same joints: legs from the hip, arms from the shoulder.

/** The colours a figure wears. White where the game tints the finished mesh. */
export interface Dyes {
  cloth: number;
  legs: number;
  skin: number;
}

export const LINEN = 0xf3e8d0;
const LEATHER = 0x5a3820;
const BRASS = 0xe0ab48;

export const part = (geo: BufferGeometry, color: number, stuff: Stuff = "cloth", own = true): Part => ({ geo, color, stuff, own });
export const pin = (at: Point, r = 0.006): Part => part(blob([r, r, r * 0.6], at, [0, 0, 0], 1, 6, 4), BRASS, "metal");

export function leg(dye: Dyes, boots?: number): Part[] {
  const boot = boots ?? dye.legs;
  const own = boots !== undefined;
  // The wearer's hose are dyed. Their boots take a dark shade of the same dye.
  const dark = own ? 1 : 0.5;
  const hose: [number, number, number][] = [[-0.158, 0.027, 0.002], [-0.13, 0.031, 0.002], [-0.105, 0.0325, 0.001], [-0.06, 0.0345, 0], [-0.02, 0.035, 0], [0.008, 0.028, 0]];
  const shaft: [number, number][] = [[-0.244, 0.024], [-0.222, 0.0235], [-0.185, 0.0285], [-0.158, 0.0325], [-0.153, 0.0365], [-0.138, 0.0375], [-0.134, 0.034]];
  const foot: [number, number, number, number][] = [
    [-0.031, 0.011, 0.012, -0.246], [-0.022, 0.021, 0.024, -0.241], [0.002, 0.0245, 0.03, -0.237],
    [0.026, 0.0255, 0.023, -0.243], [0.047, 0.0245, 0.0155, -0.248], [0.061, 0.0175, 0.011, -0.251], [0.068, 0.008, 0.006, -0.254],
  ];
  return [
    part(sheet(9, 5, (u, v) => {
      const [y, r, z] = hose[Math.round(v * 5)]!;
      const a = u * TURN;
      const crease = 0.0016 * Math.sin(y * 170 + a * 2) * bell(y + 0.11, 0.045);
      return [Math.sin(a) * (r + crease), y, Math.cos(a) * (r * 1.06 + crease) + z];
    }, { light: (_u, v, p) => 0.92 + 0.2 * v - 0.2 * ease(-0.03, 0.01, p[1]) }), dye.legs, "cloth", false),
    part(sheet(9, 6, (u, v) => {
      const [y, r] = shaft[Math.round(v * 6)]!;
      const a = u * TURN;
      return [Math.sin(a) * r, y, Math.cos(a) * r * 1.08 - 0.001];
    }, { light: (_u, v) => dark * (v > 0.6 ? 1.28 : 0.92) }), boot, "metal", own),
    part(sheet(9, 6, (u, v) => {
      const [z, w, h, y] = foot[Math.round(v * 6)]!;
      const a = u * TURN;
      return [Math.sin(a) * w, Math.max(-0.2605, y + Math.cos(a) * h), z];
    }, { start: 0.003, end: 0.003, light: (_u, _v, p) => dark * mix(0.8, 1.06, ease(-0.262, -0.225, p[1])) }), boot, "metal", own),
    part(sheet(10, 3, (u, v) => {
      const a = u * TURN;
      const [y, r] = ([[-0.265, 0.96], [-0.2645, 1], [-0.2595, 1], [-0.259, 0.9]] as const)[Math.round(v * 3)]!;
      const z = Math.cos(a) * 0.052 + 0.019;
      return [Math.sin(a) * mix(0.022, 0.0275, clamp01(z / 0.05)) * r, y, z * r];
    }, { start: 0, end: 0 }), 0x2c1b12, "cloth"),
  ];
}

// --- Upper body ---------------------------------------------------------------

/** Arms and shadowed creases keep the sides dark, and light falls from above. */
function daylight(hem: number, wave: (angle: number, y: number) => number) {
  return (u: number, _v: number, p: Point): number => {
    const a = u * TURN;
    const fall = 0.80 + 0.24 * clamp01((p[1] - hem) / (0.2 - hem));
    const arm = 0.2 * ease(0.62, 0.95, Math.abs(Math.sin(a))) * bell(p[1] - 0.12, 0.075);
    return fall * (1 - arm) * (1 + 0.3 * wave(a, p[1]));
  };
}

const heights = (...y: number[]): number[] => y;

const tunicFold = (a: number, y: number): number =>
  (0.62 * Math.sin(6 * a + 0.8) + 0.38 * Math.sin(9 * a + 2.1)) * ease(0.035, -0.09, y);
const TUNIC = new Garment(
  [[-0.094, 0.111, 0.1], [-0.05, 0.101, 0.088], [0, 0.086, 0.067], [0.041, 0.078, 0.059], [0.08, 0.083, 0.062], [0.13, 0.094, 0.067],
    [0.168, 0.099, 0.066], [0.192, 0.092, 0.059], [0.21, 0.066, 0.049], [0.226, 0.036, 0.036]],
  (a, y) => 0.0115 * tunicFold(a, y),
);

const SKIRT_HEM = -0.224;
const skirtFold = (a: number, y: number): number =>
  (0.7 * Math.sin(7 * a + 0.5) + 0.3 * Math.sin(11 * a + 1.9)) * ease(0.03, -0.2, y);
const DRESS = new Garment(
  [[SKIRT_HEM, 0.128, 0.121], [-0.15, 0.117, 0.107], [-0.08, 0.103, 0.09], [-0.01, 0.084, 0.069], [0.044, 0.067, 0.053], [0.08, 0.071, 0.055],
    [0.13, 0.084, 0.063], [0.168, 0.089, 0.062], [0.192, 0.085, 0.056], [0.21, 0.062, 0.047], [0.226, 0.034, 0.035]],
  (a, y) => 0.0115 * skirtFold(a, y) + 0.009 * bell(y - 0.135, 0.032) * Math.max(0, Math.cos(a)) ** 2,
);

const COAT_HEM = -0.168;
const coatFold = (a: number, y: number): number => Math.sin(5 * a + 0.3) * ease(0.03, -0.15, y);
const COAT = new Garment(
  [[COAT_HEM, 0.128, 0.116], [-0.1, 0.116, 0.1], [-0.03, 0.098, 0.078], [0.041, 0.084, 0.065], [0.08, 0.088, 0.067], [0.13, 0.100, 0.072],
    [0.17, 0.104, 0.071], [0.19, 0.094, 0.061], [0.204, 0.066, 0.049], [0.214, 0.040, 0.040]],
  (a, y) => 0.009 * coatFold(a, y),
);

const mantleFold = (a: number, y: number): number => (0.7 * Math.sin(8 * a + 1) + 0.3 * Math.sin(5 * a)) * ease(0.2, 0.06, y);
const MANTLE = new Garment(
  [[0.052, 0.153, 0.112, -0.006], [0.1, 0.149, 0.104, -0.005], [0.15, 0.139, 0.089, -0.003], [0.182, 0.112, 0.07], [0.2, 0.07, 0.052], [0.21, 0.042, 0.04]],
  (a, y) => 0.008 * mantleFold(a, y),
  0.92,
);

function buckle(on: Garment, y: number, off: number): Part[] {
  const [x, , z] = on.at(0, y, off);
  return [
    part(blob([0.0165, 0.0145, 0.0035], [x, y, z + 0.001], [0, 0, 0], 0.45, 8, 4), BRASS, "metal"),
    part(blob([0.0095, 0.0075, 0.0035], [x, y, z + 0.0028], [0, 0, 0], 0.45, 8, 4), 0x3a2416, "metal"),
  ];
}

const belt = (on: Garment, y: number, off = 0.005): Part[] => [
  part(on.band(y - 0.014, y + 0.014, off, 18, (u) => 0.86 + 0.14 * Math.cos(u * TURN)), LEATHER, "metal"),
  ...buckle(on, y, off + 0.001),
];

export function pouch(over: "tunic" | "dress" | "coat"): Part[] {
  const y = 0.004, angle = -1.15;
  const on = { tunic: TUNIC, dress: DRESS, coat: COAT }[over];
  const [x, , z] = on.at(angle, y, 0.012);
  const turn = [0.04, angle, 0] as const;
  return [
    part(blob([0.02, 0.025, 0.0135], [x, y, z], turn, 0.6, 8, 6, (_u, v) => 0.78 + 0.3 * v), 0x8a5631, "metal"),
    part(blob([0.0215, 0.0125, 0.015], [x, y + 0.014, z], turn, 0.6, 8, 4), 0x6b4024, "metal"),
    pin([x + Math.sin(angle) * 0.015, y + 0.006, z + Math.cos(angle) * 0.015], 0.0035),
  ];
}

/** Shirt that shows in the open neck, with a cord across it. */
function openNeck(on: Garment, low: number, wide: number): Part[] {
  const w = (y: number): number => wide * clamp01((y - low + 0.004) / (0.215 - low)) + 0.02;
  const cords = [0.32, 0.62].map((t) => {
    const y = mix(low, 0.2, t);
    const a = on.at(-w(y), y - 0.005, 0.005), b = on.at(0, y, 0.0075), c = on.at(w(y), y + 0.005, 0.005);
    return part(strand([a, b, c], () => 0.0022, () => 0.0018, [0, y, 0], 4, 4), 0x6a4527);
  });
  return [
    part(on.patch((y) => -w(y), w, low, 0.219, 0.0028, 4, 5, (u, v) => 0.84 + 0.14 * v - 0.12 * Math.abs(u - 0.5)), LINEN),
    ...cords,
  ];
}

export function tunic(dye: Dyes): Part[] {
  const cols = 18;
  return [
    part(TUNIC.shell(cols, heights(-0.094, -0.07, -0.035, 0, 0.041, 0.08, 0.13, 0.168, 0.192, 0.21, 0.226), { light: daylight(-0.094, tunicFold) }), dye.cloth, "cloth", false),
    part(TUNIC.band(-0.095, -0.077, 0.0028, cols, (u) => 0.9 + 0.14 * tunicFold(u * TURN, -0.09)), 0xd9b066),
    ...belt(TUNIC, 0.041),
    ...openNeck(TUNIC, 0.118, 0.42),
  ];
}

export function dress(dye: Dyes): Part[] {
  const cols = 28;
  const hem = -0.158;
  const wide = (y: number): number => mix(0.5, 0.78, clamp01((0.04 - y) / 0.2));
  const bow: Part[] = [];
  for (const side of [-1, 1]) {
    bow.push(
      part(strand([[0, 0.043, -0.062], [side * 0.026, 0.057, -0.075], [side * 0.036, 0.04, -0.074], [side * 0.004, 0.041, -0.066]],
        (t) => 0.004 + 0.009 * Math.sin(Math.PI * t), () => 0.0025, [0, 0.04, 0], 6, 7), LINEN),
      part(strand([[0, 0.042, -0.065], [side * 0.012, 0.0, -0.082], [side * 0.022, -0.06, -0.104]],
        (t) => 0.004 + 0.007 * t, () => 0.002, [0, -0.02, 0], 6, 5), LINEN),
    );
  }
  return [
    part(DRESS.shell(cols, heights(SKIRT_HEM, -0.2, -0.15, -0.08, -0.01, 0.044, 0.08, 0.108, 0.135, 0.168, 0.192, 0.21, 0.226), { light: daylight(SKIRT_HEM, skirtFold) }), dye.cloth, "cloth", false),
    part(DRESS.band(-0.206, -0.196, 0.002, cols, (u) => 0.88 + 0.16 * skirtFold(u * TURN, -0.2)), 0xe3b45f),
    // The apron follows the folds of the skirt.
    part(DRESS.patch((y) => -wide(y), wide, hem, 0.036, 0.0042, 14, 8, (u, _v, p) => {
      const cloth = 0.86 + 0.12 * ease(hem, 0.03, p[1]) + 0.12 * skirtFold(mix(-wide(p[1]), wide(p[1]), u), p[1]);
      return cloth;
    }), LINEN),
    ...[-0.146, -0.134].map((y) => part(DRESS.patch(() => -wide(y), () => wide(y), y, y + 0.006, 0.0052, 14, 1), 0xa8483a)),
    part(DRESS.band(0.03, 0.055, 0.0045, 16), LINEN),
    ...bow,
    // Laced bodice
    part(DRESS.patch((y) => -0.2 - 1.3 * (y - 0.06), (y) => 0.2 + 1.3 * (y - 0.06), 0.058, 0.15, 0.003, 4, 5, (u) => 0.9 - 0.3 * Math.abs(u - 0.5)), LINEN),
    ...[0.072, 0.094, 0.116, 0.138].map((y, i) => {
      const w = 0.22 + 1.3 * (y - 0.06), lean = i % 2 ? 0.006 : -0.006;
      return part(strand([DRESS.at(-w, y - lean, 0.0045), DRESS.at(0, y, 0.0062), DRESS.at(w, y + lean, 0.0045)], () => 0.002, () => 0.0018, [0, y, 0], 4, 4), 0x7a3327);
    }),
  ];
}

export function coat(dye: Dyes, waistcoat = 0xb98b45, trim = BRASS): Part[] {
  const cols = 20;
  const gap = (y: number): number => 0.17 + 0.24 * ease(0.02, COAT_HEM, y) + 0.24 * ease(0.11, 0.2, y);
  const rows = heights(COAT_HEM, -0.135, -0.09, -0.03, 0.041, 0.08, 0.13, 0.17, 0.19, 0.204, 0.214);
  const lapels: Part[] = [];
  for (const side of [-1, 1]) {
    const edge = (extra: number) => (y: number): number => side * (gap(y) + extra);
    lapels.push(
      // Turned-back collar over a braided edge
      part(COAT.patch(edge(-0.02), (y) => side * (gap(y) + 0.42 * bell(y - 0.175, 0.045)), 0.095, 0.196, 0.006, 4, 6, (_u, v) => 0.94 + 0.14 * v), dye.cloth, "cloth", false),
      part(COAT.patch(edge(-0.03), edge(0.045), COAT_HEM, 0.1, 0.0035, 1, 9), trim),
      ...[-0.03, 0.002, 0.075].map((y) => pin(COAT.at(side * (gap(y) + 0.15), y, 0.004), 0.0055)),
    );
  }
  return [
    // Waistcoat and shirt behind the open front
    part(COAT.patch(() => -0.75, () => 0.75, -0.055, 0.17, -0.0055, 8, 7, (u, v) => (0.8 + 0.2 * v) * (1 - 0.7 * Math.abs(u - 0.5))), waistcoat),
    part(COAT.patch((y) => -0.1 - 3.2 * Math.max(0, y - 0.12), (y) => 0.1 + 3.2 * Math.max(0, y - 0.12), 0.128, 0.212, -0.0025, 4, 5), LINEN),
    ...[0.0, 0.03, 0.06, 0.09].map((y) => pin(COAT.at(0, y, -0.0045), 0.0042)),
    part(COAT.shell(cols, rows, { open: gap, light: (u, v, p) => daylight(COAT_HEM, coatFold)(u, v, p) }), dye.cloth, "cloth", false),
    part(COAT.shell(cols, [COAT_HEM, -0.135, -0.09, -0.03], { open: gap, off: -0.0025, inside: true, light: (_u, v) => 0.5 - 0.3 * v }), 0x8f6f55),
    ...lapels,
    part(COAT.patch((y) => gap(y) + 0.1, (y) => TURN - gap(y) - 0.1, 0.03, 0.053, 0.0035, cols, 1, (u) => 0.82 + 0.1 * Math.cos(u * TURN)), LEATHER, "metal"),
  ];
}

export function cape(dye: Dyes): Part[] {
  const cols = 22;
  const gap = (y: number): number => 0.1 + 0.34 * ease(0.2, 0.05, y);
  const clasp = MANTLE.at(0, 0.18, 0.006);
  return [
    // A plain jerkin in a paler shade of the same dye
    ...tunic({ ...dye, cloth: 0xb8a888 }).slice(0, 4),
    part(MANTLE.shell(cols, heights(0.052, 0.075, 0.11, 0.15, 0.17, 0.185, 0.2, 0.21), {
      open: gap,
      light: (u, _v, p) => (0.82 + 0.2 * ease(0.05, 0.2, p[1])) * (1 + 0.24 * mantleFold(u * TURN, p[1])),
    }), dye.cloth, "cloth", false),
    part(MANTLE.patch(gap, (y) => TURN - gap(y), 0.051, 0.066, 0.0028, cols, 1), 0xd9a653),
    // The hood lies folded on the back.
    part(blob([0.062, 0.024, 0.032], [0, 0.206, -0.05], [-0.5, 0, 0], 0.9, 12, 6, (_u, v) => 0.72 + 0.34 * v), dye.cloth, "cloth", false),
    pin([clasp[0], clasp[1], clasp[2]], 0.011),
  ];
}

/** Sleeveless jerkin over a linen shirt, for people who work with their hands. */
export function vest(dye: Dyes): Part[] {
  const cols = 16;
  const gap = (y: number): number => 0.3 + 0.25 * ease(0.08, 0.2, y) + 0.12 * ease(0, -0.09, y);
  return [
    part(TUNIC.shell(cols, heights(-0.094, -0.05, 0, 0.041, 0.08, 0.13, 0.168, 0.192, 0.21, 0.226), { light: daylight(-0.094, tunicFold) }), LINEN),
    part(TUNIC.shell(cols, heights(-0.072, -0.04, 0, 0.041, 0.08, 0.13, 0.168, 0.192, 0.21), { off: 0.0055, open: gap, light: daylight(-0.094, tunicFold) }), dye.cloth, "cloth", false),
    ...[-0.03, 0.085, 0.118].flatMap((y) => [-1, 1].map((side) => pin(TUNIC.at(side * (gap(y) + 0.1), y, 0.008), 0.0045))),
    ...belt(TUNIC, 0.041, 0.0105),
  ];
}

/** A long bib of canvas or leather over a tunic. */
export function apron(dye: Dyes, color: number): Part[] {
  const cols = 16;
  const wide = (y: number): number => (y > 0.045 ? mix(0.72, 0.52, ease(0.05, 0.16, y)) : mix(0.72, 0.95, ease(0.04, -0.09, y)));
  const straps = [-1, 1].map((side) => part(strand(
    [TUNIC.at(side * 0.5, 0.155, 0.005), TUNIC.at(side * 0.75, 0.196, 0.004), TUNIC.at(side * 1.6, 0.212, 0.004), TUNIC.at(side * 2.6, 0.19, 0.004)],
    () => 0.0065, () => 0.002, [0, 0.14, 0], 6, 6), color));
  return [
    part(TUNIC.shell(cols, heights(-0.094, -0.05, 0, 0.041, 0.08, 0.13, 0.168, 0.192, 0.21, 0.226), { light: daylight(-0.094, tunicFold) }), dye.cloth, "cloth", false),
    part(TUNIC.patch((y) => -wide(y), wide, -0.086, 0.158, 0.0055, 8, 9, (u, _v, p) =>
      0.86 + 0.14 * ease(-0.09, 0.14, p[1]) + 0.14 * tunicFold(mix(-1, 1, u), p[1])), color),
    ...straps,
    part(TUNIC.band(0.032, 0.05, 0.0075, cols), color, "cloth"),
    part(TUNIC.patch((y) => -0.34 - 0.2 * (0.02 - y), () => 0.34, -0.035, 0.012, 0.0085, 4, 2, (_u, v) => 0.8 + 0.2 * v), color),
  ];
}

/** Soft linen collar with two points. It turns around the base of the neck. */
export function collar(color: number, own: boolean): Part[] {
  const rows: [number, number][] = [[-0.026, 0.083], [-0.0245, 0.0855], [-0.008, 0.0745], [0.008, 0.052], [0.018, 0.0365], [0.021, 0.034]];
  return [
    part(sheet(18, 5, (u, v) => {
      const a = u * TURN;
      const near = Math.abs(a > Math.PI ? a - TURN : a);
      const [y, r] = rows[Math.round(v * 5)]!;
      const low = 1 - v;
      // Two points hang in front, and the collar opens between them.
      const drop = 0.022 * bell(near - 0.42, 0.24) * low - 0.02 * bell(near, 0.16) * low;
      // It rests on the shoulders, which are higher than the chest.
      const rise = 0.021 * Math.sin(a) ** 2 * low;
      return [Math.sin(a) * r * 1.02, y - drop + rise, Math.cos(a) * r * 0.9 + low * (0.007 * bell(near - 0.42, 0.45) + 0.004)];
    }, { light: (_u, v) => 1.02 - 0.2 * ease(0.55, 1, v) }), color, "cloth", own),
  ];
}

/** Arm with a bent elbow, from the wrist up to the shoulder. */
const ARM: readonly Point[] = [[0, -0.178, 0.0225], [0, -0.14, 0.0085], [0, -0.1, -0.0035], [0, -0.056, -0.003], [0, -0.03, 0], [0, -0.004, 0]];

export function sleeve(dye: Dyes, o: { rolled?: boolean; cuff?: number; color?: number } = {}): Part[] {
  // The cap rounds over the joint, so a raised arm has a shoulder too.
  const radius = (t: number): number => mix(mix(0.0265, 0.031, clamp01(t * 2)), 0.0355, ease(0.45, 0.78, t)) * Math.sqrt(1 - 0.86 * clamp01((t - 0.76) / 0.24) ** 2);
  const from = o.rolled ? 0.36 : 0;
  const parts = [
    part(sheet(9, 11, (u, v) => {
      const t = mix(from, 1, v), a = u * TURN, [, y, z] = armAt(t);
      const r = radius(t) + 0.0017 * Math.sin(t * 46 + 1.6 * Math.cos(a)) * bell(t - 0.42, 0.2) + (o.rolled ? 0.003 * (1 - v) : 0);
      return [Math.sin(a) * r, y, Math.cos(a) * r + z];
    }, { end: 0.002, light: (_u, v) => 0.84 + 0.2 * v + 0.07 * Math.sin(v * 46) * bell(v - 0.42, 0.2) }), o.color ?? dye.cloth, "cloth", o.color !== undefined),
  ];
  const [, cy, cz] = armAt(from);
  parts.push(part(sheet(9, 3, (u, v) => {
    const a = u * TURN;
    const r = ([0.0275, 0.0325, 0.0325, 0.0295] as const)[Math.round(v * 3)]! + (o.rolled ? 0.004 : 0);
    const y = mix(-0.011, 0.013, v);
    return [Math.sin(a) * r, cy + y, Math.cos(a) * r + cz - y * 0.34];
  }, { light: (_u, v) => 0.86 + 0.16 * v }), o.cuff ?? LINEN));
  if (o.rolled) {
    parts.push(part(sheet(8, 4, (u, v) => {
      const t = v * 0.4, a = u * TURN, [, y, z] = armAt(t);
      const r = mix(0.0155, 0.0225, v);
      return [Math.sin(a) * r, y, Math.cos(a) * r + z];
    }, { light: () => 0.96 }), dye.skin, "skin", false));
  }
  return parts;
}
function armAt(t: number): Point {
  // Rows of the arm are few and even, so a plain blend between them is smooth enough.
  const s = clamp01(t) * (ARM.length - 1), i = Math.min(ARM.length - 2, Math.floor(s)), f = s - i;
  return [0, mix(ARM[i]![1], ARM[i + 1]![1], f), mix(ARM[i]![2], ARM[i + 1]![2], f)];
}

/** A relaxed hand: palm towards the hip, fingers curled, thumb in front. */
export function hand(skin: number): Part[] {
  const rows: [number, number, number, number][] = [
    [-0.2285, 0.0065, 0.009, 0.042], [-0.219, 0.0098, 0.0145, 0.039], [-0.206, 0.0108, 0.017, 0.034], [-0.192, 0.0118, 0.0165, 0.029], [-0.18, 0.0118, 0.0128, 0.024], [-0.168, 0.0125, 0.0128, 0.02],
  ];
  return [
    part(sheet(8, 5, (u, v) => {
      const [y, rx, rz, z] = rows[Math.round(v * 5)]!;
      const a = (u + 1 / 16) * TURN;
      return [Math.sin(a) * rx, y, Math.cos(a) * rz + z];
    }, { start: 0.003, light: (u, v) => {
      const finger = v < 0.35 ? 0.1 * Math.cos(Math.cos(u * TURN) * 9) : 0;
      return [1.02 + finger, 0.93 + finger, 0.9 + finger];
    } }), skin, "skin", false),
    part(strand([[0, -0.186, 0.037], [0, -0.198, 0.0505], [0, -0.211, 0.0535]], (t) => 0.0062 - 0.0014 * t, () => 0.0058, [0, -0.2, 0.02], 6, 4,
      () => [1.03, 0.94, 0.91]), skin, "skin", false),
  ];
}

export function neck(skin: number): Part {
  return part(sheet(9, 3, (u, v) => {
    const a = u * TURN, r = mix(0.031, 0.0275, ease(0, 0.6, v));
    return [Math.sin(a) * r, mix(0.198, 0.272, v), Math.cos(a) * r * 0.98 - 0.002 + 0.004 * v];
  }, { light: (_u, v) => [0.94 - 0.2 * v, 0.88 - 0.24 * v, 0.84 - 0.24 * v] }), skin, "skin", false);
}

// --- Things people carry ------------------------------------------------------

/** Hangs from the hand: the handle arches over the origin. */
export function basket(): Part[] {
  const weave = (u: number, v: number): number => 0.86 + 0.2 * (Math.round(u * 14) % 2 === Math.round(v * 6) % 2 ? 1 : -1);
  return [
    part(sheet(14, 6, (u, v) => {
      const a = u * TURN, r = mix(0.05, 0.071, v ** 0.7) + (Math.round(u * 14) % 2 === Math.round(v * 6) % 2 ? 0.0022 : -0.0012);
      return [Math.sin(a) * r, mix(-0.104, -0.016, v), Math.cos(a) * r * 0.88];
    }, { start: 0, light: weave }), 0xffffff, "cloth", false),
    part(ringOf(0.0715, 0.063, 0.0068, -0.014, 16), 0xf0ddba, "cloth", false),
    part(strand([[-0.07, -0.016, 0], [-0.055, 0.032, 0], [0, 0.058, 0], [0.055, 0.032, 0], [0.07, -0.016, 0]], () => 0.0062, () => 0.0048, [0, -0.02, 0], 6, 10), 0xdcc198, "cloth", false),
    // Bread and apples under a checked cloth
    part(blob([0.04, 0.021, 0.026], [-0.014, 0.003, -0.012], [0.1, 0.5, 0.12], 0.9, 9, 5, (_u, v) => 0.75 + 0.35 * v), 0xc98743),
    part(blob([0.018, 0.017, 0.018], [0.036, 0.0, 0.016], [0, 0, 0.2], 1, 8, 5, (_u, v) => 0.8 + 0.3 * v), 0xb8352b),
    part(blob([0.017, 0.016, 0.017], [0.033, -0.002, -0.022], [0, 0, 0], 1, 8, 5, (_u, v) => 0.8 + 0.3 * v), 0xa3a83d),
    part(sheet(8, 5, (u, v) => {
      const a = mix(-0.95, 0.95, u), out = mix(0.03, 0.0745, ease(0, 0.55, v));
      return [Math.sin(a) * out - 0.004, 0.012 - 0.02 * ease(0, 0.5, v) - 0.045 * ease(0.45, 1, v) + 0.004 * Math.cos(u * 14), Math.cos(a) * out * 0.92 + 0.001];
    }, { closed: false, light: (u, v) => (Math.round(u * 8) % 2 || Math.round(v * 5) % 2 ? 0.96 : [0.82, 0.36, 0.32]) }), LINEN),
  ];
}

function ringOf(rx: number, rz: number, thick: number, y: number, cols: number): BufferGeometry {
  return sheet(cols, 6, (u, v) => {
    const a = u * TURN, b = v * TURN;
    return [Math.sin(a) * (rx + Math.cos(b) * thick), y + Math.sin(b) * thick, Math.cos(a) * (rz + Math.cos(b) * thick)];
  });
}

export function sack(): Part[] {
  const wrinkle = (u: number, v: number): number => Math.sin(u * TURN * 7) * ease(0.45, 0.85, v);
  const rows: [number, number][] = [[-0.098, 0.045], [-0.088, 0.068], [-0.045, 0.081], [0.01, 0.079], [0.052, 0.06], [0.08, 0.031], [0.09, 0.021], [0.102, 0.029], [0.118, 0.036]];
  return [
    part(sheet(14, 8, (u, v) => {
      const [y, r] = rows[Math.round(v * 8)]!;
      const a = u * TURN, w = r + 0.004 * wrinkle(u, v);
      return [Math.sin(a) * w * 0.98 + y * 0.08, y, Math.cos(a) * w * 0.84 + y * 0.1];
    }, { start: 0.004, end: -0.012, light: (u, v) => 0.8 + 0.26 * v + 0.1 * wrinkle(u, v) }), 0xffffff, "cloth", false),
    part(ringOf(0.0245, 0.0215, 0.0058, 0.0895, 10), 0x7c5c3e),
  ];
}

export function satchel(): Part[] {
  return [
    part(blob([0.026, 0.05, 0.062], [0, -0.062, 0], [0, 0, 0], 0.45, 10, 7, (_u, v) => 0.8 + 0.22 * v), 0xffffff, "metal", false),
    part(blob([0.029, 0.026, 0.0645], [0, -0.035, 0], [0, 0, 0], 0.45, 10, 5), 0xd8c6ab, "metal", false),
    part(strand([[0, -0.03, -0.052], [0, 0.006, -0.03], [0, 0.016, 0], [0, 0.006, 0.03], [0, -0.03, 0.052]], () => 0.0062, () => 0.0032, [0, -0.06, 0], 6, 8), 0xc9b494, "metal", false),
    ...[-1, 1].map((side) => part(blob([0.031, 0.009, 0.007], [0, -0.058, side * 0.03], [0, 0, 0], 0.5, 8, 4), BRASS, "metal")),
  ];
}

export function lantern(): Part[] {
  const IRON = 0x4b4238;
  const post = (k: number): Part => {
    const a = (k / 4) * TURN + TURN / 8;
    return part(strand([[Math.sin(a) * 0.036, -0.094, Math.cos(a) * 0.036], [Math.sin(a) * 0.036, -0.02, Math.cos(a) * 0.036]], () => 0.0035, () => 0.0035, [0, -0.05, 0], 4, 1), IRON, "metal", false);
  };
  return [
    part(sheet(8, 4, (u, v) => {
      const a = u * TURN, r = 0.026 + 0.007 * Math.sin(Math.PI * v);
      return [Math.sin(a) * r, mix(-0.092, -0.022, v), Math.cos(a) * r];
    }, { start: 0, end: 0 }), 0xffffff, "metal", false),
    ...[0, 1, 2, 3].map(post),
    part(sheet(8, 3, (u, v) => {
      const a = u * TURN + TURN / 16, r = ([0.045, 0.046, 0.022, 0.012] as const)[Math.round(v * 3)]!;
      return [Math.sin(a) * r, ([-0.025, -0.02, 0.0, 0.008] as const)[Math.round(v * 3)]!, Math.cos(a) * r];
    }, { start: 0, end: 0.004 }), IRON, "metal", false),
    part(blob([0.044, 0.007, 0.044], [0, -0.098, 0], [0, 0, 0], 0.7, 8, 4), IRON, "metal", false),
    part(strand([[-0.012, 0.004, 0], [-0.01, 0.02, 0], [0, 0.027, 0], [0.01, 0.02, 0], [0.012, 0.004, 0]], () => 0.0026, () => 0.0026, [0, 0.005, 0], 4, 6), IRON, "metal", false),
  ];
}

/** Moves finished parts up or down to another joint. */
export function lifted(parts: Part[], by: number): Part[] {
  for (const { geo } of parts) geo.translate(0, by, 0);
  return parts;
}
