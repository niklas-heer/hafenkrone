import { bell, blob, clamp01, ease, mix, type Light, type Part, type Point, sheet, strand, TURN } from "./figureSculpt.ts";
import { LINEN, part, pin } from "./figureBody.ts";

// Heads turn on the neck joint at the origin. Hair and hats lie on the same
// skull, so they fit whoever wears them.

const CENTER = 0.08;
const RX = 0.0655, RY = 0.079, RZ = 0.069;
type Dir = Point;

/** Direction from the middle of the head: `a` turns around it with 0 in front, `p` runs from the top down. */
const facing = (a: number, p: number): Dir => [Math.sin(p) * Math.sin(a), Math.cos(p), Math.sin(p) * Math.cos(a)];
const toward = (d: Dir, x: number, y: number, z: number, width: number): number =>
  bell(Math.hypot(d[0] - x, d[1] - y, d[2] - z), width);
/** The same bump on both halves of the face. */
const both = (d: Dir, x: number, y: number, z: number, width: number): number =>
  toward([Math.abs(d[0]), d[1], d[2]], x, y, z, width);

function onHead(a: number, p: number, lift = 0): Point {
  const d = facing(a, p);
  const low = Math.max(0, -d[1]);
  const jaw = 1 - 0.27 * low ** 1.4;
  const nape = d[2] > 0 ? 1 - 0.08 * low : 1 - 0.36 * low;
  const face = 0.0048 * both(d, 0.52, -0.24, 0.8, 0.34) - 0.0048 * both(d, 0.37, 0.12, 0.92, 0.2) + 0.0022 * both(d, 0.33, 0.36, 0.87, 0.2)
    + 0.0055 * toward(d, 0, -0.84, 0.54, 0.3) + 0.0028 * toward(d, 0, -0.45, 0.89, 0.26);
  const out = face + lift;
  return [d[0] * (RX * jaw + out), CENTER + d[1] * (RY * (1 - 0.13 * low * low) + out), d[2] * (RZ * nape + out)];
}

/** Where the middle of an eye, brow or ear sits: x and y on the front of the face. */
function onFace(x: number, y: number, lift = 0): Point {
  const p = Math.acos((y - CENTER) / RY);
  const a = Math.asin(Math.min(1, x / (RX * Math.sin(p))));
  return onHead(a, p, lift);
}

