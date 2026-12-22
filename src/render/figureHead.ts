import { bell, blob, clamp01, ease, mix, type Dye, type Light, type Part, type Point, sheet, strand, TURN } from "./figureSculpt.ts";
import { LINEN, part, pin } from "./figureBody.ts";

// Heads turn on the neck joint at the origin. Faces differ below the brow only,
// so hair and hats fit whoever wears them.

const CENTER = 0.08;
const RX = 0.0655, RY = 0.079, RZ = 0.069;
/** Grown-ups are nearly five heads tall. */
const SIZE = 0.88;
export const sized = (parts: Part[]): Part[] => {
  for (const { geo } of parts) geo.scale(SIZE, SIZE, SIZE);
  return parts;
};

export type Face = "man" | "elder" | "woman";
type Dir = Point;

/** Direction from the middle of the head: `a` turns around it with 0 in front, `p` runs from the top down. */
const facing = (a: number, p: number): Dir => [Math.sin(p) * Math.sin(a), Math.cos(p), Math.sin(p) * Math.cos(a)];
const toward = (d: Dir, x: number, y: number, z: number, width: number): number =>
  bell(Math.hypot(d[0] - x, d[1] - y, d[2] - z), width);
/** The same bump on both halves of the face. */
const both = (d: Dir, x: number, y: number, z: number, width: number): number =>
  toward([Math.abs(d[0]), d[1], d[2]], x, y, z, width);

/** Bone and flesh that push the egg out or in. */
const FEATURES: Record<Face, { jaw: number; long: number; at: (d: Dir) => number }> = {
  // Square jaw, broad chin, heavy brow
  man: { jaw: 0.1, long: 0.03, at: (d) => 0.0085 * both(d, 0.56, -0.68, 0.48, 0.3) + 0.0115 * both(d, 0.14, -0.84, 0.54, 0.24) - 0.004 * toward(d, 0, -0.62, 0.8, 0.13)
    + 0.0055 * both(d, 0.56, -0.12, 0.82, 0.24) - 0.0095 * both(d, 0.36, 0.1, 0.92, 0.18) + 0.0062 * both(d, 0.3, 0.33, 0.9, 0.19) },
  // Long and lean, with hollow cheeks
  elder: { jaw: 0.24, long: 0.11, at: (d) => 0.0125 * toward(d, 0, -0.86, 0.5, 0.25) + 0.0075 * both(d, 0.6, -0.04, 0.8, 0.2) - 0.006 * both(d, 0.55, -0.42, 0.72, 0.24)
    - 0.0095 * both(d, 0.36, 0.1, 0.92, 0.18) + 0.0062 * both(d, 0.3, 0.33, 0.9, 0.19) },
  // Round cheeks and a small chin
  woman: { jaw: 0.29, long: -0.06, at: (d) => 0.0072 * both(d, 0.5, -0.2, 0.83, 0.3) + 0.0085 * toward(d, 0, -0.84, 0.54, 0.24) - 0.0058 * both(d, 0.36, 0.1, 0.92, 0.19)
    + 0.003 * toward(d, 0, -0.45, 0.89, 0.24) },
};

function onHead(a: number, p: number, lift = 0, face: Face = "man"): Point {
  const d = facing(a, p), low = Math.max(0, -d[1]), shape = FEATURES[face];
  const jaw = 1 - shape.jaw * low ** 1.4;
  const nape = d[2] > 0 ? 1 - 0.06 * low : 1 - 0.3 * low;
  const out = shape.at(d) + lift;
  return [d[0] * (RX * jaw + out), CENTER + d[1] * (RY * (1 + (shape.long - 0.1) * low * low) + out), d[2] * (RZ * nape + out)];
}

/** A place on the front of the face, by its distance from the middle and its height. */
function onFace(face: Face, x: number, y: number, lift = 0): Point {
  const p = Math.acos((y - CENTER) / RY);
  return onHead(Math.asin(Math.max(-1, Math.min(1, x / (RX * Math.sin(p))))), p, lift, face);
}

