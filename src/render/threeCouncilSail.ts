import * as THREE from "#island-scene";
import {
  arc, bar, bell, bellcast, boat, BRASS, canvas, CARVED, circle, DRIFTWOOD, flag, flowing, paint, plan, polygon, puff, rect, roundRect, settle, shade, sheetOf, tube, Yard,
  type Tint, type V2, type V3,
} from "./threeLandmarkKit.ts";
import type { AnimatedModel } from "./threeModels.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

/**
 * The sailors' club. A boarded house on a stone quay looks over a jetty with a gaff cutter.
 * It gains a slipway, then a signal tower with semaphore arms, and at last a lantern on the roof.
 */

const DECK = 0.24;
const TURN = Math.PI * 2;
const WHITE = paint(0xf6f1e4);
const RED = paint(0xc0342b), YELLOW = paint(0xeab53a), BLUE = paint(0x2b5f9e), GREEN = paint(0x2f6b55), INK = paint(0x23303f);

interface Club { boards: Tint; trim: Tint; door: Tint; roof: THREE.Material; roofTint: Tint; stripes: THREE.Material; band: Tint; hull: Tint; hullBand: Tint; canvas: Tint; canvasBand: Tint; pennant: readonly Tint[] }
/** Blue and white with a compass, or red boards and tanned sails with an old anchor. */
const club = (m: PaintedMaterialBank, choice: 0 | 1): Club => choice
  ? { boards: paint(0xa8402f), trim: WHITE, door: GREEN, roof: m.roofShingle, roofTint: [0.78, 0.76, 0.76], stripes: m.stripeRed, band: [0.24, 0.46, 0.4], hull: GREEN, hullBand: paint(0xf2e6cc), canvas: paint(0xb9653c), canvasBand: paint(0xf2e2bd), pennant: [GREEN, paint(0xf4e6c8), GREEN] }
  : { boards: paint(0xf3efe3), trim: paint(0x2f69a3), door: paint(0x2f69a3), roof: m.roofSlate, roofTint: [1, 1, 1], stripes: m.stripeBlue, band: [0.2, 0.42, 0.68], hull: paint(0x285d93), hullBand: paint(0xf2e6cc), canvas: paint(0xf6efdc), canvasBand: paint(0x2f69a3), pennant: [BLUE, paint(0xf4e6c8), BLUE] };

