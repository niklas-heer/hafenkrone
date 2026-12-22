import type { BufferGeometry } from "#island-scene";
import { bell, blob, clamp01, type Dye, ease, Garment, mirrored, mix, type Part, type Point, sheet, strand, type Stuff, TURN } from "./figureSculpt.ts";

// Clothes, limbs and carried goods for every person on the island. All shapes
// hang from the same joints: legs from the hip, arms from the shoulder.
// The build is a comic one, with a deep chest, thick forearms and heavy boots.
// The wardrobe is that of a harbour town in the age of steam.

export const LINEN = 0xefe4cc;
const BOOT = 0x4a3021;
const BRASS = 0xd9a548;

export const part = (geo: BufferGeometry, color: Dye | number, stuff: Stuff = "cloth"): Part => ({ geo, color, stuff });
export const pin = (at: Point, r = 0.006, color = BRASS): Part => part(blob([r, r, r * 0.6], at, [0, 0, 0], 1, 6, 4), color, "metal");

/** Limbs are sculpted for the wearer's left side, which is +X, and mirrored for the other. */
export type Side = 1 | -1;
const forSide = (side: Side, parts: Part[]): Part[] => (side === 1 ? parts : mirrored(parts));

/** Folds with a sharp ridge and a wide valley, as heavy cloth falls. */
const pleat = (a: number): number => 1.35 * (1 - Math.abs(Math.sin(a / 2))) ** 1.4 - 0.5;

// --- Legs ---------------------------------------------------------------------

type Path = readonly (readonly [y: number, x: number, z: number, r: number])[];
function limbAt(path: Path, t: number): readonly [y: number, x: number, z: number, r: number] {
  const s = clamp01(t) * (path.length - 1), i = Math.min(path.length - 2, Math.floor(s)), f = s - i;
  const [a, b] = [path[i]!, path[i + 1]!];
  return [mix(a[0], b[0], f), mix(a[1], b[1], f), mix(a[2], b[2], f), mix(a[3], b[3], f)];
}

const TROUSER: Path = [
  [-0.2, 0.0085, -0.003, 0.0365], [-0.178, 0.0085, -0.001, 0.039], [-0.15, 0.008, 0.002, 0.0375], [-0.115, 0.007, 0.007, 0.0385],
  [-0.075, 0.003, 0.004, 0.0435], [-0.035, 0, 0.001, 0.0475], [0.002, -0.002, 0, 0.0455], [0.028, -0.004, -0.002, 0.036],
];
const TOE_OUT = 0.24;

/** Wide trousers with turned-up hems over heavy boots. */
export function leg(side: Side, boot = BOOT): Part[] {
  const crease = (a: number, y: number): number =>
    0.0024 * Math.sin(y * 190 + 1.7 * Math.cos(a)) * bell(y + 0.172, 0.034) + 0.0017 * Math.sin(y * 150 - 2 * Math.cos(a - 0.6)) * bell(y + 0.105, 0.028);
  const foot = (x: number, y: number, z: number): Point =>
    [0.0085 + x * Math.cos(TOE_OUT) + z * Math.sin(TOE_OUT), y, -x * Math.sin(TOE_OUT) + z * Math.cos(TOE_OUT)];
  // z, half width, height, middle
  const shoe: [number, number, number, number][] = [
    [-0.038, 0.014, 0.014, -0.25], [-0.028, 0.0255, 0.027, -0.243], [-0.004, 0.029, 0.034, -0.238], [0.02, 0.029, 0.029, -0.243],
    [0.042, 0.031, 0.0225, -0.248], [0.064, 0.03, 0.019, -0.251], [0.078, 0.02, 0.013, -0.255], [0.083, 0.009, 0.007, -0.258],
  ];
  return forSide(side, [
    part(sheet(12, 9, (u, v) => {
      const a = u * TURN, [y, x, z, r] = limbAt(TROUSER, v), w = r + crease(a, y);
      // Thighs are deep, so they run on into the seat.
      return [Math.sin(a) * w + x, y, Math.cos(a) * w * mix(1.06, 1.42, ease(-0.1, -0.012, y)) + z];
    }, { end: 0.004, light: (u, v, p) => (0.86 + 0.16 * v) * (1 + 26 * crease(u * TURN, p[1])) * (1 - 0.2 * bell(Math.sin(u * TURN) + 1, 0.5)) }), "legs"),
    // Turned-up hem
    part(sheet(12, 4, (u, v) => {
      const a = u * TURN, r = [0.0365, 0.0415, 0.0425, 0.0415, 0.0365][Math.round(v * 4)]!;
      return [Math.sin(a) * r + 0.0085, mix(-0.207, -0.186, v) + 0.0012 * Math.sin(3 * a), Math.cos(a) * r * 1.05 - 0.002];
    }, { light: (_u, v) => 1.02 + 0.14 * v }), "legs"),
    part(sheet(10, 2, (u, v) => {
      const a = u * TURN, r = 0.0275 + 0.002 * v;
      return foot(Math.sin(a) * r, mix(-0.232, -0.192, v), Math.cos(a) * r * 1.05 - 0.004);
    }, { light: () => 0.82 }), boot, "metal"),
    part(sheet(12, 7, (u, v) => {
      const [z, w, h, y] = shoe[Math.round(v * 7)]!, a = u * TURN;
      return foot(Math.sin(a) * w, Math.max(-0.2655, y + Math.cos(a) * h), z);
    }, { start: 0.004, end: 0.004, light: (u, _v, p) => mix(0.72, 1.1, ease(-0.268, -0.226, p[1])) * (1 + 0.12 * bell(Math.sin(u * TURN), 0.3)) }), boot, "metal"),
    // Laces
    ...[0.012, 0.024, 0.035].map((z, i) => {
      const y = -0.2115 - i * 0.0068;
      return part(strand([foot(-0.014, y - 0.004, z - 0.001), foot(0, y, z + 0.0015), foot(0.014, y - 0.004, z - 0.001)], () => 0.0021, () => 0.0018, foot(0, -0.25, z), 4, 3), 0xb99a68);
    }),
    // Thick sole with a heel
    part(sheet(12, 3, (u, v) => {
      const a = u * TURN, [y, r] = ([[-0.272, 0.97], [-0.2715, 1], [-0.263, 1], [-0.262, 0.9]] as const)[Math.round(v * 3)]!;
      const z = Math.cos(a) * 0.0625 + 0.0225;
      return foot(Math.sin(a) * mix(0.0275, 0.0325, clamp01(z / 0.05)) * r, y, z * r);
    }, { start: 0, end: 0 }), 0x2a1a12),
  ]);
}