export function face(kind: Face): Part[] {
  const man = kind !== "woman", elder = kind === "elder";
  const on = (x: number, y: number, lift = 0): Point => onFace(kind, x, y, lift);
  const flesh = (geo: Part["geo"]): Part => part(geo, "skin", "skin");
  const parts: Part[] = [
    flesh(sheet(24, 15, (u, v) => onHead(u * TURN, Math.PI * mix(0.95, 0.05, v), 0, kind), {
      start: 0, end: 0.001,
      light: (u, v): Light => {
        const d = facing(u * TURN, Math.PI * mix(0.95, 0.05, v));
        const chin = 1 - 0.24 * ease(-0.7, -0.98, d[1]);
        const socket = 1 - (man ? 0.3 : 0.17) * both(d, 0.35, 0.13, 0.93, 0.16);
        const fold = elder ? 1 - 0.12 * both(d, 0.44, -0.45, 0.78, 0.13) : 1;
        // The shadow of a beard on a shaved jaw
        const stubble = man && !elder ? 0.12 * ease(-0.3, -0.6, d[1]) * ease(-0.1, 0.3, d[2]) : 0;
        const blush = both(d, 0.52, -0.2, 0.82, 0.24);
        const s = chin * socket * fold * (1 - stubble);
        const warm = ease(0.1, -0.9, d[1]);
        return [s * (1.03 + 0.03 * blush), s * (1 - 0.05 * warm - 0.2 * blush), s * (1 - 0.06 * warm - 0.22 * blush + 0.05 * stubble)];
      },
    })),
  ];
  // Nose: bridge, tip, and a wing on each side
  const nose = { man: [0.0098, 0.0145, 0.0118, 0.0145, 0.064], elder: [0.0082, 0.0112, 0.0125, 0.0165, 0.0595], woman: [0.0066, 0.0088, 0.0074, 0.0098, 0.0665] }[kind];
  const [bridge, wide, high, deep, tip] = nose as [number, number, number, number, number];
  const ridge = strand([on(0, 0.106, -0.004), on(0, 0.092, 0.003), on(0, mix(tip, 0.092, 0.35), 0.0065 + deep * 0.35), on(0, tip, deep * 0.62)],
    (t) => bridge * (0.8 + 0.35 * t), (t) => 0.005 + 0.006 * t, [0, tip, 0], 8, 6, () => [1.03, 0.95, 0.91]);
  const [, , front] = on(0, tip);
  parts.push(
    flesh(ridge),
    flesh(blob([wide * 0.82, high, deep], [0, tip, front + deep * 0.34], [0.1, 0, 0], 1, 10, 7, (_u, v) => [1.04 * mix(0.74, 1.02, ease(0.1, 0.6, v)), 0.84 * mix(0.72, 1.04, ease(0.1, 0.6, v)), 0.79 * mix(0.72, 1.04, ease(0.1, 0.6, v))])),
  );
  for (const side of [-1, 1]) {
    parts.push(flesh(blob([wide * 0.5, high * 0.62, deep * 0.62], [side * wide * 0.78, tip - high * 0.22, front + deep * 0.1], [0, side * 0.4, 0], 1, 7, 5, (_u, v) => [mix(0.8, 1.02, v), 0.82 * mix(0.8, 1.04, v), 0.77 * mix(0.8, 1.04, v)])));
    const [ex, ey] = man ? [0.0235, 0.0885] : [0.0245, 0.0875];
    const [w, h] = man ? [0.0094, 0.0062] : [0.0108, 0.0085];
    const eye = on(side * ex, ey, 0.0004), yaw = side * 0.34;
    const at = (x: number, y: number, z: number): Point => [
      eye[0] + x * Math.cos(yaw) + z * Math.sin(yaw), eye[1] + y, eye[2] - x * Math.sin(yaw) + z * Math.cos(yaw)];
    const lid = (y: number, z: number): Point[] => [at(-side * w * 1.12, y - h * 0.5, z - 0.002), at(-side * w * 0.45, y + h * 0.12, z + 0.0012), at(side * w * 0.4, y + h * 0.16, z + 0.001), at(side * w * 1.18, y - h * 0.62, z - 0.003)];
    parts.push(
      part(blob([w, h, 0.0046], eye, [-0.05, yaw, 0], 1, 10, 6, (_u, v) => 0.98 - 0.22 * ease(0.55, 1, v)), 0xf1e8da, "metal"),
      { ...part(blob([h * 0.8, h * 0.9, 0.003], at(-side * 0.0004, 0.0002, 0.0032), [-0.05, yaw, 0], 1, 9, 5), man ? 0x3a2517 : 0x35261c, "metal"), key: true },
      part(blob([0.0016, 0.0018, 0.0011], at(0.002, h * 0.34, 0.0059), [0, yaw, 0], 1, 5, 4), 0xffffff),
      // A heavy upper lid keeps the gaze calm, and a dark line under it is the lashes.
      flesh(strand(lid(h * 0.92, 0.0024), (t) => (man ? 0.0042 : 0.0034) * (0.75 + 0.35 * Math.sin(Math.PI * t)), () => 0.0036, eye, 6, 7, () => [0.98, 0.86, 0.81])),
      part(strand(lid(h * (man ? 0.5 : 0.62), 0.0042), () => (man ? 0.0011 : 0.0017), () => 0.0014, eye, 4, 7), 0x2e1a12),
      // Lower lid
      flesh(strand([at(-side * w, -h * 0.55, 0.0008), at(0, -h * 1.12, 0.0028), at(side * w, -h * 0.6, -0.0004)], () => 0.002, () => 0.0022, eye, 5, 5, () => [0.95, 0.8, 0.75])),
      part(strand(man
        ? [on(side * 0.009, elder ? 0.1035 : 0.1055, 0.0034), on(side * 0.0215, 0.1085, 0.0052), on(side * 0.0385, 0.1015, 0.0028)]
        : [on(side * 0.0115, 0.1075, 0.0022), on(side * 0.0245, 0.1118, 0.0026), on(side * 0.0385, 0.1045, 0.0016)],
        (t) => (man ? 0.0056 : 0.0031) * (1 - 0.5 * t), () => (man ? 0.0038 : 0.002), [0, CENTER, 0], 6, 6, (u, v) => 0.84 + 0.14 * Math.sin(v * 22 + u * 6)), "hair", "hair"),
      // Ear with a darker hollow
      flesh(blob(man ? [0.0078, 0.0175, 0.012] : [0.006, 0.0145, 0.0098], [side * 0.0682, 0.0795, -0.003], [0.12, side * -0.42, side * 0.12], 0.9, 8, 6, () => [1.01, 0.87, 0.82])),
      flesh(blob([0.0032, 0.0095, 0.006], [side * 0.0742, 0.081, 0], [0.12, side * -0.42, side * 0.12], 1, 6, 4, () => [0.78, 0.56, 0.51])),
    );
  }
  const my = elder ? 0.0415 : man ? 0.0435 : 0.0455;
  const line = (wide2: number, lift: number, up: number): Point[] => [on(-wide2, my + up, lift), on(-wide2 * 0.5, my - 0.0012, lift + 0.0006), on(0, my - 0.0002, lift + 0.001), on(wide2 * 0.5, my - 0.0012, lift + 0.0006), on(wide2, my + up, lift)];
  if (man) {
    parts.push(
      part(strand(line(0.0185, 0.0006, 0.0022), (t) => 0.0009 + 0.0011 * Math.sin(Math.PI * t), () => 0.0014, [0, CENTER, 0], 4, 9), 0x5e2a22),
      flesh(strand([on(-0.0125, my - 0.0055, 0), on(0, my - 0.0075, 0.0016), on(0.0125, my - 0.0055, 0)], (t) => 0.0014 + 0.0027 * Math.sin(Math.PI * t), () => 0.0026, [0, CENTER, 0], 6, 6, () => [0.98, 0.7, 0.64])),
    );
  } else {
    const lip = (geo: Part["geo"]): Part => part(geo, 0xb25446, "skin");
    parts.push(
      lip(strand([on(-0.0125, my + 0.0008, 0), on(-0.0042, my + 0.0036, 0.0012), on(0, my + 0.0026, 0.0016), on(0.0042, my + 0.0036, 0.0012), on(0.0125, my + 0.0008, 0)], (t) => 0.0006 + 0.0022 * Math.sin(Math.PI * t), () => 0.0019, [0, CENTER, 0], 5, 8)),
      lip(strand([on(-0.0108, my - 0.001, 0), on(0, my - 0.0042, 0.0018), on(0.0108, my - 0.001, 0)], (t) => 0.0006 + 0.0031 * Math.sin(Math.PI * t), () => 0.0024, [0, CENTER, 0], 5, 7, () => 1.12)),
      part(strand(line(0.0138, 0.001, 0.0022), () => 0.0008, () => 0.0012, [0, CENTER, 0], 4, 8), 0x6e2c25),
    );
  }
  return parts;
}

