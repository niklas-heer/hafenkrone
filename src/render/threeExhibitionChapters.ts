import * as THREE from "#island-scene";
import {
  arc, archOutline, archWall, bar, bell, bellcast, BRASS, BRICK, canvas, CARVED, circle, draped, DRIFTWOOD, flowing, paint, polygon, puff, rect, shade, sheetOf, tube, Yard,
  type Tint, type V2, type V3,
} from "./threeLandmarkKit.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

/**
 * The ten chapters of the floating exhibition. Each has its own colours, a show piece on the terrace,
 * a smaller stand next to it and one thing that moves.
 */
export const EXHIBITION_CHAPTERS = ["carpenters", "textile", "bakers", "smiths", "cider", "roads", "learning", "festivals", "merchants", "city"] as const;
export type ExhibitionChapterId = (typeof EXHIBITION_CHAPTERS)[number];
type BankKey = keyof PaintedMaterialBank;

export interface ChapterTheme { readonly id: ExhibitionChapterId; readonly tile: BankKey; readonly tileTint: Tint; readonly stripes: BankKey; readonly accent: Tint; readonly second: Tint; readonly wall: BankKey; readonly wallTint: Tint }
const CREAM = paint(0xf4e7c9), WHITE: Tint = [1, 1, 1], INK = paint(0x23303f), IRON: Tint = [0.09, 0.095, 0.1], OAK: Tint = [1, 0.95, 0.9];
const theme = (id: ExhibitionChapterId, tile: BankKey, stripes: BankKey, accent: number, second: number, wall: Tint | "brick" | "stone", tileTint: Tint = WHITE): ChapterTheme => ({
  id, tile, tileTint, stripes, accent: paint(accent), second: paint(second),
  ...(wall === "brick" ? { wall: "stoneMasonry", wallTint: BRICK } : wall === "stone" ? { wall: "stoneMasonry", wallTint: [1.05, 1.02, 0.96] } : { wall: "plasterPlain", wallTint: wall }),
});
export const CHAPTER_THEMES: readonly ChapterTheme[] = [
  theme("carpenters", "roofShingle", "stripeOchre", 0x3f6b4a, 0xe0a63a, [1, 0.9, 0.68]),
  theme("textile", "roofSlate", "stripeBlue", 0x466a90, 0xbf4a38, [0.68, 0.83, 1]),
  theme("bakers", "roofTerracotta", "stripeRed", 0xb2543c, 0xe3a536, [1.05, 0.8, 0.47]),
  theme("smiths", "roofSlate", "stripeRed", 0x8f2f26, 0xd99a2b, "brick", [0.72, 0.72, 0.76]),
  theme("cider", "roofGreen", "stripeOchre", 0x4f7a35, 0xd8442c, [0.86, 0.98, 0.68]),
  theme("roads", "roofSlate", "stripeBlue", 0x4a6b86, 0xe6d3a2, "stone", [0.95, 0.95, 0.9]),
  theme("learning", "roofSlate", "stripeBlue", 0x3b5474, 0xe2b23c, [1.02, 0.99, 0.94]),
  theme("festivals", "roofCrimson", "stripeRed", 0xad4036, 0xe9b53c, [1.05, 0.77, 0.65]),
  theme("merchants", "roofGreen", "stripeOchre", 0x23614c, 0xd9a441, "brick", [0.86, 0.95, 0.95]),
  theme("city", "roofTerracotta", "stripeRed", 0xa63e42, 0x466a90, [1.03, 0.97, 0.86], [1.05, 0.96, 0.9]),
];

/** A piece that moves on its own. It turns around `at`. */
interface Feature { at: V3; draw(y: Yard): void; move(o: THREE.Group, t: number): void }

const table = (y: Yard, w: number, d: number, h: number, cloth: Tint, trim: Tint): void => {
  // A draped show table with a scalloped border.
  const s = rect(w / 2, d / 2);
  y.course(s, [[0.012, 0], [0.004, h - 0.02], [0, h]], y.mats.pennantCream, { cap: true, tint: cloth });
  y.course(s, [[0.014, h - 0.055], [0.009, h - 0.035]], y.mats.pennantCream, { tint: trim });
};
const sack = (y: Yard, x: number, z: number, h: number, fill?: Tint): void => {
  y.at([x, 0, z], x * 7, () => {
    y.turned(flowing([[h * 0.3, 0], [h * 0.42, h * 0.12], [h * 0.4, h * 0.45], [h * 0.31, h * 0.78], [h * 0.37, h]], 2), y.mats.pennantCream, [0, 0, 0], { sides: 11, smooth: true, tint: paint(0xd6bd8c) });
    if (fill) y.add(puff(h * 0.33, h * 0.16, h * 0.33, 10, 6, 1, 0.06), y.mats.pennantCream, { pos: [0, h * 0.93, 0], tint: fill, uv: "keep" });
    else y.add(puff(h * 0.12, h * 0.16, h * 0.12, 7, 5, 1, 0.2), y.mats.pennantCream, { pos: [0, h * 1.02, 0], tint: paint(0xcbb181), uv: "keep" });
  });
};
const basket = (y: Yard, pos: V3, r: number, fruit: readonly Tint[]): void => {
  y.at(pos, 0, () => {
    const rows: V2[] = [];
    for (let i = 0; i < 6; i++) rows.push([r * (0.76 + i * 0.045), i * r * 0.17], [r * (0.82 + i * 0.045), (i + 0.5) * r * 0.17]);
    y.turned([...rows, [r * 1.06, r], [r * 0.94, r * 1.02], [r * 0.9, r * 0.8]], y.mats.ropeHemp, [0, 0, 0], { sides: 14, tint: [0.95, 0.85, 0.7] });
    for (let i = 0; i < 11; i++) { const a = i * 2.4, d = r * 0.72 * Math.sqrt(i / 11); y.add(puff(r * 0.27, r * 0.25, r * 0.27, 7, 5), y.mats.pennantCream, { pos: [Math.sin(a) * d, r * (1.12 - 0.3 * (d / r)), Math.cos(a) * d], tint: fruit[i % fruit.length]!, uv: "keep" }); }
  });
};
const sheaf = (y: Yard, x: number, z: number, h: number): void => {
  y.at([x, 0, z], 0, () => {
    const straw = paint(0xe0ad4a);
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4, d = 0.03 * Math.sqrt(i / 16), lean = d * 3.1;
      y.add(tube([[Math.sin(a) * d * 1.6, 0, Math.cos(a) * d * 1.6], [Math.sin(a) * d * 0.8, h * 0.45, Math.cos(a) * d * 0.8], [Math.sin(a) * lean, h * 0.86, Math.cos(a) * lean]], 0.0055, 4), y.mats.pennantCream, { tint: shade(straw, 0.85 + (i % 4) * 0.08), uv: "keep" });
      y.add(puff(0.0115, h * 0.1, 0.0115, 5, 4), y.mats.pennantCream, { pos: [Math.sin(a) * lean * 1.14, h * 0.93, Math.cos(a) * lean * 1.14], tint: shade(straw, 1.1), uv: "keep" });
    }
    y.ring(0.036, 0.01, y.mats.ropeHemp, [0, h * 0.45, 0], [Math.PI / 2, 0, 0], undefined, 10, 5);
  });
};
const loaf = (y: Yard, pos: V3, r: number, long = 1.4, yaw = 0): void => {
  y.at(pos, yaw, () => {
    y.add(puff(r * long, r * 0.72, r, 10, 6), y.mats.pennantCream, { pos: [0, r * 0.5, 0], tint: paint(0xc98338), uv: "keep" });
    for (const x of [-0.5, 0, 0.5]) y.add(puff(r * 0.13, r * 0.08, r * 0.5, 6, 4), y.mats.pennantCream, { pos: [x * r * long, r * 1.17 - Math.abs(x) * r * 0.2, 0], rot: [0, 0.5, 0], tint: paint(0xf0cf95), uv: "keep" });
  });
};

/** A lantern of painted paper. The light shines through a clear band. */
const paperLantern = (y: Yard, pos: V3, r: number, tint: Tint): void => {
  y.add(puff(r, r * 1.16, r, 12, 8), y.mats.pennantCream, { pos, tint, uv: "keep" });
  for (const h of [-0.32, 0.32]) y.turned([[r * 0.95, (h - 0.12) * r], [r * 0.97, (h + 0.12) * r]], y.mats.windowGlow, pos, { sides: 12, uv: "lit" });
};