export function face(skin: number, brows: number, own: boolean): Part[] {
  const parts: Part[] = [
    part(sheet(20, 12, (u, v) => onHead(u * TURN, Math.PI * mix(0.95, 0.05, v)), {
      start: 0, end: 0.001,
      light: (u, v): Light => {
        const d = facing(u * TURN, Math.PI * mix(0.95, 0.05, v));
        const chin = 1 - 0.18 * ease(-0.62, -0.98, d[1]);
        const socket = 1 - 0.13 * both(d, 0.37, 0.13, 0.92, 0.17);
        const blush = both(d, 0.52, -0.22, 0.82, 0.25);
        const s = chin * socket;
        const warm = ease(0.1, -0.9, d[1]);
        return [s * (1.03 + 0.03 * blush), s * (1 - 0.05 * warm - 0.23 * blush), s * (1 - 0.06 * warm - 0.24 * blush)];
      },
    }), skin, "skin", own),
    // Bridge, tip and wings of the nose
    part(blob([0.0078, 0.019, 0.0095], [0, 0.0775, 0.0685], [-0.36, 0, 0], 1, 8, 6, () => [1.02, 0.95, 0.92]), skin, "skin", own),
    part(blob([0.0106, 0.0068, 0.0082], [0, 0.0658, 0.0735], [0, 0, 0], 1, 8, 5, (_u, v) => [1.02 * mix(0.82, 1, v), 0.86 * mix(0.8, 1, v), 0.82 * mix(0.8, 1, v)]), skin, "skin", own),
  ];
  for (const side of [-1, 1]) {
    const eye = onFace(side * 0.0248, 0.0895, -0.0012);
    const yaw = side * 0.36;
    const at = (x: number, y: number, z: number): Point => [
      eye[0] + x * Math.cos(yaw) + z * Math.sin(yaw), eye[1] + y, eye[2] - x * Math.sin(yaw) + z * Math.cos(yaw)];
    parts.push(
      part(blob([0.0108, 0.0109, 0.0052], eye, [-0.06, yaw, 0], 1, 9, 6), 0xf8f1e6, "metal"),
      part(blob([0.0062, 0.0077, 0.0034], at(-side * 0.0006, -0.0003, 0.0034), [-0.06, yaw, 0], 1, 8, 5), 0x33211a, "metal"),
      part(blob([0.0023, 0.0025, 0.0014], at(0.0022, 0.0031, 0.0066), [0, yaw, 0], 1, 5, 4), 0xffffff),
      // Upper lid with its lashes
      part(strand([at(-side * 0.0112, 0.0022, 0.0022), at(-side * 0.0055, 0.0092, 0.0046), at(side * 0.0035, 0.0104, 0.0044), at(side * 0.0125, 0.0036, 0.0008)],
        () => 0.0012, () => 0.0019, eye, 4, 6), 0x3b231a),
      part(strand([onFace(side * 0.0125, 0.1118, 0.0022), onFace(side * 0.0245, 0.1152, 0.0026), onFace(side * 0.0375, 0.1082, 0.0018)],
        (t) => 0.0036 * (1 - 0.55 * t), () => 0.0021, [0, CENTER, 0], 5, 5), brows, "hair"),
      // Ear with a darker hollow
      part(blob([0.0065, 0.0155, 0.0105], [side * 0.0668, 0.0795, -0.003], [0.12, side * -0.32, side * 0.1], 0.9, 8, 6, () => [1.01, 0.88, 0.84]), skin, "skin", own),
      part(blob([0.003, 0.0085, 0.0055], [side * 0.0722, 0.081, -0.0005], [0.12, side * -0.32, side * 0.1], 1, 6, 4, () => [0.82, 0.6, 0.56]), skin, "skin", own),
    );
  }
  parts.push(
    part(strand([onFace(-0.0165, 0.0515, 0.0008), onFace(-0.008, 0.0462, 0.0012), onFace(0, 0.0448, 0.0014), onFace(0.008, 0.0462, 0.0012), onFace(0.0165, 0.0515, 0.0008)],
      (t) => 0.0008 + 0.0014 * Math.sin(Math.PI * t), () => 0.0013, [0, CENTER, 0], 4, 8), 0x83342c),
    part(strand([onFace(-0.0095, 0.0418, 0.0004), onFace(0, 0.0398, 0.0008), onFace(0.0095, 0.0418, 0.0004)],
      (t) => 0.001 + 0.0022 * Math.sin(Math.PI * t), () => 0.0016, [0, CENTER, 0], 5, 6, () => [1, 0.68, 0.64]), skin, "skin", own),
  );
  return parts;
}

// --- Hair ---------------------------------------------------------------------

export type Hair = "crop" | "bun" | "waves" | "beard" | "braids";

/** How far down the hair grows: high on the forehead, in front of the ear, down to the nape. */
function hairline(a: number, forehead = 0.92): number {
  const s = Math.abs(a > Math.PI ? a - TURN : a);
  return mix(mix(mix(forehead, 1.12, ease(0.35, 0.95, s)), 1.72, ease(1.02, 1.3, s)), 2.2, ease(1.75, 2.5, s));
}
const combed = (a: number, v: number): number => Math.sin(11 * a + 3.2 * v) * 0.6 + Math.sin(19 * a - 2 * v) * 0.4;

function scalp(color: number, own: boolean, forehead?: number): Part {
  return part(sheet(26, 7, (u, v) => {
    const a = u * TURN, down = 1 - v;
    const lift = 0.0085 + 0.0015 * combed(a, v) * ease(0, 0.4, down) - 0.007 * ease(0.8, 1, down);
    return onHead(a, 0.12 + (hairline(a, forehead) - 0.12) * down, lift);
  }, { end: 0.001, light: (u, v) => (0.86 + 0.13 * combed(u * TURN, v)) * mix(0.82, 1.1, ease(0, 0.75, v)) }), color, "hair", own);
}

/** A tapered lock that lies on the head from one direction to another. */
function lock(points: readonly Point[], width: number, thick: number, color: number, own: boolean, tone = 1): Part {
  return part(strand(points, (t) => width * Math.sin(Math.PI * (0.16 + 0.8 * t)) ** 0.8, (t) => thick * Math.sin(Math.PI * (0.16 + 0.8 * t)), [0, CENTER, 0], 6, 6,
    (u, v) => tone * (0.86 + 0.16 * Math.cos(u * TURN * 2) + 0.08 * Math.sin(v * 9))), color, "hair", own);
}