// --- Hair ---------------------------------------------------------------------

export type Hair = "crop" | "bun" | "tail" | "beard" | "braids" | "moustache" | "whiskers";

/** How far down the hair grows: high on the forehead, in front of the ear, down to the nape. */
function hairline(a: number, forehead = 0.92): number {
  const s = Math.abs(a > Math.PI ? a - TURN : a);
  return mix(mix(mix(forehead, 1.12, ease(0.35, 0.95, s)), 1.72, ease(1.02, 1.3, s)), 2.2, ease(1.75, 2.5, s));
}
const combed = (a: number, v: number): number => Math.sin(11 * a + 3.2 * v) * 0.6 + Math.sin(19 * a - 2 * v) * 0.4;

function scalp(forehead?: number): Part {
  return part(sheet(26, 7, (u, v) => {
    const a = u * TURN, down = 1 - v;
    const lift = 0.0085 + 0.0015 * combed(a, v) * ease(0, 0.4, down) - 0.007 * ease(0.8, 1, down);
    return onHead(a, 0.12 + (hairline(a, forehead) - 0.12) * down, lift);
  }, { end: 0.001, light: (u, v) => (0.86 + 0.13 * combed(u * TURN, v)) * mix(0.82, 1.1, ease(0, 0.75, v)) }), "hair", "hair");
}