/** The show piece at the origin. It fills about half a tile. */
export function showPiece(y: Yard, c: ChapterTheme): Feature {
  const { mats } = y;
  const { woodPlank, woodDark, pennantCream: cream, gold, stoneMasonry: stone } = mats;
  switch (c.id) {
    case "carpenters": {
      // A boat in frame on the stocks. The last strakes are still missing.
      for (const x of [-0.2, 0.2]) { y.block(0.05, 0.06, 0.26, woodDark, [x, 0.03, 0], { tint: DRIFTWOOD }); y.block(0.04, 0.07, 0.05, woodDark, [x, 0.09, 0], { tint: DRIFTWOOD }); }
      const half = (t: number): number => 0.135 * (1 - Math.abs(t) ** 2.6), low = (t: number): number => 0.13 + 0.09 * Math.max(0, Math.abs(t) - 0.55) ** 1.4 * 3;
      const side = (v: number, s: number): V3[] => Array.from({ length: 11 }, (_, i): V3 => { const t = -0.96 + i * 0.192; return [t * 0.3, low(t) + (0.17 + 0.05 * t * t) * v, s * half(t) * Math.sin(Math.min(1, v * 1.15) * Math.PI * 0.5) ** 0.7]; });
      for (const s of [-1, 1]) { for (const v of [0.12, 0.3, 0.48]) y.add(tube(side(v, s), 0.0125, 5), woodPlank, { uv: "keep" }); y.add(tube(side(1, s), 0.009, 5), woodPlank, { uv: "keep", tint: OAK }); }
      for (let i = -4; i <= 4; i++) {
        const t = i * 0.21;
        const rib = Array.from({ length: 13 }, (_, k): V2 => { const v = Math.abs(k - 6) / 6; return [(k < 6 ? -1 : 1) * half(t) * Math.sin(Math.min(1, v * 1.15) * Math.PI * 0.5) ** 0.7 * 0.96, low(t) + (0.18 + 0.05 * t * t) * v]; });
        y.at([t * 0.3, 0, 0], Math.PI / 2, () => y.add(bar(rib, 0.017, 0.016), woodDark, { uv: "keep", tint: [1.9, 1.7, 1.5] }));
      }
      y.add(bar([[-0.33, 0.38], [-0.3, 0.16], [-0.2, 0.125], [0.2, 0.125], [0.3, 0.17], [0.35, 0.4]], 0.026, 0.024), woodDark, { uv: "keep", tint: [1.7, 1.5, 1.35] });
      y.turned([[0.055, 0], [0.055, 0.03], [0.03, 0.05], [0.026, 0.6], [0.036, 0.61], [0.036, 0.63], [0, 0.64]], woodDark, [-0.1, 0, -0.2], { sides: 9, uv: "grain", tint: DRIFTWOOD });
      return {
        at: [-0.1, 0.55, -0.2],
        draw: (f) => {
          // A derrick swings a beam over the hull.
          f.beam([0, -0.12, 0], [0.34, 0.24, 0], 0.036, 0.036, woodPlank);
          f.add(tube([[0, 0.1, 0], [0.33, 0.24, 0]], 0.006, 4), mats.ropeHemp, { uv: "keep" });
          f.at([0.33, 0.2, 0], [Math.PI / 2, 0, 0], () => f.turned([[0.02, -0.01], [0.026, -0.008], [0.02, 0], [0.026, 0.008], [0.02, 0.01]], gold, [0, 0, 0], { sides: 12, tint: BRASS }));
          f.add(tube([[0.33, 0.19, 0], [0.33, 0.06, 0]], 0.006, 4), mats.ropeHemp, { uv: "keep" });
          for (const s of [-1, 1]) f.add(tube([[0.33, 0.06, 0], [0.33 + s * 0.08, 0, 0]], 0.005, 4), mats.ropeHemp, { uv: "keep" });
          f.block(0.24, 0.036, 0.04, woodPlank, [0.33, -0.015, 0]);
        },
        move: (o, t) => { o.rotation.y = 0.3 * Math.sin(t * 0.55); },
      };
    }
    case "textile": {
      // A loom with a striped cloth half finished.
      for (const x of [-0.24, 0.24]) {
        for (const z of [-0.13, 0.13]) y.block(0.036, z < 0 ? 0.66 : 0.34, 0.036, woodDark, [x, z < 0 ? 0.33 : 0.17, z], { tint: DRIFTWOOD });
        for (const h of [0.07, 0.3]) y.block(0.03, 0.036, 0.28, woodDark, [x, h, 0], { tint: DRIFTWOOD });
        y.beam([x, 0.33, 0.13], [x, 0.62, -0.13], 0.026, 0.026, woodDark, DRIFTWOOD);
      }
      y.block(0.56, 0.05, 0.045, woodDark, [0, 0.66, -0.13], { tint: DRIFTWOOD });
      y.block(0.5, 0.034, 0.08, woodPlank, [0, 0.21, 0.24]);
      for (const x of [-0.2, 0.2]) y.block(0.03, 0.2, 0.06, woodDark, [x, 0.1, 0.24], { tint: DRIFTWOOD });
      for (const [h, z, r] of [[0.31, 0.13, 0.03], [0.6, -0.1, 0.036]] as const) y.at([-0.22, h, z], [0, 0, -Math.PI / 2], () => y.turned([[r, 0], [r, 0.44]], cream, [0, 0, 0], { sides: 10, tint: r > 0.033 ? CREAM : c.second }));
      const stripes = [c.accent, CREAM, c.second, CREAM, c.accent, CREAM, c.second, CREAM, c.accent];
      stripes.forEach((t, i) => { const x0 = -0.2 + i * 0.0445; y.add(draped([[0.13, 0.342], [0.03, 0.44], [-0.075, 0.63]].map(([z, h]): V2 => [z!, h!]), x0, x0 + 0.0445), cream, { tint: t, uv: "keep" }); });
      for (const h of [0.45, 0.5]) y.block(0.46, 0.012, 0.014, woodPlank, [0, h, 0.045 - (h - 0.45)]);
      return {
        at: [0, 0.72, -0.19],
        draw: (f) => {
          // Freshly dyed lengths dry on a rail.
          f.add(tube([[-0.31, 0.02, 0], [0.31, 0.02, 0]], 0.012, 6), woodPlank, { uv: "keep" });
          [c.second, paint(0xe2b23c), c.accent].forEach((t, i) => {
            const x = -0.2 + i * 0.2, w = 0.078;
            f.add(canvas([x - w, -0.44 - (i % 2) * 0.05, 0.02], [x + w, -0.46 - (i % 2) * 0.05, 0.03], [x - w, 0.03, 0], [x + w, 0.03, 0], [0, 0, 0.03 * (i % 2 ? -1 : 1)], 5, () => t), cream, { uv: "keep" });
          });
        },
        move: (o, t) => { o.rotation.x = 0.09 * Math.sin(t * 1.5) + 0.03 * Math.sin(t * 3.7); },
      };
    }
    case "bakers": {
      // A tower mill as a model, with sails that turn.
      y.course(polygon(0.2, 8), [[0.02, 0], [0.02, 0.05], [0, 0.06], [0, 0.12], [0.03, 0.13], [0.03, 0.155], [-0.05, 0.16]], cream, { cap: true, tint: c.accent });
      y.course(polygon(0.15, 8), [[0, 0.155], [-0.05, 0.56]], stone, { tint: [1.08, 1.05, 0.98], tile: 1.8 });
      y.course(polygon(0.13, 8), [[0, 0.3], [0.075, 0.3], [0.075, 0.318], [0, 0.32]], woodPlank, { tint: OAK });
      for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; y.painted(0.008, 0.06, 0.008, WHITE, [Math.sin(a) * 0.192, 0.348, Math.cos(a) * 0.192]); }
      y.ring(0.192, 0.0055, cream, [0, 0.38, 0], [Math.PI / 2, 0, 0], WHITE, 24, 4);
      y.at([0, 0.16, 0.146], [-0.12, 0, 0], () => y.door(0.075, 0.12, c.accent, cream, { frameTint: CARVED }));
      for (const a of [0, Math.PI / 2, -Math.PI / 2]) y.at([0, 0.42, 0], a, () => y.at([0, 0, 0.12], [-0.12, 0, 0], () => y.window(0.045, 0.065, { cols: 2, rows: 2 })));
      y.course(polygon(0.105, 8), tiled8(), mats[c.tile], { cap: true, tint: c.tileTint });
      y.turned([[0.012, 0], [0.018, 0.02], [0, 0.05]], gold, [0, 0.74, 0], { sides: 8, tint: BRASS });
      y.at([0, 0.605, 0.07], [Math.PI / 2, 0, 0], () => y.turned([[0.02, 0], [0.016, 0.1]], woodDark, [0, 0, 0], { sides: 8, tint: DRIFTWOOD }));
      return {
        at: [0, 0.605, 0.18],
        draw: (f) => {
          f.at([0, 0, 0], [Math.PI / 2, 0, 0], () => f.turned([[0.026, -0.02], [0.026, 0.01], [0.014, 0.025], [0, 0.03]], gold, [0, 0, 0], { sides: 10, tint: BRASS }));
          for (let i = 0; i < 4; i++) f.at([0, 0, 0], [0, 0, (i / 4) * Math.PI * 2 + 0.3], () => {
            f.block(0.016, 0.36, 0.016, woodDark, [0, 0.18, 0], { tint: DRIFTWOOD });
            for (let k = 0; k < 7; k++) f.painted(0.07, 0.006, 0.006, WHITE, [0.036, 0.09 + k * 0.042, 0.004]);
            f.painted(0.006, 0.27, 0.006, WHITE, [0.07, 0.215, 0.004]);
            f.add(sheetOf([[0.006, 0.09], [0.066, 0.09], [0.066, 0.34], [0.006, 0.34]]), cream, { pos: [0, 0, 0.009], tint: i % 2 ? CREAM : c.second, uv: "keep" });
          });
        },
        move: (o, t) => { o.rotation.z = -t * 0.8; },
      };
    }
    case "smiths": {
      // A harbour bell in an iron-bound frame.
      for (const s of [-1, 1]) {
        y.block(0.05, 0.05, 0.34, woodDark, [s * 0.2, 0.025, 0], { tint: DRIFTWOOD });
        for (const z of [-1, 1]) y.beam([s * 0.2, 0.03, z * 0.14], [s * 0.2, 0.62, z * 0.03], 0.045, 0.045, woodDark, DRIFTWOOD);
        y.block(0.055, 0.03, 0.11, cream, [s * 0.2, 0.56, 0], { tint: IRON });
      }
      y.block(0.52, 0.06, 0.09, woodDark, [0, 0.64, 0], { tint: DRIFTWOOD });
      y.at([0, 0.675, 0], 0, () => y.gable(0.44, 0.15, 0.09, mats[c.tile], { eave: 0.04, verge: 0.05, board: c.accent, tint: c.tileTint, flare: 0.1 }));
      return {
        at: [0, 0.6, 0],
        draw: (f) => {
          f.add(bell(0.15, 24), gold, { pos: [0, -0.02, 0], tint: [1, 0.85, 0.66], uv: "keep" });
          for (const [r, h] of [[0.142, -0.262], [0.083, -0.09]] as const) f.ring(r, 0.005, gold, [0, h, 0], [Math.PI / 2, 0, 0], BRASS, 24, 4);
          f.block(0.12, 0.03, 0.04, cream, [0, -0.012, 0], { tint: IRON });
          f.add(tube([[0, -0.15, 0], [0, -0.29, 0]], 0.009, 5), cream, { tint: IRON, uv: "keep" });
          f.add(puff(0.028, 0.032, 0.028, 9, 7), cream, { pos: [0, -0.29, 0], tint: IRON, uv: "keep" });
        },
        move: (o, t) => { o.rotation.z = 0.2 * Math.sin(t * 2.1); },
      };
    }
    case "cider": {
      // The press: juice runs from the slatted basket into a tub.
      y.course(circle(0.23, 18), [[0, 0.06], [0.01, 0.065], [0.01, 0.12], [-0.02, 0.12], [-0.03, 0.09]], woodPlank, { cap: true, tint: OAK });
      for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 0.5; y.block(0.05, 0.08, 0.05, woodDark, [Math.sin(a) * 0.17, 0.03, Math.cos(a) * 0.17], { tint: DRIFTWOOD }); }
      for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; y.block(0.035, 0.24, 0.014, woodPlank, [Math.sin(a) * 0.15, 0.22, Math.cos(a) * 0.15], { rot: [0, a, 0] }); }
      for (const h of [0.14, 0.31]) y.ring(0.16, 0.0075, cream, [0, h, 0], [Math.PI / 2, 0, 0], IRON, 24, 4);
      y.course(circle(0.14, 14), [[0, 0.32], [-0.001, 0.322]], cream, { cap: true, tint: paint(0xb88a3c) });
      for (const s of [-1, 1]) y.block(0.05, 0.62, 0.06, woodDark, [s * 0.235, 0.31, 0], { tint: DRIFTWOOD });
      y.block(0.6, 0.075, 0.09, woodDark, [0, 0.6, 0], { tint: DRIFTWOOD });
      y.block(0.05, 0.016, 0.12, cream, [0, 0.085, 0.26], { tint: IRON });
      y.at([0, 0, 0.31], 0, () => { y.turned([[0.06, 0], [0.075, 0.07], [0.068, 0.07], [0.06, 0.05]], woodPlank, [0, 0, 0], { sides: 12, uv: "grain" }); y.course(circle(0.064, 12), [[0, 0.055], [-0.001, 0.056]], cream, { cap: true, tint: paint(0xd99a3a) }); });
      return {
        at: [0, 0.6, 0],
        draw: (f) => {
          const screw: V2[] = [];
          for (let i = 0; i < 13; i++) screw.push([0.021, -0.26 + i * 0.034], [0.028, -0.243 + i * 0.034]);
          f.turned(screw, cream, [0, 0, 0], { sides: 10, tint: [0.3, 0.3, 0.32] });
          f.course(circle(0.125, 16), [[-0.02, -0.29], [0, -0.285], [0, -0.26], [-0.02, -0.25]], woodPlank, { cap: true });
          f.at([0, 0.17, 0], [0, 0, Math.PI / 2], () => f.turned([[0.012, -0.22], [0.015, 0], [0.012, 0.22]], woodPlank, [0, 0, 0], { sides: 8, uv: "grain" }));
          for (const s of [-1, 1]) f.add(puff(0.022, 0.022, 0.022, 8, 6), gold, { pos: [s * 0.225, 0.17, 0], tint: BRASS, uv: "keep" });
        },
        move: (o, t) => { o.rotation.y = 0.9 * Math.sin(t * 0.7); o.position.y = 0.6 - 0.018 * Math.sin(t * 0.7); },
      };
    }
    case "roads": {
      // A stone bridge as a model, over painted water.
      table(y, 0.6, 0.36, 0.2, c.accent, c.second);
      y.block(0.58, 0.014, 0.34, cream, [0, 0.206, 0], { tint: paint(0x5f9a4d) });
      y.block(0.24, 0.016, 0.345, cream, [0, 0.207, 0], { tint: paint(0x3f86b4) });
      y.add(archWall(0.54, 0.17, 0.26, 0.13, 0.17, 12), stone, { pos: [0, 0.205, 0], tile: 2.6 });
      y.at([0, 0.205, 0], 0, () => { for (const s of [0, Math.PI]) y.at([0, 0, 0], s, () => y.at([0, 0, 0.086], 0, () => y.voussoirs([[0.145, 0], ...arc(0.145, 14).map(([a, b]): V2 => [a, b])].reverse() as V2[], 0.03, 0.02, cream, CARVED))); });
      y.block(0.54, 0.012, 0.13, mats.cobble, [0, 0.378, 0], { tile: 3 });
      for (const s of [-1, 1]) y.block(0.56, 0.036, 0.022, cream, [0, 0.39, s * 0.076], { tint: CARVED });
      for (const x of [-1, 1]) for (const s of [-1, 1]) y.block(0.036, 0.07, 0.036, cream, [x * 0.262, 0.4, s * 0.076], { tint: CARVED });
      for (const [x, z] of [[-0.24, 0.13], [0.22, -0.13], [0.25, 0.12]] as const) y.bush([x, 0.235, z], 0.032);
      // Tripod of the surveyor
      for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; y.beam([Math.sin(a) * 0.12 - 0.05, 0, Math.cos(a) * 0.12 - 0.3], [-0.05, 0.56, -0.3], 0.02, 0.02, woodPlank); }
      y.turned([[0.03, 0.54], [0.036, 0.55], [0.036, 0.57], [0.02, 0.58]], gold, [-0.05, 0, -0.3], { sides: 12, tint: BRASS });
      return {
        at: [-0.05, 0.58, -0.3],
        draw: (f) => {
          f.turned([[0.05, 0], [0.056, 0.008], [0.056, 0.018], [0.02, 0.024], [0.014, 0.05]], gold, [0, 0, 0], { sides: 18, tint: BRASS });
          for (const s of [-1, 1]) f.block(0.012, 0.09, 0.022, gold, [s * 0.036, 0.07, 0], { tint: BRASS });
          f.at([0, 0.105, 0], [Math.PI / 2 - 0.08, 0, 0], () => f.turned([[0.019, -0.1], [0.019, -0.07], [0.014, -0.066], [0.016, 0.05], [0.023, 0.06], [0.023, 0.1], [0.018, 0.1], [0.016, 0.09]], gold, [0, 0, 0], { sides: 12, tint: BRASS }));
          f.ring(0.043, 0.004, gold, [0.045, 0.105, 0], [0, Math.PI / 2, 0], BRASS, 18, 4);
        },
        move: (o, t) => { o.rotation.y = 0.7 * Math.sin(t * 0.45) + 0.3; },
      };
    }
    case "learning": {
      // An armillary sphere as tall as a person, on a carved foot.
      y.course(polygon(0.17, 8), [[0.03, 0], [0.03, 0.04], [0.01, 0.055], [0, 0.07], [-0.01, 0.2], [0.012, 0.215], [0.025, 0.24], [0.015, 0.26], [-0.06, 0.27]], cream, { cap: true, tint: CARVED });
      y.turned(flowing([[0.07, 0.26], [0.035, 0.29], [0.05, 0.32], [0.022, 0.35]], 2), gold, [0, 0, 0], { sides: 14, smooth: true, tint: BRASS });
      y.add(bar(arc(0.235, 20, Math.PI, Math.PI * 2), 0.022, 0.026), gold, { pos: [0, 0.585, 0], tint: BRASS, uv: "keep" });
      y.ring(0.235, 0.013, gold, [0, 0.585, 0], [Math.PI / 2, 0, 0], BRASS, 36, 6);
      return {
        at: [0, 0.585, 0],
        draw: (f) => {
          for (const [r, a, b, w] of [[0.205, 0, 0, 0.0075], [0.205, 0, Math.PI / 2, 0.0075], [0.198, Math.PI / 2, 0, 0.0085], [0.19, Math.PI / 2 - 0.41, 0, 0.0115]] as const) f.ring(r, w, gold, [0, 0, 0], [a, b, 0], w > 0.01 ? [1, 0.95, 0.85] : BRASS, 34, 5);
          for (const h of [-0.13, 0.13]) f.ring(0.152, 0.006, gold, [0, h, 0], [Math.PI / 2, 0, 0], BRASS, 26, 4);
          f.add(tube([[0, -0.22, 0], [0, 0.22, 0]], 0.0065, 5), gold, { tint: BRASS, uv: "keep" });
          f.add(puff(0.062, 0.062, 0.062, 16, 11), cream, { tint: paint(0x3b74b8), uv: "keep" });
          for (const [a, b, r] of [[0.4, 0.5, 0.04], [2.2, 0.1, 0.034], [3.9, 0.6, 0.03], [5, -0.5, 0.036]] as const) f.at([0, 0, 0], [0, a, 0], () => f.at([0, 0, 0], [-b, 0, 0], () => f.add(puff(r, r * 0.8, 0.012, 9, 6, a, 0.2), cream, { pos: [0, 0, 0.054], tint: paint(0x6d9a4e), uv: "keep" })));
        },
        move: (o, t) => { o.rotation.set(0.41, 0, 0); o.rotation.y = t * 0.35; },
      };
    }
    case "festivals": {
      // A maypole with ribbons and a wreath.
      y.course(circle(0.2, 20), [[0.02, 0], [0.02, 0.05], [0.005, 0.065], [0, 0.11], [-0.03, 0.12]], cream, { cap: true, tint: c.accent });
      y.course(circle(0.2, 20), [[0.022, 0.018], [0.024, 0.03]], cream, { tint: c.second });
      for (let i = 0; i < 8; i++) {
        const [a, b] = [0.11 + i * 0.105, 0.11 + (i + 1) * 0.105];
        y.turned([[0.028, a], [0.026, b]], cream, [0, 0, 0], { sides: 12, tint: i % 2 ? CREAM : c.accent });
      }
      y.blossoms(14, (q, i) => { const a = i * 0.45; return [Math.sin(a) * 0.17, 0.13 + q() * 0.01, Math.cos(a) * 0.17]; }, [c.second, c.accent, WHITE], 0.022);
      return {
        at: [0, 0.95, 0],
        draw: (f) => {
          f.add(puff(0.036, 0.036, 0.036, 12, 8), gold, { pos: [0, 0.09, 0], tint: BRASS, uv: "keep" });
          f.turned([[0.026, -0.02], [0.03, 0.02], [0.012, 0.05]], gold, [0, 0, 0], { sides: 10, tint: BRASS });
          f.ring(0.19, 0.026, mats.foliageOakSun, [0, -0.05, 0], [Math.PI / 2, 0, 0], undefined, 20, 6);
          for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; f.add(tube([[0, 0.05, 0], [Math.sin(a) * 0.19, -0.04, Math.cos(a) * 0.19]], 0.005, 4), mats.ropeHemp, { uv: "keep" }); }
          f.blossoms(18, (q, i) => { const a = (i / 18) * Math.PI * 2; return [Math.sin(a) * (0.19 + 0.03 * (q() - 0.3)), -0.028 - 0.03 * q(), Math.cos(a) * (0.19 + 0.03 * (q() - 0.3))]; }, [c.accent, c.second, WHITE], 0.021);
          for (let i = 0; i < 8; i++) {
            const a = ((i + 0.5) / 8) * Math.PI * 2, w = 0.1;
            const p = (b: number, r: number, h: number): V3 => [Math.sin(b) * r, h, Math.cos(b) * r];
            f.add(canvas(p(a + 0.28, 0.27, -0.6), p(a + 0.28 + w, 0.27, -0.6), p(a, 0.2, -0.07), p(a + w * 0.9, 0.2, -0.07), [Math.sin(a) * 0.04, 0, Math.cos(a) * 0.04], 5, () => [c.accent, WHITE, c.second, paint(0x2f69a3)][i % 4]!), cream, { uv: "keep" });
          }
        },
        move: (o, t) => { o.rotation.y = t * 0.55; },
      };
    }
    case "merchants": {
      // Brass scales on a counter with drawers.
      y.block(0.5, 0.3, 0.26, cream, [0, 0.15, 0], { tint: c.accent });
      y.block(0.56, 0.03, 0.32, woodPlank, [0, 0.315, 0], { tint: OAK });
      y.block(0.54, 0.03, 0.3, cream, [0, 0.015, 0], { tint: INK });
      for (const z of [-1, 1]) for (const x of [-0.15, 0, 0.15]) for (const h of [0.09, 0.2]) { y.painted(0.125, 0.085, 0.012, shade(c.accent, 1.25), [x, h, z * 0.132]); y.add(puff(0.0095, 0.0095, 0.0095, 6, 4), gold, { pos: [x, h, z * 0.142], tint: BRASS, uv: "keep" }); }
      y.turned(flowing([[0.07, 0.33], [0.066, 0.345], [0.02, 0.365], [0.026, 0.4], [0.014, 0.44], [0.013, 0.66], [0.024, 0.68], [0, 0.71]], 2), gold, [0, 0, 0], { sides: 14, smooth: true, tint: BRASS });
      for (const [x, r] of [[0.13, 0.017], [0.165, 0.013], [0.192, 0.01]] as const) y.turned([[r, 0], [r, r * 1.6], [r * 0.4, r * 1.8], [r * 0.5, r * 2.3], [0, r * 2.4]], gold, [x, 0.33, 0.09], { sides: 10, tint: BRASS });
      return {
        at: [0, 0.665, 0],
        draw: (f) => {
          f.add(tube([[-0.21, -0.006, 0], [-0.1, 0.012, 0], [0, 0.004, 0], [0.1, 0.012, 0], [0.21, -0.006, 0]], (t) => 0.007 + 0.006 * Math.sin(t * Math.PI), 7), gold, { tint: BRASS, uv: "keep" });
          for (const s of [-1, 1]) {
            for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; f.add(tube([[s * 0.21, -0.01, 0], [s * 0.21 + Math.sin(a) * 0.066, -0.2, Math.cos(a) * 0.066]], 0.0032, 4), gold, { tint: BRASS, uv: "keep" }); }
            f.turned([[0, -0.222], [0.04, -0.217], [0.07, -0.2], [0.066, -0.198], [0.036, -0.21], [0, -0.214]], gold, [s * 0.21, 0, 0], { sides: 18 });
          }
          f.add(puff(0.045, 0.028, 0.045, 10, 6), cream, { pos: [-0.21, -0.196, 0], tint: paint(0xc8562a), uv: "keep" });
          f.turned([[0.022, -0.21], [0.022, -0.175], [0.01, -0.17], [0.012, -0.155], [0, -0.152]], gold, [0.21, 0, 0], { sides: 10, tint: BRASS });
        },
        move: (o, t) => { o.rotation.z = 0.075 * Math.sin(t * 1.1) + 0.03 * Math.sin(t * 2.3); },
      };
    }
    case "city": {
      // Hafenkrone itself, small enough for a table.
      table(y, 0.66, 0.46, 0.22, c.second, CREAM);
      y.block(0.64, 0.016, 0.44, cream, [0, 0.228, 0], { tint: paint(0x3f86b4) });
      y.at([0, 0.232, -0.03], 0, () => y.course(circle(0.17, 18), [[0.02, 0], [0.01, 0.012], [-0.01, 0.018]], cream, { cap: true, tint: paint(0xe2cf9b), scale: [1.55, 1, 1] }));
      y.at([0, 0.244, -0.04], 0, () => y.course(circle(0.14, 18), [[0.01, 0], [-0.01, 0.014]], cream, { cap: true, tint: paint(0x6fa350), scale: [1.55, 1, 1] }));
      const houses: readonly (readonly [number, number, number, number, number, number])[] = [[-0.17, -0.09, 0.075, 0.075, 0.2, 0xc4412f], [-0.09, -0.12, 0.07, 0.09, -0.1, 0x3b5f86], [-0.18, 0.01, 0.065, 0.065, 1.4, 0xb8642f], [-0.075, -0.02, 0.07, 0.07, 0.4, 0xc4412f], [0.03, -0.11, 0.085, 0.105, 0, 0xa8322c], [0.13, -0.09, 0.07, 0.075, -0.3, 0x3b5f86], [0.05, 0.0, 0.065, 0.06, 1.2, 0xc4412f]];
      for (const [x, z, w, h, a, roof] of houses) y.at([x, 0.252, z], a, () => {
        y.painted(w, h, w * 0.8, paint(0xf3ead2), [0, h / 2, 0]);
        y.at([0, h, 0], Math.PI / 2, () => y.add(sheetOf([[-w * 0.62, 0], [w * 0.62, 0], [0, w * 0.75]], { thick: w * 0.95 }), cream, { pos: [0, 0, -w * 0.475], tint: paint(roof), uv: "keep" }));
        for (const s of [-1, 1]) y.painted(w * 0.16, w * 0.2, 0.003, INK, [s * w * 0.22, h * 0.55, w * 0.4]);
      });
      for (const [x, z] of [[-0.22, -0.05], [0.2, -0.04], [0.1, 0.03], [-0.13, 0.05]] as const) y.bush([x, 0.275, z], 0.024);
      y.at([0.23, 0.236, 0.09], 0, () => {
        y.turned([[0.05, 0], [0.045, 0.016], [0.036, 0.02]], cream, [0, 0, 0], { sides: 12, tint: CARVED });
        for (let i = 0; i < 5; i++) y.turned([[0.031 - i * 0.002, 0.018 + i * 0.042], [0.029 - i * 0.002, 0.06 + i * 0.042]], cream, [0, 0, 0], { sides: 12, tint: i % 2 ? WHITE : c.accent });
        y.turned([[0.021, 0.226], [0.034, 0.228], [0.034, 0.237], [0.02, 0.238]], cream, [0, 0, 0], { sides: 12, tint: INK });
        y.turned([[0.016, 0.238], [0.016, 0.272]], mats.windowGlow, [0, 0, 0], { sides: 10, uv: "lit" });
        y.turned([[0.024, 0.272], [0.012, 0.295], [0, 0.302]], mats.copperPatina, [0, 0, 0], { sides: 12 });
      });
      for (const [x, z, a] of [[-0.05, 0.15, 0.3], [0.08, 0.18, -0.4]] as const) y.at([x, 0.242, z], a, () => { y.add(puff(0.035, 0.012, 0.013, 8, 5), cream, { tint: c.accent, uv: "keep" }); y.add(sheetOf([[-0.015, 0.012], [0.018, 0.012], [0, 0.07]], { thick: 0.003 }), cream, { uv: "keep" }); });
      return {
        at: [0.23, 0.236 + 0.255, 0.09],
        draw: (f) => { for (const s of [-1, 1]) f.add(tube([[s * 0.017, 0, 0], [s * 0.05, 0, 0]], (t) => 0.005 + 0.006 * (s > 0 ? t : t), 6), gold, { uv: "keep" }); },
        move: (o, t) => { o.rotation.y = t * 1.1; },
      };
    }
  }
}
/** Cap of the model mill. */
const tiled8 = (): V2[] => { const line = bellcast(0.13, 0.19, 0.3, 5).map(([r, h]): V2 => [r - 0.105, 0.555 + h]); return line; };

