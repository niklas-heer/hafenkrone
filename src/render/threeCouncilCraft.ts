import * as THREE from "#island-scene";
import { FIGURE } from "./figureRig.ts";
import {
  arc, archOutline, archWall, bar, bell, boat, BRASS, BRICK, BRONZE, CARVED, chamfered, draped, DRIFTWOOD, flag, flowing, gearWheel, meshing, paint, plan, polygon, puff, rect,
  settle, shade, sheetOf, tube, Yard, type Tint, type V2, type V3,
} from "./threeLandmarkKit.ts";
import type { AnimatedModel } from "./threeModels.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";
import { createVillager3D, type VillagerRig } from "./threeWorkers.ts";

/**
 * The clockmakers' wharf. A half-timbered workshop shows its wheels on the quay, gets a small clock
 * turret, then a bell tower with clockwork citizens, and at last a forge, a berth and an orrery.
 */

const DECK = 0.26;
const TURN = Math.PI * 2;
const NIGHT = paint(0x23303f);

interface Style {
  roof: THREE.Material; roofTint?: Tint; cap: THREE.Material; capTint: Tint; stripes: THREE.Material;
  plaster: Tint; trim: Tint; door: Tint; tower: Tint; towerTile: number; quoin: Tint; cloth: readonly Tint[];
}

/** Sun and brick, or star and slate. */
const style = (m: PaintedMaterialBank, choice: 0 | 1): Style => choice
  ? { roof: m.roofSlate, cap: m.copperPatina, capTint: [1, 1, 1], stripes: m.stripeBlue, plaster: [0.98, 1, 1.02], trim: paint(0x3d6a92), door: paint(0x2f5f86), tower: [1.04, 1.02, 0.98], towerTile: 1, quoin: [0.74, 0.76, 0.78], cloth: [paint(0x2f5f9c), paint(0xf4e6c8)] }
  : { roof: m.roofTerracotta, cap: m.copperPatina, capTint: [1.05, 1, 0.92], stripes: m.stripeOchre, plaster: [1.06, 0.98, 0.84], trim: paint(0xf0e2c2), door: paint(0x3f6b4a), tower: BRICK, towerTile: 1.9, quoin: CARVED, cloth: [paint(0xc23a2c), paint(0xe9b53c)] };

