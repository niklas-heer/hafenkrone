import * as THREE from "#island-scene";
import { CHAPTER_THEMES, chapterCrest, chapterFinial, showPiece, sideStand, type ChapterTheme } from "./threeExhibitionChapters.ts";
import { animateArtisan, ARTISANS, buildArtisan, type Artisan } from "./threeExhibitionPeople.ts";
import {
  arc, banner, bar, boat, BRASS, canvas, CARVED, chamfered, circle, DRIFTWOOD, draped, flag, flowing, paint, polygon, puff, rect, settle, shade, sheetOf, tiled, tube, Yard,
  type Glazing, type Tint, type V2, type V3,
} from "./threeLandmarkKit.ts";
import type { AnimatedModel } from "./threeModels.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

export { EXHIBITION_CHAPTERS, type ExhibitionChapterId } from "./threeExhibitionChapters.ts";

/**
 * The floating exhibition of the harbour: a hall on a moored pontoon that grows with every stage.
 *
 * 1. the pontoon with a show piece, a ticket kiosk and a skiff
 * 2. a hall with arched windows
 * 3. an iron gallery around it with a tea pavilion on top, and the guild's barge
 * 4. an upper hall under a vaulted roof with great fan windows
 * 5. a glazed drum with a copper dome, and an arch at the landing
 *
 * The front looks towards +z. The waterline is y = 0 and everything stays within 2.6 units of the middle.
 */

const TURN = Math.PI * 2;
const DECK = 0.2, JETTY = 0.165;
/** Half sizes of the ground floor and of the upper hall. */
const HX = 1.04, HZ = 0.83, UX = 1.0, UZ = 0.78;
const GALLERY = 1.5, EAVES = 2.32, RISE = 1.08, CROSS = 0.54;
const WHITE: Tint = [1, 1, 1], IVORY = paint(0xf3ead6), INK = paint(0x22303f), TAR: Tint = [0.12, 0.14, 0.17];
const WARM_GLASS: Tint = [0.34, 0.6, 0.86];

const raftPlan = chamfered(1.61, 1.43, 0.2);
const corners = (x: number, z: number, c: number): V2[] => [[-x + c, -z], [x - c, -z], [x, -z + c], [x, z - c], [x - c, z], [-x + c, z], [-x, z - c], [-x, -z + c]];

/** The pontoon with its rope rail, lamps and the landing step. */
function pontoon(y: Yard, c: ChapterTheme, stage: number): void {
  const { mats } = y;
  const { pennantCream: cream } = mats;
  const hull = (p: ReturnType<typeof rect>, top: number): void => {
    y.course(p, [[-0.12, -0.32], [-0.03, -0.1], [-0.015, 0.02]], cream, { tint: TAR });
    y.course(p, [[-0.015, 0.02], [-0.008, top - 0.1]], cream, { tint: c.accent });
    y.course(p, [[-0.008, top - 0.115], [0.026, top - 0.108], [0.026, top - 0.075], [-0.008, top - 0.068]], cream, { tint: IVORY });
  };
  hull(raftPlan, DECK);
  y.planks(corners(1.61, 1.43, 0.2), DECK, { board: 0.12, rim: 0.07 });
  y.at([0, 0, 1.68], 0, () => hull(rect(0.55, 0.23), JETTY));
  y.planks([[-0.57, 1.44], [0.57, 1.44], [0.57, 1.93], [-0.57, 1.93]], JETTY, { board: 0.1, rim: 0.06, along: "z" });
  // Rope fenders
  for (const [x, z, yaw] of [[-1.655, -0.75, 1.57], [-1.655, 0.95, 1.57], [1.655, -0.85, 1.57], [1.655, 0.85, 1.57], [-0.8, -1.48, 0], [0.8, -1.48, 0], [-0.36, 1.975, 0], [0.36, 1.975, 0]] as const) {
    y.at([x, 0.085, z], yaw, () => { y.ring(0.047, 0.021, mats.ropeHemp, [0, 0, 0], [0, 0, 0], undefined, 14, 6); y.add(tube([[0, 0.05, 0], [0, 0.12, 0]], 0.008, 4), mats.ropeHemp, { uv: "keep" }); });
  }
  // Rope rail between turned posts. It leaves gaps for the landing and the boats.
  const post = ([x, z]: V2): void => { y.turned([[0.032, 0], [0.032, 0.03], [0.02, 0.045], [0.024, 0.13], [0.017, 0.22], [0.027, 0.245], [0.027, 0.26], [0.02, 0.272], [0.026, 0.295], [0.012, 0.322], [0, 0.325]], cream, [x, DECK, z], { sides: 8, tint: IVORY }); };
  const rail = (points: readonly V2[]): void => {
    points.forEach(post);
    for (let i = 1; i < points.length; i++) for (const h of [0.235, 0.12]) y.rope([points[i - 1]![0], DECK + h, points[i - 1]![1]], [points[i]![0], DECK + h, points[i]![1]], 0.028, 0.0095, 6);
  };
  const X = 1.54, Z = 1.36, K = 0.17;
  rail([[-X, -0.35], [-X, -0.78], [-X, -Z + K], [-X + K, -Z], [-0.88, -Z], [-0.44, -Z], [0, -Z], [0.44, -Z], [0.88, -Z], [X - K, -Z], [X, -Z + K], [X, -0.78], [X, -0.35]]);
  rail([[-0.62, Z], [-1.0, Z], [-X + K, Z], [-X, Z - K], [-X, 0.75]]);
  rail([[0.62, Z], [1.0, Z], [X - K, Z], [X, Z - K], [X, 0.75]]);
  for (const s of [-1, 1]) {
    y.bollard(s * 1.51, DECK, 0.5, 0.72);
    y.bollard(s * 1.51, DECK, -0.12, 0.72);
    y.lantern(s * 1.38, DECK, -1.2, 0.62);
    if (stage < 5) y.lantern(s * 0.5, JETTY, 1.85, 0.6);
    // The mooring lines run to the piles at the corners.
    for (const f of [-1, 1]) y.rope([s * 1.51, DECK + 0.07, f > 0 ? 0.5 : -0.12], [s * 1.73, 0.5, f * 1.52], 0.1, 0.013, 8);
  }
  y.coil(1.3, DECK, -0.98, 0.1);
}

/** Clusters of piles, driven into the harbour bed. */
function moorings(y: Yard, c: ChapterTheme): void {
  const { mats } = y;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) y.at([sx * 1.8, 0, sz * 1.63], sx * sz, () => {
    for (let i = 0; i < 3; i++) { const a = (i / 3) * TURN; y.pile(Math.sin(a) * 0.075, Math.cos(a) * 0.075, 0.86 + (i ? 0 : 0.12), 0.066, -0.6); }
    for (const h of [0.44, 0.466, 0.492, 0.7, 0.726]) y.ring(0.143, 0.0145, mats.ropeHemp, [0, h, 0], [Math.PI / 2, 0, 0], undefined, 16, 5);
    y.turned([[0.076, 0.93], [0.08, 0.94], [0.08, 0.965], [0.02, 1.03], [0, 1.034]], mats.pennantCream, [0, 0, 0.075], { sides: 12, tint: c.accent });
  });
}

/** Half-round glazing with bars like a fan. `rx` and `ry` are its half axes. */
function fan(y: Yard, rx: number, ry: number, sash: Tint, bars = 6): void {
  const { mats } = y, cream = mats.pennantCream, k = ry / rx;
  y.add(sheetOf(arc(rx, 20, 0, Math.PI, k)), mats.windowGlow, { pos: [0, 0, 0.006], uv: "lit", tint: WARM_GLASS });
  y.add(bar([[-rx, 0], ...arc(rx, 20, Math.PI, 0, k), [rx, 0]], 0.03, 0.034), cream, { pos: [0, 0, 0.014], tint: sash, uv: "keep" });
  for (const f of [0.3, 0.66]) y.add(bar(arc(rx * f, 14, 0, Math.PI, k), 0.015, 0.018), cream, { pos: [0, 0, 0.014], tint: sash, uv: "keep" });
  for (let i = 1; i < bars; i++) {
    const a = (i / bars) * Math.PI, p = (f: number): V2 => [Math.cos(a) * rx * f, Math.sin(a) * ry * f];
    y.add(bar([p(0.3), p(1)], 0.016, 0.02), cream, { pos: [0, 0, 0.014], tint: sash, uv: "keep" });
  }
  y.painted(rx * 2 + 0.03, 0.034, 0.04, sash, [0, 0.004, 0.014]);
}