/** A tapered lock that lies on the head from one direction to another. */
function lock(points: readonly Point[], width: number, thick: number, tone = 1): Part {
  return part(strand(points, (t) => width * Math.sin(Math.PI * (0.16 + 0.8 * t)) ** 0.8, (t) => thick * Math.sin(Math.PI * (0.16 + 0.8 * t)), [0, CENTER, 0], 6, 6,
    (u, v) => tone * (0.86 + 0.16 * Math.cos(u * TURN * 2) + 0.08 * Math.sin(v * 9))), "hair", "hair");
}

/** A moustache that covers the upper lip. `curl` turns its ends up. */
const moustache = (width: number, curl: number): Part[] => [-1, 1].map((side) => {
  const on = (x: number, y: number, lift: number): Point => onFace("man", side * x, y, lift);
  return part(strand([on(-0.001, 0.0555, 0.006), on(0.0095, 0.0565, 0.0098), on(0.022, 0.0505, 0.0088), on(0.0315, 0.0445 + curl * 0.35, 0.006), on(0.037, 0.0455 + curl, 0.0045)],
    (t) => width * Math.sin(Math.PI * (0.26 + 0.7 * t)) ** 0.9, (t) => 0.0066 * (1 - 0.55 * t), [0, CENTER, 0], 7, 9,
    (u, v) => 0.86 + 0.12 * Math.sin(u * TURN * 3 + v * 7) + 0.1 * (1 - v)), "hair", "hair");
});

/** Strands of hair on the jaw, from one angle to another. */
function whisker(from: number, to: number, top: (s: number) => number, bottom: (s: number) => number, full: number, drop: number, cols: number): Part {
  return part(sheet(cols, 7, (u, v) => {
    const a = mix(from, to, u), s = Math.abs(a);
    const round = Math.sin(Math.PI * mix(0.05, 0.96, v)) ** 0.7, side = Math.sin(Math.PI * mix(0.04, 0.96, u)) ** 0.35;
    const q = onHead(a, mix(bottom(s), top(s), v), (full * round + 0.0024 * Math.sin(17 * a + 3 * v) * round) * side - 0.002 * (1 - side));
    const chin = (1 - v) * bell(a, 0.62);
    return [q[0] * (1 - 0.14 * chin), q[1] - drop * chin, q[2] + 0.45 * drop * chin];
  }, { closed: false, light: (u, v) => 0.76 + 0.2 * v + 0.13 * Math.sin(mix(from, to, u) * 17 + 3 * v) }), "hair", "hair");
}

const sideburns = (long: number): Part[] => [-1, 1].map((side) =>
  lock([onHead(side * 1.34, 1.2, 0.006), onHead(side * 1.24, 1.55, 0.008), onHead(side * 1.14, 1.72 + long, 0.0035)], 0.0115, 0.005, 0.95));