export function buildCraftLandmark(mats: PaintedMaterialBank, level: 1 | 2 | 3 | 4, choice: 0 | 1): AnimatedModel {
  const group = new THREE.Group();
  group.name = `council-craft-l${level}-c${choice}`;
  const y = new Yard(mats, 140 + level * 5 + choice);
  const st = style(mats, choice);
  const rx = [1.22, 1.44, 1.56, 1.56][level - 1]!, rz = [1.12, 1.32, 1.46, 1.46][level - 1]!;
  const { stoneMasonry: stone, stoneDark, woodDark, woodPlank, pennantCream: cream, plasterPlain } = mats;
  const berth = level === 4;
  const cutX = 0.3, cutZ = 0.5;

  // --- Wharf ---------------------------------------------------------------------------------------
  if (berth) {
    y.planks([[-rx, -rz], [rx, -rz], [rx, cutZ], [-rx, cutZ]], DECK);
    y.planks([[-rx, cutZ + 0.03], [cutX, cutZ + 0.03], [cutX, rz], [-rx, rz]], DECK);
  } else y.planks([[-rx, -rz], [rx, -rz], [rx, rz], [-rx, rz]], DECK);
  const over = (x: number, z: number): boolean => berth && x > cutX + 0.1 && z > cutZ + 0.1;
  const columns = level === 1 ? 4 : 5;
  for (let i = 0; i < columns; i++) for (let k = 0; k < 5; k++) {
    const x = -rx + 0.06 + ((2 * rx - 0.12) * i) / (columns - 1), z = -rz + 0.06 + ((2 * rz - 0.12) * k) / 4;
    if (i > 0 && i < columns - 1 && k > 0 && k < 4) continue;
    if (!over(x, z)) y.pile(x, z, DECK - 0.09, 0.062);
  }
  if (berth) { for (const x of [cutX + 0.32, cutX + 0.75]) y.pile(x, cutZ - 0.04, DECK - 0.09, 0.062); for (const z of [cutZ + 0.35, cutZ + 0.7]) y.pile(cutX - 0.04, z, DECK - 0.09, 0.062); }
  // Diagonal braces below the front edge.
  for (const sx of [-1, 1]) if (!(berth && sx > 0)) y.beam([sx * (rx - 0.08), -0.2, rz - 0.03], [sx * (rx - 0.62), DECK - 0.12, rz - 0.03], 0.045, 0.045, woodDark, DRIFTWOOD);

  // Tall piles carry a rope along the sides.
  const line = (points: readonly V2[]): void => {
    points.forEach(([x, z], i) => {
      y.pile(x, z, DECK + 0.31, 0.043, DECK - 0.35);
      y.ring(0.045, 0.011, mats.ropeHemp, [x, DECK + 0.25, z], [Math.PI / 2, 0, 0], undefined, 10, 5);
      if (i) y.rope([points[i - 1]![0], DECK + 0.25, points[i - 1]![1]], [x, DECK + 0.25, z], 0.06, 0.011, 7);
    });
  };
  const e = 0.05;
  line([[-0.46, -rz + e], [-rx + e, -rz + e], [-rx + e, -rz * 0.33], [-rx + e, rz * 0.33], [-rx + e, rz - e]]);
  line(berth ? [[0.46, -rz + e], [rx - e, -rz + e], [rx - e, -rz * 0.42], [rx - e, cutZ - e]] : [[0.46, -rz + e], [rx - e, -rz + e], [rx - e, -rz * 0.33], [rx - e, rz * 0.33], [rx - e, rz - e]]);

  // Steps down to the water.
  const sx0 = berth ? -0.62 : 0;
  for (let i = 0; i < 3; i++) y.block(0.62, 0.03, 0.11, woodPlank, [sx0, DECK - 0.075 - i * 0.075, rz + 0.055 + i * 0.09], { bevel: 0.007 });
  for (const s of [-1, 1]) y.beam([sx0 + s * 0.29, DECK - 0.03, rz + 0.01], [sx0 + s * 0.29, -0.1, rz + 0.33], 0.04, 0.05, woodDark, DRIFTWOOD);
  for (const x of berth ? [-rx + 0.2, cutX - 0.13] : [-rx + 0.22, rx - 0.22]) y.bollard(x, DECK, rz - 0.16);
  y.coil(-rx + 0.42, DECK + 0.006, rz - 0.2, 0.09);

  // --- Workshop -------------------------------------------------------------------------------------
  const W = 1.04, D = 0.92, base = 0.15, eave = 0.66, rise = 0.62, sx = level === 1 ? -0.32 : -0.42, sz = -0.24;
  const front = D / 2;
  y.at([sx, DECK, sz], 0, () => {
    y.course(rect(W / 2, D / 2), [[0.035, -0.03], [0.035, base - 0.03], [0.05, base - 0.022], [0.05, base], [-0.02, base + 0.012]], stoneDark, { tint: [1.12, 1.08, 1] });
    y.block(W, eave - base, D, plasterPlain, [0, (eave + base) / 2, 0], { tint: st.plaster, bevel: 0.004 });
    y.at([0, eave, 0], 0, () => y.gableWall(W, D + 0.05, rise, plasterPlain, st.plaster));
    // Frames on all four sides.
    const post = (w: number, xs: readonly number[]): [number, number, number, number, number?][] => [
      [-w / 2, base + 0.03, w / 2, base + 0.03, 0.05], [-w / 2, eave - 0.02, w / 2, eave - 0.02, 0.062], ...xs.map((x): [number, number, number, number] => [x, base, x, eave]),
    ];
    y.at([0, 0, front], 0, () => {
      y.timber(post(W, [-W / 2 + 0.026, 0.16, W / 2 - 0.026]));
      // Gable, resting on the heads of the beams.
      for (let i = 0; i <= 8; i++) y.block(0.045, 0.04, 0.06, woodDark, [-W / 2 + 0.03 + ((W - 0.06) * i) / 8, eave + 0.03, 0.04], { tint: DRIFTWOOD });
      y.at([0, eave, 0.026], 0, () => {
        y.timber([[-0.455, 0.075, 0.455, 0.075, 0.05], [-0.255, 0.27, -0.15, 0.27, 0.045], [0.15, 0.27, 0.255, 0.27, 0.045], [-0.15, 0.07, -0.15, 0.42], [0.15, 0.07, 0.15, 0.42], [-0.15, 0.42, 0.15, 0.42, 0.045], [0, 0.42, 0, 0.56], [-0.38, 0.09, -0.225, 0.25], [0.38, 0.09, 0.225, 0.25]]);
        y.at([0, 0.14, 0.012], 0, () => y.window(0.2, 0.25, { cols: 2, rows: 3, sash: st.trim, sill: woodDark, shutters: st.door }));
      });
      y.at([0.335, 0, 0.012], 0, () => { y.door(0.24, 0.44, st.door, woodDark, { light: true, head: 0.34 }); y.block(0.36, 0.05, 0.16, stone, [0, 0.0, 0.1], { bevel: 0.012 }); });
      bay(y, st);
    });
    y.at([0, 0, -front], Math.PI, () => {
      y.timber(post(W, [-W / 2 + 0.026, -0.16, 0.16, W / 2 - 0.026]));
      y.at([0, eave, 0.026], 0, () => { y.timber([[-0.455, 0.075, 0.455, 0.075, 0.05], [-0.255, 0.27, 0.255, 0.27, 0.045], [0, 0.29, 0, 0.56], [-0.38, 0.09, -0.225, 0.25], [0.38, 0.09, 0.225, 0.25]]); y.at([0, 0.11, 0.012], 0, () => y.window(0.18, 0.14, { cols: 2, rows: 1, sash: st.trim })); });
      y.at([-0.34, 0.27, 0.012], 0, () => y.window(0.2, 0.26, { cols: 2, rows: 3, sash: st.trim, sill: woodDark }));
      y.at([0.34, 0, 0.012], 0, () => y.door(0.22, 0.42, st.door, woodDark, { head: 0.34 }));
      y.timber([[-0.13, base + 0.05, 0.13, eave - 0.05, 0.045]]);
    });
    for (const s of [-1, 1]) y.at([(s * W) / 2, 0, 0], (s * Math.PI) / 2, () => {
      y.timber([...post(D, [-D / 2 + 0.026, -0.14, 0.14, D / 2 - 0.026]), [-D / 2 + 0.04, base + 0.05, -0.16, eave - 0.05, 0.045], [D / 2 - 0.04, base + 0.05, 0.16, eave - 0.05, 0.045]]);
      y.at([0, 0.27, 0.012], 0, () => y.window(0.2, 0.26, { cols: 2, rows: 3, sash: st.trim, sill: woodDark, shutters: st.door }));
    });
    y.at([0, eave - 0.012, 0], Math.PI / 2, () => y.gable(D, W, rise, st.roof, { eave: 0.13, verge: 0.14, board: st.trim, finials: true, ...(st.roofTint ? { tint: st.roofTint } : {}) }));
    // Brick chimney with a moulded head.
    y.at([-0.27, eave + 0.24, -0.2], 0, () => {
      y.block(0.15, 0.5, 0.15, stone, [0, 0.12, 0], { tint: BRICK, tile: 1.9 });
      y.course(rect(0.075, 0.075), [[0, 0.33], [0.018, 0.345], [0.018, 0.375], [0.004, 0.39]], cream, { cap: true, tint: CARVED });
      for (const k of [-0.034, 0.034]) y.turned([[0.026, 0.38], [0.022, 0.46], [0.028, 0.465], [0.028, 0.478], [0.016, 0.478]], mats.roofTerracotta, [k, 0, 0], { sides: 10, tile: 0.3 });
    });
    // The sign is a pocket watch.
    y.at([0.185, eave + 0.05, front + 0.05], 0, () => {
      y.add(tube([[0, 0.02, 0], [0, 0.03, 0.16], [0, 0.02, 0.27]], 0.0085, 5), mats.ironDark, { uv: "keep" });
      y.add(tube([[0, -0.09, 0], [0, -0.05, 0.08], [0, 0.028, 0.14]], 0.006, 5), mats.ironDark, { uv: "keep" });
      y.at([0, -0.105, 0.2], Math.PI / 2, () => {
        y.ring(0.014, 0.004, mats.gold, [0, 0.106, 0], [0, 0, 0], BRASS, 9, 4);
        y.turned([[0.012, 0.078], [0.012, 0.094]], mats.gold, [0, 0, 0], { sides: 7, tint: BRASS });
        for (const s of [-1, 1]) y.at([0, 0, s * 0.012], s > 0 ? 0 : Math.PI, () => dial(y, 0.078, false, false));
      });
    });
  });

  // --- Clock tower or turret ---------------------------------------------------------------------------
  const tx = 0.44, tz = -0.26, tw = level === 2 ? 0.56 : 0.72;
  const dialY = level === 2 ? 1.17 : 1.62, dialR = level === 2 ? 0.185 : 0.25;
  const bellY = level === 2 ? 0 : 2.42;
  let top = 0;
  if (level >= 2) y.at([tx, DECK, tz], 0, () => { top = level === 2 ? turret(y, st, tw, dialY, dialR) : tower(y, st, tw, dialY, dialR, level === 4, choice); });

  // --- Around the house ---------------------------------------------------------------------------------
  const wheelX = level === 1 ? 0.72 : 0.82, wheelZ = level === 1 ? 0.02 : 0.72;
  if (level < 4) for (const x of [-rx + 0.2, rx - 0.2]) y.lantern(x, DECK, rz - 0.42, 0.66);
  else { y.lantern(-rx + 0.2, DECK, rz - 0.42, 0.66); y.lantern(cutX - 0.13, DECK, rz - 0.42, 0.66); }
  y.crate(-rx + 0.34, DECK, 0.42 + level * 0.05, 0.22, 0.2);
  y.crate(-rx + 0.32, DECK + 0.19, 0.42 + level * 0.05, 0.16, -0.3);
  y.add(gearWheel(16, 0.0095, 0.018, 4), mats.gold, { pos: [-rx + 0.36, DECK + 0.11, 0.56 + level * 0.05], rot: [-0.28, 0, 0.2], tint: BRASS, uv: "keep" });
  if (level < 3) y.barrel(0.5 + (level - 1) * 0.6, DECK, -0.66 - (level - 1) * 0.2, 0.25);
  if (level >= 2 && level < 4) bench(y, st, -rx + 0.24, -0.28);
  if (level === 4) forge(y, sx - W / 2, sz);
  if (level >= 3) { y.barrel(1.2, DECK, -0.98, 0.25); y.barrel(0.95, DECK, -1.06, 0.25, [0, 1, 0], [0.9, 0.88, 0.84]); y.crate(1.24, DECK, -0.7, 0.22, 0.3); }

  // --- Moving wheels --------------------------------------------------------------------------------------
  const wheels: { mesh: THREE.Mesh; teeth: number; from: number; toward: number }[] = [];
  const train = (parent: THREE.Object3D, list: readonly { teeth: number; from: number; toward: number; tint: Tint; spokes: number; z?: number }[], module: number): void => {
    const spots: V2[] = [], start = wheels.length;
    list.forEach((g, i) => {
      const last = i ? list[g.from]! : null, r = last ? ((last.teeth + g.teeth) * module) / 2 : 0;
      const [x, h] = i ? spots[g.from]! : [0, 0];
      spots.push([x + Math.cos(g.toward) * r, h + Math.sin(g.toward) * r]);
      const mesh = brass(mats, gearWheel(g.teeth, module, 0.026, g.spokes), g.tint);
      mesh.name = `craft-wheel-${i}`;
      mesh.position.set(...spots[i]!, g.z ?? 0);
      parent.add(mesh);
      wheels.push({ mesh, teeth: g.teeth, from: i ? start + g.from : -1, toward: g.toward });
    });
  };
  const works = new THREE.Group();
  works.name = "craft-clockwork";
  works.userData.animated = true;
  group.add(works);
  const pendulum = new THREE.Group();
  pendulum.name = "craft-pendulum";
  pendulum.userData.animated = true;
  const swing = (long: number, bob: number): void => {
    const b = new Yard(mats, 5);
    b.turned([[0.0065, -long], [0.0065, 0]], mats.gold, [0, 0, 0], { sides: 6, tint: BRASS });
    b.at([0, -long, 0], [Math.PI / 2, 0, 0], () => b.turned(flowing([[0, -0.016], [bob * 0.7, -0.014], [bob, 0], [bob * 0.7, 0.014], [0, 0.016]], 2), mats.gold, [0, 0, 0], { sides: 20, smooth: true }));
    b.ring(bob, 0.005, mats.gold, [0, -long, 0], [0, 0, 0], BRASS, 20, 5);
    b.build(pendulum, "craft-pendulum");
    group.add(pendulum);
  };
  if (level === 1 || level === 3) {
    // Open works in a timber frame, as an advertisement.
    y.at([wheelX, DECK, wheelZ], -0.25, () => {
      for (const s of [-1, 1]) {
        for (const f of [-1, 1]) y.beam([s * 0.27, 0, f * 0.14], [s * 0.27, 0.86, f * 0.045], 0.05, 0.05, woodDark, DRIFTWOOD);
        y.block(0.055, 0.05, 0.36, woodDark, [s * 0.27, 0.025, 0], { tint: DRIFTWOOD });
      }
      for (const h of [0.86, 0.36]) y.block(0.66, 0.055, 0.075, woodDark, [0, h, 0], { tint: DRIFTWOOD });
      y.at([0, 0.885, 0], 0, () => y.gable(0.56, 0.2, 0.09, st.roof, { eave: 0.05, verge: 0.06, board: st.trim, flare: 0.1 }));
      for (const [x, h] of [[-0.07, 0.6], [0.115, 0.66]] as const) y.block(0.03, 0.03, 0.1, mats.ironDark, [x, h, 0]);
    });
    const show = new THREE.Group();
    show.position.set(wheelX, DECK, wheelZ);
    show.rotation.y = -0.25;
    works.add(show);
    const inner = new THREE.Group();
    inner.position.set(-0.085, 0.61, 0.05);
    show.add(inner);
    train(inner, [{ teeth: 24, from: 0, toward: 0, tint: BRASS, spokes: 6 }, { teeth: 12, from: 0, toward: 0.32, tint: BRONZE, spokes: 4 }, { teeth: 9, from: 1, toward: 1.9, tint: BRASS, spokes: 3 }], 0.0125);
  }
  if (level === 1) {
    pendulum.position.set(wheelX, DECK + 0.34, wheelZ);
    pendulum.rotation.y = -0.25;
    swing(0.24, 0.05);
  } else {
    // The going train runs on the outside of the tower.
    const side = new THREE.Group();
    works.add(side);
    side.position.set(tx + tw / 2 + (level === 2 ? 0.035 : 0.05), DECK + (level === 2 ? 0.6 : 0.62), tz - 0.02);
    side.rotation.y = Math.PI / 2;
    train(side, [{ teeth: 26, from: 0, toward: 0, tint: BRASS, spokes: 6 }, { teeth: 13, from: 0, toward: 0.75, tint: BRONZE, spokes: 4 }, { teeth: 10, from: 0, toward: 2.5, tint: BRASS, spokes: 3 }, ...(level >= 3 ? [{ teeth: 18, from: 1, toward: 1.95, tint: BRASS, spokes: 5 }] : [])], level === 2 ? 0.0125 : 0.0145);
    pendulum.position.set(tx, DECK + (level === 2 ? 0.62 : 0.72), tz + tw / 2 + 0.03);
    swing(level === 2 ? 0.3 : 0.38, 0.055);
  }

  // --- Hands, bells, citizens ------------------------------------------------------------------------------
  const hands: { minute: THREE.Mesh; hour: THREE.Mesh }[] = [];
  if (level >= 2) {
    const clock = new THREE.Group();
    clock.name = "craft-clock-hands";
    clock.userData.animated = true;
    clock.position.set(tx, DECK + dialY, tz);
    const long = sheetOf([[-0.008, -0.05], [0.008, -0.05], [0.007, dialR * 0.45], [0.014, dialR * 0.6], [0, dialR * 0.83], [-0.014, dialR * 0.6], [-0.007, dialR * 0.45]], { thick: 0.008 });
    const short = sheetOf([[-0.01, -0.035], [0.01, -0.035], [0.009, dialR * 0.24], [0.026, dialR * 0.36], [0, dialR * 0.55], [-0.026, dialR * 0.36], [-0.009, dialR * 0.24]], { thick: 0.008 });
    for (let i = 0; i < 4; i++) {
      const side = new THREE.Group();
      side.rotation.y = (i * Math.PI) / 2;
      clock.add(side);
      const minute = colored(mats, long, NIGHT), hour = colored(mats, short, NIGHT);
      minute.position.z = tw / 2 + 0.058;
      hour.position.z = tw / 2 + 0.047;
      side.add(minute, hour);
      hands.push({ minute, hour });
    }
    group.add(clock);
  }
  let toll: THREE.Mesh | null = null;
  if (level >= 3) {
    toll = brass(mats, bell(0.115), [0.95, 0.72, 0.5]);
    toll.name = "craft-bell";
    toll.userData.animated = true;
    toll.position.set(tx, DECK + bellY, tz);
    group.add(toll);
  }
  const citizens: { it: Automaton; x: number; phase: number }[] = [];
  if (level >= 3) for (const [who, x, phase, name] of [[choice, -0.15, 0, "craft-automaton-lead"], [1 - choice, 0.15, 1.7, "craft-automaton-partner"]] as const) {
    const it = buildAutomatonRig(mats, who as 0 | 1, name);
    it.rig.position.set(tx + x, DECK + BALCONY + 0.02, tz + tw / 2 + 0.17);
    group.add(it.rig);
    citizens.push({ it, x: tx + x, phase });
  }

  // --- Flag, orrery, skiff --------------------------------------------------------------------------------------
  let pennant: THREE.Mesh | null = null;
  if (level === 2 || level === 3) {
    y.at([tx, DECK + top, tz], 0, () => { y.turned([[0.014, -0.05], [0.009, 0.36], [0, 0.37]], cream, [0, 0, 0], { sides: 7 }); y.add(puff(0.022, 0.022, 0.022, 8, 6), mats.gold, { pos: [0, 0.38, 0], tint: BRASS, uv: "keep" }); });
    pennant = flag(0.3, 0.14, st.cloth, mats);
    pennant.name = "craft-guild-flag";
    pennant.userData.animated = true;
    pennant.position.set(tx, DECK + top + 0.27, tz);
    group.add(pennant);
  }
  let orrery: THREE.Group | null = null, skiff: THREE.Group | null = null;
  if (level === 4) {
    orrery = new THREE.Group();
    orrery.name = "craft-spire-orrery";
    orrery.userData.animated = true;
    orrery.position.set(tx, DECK + top, tz);
    const o = new Yard(mats, 8);
    o.turned([[0.011, -0.04], [0.008, 0.13], [0, 0.14]], mats.gold, [0, 0, 0], { sides: 7, tint: BRASS });
    o.add(puff(0.048, 0.048, 0.048, 12, 8), mats.gold, { pos: [0, 0.17, 0], uv: "keep" });
    if (choice === 0) for (let i = 0; i < 10; i++) { const a = (i / 10) * TURN; o.add(sheetOf([[-0.013, 0.05], [0.013, 0.05], [0, i % 2 ? 0.1 : 0.086]], { thick: 0.008 }), mats.gold, { pos: [0, 0.17, 0], rot: [0, 0, a], uv: "keep" }); }
    for (const [r, tilt, size, color, a] of [[0.13, 0.12, 0.018, 0x9c5a3a, 0.6], [0.185, -0.2, 0.025, 0x3b74b8, 2.7], [0.245, 0.1, 0.03, 0xd9b27a, 4.6]] as const) {
      o.at([0, 0.17, 0], [tilt, 0, tilt * 0.6], () => {
        o.ring(r, 0.0042, mats.gold, [0, 0, 0], [Math.PI / 2, 0, 0], BRASS, 28, 4);
        o.add(puff(size, size, size, 9, 7), cream, { pos: [Math.cos(a) * r, 0, Math.sin(a) * r], tint: paint(color), uv: "keep" });
      });
    }
    o.build(orrery, "craft-orrery");
    group.add(orrery);

    skiff = new THREE.Group();
    skiff.name = "craft-supply-skiff";
    skiff.userData.animated = true;
    skiff.position.set(cutX + 0.72, 0, cutZ + 0.62);
    const b = new Yard(mats, 21);
    b.at([0, 0.035, 0], -Math.PI / 2 + 0.12, () => {
      const hull = boat(b, { length: 1.02, beam: 0.42, depth: 0.23, paint: choice ? paint(0x2f5f86) : paint(0xa83a2c), band: paint(0xf2e6cc), transom: true });
      for (const [x, w] of [[-0.3, 0.34], [0.06, 0.36]] as const) b.block(0.09, 0.018, w, woodPlank, [x, 0.075, 0]);
      b.crate(-0.1, hull.deck + 0.01, 0.02, 0.15, 0.2);
      b.add(gearWheel(14, 0.0105, 0.02, 4), mats.gold, { pos: [-0.1, hull.deck + 0.15, 0.02], rot: [Math.PI / 2, 0, 0.4], tint: BRASS, uv: "keep" });
      for (const s of [-1, 1]) {
        b.add(tube([[-0.34, 0.1, s * 0.09], [0.34, 0.13, s * 0.05]], 0.0085, 5), woodPlank, { uv: "keep" });
        b.block(0.13, 0.008, 0.045, woodPlank, [-0.39, 0.098, s * 0.094]);
      }
    });
    b.build(skiff, "craft-skiff");
    group.add(skiff);
    y.rope([cutX - 0.13, DECK + 0.08, rz - 0.16], [cutX + 0.6, 0.12, rz - 0.02], 0.06, 0.009, 7);
  }

  y.build(group, "craft-static");
  settle(group);

  const phase = choice * 0.9;
  const animate = (time: number): void => {
    const t = Number.isFinite(time) ? time : 0;
    wheels.forEach((w) => {
      if (w.from < 0) w.mesh.rotation.z = t * 0.42 + phase;
      else { const last = wheels[w.from]!; w.mesh.rotation.z = meshing(last.mesh.rotation.z, last.teeth, w.toward, w.teeth); }
    });
    pendulum.rotation.z = 0.3 * Math.sin(t * 2.4 + phase);
    for (const { minute, hour } of hands) {
      minute.rotation.z = -(t * 0.65 + phase);
      hour.rotation.z = -((t * 0.65 + phase) / 12 + 0.7);
    }
    if (toll) toll.rotation.z = 0.32 * Math.sin(t * 2.4 + 0.6);
    for (const c of citizens) {
      c.it.rig.position.x = c.x + 0.035 * Math.sin(t * 1.45 + c.phase);
      animateAutomaton(c.it, t, c.phase);
    }
    if (pennant) pennant.rotation.y = 0.25 + 0.2 * Math.sin(t * 2.2 + phase) + 0.07 * Math.sin(t * 5.3);
    if (orrery) orrery.rotation.y = t * 0.5 + phase;
    if (skiff) {
      skiff.position.y = 0.016 * Math.sin(t * 1.7 + phase);
      skiff.rotation.z = 0.03 * Math.sin(t * 1.3 + phase);
      skiff.rotation.x = 0.018 * Math.cos(t * 1.1 + phase);
    }
  };
  animate(0);
  return { group, animate };
}