/** A pier with a panel, a foot and a capital on a wall in the plane z = 0. */
function pilaster(y: Yard, x: number, y0: number, y1: number, w: number, tint: Tint, inner: Tint): void {
  const h = y1 - y0;
  y.painted(w, h, 0.05, tint, [x, y0 + h / 2, 0.018]);
  y.painted(w * 0.5, h - 0.24, 0.012, inner, [x, y0 + h / 2, 0.043]);
  for (const [at, wide, tall] of [[0.03, 1.28, 0.06], [0.072, 1.14, 0.026], [h - 0.078, 1.12, 0.02], [h - 0.045, 1.2, 0.03], [h - 0.014, 1.38, 0.03]] as const) y.painted(w * wide, tall, 0.05 + (wide - 1) * 0.11, tint, [x, y0 + at, 0.02]);
}

function groundFloor(y: Yard, c: ChapterTheme, stage: number): void {
  const { mats } = y;
  const { pennantCream: cream, stoneMasonry: stone } = mats;
  const wall = c.wall === "plasterPlain" ? { tint: c.wallTint } : { tint: c.wallTint, tile: 1.9 };
  const H = GALLERY - DECK - 0.06;
  const all = rect(HX, HZ);
  y.at([0, DECK, 0], 0, () => {
    y.course(all, [[0.05, -0.02], [0.05, 0.1], [0.07, 0.11], [0.07, 0.135], [0.02, 0.15]], cream, { tint: CARVED });
    y.block(HX * 2, H, HZ * 2, mats[c.wall], [0, H / 2, 0], { ...wall, bevel: 0.004, uv: "world" });
    // Cornice: a coloured frieze between two mouldings, with dentils under the upper one.
    y.course(all, [[0.0, H - 0.2], [0.036, H - 0.19], [0.036, H - 0.165], [0.02, H - 0.16]], cream, { tint: IVORY });
    y.course(all, [[0.02, H - 0.16], [0.02, H - 0.08]], cream, { tint: c.accent });
    y.course(all, [[0.02, H - 0.08], [0.05, H - 0.07], [0.055, H - 0.045], [0.09, H - 0.03], [0.09, H], [0.02, H + 0.012]], cream, { cap: true, tint: IVORY });
    const glazing: Glazing = { arch: true, sash: WHITE, frame: cream, frameTint: CARVED, sill: stone };
    const side = (wide: number, windows: readonly number[], w: number): void => {
      for (let i = 0, n = Math.round(wide / 0.075); i < n; i++) y.painted(0.032, 0.03, 0.03, IVORY, [-wide / 2 + ((i + 0.5) * wide) / n, H - 0.064, 0.04]);
      for (const s of [-1, 1]) pilaster(y, s * (wide / 2 - 0.045), 0.14, H - 0.19, 0.11, IVORY, shade(IVORY, 0.9));
      for (const x of windows) {
        y.at([x, 0.27, 0.004], 0, () => y.window(w, 0.68, { ...glazing, cols: 3, rows: 4 }));
        y.painted(w * 0.9, 0.08, 0.016, shade(c.wallTint, 0.86), [x, 0.195, 0.004]);
      }
    };
    y.at([0, 0, HZ], 0, () => {
      side(HX * 2, [-0.69, 0.69], 0.34);
      for (const s of [-1, 1]) pilaster(y, s * 0.4, 0.14, H - 0.19, 0.11, IVORY, shade(IVORY, 0.9));
      y.at([0, 0, 0.006], 0, () => {
        // Glazed doors under a fanlight
        for (const s of [-1, 1]) y.at([s * 0.128, 0.02, 0.0], 0, () => { y.painted(0.25, 0.2, 0.03, c.accent, [0, 0.1, 0.004]); y.painted(0.16, 0.12, 0.012, shade(c.accent, 1.35), [0, 0.1, 0.022]); y.at([0, 0.21, 0.004], 0, () => y.window(0.225, 0.41, { cols: 2, rows: 3, sash: c.accent })); y.add(puff(0.013, 0.013, 0.013, 8, 6), mats.gold, { pos: [s * -0.1, 0.24, 0.036], tint: BRASS, uv: "keep" }); });
        y.at([0, 0.66, 0], 0, () => fan(y, 0.255, 0.2, c.accent, 5));
        y.voussoirs([[-0.3, 0], [-0.3, 0.66], ...arc(0.3, 14, Math.PI, 0, 0.8).slice(1, -1).map(([a, b]): V2 => [a, b + 0.66]), [0.3, 0.66], [0.3, 0]], 0.075, 0.08, cream, CARVED);
        y.block(0.76, 0.05, 0.17, stone, [0, 0.0, 0.1], { bevel: 0.014 });
      });
    });
    y.at([0, 0, -HZ], Math.PI, () => side(HX * 2, [-0.69, -0.23, 0.23, 0.69], 0.3));
    for (const s of [-1, 1]) y.at([s * HX, 0, 0], (s * Math.PI) / 2, () => {
      side(HZ * 2, [-0.44, 0, 0.44], 0.28);
      y.at([0, 1.02, 0.05], 0, () => y.awning(1.3, 0.3, 0.13, mats[c.stripes], { iron: cream }));
    });
    // The sign of the trade above the doors
    y.at([0, stage >= 3 ? 1.03 : 1.15, HZ + (stage >= 3 ? 0.062 : 0.095)], 0, () => chapterCrest(y, c, stage >= 3 ? 0.13 : 0.22));
  });
  if (stage === 2) {
    for (const s of [-1, 1]) y.at([s * 0.69, DECK + 1.04, HZ + 0.03], 0, () => y.awning(0.5, 0.26, 0.11, mats[c.stripes], { iron: cream }));
    // Low roof with a parapet and a skylight
    const top = DECK + H;
    y.course(rect(HX + 0.02, HZ + 0.02), [[0.03, top], [0.03, top + 0.11], [0.05, top + 0.12], [0.05, top + 0.15], [-0.05, top + 0.15], [-0.05, top + 0.02]], cream, { tint: IVORY });
    y.course(rect(HX - 0.02, HZ - 0.02), [[0, top + 0.02], [-0.001, top + 0.021]], mats.copperPatina, { cap: true });
    y.at([0, top + 0.02, 0], 0, () => {
      y.course(rect(0.56, 0.36), [[0.03, 0], [0.03, 0.05], [0, 0.06]], cream, { tint: IVORY });
      y.block(1.1, 0.2, 0.7, cream, [0, 0.12, 0], { tint: shade(IVORY, 0.8) });
      for (const s of [0, 1]) y.at([0, 0.06, 0], s * Math.PI, () => { for (const x of [-0.36, 0, 0.36]) y.at([x, 0, 0.352], 0, () => y.window(0.33, 0.15, { cols: 3, rows: 1 })); });
      for (const s of [-1, 1]) y.at([0, 0.06, 0], (s * Math.PI) / 2, () => { for (const x of [-0.17, 0.17]) y.at([x, 0, 0.552], 0, () => y.window(0.31, 0.15, { cols: 3, rows: 1 })); });
      y.at([0, 0.22, 0], 0, () => y.hipped(0.55, 0.35, 0.24, mats[c.tile], { eave: 0.07, board: c.accent, tint: c.tileTint, ridgeMat: cream, ridgeTint: c.accent }));
    });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) y.at([sx * (HX + 0.02), top + 0.15, sz * (HZ + 0.02)], 0, () => { y.painted(0.13, 0.03, 0.13, IVORY, [0, 0.01, 0]); chapterFinial(y, c, 0.025); });
  }
}