export function hair(style: Hair, color: number, own: boolean): Part[] {
  const parts = [scalp(color, own, style === "bun" || style === "braids" ? 0.86 : 0.94)];
  if (style === "crop" || style === "beard") {
    // A fringe brushed to one side
    for (let i = 0; i < 6; i++) {
      const a = -0.72 + i * 0.26;
      parts.push(lock([onHead(a - 0.34, 0.42, 0.008), onHead(a - 0.12, 0.72, 0.0135), onHead(a + 0.1, 0.95 + 0.05 * (i % 2), 0.0095)], 0.0135, 0.0055, color, own, 0.94 + 0.09 * (i % 2)));
    }
    parts.push(lock([onHead(2.4, 0.2, 0.007), onHead(2.9, 0.42, 0.0135), onHead(3.5, 0.62, 0.015)], 0.013, 0.006, color, own, 1.05));
  }
  if (style === "beard") {
    // Full beard around the mouth, and a moustache over it
    parts.push(part(sheet(16, 5, (u, v) => {
      const a = mix(-1.5, 1.5, u), s = Math.abs(a);
      const top = mix(mix(2.13, 1.93, ease(0.12, 0.42, s)), 1.55, ease(0.6, 1.35, s));
      const p = mix(2.72, top, v);
      const q = onHead(a, p, 0.0095 * Math.sin(Math.PI * Math.min(1, 0.12 + v * 0.95)) + 0.0014 * Math.sin(13 * a + 5 * v));
      return [q[0], q[1] - 0.012 * (1 - v) * bell(a, 0.6), q[2] + 0.006 * (1 - v) * bell(a, 0.6)];
    }, { closed: false, light: (u, v) => 0.8 + 0.16 * v + 0.1 * Math.sin(u * 40 + 5 * v) }), color, "hair", own));
    for (const side of [-1, 1]) {
      parts.push(lock([onFace(side * 0.001, 0.0565, 0.004), onFace(side * 0.0125, 0.0555, 0.0062), onFace(side * 0.0255, 0.0465, 0.0035)], 0.0058, 0.0042, color, own, 1.06));
    }
  }
  if (style === "bun" || style === "braids") {
    // Parted in the middle and drawn back over the ears
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        parts.push(lock([onHead(side * (0.05 + 0.16 * i), 0.62 - 0.12 * i, 0.007), onHead(side * (0.78 + 0.16 * i), 0.98 - 0.12 * i, 0.0125), onHead(side * (1.6 + 0.2 * i), 1.35 - 0.1 * i, 0.011), onHead(side * (2.4 + 0.1 * i), 1.5 - 0.08 * i, 0.007)],
          0.0145, 0.005, color, own, 0.92 + 0.08 * (i % 2)));
      }
    }
  }
  if (style === "bun") {
    parts.push(part(sheet(14, 7, (u, v) => {
      const a = u * TURN, p = Math.PI * mix(0.95, 0.06, v);
      const r = 0.0335 + 0.0024 * Math.sin(5 * a + 7 * v);
      return [Math.sin(p) * Math.sin(a) * r, 0.108 + Math.sin(p) * Math.cos(a) * r * 0.94, -0.083 - Math.cos(p) * r * 0.82];
    }, { start: 0, end: 0, light: (u, v) => 0.9 + 0.16 * Math.sin(5 * u * TURN + 7 * v) }), color, "hair", own));
    for (const side of [-1, 1]) parts.push(lock([onHead(side * 1.05, 1.02, 0.007), onHead(side * 1.16, 1.4, 0.009), onHead(side * 1.05, 1.82, 0.006)], 0.0052, 0.0038, color, own));
  }
  if (style === "waves") {
    for (let i = 0; i < 5; i++) {
      const a = -0.74 + i * 0.36;
      parts.push(lock([onHead(a * 0.3, 0.32, 0.008), onHead(a * 0.8, 0.7, 0.0135), onHead(a * 1.15, 1.0, 0.0085)], 0.0145, 0.0055, color, own, 0.94 + 0.1 * (i % 2)));
    }
    for (let i = 0; i < 11; i++) {
      const a = 1.28 + (i / 10) * (TURN - 2.56), curl = i % 2 ? 1 : -1;
      const start = onHead(a, 1.08, 0.0085), ear = onHead(a, 1.58, 0.0125);
      const [sx, sz] = [Math.sin(a), Math.cos(a)];
      const end = -0.018 - 0.008 * (i % 3);
      parts.push(lock([start, ear, [sx * 0.074 + sz * 0.005 * curl, 0.03, sz * 0.07 - 0.012 - sx * 0.005 * curl], [sx * 0.071 - sz * 0.006 * curl, end, sz * 0.066 - 0.014]],
        0.0195, 0.0085, color, own, 0.88 + 0.13 * (i % 2)));
    }
  }
  if (style === "braids") {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 7; i++) {
        const t = i / 6, sway = i % 2 ? 0.0035 : -0.0035;
        parts.push(part(blob([0.0105 - 0.003 * t, 0.0125, 0.0095 - 0.0025 * t],
          [side * (0.066 + 0.004 * Math.sin(3 * t)) + sway, 0.048 - 0.112 * t, -0.004 + 0.05 * ease(0, 0.8, t)], [0.35, 0, sway * 90], 1, 7, 5,
          (_u, v) => 0.82 + 0.24 * v), color, "hair", own));
      }
      parts.push(part(blob([0.0085, 0.0045, 0.0085], [side * 0.067, -0.066, 0.046], [0.3, 0, 0], 0.8, 7, 4), 0xb23a32));
      parts.push(lock([[side * 0.067, -0.066, 0.046], [side * 0.069, -0.076, 0.05], [side * 0.066, -0.088, 0.051]], 0.007, 0.006, color, own));
    }
  }
  return parts;
}