export function hair(style: Hair): Part[] {
  const women = style === "bun" || style === "braids" || style === "tail";
  const parts = [scalp(women ? 0.86 : style === "whiskers" ? 0.72 : 0.9)];
  if (!women) {
    // Thick locks brushed up and over to one side
    const bald = style === "whiskers" ? 0.17 : 0;
    for (let i = 0; i < 6; i++) {
      const a = -0.86 + i * 0.32, sweep = 0.34;
      parts.push(lock([onHead(a, 0.99 - bald, 0.0075), onHead(a + sweep * 0.5, 0.78 - bald, 0.0135), onHead(a + sweep * 1.6, 0.42, 0.0105), onHead(a + sweep * 3.4, 0.4, 0.007)], 0.0165, 0.0068, 0.9 + 0.13 * (i % 2)));
    }
    parts.push(...sideburns(style === "crop" ? 0.12 : 0.22));
  }
  if (style === "beard") {
    // A full beard, open around the lower lip
    parts.push(
      whisker(-1.45, 1.45, (s) => mix(mix(2.2, 1.98, ease(0.1, 0.36, s)), 1.5, ease(0.5, 1.32, s)), (s) => mix(2.8, 2.3, ease(0.7, 1.45, s)), 0.0155, 0.026, 22),
      ...moustache(0.0088, -0.004));
  }
  if (style === "moustache") parts.push(...moustache(0.0094, 0.0085));
  if (style === "whiskers") {
    for (const side of [-1, 1]) {
      parts.push(whisker(side * 0.62, side * 1.5, (s) => mix(1.92, 1.48, ease(0.6, 1.4, s)), (s) => mix(2.22, 2.4, ease(0.6, 1.1, s)), 0.0165, 0, 9));
    }
    parts.push(...moustache(0.0082, 0));
  }
  if (women) {
    // Parted in the middle and drawn back over the ears
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        parts.push(lock([onHead(side * (0.04 + 0.16 * i), 0.66 - 0.14 * i, 0.008), onHead(side * (0.76 + 0.16 * i), 1.0 - 0.14 * i, 0.0155), onHead(side * (1.55 + 0.2 * i), 1.38 - 0.12 * i, 0.015), onHead(side * (2.4 + 0.1 * i), 1.6 - 0.1 * i, 0.008)],
          0.0165, 0.0065, 0.92 + 0.1 * (i % 2)));
      }
    }
  }
  if (style === "bun") {
    parts.push(part(sheet(14, 7, (u, v) => {
      const a = u * TURN, p = Math.PI * mix(0.95, 0.06, v);
      const r = 0.0365 + 0.0028 * Math.sin(5 * a + 7 * v);
      return [Math.sin(p) * Math.sin(a) * r, 0.112 + Math.sin(p) * Math.cos(a) * r * 0.94, -0.085 - Math.cos(p) * r * 0.82];
    }, { start: 0, end: 0, light: (u, v) => 0.9 + 0.16 * Math.sin(5 * u * TURN + 7 * v) }), "hair", "hair"));
    for (const side of [-1, 1]) parts.push(lock([onHead(side * 1.05, 1.02, 0.007), onHead(side * 1.18, 1.42, 0.0095), onHead(side * 1.06, 1.88, 0.0065)], 0.0056, 0.0042));
  }
  if (style === "tail" || style === "braids") {
    // One thick tail over a shoulder, or a plait on each side
    for (const side of style === "tail" ? [1] : [-1, 1]) {
      const path: Point[] = style === "tail"
        ? [[0.012, 0.062, -0.07], [0.05, 0.022, -0.056], [0.074, -0.012, 0.002], [0.069, -0.05, 0.064], [0.06, -0.102, 0.096]]
        : [[side * 0.046, 0.05, -0.048], [side * 0.064, 0.018, -0.022], [side * 0.066, -0.02, 0.034], [side * 0.058, -0.06, 0.078], [side * 0.054, -0.106, 0.098]];
      const fat = style === "tail" ? 0.0185 : 0.0125, turns = style === "tail" ? 2.6 : 7;
      parts.push(
        part(strand(path, (t) => fat * Math.min(1, (1.1 - t) * 2.4) * (0.94 + 0.12 * Math.abs(Math.sin(t * turns * Math.PI))), (t) => fat * 0.86 * Math.min(1, (1.1 - t) * 2.4) * (0.94 + 0.12 * Math.abs(Math.sin(t * turns * Math.PI))),
          [0, 0, -0.01], 9, 18, (u, v) => 0.84 + 0.2 * Math.abs(Math.sin(v * turns * Math.PI + (u < 0.5 ? 0 : 1.2)))), "hair", "hair"),
        part(blob([0.0095, 0.006, 0.0095], [path[4]![0], path[4]![1] + 0.017, path[4]![2] - 0.005], [0.4, 0, 0], 0.8, 8, 4), "trim"),
      );
    }
  }
  return parts;
}

// --- Hats ---------------------------------------------------------------------

export type Hat = "straw" | "felt" | "bowler" | "coif" | "scarf" | "knit" | "captain" | "flat";

/** Leans a hat back or to the side around the middle of the head. */
const tilt = (p: Point, back: number, side: number, x = 0, z = -0.004): Point => {
  const y = p[1] - 0.13;
  return [p[0] + x + y * side, 0.13 + y + p[2] * back - p[0] * side, p[2] + z - y * back];
};