/** Iron columns, arches and a floor with a balustrade around the hall. */
function gallery(y: Yard, c: ChapterTheme, stage: number): void {
  const { mats } = y, cream = mats.pennantCream;
  const gx = 1.47, gz = 1.26, cut = 0.2;
  const outline = corners(gx, gz, cut);
  y.planks(outline, GALLERY, { board: 0.11, rim: 0 });
  y.course(chamfered(gx, gz, cut), [[-0.05, GALLERY - 0.12], [-0.012, GALLERY - 0.115], [0, GALLERY - 0.09], [0.004, GALLERY - 0.05], [0.034, GALLERY - 0.04], [0.04, GALLERY - 0.012], [0.03, GALLERY + 0.004], [-0.01, GALLERY + 0.004]], cream, { tint: IVORY });
  y.course(chamfered(gx, gz, cut), [[0.001, GALLERY - 0.092], [0.007, GALLERY - 0.088], [0.009, GALLERY - 0.056]], cream, { tint: c.accent });
  for (const s of [-1, 1]) for (let i = 0; i < 7; i++) y.block(0.05, 0.05, gz - HZ - 0.06, mats.woodDark, [-1.2 + i * 0.4, GALLERY - 0.065, s * ((gz + HZ) / 2)], { tint: DRIFTWOOD });
  // Columns
  const top = GALLERY - 0.115, h = top - DECK, front = 1.13, sideX = 1.35;
  const spots: V2[] = [[-sideX, front], [-0.42, front], [0.42, front], [sideX, front], [sideX, 0], [sideX, -front], [0.42, -front], [-0.42, -front], [-sideX, -front], [-sideX, 0]];
  for (const [x, z] of spots) y.at([x, DECK, z], 0, () => {
    y.course(polygon(0.05, 8), [[0.008, 0], [0.008, 0.12], [-0.004, 0.135]], cream, { tint: c.accent });
    y.turned([[0.046, 0.13], [0.046, 0.15], [0.026, 0.17], [0.024, h * 0.42], [0.034, h * 0.43], [0.034, h * 0.455], [0.023, h * 0.47], [0.021, h - 0.17], [0.034, h - 0.155], [0.022, h - 0.14]], cream, [0, 0, 0], { sides: 10, tint: IVORY });
    y.turned(flowing([[0.024, h - 0.14], [0.03, h - 0.09], [0.058, h - 0.03]], 3), mats.gold, [0, 0, 0], { sides: 10, smooth: true, tint: BRASS });
    y.painted(0.13, 0.03, 0.13, IVORY, [0, h - 0.015, 0]);
  });
  // Flat iron arches with a ring in each corner
  for (let i = 0; i < spots.length; i++) {
    const [a, b] = [spots[i]!, spots[(i + 1) % spots.length]!];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
    y.at([(a[0] + b[0]) / 2, top, (a[1] + b[1]) / 2], yaw, () => {
      const half = l / 2 - 0.02;
      y.add(bar(arc(half, 14, 0, Math.PI, 0.2 / half).map(([p, q]): V2 => [p, q - 0.225]), 0.022, 0.024), cream, { tint: IVORY, uv: "keep" });
      for (const s of [-1, 1]) { y.ring(0.034, 0.0065, cream, [s * (half - 0.058), -0.052, 0], [0, 0, 0], c.accent, 14, 5); y.ring(0.018, 0.005, cream, [s * (half - 0.122), -0.026, 0], [0, 0, 0], c.accent, 10, 4); }
    });
  }
  // Balustrade
  for (let i = 0; i < outline.length; i++) {
    const [a, b] = [outline[i]!, outline[(i + 1) % outline.length]!];
    const k = 1 - 0.045 / gx;
    y.balustrade([b[0] * k, GALLERY, b[1] * k], [a[0] * k, GALLERY, a[1] * k], { h: 0.24, wood: true, tint: WHITE, rail: cream, railTint: c.accent, step: 0.09, sides: 6 });
    y.painted(0.062, 0.275, 0.062, IVORY, [a[0] * k, GALLERY + 0.137, a[1] * k]);
    y.painted(0.082, 0.022, 0.082, c.accent, [a[0] * k, GALLERY + 0.284, a[1] * k]);
    if (i % 2) y.at([a[0] * k, GALLERY + 0.294, a[1] * k], 0, () => chapterFinial(y, c, 0.02), 0.82);
    else y.add(puff(0.027, 0.027, 0.027, 9, 7), mats.gold, { pos: [a[0] * k, GALLERY + 0.318, a[1] * k], tint: BRASS, uv: "keep" });
  }
  for (const [x, z] of [[-1.24, -1.02], [1.24, -1.02], [-1.24, 1.0]] as const) y.vase([x, GALLERY, z], 0.17, cream, CARVED, [c.second, WHITE, c.accent]);
  // Lamps hang in the arches at the front.
  for (const x of [-0.88, 0.88]) y.at([x, GALLERY - 0.125, front], 0, () => { y.add(tube([[0, 0.02, 0], [0, -0.035, 0]], 0.006, 5), cream, { tint: INK, uv: "keep" }); y.lamp([0, -0.215, 0], 0.72, INK, true); });
  if (stage === 3) teaPavilion(y, c);
}

/** An open pavilion with a striped roof on the terrace of the third stage. */
function teaPavilion(y: Yard, c: ChapterTheme): void {
  const { mats } = y, cream = mats.pennantCream, r = 0.56;
  y.at([0, GALLERY, 0], 0, () => {
    y.course(polygon(r, 8), [[0.07, 0], [0.07, 0.045], [0, 0.05], [0, 0.08], [-0.01, 0.085]], cream, { cap: true, tint: IVORY });
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * TURN, x = Math.sin(a) * (r - 0.04), z = Math.cos(a) * (r - 0.04);
      y.turned([[0.026, 0.08], [0.026, 0.13], [0.015, 0.15], [0.02, 0.3], [0.013, 0.5], [0.024, 0.53], [0.024, 0.58]], cream, [x, 0, z], { sides: 8, tint: WHITE });
      const b = ((i + 1.5) / 8) * TURN, q: V3 = [Math.sin(b) * (r - 0.04), 0.085, Math.cos(b) * (r - 0.04)];
      if (i !== 7) y.balustrade([x, 0.085, z], q, { h: 0.15, wood: true, tint: WHITE, rail: cream, railTint: c.accent, step: 0.075, sides: 5 });
      const l = Math.hypot(q[0] - x, q[2] - z);
      y.at([(x + q[0]) / 2, 0.58, (z + q[2]) / 2], (i + 1) / 8 * TURN, () => y.add(bar(arc(l / 2 - 0.01, 10, 0, Math.PI, 0.34).map(([m, n]): V2 => [m, n - 0.09]), 0.018, 0.02), cream, { tint: c.accent, uv: "keep" }));
    }
    y.course(polygon(r, 8), [[-0.04, 0.575], [0.01, 0.58], [0.03, 0.6], [0.03, 0.625], [0.05, 0.63]], cream, { tint: IVORY });
    // Cloth roof in panels, with a scalloped edge
    const lines = flowing([[r + 0.07, 0.625], [r * 0.72, 0.75], [r * 0.4, 0.86], [r * 0.16, 1.0], [0.035, 1.12]], 2);
    y.course(circle(0, 16), lines, cream, { tint: WHITE });
    for (let i = 0; i < 8; i++) y.at([0, 0, 0], (i / 8) * TURN, () => {
      const wide = Math.tan(Math.PI / 16);
      const strip = lines.map(([d, h]): V2 => [d * 1.004, h + 0.005]);
      for (let k = 0; k + 1 < strip.length; k++) {
        const [p, q] = [strip[k]!, strip[k + 1]!], l = Math.hypot(p[0] - q[0], q[1] - p[1]);
        y.at([0, p[1], p[0]], [Math.atan2(q[1] - p[1], p[0] - q[0]) - Math.PI / 2, 0, 0], () => y.add(sheetOf([[-wide * p[0], 0], [wide * p[0], 0], [wide * q[0], l], [-wide * q[0], l]]), cream, { tint: c.accent, uv: "keep" }));
      }
    });
    for (let i = 0; i < 16; i++) y.at([0, 0.632, 0], ((i + 0.5) / 16 - 1 / 32) * TURN, () => y.add(sheetOf([...arc(0.062, 6, Math.PI, TURN, 0.95), [0.062, 0.01], [-0.062, 0.01]]), cream, { pos: [0, 0, r + 0.066], tint: i % 2 ? WHITE : c.accent, uv: "keep" }));
    y.turned(flowing([[0.04, 1.1], [0.05, 1.13], [0.02, 1.16], [0.034, 1.2], [0.01, 1.25], [0, 1.3]], 2), mats.gold, [0, 0, 0], { sides: 10, smooth: true, tint: BRASS });
    // A round counter with an urn
    y.turned([[0.17, 0.08], [0.17, 0.1], [0.14, 0.12], [0.14, 0.26], [0.18, 0.28], [0.18, 0.3], [0, 0.302]], cream, [0, 0, 0], { sides: 18, tint: c.accent });
    y.turned(flowing([[0.05, 0.3], [0.03, 0.33], [0.06, 0.38], [0.055, 0.43], [0.02, 0.46], [0.014, 0.49], [0, 0.5]], 2), mats.gold, [0, 0, 0], { sides: 12, smooth: true, tint: BRASS });
    for (const a of [0.4, 1.7, 3, 4.4, 5.5]) y.turned([[0.014, 0.302], [0.02, 0.33], [0.017, 0.33]], cream, [Math.sin(a) * 0.13, 0, Math.cos(a) * 0.13], { sides: 8 });
  });
  for (const [x, z] of [[-1.05, 0.12], [1.05, -0.2], [1.02, 0.45], [-1.0, -0.55]] as const) y.at([x, GALLERY, z], x, () => {
    // Little iron tables and stools
    y.turned([[0.06, 0], [0.05, 0.01], [0.01, 0.025], [0.01, 0.2], [0.1, 0.205], [0.1, 0.218], [0, 0.22]], cream, [0, 0, 0], { sides: 14, tint: IVORY });
    for (const s of [-1, 1]) y.turned([[0.04, 0], [0.012, 0.02], [0.012, 0.115], [0.055, 0.12], [0.055, 0.14], [0, 0.145]], cream, [s * 0.17, 0, 0.03], { sides: 10, tint: c.second });
  });
}