export function buildSailLandmark(mats: PaintedMaterialBank, level: 1 | 2 | 3 | 4, choice: 0 | 1): AnimatedModel {
  const group = new THREE.Group();
  group.name = `council-sail-l${level}-c${choice}`;
  const y = new Yard(mats, 240 + level * 5 + choice);
  const c = club(mats, choice);
  const { woodDark, woodPlank, pennantCream: cream } = mats;
  const west = [-1.32, -1.48, -1.6, -1.6][level - 1]!, east = [1.02, 1.32, 1.5, 1.5][level - 1]!;
  const north = [-1.24, -1.4, -1.52, -1.52][level - 1]!, south = [1.06, 1.32, 1.48, 1.48][level - 1]!;
  const edge = -0.2, pier = -0.24;

  // --- Quay and jetty -----------------------------------------------------------------------------
  const cx = (west + east) / 2, cz = (north + edge) / 2;
  const quay = roundRect((east - west) / 2 - 0.05, (edge - north) / 2 - 0.05, 0.16, 4);
  y.at([cx, 0, cz], 0, () => {
    y.quay(quay, DECK);
    y.course(quay, [[-0.1, DECK - 0.03], [-0.101, DECK - 0.01]], mats.cobble, { cap: true, tile: 2, tint: [1.04, 1, 0.92] });
  });
  const mid = pier - 0.02;
  y.planks([[west, edge + 0.04], [mid, edge + 0.04], [mid, south], [west, south]], DECK, { along: "x" });
  const rows = level === 1 ? 3 : 4;
  for (let i = 0; i < rows; i++) for (const x of [west + 0.07, (west + mid) / 2, mid - 0.06]) if (i === rows - 1 || x !== (west + mid) / 2) y.pile(x, edge + 0.2 + ((south - edge - 0.26) * i) / (rows - 1), DECK - 0.09, 0.062);
  // Rope rail on the weather side.
  const posts: V2[] = [];
  const n = level === 1 ? 3 : 4;
  for (let i = 0; i < n; i++) posts.push([west + 0.05, edge + 0.1 + ((south - edge - 0.16) * i) / (n - 1)]);
  posts.forEach(([x, z], i) => {
    y.pile(x, z, DECK + 0.31, 0.043, DECK - 0.3);
    y.ring(0.045, 0.011, mats.ropeHemp, [x, DECK + 0.25, z], [Math.PI / 2, 0, 0], undefined, 10, 5);
    if (i) y.rope([x, DECK + 0.25, posts[i - 1]![1]], [x, DECK + 0.25, z], 0.06, 0.011, 7);
  });
  // Steps to the water, beside the landing of the boardwalk.
  for (let i = 0; i < 3; i++) y.block(0.3, 0.03, 0.11, woodPlank, [west + 0.24, DECK - 0.075 - i * 0.075, south + 0.055 + i * 0.085], { bevel: 0.007 });
  for (const s of [-1, 1]) y.beam([west + 0.24 + s * 0.14, DECK - 0.03, south + 0.01], [west + 0.24 + s * 0.14, -0.1, south + 0.32], 0.035, 0.05, woodDark, DRIFTWOOD);
  const moor: readonly number[] = level === 1 ? [0.0, 0.62] : [0.02, 0.86];
  for (const z of moor) y.bollard(mid - 0.09, DECK, z);
  y.coil(mid - 0.26, DECK + 0.006, moor[1]!, 0.085);
  y.lantern(west + 0.19, DECK, south - 0.14, 0.66);
  y.lantern(mid - 0.1, DECK, edge + 0.42, 0.66);

  // --- Club house ------------------------------------------------------------------------------------
  const W = [0.94, 1.18, 1.34, 1.34][level - 1]!, D = [0.62, 0.7, 0.8, 0.8][level - 1]!, H = [0.54, 0.58, 0.64, 0.64][level - 1]!, rise = [0.4, 0.46, 0.52, 0.52][level - 1]!;
  const hx = east - 0.1 - W / 2, hz = edge - 0.3 - D / 2;
  y.at([hx, DECK, hz], 0, () => house(y, c, W, D, H, rise, level, choice));

  // Slipway with a dinghy on its cradle.
  if (level >= 2) {
    const sx = hx + W * 0.26, low = -0.16, long = 0.62;
    y.at([sx, 0, edge - 0.02], 0, () => {
      const tilt = Math.atan2(DECK - low, long);
      for (const s of [-1, 1]) {
        y.beam([s * 0.17, DECK + 0.005, 0], [s * 0.17, low, long], 0.05, 0.05, woodDark, DRIFTWOOD);
        y.beam([s * 0.1, DECK + 0.045, -0.1], [s * 0.1, low + 0.045, long], 0.018, 0.022, cream, [0.13, 0.13, 0.14]);
        y.pile(s * 0.17, 0.3, 0.02, 0.045);
      }
      for (let i = 0; i < 9; i++) { const f = (i + 0.5) / 9; y.block(0.4, 0.024, 0.055, woodPlank, [0, DECK + 0.024 - (DECK - low) * f, long * f], { rot: [tilt, 0, 0] }); }
      y.at([0, 0.262, 0.03], [0.32, 0, 0], () => y.at([0, 0, 0], -Math.PI / 2, () => {
        for (const x of [-0.13, 0.14]) y.block(0.03, 0.05, 0.24, woodDark, [x, -0.115, 0], { tint: DRIFTWOOD });
        const h = boat(y, { length: 0.62, beam: 0.27, depth: 0.16, paint: paint(0xf2e6cc), band: c.door, transom: true });
        for (const x of [-0.14, 0.06]) y.block(0.06, 0.012, 0.22, woodPlank, [x, h.deck + 0.05, 0]);
        for (const s of [-1, 1]) y.add(tube([[-0.24, 0.075, s * 0.05], [0.2, 0.085, s * 0.03]], 0.006, 5), woodPlank, { uv: "keep" });
      }));
    });
  }

  // --- Flagstaff ----------------------------------------------------------------------------------------
  const staff: V3 = [west + 0.42, DECK, level === 1 ? 0.42 : 0.5], tall = [1.5, 1.75, 1.95, 1.95][level - 1]!;
  y.at(staff, 0, () => {
    y.course(circle(0.11, 14), [[0.02, 0], [0.02, 0.03], [0, 0.045], [-0.04, 0.05]], cream, { cap: true, tint: CARVED });
    y.turned([[0.03, 0.04], [0.026, 0.4], [0.021, tall * 0.6], [0.013, tall]], cream, [0, 0, 0], { sides: 9, tint: WHITE });
    y.turned([[0.031, 0.06], [0.034, 0.07], [0.034, 0.1], [0.03, 0.11]], mats.gold, [0, 0, 0], { sides: 9, tint: BRASS });
    y.add(puff(0.028, 0.028, 0.028, 9, 7), mats.gold, { pos: [0, tall + 0.022, 0], tint: BRASS, uv: "keep" });
    const yard = tall * 0.68;
    y.add(tube([[-0.34, yard, 0], [0, yard + 0.012, 0], [0.34, yard, 0]], (t) => 0.013 - 0.007 * Math.abs(t - 0.5) * 2, 6), cream, { tint: WHITE, uv: "keep" });
    for (const s of [-1, 1]) {
      y.add(tube([[s * 0.32, yard, 0], [s * 0.012, tall * 0.9, 0]], 0.0045, 4), mats.ropeHemp, { uv: "keep" });
      y.add(tube([[0.02, tall * 0.8, s * 0.01], [0.03, 0.02, s * 0.3]], 0.0045, 4), mats.ropeHemp, { uv: "keep" });
    }
    y.add(tube([[-0.02, tall * 0.8, 0], [-0.3, 0.02, -0.12]], 0.0045, 4), mats.ropeHemp, { uv: "keep" });
    signals(y, [0.32, yard - 0.02, 0], [0.12, 0.16, 0.03], level === 1 ? 3 : 5);
    if (level >= 3) signals(y, [-0.32, yard - 0.02, 0], [-0.1, 0.16, 0.03], 5, 3);
  });

  // --- Compass or anchor --------------------------------------------------------------------------------------
  const px = (west + mid) / 2 + 0.05, pz = level === 1 ? 0.62 : 0.84;
  if (choice === 0) {
    // A compass rose painted on the boards around a brass binnacle.
    y.at([px, DECK + 0.009, pz], [-Math.PI / 2, 0, 0], () => {
      const r = level === 1 ? 0.24 : 0.3;
      y.add(sheetOf(arc(r, 32, 0, TURN).slice(0, -1)), cream, { tint: [0.86, 0.82, 0.74], uv: "keep" });
      y.add(bar(arc(r * 0.97, 36, 0, TURN).slice(0, -1), 0.018, 0.004, { closed: true }), cream, { pos: [0, 0, 0.002], tint: BLUE, uv: "keep" });
      for (const [k, len, w] of [[1, 0.62, 0.1], [0, 0.93, 0.15]] as const) for (let i = 0; i < 4; i++) y.at([0, 0, 0.002 + (1 - k) * 0.002], [0, 0, (i / 4 + k / 8) * TURN], () => {
        y.add(sheetOf([[0, 0], [w * r * 0.9, w * r * 0.9], [0, r * len]]), cream, { tint: k ? paint(0x6d97bd) : BLUE, uv: "keep" });
        y.add(sheetOf([[0, 0], [-w * r * 0.9, w * r * 0.9], [0, r * len]]), cream, { tint: k ? paint(0xdfe6e8) : i ? paint(0xf4ecd8) : RED, uv: "keep" });
      });
    });
    y.at([px, DECK + 0.01, pz], 0, () => {
      y.turned([[0.075, 0], [0.075, 0.02], [0.05, 0.04], [0.04, 0.09], [0.036, 0.22], [0.05, 0.25], [0.075, 0.28], [0.08, 0.31]], woodDark, [0, 0, 0], { sides: 10, tint: [1.9, 1.5, 1.2] });
      y.turned([[0.084, 0.3], [0.088, 0.31], [0.088, 0.335], [0.074, 0.34]], mats.gold, [0, 0, 0], { sides: 18, tint: BRASS });
      y.course(circle(0.075, 18), [[0, 0.33], [-0.001, 0.332]], cream, { cap: true, tint: WHITE });
      y.at([0, 0.336, 0], [-Math.PI / 2, 0, 0.5], () => { for (const s of [0, Math.PI]) y.add(sheetOf([[-0.012, 0], [0.012, 0], [0, 0.058]]), cream, { rot: [0, 0, s], tint: s ? INK : RED, uv: "keep" }); });
      for (const s of [-1, 1]) y.add(puff(0.028, 0.028, 0.028, 10, 7), cream, { pos: [s * 0.115, 0.29, 0], tint: s > 0 ? RED : GREEN, uv: "keep" });
      for (const s of [-1, 1]) y.block(0.05, 0.012, 0.02, mats.gold, [s * 0.085, 0.29, 0], { tint: BRASS });
    });
  } else {
    y.at([px + 0.02, DECK, pz + 0.05], -0.5, () => {
      y.course(roundRect(0.23, 0.12, 0.04, 3), [[0.03, 0], [0.03, 0.04], [0.015, 0.055], [-0.02, 0.06]], cream, { cap: true, tint: CARVED });
      y.at([0, 0.075, 0], [-0.16, 0, 0], () => anchor(y, 0.52));
      y.coil(0.17, 0.066, 0.05, 0.06);
    });
    // The bell of the club's first ship.
    y.at([west + 0.3, DECK, level === 1 ? 0.02 : 0.02], Math.PI / 2, () => {
      for (const s of [-1, 1]) { y.painted(0.04, 0.5, 0.04, WHITE, [s * 0.14, 0.25, 0]); y.painted(0.05, 0.03, 0.22, WHITE, [s * 0.14, 0.015, 0]); }
      y.painted(0.36, 0.045, 0.05, WHITE, [0, 0.5, 0]);
      y.at([0, 0.53, 0], 0, () => y.gable(0.32, 0.12, 0.06, c.roof, { eave: 0.035, verge: 0.03, board: c.door, tint: c.roofTint, flare: 0 }));
    });
  }

  // --- Harbour things -------------------------------------------------------------------------------------------
  const bx = west + 0.2;
  y.at([bx + 0.02, DECK, edge + (level === 1 ? 0.62 : 0.5)], Math.PI / 2, () => {
    // Bench with a white back.
    for (const s of [-1, 1]) { y.painted(0.03, 0.14, 0.15, c.door, [s * 0.2, 0.07, 0]); y.painted(0.03, 0.2, 0.026, c.door, [s * 0.2, 0.22, -0.07], [-0.15, 0, 0]); }
    for (const z of [-0.045, 0, 0.045]) y.painted(0.48, 0.014, 0.038, WHITE, [0, 0.147, z + 0.01]);
    for (const h of [0.21, 0.265]) y.painted(0.48, 0.036, 0.014, WHITE, [0, h, -0.062 - (h - 0.21) * 0.15], [-0.15, 0, 0]);
  });
  y.at([mid - 0.07, DECK, level === 1 ? 0.32 : 0.46], Math.PI / 2, () => {
    // Lifebuoy on a white post.
    y.painted(0.045, 0.44, 0.045, WHITE, [0, 0.22, 0]);
    y.painted(0.07, 0.02, 0.07, c.door, [0, 0.45, 0]);
    lifebuoy(y, [0, 0.31, 0.045], 0.078);
  });
  if (level >= 2) {
    const z = south - 0.17;
    for (const [x, h, k] of [[mid - 0.2, 0, 0], [mid - 0.2, 0.125, 0.2]] as const) pot(y, [x, DECK + h, z], k);
    y.barrel(west + 0.2, DECK, z - 0.24, 0.23, [0, 0, 0], [0.95, 0.92, 0.88]);
  }
  if (level < 3) { y.crate(-0.9 - (level - 1) * 0.12, DECK, north + 0.32, 0.22, 0.3); y.barrel(west + 0.2, DECK, north + 0.24, 0.24); }

  // --- Signal tower ------------------------------------------------------------------------------------------------
  const tx = west + 0.34, tz = north + 0.36;
  let head = 0;
  if (level >= 3) y.at([tx, DECK, tz], 0, () => { head = signalTower(y, c); });

  // --- Bunting ------------------------------------------------------------------------------------------------------
  const colours = choice ? [GREEN, WHITE, RED, YELLOW] : [BLUE, WHITE, RED, YELLOW];
  const ridge = DECK + H + rise + 0.05;
  if (level === 2) y.bunting([staff[0], DECK + tall * 0.94, staff[2]], [hx - W / 2 - 0.08, ridge, hz], 0.12, colours);
  if (level >= 3) {
    y.bunting([staff[0], DECK + tall * 0.94, staff[2]], [tx, DECK + 1.92, tz + 0.27], 0.1, colours);
    y.bunting([tx + 0.27, DECK + 1.92, tz], [hx - W / 2 - 0.09, ridge, hz], 0.12, colours);
  }

  y.build(group, "sail-static");

  // --- The cutter ------------------------------------------------------------------------------------------------------
  const yacht = new THREE.Group();
  yacht.name = "sail-yacht";
  yacht.userData.animated = true;
  const size = [0.86, 0.95, 1, 1][level - 1]!;
  const home: V3 = [mid + 0.36, 0, level === 1 ? 0.42 : 0.56];
  yacht.position.set(...home);
  yacht.scale.setScalar(size);
  const s = new Yard(mats, 31);
  s.at([0, 0.03, 0], -Math.PI / 2, () => cutter(s, c));
  s.build(yacht, "sail-yacht-hull");
  const burgee = flag(0.17, 0.075, c.pennant, mats, 0.5);
  burgee.name = "sail-yacht-pennant";
  burgee.position.set(0, 1.62, 0.1);
  yacht.add(burgee);
  group.add(yacht);

  // --- Things that move ---------------------------------------------------------------------------------------------------
  const flags: { mesh: THREE.Object3D; yaw: number; phase: number }[] = [];
  const colors = flag(0.44, 0.24, c.pennant, mats, 0.3);
  colors.name = "sail-club-flag";
  colors.userData.animated = true;
  colors.position.set(staff[0], DECK + tall - 0.14, staff[2]);
  group.add(colors);
  flags.push({ mesh: colors, yaw: 0.3, phase: 0.4 });

  const arms: THREE.Group[] = [];
  let beacon: THREE.Group | null = null, buoy: THREE.Group | null = null, chime: THREE.Group | null = null;
  if (level >= 3) {
    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      arm.name = side < 0 ? "sail-semaphore-left" : "sail-semaphore-right";
      arm.userData.animated = true;
      arm.position.set(tx + side * 0.02, DECK + head + 0.36, tz + side * 0.026);
      const a = new Yard(mats, 6);
      const blade = (color: Tint, from: number, to: number): void => { a.painted(to - from, 0.056, 0.012, color, [side * (from + to) / 2, 0, 0]); };
      blade(RED, 0.05, 0.17); blade(WHITE, 0.17, 0.25); blade(RED, 0.25, 0.37);
      a.painted(0.12, 0.018, 0.016, INK, [side * 0.02, 0, 0]);
      a.at([0, 0, 0], [Math.PI / 2, 0, 0], () => a.turned([[0.022, -0.014], [0.022, 0.014], [0, 0.018]], mats.gold, [0, 0, 0], { sides: 10, tint: BRASS }));
      a.build(arm, "sail-semaphore");
      group.add(arm);
      arms.push(arm);
    }
    beacon = new THREE.Group();
    beacon.name = "sail-signal-beacon";
    beacon.userData.animated = true;
    beacon.position.set(tx, DECK + head + 0.6, tz);
    const w = new Yard(mats, 7);
    // Wind cups turn above the signals.
    w.turned([[0.007, -0.04], [0.007, 0.03], [0.014, 0.036], [0.01, 0.05], [0, 0.056]], mats.gold, [0, 0, 0], { sides: 7, tint: BRASS });
    for (let i = 0; i < 3; i++) w.at([0, 0.034, 0], (i / 3) * TURN, () => {
      w.add(tube([[0, 0, 0], [0.13, 0, 0]], 0.0045, 4), mats.gold, { tint: BRASS, uv: "keep" });
      w.at([0.14, 0, 0], [Math.PI / 2, 0, 0], () => w.turned([[0, -0.03], [0.018, -0.025], [0.029, -0.01], [0.031, 0.004], [0.026, 0.004], [0.014, -0.016]], cream, [0, 0, 0], { sides: 10, tint: c.door }));
    });
    w.build(beacon, "sail-beacon");
    group.add(beacon);
  }
  if (choice) {
    chime = new THREE.Group();
    chime.name = "sail-ship-bell";
    chime.userData.animated = true;
    chime.position.set(west + 0.3, DECK + 0.475, 0.02);
    const w = new Yard(mats, 7);
    w.at([0, 0, 0], Math.PI / 2, () => { w.add(bell(0.072, 16), mats.gold, { tint: [1, 0.86, 0.66], uv: "keep" }); w.add(tube([[0, -0.09, 0], [0, -0.18, 0]], 0.006, 5), mats.ropeHemp, { uv: "keep" }); w.add(puff(0.012, 0.016, 0.012, 7, 5), mats.ropeHemp, { pos: [0, -0.185, 0], uv: "keep" }); });
    w.build(chime, "sail-bell");
    group.add(chime);
  }
  if (level === 4) {
    buoy = new THREE.Group();
    buoy.name = "sail-channel-buoy";
    buoy.userData.animated = true;
    buoy.position.set(1.42, 0, 1.34);
    const w = new Yard(mats, 7);
    const paintwork = choice ? GREEN : RED;
    w.turned([[0.05, -0.12], [0.13, -0.07], [0.15, 0], [0.15, 0.05], [0.135, 0.065], [0.03, 0.075]], cream, [0, 0, 0], { sides: 18, tint: paintwork });
    w.turned([[0.153, 0.0], [0.157, 0.004], [0.157, 0.028], [0.153, 0.032]], cream, [0, 0, 0], { sides: 18, tint: WHITE });
    for (let i = 0; i < 4; i++) { const a = (i / 4 + 0.125) * TURN; w.add(tube([[Math.sin(a) * 0.1, 0.06, Math.cos(a) * 0.1], [Math.sin(a) * 0.03, 0.33, Math.cos(a) * 0.03]], 0.0075, 5), cream, { tint: paintwork, uv: "keep" }); }
    for (const [h, r] of [[0.15, 0.079], [0.24, 0.055]] as const) w.ring(r, 0.005, cream, [0, h, 0], [Math.PI / 2, 0, 0], paintwork, 16, 4);
    w.turned([[0.045, 0.32], [0.045, 0.335], [0.03, 0.34]], cream, [0, 0, 0], { sides: 12, tint: paintwork });
    w.lamp([0, 0.335, 0], 0.62, paintwork);
    w.build(buoy, "sail-buoy");
    group.add(buoy);
  }
  settle(group);

  const phase = choice * 1.05;
  const animate = (time: number): void => {
    const t = Number.isFinite(time) ? time : 0;
    yacht.position.y = 0.018 * Math.sin(t * 1.35 + phase);
    yacht.rotation.set(0.014 * Math.cos(t * 1.05 + phase), 0.018 * Math.sin(t * 0.5 + phase), 0.03 * Math.sin(t * 1.1 + phase + 0.5));
    burgee.rotation.y = 0.3 + 0.26 * Math.sin(t * 2.6 + phase) + 0.1 * Math.sin(t * 6.1);
    for (const f of flags) f.mesh.rotation.y = f.yaw + 0.2 * Math.sin(t * 1.9 + f.phase) + 0.07 * Math.sin(t * 5 + f.phase);
    // The arms hold every letter for a moment.
    arms.forEach((arm, i) => {
      const beat = t * 0.45 + phase + i * 0.37, k = Math.floor(beat), f = Math.min(1, (beat - k) * 4);
      const pose = (q: number): number => [0, 0.785, -0.785, 0.39, 1.2, -0.39][(((q * (i ? 5 : 3) + i) % 6) + 6) % 6]!;
      arm.rotation.z = pose(k - 1) + (pose(k) - pose(k - 1)) * f * f * (3 - 2 * f);
    });
    if (beacon) beacon.rotation.y = t * 1.9 + phase;
    if (chime) chime.rotation.z = 0.05 * Math.sin(t * 1.7);
    if (buoy) {
      buoy.position.y = 0.02 * Math.sin(t * 1.6 + phase + 0.8);
      buoy.rotation.set(0.05 * Math.cos(t * 1.3 + phase), 0, 0.07 * Math.sin(t * 1.5 + phase));
    }
  };
  animate(0);
  return { group, animate };
}

