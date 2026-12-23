import * as THREE from "#island-scene";
import { arc, archOutline, bar, BRASS, CARVED, circle, flag, flowing, paint, plan, puff, roundRect, settle, shade, sheetOf, tube, draped, turned, Yard, type Tint, type V2, type V3 } from "./threeLandmarkKit.ts";
import type { AnimatedModel } from "./threeModels.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

/**
 * The public garden in the bay. It starts as a rose arch and a fountain on a stone terrace,
 * gains a pergola, then a glass palm house, and at last two glazed wings.
 */

const DECK = 0.24;
const TURN = Math.PI * 2;
const WHITE: Tint = [1, 1, 1];
const STONE: Tint = [1.04, 1, 0.93];

interface Planting { blossoms: readonly Tint[]; vine: readonly Tint[]; accent: Tint; pots: Tint; banner: readonly Tint[] }
/** The roses of the first council, or its bees and blue borders. */
const PLANTINGS: readonly [Planting, Planting] = [
  { blossoms: [paint(0xd8344a), paint(0xf08aa0), paint(0xf9d9d6), paint(0xc4203c)], vine: [paint(0xe04a62), paint(0xf6a3b2)], accent: paint(0xa62a35), pots: [0.72, 0.4, 0.27], banner: [paint(0xf4e6c8), paint(0xb8323c), paint(0xb8323c), paint(0xf4e6c8)] },
  { blossoms: [paint(0x5a62c4), paint(0x8f7ed6), paint(0xe9e6f7), paint(0x3f74c0)], vine: [paint(0x8d79d0), paint(0xb9a9ea)], accent: paint(0x2f5688), pots: [0.62, 0.68, 0.74], banner: [paint(0xf4e6c8), paint(0x2f5f9c), paint(0x2f5f9c), paint(0xf4e6c8)] },
];