/** A barrel roof along x with tiles, soffit and arched boards at its ends. The curve is an ellipse on y = 0. */
function vault(y: Yard, rx: number, ry: number, half: number, c: ChapterTheme, ribs: readonly number[]): void {
  const { mats } = y, cream = mats.pennantCream;
  const line: V2[] = [[rx + 0.075, -0.05], [rx + 0.02, 0.025], ...arc(1, 14, 0.12, Math.PI / 2).map(([a, b]): V2 => [a * rx, b * ry])];
  const under: V2[] = arc(1, 12, 0, Math.PI / 2).map(([a, b]): V2 => [a * (rx - 0.035), b * (ry - 0.035)]).reverse();
  for (const yaw of [0, Math.PI]) y.at([0, 0, 0], yaw, () => {
    y.add(draped(tiled(line, 1 / 12), -half, half, { steps: Math.round(half * 3) }), mats[c.tile], { uv: "keep", tint: c.tileTint });
    y.add(draped(under, -half + 0.01, half - 0.01), mats.woodDark, { uv: "keep", tint: [1.1, 1.05, 1] });
    y.painted(half * 2, 0.05, 0.03, c.accent, [0, -0.035, rx + 0.062]);
    y.add(tube([[-half, -0.012, rx + 0.09], [half, -0.012, rx + 0.09]], 0.017, 6), mats.copperPatina, { uv: "keep" });
  });
  const hoop = (grow: number): V2[] => [[rx + grow + 0.05, -0.045], ...arc(1, 24, 0.05, Math.PI - 0.05).map(([a, b]): V2 => [a * (rx + grow), b * (ry + grow)]), [-rx - grow - 0.05, -0.045]];
  for (const s of [-1, 1]) y.at([s * (half + 0.008), 0, 0], Math.PI / 2, () => { y.add(bar(hoop(-0.012), 0.085, 0.036), cream, { tint: c.accent, uv: "keep" }); y.add(bar(hoop(0.026), 0.024, 0.056), cream, { tint: IVORY, uv: "keep" }); });
  for (const x of ribs) y.at([x, 0, 0], Math.PI / 2, () => y.add(bar(hoop(0.022), 0.034, 0.05), mats.copperPatina, { uv: "keep" }));
}

/** The hall above the gallery: a long vault with a lower one across, both closed by fan windows. */
function upperHall(y: Yard, c: ChapterTheme, stage: number): void {
  const { mats } = y, cream = mats.pennantCream;
  const h = EAVES - GALLERY, wallTint = c.wall === "plasterPlain" ? c.wallTint : IVORY;
  const pane: Glazing = { arch: true, cols: 2, rows: 4, sash: WHITE, frame: cream, frameTint: CARVED };
  const all = rect(UX, UZ);
  y.at([0, GALLERY, 0], 0, () => {
    y.block(UX * 2, h, UZ * 2, mats.plasterPlain, [0, h / 2, 0], { tint: wallTint, bevel: 0.004, uv: "world" });
    y.course(all, [[0.03, 0], [0.03, 0.09], [0.04, 0.095], [0.04, 0.115], [0, 0.125]], cream, { tint: CARVED });
    y.course(all, [[0, h - 0.13], [0.024, h - 0.12], [0.024, h - 0.095], [0.012, h - 0.09]], cream, { tint: IVORY });
    y.course(all, [[0.012, h - 0.09], [0.012, h - 0.04], [0.05, h - 0.02], [0.06, h + 0.012]], cream, { tint: c.accent });
    for (const s of [0, 1]) y.at([0, 0, 0], s * Math.PI, () => y.at([0, 0, UZ], 0, () => {
      for (const x of [-0.8, 0.8]) y.at([x, 0.15, 0.004], 0, () => y.window(0.2, 0.44, pane));
      for (const x of [-0.96, -0.62, 0.62, 0.96]) pilaster(y, x, 0.11, h - 0.12, 0.07, IVORY, shade(IVORY, 0.9));
    }));
    for (const s of [-1, 1]) y.at([s * UX, 0, 0], (s * Math.PI) / 2, () => {
      for (const x of [-0.54, -0.18, 0.18, 0.54]) y.at([x, 0.15, 0.004], 0, () => y.window(0.21, 0.44, pane));
      for (const x of [-0.74, -0.36, 0, 0.36, 0.74]) pilaster(y, x, 0.11, h - 0.12, 0.066, IVORY, shade(IVORY, 0.9));
    });
    // Transept
    const front = 0.96;
    for (const s of [0, 1]) y.at([0, 0, 0], s * Math.PI, () => {
      y.painted(CROSS * 2 - 0.04, h, front - UZ + 0.1, wallTint, [0, h / 2, (front + UZ) / 2 - 0.05]);
      y.at([0, h, front - 0.06], 0, () => y.add(sheetOf(arc(CROSS - 0.02, 20), { thick: 0.06 }), mats.plasterPlain, { tint: wallTint }));
      y.at([0, 0, front], 0, () => {
        y.painted(CROSS * 2, 0.1, 0.05, CARVED, [0, 0.05, 0.004]);
        y.at([0, 0.13, 0.004], 0, () => { for (const x of [-0.275, 0, 0.275]) y.at([x, 0, 0], 0, () => y.window(0.25, h - 0.2, { cols: 2, rows: 4, sash: WHITE })); });
        for (const x of [-0.137, 0.137]) y.turned([[0.022, 0.1], [0.022, 0.14], [0.013, 0.16], [0.013, h - 0.12], [0.024, h - 0.09], [0.024, h - 0.06]], cream, [x, 0, 0.026], { sides: 8, tint: IVORY });
        for (const x of [-0.47, 0.47]) pilaster(y, x, 0.08, h + 0.01, 0.1, IVORY, c.accent);
        y.painted(CROSS * 2 - 0.02, 0.05, 0.06, c.accent, [0, h - 0.03, 0.014]);
        y.at([0, h + 0.012, 0.004], 0, () => { fan(y, 0.41, 0.41, WHITE, 8); y.voussoirs(arc(0.462, 24, Math.PI, 0), 0.07, 0.06, cream, CARVED); });
        y.at([0, h + 0.004, 0.03], 0, () => chapterCrest(y, c, 0.17));
      });
    });
  });
  y.at([0, EAVES, 0], 0, () => {
    vault(y, UZ + 0.07, RISE, UX + 0.12, c, [-0.94, -0.68, 0.68, 0.94]);
    y.at([0, 0, 0], Math.PI / 2, () => vault(y, CROSS + 0.03, CROSS + 0.05, 1.02, c, []));
    // Ends of the long vault
    for (const s of [-1, 1]) y.at([s * UX, 0, 0], (s * Math.PI) / 2, () => {
      y.at([0, 0, -0.06], 0, () => y.add(sheetOf(arc(UZ + 0.02, 24, 0, Math.PI, (RISE - 0.04) / (UZ + 0.02)), { thick: 0.06 }), mats.plasterPlain, { tint: wallTint }));
      y.at([0, 0.05, 0.004], 0, () => { fan(y, 0.58, 0.76, WHITE, 8); y.voussoirs(arc(0.625, 28, Math.PI, 0, 0.8 / 0.62), 0.062, 0.05, cream, CARVED); });
    });
    // A row of small panes lets light in along the ridge.
    y.at([0, RISE - 0.05, 0], 0, () => {
      const long = 0.92, w = 0.15;
      y.course(rect(long, w), [[0.02, -0.06], [0.02, 0.05], [0.03, 0.055], [0.03, 0.075], [0, 0.08]], cream, { tint: IVORY });
      y.block(long * 2, 0.16, w * 2, cream, [0, 0.14, 0], { tint: shade(IVORY, 0.8) });
      for (const s of [0, 1]) y.at([0, 0.085, 0], s * Math.PI, () => { for (let i = 0; i < 6; i++) if (stage < 5 || (i !== 2 && i !== 3)) y.at([(i - 2.5) * 0.3, 0, w + 0.002], 0, () => y.window(0.27, 0.12, { cols: 4, rows: 1 })); });
      for (const s of [-1, 1]) y.at([s * (long + 0.002), 0.085, 0], (s * Math.PI) / 2, () => y.window(0.25, 0.12, { cols: 3, rows: 1 }));
      y.at([0, 0.21, 0], 0, () => y.hipped(long, w, 0.12, mats.copperPatina, { eave: 0.055, board: c.accent, ridgeMat: mats.copperPatina }));
      if (stage < 5) for (const s of [-1, 1]) y.turned(flowing([[0.02, 0.33], [0.035, 0.4], [0.012, 0.45], [0.024, 0.49], [0, 0.6]], 2), mats.gold, [s * 0.77, 0, 0], { sides: 8, smooth: true, tint: BRASS });
    });
  });
}