// --- Upper body ---------------------------------------------------------------

/** Arms and shadowed creases keep the sides dark, and light falls from above. */
function daylight(hem: number, wave: (angle: number, y: number) => number, depth = 0.26) {
  return (u: number, _v: number, p: Point): number => {
    const a = u * TURN;
    const fall = 0.8 + 0.24 * clamp01((p[1] - hem) / (0.2 - hem));
    const arm = 0.22 * ease(0.62, 0.95, Math.abs(Math.sin(a))) * bell(p[1] - 0.115, 0.075);
    return fall * (1 - arm) * (1 + depth * wave(a, p[1]));
  };
}
const heights = (...y: number[]): number[] => y;

/** Seat of the trousers. The legs turn inside it. */
const SEAT = new Garment([[-0.03, 0.046, 0.043, -0.002], [-0.02, 0.066, 0.056, -0.002], [0.002, 0.0875, 0.067, -0.001], [0.025, 0.0885, 0.069, 0.001], [0.052, 0.085, 0.067, 0.003], [0.066, 0.083, 0.066, 0.004]]);
const seat = (): Part[] => [
  part(SEAT.shell(16, heights(-0.03, -0.02, 0.002, 0.025, 0.052, 0.066), {
    start: 0.004, light: (_u, v) => 0.84 + 0.14 * v,
  }), "legs"),
];
const waistband = (): Part[] => [part(SEAT.band(0.046, 0.068, 0.0035, 18, () => 0.92), "legs")];

const shirtFold = (a: number, y: number): number =>
  Math.sin(9 * a + 0.6) * bell(y - 0.062, 0.022) + 0.55 * Math.sin(y * 95 + 2.6 * Math.cos(a) + a) * bell(y - 0.1, 0.05) * Math.abs(Math.sin(a));
/** A shirt that blouses over the waistband. */
const SHIRT = new Garment([
  [0.052, 0.084, 0.068, 0.004], [0.066, 0.0955, 0.081, 0.006], [0.09, 0.099, 0.085, 0.006], [0.125, 0.103, 0.083, 0.004], [0.158, 0.1035, 0.075, 0.001],
  [0.18, 0.0985, 0.063, -0.001], [0.197, 0.081, 0.051, -0.003], [0.211, 0.052, 0.043, -0.003], [0.222, 0.038, 0.038, -0.003],
], (a, y) => 0.0036 * shirtFold(a, y));
const SHIRT_ROWS = heights(0.052, 0.058, 0.066, 0.078, 0.092, 0.11, 0.128, 0.146, 0.164, 0.18, 0.189, 0.198, 0.211, 0.222);

/** Bare throat and chest in the open neck. */
const throat = (on: Garment, low: number, wide: number, high = 0.222, off = 0.0022): Part =>
  part(on.patch((y) => -wide * ease(low - 0.008, high, y), (y) => wide * ease(low - 0.008, high, y), low, high, off, 6, 5,
    (u, v) => [0.96 - 0.1 * v, 0.88 - 0.12 * v - 0.08 * bell(u - 0.5, 0.12), 0.84 - 0.12 * v - 0.08 * bell(u - 0.5, 0.12)]), "skin", "skin");

/** `low` is where its buttons start to show, for example above an apron. */
function shirt(low = 0.064): Part[] {
  return [
    part(SHIRT.shell(20, SHIRT_ROWS, { light: daylight(0.03, shirtFold, 0.17) }), "shirt"),
    part(SHIRT.patch(() => -0.085, () => 0.085, low, 0.186, 0.0026, 2, 6, (u) => 0.9 + 0.12 * Math.sin(u * Math.PI)), "shirt"),
    ...[0.085, 0.112, 0.139, 0.165].filter((y) => y > low).map((y) => pin(SHIRT.at(0, y, 0.0035), 0.0036, 0xd8c9a8)),
    throat(SHIRT, 0.182, 0.5),
  ];
}

function braces(on: Garment, color: number, off = 0.0028): Part[] {
  return [1, -1].flatMap((side) => {
    const path = [
      SEAT.at(side * 0.52, 0.056, 0.006), on.at(side * 0.5, 0.085, off + 0.001), on.at(side * 0.5, 0.125, off), on.at(side * 0.62, 0.165, off), on.at(side * 1.0, 0.192, off + 0.002),
      on.at(side * 1.75, 0.196, off + 0.002), on.at(side * 2.5, 0.17, off), on.at(side * 2.95, 0.12, off), on.at(side * 3.3, 0.078, off + 0.001), SEAT.at(side * 3.42, 0.056, 0.006),
    ];
    return [
      part(strand(path, () => 0.0082, () => 0.0022, [0, 0.1, 0], 6, 20, (u) => 0.9 + 0.16 * Math.cos(u * TURN * 2)), color, "metal"),
      pin(SEAT.at(side * 0.52, 0.057, 0.0095), 0.0052),
    ];
  });
}

/** A labourer: shirt, braces and high trousers. */
export const labourer = (): Part[] => [...seat(), ...waistband(), ...shirt(), ...braces(SHIRT, 0x6d4526)];