export function buildGardenLandmark(mats: PaintedMaterialBank, level: 1 | 2 | 3 | 4, choice: 0 | 1): AnimatedModel {
  const group = new THREE.Group();
  group.name = `council-garden-l${level}-c${choice}`;
  const y = new Yard(mats, 40 + level * 7 + choice);
  const p = PLANTINGS[choice];
  const rx = [1.26, 1.48, 1.62, 1.62][level - 1]!, rz = [1.18, 1.4, 1.54, 1.54][level - 1]!;
  const { stoneMasonry: stone, cobble, pennantCream: wood } = mats;

  // --- Terrace ---------------------------------------------------------------------------------
  const outline = roundRect(rx - 0.03, rz - 0.03, 0.42, 7);
  y.quay(outline, DECK);
  y.course(outline, [[-0.1, DECK - 0.03], [-0.101, DECK - 0.012]], stone, { cap: true, tint: [1.06, 0.98, 0.85] });

  const fz = level === 1 ? 0.12 : level === 2 ? 0.42 : 0.64;
  const basin = [0.32, 0.36, 0.38, 0.4][level - 1]!;
  // A round of small cobbles frames the fountain, and a strip leads through the garden.
  y.course(circle(basin + 0.2, 32), [[0, DECK - 0.012], [-0.004, DECK]], cobble, { cap: true, pos: [0, 0, fz], tile: 2.1, tint: [1.02, 0.98, 0.9] });
  y.course(circle(basin + 0.2, 32), [[-0.005, DECK], [0.03, DECK], [0.034, DECK - 0.012]], stone, { pos: [0, 0, fz] });

  // Water stairs between two cheeks.
  const stair = 0.74;
  for (let i = 0; i < 3; i++) y.block(stair, 0.3, 0.13, stone, [0, DECK - 0.215 - i * 0.075, rz + 0.02 + i * 0.1], { bevel: 0.014, tint: STONE });
  for (const side of [-1, 1]) {
    y.block(0.13, 0.5, 0.34, stone, [side * (stair / 2 + 0.06), DECK - 0.21, rz + 0.08], { bevel: 0.016 });
    y.block(0.16, 0.035, 0.38, stone, [side * (stair / 2 + 0.06), DECK + 0.055, rz + 0.08], { bevel: 0.014, tint: STONE });
  }

  // Stone railing around the water's edge, open at the stairs and at the boardwalk.
  const gate = 0.43, inset = 0.075, cx = rx - inset, cz = rz - inset, round = 0.42 - inset;
  const corner = (sx: number, sz: number): V3[] => Array.from({ length: 5 }, (_, i): V3 => {
    const a = (i / 4) * Math.PI * 0.5;
    return [sx * (cx - round + Math.sin(a) * round), DECK, sz * (cz - round + Math.cos(a) * round)];
  });
  const rail = (a: V3, b: V3, posts = false): void => { y.balustrade(a, b, { h: 0.24, sides: 6, posts, step: 0.112 }); };
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const bend = corner(sx, sz);
      rail([sx * gate, DECK, sz * cz], bend[0]!, true);
      for (let i = 0; i < 4; i++) rail(bend[i]!, bend[i + 1]!);
    }
    rail([sx * cx, DECK, -cz + round], [sx * cx, DECK, 0], true);
    rail([sx * cx, DECK, 0], [sx * cx, DECK, cz - round], true);
  }

  // --- Beds ------------------------------------------------------------------------------------
  const bed = (points: readonly V2[], count: number, height = 0.1): void => {
    const shape = plan(points);
    y.course(shape, [[0.022, DECK - 0.01], [0.022, DECK + 0.045], [0.014, DECK + 0.055], [-0.02, DECK + 0.055], [-0.024, DECK + 0.03]], stone, { tint: [1, 0.96, 0.9] });
    y.course(shape, [[-0.022, DECK + 0.036], [-0.023, DECK + 0.038]], mats.roadDirt, { cap: true, tint: [0.5, 0.42, 0.36] });
    let [x0, x1, z0, z1] = [9, -9, 9, -9];
    for (const [x, z] of points) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const inside = (x: number, z: number): boolean => {
      let hit = false;
      points.forEach(([ax, az], i) => { const [bx, bz] = points[(i + 1) % points.length]!; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit; });
      return hit;
    };
    // Tufts on a loose grid, each with its own flowers on top.
    const tufts = Math.max(2, Math.round(count)), along = z1 - z0 > x1 - x0;
    for (let i = 0; i < tufts; i++) for (const row of [0.3, 0.72]) {
      const f = (i + 0.5 + (row > 0.5 ? 0.25 : -0.1)) / tufts;
      const x = along ? x0 + (x1 - x0) * row : x0 + (x1 - x0) * f, z = along ? z0 + (z1 - z0) * f : z0 + (z1 - z0) * row;
      if (!inside(x, z)) continue;
      const r = 0.062, h = height * (row < 0.5 ? 1.15 : 0.75), t = p.blossoms[(i + (row > 0.5 ? 2 : 0)) % p.blossoms.length]!;
      y.add(puff(r, h * 0.6, r, 7, 5, i, 0.1), (i + (row > 0.5 ? 1 : 0)) % 2 ? mats.foliageOak : mats.foliageOakSun, { pos: [x, DECK + 0.03 + h * 0.45, z], uv: "keep" });
      y.blossoms(6, (q, k) => { const a = k * 1.05 + q(), d = k ? r * (0.45 + 0.6 * q()) : 0; return [x + Math.sin(a) * d, DECK + 0.05 + h * (1.12 - 0.35 * (d / r)), z + Math.cos(a) * d]; }, [t, shade(t, 0.86), t], 0.017);
    }
  };
  const bx = rx - 0.36, bw = 0.12;
  for (const sx of [-1, 1]) {
    const strip = (z0: number, z1: number, n: number): void => bed([[sx * (bx - bw), z0], [sx * (bx + bw), z0], [sx * (bx + bw), z1], [sx * (bx - bw), z1]], n);
    if (level === 1) strip(-0.34, 0.56, 6);
    else if (level === 2) { strip(-0.16, 0.9, 7); }
    else strip(0.24, 1.08, 6);
  }

  // Standard trees with a clipped head, in tubs or in the ground.
  const tree = (x: number, z: number, h: number, r: number, i: number): void => {
    y.course(circle(0.105, 14), [[0.018, DECK - 0.01], [0.018, DECK + 0.03], [0.008, DECK + 0.04], [-0.014, DECK + 0.04]], stone, { pos: [x, 0, z], tint: STONE });
    y.course(circle(0.092, 10), [[0, DECK + 0.02], [-0.001, DECK + 0.024]], mats.roadDirt, { cap: true, pos: [x, 0, z], tint: [0.5, 0.42, 0.36] });
    y.turned([[0.034, 0], [0.024, 0.05], [0.02, h * 0.6], [0.022, h]], mats.bark, [x, DECK + 0.02, z], { sides: 8, uv: "grain", tint: [1.3, 1.25, 1.15] });
    y.add(puff(r, r * 0.92, r, 12, 8, i, 0.05), i % 2 ? mats.foliageOak : mats.foliageOakSun, { pos: [x, DECK + h + r * 0.6, z], uv: "keep" });
    y.blossoms(16, (q, k) => { const a = k * 2.4 + q() * 0.5, b = 0.25 + 1.5 * q(); return [x + Math.sin(a) * Math.sin(b) * r * 1.06, DECK + h + r * 0.6 + Math.cos(b) * r, z + Math.cos(a) * Math.sin(b) * r * 1.06]; }, p.blossoms, 0.021);
  };
  const back = -rz + 0.36;
  if (level < 4) for (const sx of [-1, 1]) tree(sx * bx, back, 0.46, 0.21, 3 + sx);
  if (level >= 2) for (const sx of [-1, 1]) tree(sx * (bx - 0.01), rz - 0.27, 0.36, 0.15, 7 + sx);
  if (level === 1) for (const sx of [-1, 1]) y.vase([sx * (bx + 0.0), DECK, 0.82], 0.24, wood, p.pots, p.blossoms);
  for (const sx of [-1, 1]) y.vase([sx * (stair / 2 + 0.06), DECK + 0.07, rz + 0.14], 0.17, wood, p.pots, p.blossoms);

  const lights: V3[] = level === 1 ? [[-0.56, DECK, -0.92], [0.56, DECK, -0.92]] : [[-0.55, DECK, rz - 0.24], [0.55, DECK, rz - 0.24], ...(level === 2 ? [[-0.78, DECK, -0.95], [0.78, DECK, -0.95]] as V3[] : [])];
  for (const [x, h, z] of lights) y.lantern(x, h, z, 0.62);

  // --- Rose arch over the stairs -----------------------------------------------------------------
  const archZ = level === 1 ? rz - 0.2 : rz - 0.13, wide = 0.68, tall = level < 3 ? 0.98 : 1.06;
  const line: V2[] = [[wide / 2, 0], ...arc(wide / 2, 14).map(([a, b]): V2 => [a, b + tall - wide / 2]), [-wide / 2, 0]];
  y.at([0, DECK, archZ], 0, () => {
    for (const z of [-0.09, 0.09]) y.add(bar(line, 0.026, 0.024), wood, { pos: [0, 0, z], uv: "keep" });
    for (let i = 1; i < 6; i++) for (const sx of [-1, 1]) y.painted(0.018, 0.018, 0.19, WHITE, [sx * wide / 2, i * 0.115, 0]);
    for (let i = 1; i < 12; i++) { const a = (i / 12) * Math.PI; y.painted(0.016, 0.016, 0.19, WHITE, [Math.cos(a) * wide / 2, tall - wide / 2 + Math.sin(a) * wide / 2, 0], [0, 0, a]); }
    for (const sx of [-1, 1]) {
      y.block(0.09, 0.08, 0.26, stone, [sx * wide / 2, 0.03, 0], { bevel: 0.014, tint: STONE });
      const climb: V3[] = [];
      for (let i = 0; i <= 13; i++) { const f = i / 13, up = tall - wide / 2, d = f * (up + 1.25 * wide / 2 * 1.2); const a = Math.max(0, (d - up) / (wide / 2)); climb.push([sx * (Math.cos(a) * wide / 2 + 0.012 * Math.sin(i * 2.3)), Math.min(d, up) + Math.sin(a) * wide / 2 + 0.03, 0.05 * Math.sin(i * 1.4)]); }
      y.add(tube(climb, (t) => 0.052 * (0.75 + 0.35 * Math.sin(t * 17 + sx)), 7), mats.foliageOak, { uv: "keep" });
      y.blossoms(26, (q, i) => { const c = climb[Math.min(13, Math.floor((i / 26) * 14))]!, a = q() * TURN; return [c[0] + Math.cos(a) * 0.085, c[1] + (q() - 0.5) * 0.08, c[2] + Math.sin(a) * 0.1]; }, p.blossoms, 0.026);
    }
  });

  // --- Fountain ----------------------------------------------------------------------------------
  const tiers = level === 1 ? 1 : 2;
  const poolY = 0.13;
  y.at([0, DECK, fz], 0, () => {
    y.course(circle(basin, 36), [[0.06, 0], [0.06, 0.03], [0.045, 0.042], [0.014, 0.042], [0.004, 0.06], [0.004, 0.118], [0.03, 0.135], [0.04, 0.152], [0.034, 0.17], [0.014, 0.176], [-0.026, 0.176], [-0.04, 0.165], [-0.044, 0.05]], wood, { tint: CARVED });
    y.course(circle(basin - 0.04, 28), [[0, 0.05], [-0.001, 0.052]], wood, { cap: true, tint: paint(0x4f9aa0) });
    y.turned([[0.125, 0.05], [0.125, 0.09], [0.1, 0.11], [0.06, 0.14], [0.046, 0.2], [0.062, 0.25], [0.04, 0.29], [0.045, 0.34]], wood, [0, 0, 0], { sides: 14, tint: CARVED });
    const bowl = (h: number, r: number): void => {
      y.turned([[r * 0.18, h - r * 0.34], [r * 0.5, h - r * 0.27], [r * 0.86, h - r * 0.08], [r, h + 0.004], [r, h + 0.02], [r * 0.93, h + 0.02], [r * 0.86, h - 0.004], [r * 0.3, h - r * 0.12]], wood, [0, 0, 0], { sides: 22, tint: CARVED });
      y.course(circle(r * 0.9, 24), [[0, h + 0.004], [-0.001, h + 0.005]], mats.fountain, { cap: true });
    };
    bowl(0.4, tiers === 1 ? 0.17 : 0.2);
    if (tiers === 2) {
      y.turned([[0.05, 0.36], [0.036, 0.43], [0.046, 0.48], [0.028, 0.53], [0.03, 0.56]], wood, [0, 0, 0], { sides: 12, tint: CARVED });
      bowl(0.61, 0.115);
      y.turned(flowing([[0.02, 0.58], [0.034, 0.64], [0.012, 0.68], [0.024, 0.71], [0, 0.74]], 2), mats.gold, [0, 0, 0], { sides: 10, smooth: true, tint: BRASS });
    } else y.turned(flowing([[0.02, 0.38], [0.036, 0.43], [0.012, 0.47], [0.022, 0.5], [0, 0.53]], 2), mats.gold, [0, 0, 0], { sides: 10, smooth: true, tint: BRASS });
    y.course(circle(basin - 0.036, 32), [[0, poolY], [-0.001, poolY + 0.001]], mats.fountain, { cap: true });
  });

  // --- A quiet corner, a pergola, or the palm house ------------------------------------------------
  const bench = (x: number, z: number, yaw: number): void => {
    y.at([x, DECK, z], yaw, () => {
      for (const sx of [-1, 1]) {
        y.add(bar([[0.09, 0], [0.075, 0.12], [-0.06, 0.13], [-0.075, 0], [-0.06, 0.13], [-0.1, 0.3]], 0.018, 0.022, { bevel: 0.004 }), mats.ironDark, { pos: [sx * 0.19, 0, 0], rot: [0, -Math.PI / 2, 0], uv: "keep" });
        y.add(tube([[sx * 0.19, 0.13, 0.07], [sx * 0.19, 0.2, 0.075], [sx * 0.19, 0.215, 0.03], [sx * 0.19, 0.21, -0.075]], 0.009, 5), mats.ironDark, { uv: "keep" });
      }
      for (const z0 of [-0.045, 0, 0.045]) y.painted(0.46, 0.014, 0.038, p.accent, [0, 0.14, z0 + 0.01]);
      for (const k of [0, 1, 2]) y.painted(0.46, 0.036, 0.014, p.accent, [0, 0.18 + k * 0.047, -0.068 - k * 0.011], [-0.2, 0, 0]);
    });
  };
  const hives = (x: number, z: number): void => {
    y.at([x, DECK, z], -0.3, () => {
      y.painted(0.5, 0.022, 0.2, p.accent, [0, 0.13, 0]);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) y.painted(0.024, 0.13, 0.024, p.accent, [sx * 0.21, 0.065, sz * 0.07]);
      for (const sx of [-0.125, 0.125]) {
        const straw: V2[] = [];
        for (let i = 0; i < 8; i++) { const f = i / 8, r = 0.098 * Math.sqrt(Math.max(0.02, 1 - (f * 0.98) ** 2.6)), r2 = 0.098 * Math.sqrt(Math.max(0.015, 1 - ((f + 0.125) * 0.98) ** 2.6)); straw.push([r * 0.97, f * 0.2], [r * 1.05, (f + 0.06) * 0.2], [r2 * 0.99, (f + 0.12) * 0.2]); }
        y.turned([...straw, [0, 0.2]], mats.ropeHemp, [sx, 0.142, 0], { sides: 14, tint: [1.12, 1.05, 0.9] });
        y.add(sheetOf(archOutline(0.036, 0.034, 5)), mats.woodDark, { pos: [sx, 0.144, 0.103], tint: [0.4, 0.4, 0.4], uv: "keep" });
      }
    });
  };
  const obelisk = (x: number, z: number): void => {
    y.at([x, DECK, z], 0, () => {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) y.beam([sx * 0.1, 0, sz * 0.1], [sx * 0.012, 0.62, sz * 0.012], 0.018, 0.018, wood, p.accent);
      for (const h of [0.16, 0.32, 0.46]) { const w = 0.2 * (1 - h / 0.68); for (const s of [-1, 1]) { y.painted(w, 0.014, 0.012, p.accent, [0, h, s * w / 2]); y.painted(0.012, 0.014, w, p.accent, [s * w / 2, h, 0]); } }
      y.add(puff(0.026, 0.026, 0.026, 8, 6), mats.gold, { pos: [0, 0.64, 0], tint: BRASS, uv: "keep" });
      const twine: V3[] = Array.from({ length: 16 }, (_, i): V3 => { const f = i / 15, r = 0.12 * (1 - f * 0.85); return [Math.sin(f * 11) * r, 0.02 + f * 0.52, Math.cos(f * 11) * r]; });
      y.add(tube(twine, 0.034, 6), mats.foliageOak, { uv: "keep" });
      y.blossoms(18, (q, i) => { const c = twine[Math.min(15, Math.floor((i / 18) * 16))]!; return [c[0] * 1.25 + (q() - 0.5) * 0.04, c[1] + (q() - 0.5) * 0.04, c[2] * 1.25 + (q() - 0.5) * 0.04]; }, p.blossoms, 0.023);
    });
  };

  if (level === 1) {
    bench(-0.66, -0.62, 0.75);
    if (choice) hives(0.62, -0.62);
    else obelisk(0.6, -0.6);
  }

  if (level === 2) {
    // A colonnade from the boardwalk to the fountain, grown over with vines.
    const from = -rz + 0.2, to = -0.22, n = 3, h = 0.8, half = 0.5;
    y.at([0, DECK, 0], 0, () => {
      for (const sx of [-1, 1]) {
        for (let i = 0; i <= n; i++) {
          const z = from + ((to - from) * i) / n;
          y.block(0.13, 0.1, 0.13, stone, [sx * half, 0.05, z], { bevel: 0.012, tint: STONE });
          y.at([0, 0.1, 0], 0, () => y.column(sx * half, z, h - 0.1, 0.032, wood, [0.92, 0.9, 0.86]));
        }
        y.painted(0.05, 0.062, to - from + 0.3, WHITE, [sx * half, h + 0.03, (from + to) / 2]);
      }
      for (let i = 0; i <= 8; i++) {
        const z = from - 0.06 + ((to - from + 0.12) * i) / 8;
        y.painted(half * 2 + 0.34, 0.05, 0.032, WHITE, [0, h + 0.085, z]);
        for (const sx of [-1, 1]) y.painted(0.05, 0.026, 0.032, WHITE, [sx * (half + 0.185), h + 0.095, z]);
      }
      const roof: V3[][] = [];
      for (const x of [-0.5, -0.26, 0, 0.26, 0.5]) roof.push(Array.from({ length: 10 }, (_, i): V3 => [x + 0.05 * Math.sin(i * 1.9 + x * 9), h + 0.13 + 0.02 * Math.sin(i * 2.6 + x), from - 0.12 + ((to - from + 0.2) * i) / 9]));
      for (const v of roof) y.add(tube(v, (t) => 0.075 + 0.02 * Math.sin(t * 13 + v[0]![0] * 5), 7), v[0]![0] ? mats.foliageOak : mats.foliageOakSun, { uv: "keep" });
      // Hanging flower clusters.
      let k = 0;
      for (const v of roof) for (let i = 1; i < 10; i += 2) {
        const [vx, vy, vz] = v[i]!, long = 0.11 + 0.05 * Math.sin(k * 2.7), t = p.vine[k % 2]!;
        for (let q = 0; q < 6; q++) {
          const f = q / 5, r = 0.034 * (1 - f * 0.75);
          y.add(puff(r, r * 0.8, r, 6, 4, q), wood, { pos: [vx + 0.03 * Math.sin(k), vy - 0.06 - f * long, vz + 0.02 * Math.cos(k * 1.3)], tint: shade(t, 0.85 + 0.3 * f), uv: "keep" });
        }
        k++;
      }
      for (const sx of [-1, 1]) y.lamp([sx * 0.0, h - 0.24, from + 0.12 + (sx + 1) * 0.36], 0.72, undefined, true);
    });
    bench(-0.98, -0.62, Math.PI / 2 - 0.25);
    if (choice) hives(0.98, -0.6);
    else obelisk(0.98, -0.6);
  }

  if (level >= 3) palmHouse(y, level === 4, p, choice);

  // --- Flags -----------------------------------------------------------------------------------------
  const flags: { mesh: THREE.Object3D; yaw: number; phase: number }[] = [];
  if (level >= 3) {
    const cloth = new THREE.Group();
    cloth.name = "garden-flags";
    cloth.userData.animated = true;
    for (const sx of [-1, 1]) {
      const [x, z] = [sx * (cx - 0.02), 0.0];
      y.at([x, DECK + 0.26, z], 0, () => {
        y.turned([[0.024, 0], [0.018, 0.04], [0.0145, 0.5], [0.011, 1.02], [0.018, 1.03], [0.018, 1.045]], wood, [0, 0, 0], { sides: 8 });
        y.add(puff(0.024, 0.024, 0.024, 8, 6), mats.gold, { pos: [0, 1.066, 0], tint: BRASS, uv: "keep" });
      });
      const mesh = flag(0.36, 0.19, p.banner, mats);
      mesh.name = "garden-flag";
      mesh.position.set(x, DECK + 0.26 + 0.9, z);
      cloth.add(mesh);
      flags.push({ mesh, yaw: sx > 0 ? -0.2 : 0.2, phase: 0.7 + sx });
    }
    group.add(cloth);
  }

  y.build(group, "garden-static");

  // --- Moving water ------------------------------------------------------------------------------------
  const jets = new THREE.Group();
  jets.name = "garden-fountain-jets";
  jets.userData.animated = true;
  jets.position.set(0, DECK, fz);
  group.add(jets);
  /** Thin threads of water that break into drops. */
  const spray = (name: string, count: number, from: V3, reach: number, rise: number, drop: number, r: number, offset = 0): THREE.Mesh => {
    const w = new Yard(mats, 3);
    for (let i = 0; i < count; i++) {
      const a = ((i + offset) / count) * TURN, [dx, dz] = [Math.sin(a), Math.cos(a)];
      const path = Array.from({ length: 13 }, (_, k): V3 => { const t = k / 12; return [dx * (from[0] + reach * t), 4 * rise * t * (1 - t) - (from[1] - drop) * t * t, dz * (from[0] + reach * t)]; });
      w.add(tube(path, (t) => r * (0.7 + 0.5 * t) * (0.8 + 0.35 * Math.sin(t * 40 + i * 2)), 4), mats.fountain, { uv: "keep" });
    }
    const mesh = w.build(jets, name)[0]!;
    mesh.position.y = from[1];
    return mesh;
  };
  const top = tiers === 1 ? 0.52 : 0.73;
  const crown = spray("garden-jets-plume", 8, [0.006, top, 0], tiers === 1 ? 0.13 : 0.085, 0.1, tiers === 1 ? 0.41 : 0.62, 0.0052);
  const arcs = spray("garden-jets-outer", 12, [tiers === 1 ? 0.165 : 0.195, 0.415, 0], 0.075, 0.012, poolY, 0.0068);
  const ring = spray("garden-jets-ring", 10, [basin - 0.05, poolY + 0.01, 0], -(basin - 0.19), 0.2, poolY, 0.0058, 0.5);
  /** Where the water lands. */
  const foam = new Yard(mats, 5);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * TURN, r = (tiers === 1 ? 0.165 : 0.195) + 0.075; foam.add(puff(0.018, 0.007, 0.018, 7, 4), mats.fountain, { pos: [Math.sin(a) * r, poolY + 0.002, Math.cos(a) * r], uv: "keep" }); }
  const splash = foam.build(jets, "garden-jets-foam")[0]!;

  // --- Finial and water lilies -----------------------------------------------------------------------------
  let finial: THREE.Group | null = null, lilies: THREE.Group | null = null;
  if (level >= 3) {
    finial = new THREE.Group();
    finial.name = "garden-cupola-finial";
    finial.userData.animated = true;
    finial.position.set(0, PALM_TOP, PALM_Z);
    const f = new Yard(mats, 9);
    if (choice) {
      // An armillary sphere for the astronomers among the gardeners.
      f.turned([[0.012, 0], [0.012, 0.05], [0.02, 0.06], [0.006, 0.07], [0.006, 0.23], [0, 0.26]], mats.gold, [0, 0, 0], { sides: 8, tint: BRASS });
      for (const [r, a, b] of [[0.088, 0, 0], [0.084, 0, Math.PI / 2], [0.08, 1.15, 0.2]] as const) f.ring(r, 0.0052, mats.gold, [0, 0.145, 0], [a, b, 0], BRASS, 22, 5);
      f.add(puff(0.027, 0.027, 0.027, 9, 7), wood, { pos: [0, 0.145, 0], tint: paint(0x3b74b8), uv: "keep" });
    } else {
      // A gilded rose.
      f.turned([[0.012, 0], [0.01, 0.06], [0.022, 0.085], [0, 0.1]], mats.gold, [0, 0, 0], { sides: 8, tint: BRASS });
      for (const [n, r, lift, tilt] of [[5, 0.062, 0.1, 0.9], [5, 0.042, 0.118, 0.5], [3, 0.02, 0.135, 0.2]] as const) for (let i = 0; i < n; i++) {
        const a = ((i + (n === 5 && r < 0.05 ? 0.5 : 0)) / n) * TURN;
        f.at([Math.sin(a) * r * 0.55, lift, Math.cos(a) * r * 0.55], [0, a, 0], () => f.add(puff(r * 0.72, 0.01, r * 0.6, 8, 5), mats.gold, { rot: [-1.1 + tilt, 0, 0], tint: [0.95, 0.72, 0.5], uv: "keep" }));
      }
      f.add(puff(0.017, 0.02, 0.017, 7, 5), mats.gold, { pos: [0, 0.145, 0], uv: "keep" });
    }
    f.build(finial, "garden-finial");
    group.add(finial);
  }
  if (level === 4) {
    lilies = new THREE.Group();
    lilies.name = "garden-lotus-floats";
    lilies.userData.animated = true;
    const w = new Yard(mats, 11);
    const pad = (x: number, z: number, r: number, turn: number): void => {
      const rim: V2[] = [[0, 0], ...Array.from({ length: 13 }, (_, i): V2 => { const a = 0.22 + (i / 12) * (TURN - 0.44); return [Math.cos(a) * r, Math.sin(a) * r]; })];
      w.add(sheetOf(rim), wood, { pos: [x, 0.018, z], rot: [-Math.PI / 2, 0, turn], tint: paint(0x5c9447), uv: "keep" });
    };
    for (const sx of [-1, 1]) {
      const [lx, lz] = [sx * 1.5, 1.5];
      pad(lx, lz, 0.13, 1); pad(lx - sx * 0.2, lz + 0.09, 0.085, 2.4); pad(lx + sx * 0.12, lz - 0.2, 0.095, 4);
      for (const [n, r, tilt, light] of [[9, 0.078, -0.35, 0.92], [7, 0.056, -0.85, 1.05]] as const) for (let i = 0; i < n; i++) {
        const a = (i / n) * TURN + tilt;
        w.at([lx + Math.sin(a) * 0.02, 0.032, lz + Math.cos(a) * 0.02], a, () => w.add(puff(0.02, 0.007, r * 0.52, 7, 5), wood, { pos: [0, 0.006 - Math.sin(tilt) * r * 0.45, Math.cos(tilt) * r * 0.5], rot: [tilt, 0, 0], tint: shade(p.blossoms[choice ? 2 : 1]!, light), uv: "keep" }));
      }
      w.add(puff(0.024, 0.03, 0.024, 9, 6), mats.windowGlow, { pos: [lx, 0.062, lz], uv: "lit" });
    }
    w.build(lilies, "garden-lotus");
    group.add(lilies);
  }

  settle(group);

  const phase = choice * 1.15;
  const animate = (time: number): void => {
    const t = Number.isFinite(time) ? time : 0;
    crown.scale.y = 1 + 0.09 * Math.sin(t * 3.4 + phase) + 0.04 * Math.sin(t * 7.1);
    ring.scale.y = 0.95 + 0.12 * Math.sin(t * 1.3 + phase);
    arcs.rotation.y = 0.02 * Math.sin(t * 5.2);
    splash.scale.set(1, 1 + 0.5 * Math.sin(t * 9), 1);
    for (const f of flags) f.mesh.rotation.y = f.yaw + 0.22 * Math.sin(t * 2.1 + f.phase) + 0.07 * Math.sin(t * 5.3 + f.phase);
    if (finial) finial.rotation.y = t * 0.5 + phase;
    if (lilies) lilies.position.y = 0.014 * Math.sin(t * 1.6 + phase);
  };
  animate(0);
  return { group, animate };
}