function colored(mats: PaintedMaterialBank, g: THREE.BufferGeometry, tint: Tint): THREE.Mesh {
  const c = g.getAttribute("color").array;
  for (let i = 0; i < c.length; i++) c[i] = tint[(i % 3) as 0 | 1 | 2];
  const mesh = new THREE.Mesh(g, mats.pennantCream);
  mesh.userData.spins = true;
  mesh.castShadow = true;
  return mesh;
}
function brass(mats: PaintedMaterialBank, g: THREE.BufferGeometry, tint: Tint): THREE.Mesh {
  const mesh = colored(mats, g, tint);
  mesh.material = mats.gold;
  return mesh;
}

/** An enamel dial with a brass bezel, facing +z at the origin. */
function dial(y: Yard, r: number, numerals = true, bezel = true): void {
  const { mats } = y;
  const face = arc(r, 28, 0, TURN).slice(0, -1);
  y.add(sheetOf(face), mats.pennantCream, { pos: [0, 0, 0.012], tint: [1.12, 1.12, 1.12], uv: "keep" });
  y.ring(r, r * 0.075, mats.gold, [0, 0, 0.012], [0, 0, 0], BRASS, 32, 6);
  if (bezel) y.ring(r * 1.13, r * 0.055, mats.pennantCream, [0, 0, 0.004], [0, 0, 0], NIGHT, 32, 5);
  if (!numerals) {
    for (let i = 0; i < 12; i++) y.add(sheetOf([[-0.0035, r * 0.68], [0.0035, r * 0.68], [0.0035, r * 0.86], [-0.0035, r * 0.86]]), mats.pennantCream, { pos: [0, 0, 0.014], rot: [0, 0, (i / 12) * TURN], tint: NIGHT, uv: "keep" });
    for (const [a, l, w] of [[-0.9, 0.62, 0.006], [0.9, 0.42, 0.009]] as const) y.add(sheetOf([[-w, 0], [w, 0], [0, r * l]]), mats.pennantCream, { pos: [0, 0, 0.016], rot: [0, 0, a], tint: NIGHT, uv: "keep" });
    return;
  }
  // Roman numerals, one stroke at a time.
  const strokes = (n: number): V2[][] => {
    const w = 0.017, out: V2[][] = [];
    const glyphs = ["I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"][n]!.split("");
    const wide = glyphs.map((g) => (g === "I" ? 0.05 : 0.1)), all = wide.reduce((a, b) => a + b, 0);
    let x = -all / 2;
    const slash = (x0: number, x1: number, k = w): void => { out.push([[x0 - k, 0.09], [x0 + k, 0.09], [x1 + k, -0.09], [x1 - k, -0.09]]); };
    glyphs.forEach((g, i) => {
      const c = x + wide[i]! / 2;
      if (g === "I") slash(c, c, w * 0.8);
      else if (g === "V") { slash(c - 0.036, c, w * 0.8); slash(c + 0.036, c, w * 0.5); }
      else { slash(c - 0.036, c + 0.036, w * 0.8); slash(c + 0.036, c - 0.036, w * 0.5); }
      x += wide[i]!;
    });
    return out;
  };
  for (let i = 0; i < 12; i++) for (const s of strokes(i)) y.at([0, 0, 0.0145], [0, 0, (-(i + 1) / 12) * TURN], () => y.add(sheetOf(s.map(([a, b]): V2 => [a * r * 1.15, (b * 1.05 + 0.76) * r])), mats.pennantCream, { tint: NIGHT, uv: "keep" }));
  y.ring(r * 0.6, r * 0.008, mats.pennantCream, [0, 0, 0.0135], [0, 0, 0], NIGHT, 28, 4);
  // A gilded rosette behind the hands.
  for (let i = 0; i < 8; i++) y.add(sheetOf([[-0.05 * r, 0.12 * r], [0, 0], [0.05 * r, 0.12 * r], [0, 0.46 * r]]), mats.gold, { pos: [0, 0, 0.0145], rot: [0, 0, (i / 8) * TURN], tint: i % 2 ? BRASS : [1, 0.95, 0.85], uv: "keep" });
  y.at([0, 0, 0.04], [Math.PI / 2, 0, 0], () => y.turned([[0.016, -0.03], [0.016, 0.026], [0.009, 0.034], [0, 0.036]], mats.gold, [0, 0, 0], { sides: 10, tint: BRASS }));
}