/** Waistcoat over a linen shirt, with a sash around the waist. */
export function waistcoat(): Part[] {
  const gap = (y: number): number => 0.05 + 0.62 * ease(0.1, 0.205, y) + 0.3 * ease(0.062, 0.03, y);
  const off = 0.0072;
  const VEST = new Garment([[0.022, 0.0955, 0.078, 0.004], [0.052, 0.0935, 0.079, 0.005], [0.09, 0.098, 0.084, 0.006], [0.125, 0.102, 0.083, 0.004], [0.158, 0.1, 0.076, 0.001], [0.184, 0.0885, 0.062, -0.001], [0.203, 0.064, 0.049, -0.003]]);
  const cut = (a: number, y: number): number => daylight(0.01, () => 0)(a / TURN, 0, [0, y, 0]);
  return [
    ...seat(), ...shirt(),
    part(VEST.shell(22, heights(0.022, 0.036, 0.052, 0.07, 0.09, 0.108, 0.125, 0.142, 0.158, 0.172, 0.186, 0.203), { off, open: gap, light: (u, _v, p) => cut(u * TURN, p[1]) }), "cloth"),
    // Turned lapels and a pocket on each side
    ...[1, -1].flatMap((side) => [
      part(VEST.patch((y) => side * (gap(y) - 0.02), (y) => side * (gap(y) + 0.34 * bell(y - 0.165, 0.04) + 0.02), 0.105, 0.2, off + 0.003, 3, 6, () => 1.16), "cloth"),
      part(VEST.patch(() => side * 0.62, () => side * 0.98, 0.062, 0.071, off + 0.0022, 3, 1, () => 1.14), "cloth"),
    ]),
    ...[0.05, 0.068, 0.086, 0.104].map((y) => pin(VEST.at(0.1, y, off + 0.002), 0.0045)),
  ];
}

const coatFold = (a: number, y: number): number => pleat(6 * a + 0.4) * ease(0.02, -0.14, y);
const COAT_HEM = -0.15;
/** A frock coat cut for a well-fed owner. */
const COAT = new Garment(
  [[COAT_HEM, 0.129, 0.12, -0.004], [-0.09, 0.119, 0.106, -0.002], [-0.03, 0.105, 0.092, 0.002], [0.02, 0.098, 0.088, 0.007], [0.06, 0.1005, 0.093, 0.011], [0.1, 0.105, 0.092, 0.009],
    [0.14, 0.108, 0.082, 0.004], [0.17, 0.106, 0.069, 0], [0.187, 0.0975, 0.058, -0.002], [0.202, 0.077, 0.05, -0.003], [0.217, 0.046, 0.043, -0.003]],
  (a, y) => 0.0105 * coatFold(a, y),
);

/** Frock coat, waistcoat and watch chain. */
export function coat(waistcoatColor: Dye | number = "trim", trim: Dye | number = "cloth"): Part[] {
  const gap = (y: number): number => 0.34 + 0.22 * bell(y - 0.055, 0.06) + 0.3 * ease(0.02, COAT_HEM, y) + 0.2 * ease(0.15, 0.2, y);
  const rows = heights(COAT_HEM, -0.13, -0.095, -0.06, -0.025, 0.01, 0.04, 0.07, 0.1, 0.13, 0.155, 0.175, 0.19, 0.207, 0.219);
  const chain = [COAT.at(-0.42, 0.062, 0.0015), COAT.at(-0.24, 0.043, 0.003), COAT.at(-0.06, 0.048, 0.003), COAT.at(0.02, 0.069, 0.002)];
  const point = (u: number): number => 0.014 * bell(Math.abs(u - 0.5) - 0.13, 0.1);
  return [
    ...seat(),
    part(COAT.patch(() => -0.95, () => 0.95, 0.008, 0.165, -0.0045, 12, 9, (u, v) => (0.84 + 0.2 * v) * (1 - 0.8 * Math.max(0, Math.abs(u - 0.5) - 0.18)) * (1 - 0.3 * bell(u - 0.5, 0.02)), point), waistcoatColor),
    part(COAT.patch((y) => -0.02 - 0.6 * ease(0.125, 0.2, y), (y) => 0.02 + 0.6 * ease(0.125, 0.2, y), 0.13, 0.216, -0.0025, 6, 5, () => 0.98), LINEN),
    ...[0.022, 0.045, 0.068, 0.091, 0.114].map((y) => pin(COAT.at(0.055, y, -0.0025), 0.0045)),
    part(strand(chain, () => 0.0021, () => 0.0021, [0, 0.05, 0], 5, 12, (_u, v) => 0.85 + 0.3 * Math.abs(Math.sin(v * 38))), BRASS, "metal"),
    part(COAT.shell(26, rows, { open: gap, light: daylight(COAT_HEM, coatFold, 0.34) }), "cloth"),
    part(COAT.shell(26, [COAT_HEM, -0.13, -0.095, -0.06, -0.025], { open: gap, off: -0.003, inside: true, light: (_u, v) => 0.5 - 0.25 * v }), 0x7a5b45),
    ...[1, -1].flatMap((side) => {
      const edge = (more: number) => (y: number): number => side * (gap(y) + more);
      return [
        part(COAT.patch(edge(-0.025), (y) => side * (gap(y) + 0.46 * bell(y - 0.168, 0.036) + 0.03), 0.078, 0.2, 0.0058, 4, 8, (u, v) => (0.98 + 0.16 * v) * (1 - 0.12 * bell(u, 0.2))), trim),
        part(COAT.patch(() => side * 1.0, () => side * 1.52, -0.022, -0.004, 0.005, 5, 1, () => 1.1), "cloth"),
        ...[0.03, 0.06].map((y) => pin(COAT.at(side * (gap(y) + 0.11), y, 0.003), 0.0052)),
      ];
    }),
    // Collar that stands up behind the neck
    part(sheet(14, 4, (u, v) => {
      const a = mix(0.62, TURN - 0.62, u), r = [0.05, 0.0465, 0.0475, 0.056, 0.0615][Math.round(v * 4)]!;
      return [Math.sin(a) * r * 1.06, [0.204, 0.221, 0.229, 0.224, 0.209][Math.round(v * 4)]! + 0.004 * -Math.cos(a), Math.cos(a) * r - 0.003];
    }, { closed: false, light: (_u, v) => 0.92 + 0.2 * v }), trim),
  ];
}