// ---------------------------------------------------------------------------------------------
// The palm house
// ---------------------------------------------------------------------------------------------

const PALM_Z = -0.52, PALM_R = 0.62, FLOOR = DECK + 0.05, SPRING = 0.86, DOME = 0.78, LANTERN = 0.3;
const PALM_TOP = DECK + SPRING + DOME + LANTERN + 0.02;

function palmHouse(y: Yard, wings: boolean, p: Planting, choice: 0 | 1): void {
  const { mats } = y;
  const { stoneMasonry: stone, pennantCream: iron, glass, copperPatina } = mats;
  const n = 12, step = TURN / n;
  const copper: Tint = choice ? [0.86, 0.98, 1.12] : [1.05, 1.02, 0.95];
  // The dome swells a little on one house and rises to a point on the other.
  const dome = (f: number): V2 => {
    const a = f * Math.PI * 0.5, r = choice ? Math.cos(a) ** 0.82 * (1 - 0.1 * Math.sin(f * Math.PI) * f) : Math.cos(a) ** 0.92;
    return [0.115 + (PALM_R - 0.115) * r, DOME * Math.sin(a) ** (choice ? 1.08 : 0.94)];
  };
  y.at([0, 0, PALM_Z], 0, () => {
    // Plinth with a tiled floor.
    y.course(circle(PALM_R + 0.13, 40), [[0, DECK - 0.01], [0, DECK + 0.036], [-0.012, FLOOR]], stone, { cap: true, tint: STONE });
    y.course(circle(PALM_R - 0.05, 32), [[0, FLOOR], [-0.004, FLOOR + 0.006]], mats.cobble, { cap: true, tile: 2.4, tint: [1.15, 1, 0.85] });
    const at = (a: number, r: number, h: number): V3 => [Math.sin(a) * r, DECK + h, Math.cos(a) * r];
    for (let i = 0; i < n; i++) {
      const mid = i * step, open = i === 0 || i === n / 2 || (wings && (i === n / 4 || i === (3 * n) / 4));
      const half = PALM_R * Math.sin(step / 2), depth = PALM_R * Math.cos(step / 2);
      y.at([0, DECK, 0], mid, () => y.at([0, 0, depth], 0, () => {
        const w = half * 2 - 0.03;
        if (!open) {
          y.block(half * 2 + 0.01, 0.17, 0.06, stone, [0, 0.13, 0], { bevel: 0.01, tint: STONE });
          y.block(half * 2 + 0.025, 0.026, 0.085, stone, [0, 0.225, 0], { bevel: 0.01 });
        }
        const foot = open ? 0.05 : 0.235, head = SPRING - 0.05;
        // Slim bars with a round head in every bay.
        const r = w / 2;
        y.add(bar([[r, foot], ...arc(r, 9).map(([a, b]): V2 => [a, b + head - r]), [-r, foot]], 0.02, 0.026, { bevel: 0.005 }), iron, { uv: "keep" });
        if (!open) {
          y.add(sheetOf([[-r, foot], [r, foot], [r, head], [-r, head]]), glass, { uv: "keep" });
          y.painted(0.012, head - foot, 0.016, WHITE, [0, (foot + head) / 2, 0]);
          for (const h of [0.42, 0.6]) y.painted(w, 0.012, 0.016, WHITE, [0, h, 0]);
        } else {
          y.painted(w, 0.02, 0.022, WHITE, [0, head - r, 0]);
          y.add(sheetOf(arc(r, 8).map(([a, b]): V2 => [a, b + head - r])), glass, { uv: "keep" });
          for (const a of [0.33, 0.67]) y.beam([0, head - r, 0], [Math.cos(a * Math.PI) * r, head - r + Math.sin(a * Math.PI) * r, 0], 0.012, 0.014, iron);
          // Both leaves stand open.
          if (i % (n / 2) === 0) for (const sx of [-1, 1]) y.at([sx * r, 0, 0.012], sx * -1.9, () => {
            const lw = w / 2 - 0.012, lh = head - r - 0.07;
            y.at([-sx * lw / 2, 0.055, 0], 0, () => {
              y.add(bar([[-lw / 2, 0], [lw / 2, 0], [lw / 2, lh], [-lw / 2, lh]], 0.02, 0.016, { closed: true, bevel: 0.003 }), iron, { uv: "keep", tint: p.accent });
              y.painted(lw, 0.14, 0.012, p.accent, [0, 0.07, 0]);
              y.painted(lw, 0.012, 0.012, p.accent, [0, lh * 0.62, 0]);
              y.add(sheetOf([[-lw / 2, 0.14], [lw / 2, 0.14], [lw / 2, lh], [-lw / 2, lh]]), glass, { uv: "keep" });
            });
          });
        }
      }));
      // A slender column at every corner, and the rib that carries on from it.
      const a = (i + 0.5) * step;
      const c = at(a, PALM_R, 0);
      y.at([c[0], DECK + 0.05, c[2]], a, () => y.turned([[0.032, 0], [0.032, 0.03], [0.02, 0.05], [0.017, 0.4], [0.017, SPRING - 0.17], [0.024, SPRING - 0.15], [0.017, SPRING - 0.13], [0.032, SPRING - 0.08], [0.032, SPRING - 0.05]], iron, [0, 0, 0], { sides: 8 }));
      const rib = Array.from({ length: 11 }, (_, k): V3 => { const [r, h] = dome(k / 10); return at(a, r + 0.006, SPRING + 0.03 + h); });
      y.add(tube(rib, 0.0125, 5), iron, { uv: "keep" });
      const thin = Array.from({ length: 7 }, (_, k): V3 => { const [r, h] = dome((k / 6) * 0.74); return at(i * step, r + 0.002, SPRING + 0.03 + h); });
      y.add(tube(thin, 0.006, 4), iron, { uv: "keep" });
    }
    // Copper gutter with small crests.
    y.course(circle(PALM_R, 48), [[-0.03, DECK + SPRING - 0.045], [0.03, DECK + SPRING - 0.045], [0.034, DECK + SPRING - 0.02], [0.05, DECK + SPRING - 0.005], [0.056, DECK + SPRING + 0.018], [0.044, DECK + SPRING + 0.034], [-0.01, DECK + SPRING + 0.04]], copperPatina, { tint: copper });
    for (let i = 0; i < n; i++) y.turned(flowing([[0.012, 0], [0.02, 0.02], [0.007, 0.045], [0.012, 0.06], [0, 0.085]], 2), mats.gold, at((i + 0.5) * step, PALM_R + 0.03, SPRING + 0.034), { sides: 7, smooth: true, tint: BRASS });
    const shell = Array.from({ length: 11 }, (_, k): V2 => { const [r, h] = dome(k / 10); return [r, DECK + SPRING + 0.03 + h]; });
    y.add(turned(shell, 24, true), glass, { uv: "keep" });
    for (const f of [0.22, 0.45, 0.68]) { const [r, h] = dome(f); y.add(turned([[r - 0.004, h - 0.007], [r + 0.009, h - 0.006], [r + 0.007, h + 0.007], [r - 0.006, h + 0.008]], 36), iron, { pos: [0, DECK + SPRING + 0.03, 0], uv: "keep" }); }
    // The lantern on top.
    const base = DECK + SPRING + DOME + 0.02;
    y.turned([[0.13, -0.02], [0.135, 0.012], [0.12, 0.024], [0.1, 0.028], [0.1, 0.05]], copperPatina, [0, base, 0], { sides: 24, tint: copper });
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TURN; y.turned([[0.009, 0], [0.009, 0.12]], iron, [Math.sin(a) * 0.09, base + 0.045, Math.cos(a) * 0.09], { sides: 6 }); }
    y.add(turned([[0.084, 0.05], [0.084, 0.165]], 16), mats.windowGlow, { pos: [0, base, 0], uv: "lit", tint: [0.5, 0.75, 1] });
    y.turned([[0.1, 0.16], [0.118, 0.165], [0.118, 0.178], ...flowing([[0.1, 0.188], [0.082, 0.22], [0.045, 0.25], [0.02, 0.275], [0.014, 0.3]], 2)], copperPatina, [0, base, 0], { sides: 20, tint: copper });

    // Palms, ferns and a round bed in the middle.
    y.course(circle(0.2, 22), [[0.02, FLOOR], [0.02, FLOOR + 0.06], [0.008, FLOOR + 0.072], [-0.02, FLOOR + 0.072], [-0.024, FLOOR + 0.05]], stone, { tint: STONE });
    y.course(circle(0.18, 16), [[0, FLOOR + 0.05], [-0.001, FLOOR + 0.052]], mats.roadDirt, { cap: true, tint: [0.45, 0.38, 0.32] });
    y.palm([0, FLOOR + 0.05, 0], 0.82, 0.36, 11);
    y.palm([0.1, FLOOR + 0.05, -0.07], 0.5, 0.25, 9);
    y.palm([-0.08, FLOOR + 0.05, 0.07], 0.32, 0.2, 8);
    y.blossoms(16, (q, i) => { const a = i * 0.39; return [Math.sin(a) * 0.155, FLOOR + 0.075 + q() * 0.02, Math.cos(a) * 0.155]; }, p.blossoms, 0.02);
    for (let i = 0; i < n; i++) {
      if (i === 0 || i === n / 2 || (wings && i % (n / 4) === 0)) continue;
      const a = i * step, r = PALM_R - 0.13;
      y.turned([[0.04, 0], [0.052, 0.07], [0.058, 0.074], [0.058, 0.085], [0.046, 0.085]], mats.roofTerracotta, [Math.sin(a) * r, FLOOR, Math.cos(a) * r], { sides: 12, uv: "keep", tile: 0.2, tint: [0.95, 0.85, 0.78] });
      if (i % 2) y.palm([Math.sin(a) * r, FLOOR + 0.07, Math.cos(a) * r], 0.1, 0.13, 8);
      else y.bush([Math.sin(a) * r, FLOOR + 0.14, Math.cos(a) * r], 0.075, mats.foliageOakSun);
    }
    y.lamp([0, DECK + SPRING + 0.28, 0], 0.9, undefined, true);
    // Two steps at the doors.
    for (const s of [1, -1]) y.block(0.44, 0.05, 0.2, stone, [0, DECK + 0.0, s * (PALM_R + 0.12)], { bevel: 0.014, tint: STONE });

    if (wings) for (const s of [-1, 1]) y.at([s * (PALM_R - 0.03), DECK, 0], s > 0 ? Math.PI / 2 : -Math.PI / 2, () => wing(y, p, copper));
  });
}