/** The shop window stands out from the wall and has a small copper roof. */
function bay(y: Yard, st: Style): void {
  const { mats } = y;
  const half = 0.17, wide = 0.29, out = 0.13, low = 0.17, h = 0.36;
  const p = plan([[-wide, -0.02], [-half, out], [half, out], [wide, -0.02]]);
  y.at([-0.18, 0, 0.0], 0, () => {
    y.course(p, [[0.02, -0.02], [0.02, low - 0.05], [0.04, low - 0.035], [0.04, low - 0.012], [-0.04, low]], mats.stoneMasonry, { tint: [1.02, 0.98, 0.9] });
    y.course(p, [[0, low - 0.02], [0, low + h]], mats.woodDark, { tint: [0.7, 0.7, 0.7] });
    y.course(p, [[0.012, low + h - 0.03], [0.022, low + h - 0.02], [0.022, low + h], [0.045, low + h + 0.012], [0.05, low + h + 0.03]], mats.pennantCream, { tint: st.trim });
    y.course(p, [[0.055, low + h + 0.026], [0.05, low + h + 0.036], [-0.02, low + h + 0.075], [-0.1, low + h + 0.13]], st.cap, { cap: true, tint: st.capTint });
    const lean = Math.atan2(out + 0.02, wide - half), slope = Math.hypot(out + 0.02, wide - half);
    y.at([0, low + 0.012, out + 0.004], 0, () => y.window(half * 2 - 0.035, h - 0.05, { cols: 4, rows: 4, sash: st.trim }));
    for (const s of [-1, 1]) y.at([(s * (half + wide)) / 2 + s * 0.004, low + 0.012, (out - 0.02) / 2 + 0.003], s * lean, () => y.window(slope - 0.035, h - 0.05, { cols: 2, rows: 4, sash: st.trim }));
  });
  y.at([-0.18, low + h + 0.13, 0.03], 0, () => y.awning(0.6, 0.3, 0.12, st.stripes));
}