const JACKET = new Garment(
  [[-0.024, 0.1015, 0.082, 0.002], [0.01, 0.099, 0.083, 0.004], [0.05, 0.098, 0.085, 0.006], [0.09, 0.102, 0.086, 0.006], [0.13, 0.1065, 0.083, 0.003], [0.162, 0.107, 0.074, 0], [0.184, 0.0985, 0.061, -0.002], [0.201, 0.077, 0.051, -0.003], [0.217, 0.046, 0.043, -0.003]],
  (a, y) => 0.0028 * Math.sin(y * 85 + 2 * Math.cos(a)) * bell(y - 0.06, 0.05) * Math.abs(Math.sin(a)),
);

/** A sailor's double-breasted jacket. */
export function jacket(): Part[] {
  const rows = heights(-0.024, -0.02, 0.01, 0.03, 0.05, 0.07, 0.09, 0.11, 0.13, 0.148, 0.165, 0.185, 0.204, 0.217);
  return [
    ...seat(),
    part(JACKET.shell(20, rows, { light: daylight(-0.05, () => 0) }), "cloth"),
    part(JACKET.band(-0.026, -0.012, 0.0028, 20, () => 0.84), "cloth"),
    // The front laps over to the wearer's right
    part(JACKET.patch(() => -0.36, (y) => 0.46 + 0.2 * ease(0.1, 0.18, y), -0.025, 0.178, 0.0036, 6, 9, (u, v) => (0.86 + 0.2 * v) * (1 + 0.08 * bell(u, 0.12))), "cloth"),
    ...[0.012, 0.05, 0.088, 0.126].flatMap((y) => [pin(JACKET.at(-0.22, y, 0.006), 0.0066), pin(JACKET.at(0.27, y, 0.006), 0.0066)]),
    ...[1, -1].map((side) => part(JACKET.patch((y) => side * (0.02 + 0.55 * ease(0.15, 0.21, y)), (y) => side * (0.4 + 0.62 * ease(0.14, 0.18, y)), 0.142, 0.2, 0.0072, 5, 5, (_u, v) => 1.0 + 0.16 * v), "cloth")),
    ...[1, -1].map((side) => part(JACKET.patch(() => side * 0.78, () => side * 1.22, 0.012, 0.026, 0.0045, 4, 1, () => 1.14), "cloth")),
    part(sheet(14, 4, (u, v) => {
      const a = mix(0.5, TURN - 0.5, u), r = [0.052, 0.0485, 0.05, 0.06, 0.068][Math.round(v * 4)]!;
      return [Math.sin(a) * r * 1.08, [0.2, 0.219, 0.227, 0.221, 0.203][Math.round(v * 4)]!, Math.cos(a) * r - 0.003];
    }, { closed: false, light: (_u, v) => 0.92 + 0.2 * v }), "cloth"),
  ];
}

const apronFold = (a: number, y: number): number => Math.sin(8 * a + 0.4) * ease(0.04, -0.1, y);
const APRON = new Garment([[-0.125, 0.112, 0.108, 0.004], [-0.06, 0.106, 0.096, 0.003], [0, 0.098, 0.084, 0.003], [0.045, 0.092, 0.077, 0.004], [0.062, 0.0925, 0.0785, 0.005]], (a, y) => 0.0042 * apronFold(a, y));

/** Shirt under a craftsman's bib apron. */
export function craftsman(color: Dye | number = "cloth"): Part[] {
  const wide = (y: number): number => mix(1.35, 1.12, ease(0.05, -0.12, y));
  const bib = (y: number): number => mix(0.74, 0.5, ease(0.06, 0.16, y));
  return [
    ...seat(), ...shirt(0.152),
    part(SHIRT.patch((y) => -bib(y), bib, 0.05, 0.162, 0.0062, 8, 7, (_u, v) => 0.9 + 0.14 * v), color),
    part(SHIRT.patch((y) => -bib(y), bib, 0.152, 0.163, 0.0078, 8, 1, () => 1.12), color),
    part(APRON.patch((y) => -wide(y), wide, -0.125, 0.062, 0.0025, 18, 8, (u, v, p) => (0.8 + 0.18 * v) * (1 + 0.14 * apronFold(mix(-1.2, 1.2, u), p[1]))), color),
    // The back of a thick apron shows at its sides
    part(APRON.patch((y) => -wide(y), wide, -0.125, 0.03, -0.0005, 18, 4, () => 0.42), color),
    part(APRON.patch(() => -0.42, () => 0.5, -0.058, -0.004, 0.0056, 7, 3, (_u, v) => 0.92 + 0.22 * ease(0.7, 1, v)), color),
    part(APRON.band(0.044, 0.062, 0.0055, 20, () => 0.8), color),
    ...[1, -1].map((side) => part(strand(
      [SHIRT.at(side * 0.46, 0.16, 0.006), SHIRT.at(side * 0.7, 0.188, 0.005), SHIRT.at(side * 1.5, 0.203, 0.005), SHIRT.at(side * 2.5, 0.19, 0.004), SHIRT.at(side * 3.0, 0.13, 0.004), SHIRT.at(side * 3.3, 0.07, 0.006)],
      () => 0.0072, () => 0.0024, [0, 0.12, 0], 6, 12), color)),
  ];
}

const SKIRT_HEM = -0.246;
const skirtFold = (a: number, y: number): number => (0.75 * pleat(9 * a + 0.7) + 0.3 * Math.sin(5 * a + 1.9)) * ease(0.045, -0.12, y);
const bust = (a: number, y: number): number => bell(y - 0.124, 0.03) * (bell(a - 0.42, 0.42) + bell(a + 0.42, 0.42) + bell(a - TURN + 0.42, 0.42) + bell(a - TURN - 0.42, 0.42));
/** A fitted bodice over a full skirt. */
const DRESS = new Garment(
  [[SKIRT_HEM, 0.136, 0.13, -0.004], [-0.17, 0.127, 0.118, -0.004], [-0.09, 0.118, 0.106, -0.003], [-0.025, 0.1085, 0.093, -0.002], [0.012, 0.0965, 0.08, -0.001], [0.036, 0.0715, 0.0605, 0], [0.054, 0.065, 0.0545, 0.001], [0.08, 0.07, 0.058, 0.002],
    [0.118, 0.081, 0.0645, 0.003], [0.15, 0.087, 0.061, 0.001], [0.175, 0.087, 0.0535, -0.001], [0.192, 0.073, 0.046, -0.003], [0.207, 0.045, 0.038, -0.003], [0.22, 0.034, 0.034, -0.003]],
  (a, y) => 0.019 * skirtFold(a, y) + 0.0105 * bust(a, y),
);
const SKIRT_ROWS = heights(SKIRT_HEM, -0.225, -0.19, -0.15, -0.11, -0.07, -0.035, -0.008, 0.012, 0.026, 0.038, 0.052);
const BODICE_ROWS = heights(0.05, 0.065, 0.08, 0.098, 0.112, 0.126, 0.14, 0.155, 0.168, 0.18, 0.195, 0.212, 0.224);