function brimmed(color: Dye | number, reach: number, crown: readonly (readonly [number, number])[], band: number, make: "straw" | "felt" | "bowler"): Part[] {
  const straw = make === "straw", back = make === "bowler" ? 0.05 : 0.1, side = make === "bowler" ? 0.05 : 0.03;
  // A bowler curls up at the sides. Straw and felt wave.
  const wave = (a: number): number => (make === "bowler" ? 0.004 + 0.015 * Math.sin(a) ** 2 : 0.0065 * Math.sin(2 * a + 0.7) + 0.003 * Math.sin(3 * a));
  const plait = (a: number, k: number): number => (straw ? 0.06 * (k % 2 ? 1 : -1) + 0.05 * Math.sin(a * 30 + k * 2) : 0);
  const rows: [number, number][] = [[0.07, -0.004], [reach * 0.8, -0.006], [reach - 0.002, -0.003], [reach, 0.0005], [reach - 0.002, 0.003], [mix(0.07, reach, 0.7), 0.0025], [mix(0.07, reach, 0.35), 0.003], [0.068, 0.006]];
  const n = crown.length - 1;
  const at = (a: number, y: number, r: number): Point => {
    // Felt is pinched at the front of the crown.
    const pinch = make !== "felt" ? 0 : 0.016 * ease(0.172, 0.2, y) * bell(Math.abs(Math.sin(a)) - 0.8, 0.5) * Math.max(0, Math.cos(a));
    return tilt([Math.sin(a) * (r - pinch), y, Math.cos(a) * r * 1.05], back, side);
  };
  return [
    part(sheet(28, 7, (u, v) => {
      const a = u * TURN, [r, y] = rows[Math.round(v * 7)]!;
      const out = clamp01((r - 0.07) / (reach - 0.07));
      return tilt([Math.sin(a) * r, 0.128 + y + out * (wave(a) - 0.01 * out), Math.cos(a) * r * 1.05], back, side);
    }, { light: (u, v) => (v < 0.4 ? 0.62 : 1) + plait(u * TURN, Math.round(v * 7)) }), color),
    part(sheet(18, n, (u, v) => {
      const [y, r] = crown[Math.round(v * n)]!;
      return at(u * TURN, y, r);
    }, { end: make === "felt" ? -0.008 : 0.003, light: (u, v) => 0.88 + 0.16 * v + plait(u * TURN, Math.round(v * n)) }), color),
    part(sheet(18, 3, (u, v) => {
      const r = 0.0745 + [0, 0.0022, 0.0022, -0.001][Math.round(v * 3)]!;
      return at(u * TURN, 0.1315 + 0.017 * v, r);
    }), band),
  ];
}