/** Corner stones, long and short in turn. */
function quoins(y: Yard, w: number, from: number, to: number, tint: Tint): void {
  const n = Math.round((to - from) / 0.115), h = (to - from) / n;
  for (let i = 0; i < n; i++) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const [a, b] = i % 2 ? [0.15, 0.09] : [0.09, 0.15], k = 0.94 + ((i * 7 + sx * 3 + sz) % 5) * 0.03;
    y.block(a, h - 0.006, b, y.mats.pennantCream, [sx * (w / 2 + 0.012 - a / 2), from + (i + 0.5) * h, sz * (w / 2 + 0.012 - b / 2)], { tint: shade(tint, k), bevel: 0.01 });
  }
}

/** A tall niche with the swinging pendulum behind glazing bars. */
function pendulumCase(y: Yard, z: number, low: number, tall: number, st: Style): void {
  const { mats } = y;
  y.at([0, low, z], 0, () => {
    const o = archOutline(0.24, tall);
    y.add(sheetOf(o), mats.woodDark, { pos: [0, 0, 0.006], tint: [0.5, 0.45, 0.42], uv: "keep" });
    y.voussoirs([[-0.15, 0], ...arc(0.15, 12, Math.PI, 0).map(([a, b]): V2 => [a, b + tall - 0.12]), [0.15, 0]], 0.06, 0.08, mats.pennantCream, st.quoin);
    y.block(0.42, 0.04, 0.12, mats.pennantCream, [0, -0.02, 0.03], { tint: st.quoin });
  });
}