const skirt = (color: Dye): Part[] => [
  part(DRESS.shell(40, SKIRT_ROWS, { light: daylight(SKIRT_HEM, skirtFold, 0.42) }), color),
  part(DRESS.patch(() => 0, () => TURN, SKIRT_HEM + 0.018, SKIRT_HEM + 0.03, 0.0024, 40, 1, () => 0.66), color),
];

/** A short apron tied at the back. */
function apron(color: Dye | number, hem: number, wide = 0.92): Part[] {
  const reach = (y: number): number => mix(0.62, wide, ease(0.05, -0.08, y));
  const frill = (u: number): number => Math.cos(u * 15 * TURN);
  const bow = [1, -1].flatMap((side) => [
    part(strand([[0, 0.044, -0.06], [side * 0.026, 0.06, -0.075], [side * 0.038, 0.041, -0.076], [side * 0.004, 0.042, -0.066]],
      (t) => 0.004 + 0.0105 * Math.sin(Math.PI * t), () => 0.0028, [0, 0.04, 0], 6, 7), color),
    part(strand([[0, 0.042, -0.064], [side * 0.014, -0.005, -0.094], [side * 0.026, -0.075, -0.122]], (t) => 0.0045 + 0.0075 * t, () => 0.002, [0, -0.02, 0], 6, 6), color),
  ]);
  return [
    part(DRESS.patch((y) => -reach(y), reach, hem, 0.046, 0.0045, 18, 8, (u, v, p) => (0.88 + 0.12 * v) * (1 + 0.14 * skirtFold(mix(-reach(p[1]), reach(p[1]), u), p[1]))), color),
    part(DRESS.patch(() => -wide, () => wide, hem - 0.012, hem + 0.002, 0.006, 40, 1, (u) => 0.95 + 0.12 * frill(u), (u) => 0.002 * frill(u)), color),
    part(DRESS.band(0.037, 0.06, 0.0045, 18), color),
    ...bow,
  ];
}

/** Bodice, full skirt and a linen apron. */
export const dress = (): Part[] => [
  ...skirt("cloth"),
  part(DRESS.shell(22, BODICE_ROWS, { light: daylight(-0.05, bust, 0.05) }), "cloth"),
  throat(DRESS, 0.168, 0.85),
  // Linen edge around the neckline
  ...[1, -1].map((side) => part(strand([DRESS.at(0, 0.166, 0.003), DRESS.at(side * 0.42, 0.176, 0.004), DRESS.at(side * 0.76, 0.196, 0.004), DRESS.at(side * 1.0, 0.213, 0.004)], () => 0.0042, () => 0.003, [0, 0.15, 0], 5, 7), LINEN)),
  ...[0.075, 0.092, 0.109, 0.126, 0.143].map((y) => pin(DRESS.at(0, y, 0.0015), 0.0036)),
  ...apron(LINEN, -0.155),
];

/** Linen blouse, laced bodice, and a skirt of another colour. */
export function blouse(): Part[] {
  const open = (y: number): number => 0.13 + 0.2 * ease(0.06, 0.14, y);
  const laces = [0.066, 0.082, 0.098, 0.114, 0.13].map((y, i) => {
    const w = open(y) + 0.05, lean = i % 2 ? 0.006 : -0.006;
    return part(strand([DRESS.at(-w, y - lean, 0.0072), DRESS.at(0, y, 0.0075), DRESS.at(w, y + lean, 0.0072)], () => 0.002, () => 0.0018, [0, y, 0], 4, 4), 0x5d2f24);
  });
  return [
    ...skirt("legs"),
    part(DRESS.shell(24, BODICE_ROWS, { off: 0.0015, light: (u, v, p) => daylight(-0.05, bust, 0.05)(u, v, p) * (1 + 0.08 * Math.sin(u * TURN * 14) * ease(0.13, 0.18, p[1])) }), "shirt"),
    throat(DRESS, 0.166, 1.0, 0.222, 0.0036),
    part(strand([DRESS.at(-1.3, 0.214, 0.005), DRESS.at(-0.9, 0.196, 0.0055), DRESS.at(-0.42, 0.174, 0.0055), DRESS.at(0, 0.165, 0.005), DRESS.at(0.42, 0.174, 0.0055), DRESS.at(0.9, 0.196, 0.0055), DRESS.at(1.3, 0.214, 0.005)],
      () => 0.0055, () => 0.0036, [0, 0.15, 0], 5, 16, (_u, v) => 0.94 + 0.12 * Math.sin(v * 70)), "shirt"),
    part(DRESS.shell(22, heights(0.036, 0.05, 0.065, 0.08, 0.098, 0.112, 0.126, 0.14), { off: 0.0058, open, light: daylight(-0.05, bust, 0.05) }), "cloth"),
    ...[1, -1].map((side) => part(strand([DRESS.at(side * 0.6, 0.118, 0.0045), DRESS.at(side * 0.7, 0.15, 0.0065), DRESS.at(side * 0.95, 0.182, 0.006), DRESS.at(side * 1.5, 0.197, 0.006), DRESS.at(side * 2.2, 0.182, 0.006), DRESS.at(side * 2.5, 0.15, 0.0065), DRESS.at(side * 2.6, 0.118, 0.0045)],
      () => 0.0088, () => 0.0024, [0, 0.13, 0], 6, 10), "cloth")),
    ...laces,
    ...apron("trim", -0.175, 0.8),
  ];
}