/** Signal flags on a halyard: simple crosses, squares and halves in the colours of the code. */
function signals(y: Yard, from: V3, to: V3, count: number, start = 0): void {
  const { mats } = y;
  y.add(tube([from, to], 0.0038, 4), mats.ropeHemp, { uv: "keep" });
  const designs: readonly (readonly [Tint, Tint, number])[] = [[BLUE, WHITE, 0], [YELLOW, INK, 1], [WHITE, RED, 2], [RED, YELLOW, 1], [WHITE, BLUE, 2], [YELLOW, BLUE, 0], [RED, WHITE, 0], [BLUE, YELLOW, 1]];
  for (let i = 0; i < count; i++) {
    const f = (i + 0.6) / (count + 0.4), [a, b, kind] = designs[(i + start) % designs.length]!;
    const w = 0.11, h = 0.088, side = Math.sign(from[0]);
    y.at([from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f, from[2] + (to[2] - from[2]) * f], side > 0 ? 0.35 : -0.35 + Math.PI, () => {
      const cloth = (x0: number, x1: number, y0: number, y1: number, t: Tint, lift = 0): void => {
        for (const z of lift ? [-lift, lift] : [0]) y.add(sheetOf([[x0 * w, (y0 - 0.5) * h], [x1 * w, (y0 - 0.5) * h - x1 * 0.012], [x1 * w, (y1 - 0.5) * h - x1 * 0.012], [x0 * w, (y1 - 0.5) * h]]), mats.pennantCream, { pos: [0, 0, z], rot: [0, 0.12 * Math.sin(i * 2), 0], tint: t, uv: "keep" });
      };
      cloth(0, 1, 0, 1, a);
      if (kind === 0) { cloth(0, 1, 0.38, 0.62, b, 0.0016); cloth(0.36, 0.6, 0, 1, b, 0.0018); }
      else if (kind === 1) cloth(0.5, 1, 0, 1, b, 0.0016);
      else cloth(0.3, 0.72, 0.28, 0.72, b, 0.0016);
    });
  }
}