/** Level two: a half-timbered turret with a pointed hat. Returns the height of the tip. */
function turret(y: Yard, st: Style, w: number, dialY: number, r: number): number {
  const { mats } = y;
  const base = 0.16, jetty = 0.86, eave = 1.46;
  y.course(rect(w / 2, w / 2), [[0.035, -0.03], [0.035, base - 0.03], [0.05, base - 0.02], [0.05, base], [-0.02, base + 0.012]], mats.stoneDark, { tint: [1.12, 1.08, 1] });
  y.block(w, jetty - base, w, mats.plasterPlain, [0, (jetty + base) / 2, 0], { tint: st.plaster, bevel: 0.004 });
  y.block(w + 0.08, eave - jetty, w + 0.08, mats.plasterPlain, [0, (jetty + eave) / 2, 0], { tint: st.plaster, bevel: 0.004 });
  y.course(rect(w / 2, w / 2), [[0.005, jetty - 0.05], [0.02, jetty - 0.045], [0.05, jetty - 0.01], [0.062, jetty], [0.062, jetty + 0.03], [0.04, jetty + 0.035]], mats.woodDark, { tint: DRIFTWOOD });
  const h2 = w / 2 - 0.024, H = (w + 0.08) / 2;
  for (let i = 0; i < 4; i++) y.at([0, 0, 0], (i * Math.PI) / 2, () => {
    y.at([0, 0, w / 2], 0, () => {
      y.timber([[-h2, base, -h2, jetty], [h2, base, h2, jetty], ...(i === 0 || i === 1 ? [] : [[-h2, 0.5, h2, 0.5], [-h2 + 0.03, base + 0.03, h2 - 0.03, 0.48]] as [number, number, number, number][])]);
      if (i === 2) y.at([0, 0.56, 0.01], 0, () => y.window(0.17, 0.2, { cols: 2, rows: 2, sash: st.trim, sill: mats.woodDark }));
    });
    y.at([0, 0, H], 0, () => {
      y.timber([[-H + 0.026, jetty, -H + 0.026, eave], [H - 0.026, jetty, H - 0.026, eave], [-H, eave - 0.025, H, eave - 0.025], [-H + 0.04, jetty + 0.05, -H + 0.13, eave - 0.04, 0.036], [H - 0.04, jetty + 0.05, H - 0.13, eave - 0.04, 0.036]]);
      y.at([0, dialY, 0.004], 0, () => dial(y, r));
    });
  });
  pendulumCase(y, w / 2, 0.24, 0.5, st);
  y.at([0, eave - 0.01, 0], 0, () => y.hipped(H, H, 0.66, st.roof, { eave: 0.12, flare: 0.42, board: st.trim }));
  y.turned(flowing([[0.05, 0.6], [0.056, 0.68], [0.024, 0.72], [0.04, 0.77], [0.012, 0.84]], 2), st.cap, [0, eave, 0], { sides: 10, smooth: true, tint: st.capTint });
  return eave + 0.82;
}

const BALCONY = 0.92;

/** Levels three and four: masonry, clockwork citizens, dials on four sides, bells and a spire. */
function tower(y: Yard, st: Style, w: number, dialY: number, r: number, grand: boolean, choice: 0 | 1): number {
  const { mats } = y;
  const { stoneMasonry: stone, pennantCream: cream, woodDark } = mats;
  const half = w / 2, base = 0.2, cornice = 1.98;
  const square = rect(half, half);
  y.course(square, [[0.06, -0.04], [0.06, base - 0.06], [0.045, base - 0.045], [0.045, base - 0.015], [0, base]], mats.stoneDark, { tint: [1.1, 1.06, 1] });
  y.block(w, cornice - base + 0.1, w, stone, [0, (cornice + base) / 2, 0], { tint: st.tower, tile: st.towerTile, bevel: 0.004 });
  quoins(y, w, base, BALCONY - 0.12, st.quoin);
  quoins(y, w, BALCONY + 0.06, cornice - 0.03, st.quoin);
  const moulding = (at: number, out: number): readonly V2[] => [[0, at - 0.06], [out * 0.4, at - 0.05], [out * 0.45, at - 0.02], [out, at], [out, at + 0.032], [out * 0.8, at + 0.042], [-0.01, at + 0.05]];
  y.course(square, moulding(BALCONY - 0.03, 0.045), cream, { tint: st.quoin });
  y.course(square, moulding(cornice, 0.08), cream, { tint: st.quoin });
  for (let i = 0; i < 4; i++) for (let k = 0; k < 7; k++) y.at([0, cornice - 0.02, 0], (i * Math.PI) / 2, () => y.block(0.036, 0.034, 0.04, cream, [-half + 0.06 + (k * (w - 0.12)) / 6, 0, half + 0.036], { tint: st.quoin, bevel: 0.006 }));

  for (let i = 0; i < 4; i++) y.at([0, 0, 0], (i * Math.PI) / 2, () => y.at([0, 0, half], 0, () => {
    y.at([0, dialY, 0.004], 0, () => dial(y, r));
    if (i === 0) return;
    // Windows light the stairs. The wheels run on the right-hand side.
    y.at([0, 1.03, 0.004], 0, () => y.window(0.17, 0.24, { cols: 2, rows: 3, arch: true, frame: cream, frameTint: st.quoin, sill: stone, sash: st.trim }));
    if (i !== 1) y.at([0, 0.38, 0.004], 0, () => y.window(0.18, 0.3, { cols: 2, rows: 3, arch: true, frame: cream, frameTint: st.quoin, sill: stone, sash: st.trim }));
    else {
      y.add(sheetOf(arc(0.285, 30, 0, TURN).slice(0, -1)), woodDark, { pos: [0.02, 0.62, 0.005], tint: [0.55, 0.5, 0.46], uv: "keep" });
      y.ring(0.29, 0.024, cream, [0.02, 0.62, 0.006], [0, 0, 0], st.quoin, 32, 6);
    }
  }));
  pendulumCase(y, half, 0.24, 0.52, st);

  // The stage of the clockwork citizens.
  y.at([0, BALCONY, half], 0, () => {
    for (const x of [-0.3, 0, 0.3]) y.bracket(x, 0.3, 0.2, woodDark, DRIFTWOOD, 0.045);
    y.planks([[-0.37, 0], [0.37, 0], [0.37, 0.33], [-0.37, 0.33]], 0.02, { board: 0.082, rim: 0.05 });
    const rail = { h: 0.17, wood: true, step: 0.062, sides: 6, tint: st.trim, railTint: st.door };
    y.balustrade([-0.345, 0.02, 0.305], [0.345, 0.02, 0.305], { ...rail, posts: true });
    for (const x of [-0.345, 0.345]) y.balustrade([x, 0.02, 0.02], [x, 0.02, 0.29], rail);
    for (const x of [-0.16, 0.16]) y.at([x, 0.02, 0.0], 0, () => {
      y.add(sheetOf(archOutline(0.2, 0.4)), woodDark, { pos: [0, 0, 0.005], tint: [0.35, 0.3, 0.28], uv: "keep" });
      y.voussoirs([[-0.12, 0], ...arc(0.12, 10, Math.PI, 0).map(([a, b]): V2 => [a, b + 0.3]), [0.12, 0]], 0.042, 0.05, cream, st.quoin);
      for (const s of [-1, 1]) y.at([s * 0.1, 0, 0.01], s * -1.25, () => y.painted(0.085, 0.3, 0.014, st.door, [-s * 0.045, 0.15, 0]));
    });
  });

  // Open bell chamber.
  const b0 = cornice + 0.05, tall = 0.46, bw = w - 0.06;
  for (let i = 0; i < 4; i++) y.at([0, b0, 0], (i * Math.PI) / 2, () => {
    y.add(archWall(bw, tall, bw - 0.24, tall - 0.07, 0.09), stone, { pos: [0, 0, bw / 2 - 0.045], tint: st.tower, tile: st.towerTile });
    y.at([0, 0, bw / 2 + 0.002], 0, () => {
      y.add(bar(arc(bw / 2 - 0.1, 14).map(([a, b]): V2 => [a, b + tall - 0.07 - (bw / 2 - 0.12)]), 0.036, 0.03), cream, { tint: st.quoin, uv: "keep" });
      y.balustrade([-bw / 2 + 0.12, 0, -0.05], [bw / 2 - 0.12, 0, -0.05], { h: 0.13, step: 0.062, sides: 6, wood: true, tint: st.trim });
    });
  });
  y.block(bw - 0.1, 0.02, bw - 0.1, mats.woodDark, [0, b0 + 0.01, 0], { tint: DRIFTWOOD });
  y.block(0.06, 0.06, bw - 0.06, woodDark, [0, 2.42 + 0.045, 0], { tint: DRIFTWOOD });
  const eave = b0 + tall;
  y.course(rect(bw / 2, bw / 2), [[-0.01, eave - 0.05], [0.02, eave - 0.04], [0.03, eave - 0.01], [0.075, eave + 0.012], [0.075, eave + 0.04], [-0.02, eave + 0.05]], cream, { tint: st.quoin });

  if (!grand) {
    y.at([0, eave + 0.03, 0], 0, () => y.hipped(bw / 2, bw / 2, 0.78, st.roof, { eave: 0.08, flare: 0.4, board: st.trim }));
    y.turned(flowing([[0.046, 0.72], [0.054, 0.8], [0.022, 0.85], [0.038, 0.9], [0.012, 0.98]], 2), st.cap, [0, eave + 0.03, 0], { sides: 10, smooth: true, tint: st.capTint });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) y.turned(flowing([[0.02, 0], [0.038, 0.03], [0.014, 0.07], [0.028, 0.11], [0.008, 0.17], [0, 0.18]], 2), cream, [sx * (bw / 2 + 0.03), eave + 0.045, sz * (bw / 2 + 0.03)], { sides: 8, smooth: true, tint: st.quoin });
    return eave + 0.98;
  }
  // A welsh bonnet: a copper skirt, a lit lantern and an onion.
  const skirt = Array.from({ length: 7 }, (_, i): V2 => { const f = i / 6; return [0.05 - (bw / 2 - 0.11) * (1 - (1 - f) ** 1.9) - 0.01, eave + 0.05 + 0.2 * f ** 1.5 + 0.04 * f]; });
  y.course(chamfered(bw / 2, bw / 2, 0.06), skirt, st.cap, { smooth: true, tint: st.capTint });
  const l0 = eave + 0.25;
  y.course(polygon(0.17, 8), [[0.03, l0 - 0.02], [0.03, l0 + 0.02], [0, l0 + 0.03], [0, l0 + 0.05]], cream, { cap: true, tint: st.quoin });
  y.course(polygon(0.14, 8), [[0, l0 + 0.05], [0, l0 + 0.25]], mats.windowGlow, { uv: "lit", tint: [0.5, 0.75, 1] });
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * TURN;
    y.turned([[0.024, 0], [0.024, 0.02], [0.014, 0.03], [0.012, 0.18], [0.022, 0.2], [0.022, 0.215]], cream, [Math.sin(a) * 0.155, l0 + 0.045, Math.cos(a) * 0.155], { sides: 7, tint: st.trim });
  }
  y.course(polygon(0.17, 8), [[-0.03, l0 + 0.24], [0.02, l0 + 0.25], [0.035, l0 + 0.27], [0.03, l0 + 0.285]], cream, { tint: st.quoin });
  const onion = flowing([[0.2, 0], [0.165, 0.03], [0.195, 0.1], [0.2, 0.16], [0.14, 0.26], [0.066, 0.34], [0.03, 0.43], [0.016, 0.52]], 3);
  y.turned(onion, st.cap, [0, l0 + 0.28, 0], { sides: 24, smooth: true, tint: st.capTint });
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TURN; y.add(tube(onion.map(([q, h]): V3 => [Math.sin(a) * (q + 0.002), h, Math.cos(a) * (q + 0.002)]), 0.006, 4), choice ? mats.gold : st.cap, { pos: [0, l0 + 0.28, 0], tint: choice ? BRASS : [0.8, 0.8, 0.8], uv: "keep" }); }
  y.turned(flowing([[0.016, 0.5], [0.036, 0.53], [0.012, 0.57]], 2), mats.gold, [0, l0 + 0.28, 0], { sides: 10, smooth: true, tint: BRASS });
  return l0 + 0.28 + 0.57;
}