/** Glazed drum, copper dome and the lantern that carries the weathervane. */
function dome(y: Yard, c: ChapterTheme): void {
  const { mats } = y, cream = mats.pennantCream, r = 0.45, p = polygon(r, 8);
  y.at([0, 3.18, 0], 0, () => {
    y.course(p, flowing([[0.24, -0.08], [0.13, 0.05], [0.07, 0.19]], 3), mats.copperPatina);
    y.course(p, [[0.06, 0.17], [0.085, 0.18], [0.085, 0.215], [0.03, 0.235]], cream, { tint: IVORY });
    y.course(p, [[0, 0.2], [0, 0.66]], cream, { tint: shade(IVORY, 0.86) });
    for (let i = 0; i < 8; i++) {
      y.at([0, 0, 0], (i / 8) * TURN, () => y.at([0, 0.26, r * Math.cos(Math.PI / 8) + 0.004], 0, () => y.window(0.2, 0.34, { arch: true, cols: 2, rows: 3, sash: WHITE, frame: cream, frameTint: CARVED })));
      const a = ((i + 0.5) / 8) * TURN;
      y.turned([[0.034, 0.23], [0.034, 0.26], [0.02, 0.275], [0.018, 0.58], [0.032, 0.61], [0.032, 0.64]], cream, [Math.sin(a) * (r + 0.02), 0, Math.cos(a) * (r + 0.02)], { sides: 8, tint: IVORY });
      y.add(puff(0.024, 0.03, 0.024, 8, 6), mats.gold, { pos: [Math.sin(a) * (r + 0.05), 0.775, Math.cos(a) * (r + 0.05)], tint: BRASS, uv: "keep" });
    }
    y.course(p, [[0.0, 0.62], [0.04, 0.635], [0.045, 0.66]], cream, { tint: c.accent });
    y.course(p, [[0.045, 0.66], [0.085, 0.685], [0.09, 0.725], [0.03, 0.745]], cream, { tint: IVORY });
    const shell = flowing([[r + 0.03, 0.735], [r + 0.035, 0.82], [r - 0.03, 0.95], [r - 0.17, 1.09], [0.13, 1.18]], 4);
    y.course(circle(0, 32), shell, mats.copperPatina, { smooth: true });
    for (let i = 0; i < 8; i++) y.at([0, 0, 0], ((i + 0.5) / 8) * TURN - Math.PI / 2, () => y.add(bar(shell.map(([a, b]): V2 => [a + 0.006, b]), 0.022, 0.026), mats.gold, { tint: BRASS, uv: "keep" }));
    y.at([0, 1.17, 0], 0, () => {
      y.course(polygon(0.12, 8), [[0.02, -0.01], [0.03, 0.005], [0.03, 0.03], [0, 0.04]], cream, { cap: true, tint: IVORY });
      y.course(polygon(0.085, 8), [[0, 0.035], [0, 0.2]], mats.windowGlow, { uv: "lit", tint: [0.75, 0.9, 1] });
      for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * TURN; y.painted(0.018, 0.17, 0.018, IVORY, [Math.sin(a) * 0.092, 0.12, Math.cos(a) * 0.092], [0, a, 0]); }
      y.course(polygon(0.1, 8), [[0, 0.195], [0.02, 0.205], [0.025, 0.225], [0, 0.235]], cream, { tint: c.accent });
      y.course(polygon(0.1, 8), flowing([[0.01, 0.23], [-0.01, 0.265], [-0.05, 0.3], [-0.085, 0.34]], 2), mats.copperPatina, { cap: true });
    });
  });
}

/** The arch over the landing step. */
function landingArch(y: Yard, c: ChapterTheme): void {
  const { mats } = y, cream = mats.pennantCream, half = 0.48, tall = 0.74;
  y.at([0, JETTY, 1.8], 0, () => {
    for (const s of [-1, 1]) y.at([s * half, 0, 0], 0, () => {
      y.course(rect(0.055, 0.055), [[0.03, 0], [0.03, 0.05], [0.014, 0.065], [0, 0.075], [0, tall - 0.05], [0.014, tall - 0.045], [0.03, tall - 0.02], [0.03, tall]], cream, { cap: true, tint: IVORY });
      for (let k = 0; k < 4; k++) y.at([0, 0, 0], (k * Math.PI) / 2, () => y.painted(0.055, tall - 0.24, 0.01, c.accent, [0, tall / 2 + 0.01, 0.055]));
      y.at([s * 0.005, tall, 0], 0, () => y.lamp([0, 0.012, 0], 1.05, INK));
    });
    const inner = half - 0.09;
    y.add(bar(arc(inner + 0.04, 24, 0, Math.PI, 0.92), 0.08, 0.1), cream, { pos: [0, tall - 0.03, 0], tint: IVORY, uv: "keep" });
    for (const z of [-0.052, 0.052]) y.add(bar(arc(inner + 0.04, 24, 0.06, Math.PI - 0.06, 0.92), 0.04, 0.012), cream, { pos: [0, tall - 0.03, z], tint: c.accent, uv: "keep" });
    y.add(bar(arc(inner + 0.085, 24, 0, Math.PI, 0.93), 0.02, 0.07), mats.gold, { pos: [0, tall - 0.03, 0], tint: BRASS, uv: "keep" });
    const crown = tall + inner * 0.92 + 0.075;
    for (const q of [0, Math.PI]) y.at([0, 0, 0], q, () => {
      y.at([0, crown + 0.035, 0.05], 0, () => chapterCrest(y, c, 0.2));
      // Scrolls on both sides of the sign
      for (const s of [-1, 1]) y.add(tube(Array.from({ length: 14 }, (_, i): V3 => { const t = i / 13, a = t * 5.2, d = 0.075 * (1 - t * 0.75); return [s * (0.16 + 0.075 - Math.cos(a) * d + t * 0.02), crown - 0.055 + Math.sin(a) * d, 0.03]; }), (t) => 0.013 - 0.006 * t, 6), mats.gold, { tint: BRASS, uv: "keep" });
    });
    y.painted(0.13, 0.12, 0.09, IVORY, [0, crown - 0.02, 0]);
  });
}