function lifebuoy(y: Yard, at: V3, r: number): void {
  y.at(at, 0, () => {
    y.ring(r, r * 0.29, y.mats.pennantCream, [0, 0, 0], [0, 0, 0], WHITE, 24, 8);
    for (let i = 0; i < 4; i++) { const a = (i / 4 + 0.125) * TURN; y.add(tube([-0.2, 0, 0.2].map((d): V3 => [Math.cos(a + d) * r, Math.sin(a + d) * r, 0]), r * 0.315, 8), y.mats.pennantCream, { tint: RED, uv: "keep" }); }
  });
}

/** A wicker lobster pot. */
function pot(y: Yard, at: V3, yaw: number): void {
  const { mats } = y;
  y.at(at, yaw, () => {
    y.block(0.24, 0.016, 0.15, mats.woodPlank, [0, 0.008, 0]);
    const hoop = arc(0.066, 8, 0, Math.PI, 1.5);
    for (const x of [-0.108, 0, 0.108]) y.at([x, 0.014, 0], Math.PI / 2, () => y.add(bar(hoop, 0.012, 0.012), mats.woodPlank, { uv: "keep" }));
    for (const a of [0.18, 0.36, 0.5, 0.64, 0.82]) y.beam([-0.112, 0.014 + Math.sin(a * Math.PI) * 0.1, Math.cos(a * Math.PI) * 0.067], [0.112, 0.014 + Math.sin(a * Math.PI) * 0.1, Math.cos(a * Math.PI) * 0.067], 0.009, 0.009, mats.woodPlank);
    y.at([0, 0.014, 0], Math.PI / 2, () => y.at([0, 0, -0.1], 0, () => y.add(sheetOf(hoop, { thick: 0.2 }), mats.woodDark, { tint: [0.4, 0.36, 0.3], scale: [0.93, 0.93, 1], uv: "keep" })));
  });
}