const shawlFold = (a: number, y: number): number => (0.6 * Math.sin(7 * a + 1) + 0.4 * pleat(11 * a)) * ease(0.2, 0.08, y);
const SHAWL = new Garment(
  [[-0.03, 0.138, 0.118, -0.012], [0.05, 0.148, 0.102, -0.008], [0.1, 0.15, 0.092, -0.004], [0.145, 0.146, 0.081, -0.002], [0.174, 0.131, 0.069, -0.002], [0.193, 0.099, 0.056, -0.003], [0.206, 0.064, 0.047, -0.003], [0.216, 0.046, 0.042, -0.003]],
  (a, y) => 0.0072 * shawlFold(a, y), 0.94,
);

/** A plain dress under a big woollen shawl. */
export function shawl(): Part[] {
  const low = (a: number): number => {
    const back = Math.abs(a - Math.PI);
    return mix(mix(-0.03, 0.088, ease(0, 1.35, back)), 0.075, ease(2.4, 3, back));
  };
  return [
    ...skirt("cloth"),
    part(DRESS.shell(18, heights(0.05, 0.08, 0.112, 0.14, 0.17, 0.195, 0.212, 0.224), { light: daylight(-0.05, bust, 0.05) }), "cloth"),
    part(DRESS.band(0.036, 0.058, 0.004, 18, () => 0.72), "cloth"),
    throat(DRESS, 0.186, 0.7),
    part(sheet(30, 9, (u, v) => {
      const a = u * TURN;
      return SHAWL.at(a, mix(low(a), 0.214 - 0.026 * bell(Math.min(a, TURN - a), 0.5), v), 0.002);
    }, { light: (u, v, p) => (0.84 + 0.2 * v) * (1 + 0.2 * shawlFold(u * TURN, p[1])) * (v < 0.16 ? 1.24 : 1) }), "trim"),
    // The ends cross in front and hang loose
    ...[1, -1].map((side) => {
      const lift = side === 1 ? 0.0085 : 0.0035;
      return part(strand([SHAWL.at(side * 0.95, 0.194, lift - 0.002), SHAWL.at(side * 0.5, 0.166, lift), SHAWL.at(0, 0.127, lift + 0.002), SHAWL.at(side * -0.4, 0.082, lift + 0.001), SHAWL.at(side * -0.62, 0.036, lift + 0.002)],
        (t) => 0.012 + 0.02 * ease(0.1, 0.8, t) - 0.024 * ease(0.86, 1, t), () => 0.0048, [0, 0.1, 0], 10, 12, (u, v) => (side === 1 ? 1.04 : 0.86) * (0.94 + 0.12 * Math.sin(u * TURN * 3 + v * 3))), "trim");
    }),
    pin(SHAWL.at(0, 0.127, 0.0165), 0.0066),
  ];
}

// --- Around the neck ----------------------------------------------------------

export type Neckwear = "kerchief" | "collar" | "cravat";
/** Turns around the base of the neck, which is the origin. */
export function neckwear(kind: Neckwear): Part[] {
  const turned = (color: Dye | number, open: number, reach: number): Part => part(sheet(20, 5, (u, v) => {
    const a = mix(open, TURN - open, u), near = Math.min(a, TURN - a);
    const [y, r] = ([[0.004, 0.0385], [0.0165, 0.0385], [0.019, 0.0405], [0.009, 0.05], [-0.003, 0.058], [-0.0075, 0.06]] as const)[Math.round(v * 5)]!;
    const tip = ease(0.4, 1, v) * bell(near - open, 0.42);
    return [Math.sin(a) * r * 1.05, y - tip * reach, Math.cos(a) * r - 0.003 + tip * 0.012];
  }, { closed: false, light: (_u, v) => 0.86 + 0.18 * v }), color);
  switch (kind) {
    case "kerchief": return [
      turned("shirt", 0.34, 0.012),
      part(sheet(20, 6, (u, v) => {
        const a = u * TURN, b = v * TURN, front = bell(Math.min(a, TURN - a), 0.8);
        const thick = 0.0085 + 0.0035 * front + 0.0012 * Math.sin(5 * a + 2 * b);
        return [Math.sin(a) * (0.043 + Math.cos(b) * thick), 0.008 - 0.012 * front + Math.sin(b) * thick * 1.15, Math.cos(a) * (0.041 + Math.cos(b) * thick) - 0.002 + 0.006 * front];
      }, { light: (u, v) => 0.92 + 0.12 * Math.sin(u * TURN * 5 + v * TURN * 2) }), "trim"),
      part(blob([0.0115, 0.0095, 0.0095], [0.002, -0.012, 0.057], [0.3, 0, 0.2], 0.85, 8, 5), "trim"),
      part(strand([[0.002, -0.014, 0.06], [0.013, -0.034, 0.071], [0.017, -0.06, 0.081]], (t) => 0.0055 + 0.0075 * t, () => 0.0032, [0, -0.03, 0], 6, 5, (_u, v) => 1.04 - 0.14 * v), "trim"),
      part(strand([[0.0, -0.014, 0.06], [-0.01, -0.03, 0.071], [-0.016, -0.05, 0.08]], (t) => 0.0055 + 0.0065 * t, () => 0.0032, [0, -0.03, 0], 6, 5, (_u, v) => 0.96 - 0.14 * v), "trim"),
    ];
    case "collar": return [turned("shirt", 0.3, 0.015)];
    case "cravat": return [
      part(sheet(16, 3, (u, v) => {
        const a = u * TURN, r = [0.0425, 0.0405, 0.0395, 0.0385][Math.round(v * 3)]!;
        return [Math.sin(a) * r, mix(-0.004, 0.027, v) - 0.004 * Math.cos(a), Math.cos(a) * r - 0.001];
      }), LINEN),
      ...[1, -1].map((side) => part(strand([[0, 0, 0.046], [side * 0.016, 0.0065, 0.05], [side * 0.028, 0.001, 0.047]], (t) => 0.004 + 0.0075 * t, () => 0.0036, [0, 0, 0], 6, 5), "legs")),
      part(blob([0.006, 0.0068, 0.0055], [0, 0, 0.05], [0, 0, 0], 0.8, 7, 5), "legs"),
    ];
  }
}