/** The first stage has no hall yet, only a stand in the open. */
function openGround(y: Yard, c: ChapterTheme): void {
  const { mats } = y, cream = mats.pennantCream;
  y.course(circle(0.6, 28), [[0.05, DECK], [0.05, DECK + 0.035], [0, DECK + 0.04], [0, DECK + 0.072], [-0.02, DECK + 0.078]], cream, { cap: true, tint: IVORY });
  // Compass rose, inlaid
  y.at([0, DECK + 0.08, 0], [-Math.PI / 2, 0, 0], () => {
    y.add(bar(arc(0.52, 32, 0, TURN), 0.03, 0.004), cream, { tint: c.accent, uv: "keep" });
    for (let i = 0; i < 8; i++) y.at([0, 0, i % 2 ? 0.001 : 0.003], [0, 0, (i / 8) * TURN], () => { const l = i % 2 ? 0.32 : 0.49; y.add(sheetOf([[0, 0], [0.075, 0.075], [0, l]]), cream, { tint: i % 2 ? c.second : c.accent, uv: "keep" }); y.add(sheetOf([[0, 0], [0, l], [-0.075, 0.075]]), cream, { tint: shade(i % 2 ? c.second : c.accent, 0.72), uv: "keep" }); });
  });
  // Ticket kiosk
  y.at([-0.92, DECK, -0.76], 0.62, () => {
    const r = 0.3, p = polygon(r, 8);
    y.course(p, [[0.03, 0], [0.03, 0.05], [0, 0.06], [0, 0.3], [0.05, 0.315], [0.05, 0.34], [-0.02, 0.345]], cream, { cap: true, tint: c.accent });
    y.course(p, [[-0.02, 0.34], [-0.02, 0.76]], cream, { tint: shade(IVORY, 0.8) });
    for (let i = 0; i < 8; i++) {
      y.at([0, 0, 0], (i / 8) * TURN, () => { y.at([0, 0.38, (r - 0.02) * Math.cos(Math.PI / 8) + 0.003], 0, () => y.window(0.15, 0.32, { arch: true, cols: 2, rows: 3 })); y.painted(0.14, 0.16, 0.012, shade(c.accent, 1.3), [0, 0.18, r * Math.cos(Math.PI / 8) + 0.003]); });
      const a = ((i + 0.5) / 8) * TURN;
      y.painted(0.034, 0.76, 0.034, IVORY, [Math.sin(a) * (r - 0.008), 0.38, Math.cos(a) * (r - 0.008)], [0, a, 0]);
    }
    y.course(p, [[0, 0.74], [0.05, 0.755], [0.075, 0.775], [0.075, 0.8], [0.05, 0.805]], cream, { tint: IVORY });
    y.course(p, tiled(flowing([[0.07, 0.8], [-0.03, 0.88], [-0.14, 0.98], [-0.22, 1.1], [-0.275, 1.22]], 3), 1 / 14), mats[c.tile], { cap: true, tint: c.tileTint });
    y.turned(flowing([[0.02, 1.2], [0.036, 1.25], [0.012, 1.29], [0.02, 1.32], [0, 1.4]], 2), mats.gold, [0, 0, 0], { sides: 9, smooth: true, tint: BRASS });
    y.at([0, 0.72, r * 0.95 + 0.02], 0, () => y.awning(0.38, 0.17, 0.07, mats[c.stripes], { iron: cream }));
  });
  for (const [x, z] of [[1.2, 0.2], [-1.22, -0.1]] as const) y.vase([x, DECK, z], 0.2, cream, CARVED, [c.second, WHITE, c.accent]);
  // A bench to look at the boats
  y.at([0.62, DECK, -1.12], 0, () => {
    for (let i = 0; i < 3; i++) y.painted(0.56, 0.018, 0.045, c.accent, [0, 0.15, -0.055 + i * 0.055]);
    for (let i = 0; i < 2; i++) y.painted(0.56, 0.045, 0.018, c.accent, [0, 0.22 + i * 0.06, -0.1 - i * 0.012]);
    for (const s of [-1, 1]) y.at([s * 0.23, 0, 0], Math.PI / 2, () => { y.add(bar([[-0.07, 0], [-0.05, 0.13], [0.07, 0.14], [0.115, 0.3]], 0.02, 0.022), cream, { tint: INK, uv: "keep" }); y.add(bar([[0.08, 0], [0.065, 0.14]], 0.02, 0.022), cream, { tint: INK, uv: "keep" }); });
  });
}

/** A lamp in a wreath of flowers on a painted float. */
function lampFloat(y: Yard, x: number, z: number, paintwork: Tint, flowers: readonly Tint[]): void {
  const { mats } = y, cream = mats.pennantCream;
  y.at([x, 0, z], x + z, () => {
    y.turned([[0.06, -0.1], [0.13, -0.05], [0.165, 0.01], [0.165, 0.035], [0.15, 0.045], [0, 0.05]], cream, [0, 0, 0], { sides: 18, tint: paintwork });
    y.turned([[0.166, 0.008], [0.171, 0.012], [0.171, 0.024], [0.166, 0.028]], cream, [0, 0, 0], { sides: 18, tint: IVORY });
    y.ring(0.115, 0.026, mats.foliageOakSun, [0, 0.058, 0], [Math.PI / 2, 0, 0], undefined, 16, 6);
    y.blossoms(14, (q, i) => { const a = (i / 14) * TURN + q() * 0.2, d = 0.115 + 0.034 * (q() - 0.5); return [Math.sin(a) * d, 0.084, Math.cos(a) * d]; }, flowers, 0.019);
    y.turned([[0.05, 0.045], [0.05, 0.06], [0.02, 0.075], [0.018, 0.12], [0.036, 0.135]], cream, [0, 0, 0], { sides: 10, tint: INK });
    y.lamp([0, 0.138, 0], 1.15, INK);
  });
}

const group3 = (name: string, parent: THREE.Object3D, at: V3 = [0, 0, 0]): THREE.Group => {
  const g = new THREE.Group();
  g.name = name;
  g.userData.animated = true;
  g.position.set(...at);
  parent.add(g);
  return g;
};

/** A gilded ship on an arrow, over the four quarters of the wind. */
function vane(y: Yard, spin: Yard): void {
  const { mats } = y, gold = mats.gold;
  const g = { tint: BRASS, uv: "keep" } as const;
  y.turned(flowing([[0.03, -0.17], [0.05, -0.1], [0.018, -0.05], [0.036, 0], [0.012, 0.05], [0.009, 0.3], [0.018, 0.33], [0, 0.35]], 2), gold, [0, 0, 0], { sides: 10, smooth: true, tint: BRASS });
  for (let i = 0; i < 4; i++) y.at([0, 0.13, 0], (i / 4) * TURN, () => { y.add(tube([[0, 0, 0], [0.17, 0, 0]], 0.006, 5), gold, g); y.add(sheetOf([[0.17, -0.026], [0.225, 0], [0.17, 0.026], [0.182, 0]], { thick: 0.01 }), gold, g); y.ring(0.026, 0.004, gold, [0.075, -0.026, 0], [0, 0, 0], BRASS, 10, 4); });
  spin.add(tube([[-0.28, 0, 0], [0.26, 0, 0]], 0.009, 6), gold, g);
  const plate = (points: readonly V2[], tint: Tint = BRASS): void => { spin.add(sheetOf(points, { thick: 0.012 }), gold, { pos: [0, 0, -0.006], tint, uv: "keep" }); };
  plate([[0.25, -0.045], [0.35, 0], [0.25, 0.045]]);
  plate([[-0.33, -0.055], [-0.24, 0], [-0.33, 0.055], [-0.19, 0.045], [-0.15, 0], [-0.19, -0.045]]);
  plate([[-0.12, 0.075], [-0.1, 0.03], [-0.06, 0.012], [0.08, 0.012], [0.13, 0.03], [0.16, 0.08], [0.09, 0.05], [-0.07, 0.05]]);
  for (const [x, w, h] of [[-0.06, 0.07, 0.13], [0.03, 0.085, 0.17], [0.105, 0.05, 0.1]] as const) { plate([[x - w / 2, 0.065], [x + w / 2, 0.075], [x + w * 0.42, 0.065 + h], [x - w * 0.3, 0.065 + h]], WHITE); plate([[x - 0.004, 0.02], [x + 0.004, 0.02], [x + 0.004, 0.09 + h], [x - 0.004, 0.09 + h]]); }
}