/** An admiralty anchor that stands on its crown. */
function anchor(y: Yard, h: number): void {
  const { mats } = y, iron: Tint = [0.1, 0.11, 0.12];
  y.add(bar([[0, 0.02 * h], [0, h * 0.88]], h * 0.085, h * 0.085), mats.pennantCream, { tint: iron, uv: "keep" });
  y.add(bar(arc(h * 0.42, 12, Math.PI * 1.12, Math.PI * 1.88).map(([a, b]): V2 => [a, b + h * 0.42]), (t) => h * (0.06 + 0.05 * Math.sin(t * Math.PI)), h * 0.075), mats.pennantCream, { tint: iron, uv: "keep" });
  for (const s of [-1, 1]) y.at([s * h * 0.385, h * 0.27, 0], [0, 0, s * -0.5], () => y.add(sheetOf([[-0.01 * h, -0.1 * h], [0.085 * h * s, -0.02 * h], [0.0, 0.17 * h], [-0.03 * h * s, 0.0]], { thick: h * 0.14 }), mats.pennantCream, { pos: [0, 0, -h * 0.07], tint: iron, uv: "keep" }));
  y.add(tube([[0, h * 0.8, -h * 0.36], [0, h * 0.8, 0], [0, h * 0.8, h * 0.36]], (t) => h * (0.05 - 0.05 * Math.abs(t - 0.5)), 8), mats.woodDark, { tint: DRIFTWOOD, uv: "keep" });
  y.ring(h * 0.085, h * 0.018, mats.pennantCream, [0, h * 0.965, 0], [0, 0, 0], iron, 16, 6);
}