// --- Hats ---------------------------------------------------------------------

export type Hat = "straw" | "felt" | "beret" | "coif" | "knit" | "captain" | "flat";

/** Leans a hat back or to the side around the middle of the head. */
const tilt = (p: Point, back: number, side: number, x = 0, z = -0.004): Point => {
  const y = p[1] - 0.13;
  return [p[0] + x + y * side, 0.13 + y + p[2] * back - p[0] * side, p[2] + z - y * back];
};

function brimmed(color: number, own: boolean, reach: number, crown: readonly (readonly [number, number])[], band: number, straw: boolean): Part[] {
  const back = 0.1, side = 0.03;
  const wave = (a: number): number => 0.0065 * Math.sin(2 * a + 0.7) + 0.003 * Math.sin(3 * a);
  const plait = (a: number, k: number): number => (straw ? 0.06 * (k % 2 ? 1 : -1) + 0.05 * Math.sin(a * 30 + k * 2) : 0);
  const rows: [number, number][] = [[0.07, -0.004], [reach * 0.8, -0.006], [reach - 0.002, -0.003], [reach, 0.0005], [reach - 0.002, 0.003], [mix(0.07, reach, 0.7), 0.0025], [mix(0.07, reach, 0.35), 0.003], [0.068, 0.006]];
  const n = crown.length - 1;
  const at = (a: number, y: number, r: number): Point => {
    // Felt is pinched at the front of the crown.
    const pinch = straw ? 0 : 0.016 * ease(0.172, 0.2, y) * bell(Math.abs(Math.sin(a)) - 0.8, 0.5) * Math.max(0, Math.cos(a));
    return tilt([Math.sin(a) * (r - pinch), y, Math.cos(a) * r * 1.05], back, side);
  };
  return [
    part(sheet(28, 7, (u, v) => {
      const a = u * TURN, [r, y] = rows[Math.round(v * 7)]!;
      const out = clamp01((r - 0.07) / (reach - 0.07));
      return tilt([Math.sin(a) * r, 0.128 + y + out * (wave(a) - 0.01 * out), Math.cos(a) * r * 1.05], back, side);
    }, { light: (u, v) => (v < 0.4 ? 0.62 : 1) + plait(u * TURN, Math.round(v * 7)) }), color, "cloth", own),
    part(sheet(18, n, (u, v) => {
      const [y, r] = crown[Math.round(v * n)]!;
      return at(u * TURN, y, r);
    }, { end: straw ? 0.003 : -0.008, light: (u, v) => 0.88 + 0.16 * v + plait(u * TURN, Math.round(v * n)) }), color, "cloth", own),
    part(sheet(18, 3, (u, v) => {
      const r = 0.0745 + [0, 0.0022, 0.0022, -0.001][Math.round(v * 3)]!;
      return at(u * TURN, 0.1315 + 0.017 * v, r);
    }), band),
  ];
}