/** The smaller stand on the other side of the entrance. */
export function sideStand(y: Yard, c: ChapterTheme): void {
  const { mats } = y;
  const { woodPlank, woodDark, pennantCream: cream, gold } = mats;
  switch (c.id) {
    case "carpenters": {
      for (const [z, h] of [[-0.09, 0.05], [0.0, 0.05], [0.09, 0.05], [-0.045, 0.128], [0.045, 0.128], [0, 0.206]] as const) y.at([-0.25, h, z], [0, 0, -Math.PI / 2], () => {
        y.turned([[0.044, 0], [0.046, 0.25], [0.044, 0.5]], mats.bark, [0, 0, 0], { sides: 10, uv: "grain", tint: [1.6, 1.5, 1.4] });
        for (const e of [0, 0.5]) y.at([0, e, 0], [e ? 0 : Math.PI, 0, 0], () => y.course(circle(0.042, 10), [[0, 0], [-0.004, 0.003]], woodPlank, { cap: true, tint: [1.15, 1.1, 1] }));
      });
      y.crate(0.36, 0, 0.0, 0.17, 0.3);
      break;
    }
    case "textile": {
      y.block(0.46, 0.03, 0.24, woodPlank, [0, 0.2, 0]);
      for (const s of [-1, 1]) y.block(0.03, 0.19, 0.2, woodDark, [s * 0.2, 0.095, 0], { tint: DRIFTWOOD });
      [c.accent, c.second, paint(0xe2b23c), paint(0x4f8a5a), CREAM, paint(0x8d5a9e)].forEach((t, i) => y.at([-0.14 + (i % 3) * 0.14 + (i > 2 ? 0.0 : 0), 0.247 + (i > 2 ? 0.055 : 0), -0.11], [Math.PI / 2, 0, 0], () => { y.turned([[0.008, 0], [0.032, 0.002], [0.032, 0.22], [0.008, 0.222]], cream, [0, 0, 0], { sides: 12, tint: t }); }));
      basket(y, [0.36, 0, 0.04], 0.1, [WHITE, [0.95, 0.93, 0.88]]);
      break;
    }
    case "bakers": {
      y.at([-0.04, 0, -0.02], 0, () => {
        y.course(circle(0.18, 18), [[0.02, 0], [0.02, 0.05], [0, 0.06], [0, 0.17], [0.025, 0.18], [0.025, 0.205], [-0.02, 0.21]], mats.stoneMasonry, { cap: true, tint: BRICK, tile: 1.9 });
        y.add(puff(0.17, 0.17, 0.17, 18, 10), cream, { pos: [0, 0.2, 0], tint: paint(0xe9d9b6), uv: "keep" });
        y.at([0, 0.205, 0.135], 0, () => { y.add(sheetOf(archOutline(0.12, 0.1, 8)), cream, { pos: [0, 0, 0.032], tint: [0.06, 0.04, 0.03], uv: "keep" }); y.add(sheetOf(archOutline(0.08, 0.045, 6)), cream, { pos: [0, 0, 0.034], tint: [1.4, 0.5, 0.1], uv: "keep" }); y.voussoirs([[-0.07, 0], ...arc(0.07, 10, Math.PI, 0).map(([a, b]): V2 => [a, b + 0.04]), [0.07, 0]], 0.026, 0.05, mats.stoneMasonry, BRICK); });
        y.turned([[0.04, 0.33], [0.034, 0.5], [0.044, 0.51], [0.044, 0.53], [0.024, 0.53]], mats.roofTerracotta, [0, 0, -0.07], { sides: 12, tile: 0.4 });
      });
      sheaf(y, 0.24, 0.05, 0.34);
      sheaf(y, 0.33, -0.05, 0.3);
      y.at([-0.33, 0, 0.0], 0, () => { basket(y, [0, 0, 0], 0.08, [paint(0xc98338)]); loaf(y, [0, 0.085, 0], 0.04, 1.6, 0.6); });
      break;
    }
    case "smiths": {
      y.turned([[0.09, 0], [0.085, 0.17], [0.075, 0.18], [0, 0.18]], mats.bark, [-0.08, 0, 0], { sides: 12, uv: "grain", tint: [1.6, 1.5, 1.4] });
      y.at([-0.08, 0.18, 0], 0.3, () => {
        y.block(0.11, 0.028, 0.08, cream, [0, 0.014, 0], { tint: IRON });
        y.block(0.06, 0.06, 0.048, cream, [0, 0.055, 0], { tint: IRON });
        y.block(0.17, 0.045, 0.066, cream, [0, 0.105, 0], { tint: [0.16, 0.165, 0.17] });
        y.at([0.084, 0.108, 0], [0, 0, -Math.PI / 2], () => y.turned([[0.026, 0], [0.018, 0.05], [0, 0.1]], cream, [0, 0, 0], { sides: 9, tint: [0.16, 0.165, 0.17] }));
        y.beam([-0.05, 0.138, 0.02], [0.05, 0.145, -0.1], 0.014, 0.014, woodPlank);
      });
      // Brazier with live coals
      y.at([0.22, 0, 0.02], 0, () => {
        for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; y.add(tube([[Math.sin(a) * 0.09, 0, Math.cos(a) * 0.09], [Math.sin(a) * 0.05, 0.13, Math.cos(a) * 0.05], [Math.sin(a) * 0.095, 0.24, Math.cos(a) * 0.095]], 0.0085, 5), cream, { tint: IRON, uv: "keep" }); }
        y.turned([[0.03, 0.13], [0.08, 0.16], [0.1, 0.22], [0.092, 0.222], [0.07, 0.18]], cream, [0, 0, 0], { sides: 14, tint: IRON });
        for (let i = 0; i < 12; i++) { const a = i * 2.4, d = 0.078 * Math.sqrt(i / 12); y.add(puff(0.024, 0.02, 0.024, 6, 4, i, 0.2), i % 3 ? cream : mats.windowGlow, { pos: [Math.sin(a) * d, 0.215, Math.cos(a) * d], tint: i % 3 === 1 ? [1.6, 0.45, 0.08] : i % 3 ? [0.12, 0.09, 0.08] : [1.6, 0.8, 0.4], uv: i % 3 ? "keep" : "lit" }); }
      });
      for (const [x, r] of [[-0.3, 0.05], [-0.33, 0.036]] as const) y.ring(r, 0.009, cream, [x, 0.02, 0.08], [Math.PI / 2, 0, 0], IRON, 14, 5);
      break;
    }
    case "cider": {
      for (const x of [-0.2, 0.06]) y.at([x, 0.115, 0], [Math.PI / 2, 0, 0], () => y.barrel(0, -0.13, 0, 0.27));
      y.at([-0.07, 0.285, 0], [Math.PI / 2, 0, 0], () => y.barrel(0, -0.13, 0, 0.27, [0, 0, 0], [0.92, 0.88, 0.84]));
      for (const z of [-0.08, 0.08]) y.block(0.52, 0.045, 0.04, woodDark, [-0.07, 0.022, z], { tint: DRIFTWOOD });
      y.at([-0.07, 0.27, 0.142], [Math.PI / 2, 0, 0], () => y.turned([[0.012, 0], [0.012, 0.04], [0.018, 0.044], [0, 0.06]], gold, [0, 0, 0], { sides: 8, tint: BRASS }));
      basket(y, [0.31, 0, 0.06], 0.095, [paint(0xc92f26), paint(0xd9502c), paint(0x9fae3c)]);
      break;
    }
    case "roads": {
      y.course(rect(0.075, 0.055), [[0.03, 0], [0.03, 0.05], [0, 0.065], [-0.012, 0.42], [-0.02, 0.45], [-0.05, 0.48]], cream, { cap: true, pos: [-0.2, 0, 0], tint: CARVED });
      y.painted(0.075, 0.09, 0.006, c.accent, [-0.2, 0.31, 0.046]);
      for (const h of [0.28, 0.31, 0.34]) y.painted(0.045, 0.008, 0.004, WHITE, [-0.2, h, 0.05]);
      // Kerb stones and setts, ready to be laid
      for (let i = 0; i < 9; i++) y.block(0.085, 0.075, 0.085, mats.stoneDark, [0.05 + (i % 3) * 0.092 + (i > 5 ? 0.045 : 0), 0.038 + Math.floor(i / 6) * 0.077, -0.05 + (Math.floor(i / 3) % 2) * 0.094], { rot: [0, (i % 4) * 0.06, 0], tint: [1.2, 1.15, 1.05], bevel: 0.014 });
      y.beam([0.33, 0, 0.12], [0.3, 0.42, -0.02], 0.016, 0.016, woodPlank);
      y.block(0.1, 0.03, 0.03, cream, [0.3, 0.42, -0.02], { tint: IRON });
      break;
    }
    case "learning": {
      // A reading desk with an open folio, and books in piles
      y.turned([[0.09, 0], [0.09, 0.02], [0.03, 0.05], [0.022, 0.3], [0.04, 0.33]], woodDark, [-0.14, 0, 0], { sides: 10, tint: [1.8, 1.5, 1.25] });
      y.at([-0.14, 0.35, 0], [0.5, 0, 0], () => {
        y.block(0.26, 0.018, 0.19, woodDark, [0, 0, 0], { tint: [1.8, 1.5, 1.25] });
        for (const s of [-1, 1]) y.at([s * 0.058, 0.02, 0], [0, 0, s * 0.12], () => { y.painted(0.112, 0.022, 0.15, WHITE, [0, 0, 0]); for (let i = 0; i < 6; i++) y.painted(0.075, 0.002, 0.005, [0.35, 0.33, 0.3], [0, 0.0115, -0.05 + i * 0.019]); });
        y.painted(0.24, 0.008, 0.16, c.accent, [0, 0.01, 0]);
      });
      let h = 0;
      [c.accent, c.second, paint(0x8f2f26), paint(0x3f6b4a), paint(0x5a4a3a)].forEach((t, i) => { const th = 0.036 + (i % 2) * 0.012; y.at([0.2, h + th / 2, 0.02], 0.3 - i * 0.22, () => { y.painted(0.17 - i * 0.008, th, 0.12, t, [0, 0, 0]); y.painted(0.164 - i * 0.008, th - 0.012, 0.118, WHITE, [0.006, 0, 0.004]); }); h += th; });
      y.at([0.2, h, 0.02], 0, () => { y.turned([[0.035, 0], [0.035, 0.008], [0.008, 0.015], [0.008, 0.035]], gold, [0, 0, 0], { sides: 12, tint: BRASS }); y.add(puff(0.05, 0.05, 0.05, 14, 9), cream, { pos: [0, 0.085, 0], tint: paint(0x4f86b0), uv: "keep" }); y.add(puff(0.03, 0.026, 0.01, 8, 5, 2, 0.2), cream, { pos: [0.008, 0.095, 0.044], tint: paint(0xd9c07a), uv: "keep" }); y.ring(0.056, 0.0036, gold, [0, 0.085, 0], [0, 0.4, 0.4], BRASS, 20, 4); });
      break;
    }
    case "festivals": {
      // Two drums and a pile of paper lanterns
      const drum = (x: number, z: number, r: number, h: number): void => void y.at([x, 0, z], 0, () => {
        y.turned([[r, 0], [r, h]], cream, [0, 0, 0], { sides: 20, tint: c.accent });
        for (const q of [0.008, h - 0.008]) y.ring(r, 0.011, cream, [0, q, 0], [Math.PI / 2, 0, 0], c.second, 20, 5);
        y.course(circle(r, 20), [[0, h], [-0.002, h + 0.002]], cream, { cap: true });
        for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, b = ((i + 0.5) / 12) * Math.PI * 2, k = r + 0.006; y.add(tube([[Math.sin(a) * k, h - 0.01, Math.cos(a) * k], [Math.sin(b) * k, 0.01, Math.cos(b) * k]], 0.0032, 4), mats.ropeHemp, { uv: "keep" }); y.add(tube([[Math.sin(b) * k, 0.01, Math.cos(b) * k], [Math.sin(a + Math.PI / 6) * k, h - 0.01, Math.cos(a + Math.PI / 6) * k]], 0.0032, 4), mats.ropeHemp, { uv: "keep" }); }
      });
      drum(-0.12, 0, 0.14, 0.2);
      drum(0.17, 0.06, 0.09, 0.13);
      y.beam([-0.2, 0.215, 0.04], [-0.02, 0.215, -0.06], 0.012, 0.012, woodPlank);
      for (const [x, z, t] of [[0.32, -0.04, c.second], [0.4, 0.05, c.accent]] as const) { paperLantern(y, [x, 0.07, z], 0.06, t); y.turned([[0.02, 0.13], [0.024, 0.14], [0, 0.142]], cream, [x, 0, z], { sides: 8, tint: INK }); }
      break;
    }
    case "merchants": {
      y.crate(-0.2, 0, -0.02, 0.23, 0.15);
      y.crate(-0.17, 0.2, -0.03, 0.15, -0.35);
      sack(y, 0.08, 0.02, 0.19, paint(0xd98a1f));
      sack(y, 0.23, -0.04, 0.2, paint(0x9c3a22));
      sack(y, 0.2, 0.11, 0.16, paint(0x6d8a3a));
      [c.accent, paint(0xc23a2c), c.second].forEach((t, i) => y.at([0.36 + (i === 2 ? 0 : (i - 0.5) * 0.075), 0.036 + (i === 2 ? 0.062 : 0), -0.12], [Math.PI / 2, 0, 0], () => y.turned([[0.01, 0], [0.036, 0.002], [0.036, 0.26], [0.01, 0.262]], cream, [0, 0, 0], { sides: 12, tint: t })));
      break;
    }
    case "city": {
      // The crown of the town between two box trees
      y.course(polygon(0.13, 8), [[0.02, 0], [0.02, 0.04], [0, 0.055], [-0.01, 0.22], [0.015, 0.235], [0.015, 0.26], [-0.03, 0.265]], cream, { cap: true, tint: CARVED });
      y.add(puff(0.1, 0.045, 0.1, 14, 7), cream, { pos: [0, 0.29, 0], tint: c.accent, uv: "keep" });
      y.at([0, 0.32, 0], 0, () => {
        y.turned([[0.075, 0], [0.08, 0.004], [0.08, 0.034], [0.075, 0.038], [0.07, 0.034], [0.07, 0]], gold, [0, 0, 0], { sides: 24, tint: BRASS });
        for (let i = 0; i < 8; i++) y.at([0, 0.034, 0], (i / 8) * Math.PI * 2, () => { y.add(sheetOf([[-0.026, 0], [0.026, 0], [0.012, 0.03], [0, i % 2 ? 0.05 : 0.07], [-0.012, 0.03]], { thick: 0.006 }), gold, { pos: [0, 0, 0.071], rot: [0.16, 0, 0], tint: BRASS, uv: "keep" }); y.add(puff(0.0095, 0.0095, 0.0095, 7, 5), cream, { pos: [0, i % 2 ? 0.052 : 0.073, 0.087], tint: i % 2 ? c.second : WHITE, uv: "keep" }); });
      });
      for (const s of [-1, 1]) y.at([s * 0.29, 0, 0], 0, () => { y.painted(0.13, 0.13, 0.13, WHITE, [0, 0.065, 0]); for (const h of [0.014, 0.118]) y.painted(0.145, 0.018, 0.145, c.accent, [0, h, 0]); y.turned([[0.013, 0], [0.011, 0.14]], mats.bark, [0, 0.12, 0], { sides: 7, tint: [1.4, 1.3, 1.2] }); y.bush([0, 0.34, 0], 0.115); });
      break;
    }
  }
}