/** A workbench with half-finished clocks. */
function bench(y: Yard, st: Style, x: number, z: number): void {
  const { mats } = y;
  y.at([x, DECK, z], Math.PI / 2, () => {
    y.block(0.62, 0.035, 0.24, mats.woodPlank, [0, 0.25, 0]);
    for (const sx of [-1, 1]) { for (const s of [-1, 1]) y.block(0.04, 0.24, 0.04, mats.woodDark, [sx * 0.26, 0.12, s * 0.08], { tint: DRIFTWOOD }); y.block(0.035, 0.03, 0.2, mats.woodDark, [sx * 0.26, 0.08, 0], { tint: DRIFTWOOD }); }
    // A mantel clock, a wheel and a vice.
    y.at([-0.18, 0.268, 0], 0.15, () => {
      y.painted(0.13, 0.03, 0.08, st.door, [0, 0.015, 0]);
      y.add(sheetOf(archOutline(0.105, 0.15), { thick: 0.055 }), mats.pennantCream, { pos: [0, 0.03, -0.028], tint: st.door, uv: "keep" });
      y.at([0, 0.105, 0.028], 0, () => dial(y, 0.036, false, false));
    });
    y.add(gearWheel(18, 0.0085, 0.016, 5), mats.gold, { pos: [0.05, 0.277, 0.01], rot: [Math.PI / 2, 0, 0], tint: BRASS, uv: "keep" });
    y.add(gearWheel(10, 0.0085, 0.016, 3), mats.gold, { pos: [0.18, 0.277, 0.05], rot: [Math.PI / 2, 0, 0.3], tint: BRONZE, uv: "keep" });
    y.block(0.05, 0.05, 0.09, mats.ironDark, [0.24, 0.29, -0.03]);
  });
}