export function hat(kind: Hat, trim = 0x8a2f28, color: Dye | number = "hat"): Part[] {
  switch (kind) {
    case "straw":
      return [
        ...brimmed(color, 0.136, [[0.128, 0.0735], [0.15, 0.0725], [0.168, 0.069], [0.182, 0.06], [0.19, 0.044], [0.193, 0.022]], trim, "straw"),
        part(strand([[0.06, 0.142, -0.054], [0.075, 0.128, -0.078], [0.073, 0.102, -0.094]], (t) => 0.007 + 0.004 * t, () => 0.0018, [0, 0.13, 0], 6, 5), trim),
      ];
    case "felt":
      return brimmed(color, 0.118, [[0.128, 0.0735], [0.152, 0.0715], [0.176, 0.067], [0.196, 0.06], [0.204, 0.048], [0.203, 0.03]], trim, "felt");
    case "bowler":
      return brimmed(color, 0.1, [[0.128, 0.074], [0.146, 0.0745], [0.164, 0.0715], [0.181, 0.063], [0.194, 0.049], [0.202, 0.031], [0.2045, 0.014]], 0x2a201b, "bowler");
    case "scarf": {
      // Tied under the chin, with a loose corner over the nape
      const edge = (a: number): number => {
        const s = Math.min(a, TURN - a);
        return mix(mix(0.74, 1.42, ease(0.35, 1.0, s)), 2.28, ease(1.05, 1.7, s));
      };
      const fold = (a: number, down: number): number => Math.sin(6 * a + 4 * down) * ease(0.15, 0.7, down);
      const wrap = (a: number, down: number): Point => {
        const q = onHead(a, 0.1 + (edge(a) - 0.1) * down, 0.0255 + 0.0022 * fold(a, down), "woman");
        const back = bell(Math.abs(a - Math.PI), 0.9) * Math.sin(Math.PI * clamp01(down * 0.95));
        return [q[0], q[1] + 0.004 * back, q[2] - 0.03 * back];
      };
      const knot: Point = [0, -0.012, 0.047];
      return [
        part(sheet(30, 9, (u, v) => wrap(u * TURN, 1 - v), { end: 0.001, light: (u, v) => (0.84 + 0.18 * v) * (1 + 0.12 * fold(u * TURN, 1 - v)) }), color),
        // Rolled edge around the face
        part(strand([onHead(-1.12, 1.66, 0.0225, "woman"), onHead(-0.92, 1.24, 0.026), onHead(-0.5, 0.86, 0.0265), onHead(0, 0.73, 0.0265), onHead(0.5, 0.86, 0.0265), onHead(0.92, 1.24, 0.026), onHead(1.12, 1.66, 0.0225, "woman")],
          () => 0.0062, () => 0.0042, [0, CENTER, 0], 6, 18), color),
        ...[-1, 1].map((side) => part(strand([onHead(side * 1.2, 1.62, 0.02, "woman"), onHead(side * 1.05, 2.05, 0.0125, "woman"), onHead(side * 0.68, 2.48, 0.0095, "woman"), knot],
          (t) => 0.017 - 0.0095 * t, () => 0.0036, [0, CENTER, 0], 7, 9, (u) => 0.94 + 0.1 * Math.sin(u * TURN * 2)), color)),
        part(blob([0.0105, 0.0088, 0.0088], knot, [0.3, 0, 0.2], 0.85, 8, 5), color),
        ...[-1, 1].map((side) => part(strand([knot, [side * 0.014, -0.026, 0.056], [side * 0.02, -0.046, 0.061]], (t) => 0.0045 + 0.0065 * t, () => 0.0026, [0, -0.02, 0], 6, 5), color)),
        part(sheet(9, 4, (u, v) => {
          const a = mix(2.1, TURN - 2.1, u), q = wrap(a, 0.97), out = 1 - Math.abs(u - 0.5) * 2;
          return [q[0] * (1 - 0.35 * v), q[1] - 0.062 * v * out, q[2] - 0.012 * v * out];
        }, { closed: false, light: (_u, v) => 0.95 - 0.12 * v }), color),
      ];
    }
    case "coif": {
      const edge = (a: number): number => {
        const s = Math.abs(a > Math.PI ? a - TURN : a);
        return mix(mix(0.7, 1.12, ease(0.3, 1.05, s)), mix(1.98, 2.16, ease(1.7, 2.6, s)), ease(1.0, 1.42, s));
      };
      const pleat = (a: number, v: number): number => Math.sin(15 * a) * ease(0.35, 0.9, v) * ease(1.3, 2.2, Math.abs(a - Math.PI) < 2 ? Math.PI - Math.abs(a - Math.PI) : 0);
      const cap = (a: number, down: number, lift: number): Point => {
        const q = onHead(a, 0.1 + (edge(a) - 0.1) * down, lift);
        // Room for the hair at the back
        const back = bell(Math.abs(a - Math.PI), 0.85) * Math.sin(Math.PI * clamp01(down * 0.95));
        return [q[0] * (1 + 0.12 * back), q[1] + 0.008 * back, q[2] - 0.05 * back];
      };
      const ties = [-1, 1].map((side) => part(strand(
        [onHead(side * 1.22, 1.6, 0.012), onHead(side * 1.12, 2.05, 0.0065), onHead(side * 0.7, 2.5, 0.0045), onHead(side * 0.06, 2.62, 0.005)],
        () => 0.0042, () => 0.0014, [0, CENTER, 0], 5, 8), 0xe9dcc0));
      return [
        part(sheet(28, 7, (u, v) => cap(u * TURN, 1 - v, 0.0265 + 0.0016 * pleat(u * TURN, 1 - v)), {
          end: 0.001, light: (u, v) => 0.84 + 0.16 * v + 0.09 * pleat(u * TURN, 1 - v),
        }), color),
        // A small frill frames the face
        part(sheet(52, 2, (u, v) => {
          const a = mix(-1.5, 1.5, u), w = 0.0032 * Math.cos(u * 13 * TURN) * (1 - v);
          const q = onHead(a, edge(a < 0 ? a + TURN : a) + 0.13 * (1 - v), 0.0265 + w + 0.002 * (1 - v));
          return [q[0], q[1], q[2] + 0.003 * (1 - v)];
        }, { closed: false, light: (u, v) => 0.88 + 0.1 * v + 0.1 * Math.cos(u * 13 * TURN) }), LINEN),
        ...ties,
        part(blob([0.0135, 0.0065, 0.005], [-0.009, -0.001, 0.046], [0.3, 0, 0.35], 1, 7, 4), 0xe9dcc0),
        part(blob([0.0135, 0.0065, 0.005], [0.011, -0.001, 0.046], [0.3, 0, -0.35], 1, 7, 4), 0xe9dcc0),
      ];
    }
    case "knit": {
      const rib = (a: number): number => Math.cos(16 * a);
      const lean = (p: Point): Point => tilt(p, 0.2, 0, 0, -0.006);
      const rows: [number, number, number][] = [[0.134, 0.078, 0], [0.156, 0.0765, 0.001], [0.176, 0.067, 0.006], [0.192, 0.052, 0.014], [0.203, 0.034, 0.022], [0.208, 0.016, 0.028]];
      return [
        part(sheet(20, 5, (u, v) => {
          const a = u * TURN, [y, r, z] = rows[Math.round(v * 5)]!;
          return lean([Math.sin(a) * r, y, Math.cos(a) * r * 1.05 - z]);
        }, { end: 0.001, light: (u, v) => 0.92 + 0.12 * v + 0.05 * rib(u * TURN) }), color),
        part(sheet(32, 4, (u, v) => {
          const a = u * TURN;
          const r = [0.077, 0.0855, 0.087, 0.0855, 0.077][Math.round(v * 4)]! + 0.0014 * rib(a);
          return lean([Math.sin(a) * r, mix(0.112, 0.146, v), Math.cos(a) * r * 1.03]);
        }, { light: (u, v) => 0.78 + 0.16 * v + 0.12 * rib(u * TURN) }), color),
        part(blob([0.016, 0.0145, 0.016], lean([0, 0.219, -0.03]), [0, 0, 0], 1, 8, 6, (u, v) => 0.86 + 0.14 * Math.sin(u * 40 + v * 17)), LINEN),
      ];
    }
    case "captain": {
      const lean = (p: Point): Point => tilt(p, 0.07, 0);
      const rows: [number, number][] = [[0.118, 0.0755], [0.143, 0.077], [0.152, 0.088], [0.163, 0.0955], [0.171, 0.091], [0.176, 0.07], [0.177, 0.035]];
      return [
        part(sheet(22, 6, (u, v) => {
          const a = u * TURN, [y, r] = rows[Math.round(v * 6)]!;
          return lean([Math.sin(a) * r, y + 0.01 * ease(0.15, 0.6, v) * Math.cos(a), Math.cos(a) * r * 1.04]);
        }, { end: 0.002, light: (_u, v) => 0.86 + 0.16 * v }), color),
        part(sheet(20, 3, (u, v) => {
          const a = u * TURN, r = 0.0775 + [0, 0.0016, 0.0016, 0][Math.round(v * 3)]!;
          return lean([Math.sin(a) * r, mix(0.124, 0.138, v), Math.cos(a) * r * 1.04]);
        }), 0xe2b64b, "metal"),
        // Polished peak
        part(sheet(10, 4, (u, v) => {
          const a = mix(-0.98, 0.98, u), out = Math.cos(a * 1.55);
          const [k, y] = ([[0, -0.003], [1, -0.0025], [1.03, 0], [1, 0.0022], [0, 0.0015]] as const)[Math.round(v * 4)]!;
          const r = 0.0765 + 0.031 * k * out;
          return lean([Math.sin(a) * r, 0.119 + y - 0.015 * k * out, Math.cos(a) * r * 1.04]);
        }, { closed: false }), 0x241c18, "metal"),
        part(blob([0.0115, 0.0125, 0.004], lean([0, 0.1465, 0.087]), [-0.3, 0, 0], 1, 8, 5), 0xe2b64b, "metal"),
      ];
    }
    case "flat": {
      // The crown falls forward onto the peak.
      const rows: [number, number, number][] = [[0.117, 0.0775, 0], [0.131, 0.0805, 0.001], [0.145, 0.0925, 0.007], [0.158, 0.0945, 0.009], [0.172, 0.0815, 0.006], [0.182, 0.055, 0.001], [0.186, 0.026, -0.003]];
      const lean = (p: Point): Point => tilt([p[0], p[1] - 0.2 * Math.max(0, p[2]) * clamp01((p[1] - 0.12) / 0.04), p[2]], 0.06, 0.06);
      const seam = (a: number): number => Math.max(0, Math.cos(8 * a)) ** 6;
      return [
        part(sheet(24, 6, (u, v) => {
          const a = u * TURN, [y, r, z] = rows[Math.round(v * 6)]!, w = r - 0.0016 * seam(a) * clamp01(v * 3 - 0.6);
          return lean([Math.sin(a) * w, y, Math.cos(a) * w * 1.06 + z]);
        }, { end: 0.001, light: (u, v) => 0.82 + 0.24 * v - 0.1 * seam(u * TURN) * clamp01(v * 3 - 0.6) }), color),
        part(sheet(12, 4, (u, v) => {
          const a = mix(-1.05, 1.05, u), out = Math.cos(a * 1.45) ** 0.8;
          const [k, y] = ([[0, -0.003], [1, -0.0035], [1.05, 0], [1, 0.0035], [0, 0.005]] as const)[Math.round(v * 4)]!;
          const r = 0.077 + 0.042 * k * out;
          return tilt([Math.sin(a) * r, 0.121 + y - 0.02 * k * k * out, Math.cos(a) * r * 1.05], 0.06, 0.06);
        }, { closed: false, light: (_u, v) => (v < 0.4 ? 0.55 : 0.9) }), color),
        pin(lean([0, 0.1885, -0.002]), 0.007, 0x3a322a),
      ];
    }
  }
}