/** A gilded sign of the trade on a round board. It faces +z and is about `size` across. */
export function chapterCrest(y: Yard, c: ChapterTheme, size: number): void {
  const { mats } = y, { gold, pennantCream: cream } = mats;
  y.at([0, 0, 0], 0, () => {
    y.add(sheetOf(arc(0.5, 24, 0, Math.PI * 2).slice(0, -1), { thick: 0.07 }), cream, { tint: shade(c.accent, 0.8), uv: "keep" });
    y.ring(0.5, 0.055, gold, [0, 0, 0.05], [0, 0, 0], BRASS, 26, 6);
    const flat = (points: readonly V2[], z = 0.07): void => { y.add(sheetOf(points, { thick: 0.04 }), gold, { pos: [0, 0, z], tint: [1, 0.96, 0.9], uv: "keep" }); };
    const rod = (points: readonly V3[], r = 0.03): void => { y.add(tube(points, r, 6), gold, { pos: [0, 0, 0.1], tint: [1, 0.96, 0.9], uv: "keep" }); };
    const ball = (x: number, h: number, rx: number, ry = rx): void => { y.add(puff(rx, ry, 0.05, 12, 8), gold, { pos: [x, h, 0.08], tint: [1, 0.96, 0.9], uv: "keep" }); };
    switch (c.id) {
      case "carpenters": // Two crossed axes
        for (const s of [-1, 1]) y.at([0, 0, 0], [0, 0, s * 0.72], () => { rod([[0, -0.34, 0], [0, 0.32, 0]]); flat([[0.02 * s, 0.14], [0.17 * s, 0.06], [0.2 * s, 0.2], [0.17 * s, 0.33], [0.02 * s, 0.27]]); });
        break;
      case "textile": // A shuttle over a spool
        flat([[-0.13, 0.27], [0.13, 0.27], [0.13, 0.33], [-0.13, 0.33]]); flat([[-0.13, -0.33], [0.13, -0.33], [0.13, -0.27], [-0.13, -0.27]]);
        for (let i = 0; i < 6; i++) rod([[-0.1, -0.21 + i * 0.085, 0], [0.1, -0.19 + i * 0.085, 0]], 0.038);
        rod([[0.1, 0.2, 0.02], [0.26, 0.1, 0.02], [0.2, -0.1, 0.02], [0.32, -0.2, 0.02]], 0.014);
        break;
      case "bakers": // A pretzel
        rod(Array.from({ length: 33 }, (_, i): V3 => { const a = (i / 32 - 0.5) * 5.3; return [0.3 * Math.sin(a) * (1 - 0.18 * Math.cos(a)), 0.2 * Math.cos(a) - (Math.abs(a) > 1.6 ? 0.0 : 0) + 0.05, 0]; }), 0.045);
        rod([[-0.24, -0.09, 0.02], [0.1, 0.16, 0.03]], 0.036); rod([[0.24, -0.09, 0.02], [-0.1, 0.16, 0.04]], 0.036);
        break;
      case "smiths": // An anvil
        flat([[-0.36, 0.17], [-0.1, 0.02], [0.24, 0.02], [0.3, 0.17]]); flat([[-0.09, -0.12], [0.13, -0.12], [0.15, 0.05], [-0.1, 0.05]]); flat([[-0.18, -0.25], [0.22, -0.25], [0.16, -0.12], [-0.12, -0.12]]);
        break;
      case "cider": // An apple with a leaf
        ball(-0.09, -0.04, 0.2, 0.23); ball(0.09, -0.04, 0.2, 0.23); rod([[0, 0.14, 0], [0.03, 0.32, 0]], 0.02); flat([[0.04, 0.22], [0.14, 0.2], [0.26, 0.3], [0.13, 0.31]]);
        break;
      case "roads": // A bridge
        y.add(archWall(0.66, 0.24, 0.3, 0.17, 0.05, 10), gold, { pos: [0, -0.12, 0.09], tint: [1, 0.96, 0.9], uv: "keep" }); flat([[-0.36, 0.12], [0.36, 0.12], [0.36, 0.17], [-0.36, 0.17]]);
        for (const h of [-0.2, -0.28]) rod(Array.from({ length: 13 }, (_, i): V3 => [-0.27 + i * 0.045, h + 0.02 * Math.sin(i * 1.6), 0]), 0.016);
        break;
      case "learning": // An open book
        for (const s of [-1, 1]) { flat([[0.015 * s, -0.17], [0.32 * s, -0.09], [0.32 * s, 0.22], [0.015 * s, 0.14]]); for (const h of [-0.02, 0.06]) y.at([0, 0, 0.03], 0, () => rod([[0.06 * s, h, 0], [0.27 * s, h + 0.055, 0]], 0.012)); }
        break;
      case "festivals": { // A lyre
        rod([[-0.17, 0.32, 0], [-0.1, 0.24, 0], [-0.19, 0.08, 0], [-0.2, -0.08, 0], [-0.1, -0.22, 0], [0, -0.25, 0], [0.1, -0.22, 0], [0.2, -0.08, 0], [0.19, 0.08, 0], [0.1, 0.24, 0], [0.17, 0.32, 0]], 0.034);
        rod([[-0.15, 0.17, 0], [0.15, 0.17, 0]], 0.022); for (const x of [-0.06, 0, 0.06]) rod([[x, 0.17, 0], [x, -0.23, 0]], 0.009);
        break;
      }
      case "merchants": // Scales
        rod([[0, -0.28, 0], [0, 0.28, 0]], 0.024); rod([[-0.28, 0.17, 0], [0, 0.23, 0], [0.28, 0.17, 0]], 0.022); flat([[-0.13, -0.32], [0.13, -0.32], [0.06, -0.26], [-0.06, -0.26]]);
        for (const s of [-1, 1]) { rod([[s * 0.28, 0.17, 0], [s * 0.18, -0.06, 0]], 0.009); rod([[s * 0.28, 0.17, 0], [s * 0.37, -0.06, 0]], 0.009); flat(arc(0.11, 8, Math.PI, Math.PI * 2, 0.75).map(([a, b]): V2 => [a + s * 0.275, b - 0.05])); }
        break;
      case "city": // The crown of the harbour
        flat([[-0.25, -0.22], [0.25, -0.22], [0.25, -0.12], [-0.25, -0.12]]);
        for (const [x, h] of [[-0.24, 0.14], [0, 0.22], [0.24, 0.14]] as const) { flat([[x * 0.85 - 0.1, -0.12], [x * 0.85 + 0.1, -0.12], [x * 1.1, h]]); ball(x * 1.12, h + 0.03, 0.042); }
        break;
    }
  }, size);
}