export function hat(kind: Hat, color: number, own: boolean, trim = 0x8a2f28): Part[] {
  switch (kind) {
    case "straw":
      return [
        ...brimmed(color, own, 0.136, [[0.128, 0.0735], [0.15, 0.0725], [0.168, 0.069], [0.182, 0.06], [0.19, 0.044], [0.193, 0.022]], trim, true),
        part(strand([[0.06, 0.142, -0.054], [0.075, 0.128, -0.078], [0.073, 0.102, -0.094]], (t) => 0.007 + 0.004 * t, () => 0.0018, [0, 0.13, 0], 6, 5), trim),
      ];
    case "felt":
      return brimmed(color, own, 0.118, [[0.128, 0.0735], [0.152, 0.0715], [0.176, 0.067], [0.196, 0.06], [0.204, 0.048], [0.203, 0.03]], trim, false);
    case "beret": {
      const gather = (a: number, v: number): number => Math.sin(13 * a) * bell(v - 0.2, 0.22);
      const rows: [number, number][] = [[0.122, 0.0755], [0.134, 0.0775], [0.143, 0.092], [0.156, 0.105], [0.172, 0.104], [0.186, 0.088], [0.194, 0.058], [0.1955, 0.026]];
      const lean = (p: Point): Point => tilt(p, 0.13, 0.17, 0.004 + 0.1 * Math.max(0, p[1] - 0.135) * 2);
      const quill = [[-0.079, 0.146, 0.044], [-0.1, 0.183, 0.024], [-0.108, 0.216, -0.022], [-0.096, 0.232, -0.076]] as const;
      return [
        part(sheet(26, 7, (u, v) => {
          const a = u * TURN, [y, r] = rows[Math.round(v * 7)]!;
          const w = r + 0.0022 * gather(a, v);
          return lean([Math.sin(a) * w, y, Math.cos(a) * w * 1.02]);
        }, { end: 0.0005, light: (u, v) => 0.8 + 0.24 * ease(0.1, 0.75, v) + 0.1 * gather(u * TURN, v) }), color, "cloth", own),
        // A gull's feather behind a brass pin
        part(strand(quill, (t) => 0.0135 * Math.sin(Math.PI * (0.12 + 0.84 * t)) ** 0.7, () => 0.0016, [0, 0.15, 0], 6, 9, (_u, v) => 1 - 0.28 * v * v), 0xfaf1df),
        part(strand(quill, () => 0.0011, () => 0.0026, [0, 0.15, 0], 4, 8), 0xc9b48e),
        pin([-0.0775, 0.144, 0.047], 0.0085),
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
        part(sheet(28, 7, (u, v) => cap(u * TURN, 1 - v, 0.0205 + 0.0016 * pleat(u * TURN, 1 - v)), {
          end: 0.001, light: (u, v) => 0.84 + 0.16 * v + 0.09 * pleat(u * TURN, 1 - v),
        }), color, "cloth", own),
        // A small frill frames the face
        part(sheet(52, 2, (u, v) => {
          const a = mix(-1.5, 1.5, u), w = 0.0032 * Math.cos(u * 13 * TURN) * (1 - v);
          const q = onHead(a, edge(a < 0 ? a + TURN : a) + 0.13 * (1 - v), 0.0205 + w + 0.002 * (1 - v));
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
        }, { end: 0.001, light: (u, v) => 0.92 + 0.12 * v + 0.05 * rib(u * TURN) }), color, "cloth", own),
        part(sheet(32, 4, (u, v) => {
          const a = u * TURN;
          const r = [0.077, 0.0855, 0.087, 0.0855, 0.077][Math.round(v * 4)]! + 0.0014 * rib(a);
          return lean([Math.sin(a) * r, mix(0.112, 0.146, v), Math.cos(a) * r * 1.03]);
        }, { light: (u, v) => 0.78 + 0.16 * v + 0.12 * rib(u * TURN) }), color, "cloth", own),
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
        }, { end: 0.002, light: (_u, v) => 0.86 + 0.16 * v }), color, "cloth", own),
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
      const lean = (p: Point): Point => tilt(p, -0.1, 0.05);
      const rows: [number, number, number][] = [[0.12, 0.0755, 0], [0.133, 0.079, 0.002], [0.146, 0.0885, 0.005], [0.158, 0.087, 0.005], [0.168, 0.071, 0.003], [0.172, 0.04, 0]];
      return [
        part(sheet(20, 5, (u, v) => {
          const a = u * TURN, [y, r, z] = rows[Math.round(v * 5)]!;
          return lean([Math.sin(a) * r, y + 0.007 * v * -Math.cos(a), Math.cos(a) * r * 1.06 + z]);
        }, { end: 0.001, light: (u, v) => 0.84 + 0.2 * v + 0.05 * Math.cos(8 * u * TURN) }), color, "cloth", own),
        part(sheet(10, 4, (u, v) => {
          const a = mix(-0.95, 0.95, u), out = Math.cos(a * 1.6);
          const [k, y] = ([[0, -0.004], [1, -0.003], [1.04, 0], [1, 0.003], [0, 0.004]] as const)[Math.round(v * 4)]!;
          const r = 0.077 + 0.027 * k * out;
          return [Math.sin(a) * r, 0.121 + y - 0.01 * k * out, Math.cos(a) * r * 1.05];
        }, { closed: false, light: () => 0.8 }), color, "cloth", own),
        pin(lean([0, 0.1765, 0]), 0.007),
      ];
    }
  }
}