/** Boarded walls between white corner boards, boat doors, a porch and a slate roof. */
function house(y: Yard, c: Club, W: number, D: number, H: number, rise: number, level: number, choice: 0 | 1): void {
  const { mats } = y;
  const { stoneMasonry: stone, pennantCream: cream } = mats;
  const base = 0.1;
  y.course(rect(W / 2, D / 2), [[0.03, -0.03], [0.03, base - 0.025], [0.045, base - 0.018], [0.045, base], [-0.02, base + 0.01]], mats.stoneDark, { tint: [1.12, 1.08, 1] });
  y.block(W - 0.01, H, D - 0.01, cream, [0, H / 2, 0], { tint: shade(c.boards, 0.8), bevel: 0.003 });
  const wall = (w: number): void => {
    y.at([0, base, 0], 0, () => y.boards(w, H - base, c.boards));
    for (const s of [-1, 1]) y.painted(0.05, H - base, 0.026, c.trim, [s * (w / 2 - 0.02), (H + base) / 2, 0.012]);
    y.painted(w, 0.045, 0.024, c.trim, [0, H - 0.03, 0.013]);
  };
  const pane = { sash: WHITE, frame: cream, frameTint: c.trim };
  // Gables
  y.at([0, H - 0.01, 0], Math.PI / 2, () => y.gableWall(D, W - 0.02, rise, cream, shade(c.boards, 0.8)));
  for (const s of [-1, 1]) y.at([(s * W) / 2, 0, 0], (s * Math.PI) / 2, () => {
    wall(D);
    const line = bellcast(D / 2 + 0.13, rise * (1 + 0.26 / D), 0.24, 12).map(([z, h]): V2 => [z, h - (0.26 * rise) / D]);
    const half = (h: number): number => { for (let i = 1; i < line.length; i++) if (line[i]![1] >= h) { const [a, b] = [line[i - 1]!, line[i]!]; return b[0] + ((a[0] - b[0]) * (b[1] - h)) / (b[1] - a[1]); } return 0; };
    const rows = Math.round(rise / 0.062);
    for (let i = 0; i < rows - 1; i++) {
      const h0 = (i / rows) * rise, h1 = ((i + 1) / rows) * rise, w0 = Math.min(D / 2, half(h1)) * 2;
      y.at([0, H + h0, 0], 0, () => y.boards(w0, h1 - h0, shade(c.boards, 0.97 + (i % 3) * 0.02)));
    }
    y.at([0, H + rise * 0.22, 0.016], 0, () => { y.add(sheetOf(arc(0.085, 20, 0, TURN).slice(0, -1)), mats.windowGlow, { pos: [0, 0.06, 0.004], uv: "lit", tint: [0.34, 0.6, 0.86] }); y.ring(0.09, 0.016, cream, [0, 0.06, 0.004], [0, 0, 0], c.trim, 22, 6); y.painted(0.012, 0.17, 0.012, WHITE, [0, 0.06, 0.01]); y.painted(0.17, 0.012, 0.012, WHITE, [0, 0.06, 0.01]); });
    for (const x of level === 1 ? [0] : [-D * 0.24, D * 0.24]) y.at([x, 0.23, 0.014], 0, () => y.window(0.17, 0.23, { cols: 2, rows: 3, ...pane, sill: cream }));
  });
  // Back: windows only
  y.at([0, 0, -D / 2], Math.PI, () => {
    wall(W);
    const n = level === 1 ? 2 : 3;
    for (let i = 0; i < n; i++) y.at([((i + 0.5) / n - 0.5) * W * 0.92, 0.23, 0.014], 0, () => { if (i === n - 1) { y.at([0, -0.21, 0], 0, () => y.door(0.2, 0.4, c.door, cream, { frameTint: c.trim, head: 0.1, light: true, step: stone })); } else y.window(0.19, 0.23, { cols: 2, rows: 3, ...pane, sill: cream, shutters: c.door }); });
  });
  // Front: the boat door on the right, the club room on the left.
  y.at([0, 0, D / 2], 0, () => {
    wall(W);
    const bx = W * 0.26, bw = Math.min(0.42, W * 0.36);
    y.at([bx, 0, 0.012], 0, () => {
      y.door(bw, H - 0.17, c.door, cream, { double: true, frameTint: c.trim, head: 0.42 });
      y.block(bw + 0.14, 0.04, 0.12, stone, [0, 0.0, 0.05], { bevel: 0.012 });
    });
    if (level === 1) {
      y.at([-W * 0.12, 0, 0.012], 0, () => y.door(0.19, 0.4, c.door, cream, { frameTint: c.trim, head: 0.1, light: true, step: stone }));
      y.at([-W * 0.35, 0.21, 0.014], 0, () => y.window(0.19, 0.24, { cols: 2, rows: 3, ...pane, sill: cream }));
    } else {
      y.at([-W * 0.09, 0, 0.012], 0, () => y.door(0.2, 0.42, c.door, cream, { frameTint: c.trim, head: 0.1, light: true, step: stone }));
      y.at([-W * 0.33, 0.17, 0.014], 0, () => y.window(W * 0.24, 0.29, { cols: 4, rows: 3, ...pane, sill: cream }));
    }
    // Porch on turned posts, roofed with striped cloth.
    const w = W * 0.5, reach = 0.235;
    y.at([-W * 0.235, H - 0.055, 0.02], 0, () => y.awning(w, reach + 0.05, 0.1, c.stripes, { iron: cream }));
    for (const x of [-W * 0.235 - w / 2 + 0.03, -W * 0.235 + w / 2 - 0.03]) y.turned([[0.026, 0], [0.026, 0.05], [0.015, 0.07], [0.019, 0.16], [0.013, 0.3], [0.022, 0.32], [0.022, H - 0.17]], cream, [x, 0, reach], { sides: 8, tint: WHITE });
    lifebuoy(y, [bx + bw / 2 + 0.095, 0.33, 0.035], 0.05);
    // Name board with a gilded wave
    y.painted(bw + 0.02, 0.06, 0.016, c.door, [bx, H - 0.1, 0.02]);
    y.add(tube(Array.from({ length: 17 }, (_, i): V3 => [bx - bw * 0.4 + (i / 16) * bw * 0.8, H - 0.1 + 0.012 * Math.sin(i * 1.55), 0.03]), 0.005, 4), mats.gold, { tint: BRASS, uv: "keep" });
  });
  y.at([0, H - 0.012, 0], 0, () => y.gable(W, D, rise, c.roof, { eave: 0.13, verge: 0.1, board: c.trim, finials: true, tint: c.roofTint }));
  if (level >= 2) for (const x of level === 2 ? [0] : [-W * 0.27, W * 0.27]) dormer(y, c, x, H, D, rise);
  // Stone chimney
  y.at([-W * 0.36, H + rise * 0.55, -D * 0.2], 0, () => {
    y.block(0.12, 0.46, 0.13, stone, [0, 0.08, 0], { tile: 1.5 });
    y.course(rect(0.06, 0.065), [[0, 0.28], [0.018, 0.295], [0.018, 0.325], [0.004, 0.34]], cream, { cap: true, tint: CARVED });
    y.turned([[0.03, 0.335], [0.024, 0.41], [0.03, 0.415], [0.03, 0.43], [0.016, 0.43]], mats.roofTerracotta, [0, 0, 0], { sides: 10, tile: 0.3 });
  });
  if (level === 4) {
    // A glazed lookout rides on the ridge.
    y.at([0, H + rise - 0.03, 0], 0, () => {
      y.course(rect(0.17, 0.17), [[0.03, -0.14], [0.03, 0.05], [0.045, 0.06], [0.045, 0.085], [-0.01, 0.09]], cream, { tint: c.trim });
      y.block(0.3, 0.26, 0.3, cream, [0, 0.21, 0], { tint: shade(WHITE, 0.8) });
      for (let i = 0; i < 4; i++) y.at([0, 0, 0], (i * Math.PI) / 2, () => y.at([0, 0.1, 0.151], 0, () => y.window(0.2, 0.2, { cols: 2, rows: 2, arch: true, sash: WHITE })));
      for (const a of [-1, 1]) for (const b of [-1, 1]) y.painted(0.036, 0.26, 0.036, c.trim, [a * 0.148, 0.21, b * 0.148]);
      y.course(rect(0.17, 0.17), [[-0.02, 0.32], [0.03, 0.33], [0.055, 0.35], [0.055, 0.375], [0.03, 0.385]], cream, { tint: c.trim });
      const dome = flowing([[0.03, 0.38], [0.0, 0.42], [-0.012, 0.47], [-0.04, 0.53], [-0.1, 0.585], [-0.155, 0.62]], 2);
      y.course(plan(octagon(0.17)), dome, mats.copperPatina, { cap: true, tint: choice ? [1.05, 1, 0.9] : [0.9, 1, 1.1] });
      y.turned(flowing([[0.02, 0.6], [0.036, 0.65], [0.012, 0.69], [0.008, 0.86], [0, 0.87]], 2), mats.gold, [0, 0, 0], { sides: 9, smooth: true, tint: BRASS });
      // A gilded ship as weathervane.
      y.at([0, 0.88, 0], 0.5, () => {
        y.add(sheetOf([[-0.09, 0.03], [-0.07, 0], [0.06, 0], [0.1, 0.035]], { thick: 0.012 }), mats.gold, { tint: BRASS, uv: "keep" });
        for (const [x, w, h] of [[-0.03, 0.05, 0.1], [0.03, 0.045, 0.085]] as const) y.add(sheetOf([[x - w / 2, 0.045], [x + w / 2, 0.045], [x + w * 0.3, 0.045 + h], [x - w * 0.4, 0.045 + h]], { thick: 0.008 }), mats.gold, { uv: "keep" });
        y.add(sheetOf([[-0.004, 0], [0.004, 0], [0.004, 0.17], [-0.004, 0.17]], { thick: 0.008 }), mats.gold, { tint: BRASS, uv: "keep" });
      });
    });
  }
}