/** What crowns the corners of the building, about .2 tall on a foot at `y0`. */
export function chapterFinial(y: Yard, c: ChapterTheme, y0: number): void {
  const { mats } = y, { gold, pennantCream: cream } = mats;
  const stem = (r = 0.03): void => { y.turned([[r * 1.3, y0], [r * 1.3, y0 + 0.012], [r * 0.6, y0 + 0.025], [r * 0.6, y0 + 0.04], [r, y0 + 0.052]], cream, [0, 0, 0], { sides: 10, tint: CARVED }); };
  const at = y0 + 0.05;
  const turnedOn = (points: readonly V2[], mat = gold, tint: Tint = BRASS, steps = 2): void => { y.turned(flowing(points.map(([r, h]): V2 => [r, at + h]), steps), mat, [0, 0, 0], { sides: 12, smooth: true, tint }); };
  stem();
  switch (c.id) {
    case "carpenters": turnedOn([[0.03, 0], [0.052, 0.03], [0.05, 0.06]], mats.woodDark, [1.7, 1.5, 1.3]); turnedOn([[0.044, 0.055], [0.044, 0.09], [0.02, 0.14], [0, 0.16]], mats.woodPlank, OAK); break;
    case "textile": turnedOn([[0.05, 0], [0.05, 0.012]], mats.woodPlank, OAK, 1); y.turned(Array.from({ length: 13 }, (_, i): V2 => [i % 2 ? 0.044 : 0.038, at + 0.012 + i * 0.0085]), cream, [0, 0, 0], { sides: 14, tint: c.second }); turnedOn([[0.05, 0.12], [0.05, 0.132], [0.014, 0.136], [0.014, 0.15], [0, 0.152]], mats.woodPlank, OAK, 1); break;
    case "bakers": y.at([0, at - 0.02, 0], 0, () => sheaf(y, 0, 0, 0.17)); break;
    case "smiths":
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; y.add(tube([[Math.sin(a) * 0.022, at, Math.cos(a) * 0.022], [Math.sin(a) * 0.05, at + 0.04, Math.cos(a) * 0.05], [Math.sin(a) * 0.056, at + 0.1, Math.cos(a) * 0.056]], 0.005, 4), cream, { tint: IRON, uv: "keep" }); }
      for (const h of [0.045, 0.085]) y.ring(0.053, 0.005, cream, [0, at + h, 0], [Math.PI / 2, 0, 0], IRON, 14, 4);
      y.add(puff(0.036, 0.024, 0.036, 9, 6), mats.windowGlow, { pos: [0, at + 0.045, 0], uv: "lit", tint: [1.5, 0.75, 0.35] });
      turnedOn([[0.03, 0.05], [0.043, 0.08], [0.022, 0.13], [0, 0.18]], cream, [1.9, 0.62, 0.12]);
      break;
    case "cider": y.add(puff(0.058, 0.054, 0.058, 14, 9), cream, { pos: [0, at + 0.05, 0], tint: c.second, uv: "keep" }); y.add(tube([[0, at + 0.09, 0], [0.008, at + 0.135, 0]], 0.0055, 5), mats.bark, { uv: "keep" }); y.add(puff(0.03, 0.008, 0.015, 7, 4), cream, { pos: [0.034, at + 0.12, 0], rot: [0, 0, 0.4], tint: paint(0x5f9a3f), uv: "keep" }); break;
    case "roads": y.course(rect(0.036, 0.036), [[0, y0 + 0.05], [-0.01, y0 + 0.15], [-0.036, y0 + 0.2]], cream, { tint: CARVED }); y.add(puff(0.017, 0.017, 0.017, 8, 6), gold, { pos: [0, y0 + 0.205, 0], tint: BRASS, uv: "keep" }); break;
    case "learning": y.add(puff(0.036, 0.036, 0.036, 12, 8), cream, { pos: [0, at + 0.06, 0], tint: paint(0x3b74b8), uv: "keep" }); for (const a of [0.4, 2]) y.ring(0.056, 0.0045, gold, [0, at + 0.06, 0], [Math.PI / 2 - 0.4, a, 0], BRASS, 20, 4); break;
    case "festivals": paperLantern(y, [0, at + 0.06, 0], 0.05, c.second); turnedOn([[0.022, 0.112], [0.022, 0.124], [0.006, 0.13], [0, 0.15]], gold, BRASS, 1); break;
    case "merchants": turnedOn([[0.034, 0], [0.034, 0.075], [0.03, 0.085], [0.014, 0.09], [0.013, 0.105], [0.022, 0.12], [0, 0.142]], gold, BRASS, 1); break;
    case "city": turnedOn([[0.036, 0.0], [0.046, 0.012], [0.046, 0.034]], gold, BRASS, 1); y.add(puff(0.04, 0.05, 0.04, 12, 8), cream, { pos: [0, at + 0.045, 0], tint: c.accent, uv: "keep" }); y.add(puff(0.016, 0.016, 0.016, 8, 6), gold, { pos: [0, at + 0.108, 0], tint: BRASS, uv: "keep" }); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; y.add(puff(0.0095, 0.0125, 0.0095, 6, 4), gold, { pos: [Math.sin(a) * 0.046, at + 0.044, Math.cos(a) * 0.046], tint: BRASS, uv: "keep" }); } break;
  }
}