export function pouch(over: "trousers" | "skirt" | "coat"): Part[] {
  const y = over === "coat" ? -0.03 : 0.012, angle = -1.1;
  const [x, , z] = { trousers: SEAT, skirt: DRESS, coat: COAT }[over].at(angle, y, 0.014);
  const turn = [0.04, angle, 0] as const;
  return [
    part(blob([0.022, 0.027, 0.0155], [x, y, z], turn, 0.6, 8, 6, (_u, v) => 0.78 + 0.3 * v), 0x8a5631, "metal"),
    part(blob([0.0235, 0.0135, 0.017], [x, y + 0.015, z], turn, 0.6, 8, 4), 0x6b4024, "metal"),
    pin([x + Math.sin(angle) * 0.017, y + 0.006, z + Math.cos(angle) * 0.017], 0.004),
  ];
}

// --- Arms ---------------------------------------------------------------------

/** From the wrist up to the shoulder. The elbow stands off the body, and the forearm comes forward. */
const ARM: Path = [
  [-0.165, 0.006, 0.034, 0.0172], [-0.144, 0.0115, 0.024, 0.0215], [-0.119, 0.017, 0.0105, 0.0258], [-0.095, 0.0205, 0, 0.0262], [-0.071, 0.0185, -0.004, 0.0288],
  [-0.043, 0.0125, -0.004, 0.0328], [-0.018, 0.0045, -0.002, 0.0352], [0.002, -0.006, -0.002, 0.0315], [0.017, -0.02, -0.002, 0.0205],
];
export type Sleeve = "rolled" | "long" | "puff" | "fitted";

function tube(from: number, to: number, cols: number, rows: number, grow: (t: number, a: number) => number, color: Dye | number, stuff: Stuff, light: (t: number, a: number) => number, end?: number): Part {
  return part(sheet(cols, rows, (u, v) => {
    const t = mix(from, to, v), a = u * TURN, [y, x, z, r] = limbAt(ARM, t), w = r + grow(t, a);
    return [Math.sin(a) * w + x, y, Math.cos(a) * w * 1.04 + z];
  }, { ...(end === undefined ? {} : { end }), light: (u, v) => light(mix(from, to, v), u * TURN) }), color, stuff);
}

/** An arm in its sleeve, with the hand. */
export function arm(side: Side, kind: Sleeve, dye: Dye, cuff: Dye | number = LINEN): Part[] {
  const crease = (t: number, a: number): number => Math.sin(t * 52 + 1.8 * Math.cos(a)) * bell(t - 0.5, 0.17);
  const slim = kind === "puff" || kind === "fitted" ? 0.84 : 1;
  const parts = [...hand(slim)];
  const cloth = (from: number, more: number, light = 0.84): Part =>
    tube(from, 1, 11, 12, (t, a) => more + (slim - 1) * limbAt(ARM, t)[3] + 0.0022 * crease(t, a), dye, "cloth", (t, a) => (light + 0.2 * t) * (1 + 0.09 * crease(t, a)), 0.004);
  const ring = (at: number, wide: number, high: number, color: Dye | number, light = 1): Part => {
    const [y, x, z, r] = limbAt(ARM, at), [, nx, nz] = limbAt(ARM, at + 0.05), lean = limbAt(ARM, at + 0.05)[0] - y || 1;
    return part(sheet(11, 4, (u, v) => {
      const a = u * TURN, w = r + [0, wide, wide * 1.1, wide, 0][Math.round(v * 4)]!, up = (v - 0.5) * high;
      return [Math.sin(a) * w + x + ((nx - x) / lean) * up, y + up, Math.cos(a) * w * 1.04 + z + ((nz - z) / lean) * up];
    }, { light: (_u, v) => light * (0.88 + 0.16 * v) }), color);
  };
  const forearm = (to: number): Part =>
    tube(0, to, 10, 6, (t) => (slim - 1) * limbAt(ARM, t)[3], "skin", "skin", (t) => 0.96 + 0.06 * t);
  switch (kind) {
    case "rolled":
      parts.push(forearm(0.46), cloth(0.42, 0.0035), ring(0.41, 0.0075, 0.024, dye, 1.06));
      break;
    case "long":
      parts.push(cloth(0.05, 0.0035), ring(0.03, 0.0042, 0.014, cuff), ring(0.12, 0.0068, 0.028, dye, 1.04));
      break;
    case "puff":
      parts.push(forearm(0.5),
        tube(0.4, 1, 14, 11, (t, a) => {
          const v = (t - 0.4) / 0.6;
          return -0.004 + 0.0155 * Math.sin(Math.PI * clamp01(v * 1.12)) ** 0.7 * (1 + 0.16 * Math.sin(7 * a)) * (1 - 0.6 * ease(0.75, 1, v));
        }, dye, "cloth", (t, a) => (0.84 + 0.18 * t) * (1 + 0.1 * Math.sin(7 * a)), 0.004),
        ring(0.4, 0.0035, 0.013, "trim"));
      break;
    case "fitted":
      parts.push(forearm(0.36), cloth(0.24, 0.0018), ring(0.23, 0.0055, 0.018, cuff));
      break;
  }
  return forSide(side, parts);
}