const octagon = (r: number): V2[] => { const k = 0.05; return [[-r + k, -r], [r - k, -r], [r, -r + k], [r, r - k], [r - k, r], [-r + k, r], [-r, r - k], [-r, -r + k]]; };

function dormer(y: Yard, c: Club, x: number, H: number, D: number, rise: number): void {
  const { mats } = y;
  const w = 0.25, h = 0.2, z = D / 2 - 0.1, foot = H + rise * 0.2;
  y.at([x, foot, z], 0, () => {
    const deep = 0.26;
    y.block(w, h + 0.1, deep, mats.pennantCream, [0, h / 2 - 0.05, -deep / 2], { tint: shade(c.boards, 0.92), bevel: 0.004 });
    for (const s of [-1, 1]) y.painted(0.034, h + 0.1, 0.02, c.trim, [s * (w / 2 - 0.012), h / 2 - 0.05, 0.004]);
    y.at([0, 0.025, 0.002], 0, () => y.window(w - 0.09, h - 0.04, { cols: 2, rows: 2, sash: WHITE, sill: mats.pennantCream }));
    y.at([0, h - 0.004, -deep / 2], Math.PI / 2, () => { y.gableWall(w, deep, 0.13, mats.pennantCream, c.boards, 0.05, 0.1); y.gable(deep, w, 0.13, c.roof, { eave: 0.05, verge: 0.05, board: c.trim, tint: c.roofTint, flare: 0.1 }); });
  });
}

/** A round tower in broad painted bands, with a gallery, a lamp room and the signal mast. */
function signalTower(y: Yard, c: Club): number {
  const { mats } = y;
  const { stoneMasonry: stone, pennantCream: cream } = mats;
  const r0 = 0.285, r1 = 0.215, top = 1.86;
  const radius = (h: number): number => r1 + (r0 - r1) * (1 - h / top) ** 1.5;
  y.course(circle(r0, 28), [[0.055, -0.03], [0.055, 0.08], [0.035, 0.1], [0.035, 0.14], [0, 0.155]], mats.stoneDark, { tint: [1.12, 1.08, 1] });
  const bands = [0.14, 0.52, 0.9, 1.28, top];
  for (let i = 0; i + 1 < bands.length; i++) {
    const [a, b] = [bands[i]!, bands[i + 1]!];
    const line: V2[] = Array.from({ length: 4 }, (_, k): V2 => { const h = a + ((b - a) * k) / 3; return [radius(h), h]; });
    y.turned(line, stone, [0, 0, 0], { sides: 28, tint: i % 2 ? c.band : [1.1, 1.08, 1.02], uv: "keep" });
    if (i) y.turned([[radius(a), a - 0.014], [radius(a) + 0.012, a - 0.012], [radius(a) + 0.012, a + 0.012], [radius(a), a + 0.014]], cream, [0, 0, 0], { sides: 28, tint: CARVED });
  }
  y.at([0, 0.02, radius(0.2) - 0.005], [-0.03, 0, 0], () => y.door(0.2, 0.4, c.door, cream, { frameTint: CARVED, step: stone }));
  for (const [h, a] of [[0.68, 0], [1.44, 0], [1.06, Math.PI / 2], [0.62, Math.PI], [1.44, Math.PI], [1.06, -Math.PI / 2]] as const) y.at([0, h, 0], a, () => y.at([0, 0, radius(h + 0.1) + 0.001], 0, () => y.window(0.115, 0.2, { cols: 2, rows: 3, arch: true, sash: WHITE, frame: cream, frameTint: CARVED, sill: cream })));
  // Gallery on stone brackets
  for (let i = 0; i < 12; i++) y.at([0, top, 0], (i / 12) * TURN, () => y.at([0, 0, r1 - 0.01], 0, () => y.bracket(0, 0.12, 0.12, cream, CARVED, 0.036)));
  y.course(circle(r1, 32), [[0, top], [0.125, top], [0.135, top + 0.012], [0.135, top + 0.034], [0.125, top + 0.042]], cream, { cap: true, tint: CARVED });
  const deck = top + 0.042, rr = r1 + 0.115;
  for (let i = 0; i < 20; i++) { const a = (i / 20) * TURN; y.turned([[0.008, 0], [0.005, 0.02], [0.005, 0.14], [0.008, 0.15]], cream, [Math.sin(a) * rr, deck, Math.cos(a) * rr], { sides: 5, tint: WHITE }); }
  for (const [h, t] of [[0.15, 0.0085], [0.08, 0.0045]] as const) y.ring(rr, t, cream, [0, deck + h, 0], [Math.PI / 2, 0, 0], WHITE, 36, 5);
  // Lamp room
  y.course(polygon(0.165, 8), [[0.015, deck], [0.015, deck + 0.07], [0.03, deck + 0.08], [0.03, deck + 0.095], [-0.01, deck + 0.1]], cream, { tint: c.door });
  y.course(polygon(0.15, 8), [[0, deck + 0.09], [0, deck + 0.29]], mats.windowGlow, { uv: "lit", tint: [0.34, 0.6, 0.86] });
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * TURN;
    y.painted(0.022, 0.2, 0.022, WHITE, [Math.sin(a) * 0.155, deck + 0.19, Math.cos(a) * 0.155], [0, a, 0]);
    y.at([0, deck + 0.19, 0], (i / 8) * TURN, () => { y.painted(0.12, 0.01, 0.01, WHITE, [0, 0, 0.141]); y.painted(0.01, 0.2, 0.01, WHITE, [0, 0, 0.141]); });
  }
  y.course(polygon(0.165, 8), [[-0.01, deck + 0.28], [0.03, deck + 0.29], [0.04, deck + 0.31], [0.03, deck + 0.325]], cream, { tint: c.door });
  y.turned(flowing([[0.2, 0], [0.175, 0.04], [0.13, 0.085], [0.06, 0.125], [0.03, 0.15]], 3), mats.copperPatina, [0, deck + 0.315, 0], { sides: 24, smooth: true });
  const head = deck + 0.46;
  // Signal mast with rungs and stays
  y.turned([[0.017, -0.02], [0.013, 0.56], [0, 0.565]], cream, [0, head, 0], { sides: 8, tint: WHITE });
  y.turned([[0.03, -0.01], [0.034, 0.01], [0.02, 0.03]], mats.gold, [0, head, 0], { sides: 12, tint: BRASS });
  for (let i = 0; i < 4; i++) { const a = (i / 4 + 0.125) * TURN; y.add(tube([[0, head + 0.5, 0], [Math.sin(a) * rr, deck + 0.15, Math.cos(a) * rr]], 0.0035, 4), mats.ropeHemp, { uv: "keep" }); }
  return head;
}