/**
 * Builds the exhibition for a stage from 1 to 5 and one of the ten chapters.
 * Everything uses the shared material bank, and the animation depends on the given time only.
 */
export function buildExhibition(mats: PaintedMaterialBank, stageIn: number, chapterIn: number): AnimatedModel {
  const stage = Number.isFinite(stageIn) ? Math.max(1, Math.min(5, Math.round(stageIn))) : 1;
  const chapter = Number.isFinite(chapterIn) ? ((Math.floor(chapterIn) % 10) + 10) % 10 : 0;
  const c = CHAPTER_THEMES[chapter]!;
  const group = new THREE.Group();
  group.name = `exhibition-s${stage}-c${chapter}-${c.id}`;

  const fixed = new Yard(mats, 11);
  moorings(fixed, c);
  fixed.build(group, "exhibition-pilings-static");

  // --- The pontoon and all that stands on it ---------------------------------------------------
  const raft = group3("exhibition-raft", group);
  const y = new Yard(mats, 40 + chapter);
  pontoon(y, c, stage);
  if (stage === 1) openGround(y, c);
  else {
    groundFloor(y, c, stage);
    // Runner from the landing to the doors
    y.painted(0.4, 0.008, 1.0, c.accent, [0, DECK + 0.006, 1.0]);
    y.painted(0.34, 0.008, 0.96, shade(c.accent, 1.35), [0, DECK + 0.008, 1.0]);
    y.painted(0.28, 0.008, 0.92, c.accent, [0, DECK + 0.01, 1.0]);
  }
  if (stage >= 3) gallery(y, c, stage);
  if (stage >= 4) upperHall(y, c, stage);
  if (stage >= 5) { dome(y, c); landingArch(y, c); }

  const mast: V3 = stage === 1 ? [0.98, DECK, -0.62] : [-1.52, DECK, 1.02];
  const tall = [1.56, 2.12, 2.62, 2.8, 2.8][stage - 1]!;
  y.turned([[0.05, 0], [0.05, 0.05], [0.028, 0.07], [0.024, tall * 0.5], [0.015, tall - 0.03], [0.03, tall - 0.02], [0.034, tall + 0.01], [0.02, tall + 0.036], [0, tall + 0.044]], mats.pennantCream, mast, { sides: 9, tint: IVORY });
  const line = [c.accent, WHITE, c.second, WHITE];
  if (stage === 1) { y.bunting([mast[0], 1.62, mast[2]], [-0.92, 1.3, -0.76], 0.16, line); y.bunting([mast[0], 1.62, mast[2]], [0.5, 0.9, 1.85], 0.12, line); }
  if (stage === 2) { y.bunting([mast[0], 2.2, mast[2]], [-0.6, 1.98, 0], 0.08, line); y.bunting([mast[0], 2.2, mast[2]], [-0.5, 0.92, 1.85], 0.1, line); }
  if (stage === 3) for (const [x, z] of [[-1.35, 1.18], [1.35, 1.18], [1.35, -1.18], [-1.35, -1.18]] as const) y.bunting([0, 2.68, 0], [x, 1.86, z], 0.1, line);
  if (stage === 5) for (const s of [-1, 1]) y.bunting([s * 0.43, 1.12, 1.8], [s * 1.37, 1.84, 1.2], 0.12, line);

  // --- The show ----------------------------------------------------------------------------------
  const [showAt, standAt]: [V3, V3] = stage === 1 ? [[0, DECK + 0.08, 0], [-1.0, DECK, 0.62]] : [[0.9, DECK, 1.1], [-0.9, DECK, 1.12]];
  let feature: ReturnType<typeof showPiece> | null = null;
  const size = stage === 1 ? 1.12 : 0.8;
  y.at(showAt, stage === 1 ? 0.25 : -0.12, () => { feature = showPiece(y, c); }, size);
  y.at(standAt, stage === 1 ? 0.7 : 0.1, () => sideStand(y, c), stage === 1 ? 1 : 0.86);
  y.build(raft, "exhibition-hall");
  const show = feature! as ReturnType<typeof showPiece>;
  const stand = group3("exhibition-show", raft, showAt);
  stand.rotation.y = stage === 1 ? 0.25 : -0.12;
  stand.scale.setScalar(size);
  const moving = group3(`exhibition-feature-${c.id}`, stand, show.at);
  const f = new Yard(mats, 5);
  show.draw(f);
  for (const mesh of f.build(moving, "exhibition-feature")) mesh.userData.spins = true;

  // --- Cloth ---------------------------------------------------------------------------------------
  const flags = group3("exhibition-flags", raft);
  const flying: { mesh: THREE.Object3D; yaw: number; phase: number; hangs?: boolean }[] = [];
  const colours = flag(0.52, 0.26, [c.second, c.accent, c.second], mats, 0.3);
  colours.position.set(mast[0], DECK + tall - 0.15, mast[2]);
  flags.add(colours);
  flying.push({ mesh: colours, yaw: 0.25, phase: 0.3 });
  if (stage >= 3) for (const [x, z, field, phase] of [[-0.42, 1.31, c.accent, 0.9], [0.42, 1.31, c.accent, 2.1], [0, -1.31, c.accent, 3.4]] as const) {
    const cloth = banner(0.2, 0.44, field, paint(0xe6bd58), mats);
    cloth.position.set(x, GALLERY - 0.01, z);
    if (z < 0) cloth.rotation.y = Math.PI;
    flags.add(cloth);
    flying.push({ mesh: cloth, yaw: 0, phase, hangs: true });
  }
  if (stage >= 5) for (const s of [-1, 1]) {
    const pennant = flag(0.38, 0.17, s > 0 ? [c.second, IVORY] : [c.accent, IVORY], mats, 0.5);
    pennant.position.set(s * 1.13, 3.83, 0);
    flags.add(pennant);
    flying.push({ mesh: pennant, yaw: s * 0.15, phase: s > 0 ? 1.5 : 4.2 });
    y.at([0, 0, 0], 0, () => y.turned([[0.022, 3.36], [0.012, 3.42], [0.01, 3.92], [0.02, 3.94], [0, 3.97]], mats.gold, [s * 1.13, 0, 0], { sides: 7, tint: BRASS }));
  }
  if (stage >= 5) y.build(raft, "exhibition-poles");
  let spinner: THREE.Group | null = null;
  if (stage >= 5) {
    const root = group3("exhibition-vane", raft, [0, 4.72, 0]);
    const [a, b] = [new Yard(mats, 1), new Yard(mats, 2)];
    vane(a, b);
    a.build(root, "exhibition-vane-fixed");
    spinner = group3("exhibition-vane-arrow", root, [0, 0.35, 0]);
    for (const mesh of b.build(spinner, "exhibition-vane-ship")) mesh.userData.spins = true;
  }

  // --- People --------------------------------------------------------------------------------------
  const crew = group3("exhibition-artisans", raft);
  const { tool, coat, look } = ARTISANS[c.id];
  const lead = buildArtisan(mats, tool, coat, { seed: 900 + chapter, ...look }, "exhibition-artisan-lead");
  if (stage === 1) lead.group.position.set(-0.4, DECK, 0.82);
  else lead.group.position.set(-0.2, DECK, 1.3);
  crew.add(lead.group);
  const artisans: Artisan[] = [{ rig: lead, tool, baseYaw: 0.45, phase: 0.4 }];
  if (stage >= 2) {
    // A host with a lantern greets visitors on the landing, later from the gallery.
    const host = buildArtisan(mats, "lantern", 0x866a7c, { seed: 950, garmentStyle: "gown", hatStyle: "coif", hairStyle: "bun", scale: 0.82 }, "exhibition-artisan-helper");
    if (stage >= 3) host.group.position.set(0.86, GALLERY, 1.05);
    else host.group.position.set(0.3, JETTY, 1.68);
    crew.add(host.group);
    artisans.push({ rig: host, tool: "lantern", baseYaw: -0.35, phase: 2.3 });
  }

  // --- On the water ----------------------------------------------------------------------------------
  const boats = group3("exhibition-boats", group);
  const afloat: { group: THREE.Group; yaw: number; phase: number }[] = [];
  const skiff = group3("exhibition-skiff", boats, [-2.06, 0, 0.14]);
  const s = new Yard(mats, 21);
  s.at([0, 0.035, 0], Math.PI / 2, () => {
    const { deck, width } = boat(s, { length: 1.1, beam: 0.44, depth: 0.27, paint: IVORY, band: c.accent, transom: true });
    for (const x of [-0.24, 0.08]) s.block(0.085, 0.018, width(x / 1.1 + 0.5) * 1.8, mats.woodPlank, [x, deck + 0.085, 0]);
    for (const q of [-1, 1]) s.add(tube([[-0.36, deck + 0.14, q * 0.07], [0.2, deck + 0.11, q * 0.1], [0.36, deck + 0.11, q * 0.1]], 0.0095, 6), mats.woodPlank, { uv: "keep" });
    for (const q of [-1, 1]) s.block(0.13, 0.009, 0.045, mats.woodPlank, [0.37, deck + 0.112, q * 0.1]);
    s.barrel(-0.08, deck, 0.0, 0.17);
    s.coil(0.28, deck + 0.004, 0, 0.055);
  });
  s.build(skiff, "exhibition-skiff-hull");
  afloat.push({ group: skiff, yaw: 0.06, phase: 0.7 });
  let pennant: THREE.Mesh | null = null;
  if (stage >= 3) {
    const barge = group3("exhibition-barge", boats, [2.07, 0, -0.06]);
    const b = new Yard(mats, 22);
    b.at([0, 0.04, 0], -Math.PI / 2, () => {
      const cream = mats.pennantCream;
      const { deck } = boat(b, { length: 1.26, beam: 0.48, depth: 0.32, paint: c.accent, band: paint(0xe6bd58), transom: true });
      b.turned([[0.026, deck], [0.022, 0.7], [0.012, 1.2], [0.02, 1.21], [0, 1.235]], mats.woodPlank, [0.06, 0, 0], { sides: 9, uv: "grain" });
      b.add(tube([[0.085, 1.05, -0.235], [0.085, 1.06, 0], [0.085, 1.05, 0.235]], (t) => 0.014 - 0.012 * Math.abs(t - 0.5), 7), mats.woodPlank, { uv: "keep" });
      b.add(canvas([0.09, 0.44, -0.23], [0.09, 0.44, 0.23], [0.085, 1.045, -0.215], [0.085, 1.045, 0.215], [0.13, 0, 0], 8, (row) => (row % 4 < 2 ? IVORY : c.second)), cream, { uv: "keep" });
      for (const q of [-1, 1]) { b.add(tube([[0.09, 0.44, q * 0.23], [-0.26, 0.22, q * 0.17]], 0.0045, 4), mats.ropeHemp, { uv: "keep" }); b.add(tube([[0.06, 1.17, 0], [-0.04, 0.2, q * 0.225]], 0.0045, 4), mats.ropeHemp, { uv: "keep" }); }
      b.add(tube([[0.06, 1.18, 0], [0.66, 0.28, 0]], 0.0045, 4), mats.ropeHemp, { uv: "keep" });
      // Canopy over the bench of honour
      for (const q of [-1, 1]) for (const x of [-0.5, -0.22]) b.add(tube([[x, 0.15, q * 0.14], [x, 0.45, q * 0.14]], 0.0085, 6), mats.gold, { tint: BRASS, uv: "keep" });
      const roof = arc(0.17, 8, 0, Math.PI, 0.45);
      for (let i = 0; i < 6; i++) b.at([-0.52 + i * 0.056, 0.44, 0], Math.PI / 2, () => b.at([0, 0, 0], 0, () => { for (let k = 0; k + 1 < roof.length; k++) { const [p, q] = [roof[k]!, roof[k + 1]!]; b.at([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 0.028], [0, 0, Math.atan2(q[1] - p[1], q[0] - p[0])], () => b.painted(Math.hypot(q[0] - p[0], q[1] - p[1]) + 0.003, 0.008, 0.056, i % 2 ? IVORY : c.accent, [0, 0, 0])); } }));
      b.block(0.09, 0.09, 0.26, cream, [-0.36, deck + 0.06, 0], { tint: c.second });
      b.crate(0.28, deck, 0.0, 0.13, 0.3);
      b.lamp([-0.6, 0.29, 0], 0.62, INK);
    });
    b.build(barge, "exhibition-barge-hull");
    pennant = flag(0.26, 0.09, [c.second], mats, 0.55);
    pennant.name = "exhibition-barge-pennant";
    pennant.position.set(0, 1.21, 0.06);
    barge.add(pennant);
    afloat.push({ group: barge, yaw: -0.08, phase: 2.6 });
  }

  const floats = group3("exhibition-floats", group);
  const bobbing: { group: THREE.Group; phase: number; tilt: number }[] = [];
  const float = (name: string, at: V3, lamps: readonly V2[], tint: Tint, phase: number, tilt: number): void => {
    const g = group3(name, floats, at), w = new Yard(mats, 30 + phase * 10);
    for (const [x, z] of lamps) lampFloat(w, x, z, tint, tint === c.accent ? [c.second, WHITE] : [c.accent, WHITE]);
    w.build(g, `${name}-lamp`);
    bobbing.push({ group: g, phase: phase + chapter * 0.31, tilt });
  };
  float("exhibition-float-0", [-1.66, 0, 2.1], [[0, 0]], c.accent, 0.3, 0.08);
  float("exhibition-float-1", [1.66, 0, 2.1], [[0, 0]], c.accent, 1.5, 0.08);
  if (stage >= 4) float("exhibition-floats-rear", [0, 0, 0], [[-1.2, -2.05], [1.2, -2.05]], c.second, 2.7, 0);
  if (stage >= 5) float("exhibition-floats-channel", [0, 0, 0], [[-0.86, 2.28], [0.86, 2.28]], c.second, 4.1, 0);

  const phase = chapter * 0.41;
  const animate = (time: number): void => {
    const t = Number.isFinite(time) ? time : 0;
    raft.position.y = Math.sin(t * 1.15 + phase) * 0.036;
    raft.rotation.z = Math.sin(t * 0.85 + phase + 0.6) * 0.016;
    raft.rotation.x = Math.cos(t * 0.72 + phase) * 0.013;
    for (const { mesh, yaw, phase: p, hangs } of flying) {
      const wave = Math.sin(t * 2.1 + p) * 0.16 + Math.sin(t * 4.7 + p * 1.7) * 0.05;
      if (hangs) mesh.rotation.x = wave * 0.35;
      else mesh.rotation.y = yaw + wave;
    }
    if (spinner) spinner.rotation.y = Math.sin(t * 0.55 + phase) * 0.85 + Math.cos(t * 1.25 + phase) * 0.25;
    for (const artisan of artisans) animateArtisan(artisan, t);
    for (const b of afloat) {
      b.group.position.y = Math.sin(t * 1.65 + b.phase) * 0.03;
      b.group.rotation.set(Math.cos(t * 1.15 + b.phase) * 0.026, b.yaw + Math.sin(t * 0.6 + b.phase) * 0.03, Math.sin(t * 1.35 + b.phase + 0.8) * 0.045);
    }
    if (pennant) pennant.rotation.y = 0.5 + Math.sin(t * 3.2) * 0.26;
    for (const w of bobbing) {
      w.group.position.y = Math.sin(t * 1.9 + w.phase) * 0.026;
      if (w.tilt) w.group.rotation.set(Math.cos(t * 1.35 + w.phase) * w.tilt * 0.9, 0, Math.sin(t * 1.55 + w.phase) * w.tilt);
    }
    show.move(moving, t);
  };
  animate(0);
  settle(group);
  return { group, animate };
}