/** A big, relaxed hand: palm towards the hip, fingers curled, thumb in front. */
function hand(scale: number): Part[] {
  const [wx, wy, wz] = [0.006, -0.163, 0.035];
  const at = (x: number, y: number, z: number): Point => [wx + x * scale, wy + y * scale, wz + z * scale];
  const rows: [number, number, number, number][] = [[0.004, 0.0165, 0.0172, 0], [-0.01, 0.0158, 0.0195, 0.003], [-0.024, 0.015, 0.0235, 0.007], [-0.036, 0.0135, 0.0245, 0.0105]];
  const finger = (i: number): Part => {
    const z = 0.0265 - i * 0.0118, long = [0.024, 0.0275, 0.0265, 0.021][i]!;
    return part(strand([at(0.001, -0.033, z + 0.003), at(0.0035, -0.035 - long * 0.55, z + 0.0045), at(-0.004, -0.034 - long, z + 0.004), at(-0.0125, -0.032 - long * 0.82, z + 0.002)],
      (t) => 0.0063 * scale * (1 - 0.16 * t), () => 0.0066 * scale, at(-0.02, -0.045, z), 6, 6, (_u, v) => [1.03, 0.95 - 0.07 * v, 0.91 - 0.08 * v]), "skin", "skin");
  };
  return [
    part(sheet(9, 3, (u, v) => {
      const [y, rx, rz, z] = rows[Math.round(v * 3)]!, a = u * TURN;
      return at(Math.sin(a) * rx, y, Math.cos(a) * rz + z);
    }, { end: 0.004, light: () => [1.02, 0.94, 0.9] }), "skin", "skin"),
    ...[0, 1, 2, 3].map(finger),
    part(strand([at(-0.002, -0.008, 0.017), at(-0.004, -0.018, 0.0285), at(-0.0075, -0.0305, 0.034), at(-0.0105, -0.0385, 0.0325)], (t) => (0.0085 - 0.0022 * t) * scale, (t) => (0.0078 - 0.0016 * t) * scale, at(0, -0.03, 0.01), 6, 6,
      () => [1.03, 0.94, 0.9]), "skin", "skin"),
  ];
}

export function neck(slim = false): Part {
  return part(sheet(10, 3, (u, v) => {
    const a = u * TURN, r = (slim ? 0.027 : 0.0345) * mix(1.12, 1, ease(0, 0.5, v));
    return [Math.sin(a) * r, mix(0.196, 0.262, v), Math.cos(a) * r - 0.004 + 0.004 * v];
  }, { light: (_u, v) => [0.94 - 0.2 * v, 0.88 - 0.24 * v, 0.84 - 0.24 * v] }), "skin", "skin");
}

// --- Things people carry ------------------------------------------------------

/** Hangs from the hand: the handle arches over the origin. */
export function basket(): Part[] {
  const weave = (u: number, v: number): number => 0.86 + 0.2 * (Math.round(u * 14) % 2 === Math.round(v * 6) % 2 ? 1 : -1);
  return [
    part(sheet(14, 6, (u, v) => {
      const a = u * TURN, r = mix(0.05, 0.071, v ** 0.7) + (Math.round(u * 14) % 2 === Math.round(v * 6) % 2 ? 0.0022 : -0.0012);
      return [Math.sin(a) * r, mix(-0.104, -0.016, v), Math.cos(a) * r * 0.88];
    }, { start: 0, light: weave }), "prop"),
    part(ringOf(0.0715, 0.063, 0.0068, -0.014, 16), "prop"),
    part(strand([[-0.07, -0.016, 0], [-0.055, 0.032, 0], [0, 0.058, 0], [0.055, 0.032, 0], [0.07, -0.016, 0]], () => 0.0062, () => 0.0048, [0, -0.02, 0], 6, 10), "prop"),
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
      const a = u * TURN, w = (r + 0.004 * wrinkle(u, v)) * 0.86;
      return [Math.sin(a) * w * 0.98 + y * 0.16, y, Math.cos(a) * w * 0.84 + y * 0.1];
    }, { start: 0.004, end: -0.012, light: (u, v) => 0.8 + 0.26 * v + 0.1 * wrinkle(u, v) }), "prop"),
    part(ringOf(0.0245, 0.0215, 0.0058, 0.0895, 10), 0x7c5c3e),
  ];
}

export function satchel(): Part[] {
  return [
    part(blob([0.026, 0.05, 0.062], [0, -0.062, 0], [0, 0, 0], 0.45, 10, 7, (_u, v) => 0.8 + 0.22 * v), "prop", "metal"),
    part(blob([0.029, 0.026, 0.0645], [0, -0.035, 0], [0, 0, 0], 0.45, 10, 5), "prop", "metal"),
    part(strand([[0, -0.03, -0.052], [0, 0.006, -0.03], [0, 0.016, 0], [0, 0.006, 0.03], [0, -0.03, 0.052]], () => 0.0062, () => 0.0032, [0, -0.06, 0], 6, 8), "prop", "metal"),
    ...[-1, 1].map((side) => part(blob([0.031, 0.009, 0.007], [0, -0.058, side * 0.03], [0, 0, 0], 0.5, 8, 4), BRASS, "metal")),
  ];
}

export function lantern(): Part[] {
  const IRON = 0x4b4238;
  const post = (k: number): Part => {
    const a = (k / 4) * TURN + TURN / 8;
    return part(strand([[Math.sin(a) * 0.036, -0.094, Math.cos(a) * 0.036], [Math.sin(a) * 0.036, -0.02, Math.cos(a) * 0.036]], () => 0.0035, () => 0.0035, [0, -0.05, 0], 4, 1), IRON, "metal");
  };
  return [
    part(sheet(8, 4, (u, v) => {
      const a = u * TURN, r = 0.026 + 0.007 * Math.sin(Math.PI * v);
      return [Math.sin(a) * r, mix(-0.092, -0.022, v), Math.cos(a) * r];
    }, { start: 0, end: 0 }), 0xffffff, "metal"),
    ...[0, 1, 2, 3].map(post),
    part(sheet(8, 3, (u, v) => {
      const a = u * TURN + TURN / 16, r = ([0.045, 0.046, 0.022, 0.012] as const)[Math.round(v * 3)]!;
      return [Math.sin(a) * r, ([-0.025, -0.02, 0.0, 0.008] as const)[Math.round(v * 3)]!, Math.cos(a) * r];
    }, { start: 0, end: 0.004 }), IRON, "metal"),
    part(blob([0.044, 0.007, 0.044], [0, -0.098, 0], [0, 0, 0], 0.7, 8, 4), IRON, "metal"),
    part(strand([[-0.012, 0.004, 0], [-0.01, 0.02, 0], [0, 0.027, 0], [0.01, 0.02, 0], [0.012, 0.004, 0]], () => 0.0026, () => 0.0026, [0, 0.005, 0], 4, 6), IRON, "metal"),
  ];
}

/** Moves finished parts up or down to another joint. */
export function lifted(parts: Part[], by: number): Part[] {
  for (const { geo } of parts) geo.translate(0, by, 0);
  return parts;
}