/** A gaff cutter with her bow along +x. */
function cutter(y: Yard, c: Club): void {
  const { mats } = y;
  const { pennantCream: cream, woodPlank, ropeHemp: rope } = mats;
  const varnish: Tint = [1.05, 0.86, 0.68];
  const hull = boat(y, { length: 1.18, beam: 0.4, depth: 0.27, paint: c.hull, band: c.hullBand, transom: true });
  // Deck forward of the cockpit
  const rim: V2[] = [];
  for (let i = 0; i <= 10; i++) { const t = 0.36 + (i / 10) * 0.6; rim.push([-0.59 + t * 1.18, hull.width(t) * 0.94]); }
  y.planks([...rim, ...rim.map(([a, b]): V2 => [a, -b]).reverse()], 0.135, { board: 0.05, rim: 0, tint: varnish });
  // Cabin with portholes
  y.at([0.02, 0.135, 0], 0, () => {
    const p = plan([[-0.17, -0.105], [0.13, -0.095], [0.19, -0.055], [0.19, 0.055], [0.13, 0.095], [-0.17, 0.105]]);
    y.course(p, [[0, 0], [-0.004, 0.075]], cream, { tint: WHITE });
    y.course(p, [[-0.004, 0.07], [0.014, 0.074], [0.014, 0.088], [-0.02, 0.1]], woodPlank, { cap: true, tint: varnish });
    for (const s of [-1, 1]) for (const x of [-0.1, -0.01, 0.08]) y.at([x, 0.04, s * 0.101], [0, s > 0 ? 0 : Math.PI, 0], () => { y.add(sheetOf(arc(0.018, 10, 0, TURN).slice(0, -1)), mats.windowGlow, { pos: [0, 0, 0.004], uv: "lit", tint: [0.34, 0.6, 0.86] }); y.ring(0.019, 0.0045, mats.gold, [0, 0, 0.004], [0, 0, 0], BRASS, 12, 4); });
    y.block(0.09, 0.014, 0.09, woodPlank, [-0.09, 0.104, 0], { tint: [0.85, 0.65, 0.5] });
    for (const x of [-0.16]) y.block(0.012, 0.07, 0.08, cream, [x - 0.008, 0.04, 0], { tint: c.door });
  });
  // Benches, tiller and rudder
  for (const s of [-1, 1]) y.block(0.32, 0.02, 0.07, woodPlank, [-0.36, 0.075, s * 0.1], { tint: varnish });
  y.add(tube([[-0.6, 0.17, 0], [-0.42, 0.155, 0.015]], (t) => 0.011 - t * 0.004, 6), woodPlank, { uv: "keep", tint: varnish });
  y.block(0.03, 0.34, 0.022, woodPlank, [-0.605, 0.0, 0], { tint: varnish });
  // Spars
  const mx = 0.1, spar: Tint = [1.12, 0.94, 0.76];
  y.turned([[0.021, 0.1], [0.019, 0.8], [0.012, 1.58], [0.016, 1.585], [0.016, 1.6], [0, 1.608]], woodPlank, [mx, 0, 0], { sides: 9, uv: "grain", tint: spar });
  y.add(tube([[0.44, 0.2, 0], [0.86, 0.265, 0]], (t) => 0.013 - t * 0.005, 7), woodPlank, { uv: "keep", tint: spar });
  const lee = 0.09;
  const tack: V3 = [mx - 0.03, 0.34, 0.004], clew: V3 = [-0.6, 0.38, lee], throat: V3 = [mx - 0.026, 1.05, 0.004], peak: V3 = [-0.36, 1.42, lee * 1.4];
  y.add(tube([[mx - 0.02, 0.315, 0], [-0.64, 0.355, lee]], 0.0115, 7), woodPlank, { uv: "keep", tint: spar });
  y.add(tube([[mx - 0.02, 1.07, 0], [-0.39, 1.445, lee * 1.4]], (t) => 0.0105 - t * 0.004, 7), woodPlank, { uv: "keep", tint: spar });
  const cloth = (band: number) => (row: number): Tint => (row === band ? c.canvasBand : c.canvas);
  y.add(canvas(tack, clew, throat, peak, [0, 0, 0.13], 9, cloth(6)), cream, { uv: "keep" });
  y.add(canvas([0.52, 0.27, 0.01], [mx + 0.04, 0.36, 0.09], [mx + 0.025, 1.3, 0.002], [mx + 0.022, 1.31, 0.004], [0, 0, 0.07], 7, cloth(-1)), cream, { uv: "keep" });
  y.add(canvas([0.84, 0.28, 0.01], [0.3, 0.4, 0.1], [mx + 0.03, 1.46, 0.002], [mx + 0.027, 1.47, 0.004], [0, 0, 0.09], 7, cloth(-1)), cream, { uv: "keep" });
  for (let i = 0; i < 6; i++) y.ring(0.024, 0.0045, woodPlank, [mx, 0.4 + i * 0.12, 0], [Math.PI / 2, 0, 0], [0.9, 0.7, 0.5], 9, 4);
  // Standing and running rigging
  const line = (a: V3, b: V3, r = 0.0036): void => { y.add(tube([a, b], r, 4), rope, { uv: "keep" }); };
  for (const s of [-1, 1]) for (const x of [0.02, 0.12]) line([mx, 1.32, 0], [x, hull.rail(0.55) + 0.01, s * hull.width(0.55)]);
  line([mx, 1.5, 0], [0.86, 0.265, 0]);
  line([mx, 1.3, 0], [0.56, 0.25, 0]);
  line([mx, 1.5, 0], [-0.2, 1.29, lee * 0.9]);
  line([-0.62, 0.35, lee], [-0.5, 0.14, 0]);
  line([0.86, 0.265, 0], [0.62, 0.05, 0]);
  // Fenders and a mooring line over the bow
  for (const x of [-0.25, 0.12]) for (const s of [-1, 1]) y.at([x, 0.05, s * (hull.width((x + 0.59) / 1.18) + 0.022)], 0, () => y.turned(flowing([[0.006, 0.07], [0.022, 0.05], [0.024, 0], [0.016, -0.04], [0, -0.05]], 2), cream, [0, 0, 0], { sides: 8, smooth: true, tint: WHITE }));
  y.lamp([-0.57, 0.17, 0], 0.4, INK);
}