/** The brass foundry leans against the workshop. */
function forge(y: Yard, wall: number, z: number): void {
  const { mats } = y;
  y.at([wall, DECK, z], -Math.PI / 2, () => {
    // Here +z points away from the workshop, and x runs along it.
    const long = 0.8, deep = 0.5;
    for (const s of [-1, 1]) {
      y.beam([s * (long / 2 - 0.03), 0, deep - 0.04], [s * (long / 2 - 0.03), 0.47, deep - 0.04], 0.05, 0.05, mats.woodDark, DRIFTWOOD);
      y.beam([s * (long / 2 - 0.03), 0.32, deep - 0.04], [s * (long / 2 - 0.17), 0.46, deep - 0.04], 0.034, 0.034, mats.woodDark, DRIFTWOOD);
      y.beam([s * (long / 2 - 0.03), 0.6, 0.02], [s * (long / 2 - 0.03), 0.46, deep + 0.05], 0.042, 0.042, mats.woodDark, DRIFTWOOD);
    }
    y.block(long, 0.05, 0.05, mats.woodDark, [0, 0.475, deep - 0.04], { tint: DRIFTWOOD });
    const rows: V2[] = [];
    for (let i = 0; i < 7; i++) { const a = 1 - i / 7, b = 1 - (i + 1) / 7; rows.push([(deep + 0.1) * a, 0.65 - 0.19 * a], [(deep + 0.1) * a, 0.664 - 0.19 * a], [(deep + 0.1) * b, 0.652 - 0.19 * b]); }
    y.add(draped(rows, -long / 2 - 0.07, long / 2 + 0.07), mats.roofShingle, { uv: "keep" });
    // Hearth with embers below a hood.
    y.at([-0.2, 0, 0.17], 0, () => {
      y.block(0.32, 0.22, 0.28, mats.stoneMasonry, [0, 0.11, 0], { tint: BRICK, tile: 1.9 });
      y.block(0.35, 0.03, 0.31, mats.pennantCream, [0, 0.232, 0], { tint: CARVED });
      y.add(puff(0.1, 0.035, 0.09, 9, 5, 2, 0.2), mats.pennantCream, { pos: [0, 0.25, 0.01], tint: [1.5, 0.42, 0.08], uv: "keep" });
      y.course(rect(0.15, 0.13), [[0, 0.42], [0.014, 0.42], [0.014, 0.45], [-0.075, 0.6]], mats.copperPatina, { tint: BRONZE });
      y.block(0.13, 0.62, 0.13, mats.stoneMasonry, [0, 0.82, -0.04], { tint: BRICK, tile: 1.9 });
      y.course(rect(0.065, 0.065), [[0, 1.1], [0.018, 1.115], [0.018, 1.145], [0.004, 1.16]], mats.pennantCream, { cap: true, tint: CARVED, pos: [0, 0, -0.04] });
    });
    // Anvil on a block of oak.
    y.at([0.17, 0, 0.32], 0.5, () => {
      y.turned([[0.07, 0], [0.066, 0.13], [0.058, 0.138], [0, 0.138]], mats.bark, [0, 0, 0], { sides: 10, tint: [1.6, 1.5, 1.4] });
      y.block(0.075, 0.022, 0.06, mats.ironDark, [0, 0.15, 0]);
      y.block(0.042, 0.05, 0.036, mats.ironDark, [0, 0.18, 0]);
      y.block(0.12, 0.036, 0.05, mats.ironDark, [0, 0.215, 0]);
      y.at([0.06, 0.218, 0], [0, 0, -Math.PI / 2], () => y.turned([[0.02, 0], [0.014, 0.04], [0, 0.075]], mats.ironDark, [0, 0, 0], { sides: 8 }));
    });
    // Tongs and hammers on the wall.
    for (let i = 0; i < 4; i++) y.beam([0.05 + i * 0.08, 0.28, 0.03], [0.05 + i * 0.08, 0.42, 0.03], 0.01, 0.012, i % 2 ? mats.ironDark : mats.woodPlank);
    y.block(0.34, 0.02, 0.02, mats.woodDark, [0.17, 0.43, 0.025]);
    y.add(gearWheel(16, 0.012, 0.02, 5), mats.gold, { pos: [0.31, 0.1, 0.44], rot: [-0.25, 0.3, 0], tint: BRONZE, uv: "keep" });
  });
}

// ---------------------------------------------------------------------------------------------
// Clockwork citizens
// ---------------------------------------------------------------------------------------------

interface Automaton { rig: THREE.Group; figure: VillagerRig; strikes: boolean }

/** A clockwork citizen on a brass pedestal, with a winding key in the back. */
function buildAutomatonRig(mats: PaintedMaterialBank, choice: 0 | 1, name: string): Automaton {
  const rig = new THREE.Group();
  rig.name = name;
  rig.userData.animated = true;
  const b = new Yard(mats, 3);
  b.turned([[0.1, 0], [0.1, 0.012], [0.088, 0.02], [0.088, 0.038], [0.094, 0.044], [0.094, 0.054], [0, 0.056]], mats.gold, [0, 0, 0], { sides: 20, tint: BRASS });
  b.at([0, 0.29, -0.075], [-Math.PI / 2, 0, 0], () => {
    b.turned([[0.007, 0], [0.007, 0.05]], mats.gold, [0, 0, 0], { sides: 6, tint: BRASS });
    for (const side of [-1, 1]) b.ring(0.02, 0.006, mats.gold, [side * 0.021, 0.062, 0], [0, 0, 0], BRASS, 12, 5);
  });
  b.build(rig, `${name}-base`);

  // The smith strikes the hour. The stargazer lifts an astrolabe.
  const strikes = choice === 0;
  const figure = createVillager3D(mats, strikes ? 0x96693f : 0x4d617c, strikes ? 0x6b5e4e : 0x4c535b, strikes
    ? { garmentStyle: "apron", hatStyle: "flatcap", beard: "beard", neckwear: "kerchief", shirtColor: 0xb0543e, seed: 811, scale: 0.6, closeUp: true }
    : { garmentStyle: "coat", hatStyle: "bowler", beard: "whiskers", old: true, neckwear: "cravat", accentColor: 0x9c7434, seed: 812, scale: 0.6, closeUp: true });
  figure.group.position.y = 0.056;
  const held = new Yard(mats, 4);
  if (strikes) {
    held.beam([0, FIGURE.hand, -0.02], [0, FIGURE.hand, 0.21], 0.02, 0.02, mats.woodPlank);
    held.block(0.05, 0.1, 0.055, mats.gold, [0, FIGURE.hand, 0.21], { tint: BRASS });
  } else {
    held.at([0, FIGURE.hand - 0.08, 0.05], 0, () => {
      held.ring(0.075, 0.009, mats.gold, [0, 0, 0], [0, 0, 0], BRASS, 20, 5);
      held.ring(0.055, 0.006, mats.gold, [0, 0, 0], [0.5, 1.1, 0], BRASS, 16, 4);
      held.add(puff(0.02, 0.02, 0.02, 8, 6), mats.pennantCream, { tint: paint(0x3b74b8), uv: "keep" });
    });
  }
  held.build(figure.rightArm, `${name}-tool`);
  rig.add(figure.group);
  return { rig, figure, strikes };
}

/** Clockwork moves in ticks: it hurries to each pose and rests there. */
const tick = (t: number): number => {
  const step = Math.floor(t), f = Math.min(1, (t - step) * 2.6);
  return step + f * f * (3 - 2 * f);
};

function animateAutomaton({ rig, figure, strikes }: Automaton, t: number, phase: number): void {
  rig.rotation.y = 0.36 * Math.sin(tick(t * 1.6 + phase) * 1.1);
  if (strikes) {
    // Up slowly, down fast
    const beat = (((t * 0.8 + phase) % 1) + 1) % 1;
    const lift = beat < 0.72 ? Math.sin((beat / 0.72) * Math.PI * 0.5) : Math.cos(((beat - 0.72) / 0.28) * Math.PI * 0.5);
    figure.rightArm.rotation.set(-0.7 - 1.5 * lift, 0, 0.04);
    figure.leftArm.rotation.set(-0.5 - 0.25 * lift, 0, -0.1);
    figure.body.rotation.x = 0.16 - 0.2 * lift;
    figure.head.rotation.x = 0.1 - 0.16 * lift;
  } else {
    const turn = tick(t * 1.2 + phase);
    figure.rightArm.rotation.set(-1.9 + 0.22 * Math.sin(turn * 1.7), 0, 0.46);
    figure.leftArm.rotation.set(-0.35 + 0.3 * Math.sin(turn * 2.3), 0, -0.16);
    figure.body.rotation.x = -0.05;
    figure.head.rotation.set(-0.22, 0.3 * Math.sin(turn * 1.3), 0);
  }
}