/** A barrel-vaulted glass gallery that runs along +z from the drum. */
function wing(y: Yard, p: Planting, copper: Tint): void {
  const { mats } = y;
  const { stoneMasonry: stone, pennantCream: iron, glass } = mats;
  const long = 0.86, half = 0.31, wall = 0.17, spring = 0.44, bays = 4;
  const vault = arc(half, 12).map(([a, b]): V2 => [a, b * 0.92 + spring]);
  const frame: V2[] = [[half, wall], ...vault, [-half, wall]];
  y.block(half * 2 + 0.16, 0.05, long + 0.08, stone, [0, 0.02, long / 2 + 0.02], { bevel: 0.012, tint: STONE });
  y.block(half * 2 - 0.02, 0.012, long - 0.02, mats.cobble, [0, 0.047, long / 2], { tile: 2.4, tint: [1.15, 1, 0.85] });
  for (const s of [-1, 1]) {
    y.block(0.055, 0.14, long, stone, [s * half, 0.1, long / 2], { bevel: 0.01, tint: STONE });
    y.block(0.08, 0.024, long + 0.03, stone, [s * half, wall + 0.006, long / 2], { bevel: 0.009 });
    y.painted(0.024, 0.026, long, WHITE, [s * half, spring, long / 2]);
    y.add(sheetOf([[0, wall], [long, wall], [long, spring], [0, spring]]), glass, { pos: [s * half, 0, 0], rot: [0, -Math.PI / 2, 0], uv: "keep" });
  }
  y.block(half * 2, 0.14, 0.055, stone, [0, 0.1, long], { bevel: 0.01, tint: STONE });
  y.block(half * 2 + 0.05, 0.024, 0.08, stone, [0, wall + 0.006, long], { bevel: 0.009 });
  for (let i = 0; i <= bays * 2; i++) {
    const main = i % 2 === 0;
    y.add(bar(frame, main ? 0.024 : 0.011, main ? 0.028 : 0.014, { bevel: 0.005 }), iron, { pos: [0, 0, (i / (bays * 2)) * long], uv: "keep" });
  }
  for (const f of [0.17, 0.33, 0.67, 0.83]) { const a = f * Math.PI; y.painted(0.011, 0.011, long, WHITE, [Math.cos(a) * (half + 0.003), Math.sin(a) * half * 0.92 + spring, long / 2]); }
  y.at([0, 0, 0], -Math.PI / 2, () => y.add(draped(vault.map(([a, b]): V2 => [a, b]), 0, long), glass, { uv: "keep" }));
  // Gable with a fan of bars.
  y.at([0, 0, long], 0, () => {
    y.add(sheetOf(frame), glass, { uv: "keep" });
    y.painted(half * 2, 0.02, 0.022, WHITE, [0, spring, 0]);
    for (const x of [-half / 3, half / 3]) y.painted(0.013, spring - wall, 0.018, WHITE, [x, (wall + spring) / 2, 0]);
    y.add(bar(arc(half * 0.4, 8), 0.013, 0.018), iron, { pos: [0, spring, 0], uv: "keep" });
    for (const f of [0.25, 0.5, 0.75]) { const a = f * Math.PI; y.beam([Math.cos(a) * half * 0.4, spring + Math.sin(a) * half * 0.4, 0], [Math.cos(a) * half, spring + Math.sin(a) * half * 0.92, 0], 0.013, 0.016, iron); }
  });
  // Copper ridge with a crest.
  y.block(0.06, 0.022, long + 0.03, mats.copperPatina, [0, spring + half * 0.92 + 0.016, long / 2], { tint: copper });
  for (let i = 0; i <= 8; i++) y.turned([[0.007, 0], [0.012, 0.014], [0.004, 0.03], [0, 0.044]], mats.gold, [0, spring + half * 0.92 + 0.026, (i / 8) * long], { sides: 6, tint: BRASS });
  y.lamp([0, spring + half * 0.92 - 0.27, long * 0.5], 0.7, undefined, true);
  // Citrus trees in white tubs.
  for (const [x, z, i] of [[-0.15, 0.2, 0], [0.15, 0.42, 1], [-0.15, 0.64, 2]] as const) {
    y.at([x, 0.052, z], 0, () => {
      y.painted(0.1, 0.09, 0.1, WHITE, [0, 0.045, 0]);
      for (const h of [0.012, 0.08]) y.painted(0.112, 0.014, 0.112, p.accent, [0, h, 0]);
      y.turned([[0.011, 0], [0.009, 0.14]], mats.bark, [0, 0.08, 0], { sides: 6, tint: [1.4, 1.3, 1.2] });
      y.bush([0, 0.285, 0], 0.09, i % 2 ? mats.foliageOakSun : mats.foliageOak);
      y.blossoms(9, (q, k) => { const a = k * 2.4 + q(), b = 0.7 + 1.2 * q(); return [Math.sin(a) * Math.sin(b) * 0.092, 0.285 + Math.cos(b) * 0.085, Math.cos(a) * Math.sin(b) * 0.092]; }, [paint(0xf08a24), paint(0xf5b13a)], 0.017);
    });
  }
}
