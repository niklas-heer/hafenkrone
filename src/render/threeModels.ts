import { sampleWaveY } from "./threeWaves.ts";
import { START_HOUR } from "../engine/calendar.ts";
import { merchantMooring, quayGeometry, quayLanding } from "./threeQuay.ts";
import { harborModel } from "./threeHarbor.ts";
import * as THREE from "#island-scene";
import type { BuildingType, CitizenTier, Facing, GoodType } from "../engine/types.ts";
import { buildGarden3D } from "./threeGardens.ts";
import { buildDiscovery3D } from "./threeDiscoveries.ts";
import { StaticMeshBuilder } from "./threeIndustryGeo.ts";
import {
  createDoorFittings,
  createFanRosette,
  createFlowerBox,
  createGuildSign,
  createKontorCraft,
  trimShutters,
} from "./threeCraft.ts";
import { createShowGable, houseLook, mirrorPlan, tint } from "./threeHouseLooks.ts";
import {
  createArchedPortal,
  createBellSpire,
  createBillowingSail,
  createBracedCrate,
  createClimbingVine,
  createCurvedBoatHull,
  createCurvedGableRoof,
  createDormer,
  createDrapedAwning,
  createFramedWindow,
  createHippedRoof,
  createRopeLine,
  createStavedBarrel,
  createSteppedChimney,
  createSwallowtailFlag,
  createTimberFrameTrim,
  createWallLantern,
  makeMesh,
} from "./threeModelParts.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";
import {
  animateCarpenterWork,
  animateCarrierPush,
  animateFisherWork,
  animatePatrolVillager,
  animateWoodcutterWork,
  createVillager3D,
  type PatrolStop,
  type VillagerOptions,
  type VillagerRig,
  type VillagerRole,
} from "./threeWorkers.ts";

export { createVillager3D, type VillagerOptions, type VillagerRig, type VillagerRole };

export interface AnimatedModel {
  /** Local pools of warm light, retained when the architecture is batched. */
  lanterns?: readonly THREE.Vector3[];
  group: THREE.Group;
  animate: (timeSec: number, islandHour?: number) => void;
}

function createSmokeEmitter(
  originX: number,
  originY: number,
  originZ: number,
  phaseOffsetSec = 0,
): AnimatedModel {
  const group = new THREE.Group();
  group.userData.smokeEmitter = {
    originX,
    originY,
    originZ,
    count: 4,
    color: 0xf7f2e6,
    maxRise: 1.15,
    baseRadius: 0.095,
    maxOpacity: 0.44,
    speed: 0.42,
    phaseOffset: phaseOffsetSec * 0.42,
    kind: "house",
  };
  const puffs: THREE.Mesh[] = [];
  // The renderer releases these puffs and draws its shared smoke pool instead.
  const geo = new THREE.IcosahedronGeometry(0.095, 0);
  for (let i = 0; i < 4; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xf7f2e6,
      transparent: true,
      opacity: 0.48,
      roughness: 1,
      depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.userData.ignorePick = true;
    group.add(m);
    puffs.push(m);
  }
  group.userData.releaseSmoke = () => {
    geo.dispose();
    for (const p of puffs) (p.material as THREE.Material).dispose();
    group.clear();
    puffs.length = 0;
  };
  return {
    group,
    animate(timeSec: number) {
      for (let i = 0; i < puffs.length; i++) {
        const phase = (timeSec * 0.42 + i * 0.25) % 1;
        const p = puffs[i]!;
        p.position.set(
          originX + Math.sin(phase * 4.6 + i) * 0.13 + phase * 0.08,
          originY + phase * 1.15,
          originZ + Math.cos(phase * 3.8 + i) * 0.09,
        );
        const s = 0.5 + phase * 1.45;
        p.scale.set(s * 1.1, s * 0.88, s);
        (p.material as THREE.MeshStandardMaterial).opacity = Math.sin(phase * Math.PI) * 0.44;
      }
    },
  };
}

// --- Building Models (Warm Historic Hanseatic Architecture + Living Workers) ---

/** Coast-facing layout for a fishery: built facing local +Z, turned toward real water. */
export interface FisheryModelLayout {
  /** Local X of the adjacent water tile where the rowboat moors (-0.5, 0 or 0.5). */
  boatAlong: number;
  /** Water surface height in the model's local frame. */
  waterLocalY: number;
  /** False when no adjacent water exists (for example an invalid placement preview). */
  hasWater: boolean;
}

/** Simple charming placeholder building for unknown/externally-wired industry types. */
function buildPlaceholderBuilding3D(mats: PaintedMaterialBank): AnimatedModel {
  const g = new THREE.Group();
  const base = makeMesh(new THREE.BoxGeometry(1.4, 0.35, 1.3), mats.stoneMasonry, true, true);
  base.position.y = 0.175;
  const body = makeMesh(new THREE.BoxGeometry(1.46, 0.68, 1.36), mats.plasterFachwerk, true, true);
  body.position.y = 0.69;
  const roof = createCurvedGableRoof(1.5, 1.4, 0.72, mats.roofTerracotta, mats.plasterPlain, mats.woodDark);
  roof.position.y = 1.03;
  g.add(base, body, roof);
  return { group: g, animate: () => {} };
}

/**
 * Maps canonical engine Facing (0=south/+z, 1=east/+x, 2=north/-z, 3=west/-x)
 * to Three.js Y-axis rotation so a model built facing local +Z faces that cardinal direction.
 */
export function facingToYaw(facing: Facing): number {
  return (facing & 3) * (Math.PI / 2);
}

export function buildBuilding3D(
  type: BuildingType,
  tier: CitizenTier,
  mats: PaintedMaterialBank,
  seedId: number,
  fisheryLayout?: FisheryModelLayout,
  shoreTurn: Facing = 0,
): AnimatedModel {
  switch (type) {
    case "kontor":
      return buildKontor3D(mats, shoreTurn);
    case "house":
      return buildHouse3D(tier, mats, seedId);
    case "woodcutter":
      return buildWoodcutter3D(mats, seedId);
    case "fishery":
      return buildFishery3D(mats, seedId, fisheryLayout, shoreTurn);
    case "sheep_farm":
      return buildSheepFarm3D(mats, seedId);
    case "weaver":
      return buildWeaver3D(mats, seedId);
    case "market":
      return buildMarket3D(mats, seedId);
    case "chapel":
      return buildChapel3D(mats);
    case "fire_station":
      return buildFireStation3D(mats);
    case "healer":
      return buildHealer3D(mats);
    case "road":
      return { group: new THREE.Group(), animate: () => {} };
    default: {
      const discovery = buildDiscovery3D(type, mats, seedId) ?? buildGarden3D(type, mats, seedId);
      if (discovery) return discovery;
      return buildPlaceholderBuilding3D(mats);
    }
  }
}

interface KontorQuayLayout {
  pivot: readonly [number, number];
  crane: readonly [number, number];
  crate: readonly [number, number];
  barrels: readonly [readonly [number, number], readonly [number, number]];
  rolls: readonly [readonly [number, number, number], readonly [number, number, number]];
  buntingLeft: readonly [number, number, number];
  buntingRight: readonly [number, number, number];
  master: {
    axis: "x" | "z";
    baseX: number;
    baseZ: number;
    span: number;
  };
}

/**
 * Per-orientation land-side placement on the fixed 3x3 Kontor quay.
 * Facing 0 preserves the original south-facing harbor composition verbatim;
 * turned orientations keep the warehouse, awning, crane, cargo and harbor master
 * clear of the fixed seaward bollards, fenders, lantern post and moored skiff.
 */
const KONTOR_QUAY_LAYOUTS: Record<Facing, KontorQuayLayout> = {
  0: {
    pivot: [-0.2, -0.35],
    crane: [0.95, 0.55],
    crate: [-0.94, 0.74],
    barrels: [
      [-0.46, 0.94],
      [-0.18, 0.98],
    ],
    rolls: [
      [-1.04, 0.28, 0.18],
      [-1.04, 0.1, -0.1],
    ],
    buntingLeft: [-0.56, 2.36, 0.51],
    buntingRight: [0.16, 2.36, 0.51],
    master: { axis: "x", baseX: 0.85, baseZ: 0.98, span: 0.18 },
  },
  1: {
    pivot: [-0.22, -0.2],
    crane: [1.04, 0.8],
    crate: [-0.84, 0.96],
    barrels: [
      [-0.48, 0.98],
      [0.56, 0.98],
    ],
    rolls: [
      [-1.1, 0.56, Math.PI / 2 + 0.1],
      [-1.26, 0.56, Math.PI / 2 - 0.08],
    ],
    buntingLeft: [-0.82, 2.15, 0.87],
    buntingRight: [0.38, 2.15, 0.87],
    master: { axis: "x", baseX: 0.02, baseZ: 0.95, span: 0.2 },
  },
  2: {
    pivot: [-0.2, -0.05],
    crane: [1.04, 0.8],
    crate: [-0.82, 0.94],
    barrels: [
      [0.3, 0.98],
      [0.58, 0.96],
    ],
    rolls: [
      [1.06, -0.82, 0.14],
      [1.06, -1.0, -0.1],
    ],
    buntingLeft: [-0.78, 1.85, 0.88],
    buntingRight: [0.62, 1.85, 0.88],
    master: { axis: "z", baseX: 1.04, baseZ: -0.1, span: 0.34 },
  },
  3: {
    pivot: [-0.02, -0.22],
    crane: [1.04, 0.8],
    crate: [-0.97, 0.72],
    barrels: [
      [-0.52, 0.96],
      [0.54, 0.96],
    ],
    rolls: [
      [1.08, -0.92, Math.PI / 2 + 0.12],
      [1.24, -0.92, Math.PI / 2 - 0.08],
    ],
    buntingLeft: [-0.62, 2.15, 0.85],
    buntingRight: [0.62, 1.92, 0.98],
    master: { axis: "x", baseX: 0.0, baseZ: 0.94, span: 0.18 },
  },
};

function buildKontor3D(mats: PaintedMaterialBank, shoreTurn: Facing = 0): AnimatedModel {
  const g = new THREE.Group();
  const turn = (shoreTurn & 3) as Facing;
  const layout = KONTOR_QUAY_LAYOUTS[turn];

  g.add(makeMesh(quayGeometry(), mats.quay), quayLanding(mats));

  // Seaward timber fender pilings with horizontal rubbing wale dipping into harbor water
  const fenderGeo = new THREE.CylinderGeometry(0.062, 0.078, 1.02, 7);
  const binding = new THREE.CylinderGeometry(.067, .068, .043, 7, 1, true);
  for (const fx of [-1.25, -0.58, 0.58, 1.25]) {
    const f = makeMesh(fenderGeo, mats.woodDark, true, false);
    f.position.set(fx, 0.06, 1.48);
    const iron = makeMesh(binding, mats.copperPatina, false);
    iron.position.set(fx, .502, 1.48);
    g.add(iron);
    g.add(f);
  }
  const waleS = makeMesh(new THREE.BoxGeometry(2.72, 0.09, 0.07), mats.woodDark, true, false);
  waleS.position.set(0, 0.16, 1.49);
  g.add(waleS);

  for (const fz of [-0.9, 0.15, 1.15]) {
    const fL = makeMesh(fenderGeo, mats.woodDark, true, false);
    fL.position.set(-1.48, 0.06, fz);
    g.add(fL);
  }

  // Mooring bollards with coiled hemp ropes along the seaward apron
  const bollardPts = [
    new THREE.Vector2(0.085, 0),
    new THREE.Vector2(0.065, 0.14),
    new THREE.Vector2(0.08, 0.2),
    new THREE.Vector2(0.055, 0.24),
    new THREE.Vector2(0.001, 0.24),
  ];
  const bollardGeo = new THREE.LatheGeometry(bollardPts, 6);
  const coilGeo = new THREE.TorusGeometry(0.095, 0.022, 3, 7);
  coilGeo.rotateX(Math.PI / 2);
  for (const [bx, bz] of [
    [-1.2, 1.24],
    [-0.08, 1.26],
    [1.22, 1.22],
  ] as const) {
    const bol = makeMesh(bollardGeo, mats.stoneDark, true, false);
    bol.position.set(bx, 0.44, bz);
    g.add(bol);
    const coil = makeMesh(coilGeo, mats.ropeHemp, false, false);
    coil.position.set(bx, 0.47, bz);
    g.add(coil);
  }

  const wx = -0.2;
  const wz = -0.35;
  const arch = new THREE.Group();
  arch.name = "kontor-architecture";
  arch.position.set(layout.pivot[0], 0, layout.pivot[1]);
  arch.rotation.y = facingToYaw(turn);
  g.add(arch);

  const kontorHouse = harborModel("kontor", mats);
  kontorHouse.position.set(-wx, 0, -wz);
  arch.add(kontorHouse);
  arch.add(createKontorCraft(mats));
  const hand = (length: number, width: number, depth: number) => {
    const geometry = new THREE.BoxGeometry(width, length, 0.015);
    geometry.translate(0, length / 2, 0);
    const needle = makeMesh(geometry, mats.pennantCream, false, false);
    needle.position.set(0, 2.218, depth);
    needle.userData.animated = true;
    arch.add(needle);
    return needle;
  };
  const hourHand = hand(0.126, 0.031, 0.944);
  const minuteHand = hand(0.18, 0.02, 0.962);
  hourHand.name = "clock-hour";
  minuteHand.name = "clock-minute";
  const smoke = createSmokeEmitter(-0.62, 2.86, -0.34);
  smoke.group.name = "kontor-smoke";
  arch.add(smoke.group);

  // Draped striped canvas loading awning over the quay front bay
  const awning = createDrapedAwning(1.26, 0.58, 0.22, mats.stripeOchre, mats.woodDark, 0.56);
  awning.name = "kontor-awning";
  awning.position.set(0, 1.18, 0.68);
  arch.add(awning);

  // Warm harbor lantern post at seaward-west quay corner
  const lanternPost = makeMesh(new THREE.CylinderGeometry(0.032, 0.046, 1.24, 7), mats.woodDark, true, false);
  lanternPost.position.set(-1.24, 1.06, 1.08);
  g.add(lanternPost);
  const postBase = makeMesh(new THREE.CylinderGeometry(0.075, 0.095, 0.14, 7), mats.stoneDark, true, false);
  postBase.position.set(-1.24, 0.51, 1.08);
  g.add(postBase);
  const postLantern = createWallLantern(mats.woodDark, mats.windowGlow, mats.copperPatina, 1.25);
  postLantern.position.set(-1.24, 1.56, 1.08);
  postLantern.rotation.y = Math.PI / 2;
  g.add(postLantern);

  // Stacked braced cargo crates, staved banded barrels & rolled trade cloth bolts
  const crate1 = createBracedCrate(mats.woodPlank, mats.woodDark, 0.38);
  crate1.position.set(layout.crate[0], 0.45, layout.crate[1]);
  g.add(crate1);
  const crate2 = createBracedCrate(mats.timberLog, mats.woodDark, 0.26);
  crate2.position.set(layout.crate[0] + 0.02, 0.79, layout.crate[1] - 0.02);
  crate2.rotation.y = 0.28;
  g.add(crate2);

  const b1 = createStavedBarrel(mats.woodDark, mats.stoneDark, 0.135, 0.32);
  b1.position.set(layout.barrels[0][0], 0.45, layout.barrels[0][1]);
  const b2 = createStavedBarrel(mats.woodPlank, mats.woodDark, 0.13, 0.3);
  b2.position.set(layout.barrels[1][0], 0.45, layout.barrels[1][1]);
  g.add(b1, b2);

  const rollGeo = new THREE.CylinderGeometry(0.072, 0.072, 0.34, 8);
  rollGeo.rotateZ(Math.PI / 2);
  const rollRed = makeMesh(rollGeo, mats.pennantRed, true, false);
  rollRed.position.set(layout.rolls[0][0], 0.52, layout.rolls[0][1]);
  rollRed.rotation.y = layout.rolls[0][2];
  const rollBlue = makeMesh(rollGeo, mats.pennantBlue, true, false);
  rollBlue.position.set(layout.rolls[1][0], 0.52, layout.rolls[1][1]);
  rollBlue.rotation.y = layout.rolls[1][2];
  g.add(rollRed, rollBlue);

  // Sculpted wooden harbor jib crane with A-frame trestle, brace & swaying cargo sling
  const cranePivot = new THREE.Group();
  cranePivot.name = "kontor-crane";
  cranePivot.userData.animated = true;
  cranePivot.position.set(layout.crane[0], 0.45, layout.crane[1]);
  const craneBase = makeMesh(new THREE.CylinderGeometry(0.24, 0.3, 0.18, 8), mats.stoneDark, true, true);
  craneBase.position.y = 0.09;
  cranePivot.add(craneBase);

  const mast = makeMesh(new THREE.CylinderGeometry(0.068, 0.082, 2.05, 7), mats.woodDark, true, false);
  mast.position.y = 1.05;
  cranePivot.add(mast);

  // Diagonal trestle braces
  for (const ang of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
    const leg = makeMesh(new THREE.BoxGeometry(0.055, 0.52, 0.055), mats.woodDark, true, false);
    leg.position.set(Math.cos(ang) * 0.14, 0.32, Math.sin(ang) * 0.14);
    leg.rotation.z = Math.cos(ang) * 0.42;
    leg.rotation.x = -Math.sin(ang) * 0.42;
    cranePivot.add(leg);
  }

  const boom = makeMesh(new THREE.BoxGeometry(0.105, 0.115, 1.62), mats.woodPlank, true, false);
  boom.position.set(0, 1.46, 0.675);
  boom.rotation.x = -0.37;
  cranePivot.add(boom);

  const boomStrut = makeMesh(new THREE.BoxGeometry(0.075, 0.075, 1.09), mats.woodDark, false, false);
  boomStrut.position.set(0, 1.09, 0.345);
  boomStrut.rotation.x = -0.86;
  cranePivot.add(boomStrut);

  const sheave = makeMesh(new THREE.CylinderGeometry(.104, .104, .13, 8), mats.copperPatina, true, false);
  sheave.position.set(0, 1.737, 1.357);
  sheave.rotation.z = Math.PI / 2;
  cranePivot.add(sheave, createRopeLine(new THREE.Vector3(0, 2.015, 0), new THREE.Vector3(0, 1.84, 1.357), .016, mats.ropeHemp));
  const craneRope = makeMesh(new THREE.CylinderGeometry(0.014, 0.014, 1.02, 5), mats.ropeHemp, false, false);
  craneRope.position.set(0, 1.23, 1.448);
  cranePivot.add(craneRope);

  const slungCrate = createBracedCrate(mats.woodPlank, mats.woodDark, 0.34);
  slungCrate.position.set(0, 0.44, 1.448);
  cranePivot.add(slungCrate);
  g.add(cranePivot);

  // Festive maritime pennant bunting line strung across the sunlit quay
  const pennantMeshes: THREE.Mesh[] = [];
  const pennantMats = [mats.pennantRed, mats.pennantOchre, mats.pennantCream, mats.pennantBlue];
  const pennantGeo = new THREE.ConeGeometry(0.085, 0.2, 3);
  pennantGeo.rotateX(Math.PI);

  const addBunting = (start: THREE.Vector3, end: THREE.Vector3, count: number): void => {
    g.add(createRopeLine(start, end, 0.008, mats.ropeHemp));
    const dir = new THREE.Vector3().subVectors(end, start);
    for (let i = 1; i <= count; i++) {
      const t = i / (count + 1);
      const p = makeMesh(pennantGeo, pennantMats[(i + count) % pennantMats.length]!, false, false);
      p.userData.animated = true;
      p.position.set(
        start.x + dir.x * t,
        start.y + dir.y * t - 0.085,
        start.z + dir.z * t,
      );
      g.add(p);
      pennantMeshes.push(p);
    }
  };
  addBunting(new THREE.Vector3(...layout.buntingLeft), new THREE.Vector3(-1.24, 1.66, 1.08), 4);
  addBunting(new THREE.Vector3(...layout.buntingRight), new THREE.Vector3(layout.crane[0], 1.88, layout.crane[1]), 4);

  // Waving golden crown swallowtail banner on roof ridge
  const pole = makeMesh(new THREE.CylinderGeometry(0.026, 0.032, 0.92, 6), mats.woodDark, true, false);
  pole.position.set(0, 3.16, 0);
  arch.add(pole);
  const poleOrb = makeMesh(new THREE.SphereGeometry(0.045, 6, 4), mats.gold, false, false);
  poleOrb.position.set(0, 3.64, 0);
  arch.add(poleOrb);
  const flag = createSwallowtailFlag(0.58, 0.25, mats.gold);
  flag.name = "kontor-flag";
  flag.userData.animated = true;
  flag.position.set(0.02, 3.44, 0);
  arch.add(flag);

  // Sculpted clinker-built harbor skiff (Beiboot) bobbing gently beside the seaward quay
  const skiff = new THREE.Group();
  skiff.name = "kontor-skiff";
  skiff.userData.animated = true;
  skiff.position.set(0.24, -0.34, 1.84);
  skiff.rotation.y = 0.08;
  skiff.add(
    createCurvedBoatHull({
      length: 1.18,
      beam: 0.48,
      depth: 0.24,
      style: "pointed",
      hullMat: mats.woodDark,
      deckMat: mats.woodPlank,
      trimMat: mats.woodDark,
      stripeMat: mats.pennantBlue,
    }),
  );
  const skiffBench = makeMesh(new THREE.BoxGeometry(0.13, 0.035, 0.4), mats.woodPlank, false, false);
  skiffBench.position.set(-0.06, 0.1, 0);
  skiff.add(skiffBench);
  const oar = makeMesh(new THREE.CylinderGeometry(0.013, 0.016, 0.82, 5), mats.woodPlank, false, false);
  oar.rotation.z = Math.PI / 2;
  oar.rotation.y = 0.22;
  oar.position.set(0.06, 0.14, 0.05);
  skiff.add(oar);
  g.add(skiff);

  // Taut mooring rope linking the skiff bow to the central seaward bollard
  g.add(
    createRopeLine(
      new THREE.Vector3(-0.08, 0.56, 1.26),
      new THREE.Vector3(0.76, -0.22, 1.84),
      0.012,
      mats.ropeHemp,
    ),
  );

  // Harbor master checking cargo manifests and surveying the quay
  const master = createVillager3D(mats, 0x2c4e73, 0x223347, {
    role: "harbormaster",
    seed: 101 + turn * 7,
    scale: 1.0,
  });
  master.group.name = "kontor-master";
  master.group.userData.animated = true;
  const masterStops: PatrolStop[] =
    layout.master.axis === "x"
      ? [
          {
            x: layout.master.baseX - layout.master.span,
            z: layout.master.baseZ,
            dwellSec: 2.9,
            walkSec: 2.6,
            faceYaw: -0.35,
            gesture: "inspect_cargo",
          },
          {
            x: layout.master.baseX + layout.master.span,
            z: layout.master.baseZ,
            dwellSec: 2.7,
            walkSec: 2.6,
            faceYaw: 0.25,
            gesture: "survey_harbor",
          },
        ]
      : [
          {
            x: layout.master.baseX,
            z: layout.master.baseZ - layout.master.span,
            dwellSec: 2.9,
            walkSec: 2.6,
            faceYaw: 0.45,
            gesture: "inspect_cargo",
          },
          {
            x: layout.master.baseX,
            z: layout.master.baseZ + layout.master.span,
            dwellSec: 2.7,
            walkSec: 2.6,
            faceYaw: 0.3,
            gesture: "survey_harbor",
          },
        ];
  animatePatrolVillager(master, masterStops, 0.45, 0);
  g.add(master.group);

  return {
    group: g,
    animate(timeSec: number, islandHour = START_HOUR) {
      smoke.animate(timeSec);
      // The clock keeps island time even when the player prefers constant daylight.
      minuteHand.rotation.z = -(islandHour % 1) * Math.PI * 2;
      hourHand.rotation.z = -(islandHour % 12) * Math.PI / 6;
      cranePivot.rotation.y = turn === 0 ? -.21 + Math.sin(timeSec * .45) * .1 : -.025 + Math.sin(timeSec * .45) * .025;
      slungCrate.rotation.y = timeSec * 0.5;
      flag.rotation.y = Math.sin(timeSec * 3.8) * 0.24;
      for (let i = 0; i < pennantMeshes.length; i++) {
        pennantMeshes[i]!.rotation.z = Math.sin(timeSec * 4.4 + i * 0.75) * 0.24;
      }
      skiff.position.y = -0.34 + Math.sin(timeSec * 1.9) * 0.038;
      skiff.rotation.z = Math.cos(timeSec * 1.45) * 0.045;
      skiff.rotation.x = Math.sin(timeSec * 1.25) * 0.035;
      animatePatrolVillager(master, masterStops, 0.45, timeSec);
    },
  };
}

/**
 * Original sunlit coastal lighthouse crowning achievement ("Leuchtturm der Hafenkrone"):
 * battered octagonal stone seawall bastion, gracefully entasis-curved spiral-banded tower,
 * corbelled gallery with wrought-iron balustrade, Fresnel lantern room, bell-curved patinated
 * copper dome, golden compass finial, and sweeping volumetric twin light beams.
 */
export function buildBeacon3D(mats: PaintedMaterialBank): AnimatedModel {
  const g = new THREE.Group();
  g.name = "coastal-beacon";

  // Battered octagonal dressed-stone seawall bastion anchored deep into the harbor
  const subPier = makeMesh(new THREE.CylinderGeometry(0.94, 1.16, 0.96, 8), mats.stoneDark, true, true);
  subPier.position.y = -0.36;
  const tideBand = makeMesh(new THREE.CylinderGeometry(.997, 1.086, .31, 8, 1, true), mats.copperPatina);
  tideBand.position.y = -.255;
  g.add(tideBand);
  g.add(subPier);

  const upperPlinth = makeMesh(new THREE.CylinderGeometry(0.82, 0.92, 0.44, 8), mats.stoneMasonry, true, true);
  upperPlinth.position.y = 0.34;
  g.add(upperPlinth);

  const plinthCap = makeMesh(new THREE.CylinderGeometry(0.88, 0.85, 0.09, 8), mats.stoneDark, true, true);
  plinthCap.position.y = 0.58;
  g.add(plinthCap);

  // Lower stone tower skirt & recessed arched keeper's doorway with warm wall lantern
  const baseSkirt = makeMesh(new THREE.CylinderGeometry(0.54, 0.66, 0.52, 16), mats.stoneMasonry, true, true);
  baseSkirt.position.y = 0.86;
  g.add(baseSkirt);

  const portal = createArchedPortal(0.26, 0.38, mats.stoneDark, mats.woodDark, mats.stoneDark);
  portal.position.set(-0.44, 0.62, -0.36);
  portal.rotation.y = -Math.PI * 0.72;
  g.add(portal);

  const doorLantern = createWallLantern(mats.woodDark, mats.windowGlow, mats.copperPatina, 0.8);
  doorLantern.position.set(-0.56, 0.95, -0.18);
  doorLantern.rotation.y = -Math.PI * 0.6;
  g.add(doorLantern);

  // Gracefully curved coastal entasis tower shaft with seamless crimson spiral bands
  const shaftPts: THREE.Vector2[] = [];
  const shaftH = 2.34;
  const shaftSteps = 8;
  for (let i = 0; i <= shaftSteps; i++) {
    const t = i / shaftSteps;
    // Slight concave coastal flare at base tapering cleanly toward gallery neck
    const r = 0.36 + (0.55 - 0.36) * Math.pow(1 - t, 1.22);
    shaftPts.push(new THREE.Vector2(r, t * shaftH));
  }
  const shaft = makeMesh(new THREE.LatheGeometry(shaftPts, 20), mats.lighthouseBand, true, true);
  shaft.position.y = 1.1;
  g.add(shaft);

  // Physical molded stone stringcourse rings
  const trimRingBottom = makeMesh(new THREE.CylinderGeometry(0.57, 0.59, 0.08, 16), mats.stoneDark, true, false);
  trimRingBottom.position.y = 1.12;
  g.add(trimRingBottom);

  const trimRingTop = makeMesh(new THREE.CylinderGeometry(0.41, 0.38, 0.09, 16), mats.stoneDark, true, false);
  trimRingTop.position.y = 3.41;
  g.add(trimRingTop);

  // Deeply framed glowing coastal slit windows spiraling up the tower
  for (const [wy, ang] of [
    [1.68, 0.45],
    [2.32, 2.55],
    [2.9, -0.85],
  ] as const) {
    const t = (wy - 1.1) / shaftH;
    const r = 0.36 + (0.55 - 0.36) * Math.pow(1 - t, 1.22) + 0.01;
    const win = createFramedWindow(0.11, 0.22, mats.stoneDark, mats.windowGlow);
    win.position.set(Math.sin(ang) * r, wy, Math.cos(ang) * r);
    win.rotation.y = ang;
    g.add(win);
  }

  // Corbelled stone gallery deck with carved stone bracket corbels & wrought-iron balustrade
  const galleryDeck = makeMesh(new THREE.CylinderGeometry(0.6, 0.42, 0.18, 16), mats.stoneMasonry, true, true);
  galleryDeck.position.y = 3.53;
  g.add(galleryDeck);

  const corbelGeo = new THREE.BoxGeometry(0.06, 0.16, 0.14);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const corb = makeMesh(corbelGeo, mats.stoneDark, false, false);
    corb.position.set(Math.sin(a) * 0.45, 3.43, Math.cos(a) * 0.45);
    corb.rotation.y = a;
    corb.rotation.x = 0.35;
    g.add(corb);
  }

  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x323940,
    metalness: 0.55,
    roughness: 0.45,
  });
  for (const ry of [3.74, 3.87]) {
    const railRing = makeMesh(new THREE.TorusGeometry(0.55, 0.018, 6, 20), ironMat, false, false);
    railRing.rotation.x = Math.PI / 2;
    railRing.position.y = ry;
    g.add(railRing);
  }
  const postGeo = new THREE.CylinderGeometry(0.015, 0.016, 0.28, 5);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const post = makeMesh(postGeo, ironMat, false, false);
    post.position.set(Math.cos(a) * 0.55, 3.74, Math.sin(a) * 0.55);
    g.add(post);
  }

  // Warm glazed octagonal lantern room with Fresnel inner core & iron glazing bars
  const lanternBase = makeMesh(new THREE.CylinderGeometry(0.36, 0.4, 0.2, 8), mats.stoneDark, true, false);
  lanternBase.position.y = 3.7;
  g.add(lanternBase);

  const lanternGlassMat = new THREE.MeshStandardMaterial({
    color: 0xfff0b8,
    emissive: 0xffbc3b,
    emissiveIntensity: 1.5,
    roughness: 0.2,
    metalness: 0.05,
    transparent: true,
    opacity: 0.92,
  });
  const lanternDrum = makeMesh(new THREE.CylinderGeometry(0.3, 0.3, 0.54, 8), lanternGlassMat, false, false);
  lanternDrum.position.y = 4.06;
  g.add(lanternDrum);

  const mullionGeo = new THREE.BoxGeometry(0.03, 0.56, 0.03);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const m = makeMesh(mullionGeo, ironMat, false, false);
    m.position.set(Math.cos(a) * 0.31, 4.06, Math.sin(a) * 0.31);
    g.add(m);
  }

  // Soft warm ambient lantern halo
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xffe48c,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const lanternHalo = new THREE.Mesh(new THREE.SphereGeometry(0.47, 12, 10), haloMat);
  lanternHalo.position.y = 4.06;
  lanternHalo.userData.ignorePick = true;
  g.add(lanternHalo);

  // Bell-curved patinated copper cupola cap & ornate golden finial weathervane
  const capEave = makeMesh(new THREE.CylinderGeometry(0.36, 0.46, 0.09, 12), mats.copperPatina, true, false);
  capEave.position.y = 4.36;
  g.add(capEave);

  const domePts = [
    new THREE.Vector2(0.38, 0),
    new THREE.Vector2(0.35, 0.14),
    new THREE.Vector2(0.27, 0.29),
    new THREE.Vector2(0.14, 0.4),
    new THREE.Vector2(0.04, 0.46),
    new THREE.Vector2(0.001, 0.48),
  ];
  const copperDome = makeMesh(new THREE.LatheGeometry(domePts, 14), mats.copperPatina, true, false);
  copperDome.position.y = 4.38;
  g.add(copperDome);

  const finialBall = makeMesh(new THREE.SphereGeometry(0.068, 8, 7), mats.gold, false, false);
  finialBall.position.y = 4.88;
  g.add(finialBall);

  const finialSpire = makeMesh(new THREE.CylinderGeometry(0.01, 0.025, 0.3, 6), mats.gold, false, false);
  finialSpire.position.y = 5.06;
  g.add(finialSpire);

  const vane = createSwallowtailFlag(0.28, 0.08, mats.gold);
  vane.userData.animated = true;
  vane.position.set(0.01, 5.08, 0);
  g.add(vane);

  // Rotating twin volumetric warm light beams sweeping across the harbor
  const beamPivot = new THREE.Group();
  beamPivot.name = "beacon-light-pivot";
  beamPivot.userData.animated = true;
  beamPivot.position.y = 4.06;

  const outerBeamMat = new THREE.MeshBasicMaterial({
    color: 0xffd98a,
    vertexColors: true,
    transparent: true,
    opacity: 0.1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
    fog: false,
  });
  const innerBeamMat = new THREE.MeshBasicMaterial({
    color: 0xffe6ad,
    vertexColors: true,
    transparent: true,
    opacity: 0.13,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
    fog: false,
  });

  const makeFadingBeamGeo = (radius: number, length: number, segments: number, dirSign: 1 | -1) => {
    const geo = new THREE.ConeGeometry(radius, length, segments, 4, true);
    geo.translate(0, -length / 2, 0);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const t = Math.min(1, Math.max(0, -pos.getY(i) / length));
      const fade = Math.pow(1 - t, 1.8) * THREE.MathUtils.smoothstep(t, .08, .35);
      colors[i * 3] = fade;
      colors[i * 3 + 1] = fade;
      colors[i * 3 + 2] = fade;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.rotateX(dirSign * -Math.PI * 0.495);
    return geo;
  };

  const makeBeamArm = (dirSign: 1 | -1): THREE.Group => {
    const arm = new THREE.Group();
    const outerCone = new THREE.Mesh(makeFadingBeamGeo(0.7, 4.2, 14, dirSign), outerBeamMat);
    outerCone.userData.ignorePick = true;
    arm.add(outerCone);

    const innerCone = new THREE.Mesh(makeFadingBeamGeo(0.28, 2.6, 10, dirSign), innerBeamMat);
    innerCone.userData.ignorePick = true;
    arm.add(innerCone);
    return arm;
  };

  beamPivot.add(makeBeamArm(1), makeBeamArm(-1));
  g.add(beamPivot);

  return {
    group: g,
    animate(timeSec: number) {
      beamPivot.rotation.y = timeSec * 0.85;
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * 2.4);
      haloMat.opacity = 0.26 + pulse * 0.14;
      lanternHalo.scale.setScalar(0.96 + pulse * 0.1);
      vane.rotation.y = Math.sin(timeSec * 1.6) * 0.35;
    },
  };
}

/**
 * Arched dressed-stone harbor causeway connecting the Kontor quay to the seaward lighthouse bastion.
 */
export function buildKontorBeaconCauseway(mats: PaintedMaterialBank, span = 1.15): THREE.Group {
  const g = new THREE.Group();
  const length = Math.max(.58, span);
  // Lay a continuous apron one step below the Kontor. Leave both ends
  // inside the masonry, with no overlapping horizontal faces.
  const deck = makeMesh(quayGeometry(), mats.quay);
  deck.scale.set(length / 2.92, 1, .41);
  deck.position.y = -.035;
  g.add(deck);

  const bays = Math.max(1, Math.round(length / .64));
  for (let i = 0; i < bays; i++) {
    const x = length * ((i + .5) / bays - .5);
    for (const side of [-1, 1]) {
      const post = makeMesh(new THREE.CylinderGeometry(.062, .08, 1.12, 7), mats.woodDark);
      post.position.set(x, -.012, side * .622);
      const cap = makeMesh(new THREE.CylinderGeometry(.067, .071, .07, 7), mats.copperPatina);
      cap.position.set(x, .48, side * .622);
      g.add(post, cap);
    }
  }
  for (const side of [-1, 1]) {
    const rail = makeMesh(new THREE.BoxGeometry(length, .086, .071), mats.woodDark);
    rail.position.set(0, .118, side * .62);
    g.add(rail);
  }
  if (length > 1.42) {
    const freight = createBracedCrate(mats.woodPlank, mats.woodDark, .34);
    freight.position.set(-.19, .415, -.3);
    const cask = createStavedBarrel(mats.woodPlank, mats.stoneDark, .152, .36);
    cask.position.set(.19, .415, -.33);
    const lamp = createWallLantern(mats.woodDark, mats.windowGlow, mats.copperPatina, 1.18);
    lamp.position.set(.015, 1.263, .515);
    const pole = makeMesh(new THREE.CylinderGeometry(.03,.046,.99,6), mats.woodDark);
    pole.position.set(.015, .895, .48);
    g.add(freight, cask, lamp, pole);
  }
  return g;
}

/**
 * Tiered, varied residential houses (2x2 footprint):
 * - Tier 1: Pioneer cottages under shingle (gable, hipped with wood-shed, street gable, log cabin)
 * - Tier 2: Settler half-timbered houses under terracotta (gable, hipped, street gable with hoist, cross-gable)
 * - Tier 3: Citizen townhouses under crimson (twin dormers, corner oriel, stepped gable, curved gable)
 * `houseLook` picks the silhouette, floor plan side and paint from the building ID.
 */
function buildHouse3D(tier: CitizenTier, mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();
  // The look depends on the ID alone, never on facing, so houses keep it when they turn or move.
  // The front door and entrance walk always face local +Z (Facing 0 = south/+z); callers rotate
  // `model.group.rotation.y = facingToYaw(facing)` to orient the house toward its street.
  const look = houseLook(tier, seedId);
  const { form } = look;
  const roofMat = tier === 1 ? mats.roofShingle : tier === 2 ? mats.roofTerracotta : mats.roofCrimson;
  const bloomMat = mats[look.bloom];
  // Cream woodwork takes any paint, so all shutters and doors share one material.
  const paint = mats.pennantCream;
  const addFlowers = (win: THREE.Group, w: number, h: number): void => {
    const box = createFlowerBox(w + 0.06, mats, bloomMat);
    box.position.set(0, -h / 2 - 0.072, 0.036);
    win.add(box);
  };
  const addRosette = (x: number, y: number, z: number, radius: number, yaw = 0): void => {
    const fan = createFanRosette(radius, paint);
    tint(fan, paint, look.door);
    fan.position.set(x, y, z);
    fan.rotation.y = yaw;
    houseBody.add(fan);
  };
  const doorstep = new THREE.Vector3(0, 0.095, 0.84);
  const houseBody = new THREE.Group();
  g.add(houseBody);
  // Roof, dormers, chimney and side shed. Laundry and children keep to the garden
  // side of the door, so cottages and settler houses mirror only these parts.
  const crown = new THREE.Group();
  houseBody.add(crown);
  let crownX = 0;

  let smokeAt: readonly [x: number, y: number, z: number] | null = null;

  if (tier === 1) {
    // --- TIER 1: Cozy Pioneer Cottage ---
    const hx = form === 1 ? -0.06 : 0.08;
    const hz = -0.1;
    const doorX = hx - 0.26;
    crownX = hx;
    doorstep.x = doorX;

    const plinth = makeMesh(new THREE.BoxGeometry(1.38, 0.22, 1.22), mats.stoneMasonry, true, true);
    plinth.position.set(hx, 0.11, hz);
    houseBody.add(plinth);

    const wall = makeMesh(new THREE.BoxGeometry(1.32, 0.66, 1.16), form === 3 ? mats.timberLog : mats.plasterFachwerk, true, true);
    wall.position.set(hx, 0.55, hz);
    houseBody.add(wall);

    const trim = createTimberFrameTrim(1.32, 0.66, 1.16, mats.woodDark);
    trim.position.set(hx, 0.22, hz);
    houseBody.add(trim);

    // Arched cottage doorway with pitched shingle hood
    const door = createArchedPortal(0.28, 0.46, mats.woodDark, paint, mats.stoneDark, {
      roofMat: mats.roofShingle,
      trimMat: mats.woodDark,
    });
    door.name = "house-door";
    tint(door, paint, look.door);
    door.position.set(doorX, 0.22, hz + 0.58);
    door.add(createDoorFittings(0.28, 0.46, mats));
    houseBody.add(door);

    // Little pioneer stoop step & warm stepping-stone entrance walk toward the street (+Z)
    const stoop = makeMesh(new THREE.BoxGeometry(0.42, 0.14, 0.2), mats.stoneMasonry, true, true);
    stoop.position.set(doorX, 0.07, hz + 0.68);
    houseBody.add(stoop);
    for (const [sx, sz, sw, sd, rot] of [
      [doorX - 0.02, 0.71, 0.3, 0.13, 0.06],
      [doorX + 0.03, 0.84, 0.27, 0.12, -0.08],
      [doorX - 0.01, 0.95, 0.32, 0.11, 0.04],
    ] as const) {
      const stone = makeMesh(new THREE.BoxGeometry(sw, 0.032, sd), mats.cobble, false, true);
      stone.position.set(sx, 0.016, sz);
      stone.rotation.y = rot;
      houseBody.add(stone);
    }

    // Sunlit shuttered windows
    const frontWin = createFramedWindow(0.26, 0.26, mats.woodDark, mats.windowGlow, {
      shutterMat: paint,
    });
    tint(frontWin, paint, look.shutter);
    trimShutters(frontWin, 0.26, 0.26, paint);
    addFlowers(frontWin, 0.26, 0.26);
    frontWin.position.set(hx + 0.28, 0.56, hz + 0.585);
    houseBody.add(frontWin);

    for (const sx of [-1, 1]) {
      const sWin = createFramedWindow(0.24, 0.24, mats.woodDark, mats.windowGlow);
      sWin.position.set(hx + sx * 0.665, 0.56, hz);
      sWin.rotation.y = sx * (Math.PI / 2);
      houseBody.add(sWin);
    }

    if (form === 0) {
      // Sweeping bell-cast shingle gable roof + stepped chimney
      const roof = createCurvedGableRoof(1.36, 1.2, 0.74, mats.roofShingle, mats.plasterPlain, mats.woodDark, {
        eaveOut: 0.14,
        gableOut: 0.14,
        rafterTails: true,
      });
      roof.position.set(hx, 0.88, hz);
      crown.add(roof);
      crown.add(
        createSteppedChimney(mats.stoneMasonry, mats.stoneDark, mats.roofTerracotta, hx - 0.34, 1.18, hz - 0.22, 0.52, 1),
      );
    } else if (form === 1) {
      // Cozy hipped shingle cottage + side wood-shed lean-to
      const roof = createHippedRoof(1.36, 1.2, 0.72, mats.roofShingle, mats.woodDark, {
        eaveOut: 0.15,
        finials: true,
      });
      roof.position.set(hx, 0.88, hz);
      crown.add(roof);
      crown.add(
        createSteppedChimney(mats.stoneMasonry, mats.stoneDark, mats.roofTerracotta, hx + 0.26, 1.22, hz - 0.18, 0.5, 1),
      );

      // Side lean-to wood shelter
      const shedRoof = makeMesh(new THREE.BoxGeometry(0.36, 0.05, 0.78), mats.roofShingle, true, false);
      shedRoof.position.set(hx + 0.8, 0.58, hz);
      shedRoof.rotation.z = -0.38;
      crown.add(shedRoof);
      const logGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.52, 6);
      logGeo.rotateX(Math.PI / 2);
      for (let i = 0; i < 3; i++) {
        const l = makeMesh(logGeo, mats.bark, true, false);
        l.position.set(hx + 0.78 + (i % 2) * 0.08, 0.12 + Math.floor(i / 2) * 0.1, hz);
        crown.add(l);
      }
    } else if (form === 2) {
      // Steep fisher cottage with a planked gable and loft hatch toward the street
      const roof = createCurvedGableRoof(1.22, 1.36, 0.92, mats.roofShingle, mats.woodPlank, mats.woodDark, {
        eaveOut: 0.13,
        gableOut: 0.12,
        finials: true,
      });
      roof.position.set(hx, 0.88, hz);
      roof.rotation.y = Math.PI / 2;
      crown.add(roof);
      const loft = createFramedWindow(0.22, 0.24, mats.woodDark, mats.windowGlow, { shutterMat: paint });
      tint(loft, paint, look.shutter);
      trimShutters(loft, 0.22, 0.24, paint);
      loft.position.set(hx, 1.13, hz + 0.595);
      crown.add(loft);
      crown.add(
        createSteppedChimney(mats.stoneMasonry, mats.stoneDark, mats.roofTerracotta, hx + 0.28, 1.2, hz - 0.28, 0.6, 1),
      );
    } else {
      // Low log cabin with a fieldstone hearth on its gable end and an eyebrow dormer
      const roof = createCurvedGableRoof(1.34, 1.2, 0.62, mats.roofShingle, mats.woodPlank, mats.woodDark, {
        eaveOut: 0.17,
        gableOut: 0.1,
        rafterTails: true,
      });
      roof.position.set(hx, 0.88, hz);
      crown.add(roof);
      const dormer = createDormer(0.36, 0.24, 0.44, mats.woodPlank, mats.roofShingle, mats.woodDark, mats.windowGlow);
      dormer.position.set(hx + 0.16, 1.06, hz + 0.3);
      crown.add(dormer);
      const hearth = makeMesh(new THREE.BoxGeometry(0.3, 0.92, 0.44), mats.stoneMasonry, true, true);
      hearth.position.set(hx + 0.76, 0.46, hz - 0.34);
      const shoulder = makeMesh(new THREE.BoxGeometry(0.34, 0.06, 0.48), mats.stoneDark, true, false);
      shoulder.position.set(hx + 0.76, 0.93, hz - 0.34);
      crown.add(
        hearth,
        shoulder,
        createSteppedChimney(mats.stoneMasonry, mats.stoneDark, mats.roofTerracotta, hx + 0.77, 0.95, hz - 0.34, 0.7, 1),
      );
    }

    // Raised timber veggie garden patch beside the window (clear of doorway walk) + rain barrel + climbing vine
    const patchX = hx + 0.3;
    const patchZ = 0.73;
    const patchFrame = makeMesh(new THREE.BoxGeometry(0.6, 0.08, 0.38), mats.woodDark, true, true);
    patchFrame.position.set(patchX, 0.04, patchZ);
    const patchSoil = makeMesh(new THREE.BoxGeometry(0.52, 0.09, 0.3), mats.bark, false, true);
    patchSoil.position.set(patchX, 0.045, patchZ);
    houseBody.add(patchFrame, patchSoil);
    // Cabbages, a flower bed or bean poles
    const cabGeo = new THREE.DodecahedronGeometry(0.072, 0);
    const budGeo = new THREE.DodecahedronGeometry(0.042, 0);
    const poleGeo = new THREE.ConeGeometry(0.075, 0.36, 5);
    for (let i = 0; i < 3; i++) {
      const x = patchX - 0.15 + i * 0.15;
      const veg = makeMesh(look.yard === 2 ? poleGeo : cabGeo, i === 1 ? mats.foliageOakSun : mats.foliageOak, false, false);
      veg.position.set(x, look.yard === 2 ? 0.27 : 0.12, patchZ);
      houseBody.add(veg);
      if (look.yard === 1) {
        const bud = makeMesh(budGeo, i === 1 ? mats.pennantCream : bloomMat, false, false);
        bud.position.set(x, 0.2, patchZ + 0.03);
        houseBody.add(bud);
      }
    }
    const barrel = createStavedBarrel(mats.woodPlank, mats.woodDark, 0.09, 0.22);
    barrel.position.set(hx - 0.64, 0.0, hz + 0.54);
    houseBody.add(barrel);

    const vine = createClimbingVine(mats, 0.64, 0.16, look.yard === 1);
    vine.position.set(hx - 0.66, 0.18, hz + 0.42);
    vine.rotation.y = -Math.PI / 2;
    houseBody.add(vine);
  } else if (tier === 2) {
    // --- TIER 2: Two-Story Settler Half-Timbered House ---
    const base = makeMesh(new THREE.BoxGeometry(1.48, 0.48, 1.34), mats.stoneMasonry, true, true);
    base.position.set(0, 0.24, -0.04);
    houseBody.add(base);

    // Recessed arched doorway with doorstep
    const door = createArchedPortal(0.32, 0.44, mats.stoneDark, paint, mats.stoneDark);
    door.name = "house-door";
    tint(door, paint, look.door);
    door.position.set(-0.32, 0.0, 0.63);
    door.add(createDoorFittings(0.32, 0.44, mats));
    doorstep.x = door.position.x;
    houseBody.add(door);

    // Neat Settler flagged entrance walk framed by low stone border curbs
    const walkPad = makeMesh(new THREE.BoxGeometry(0.4, 0.036, 0.3), mats.cobble, false, true);
    walkPad.position.set(-0.32, 0.018, 0.84);
    houseBody.add(walkPad);
    for (const sx of [-0.22, 0.22]) {
      const edger = makeMesh(new THREE.BoxGeometry(0.055, 0.052, 0.28), mats.stoneDark, true, true);
      edger.position.set(-0.32 + sx, 0.026, 0.84);
      houseBody.add(edger);
    }

    const groundWin = createFramedWindow(0.28, 0.24, mats.woodDark, mats.windowGlow, {
      shutterMat: paint,
    });
    tint(groundWin, paint, look.shutter);
    trimShutters(groundWin, 0.28, 0.24, paint);
    groundWin.position.set(0.32, 0.28, 0.635);
    houseBody.add(groundWin);

    // Jettied half-timbered upper story with carved brackets
    const upper = makeMesh(new THREE.BoxGeometry(1.62, 0.78, 1.48), mats.plasterFachwerk, true, true);
    upper.position.set(0, 0.87, -0.04);
    houseBody.add(upper);

    const trim = createTimberFrameTrim(1.62, 0.78, 1.48, mats.woodDark, { jettyBrackets: true });
    trim.position.set(0, 0.48, -0.04);
    houseBody.add(trim);

    // Upper floor sunlit shuttered windows with flowerboxes
    for (const wx of [-0.42, 0.42]) {
      const win = createFramedWindow(0.26, 0.3, mats.woodDark, mats.windowGlow, {
        shutterMat: paint,
      });
      tint(win, paint, look.shutter);
      trimShutters(win, 0.26, 0.3, paint);
      addFlowers(win, 0.26, 0.3);
      win.position.set(wx, 0.89, 0.705);
      houseBody.add(win);

      const bWin = createFramedWindow(0.26, 0.28, mats.woodDark, mats.windowGlow);
      bWin.position.set(wx, 0.89, -0.785);
      bWin.rotation.y = Math.PI;
      houseBody.add(bWin);
    }
    for (const sx of [-1, 1]) {
      const sWin = createFramedWindow(0.26, 0.3, mats.woodDark, mats.windowGlow, {
        shutterMat: paint,
      });
      tint(sWin, paint, look.shutter);
      trimShutters(sWin, 0.26, 0.3, paint, false);
      sWin.position.set(sx * 0.815, 0.89, -0.04);
      sWin.rotation.y = sx * (Math.PI / 2);
      houseBody.add(sWin);
      addRosette(sx * 0.81, 0.525, -0.04, 0.115, sx * (Math.PI / 2));
    }
    // Carved fans fill the panels between the sill beam and the windows
    for (const x of [-0.42, 0, 0.42]) addRosette(x, 0.525, 0.7, x === 0 ? 0.135 : 0.1);

    if (form === 0) {
      // Sweeping terracotta curved gable roof + charming dormer
      const roof = createCurvedGableRoof(1.66, 1.52, 0.88, mats.roofTerracotta, mats.plasterFachwerk, mats.woodDark, {
        eaveOut: 0.15,
        gableOut: 0.15,
        rafterTails: true,
        finials: true,
      });
      roof.position.set(0, 1.26, -0.04);
      crown.add(roof);

      const dormer = createDormer(0.4, 0.34, 0.42, mats.plasterPlain, mats.roofTerracotta, mats.woodDark, mats.windowGlow);
      dormer.position.set(0.12, 1.46, 0.42);
      crown.add(dormer);
    } else if (form === 1) {
      // Broad curved hipped terracotta roof + central gable dormer
      const roof = createHippedRoof(1.68, 1.54, 0.9, mats.roofTerracotta, mats.woodDark, {
        eaveOut: 0.16,
        ridgeLength: 0.65,
        finials: true,
      });
      roof.position.set(0, 1.26, -0.04);
      crown.add(roof);

      const dormer = createDormer(0.44, 0.36, 0.44, mats.plasterFachwerk, mats.roofTerracotta, mats.woodDark, mats.windowGlow);
      dormer.position.set(0, 1.46, 0.46);
      crown.add(dormer);
    } else if (form === 2) {
      // Merchant's gable toward the street, with a loft door under the hoist beam
      const roof = createCurvedGableRoof(1.5, 1.64, 1.02, mats.roofTerracotta, mats.plasterFachwerk, mats.woodDark, {
        eaveOut: 0.13,
        gableOut: 0.14,
        finials: true,
      });
      roof.position.set(0, 1.26, -0.04);
      roof.rotation.y = Math.PI / 2;
      crown.add(roof);
      const loft = createFramedWindow(0.26, 0.32, mats.woodDark, mats.windowGlow, { shutterMat: paint });
      tint(loft, paint, look.shutter);
      loft.position.set(0, 1.5, 0.695);
      const beam = makeMesh(new THREE.BoxGeometry(0.06, 0.06, 0.36), mats.woodDark, true, false);
      beam.position.set(0, 1.84, 0.82);
      const rope = makeMesh(new THREE.CylinderGeometry(0.012, 0.012, 0.26, 5), mats.ropeHemp, false, false);
      rope.position.set(0, 1.7, 0.95);
      const sack = makeMesh(new THREE.DodecahedronGeometry(0.065, 0), mats.ropeHemp, true, false);
      sack.position.set(0, 1.54, 0.95);
      crown.add(loft, beam, rope, sack);
    } else {
      // Broad cross-gable rising flush from the facade
      const roof = createCurvedGableRoof(1.66, 1.52, 0.86, mats.roofTerracotta, mats.plasterFachwerk, mats.woodDark, {
        eaveOut: 0.08,
        gableOut: 0.13,
        rafterTails: true,
      });
      roof.position.set(0, 1.26, -0.04);
      const cross = createDormer(0.78, 0.5, 0.92, mats.plasterFachwerk, mats.roofTerracotta, mats.woodDark, mats.windowGlow);
      cross.position.set(-0.14, 1.24, 0.35);
      crown.add(roof, cross);
    }

    // Stepped chimney with twin pots & lazy hearth smoke
    crown.add(
      createSteppedChimney(mats.stoneMasonry, mats.stoneDark, mats.roofTerracotta, 0.44, 1.66, -0.26, 0.56, 2),
    );
    smokeAt = [0.44, 2.34, -0.26];

    // Yard details: climbing vine, bench, rain barrel
    const vine = createClimbingVine(mats, 0.98, 0.2, true);
    vine.position.set(0.75, 0.02, 0.63);
    houseBody.add(vine);

    if (look.yard === 0) {
      const bench = makeMesh(new THREE.BoxGeometry(0.42, 0.06, 0.16), mats.woodPlank, true, false);
      bench.position.set(0.32, 0.12, 0.78);
      houseBody.add(bench);
    } else if (look.yard === 1) {
      const barrel = createStavedBarrel(mats.woodPlank, mats.woodDark, 0.09, 0.24);
      barrel.position.set(0.2, 0, 0.77);
      const crate = createBracedCrate(mats.woodPlank, mats.woodDark, 0.18);
      crate.position.set(0.44, 0, 0.78);
      crate.rotation.y = 0.2;
      // The household trades from its front room
      const sign = createGuildSign("fish", 0.085, mats.pennantCream, mats);
      tint(sign, mats.pennantCream, look.shutter);
      sign.position.set(-0.8, 1.1, 0.725);
      houseBody.add(barrel, crate, sign);
    } else {
      const trough = makeMesh(new THREE.BoxGeometry(0.48, 0.1, 0.15), mats.woodDark, true, true);
      trough.position.set(0.32, 0.05, 0.78);
      houseBody.add(trough);
      const bushGeo = new THREE.DodecahedronGeometry(0.075, 0);
      const budGeo = new THREE.DodecahedronGeometry(0.036, 0);
      for (let i = 0; i < 3; i++) {
        const bush = makeMesh(bushGeo, mats.foliageOak, false, false);
        bush.position.set(0.17 + i * 0.15, 0.13, 0.78);
        const bud = makeMesh(budGeo, bloomMat, false, false);
        bud.position.set(0.17 + i * 0.15, 0.2, 0.8);
        houseBody.add(bush, bud);
      }
    }
  } else {
    // --- TIER 3: Stately Hanseatic Patrician Townhouse ---
    const base = makeMesh(new THREE.BoxGeometry(1.6, 0.6, 1.46), mats.stoneMasonry, true, true);
    base.position.set(0, 0.3, -0.02);
    houseBody.add(base);

    // Molded stone belt course between ground and upper stories
    const belt = makeMesh(new THREE.BoxGeometry(1.68, 0.07, 1.54), mats.stoneDark, true, true);
    belt.position.set(0, 0.61, -0.02);
    houseBody.add(belt);

    // Grand arched entrance portal flanked by scrolled glowing wall lanterns
    const portal = createArchedPortal(0.4, 0.54, mats.stoneDark, paint, mats.stoneDark);
    portal.name = "house-door";
    tint(portal, paint, look.door);
    portal.position.set(0, 0.0, 0.71);
    portal.add(createDoorFittings(0.4, 0.54, mats));
    houseBody.add(portal);

    // Stately dressed-stone entrance walk & flanking coping edging toward the street (+Z)
    const stoopStep = makeMesh(new THREE.BoxGeometry(0.66, 0.06, 0.14), mats.stoneMasonry, true, true);
    stoopStep.position.set(0, 0.03, 0.77);
    const apronWalk = makeMesh(new THREE.BoxGeometry(0.56, 0.038, 0.24), mats.cobble, false, true);
    apronWalk.position.set(0, 0.019, 0.88);
    houseBody.add(stoopStep, apronWalk);
    for (const sx of [-0.31, 0.31]) {
      const coping = makeMesh(new THREE.BoxGeometry(0.065, 0.056, 0.24), mats.stoneDark, true, true);
      coping.position.set(sx, 0.028, 0.88);
      houseBody.add(coping);
    }

    for (const lx of [-0.34, 0.34]) {
      const lan = createWallLantern(mats.woodDark, mats.windowGlow, mats.copperPatina, 0.95);
      lan.position.set(lx, 0.44, 0.72);
      houseBody.add(lan);
    }

    // Tall jettied half-timbered upper patrician story
    const mid = makeMesh(new THREE.BoxGeometry(1.74, 0.98, 1.6), mats.plasterFachwerk, true, true);
    mid.position.set(0, 1.13, -0.02);
    houseBody.add(mid);

    const trim = createTimberFrameTrim(1.74, 0.98, 1.6, mats.woodDark, { jettyBrackets: true });
    trim.position.set(0, 0.64, -0.02);
    houseBody.add(trim);

    // Tall leaded sunlit windows with flowerboxes on front & back
    for (const wx of [-0.48, 0.0, 0.48]) {
      const fWin = createFramedWindow(0.26, 0.38, mats.woodDark, mats.windowGlow, {
        shutterMat: paint,
      });
      tint(fWin, paint, look.shutter);
      trimShutters(fWin, 0.26, 0.38, paint, wx !== 0);
      if (wx !== 0) addFlowers(fWin, 0.26, 0.38);
      addRosette(wx, 0.685, 0.78, wx === 0 ? 0.15 : 0.12);
      fWin.position.set(wx, 1.16, 0.785);
      houseBody.add(fWin);
    }
    for (const wx of [-0.44, 0.44]) {
      const bWin = createFramedWindow(0.28, 0.36, mats.woodDark, mats.windowGlow);
      bWin.position.set(wx, 1.16, -0.825);
      bWin.rotation.y = Math.PI;
      houseBody.add(bWin);
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-0.34, 0.32]) {
        const sWin = createFramedWindow(0.24, 0.36, mats.woodDark, mats.windowGlow, {
          shutterMat: paint,
        });
        tint(sWin, paint, look.shutter);
        sWin.position.set(sx * 0.875, 1.16, sz);
        sWin.rotation.y = sx * (Math.PI / 2);
        houseBody.add(sWin);
      }
    }

    if (form === 0) {
      // Grand crimson bell-cast gable roof with twin dormers & copper ridge finials
      const roof = createCurvedGableRoof(1.78, 1.64, 1.08, mats.roofCrimson, mats.plasterFachwerk, mats.woodDark, {
        eaveOut: 0.16,
        gableOut: 0.16,
        rafterTails: true,
        finials: true,
      });
      roof.position.set(0, 1.62, -0.02);
      houseBody.add(roof);

      for (const dx of [-0.42, 0.42]) {
        const dormer = createDormer(
          0.38,
          0.36,
          0.44,
          mats.plasterPlain,
          mats.roofCrimson,
          mats.woodDark,
          mats.windowGlow,
        );
        dormer.position.set(dx, 1.88, 0.46);
        houseBody.add(dormer);
      }
    } else if (form === 1) {
      // Patrician Hipped Manor with projecting corner bay oriel (Erker) & verdigris copper turret cap
      const roof = createHippedRoof(1.8, 1.66, 1.04, mats.roofCrimson, mats.woodDark, {
        eaveOut: 0.16,
        ridgeLength: 0.62,
        finials: true,
      });
      roof.position.set(0, 1.62, -0.02);
      houseBody.add(roof);

      const dormer = createDormer(
        0.46,
        0.38,
        0.46,
        mats.plasterFachwerk,
        mats.roofCrimson,
        mats.woodDark,
        mats.windowGlow,
      );
      dormer.position.set(-0.22, 1.88, 0.48);
      houseBody.add(dormer);

      // Corner polygonal turret / oriel (Erker) with verdigris copper spirelet!
      const orielBase = makeMesh(new THREE.CylinderGeometry(0.28, 0.14, 0.24, 6), mats.stoneDark, true, false);
      orielBase.position.set(0.76, 0.72, 0.66);
      const orielBody = makeMesh(new THREE.CylinderGeometry(0.28, 0.28, 0.86, 6), mats.plasterPlain, true, true);
      orielBody.position.set(0.76, 1.26, 0.66);
      const orielCap = createBellSpire(0.34, 0.66, 6, mats.copperPatina, mats.woodDark);
      orielCap.position.set(0.76, 1.69, 0.66);
      const orielFin = makeMesh(new THREE.SphereGeometry(0.042, 6, 5), mats.gold, false, false);
      orielFin.position.set(0.76, 2.38, 0.66);
      houseBody.add(orielBase, orielBody, orielCap, orielFin);
    } else if (form === 2) {
      // Stepped brick-trade gables at both ends of a steep street-facing roof
      const roof = createCurvedGableRoof(1.5, 1.74, 1.08, mats.roofCrimson, mats.plasterPlain, mats.woodDark, {
        eaveOut: 0.12,
        gableOut: 0,
        curvePower: 1.16,
      });
      roof.position.set(0, 1.62, -0.02);
      roof.rotation.y = Math.PI / 2;
      houseBody.add(roof);
      for (const end of [0, Math.PI]) {
        const gable = createShowGable("stepped", 0.88, 1.32, mats);
        gable.rotation.y = end;
        gable.position.set(0, 1.62, -0.02 + Math.cos(end) * 0.69);
        houseBody.add(gable);
      }
    } else {
      // Hipped manor whose curved central gable carries a gilded ball
      const roof = createHippedRoof(1.8, 1.66, 1.04, mats.roofCrimson, mats.woodDark, {
        eaveOut: 0.16,
        ridgeLength: 0.9,
        finials: true,
      });
      roof.position.set(0, 1.62, -0.02);
      const wing = createCurvedGableRoof(0.82, 0.84, 0.7, mats.roofCrimson, mats.plasterPlain, mats.woodDark, {
        eaveOut: 0.04,
        gableOut: 0,
        eaveDrop: 0.02,
      });
      wing.rotation.y = Math.PI / 2;
      wing.position.set(0, 1.64, 0.36);
      const gable = createShowGable("curved", 0.52, 0.92, mats);
      gable.position.set(0, 1.6, 0.72);
      const ball = makeMesh(new THREE.SphereGeometry(0.05, 7, 5), mats.gold, false, false);
      ball.position.set(0, 2.6, 0.78);
      houseBody.add(roof, wing, gable, ball);
    }

    // Manicured boxwood planters flanking the stoop & climbing vine
    for (const px of [-0.56, 0.56]) {
      const pot = makeMesh(new THREE.CylinderGeometry(0.11, 0.08, 0.14, 7), mats.roofTerracotta, true, false);
      pot.position.set(px, 0.07, 0.84);
      const bush = makeMesh(
        look.yard === 1 ? new THREE.ConeGeometry(0.1, 0.34, 7) : new THREE.DodecahedronGeometry(0.11, 0),
        look.yard === 2 ? mats.foliageOakSun : mats.foliagePineLight,
        true,
        false,
      );
      bush.position.set(px, look.yard === 1 ? 0.3 : 0.2, 0.84);
      houseBody.add(pot, bush);
    }
    const vine = createClimbingVine(mats, 1.15, 0.22, true);
    vine.position.set(-0.82, 0.04, 0.66);
    houseBody.add(vine);

    houseBody.add(
      createSteppedChimney(mats.stoneMasonry, mats.stoneDark, mats.roofTerracotta, 0.48, 2.08, -0.26, 0.62, 2),
    );
    smokeAt = [0.48, 2.82, -0.26];
  }

  tint(houseBody, mats.plasterFachwerk, look.wall);
  tint(houseBody, mats.plasterPlain, look.wall);
  tint(houseBody, roofMat, look.roof);
  if (look.mirrored) {
    mirrorPlan(tier === 3 ? houseBody : crown);
    crown.position.x = 2 * crownX;
  }
  const smoke =
    smokeAt && createSmokeEmitter(look.mirrored ? -smokeAt[0] : smokeAt[0], smokeAt[1], smokeAt[2], seedId);
  if (smoke) houseBody.add(smoke.group);

  // Resident strolling peacefully along the clear front yard, tending garden or greeting street
  const tierColors: Record<CitizenTier, readonly number[]> = {
    1: [0x5c7d42, 0x7c5a38, 0x4e7054, 0x8a643b],
    2: [0x3f6e99, 0xa8553b, 0x4c7c68, 0x6b5882],
    3: [0x99352b, 0x2d4f78, 0x3b6648, 0x6e3b5c],
  };
  const palette = tierColors[tier];
  const tunicHex = palette[Math.abs(seedId) % palette.length]!;
  const hatHex = tier === 3 ? 0x3b2618 : tier === 2 ? 0x523b26 : 0x614428;
  const resident = createVillager3D(mats, tunicHex, hatHex, {
    role: tier === 3 ? "citizen" : tier === 2 ? "settler" : "pioneer",
    seed: 200 + tier * 37 + (Math.abs(seedId) % 4) * 13,
  });
  resident.group.name = "house-resident";
  resident.group.userData.animated = true;

  let residentStops: PatrolStop[];
  if (tier === 1) {
    const hx = form === 1 ? -0.06 : 0.08;
    residentStops = [
      { x: hx - 0.56, z: 0.98, dwellSec: 3.0, walkSec: 2.5, faceYaw: 0.25, gesture: "relax" },
      { x: hx - 0.26, z: 1.0, dwellSec: 3.4, walkSec: 2.5, faceYaw: 1.35, gesture: "tend_garden" },
    ];
  } else if (tier === 2) {
    residentStops = [
      { x: -0.56, z: 0.99, dwellSec: 3.2, walkSec: 2.6, faceYaw: 0.28, gesture: "chat" },
      { x: -0.1, z: 0.99, dwellSec: 3.0, walkSec: 2.6, faceYaw: -0.22, gesture: "relax" },
    ];
  } else {
    // Stay strictly clear of the twin wall lanterns (z <= 0.90) & boxwood planters (x = ±0.56)
    residentStops = [
      { x: -0.24, z: 1.07, dwellSec: 3.4, walkSec: 2.5, faceYaw: 0.3, gesture: "relax" },
      { x: 0.24, z: 1.07, dwellSec: 3.2, walkSec: 2.5, faceYaw: -0.26, gesture: "chat" },
    ];
  }
  const residentPhase = (seedId * 2.37) % 12;
  animatePatrolVillager(resident, residentStops, 0, 0, residentPhase);
  g.add(resident.group);

  return {
    group: g,
    lanterns: [doorstep],
    animate(timeSec: number) {
      if (smoke) smoke.animate(timeSec + seedId);
      animatePatrolVillager(resident, residentStops, 0, timeSec, residentPhase);
    },
  };
}

function buildWoodcutter3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();

  // Low river-stone plinth & hand-hewn horizontal log cabin (Blockbau)
  const cx = -0.2;
  const cz = -0.2;
  const plinth = makeMesh(new THREE.BoxGeometry(1.26, 0.16, 1.06), mats.stoneMasonry, true, true);
  plinth.position.set(cx, 0.08, cz);
  g.add(plinth);

  const cabin = makeMesh(new THREE.BoxGeometry(1.2, 0.66, 1.0), mats.timberLog, true, true);
  cabin.position.set(cx, 0.49, cz);
  g.add(cabin);

  // Projecting interlocking notched corner log ends for authentic log-cabin silhouette
  const notchGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.38, 6);
  notchGeo.rotateZ(Math.PI / 2);
  const notchGeoZ = new THREE.CylinderGeometry(0.055, 0.055, 1.18, 6);
  notchGeoZ.rotateX(Math.PI / 2);
  for (const ly of [0.24, 0.44, 0.64, 0.78]) {
    for (const sz of [-0.49, 0.49]) {
      const lx = makeMesh(notchGeo, mats.woodDark, false, false);
      lx.position.set(cx, ly, cz + sz);
      g.add(lx);
    }
    for (const sx of [-0.59, 0.59]) {
      const lz = makeMesh(notchGeoZ, mats.woodDark, false, false);
      lz.position.set(cx + sx, ly + 0.06, cz);
      g.add(lz);
    }
  }

  // Plank door & warm shuttered window
  const door = createArchedPortal(0.26, 0.44, mats.woodDark, mats.woodPlank, mats.stoneDark);
  door.position.set(cx - 0.2, 0.16, cz + 0.5);
  g.add(door);

  const win = createFramedWindow(0.24, 0.24, mats.woodDark, mats.windowGlow, {
    shutterMat: mats.woodPlank,
  });
  win.position.set(cx + 0.28, 0.52, cz + 0.505);
  g.add(win);

  // Sweeping rustic shingle gable roof + stone chimney & smoke
  const roof = createCurvedGableRoof(1.26, 1.06, 0.68, mats.roofShingle, mats.timberLog, mats.woodDark, {
    eaveOut: 0.16,
    gableOut: 0.16,
    rafterTails: true,
  });
  roof.position.set(cx, 0.82, cz);
  g.add(roof);

  g.add(createSteppedChimney(mats.stoneMasonry, mats.stoneDark, mats.roofTerracotta, cx - 0.3, 1.14, cz - 0.18, 0.48, 1));
  const smoke = createSmokeEmitter(cx - 0.3, 1.74, cz - 0.18, seedId);
  g.add(smoke.group);

  // Covered timber log rack with neatly stacked cut logs (visible warm end-grain caps)
  const rackRoof = makeMesh(new THREE.BoxGeometry(0.84, 0.045, 0.52), mats.roofShingle, true, false);
  rackRoof.position.set(-0.26, 0.58, 0.64);
  rackRoof.rotation.x = 0.22;
  g.add(rackRoof);
  const rackPostGeo = new THREE.CylinderGeometry(0.032, 0.036, 0.56, 6);
  for (const [rx, rz] of [
    [-0.62, 0.44],
    [0.1, 0.44],
    [-0.62, 0.82],
    [0.1, 0.82],
  ] as const) {
    const rp = makeMesh(rackPostGeo, mats.woodDark, true, false);
    rp.position.set(rx, 0.28, rz);
    g.add(rp);
  }

  const logGeo = new THREE.CylinderGeometry(0.072, 0.074, 0.64, 7);
  logGeo.rotateZ(Math.PI / 2);
  const endCapGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.652, 7);
  endCapGeo.rotateZ(Math.PI / 2);
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 3 - Math.floor(row / 2); i++) {
      const lx = -0.26;
      const ly = 0.09 + row * 0.125;
      const lz = 0.5 + i * 0.145 + (row % 2) * 0.06;
      const log = makeMesh(logGeo, mats.bark, true, true);
      log.position.set(lx, ly, lz);
      const end = makeMesh(endCapGeo, mats.woodPlank, false, false);
      end.position.set(lx, ly, lz);
      g.add(log, end);
    }
  }

  // Flared chopping stump + split firewood billets beside it
  const stump = makeMesh(new THREE.CylinderGeometry(0.15, 0.23, 0.28, 9), mats.bark, true, true);
  stump.position.set(0.62, 0.14, 0.45);
  const stumpTop = makeMesh(new THREE.CylinderGeometry(0.145, 0.145, 0.02, 9), mats.woodPlank, false, true);
  stumpTop.position.set(0.62, 0.285, 0.45);
  g.add(stump, stumpTop);

  // Scattered freshly split logs
  const billetGeo = new THREE.CylinderGeometry(0.04, 0.042, 0.24, 6);
  billetGeo.rotateZ(Math.PI / 2);
  for (const [bx, bz, ry] of [
    [0.82, 0.66, 0.4],
    [0.42, 0.72, -0.5],
  ] as const) {
    const b = makeMesh(billetGeo, mats.woodPlank, true, false);
    b.position.set(bx, 0.04, bz);
    b.rotation.y = ry;
    g.add(b);
  }

  // Animated lumberjack swinging a bearded woodcutter's axe with weighted strikes & rest beats
  const worker = createVillager3D(mats, 0x456e38, 0x5c3e24, {
    role: "woodcutter",
    seed: 300 + (Math.abs(seedId) % 2) * 11,
  });
  worker.group.name = "woodcutter-worker";
  worker.group.userData.animated = true;
  worker.group.position.set(0.62, 0, 0.06);
  const axeHandle = makeMesh(new THREE.CylinderGeometry(0.016, 0.02, 0.42, 5), mats.woodPlank, false, false);
  axeHandle.position.set(0, -0.194, 0.19);
  axeHandle.rotation.x = Math.PI / 2;
  const axeHead = makeMesh(new THREE.BoxGeometry(0.034, 0.125, 0.135), mats.stoneDark, true, false);
  axeHead.position.set(0, -0.194, 0.36);
  worker.rightArm.add(axeHandle, axeHead);
  g.add(worker.group);

  // Flying woodchips on axe impact
  const chip = makeMesh(new THREE.BoxGeometry(0.075, 0.04, 0.065), mats.woodPlank, false, false);
  chip.userData.animated = true;
  chip.visible = false;
  g.add(chip);

  return {
    group: g,
    animate(timeSec: number) {
      smoke.animate(timeSec + seedId);
      const chipProgress = animateWoodcutterWork(worker, timeSec, seedId * 1.3);
      if (chipProgress >= 0) {
        chip.visible = true;
        chip.position.set(
          0.62 + chipProgress * 0.25,
          0.3 + Math.sin(chipProgress * Math.PI) * 0.3,
          0.45 + chipProgress * 0.15,
        );
        chip.rotation.y = chipProgress * 5;
        chip.rotation.z = chipProgress * 4;
      } else {
        chip.visible = false;
      }
    },
  };
}

function buildFishery3D(
  mats: PaintedMaterialBank,
  seedId: number,
  layout: FisheryModelLayout = { boatAlong: 0.5, waterLocalY: -0.38, hasWater: true },
  shoreTurn: Facing = 0,
): AnimatedModel {
  const g = new THREE.Group();
  // Faces its water side along local +Z; renderer rotates toward real coast.
  const turn = (shoreTurn & 3) as Facing;
  const boatX = layout.boatAlong;
  const side = boatX >= 0 ? 1 : -1;

  // Planked timber pier deck with edge curbing & cross-braced pilings
  const deck = makeMesh(new THREE.BoxGeometry(1.82, 0.12, 1.82), mats.woodPlank, true, true);
  deck.position.set(0, 0.18, 0);
  g.add(deck);

  for (const cz of [-0.88, 0.88]) {
    const curb = makeMesh(new THREE.BoxGeometry(1.86, 0.06, 0.07), mats.woodDark, true, false);
    curb.position.set(0, 0.25, cz);
    g.add(curb);
  }

  const pilingGeo = new THREE.CylinderGeometry(0.075, 0.09, 0.96, 7);
  for (const [px, pz] of [
    [-0.78, -0.78],
    [0.78, -0.78],
    [-0.78, 0.78],
    [0.78, 0.78],
    [0, 0.78],
  ] as const) {
    const p = makeMesh(pilingGeo, mats.woodDark, true, false);
    p.position.set(px, -0.18, pz);
    g.add(p);
  }

  // Narrow finger jetty reaching over the adjacent water tile beside the moored rowboat
  const fingerX = boatX - side * 0.37;
  const finger = makeMesh(new THREE.BoxGeometry(0.32, 0.08, 0.86), mats.woodPlank, true, true);
  finger.position.set(fingerX, 0.16, 1.32);
  g.add(finger);

  const fingerPileTop = 0.24;
  const fingerPileBottom = layout.waterLocalY - 0.32;
  const fingerPileGeo = new THREE.CylinderGeometry(0.048, 0.058, fingerPileTop - fingerPileBottom, 6);
  for (const fz of [1.12, 1.66]) {
    const fp = makeMesh(fingerPileGeo, mats.woodDark, true, false);
    fp.position.set(fingerX, (fingerPileTop + fingerPileBottom) / 2, fz);
    g.add(fp);
  }
  const cleatCoil = makeMesh(new THREE.TorusGeometry(0.06, 0.015, 5, 9), mats.ropeHemp, false, false);
  cleatCoil.rotation.x = Math.PI / 2;
  cleatCoil.position.set(fingerX, 0.21, 1.66);
  g.add(cleatCoil);

  // Weathered timber fisherman's boathouse hut (turns relative to the fixed water-facing base)
  const hx = -0.24;
  const hz = -0.26;
  const hutGroup = new THREE.Group();
  hutGroup.name = "fishery-architecture";
  hutGroup.position.set(hx, 0, hz);
  hutGroup.rotation.y = facingToYaw(turn);
  g.add(hutGroup);

  const hut = makeMesh(new THREE.BoxGeometry(1.06, 0.68, 0.96), mats.timberLog, true, true);
  hut.position.set(0, 0.58, 0);
  hutGroup.add(hut);

  const hutTrim = createTimberFrameTrim(1.06, 0.68, 0.96, mats.woodDark);
  hutTrim.position.set(0, 0.24, 0);
  hutGroup.add(hutTrim);

  const door = createArchedPortal(0.26, 0.42, mats.woodDark, mats.woodPlank);
  door.name = "fishery-door";
  door.position.set(-0.18, 0.24, 0.48);
  hutGroup.add(door);

  const win = createFramedWindow(0.24, 0.24, mats.woodDark, mats.windowGlow, {
    shutterMat: mats.pennantBlue,
  });
  win.position.set(0.24, 0.58, 0.485);
  hutGroup.add(win);

  const roof = createCurvedGableRoof(1.12, 1.02, 0.66, mats.roofShingle, mats.woodPlank, mats.woodDark, {
    eaveOut: 0.14,
    gableOut: 0.14,
    rafterTails: true,
  });
  roof.position.set(0, 0.92, 0);
  hutGroup.add(roof);

  // Smokehouse chimney & hanging lantern
  hutGroup.add(createSteppedChimney(mats.stoneMasonry, mats.stoneDark, mats.roofTerracotta, -0.34, 1.18, -0.2, 0.44, 1));
  const lantern = createWallLantern(mats.woodDark, mats.windowGlow, mats.copperPatina, 0.85);
  lantern.position.set(0.02, 0.72, 0.49);
  hutGroup.add(lantern);

  // Wooden fish-drying rack (Stockfischgestell) & staved fish barrels
  const rackX = 0.56;
  for (const rz of [-0.62, -0.04]) {
    const rp = makeMesh(new THREE.CylinderGeometry(0.028, 0.032, 0.68, 5), mats.woodDark, true, false);
    rp.position.set(rackX, 0.56, rz);
    g.add(rp);
  }
  const rackBar = makeMesh(new THREE.CylinderGeometry(0.022, 0.022, 0.66, 5), mats.woodPlank, false, false);
  rackBar.rotation.x = Math.PI / 2;
  rackBar.position.set(rackX, 0.86, -0.33);
  g.add(rackBar);

  // Hanging dried fish silhouettes + draped fishing net
  const fishGeo = new THREE.ConeGeometry(0.045, 0.22, 5);
  fishGeo.rotateX(Math.PI);
  for (let i = 0; i < 3; i++) {
    const f = makeMesh(fishGeo, i === 1 ? mats.pennantCream : mats.pennantBlue, false, false);
    f.scale.set(0.65, 1, 1);
    f.position.set(rackX, 0.72, -0.5 + i * 0.17);
    g.add(f);
  }

  const barrel1 = createStavedBarrel(mats.woodDark, mats.stoneDark, 0.125, 0.28);
  barrel1.position.set(0.46, 0.24, 0.28);
  const barrel2 = createStavedBarrel(mats.woodPlank, mats.woodDark, 0.11, 0.24);
  barrel2.position.set(0.66, 0.24, 0.16);
  g.add(barrel1, barrel2);

  // Sculpted clinker rowboat floating on the adjacent water tile, bow pointing out to sea (+Z)
  const boatBaseY = layout.waterLocalY + 0.05;
  const boat = new THREE.Group();
  boat.name = "fishery-boat";
  boat.userData.animated = true;
  boat.position.set(boatX, boatBaseY, 1.55);
  boat.visible = layout.hasWater;

  const hullGroup = createCurvedBoatHull({
    length: 0.96,
    beam: 0.42,
    depth: 0.22,
    style: "pointed",
    hullMat: mats.woodDark,
    deckMat: mats.woodPlank,
    trimMat: mats.woodDark,
    stripeMat: mats.pennantRed,
  });
  // createCurvedBoatHull points bow along +X -> rotateY(-PI/2) points bow along +Z!
  hullGroup.rotation.y = -Math.PI / 2;
  boat.add(hullGroup);

  const bench = makeMesh(new THREE.BoxGeometry(0.34, 0.032, 0.12), mats.woodPlank, false, false);
  bench.position.set(0, 0.08, -0.04);
  boat.add(bench);

  const oar = makeMesh(new THREE.CylinderGeometry(0.012, 0.015, 0.68, 5), mats.woodPlank, false, false);
  oar.rotation.x = Math.PI / 2;
  oar.rotation.z = 0.18;
  oar.position.set(0.06, 0.12, 0.04);
  boat.add(oar);
  g.add(boat);

  // Animated fisherman casting a tapered fishing rod from the seaward deck edge
  const fisher = createVillager3D(mats, 0x3b6e8c, 0x8f6b3a, {
    role: "fisher",
    seed: 400 + (Math.abs(seedId) % 2) * 11,
    scale: 1.0,
  });
  fisher.group.name = "fishery-fisher";
  fisher.group.userData.animated = true;
  fisher.group.position.set(-side * 0.46, 0.24, 0.64);
  const rod = makeMesh(new THREE.CylinderGeometry(0.008, 0.017, 1.0, 5), mats.woodPlank, false, false);
  rod.position.set(0, -0.07, 0.44);
  rod.rotation.x = Math.PI / 3;
  fisher.rightArm.add(rod);
  const line = makeMesh(new THREE.CylinderGeometry(0.005, 0.005, 0.54, 4), mats.ropeHemp, false, false);
  line.position.set(0, -0.14, 0.87);
  fisher.rightArm.add(line);
  g.add(fisher.group);

  return {
    group: g,
    animate(timeSec: number) {
      const t = timeSec * 1.8 + seedId;
      boat.position.y = boatBaseY + Math.sin(t) * 0.03;
      boat.rotation.z = Math.cos(t * 0.8) * 0.06;
      boat.rotation.x = Math.sin(t * 0.65) * 0.03;
      animateFisherWork(fisher, timeSec, seedId * 1.7);
    },
  };
}

/**
 * Organic fluffy pastoral sheep with multi-puff fleece, 4 stepping legs,
 * sculpted dark head with drooping ears, cream wool topknot, and tail.
 */
interface SheepRig {
  root: THREE.Group;
  headGroup: THREE.Group;
  legs: THREE.Mesh[];
  baseX: number;
  baseZ: number;
  phase: number;
}

function createOrganicSheep(mats: PaintedMaterialBank, darkFaceMat: THREE.Material): {
  root: THREE.Group;
  headGroup: THREE.Group;
  legs: THREE.Mesh[];
} {
  const root = new THREE.Group();

  // Four slender dark legs pivoted at shoulder/hip
  const legGeo = new THREE.CylinderGeometry(0.022, 0.018, 0.14, 5);
  legGeo.translate(0, -0.07, 0);
  const legs: THREE.Mesh[] = [];
  for (const [lx, lz] of [
    [0.09, -0.065],
    [0.09, 0.065],
    [-0.1, -0.065],
    [-0.1, 0.065],
  ] as const) {
    const leg = makeMesh(legGeo, darkFaceMat, true, false);
    leg.name = "sheep-leg";
    leg.position.set(lx, 0.14, lz);
    root.add(leg);
    legs.push(leg);
  }

  // Sculpted multi-puff woolly fleece body merged into 1 draw call
  const woolBuilder = new StaticMeshBuilder();
  woolBuilder.add(new THREE.DodecahedronGeometry(0.155, 1), mats.woolWhite, {
    pos: [0, 0.21, 0],
    scale: [1.25, 0.88, 0.92],
    castShadow: true,
    receiveShadow: true,
  });
  const puffGeo = new THREE.DodecahedronGeometry(0.105, 0);
  for (const [px, py, pz, s] of [
    [0.09, 0.25, 0.04, 0.9],
    [-0.08, 0.25, -0.04, 0.92],
    [0.02, 0.27, -0.03, 0.85],
    [-0.16, 0.21, 0, 0.65], // fluffy tail rump
  ] as const) {
    woolBuilder.add(puffGeo, mats.woolWhite, {
      pos: [px, py, pz],
      scale: s,
      castShadow: true,
      receiveShadow: true,
      keepGeometry: true,
    });
  }
  puffGeo.dispose();
  woolBuilder.buildInto(root, "sheep-fleece");

  // Head assembly (pivots down smoothly when grazing!)
  const headGroup = new THREE.Group();
  headGroup.position.set(0.17, 0.24, 0);

  const headBuilder = new StaticMeshBuilder();
  headBuilder.add(new THREE.SphereGeometry(0.075, 7, 6), darkFaceMat, {
    pos: [0.055, -0.01, 0],
    scale: [1.25, 0.88, 0.82],
    castShadow: true,
    receiveShadow: false,
  });
  // Cute wool topknot crown on forehead
  headBuilder.add(new THREE.DodecahedronGeometry(0.055, 0), mats.woolWhite, {
    pos: [0.02, 0.055, 0],
    castShadow: false,
    receiveShadow: false,
  });
  // Drooping organic sheep ears
  const earGeo = new THREE.BoxGeometry(0.035, 0.068, 0.02);
  for (const ez of [-0.068, 0.068]) {
    headBuilder.add(earGeo, darkFaceMat, {
      pos: [0.01, 0.005, ez],
      rot: [ez > 0 ? 0.55 : -0.55, 0, 0],
      castShadow: true,
      receiveShadow: false,
      keepGeometry: true,
    });
  }
  earGeo.dispose();
  headBuilder.buildInto(headGroup, "sheep-head");
  root.add(headGroup);

  return { root, headGroup, legs };
}

function buildSheepFarm3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();

  // Pastoral half-timbered barn at rear-left of 3x3 paddock
  const bx = -0.62;
  const bz = -0.68;

  const plinth = makeMesh(new THREE.BoxGeometry(1.38, 0.2, 1.12), mats.stoneMasonry, true, true);
  plinth.position.set(bx, 0.1, bz);
  g.add(plinth);

  const barn = makeMesh(new THREE.BoxGeometry(1.34, 0.68, 1.08), mats.plasterFachwerk, true, true);
  barn.position.set(bx, 0.54, bz);
  g.add(barn);

  const barnTrim = createTimberFrameTrim(1.34, 0.68, 1.08, mats.woodDark);
  barnTrim.position.set(bx, 0.2, bz);
  g.add(barnTrim);

  // Wide arched timber barn double doors + hayloft hatch above
  const barnDoor = createArchedPortal(0.54, 0.56, mats.woodDark, mats.woodPlank, mats.stoneDark);
  barnDoor.position.set(bx + 0.06, 0.18, bz + 0.54);
  g.add(barnDoor);

  const barnWin = createFramedWindow(0.24, 0.24, mats.woodDark, mats.windowGlow);
  barnWin.position.set(bx + 0.675, 0.54, bz);
  barnWin.rotation.y = Math.PI / 2;
  g.add(barnWin);

  // Sweeping curved terracotta barn roof with hayloft hoist beam & tiny ridge vent
  const roof = createCurvedGableRoof(1.4, 1.14, 0.74, mats.roofTerracotta, mats.woodPlank, mats.woodDark, {
    eaveOut: 0.15,
    gableOut: 0.15,
    rafterTails: true,
    finials: true,
  });
  roof.position.set(bx, 0.88, bz);
  g.add(roof);

  // Golden hay bales stacked under the barn eave + wooden water trough
  const baleGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.28, 7);
  baleGeo.rotateZ(Math.PI / 2);
  for (const [hx, hy, hz] of [
    [-1.08, 0.13, 0.12],
    [-0.86, 0.13, 0.16],
    [-0.98, 0.34, 0.14],
  ] as const) {
    const bale = makeMesh(baleGeo, mats.ropeHemp, true, true);
    bale.position.set(hx, hy, hz);
    g.add(bale);
  }

  // Wooden pasture drinking trough
  const trough = makeMesh(new THREE.BoxGeometry(0.52, 0.16, 0.22), mats.woodDark, true, true);
  trough.position.set(0.32, 0.08, -0.88);
  const troughWater = makeMesh(new THREE.BoxGeometry(0.44, 0.04, 0.15), mats.pennantBlue, false, false);
  troughWater.position.set(0.32, 0.155, -0.88);
  g.add(trough, troughWater);

  // Climbing vine on sunny barn corner
  const vine = createClimbingVine(mats, 0.72, 0.18, false);
  vine.position.set(bx - 0.65, 0.12, bz + 0.48);
  g.add(vine);

  // Rustic split-rail wooden fence enclosing the 3x3 meadow with gate gap on front
  const postGeo = new THREE.CylinderGeometry(0.042, 0.048, 0.38, 6);
  const railGeoX = new THREE.BoxGeometry(2.6, 0.045, 0.045);
  const railGeoZ = new THREE.BoxGeometry(0.045, 0.045, 2.6);

  // Back, left, right full rails
  for (const ry of [0.13, 0.27]) {
    const rBack = makeMesh(railGeoX, mats.woodPlank, true, false);
    rBack.position.set(0, ry, -1.3);
    const rLeft = makeMesh(railGeoZ, mats.woodPlank, true, false);
    rLeft.position.set(-1.3, ry, 0);
    const rRight = makeMesh(railGeoZ, mats.woodPlank, true, false);
    rRight.position.set(1.3, ry, 0);
    // Front split around charming wooden pasture gate
    const rFrontL = makeMesh(new THREE.BoxGeometry(0.92, 0.045, 0.045), mats.woodPlank, true, false);
    rFrontL.position.set(-0.84, ry, 1.3);
    const rFrontR = makeMesh(new THREE.BoxGeometry(0.92, 0.045, 0.045), mats.woodPlank, true, false);
    rFrontR.position.set(0.84, ry, 1.3);
    g.add(rBack, rLeft, rRight, rFrontL, rFrontR);
  }
  // Slightly ajar diagonal pasture gate leaf
  const gateLeaf = makeMesh(new THREE.BoxGeometry(0.7, 0.24, 0.04), mats.woodDark, true, false);
  gateLeaf.position.set(-0.08, 0.2, 1.34);
  gateLeaf.rotation.y = 0.26;
  g.add(gateLeaf);

  for (const px of [-1.3, -0.38, 0.38, 1.3]) {
    const pF = makeMesh(postGeo, mats.woodDark, true, false);
    pF.position.set(px, 0.19, 1.3);
    g.add(pF);
  }
  for (const px of [-1.3, 0, 1.3]) {
    const pB = makeMesh(postGeo, mats.woodDark, true, false);
    pB.position.set(px, 0.19, -1.3);
    g.add(pB);
  }
  for (const pz of [-0.45, 0.45]) {
    for (const edge of [-1.3, 1.3]) {
      const pS = makeMesh(postGeo, mats.woodDark, true, false);
      pS.position.set(edge, 0.19, pz);
      g.add(pS);
    }
  }

  // 4 animated organic fluffy sheep grazing & roaming inside the meadow!
  const sheepList: SheepRig[] = [];
  const headMat = new THREE.MeshStandardMaterial({ color: 0x3b312a, roughness: 0.9 });

  const spots = [
    [0.58, -0.46],
    [-0.42, 0.56],
    [0.54, 0.62],
    [0.12, 0.14],
  ] as const;

  spots.forEach(([sx, sz], idx) => {
    const sheep = createOrganicSheep(mats, headMat);
    sheep.root.userData.animated = true;
    sheep.root.position.set(sx, 0, sz);
    g.add(sheep.root);
    sheepList.push({
      root: sheep.root,
      headGroup: sheep.headGroup,
      legs: sheep.legs,
      baseX: sx,
      baseZ: sz,
      phase: seedId + idx * 1.7,
    });
  });

  return {
    group: g,
    animate(timeSec: number) {
      for (const s of sheepList) {
        const t = timeSec * 0.52 + s.phase;
        const nx = s.baseX + Math.sin(t) * 0.34;
        const nz = s.baseZ + Math.cos(t * 0.7) * 0.28;
        const dx = Math.cos(t) * 0.34;
        const dz = -Math.sin(t * 0.7) * 0.28 * 0.7;
        s.root.position.set(nx, 0, nz);
        s.root.rotation.y = Math.atan2(-dz, dx);

        // Gentle grazing head dip + subtle leg trot
        const graze = Math.max(0, Math.sin(t * 2.2));
        s.headGroup.rotation.z = -graze * 0.62;
        s.headGroup.position.y = 0.24 - graze * 0.05;
        const trot = Math.sin(t * 9.5) * 0.32;
        s.legs[0]!.rotation.z = trot;
        s.legs[3]!.rotation.z = trot;
        s.legs[1]!.rotation.z = -trot;
        s.legs[2]!.rotation.z = -trot;
      }
    },
  };
}

function buildWeaver3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();

  const wx = -0.18;
  const wz = -0.08;

  // Dressed stone foundation + bright half-timbered guild workshop
  const plinth = makeMesh(new THREE.BoxGeometry(1.38, 0.24, 1.24), mats.stoneMasonry, true, true);
  plinth.position.set(wx, 0.12, wz);
  g.add(plinth);

  const wall = makeMesh(new THREE.BoxGeometry(1.36, 0.72, 1.22), mats.plasterFachwerk, true, true);
  wall.position.set(wx, 0.6, wz);
  g.add(wall);

  const trim = createTimberFrameTrim(1.36, 0.72, 1.22, mats.woodDark);
  trim.position.set(wx, 0.24, wz);
  g.add(trim);

  // Arched workshop portal with slate hood & tall sunlit atelier windows
  const door = createArchedPortal(0.3, 0.48, mats.woodDark, mats.woodPlank, mats.stoneDark, {
    roofMat: mats.roofSlate,
    trimMat: mats.woodDark,
  });
  door.position.set(wx - 0.3, 0.18, wz + 0.61);
  g.add(door);

  const bigWin = createFramedWindow(0.38, 0.36, mats.woodDark, mats.windowGlow, {
    shutterMat: mats.pennantBlue,
  });
  bigWin.position.set(wx + 0.24, 0.62, wz + 0.615);
  g.add(bigWin);

  const sideWin = createFramedWindow(0.32, 0.34, mats.woodDark, mats.windowGlow);
  sideWin.position.set(wx - 0.685, 0.62, wz);
  sideWin.rotation.y = -Math.PI / 2;
  g.add(sideWin);

  // Sweeping blue-grey slate curved gable roof with sunlit dormer & chimney
  const roof = createCurvedGableRoof(1.42, 1.28, 0.82, mats.roofSlate, mats.plasterPlain, mats.woodDark, {
    eaveOut: 0.15,
    gableOut: 0.15,
    rafterTails: true,
    finials: true,
  });
  roof.position.set(wx, 0.96, wz);
  g.add(roof);

  const dormer = createDormer(0.42, 0.34, 0.42, mats.plasterPlain, mats.roofSlate, mats.woodDark, mats.windowGlow);
  dormer.position.set(wx + 0.08, 1.16, wz + 0.38);
  g.add(dormer);

  g.add(createSteppedChimney(mats.stoneMasonry, mats.stoneDark, mats.roofTerracotta, wx - 0.42, 1.32, wz - 0.28, 0.48, 1));

  // Outdoor A-frame wooden tenterframe drying rack with softly curved fluttering dyed-cloth sheets
  const rx = 0.72;
  for (const rz of [-0.42, 0.44]) {
    const p1 = makeMesh(new THREE.BoxGeometry(0.055, 0.84, 0.055), mats.woodDark, true, false);
    p1.position.set(rx - 0.08, 0.41, rz);
    p1.rotation.z = -0.18;
    const p2 = makeMesh(new THREE.BoxGeometry(0.055, 0.84, 0.055), mats.woodDark, true, false);
    p2.position.set(rx + 0.08, 0.41, rz);
    p2.rotation.z = 0.18;
    g.add(p1, p2);
  }
  const bar = makeMesh(new THREE.CylinderGeometry(0.025, 0.025, 0.98, 6), mats.woodPlank, true, false);
  bar.rotation.x = Math.PI / 2;
  bar.position.set(rx, 0.79, 0.01);
  g.add(bar);

  // Curved draped fabric sheets pivoted cleanly at the top crossbar!
  const makeDrapedBolt = (mat: THREE.Material, zPos: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.userData.animated = true;
    pivot.position.set(rx, 0.78, zPos);
    const geo = new THREE.PlaneGeometry(0.26, 0.48, 4, 5);
    geo.translate(0, -0.24, 0);
    const p = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const x = p.getX(i);
      const t = -y / 0.48;
      // Gentle draped cloth ripple
      p.setZ(i, Math.sin(t * Math.PI * 1.3) * 0.045 + Math.cos(x * 14) * 0.014 * t);
    }
    geo.computeVertexNormals();
    const mesh = makeMesh(geo, mat, true, false);
    mesh.rotation.y = Math.PI / 2;
    pivot.add(mesh);
    return pivot;
  };

  const cloth1 = makeDrapedBolt(mats.pennantRed, -0.22);
  const cloth2 = makeDrapedBolt(mats.pennantOchre, 0.04);
  const cloth3 = makeDrapedBolt(mats.pennantBlue, 0.3);
  g.add(cloth1, cloth2, cloth3);

  // Dye vat tub & fluffy raw wool sacks stacked by the entrance
  const vat = createStavedBarrel(mats.woodDark, mats.stoneDark, 0.16, 0.24);
  vat.position.set(0.68, 0, -0.68);
  const dyeLiquid = makeMesh(new THREE.CylinderGeometry(0.13, 0.13, 0.02, 8), mats.pennantBlue, false, false);
  dyeLiquid.position.set(0.68, 0.23, -0.68);
  g.add(vat, dyeLiquid);

  const sackGeo = new THREE.DodecahedronGeometry(0.125, 1);
  for (const [sx, sy, sz] of [
    [0.24, 0.1, 0.74],
    [0.44, 0.1, 0.7],
    [0.34, 0.26, 0.72],
  ] as const) {
    const sack = makeMesh(sackGeo, mats.woolWhite, true, true);
    sack.scale.set(1.1, 0.85, 0.95);
    sack.position.set(sx, sy, sz);
    g.add(sack);
  }

  return {
    group: g,
    animate(timeSec: number) {
      cloth1.rotation.z = Math.sin(timeSec * 3.0 + seedId) * 0.16;
      cloth2.rotation.z = Math.sin(timeSec * 3.0 + seedId + 0.85) * 0.18;
      cloth3.rotation.z = Math.sin(timeSec * 3.0 + seedId + 1.7) * 0.15;
    },
  };
}

function buildMarket3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();

  // Grand 3x3 warm cobblestone town square with dressed stone curb & corner bollards
  const plaza = makeMesh(new THREE.BoxGeometry(2.84, 0.08, 2.84), mats.cobble, false, true);
  plaza.position.y = 0.04;
  g.add(plaza);

  const curbGeoX = new THREE.BoxGeometry(2.92, 0.09, 0.08);
  const curbGeoZ = new THREE.BoxGeometry(0.08, 0.09, 2.92);
  for (const s of [-1.42, 1.42]) {
    const cx = makeMesh(curbGeoX, mats.stoneDark, false, true);
    cx.position.set(0, 0.045, s);
    const cz = makeMesh(curbGeoZ, mats.stoneDark, false, true);
    cz.position.set(s, 0.045, 0);
    g.add(cx, cz);
  }

  const addStall = (
    x: number,
    z: number,
    rotY: number,
    awningMat: THREE.Material,
    goodsKind: "produce" | "barrels" | "cloth",
  ): void => {
    const stall = new THREE.Group();
    stall.position.set(x, 0.08, z);
    stall.rotation.y = rotY;

    // Trestle counter with skirt board & shelf
    const counter = makeMesh(new THREE.BoxGeometry(0.92, 0.34, 0.46), mats.woodPlank, true, true);
    counter.position.y = 0.17;
    stall.add(counter);
    const topBoard = makeMesh(new THREE.BoxGeometry(0.98, 0.045, 0.52), mats.woodDark, true, true);
    topBoard.position.y = 0.35;
    stall.add(topBoard);

    // 4 slender timber canopy posts
    const postGeo = new THREE.CylinderGeometry(0.025, 0.028, 0.86, 6);
    for (const px of [-0.42, 0.42]) {
      const pBack = makeMesh(postGeo, mats.woodDark, true, false);
      pBack.position.set(px, 0.43, -0.2);
      const pFront = makeMesh(new THREE.CylinderGeometry(0.024, 0.026, 0.72, 6), mats.woodDark, true, false);
      pFront.position.set(px, 0.36, 0.22);
      stall.add(pBack, pFront);
    }

    // Curved draped striped canvas market canopy
    const canopy = createDrapedAwning(1.02, 0.64, 0.18, awningMat, mats.woodDark);
    canopy.position.set(0, 0.88, -0.26);
    stall.add(canopy);

    // Rich tiny wares displayed on the counter!
    if (goodsKind === "produce") {
      for (const [bx, colMat] of [
        [-0.26, mats.foliageOakSun],
        [0.02, mats.pennantOchre],
        [0.28, mats.pennantRed],
      ] as const) {
        const basket = makeMesh(new THREE.CylinderGeometry(0.11, 0.08, 0.1, 7), mats.ropeHemp, true, false);
        basket.position.set(bx, 0.42, 0.04);
        const mound = makeMesh(new THREE.DodecahedronGeometry(0.085, 0), colMat, false, false);
        mound.scale.set(1.1, 0.65, 1.1);
        mound.position.set(bx, 0.48, 0.04);
        stall.add(basket, mound);
      }
    } else if (goodsKind === "barrels") {
      const b1 = createStavedBarrel(mats.woodDark, mats.stoneDark, 0.1, 0.24);
      b1.position.set(-0.28, 0.37, 0.0);
      const c1 = createBracedCrate(mats.woodPlank, mats.woodDark, 0.22);
      c1.position.set(0.18, 0.37, 0.02);
      stall.add(b1, c1);
    } else {
      const rollGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.28, 7);
      rollGeo.rotateZ(Math.PI / 2);
      for (const [rx, ry, rMat] of [
        [-0.22, 0.42, mats.pennantRed],
        [-0.22, 0.51, mats.pennantOchre],
        [0.18, 0.42, mats.pennantBlue],
        [0.18, 0.51, mats.pennantCream],
      ] as const) {
        const roll = makeMesh(rollGeo, rMat, true, false);
        roll.position.set(rx, ry, 0.04);
        stall.add(roll);
      }
    }

    g.add(stall);
  };

  addStall(-0.84, -0.78, 0.22, mats.stripeOchre, "produce");
  addStall(0.84, -0.78, -0.22, mats.stripeRed, "barrels");
  addStall(0.86, 0.74, -Math.PI * 0.72, mats.stripeBlue, "cloth");

  // Ornate octagonal roofed stone village fountain-well centerpiece
  const wellBase = makeMesh(new THREE.CylinderGeometry(0.42, 0.48, 0.08, 8), mats.stoneDark, true, true);
  wellBase.position.set(0, 0.12, 0.12);
  const wellRim = makeMesh(new THREE.CylinderGeometry(0.32, 0.35, 0.34, 8), mats.stoneMasonry, true, true);
  wellRim.position.set(0, 0.3, 0.12);
  const wellCap = makeMesh(new THREE.TorusGeometry(0.31, 0.045, 6, 8), mats.stoneDark, true, false);
  wellCap.rotation.x = Math.PI / 2;
  wellCap.position.set(0, 0.46, 0.12);
  const wellWater = makeMesh(
    new THREE.CylinderGeometry(0.25, 0.25, 0.04, 8),
    mats.pennantBlue,
    false,
    false,
  );
  wellWater.position.set(0, 0.4, 0.12);
  g.add(wellBase, wellRim, wellCap, wellWater);

  for (const px of [-0.28, 0.28]) {
    const p = makeMesh(new THREE.BoxGeometry(0.055, 0.68, 0.055), mats.woodDark, true, false);
    p.position.set(px, 0.72, 0.12);
    g.add(p);
  }
  // Wooden windlass roller & hanging bucket
  const windlass = makeMesh(new THREE.CylinderGeometry(0.036, 0.036, 0.54, 6), mats.woodPlank, false, false);
  windlass.rotation.z = Math.PI / 2;
  windlass.position.set(0, 0.72, 0.12);
  const bucket = makeMesh(new THREE.CylinderGeometry(0.065, 0.052, 0.1, 7), mats.woodDark, false, false);
  bucket.position.set(0.04, 0.56, 0.12);
  g.add(windlass, bucket);

  const wellRoof = createHippedRoof(0.7, 0.6, 0.42, mats.roofTerracotta, mats.woodDark, {
    eaveOut: 0.12,
    ridgeLength: 0.18,
    finials: true,
  });
  wellRoof.position.set(0, 1.04, 0.12);
  g.add(wellRoof);

  // Corner market lantern post
  const mPost = makeMesh(new THREE.CylinderGeometry(0.028, 0.038, 1.12, 6), mats.woodDark, true, false);
  mPost.position.set(-1.12, 0.64, 0.96);
  const mLan = createWallLantern(mats.woodDark, mats.windowGlow, mats.copperPatina, 1.0);
  mLan.position.set(-1.12, 1.12, 0.96);
  mLan.rotation.y = Math.PI * 0.25;
  g.add(mPost, mLan);

  // 3 lively villagers browsing stalls, tending the well, and strolling obstacle-free plaza lanes
  const v1 = createVillager3D(mats, 0xc24836, 0x4f3520, {
    role: "market_vendor",
    garmentStyle: "gown",
    hatStyle: "coif",
    seed: 501 + (Math.abs(seedId) % 2) * 7,
  });
  const v2 = createVillager3D(mats, 0x3b6e9e, 0x6b4b2b, {
    role: "townsfolk",
    garmentStyle: "vest",
    hatStyle: "flatcap",
    seed: 502 + (Math.abs(seedId) % 2) * 7,
  });
  const v3 = createVillager3D(mats, 0x628c42, 0x452d1a, {
    role: "townsfolk",
    garmentStyle: "tunic",
    hatStyle: "brimmed",
    seed: 503 + (Math.abs(seedId) % 2) * 7,
  });
  v1.group.name = "market-villager-1";
  v2.group.name = "market-villager-2";
  v3.group.name = "market-villager-3";
  v1.group.userData.animated = true;
  v2.group.userData.animated = true;
  v3.group.userData.animated = true;
  g.add(v1.group, v2.group, v3.group);

  // North stall aisle shopper: strolls the open northern entry between Produce & Barrel stalls
  const v1Stops: PatrolStop[] = [
    { x: 0.0, z: -0.62, dwellSec: 3.4, walkSec: 2.6, faceYaw: -1.05, gesture: "browse_stall" },
    { x: 0.0, z: -1.04, dwellSec: 3.0, walkSec: 2.6, faceYaw: 1.05, gesture: "browse_stall" },
  ];
  // West plaza & well villager: browses Produce Stall -> tends Well -> southwest square
  const v2Stops: PatrolStop[] = [
    { x: -0.84, z: 0.04, dwellSec: 3.4, walkSec: 2.2, faceYaw: -2.95, gesture: "browse_stall" },
    { x: -0.74, z: 0.32, dwellSec: 3.2, walkSec: 2.4, faceYaw: 1.35, gesture: "draw_water" },
    { x: -0.72, z: 0.78, dwellSec: 2.8, walkSec: 2.4, faceYaw: 0.95, gesture: "chat" },
    { x: -0.74, z: 0.32, dwellSec: 1.2, walkSec: 2.2, faceYaw: 0.25, gesture: "relax" },
  ];
  // South & cloth-stall browser: inspects Cloth Stall -> strolls South promenade
  const v3Stops: PatrolStop[] = [
    { x: -0.04, z: 1.0, dwellSec: 3.8, walkSec: 2.6, faceYaw: 1.75, gesture: "browse_stall" },
    { x: -0.4, z: 1.06, dwellSec: 2.9, walkSec: 2.6, faceYaw: -0.45, gesture: "chat" },
  ];

  animatePatrolVillager(v1, v1Stops, 0.08, 0, seedId * 1.1);
  animatePatrolVillager(v2, v2Stops, 0.08, 0, seedId * 1.7 + 3.2);
  animatePatrolVillager(v3, v3Stops, 0.08, 0, seedId * 2.3 + 1.8);

  return {
    group: g,
    animate(timeSec: number) {
      animatePatrolVillager(v1, v1Stops, 0.08, timeSec, seedId * 1.1);
      animatePatrolVillager(v2, v2Stops, 0.08, timeSec, seedId * 1.7 + 3.2);
      animatePatrolVillager(v3, v3Stops, 0.08, timeSec, seedId * 2.3 + 1.8);
    },
  };
}

function buildChapel3D(mats: PaintedMaterialBank): AnimatedModel {
  const g = new THREE.Group();

  // Dressed stone stepped base plinth
  const basePad = makeMesh(new THREE.BoxGeometry(2.68, 0.14, 1.62), mats.stoneDark, true, true);
  basePad.position.set(0.05, 0.07, 0);
  g.add(basePad);

  // Romanesque-Hanseatic limestone nave
  const nave = makeMesh(new THREE.BoxGeometry(1.72, 1.06, 1.32), mats.stoneMasonry, true, true);
  nave.position.set(0.22, 0.67, 0);
  g.add(nave);

  // Semi-circular eastern apse with conical terracotta half-dome
  const apse = makeMesh(new THREE.CylinderGeometry(0.46, 0.48, 0.86, 10), mats.stoneMasonry, true, true);
  apse.position.set(1.06, 0.57, 0);
  const apseRoof = createBellSpire(0.54, 0.44, 10, mats.roofTerracotta, mats.stoneDark);
  apseRoof.position.set(1.06, 1.0, 0);
  g.add(apse, apseRoof);

  // Stepped exterior stone buttresses along both nave flanks
  const butGeo = new THREE.BoxGeometry(0.16, 0.92, 0.18);
  const butCapGeo = new THREE.BoxGeometry(0.18, 0.1, 0.22);
  for (const bx of [-0.3, 0.22, 0.74]) {
    for (const sz of [-1, 1]) {
      const b = makeMesh(butGeo, mats.stoneDark, true, true);
      b.position.set(bx, 0.58, sz * 0.69);
      const cap = makeMesh(butCapGeo, mats.stoneMasonry, true, false);
      cap.position.set(bx, 1.06, sz * 0.68);
      cap.rotation.x = sz * 0.35;
      g.add(b, cap);
    }
  }

  // Sweeping curved terracotta nave roof with ridge cross finial
  const naveRoof = createCurvedGableRoof(1.78, 1.38, 0.94, mats.roofTerracotta, mats.stoneMasonry, mats.stoneDark, {
    eaveOut: 0.14,
    gableOut: 0.12,
    finials: true,
  });
  naveRoof.position.set(0.22, 1.2, 0);
  g.add(naveRoof);

  // Recessed arched stained-glass lancet windows along both flanks
  for (const wx of [-0.04, 0.48]) {
    for (const sz of [-1, 1]) {
      const win = createFramedWindow(0.22, 0.46, mats.stoneDark, mats.windowGlow);
      win.position.set(wx, 0.74, sz * 0.665);
      if (sz === -1) win.rotation.y = Math.PI;
      g.add(win);
    }
  }

  // Side arched chapel doorway on south flank
  const sideDoor = createArchedPortal(0.34, 0.52, mats.stoneDark, mats.woodDark, mats.stoneDark);
  sideDoor.position.set(0.22, 0.14, 0.66);
  g.add(sideDoor);

  // Tall tapered stone bell tower on western end (-0.82)
  const tx = -0.82;
  const towerLower = makeMesh(new THREE.BoxGeometry(0.92, 1.72, 0.92), mats.stoneMasonry, true, true);
  towerLower.position.set(tx, 1.0, 0);
  g.add(towerLower);

  // Western arched entrance portal & rose window medallion on tower face
  const westPortal = createArchedPortal(0.42, 0.6, mats.stoneDark, mats.woodDark, mats.stoneDark);
  westPortal.position.set(tx - 0.46, 0.14, 0);
  westPortal.rotation.y = -Math.PI / 2;
  g.add(westPortal);

  const roseRim = makeMesh(new THREE.TorusGeometry(0.16, 0.032, 6, 12), mats.stoneDark, false, false);
  roseRim.rotation.y = Math.PI / 2;
  roseRim.position.set(tx - 0.465, 1.24, 0);
  const roseGlass = makeMesh(new THREE.CircleGeometry(0.145, 12), mats.windowGlow, false, false);
  roseGlass.rotation.y = -Math.PI / 2;
  roseGlass.position.set(tx - 0.47, 1.24, 0);
  g.add(roseRim, roseGlass);

  // Stone stringcourse cornice below open belfry
  const belfryCornice = makeMesh(new THREE.BoxGeometry(1.0, 0.09, 1.0), mats.stoneDark, true, true);
  belfryCornice.position.set(tx, 1.88, 0);
  g.add(belfryCornice);

  // Open 4-corner belfry pillars framing the swinging brass bell inside!
  const belfryPillarGeo = new THREE.BoxGeometry(0.2, 0.64, 0.2);
  for (const sx of [-0.32, 0.32]) {
    for (const sz of [-0.32, 0.32]) {
      const p = makeMesh(belfryPillarGeo, mats.stoneMasonry, true, true);
      p.position.set(tx + sx, 2.24, sz);
      g.add(p);
    }
  }
  const belfryTop = makeMesh(new THREE.BoxGeometry(0.96, 0.12, 0.96), mats.stoneDark, true, true);
  belfryTop.position.set(tx, 2.58, 0);
  g.add(belfryTop);

  // Swinging contoured brass bell inside the open belfry!
  const bellPivot = new THREE.Group();
  bellPivot.userData.animated = true;
  bellPivot.position.set(tx, 2.46, 0);
  const bellPts = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(0.075, -0.02),
    new THREE.Vector2(0.1, -0.14),
    new THREE.Vector2(0.165, -0.24),
    new THREE.Vector2(0.14, -0.24),
  ];
  const bellMesh = makeMesh(new THREE.LatheGeometry(bellPts, 10), mats.gold, true, false);
  bellPivot.add(bellMesh);
  g.add(bellPivot);

  // Graceful concave octagonal bell-cast spire with patinated copper collar & golden cross
  const spire = createBellSpire(0.64, 1.32, 8, mats.roofTerracotta, mats.copperPatina);
  spire.position.set(tx, 2.64, 0);
  g.add(spire);

  const crossOrb = makeMesh(new THREE.SphereGeometry(0.06, 7, 6), mats.gold, false, false);
  crossOrb.position.set(tx, 3.98, 0);
  const crossV = makeMesh(new THREE.BoxGeometry(0.055, 0.44, 0.055), mats.gold, true, false);
  crossV.position.set(tx, 4.22, 0);
  const crossH = makeMesh(new THREE.BoxGeometry(0.28, 0.055, 0.055), mats.gold, true, false);
  crossH.position.set(tx, 4.3, 0);
  g.add(crossOrb, crossV, crossH);

  // Subtle climbing ivy up the sunny chapel tower corner
  const vine = createClimbingVine(mats, 1.1, 0.22, false);
  vine.position.set(tx + 0.45, 0.14, 0.45);
  g.add(vine);

  return {
    group: g,
    animate(timeSec: number) {
      bellPivot.rotation.z = Math.sin(timeSec * 2.2) * 0.26;
    },
  };
}

function buildFireStation3D(mats: PaintedMaterialBank): AnimatedModel {
  const g = new THREE.Group();

  // Main firehouse hall (Feuerwache) with stone plinth & wide arched carriage bay doors
  const hx = -0.2;
  const plinth = makeMesh(new THREE.BoxGeometry(1.44, 0.22, 1.26), mats.stoneMasonry, true, true);
  plinth.position.set(hx, 0.11, 0);
  g.add(plinth);

  const base = makeMesh(new THREE.BoxGeometry(1.4, 0.72, 1.22), mats.plasterFachwerk, true, true);
  base.position.set(hx, 0.58, 0);
  g.add(base);

  const trim = createTimberFrameTrim(1.4, 0.72, 1.22, mats.woodDark);
  trim.position.set(hx, 0.22, 0);
  g.add(trim);

  // Wide arched carriage bay portal for fire pump wagon
  const bayDoor = createArchedPortal(0.56, 0.58, mats.stoneDark, mats.pennantRed, mats.stoneDark);
  bayDoor.position.set(hx - 0.14, 0.08, 0.61);
  g.add(bayDoor);

  const win = createFramedWindow(0.26, 0.28, mats.woodDark, mats.windowGlow, {
    shutterMat: mats.woodPlank,
  });
  win.position.set(hx + 0.36, 0.58, 0.615);
  g.add(win);

  const roof = createCurvedGableRoof(1.46, 1.28, 0.78, mats.roofCrimson, mats.plasterPlain, mats.woodDark, {
    eaveOut: 0.15,
    gableOut: 0.14,
    rafterTails: true,
  });
  roof.position.set(hx, 0.94, 0);
  g.add(roof);

  const dormer = createDormer(0.38, 0.32, 0.4, mats.plasterPlain, mats.roofCrimson, mats.woodDark, mats.windowGlow);
  dormer.position.set(hx - 0.1, 1.14, 0.38);
  g.add(dormer);

  // Tall timber-framed watchtower with corbelled lookout gallery & brass alarm bell
  const tx = 0.58;
  const tz = -0.24;
  const towerStone = makeMesh(new THREE.BoxGeometry(0.6, 0.42, 0.6), mats.stoneMasonry, true, true);
  towerStone.position.set(tx, 0.21, tz);
  const towerWood = makeMesh(new THREE.BoxGeometry(0.54, 1.28, 0.54), mats.woodPlank, true, true);
  towerWood.position.set(tx, 1.06, tz);
  const towerTrim = createTimberFrameTrim(0.54, 1.28, 0.54, mats.woodDark);
  towerTrim.position.set(tx, 0.42, tz);
  g.add(towerStone, towerWood, towerTrim);

  // Overhanging lookout deck & wooden balustrade
  const deck = makeMesh(new THREE.BoxGeometry(0.72, 0.08, 0.72), mats.woodDark, true, true);
  deck.position.set(tx, 1.72, tz);
  g.add(deck);

  for (const sx of [-0.31, 0.31]) {
    for (const sz of [-0.31, 0.31]) {
      const p = makeMesh(new THREE.BoxGeometry(0.055, 0.46, 0.055), mats.woodDark, true, false);
      p.position.set(tx + sx, 1.98, tz + sz);
      g.add(p);
    }
  }
  for (const s of [-0.31, 0.31]) {
    const rX = makeMesh(new THREE.BoxGeometry(0.66, 0.04, 0.04), mats.woodPlank, false, false);
    rX.position.set(tx, 1.92, tz + s);
    const rZ = makeMesh(new THREE.BoxGeometry(0.04, 0.04, 0.66), mats.woodPlank, false, false);
    rZ.position.set(tx + s, 1.92, tz);
    g.add(rX, rZ);
  }

  // Hanging brass alarm bell inside lookout
  const alarmBell = makeMesh(new THREE.ConeGeometry(0.09, 0.14, 8), mats.gold, true, false);
  alarmBell.userData.animated = true;
  alarmBell.position.set(tx, 2.04, tz);
  g.add(alarmBell);

  // Curved crimson watchtower spire cap + waving crimson swallowtail pennant
  const cap = createBellSpire(0.52, 0.64, 4, mats.roofCrimson, mats.woodDark);
  cap.position.set(tx, 2.2, tz);
  g.add(cap);

  const flagPole = makeMesh(new THREE.CylinderGeometry(0.018, 0.022, 0.48, 5), mats.woodDark, false, false);
  flagPole.position.set(tx, 2.98, tz);
  g.add(flagPole);

  const flag = createSwallowtailFlag(0.44, 0.18, mats.pennantRed);
  flag.userData.animated = true;
  flag.position.set(tx + 0.01, 3.06, tz);
  g.add(flag);

  // Firefighting yard props: twin blue-topped water reserve barrels & leaning wooden fire ladder
  for (const [bx, bz] of [
    [-0.64, 0.78],
    [-0.36, 0.82],
  ] as const) {
    const b = createStavedBarrel(mats.woodDark, mats.stoneDark, 0.125, 0.28);
    b.position.set(bx, 0, bz);
    const waterTop = makeMesh(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 8), mats.pennantBlue, false, false);
    waterTop.position.set(bx, 0.275, bz);
    g.add(b, waterTop);
  }

  // Leaning wooden ladder resting against watchtower front
  const ladder = new THREE.Group();
  ladder.position.set(0.56, 0, 0.28);
  ladder.rotation.x = -0.26;
  for (const lx of [-0.1, 0.1]) {
    const rail = makeMesh(new THREE.BoxGeometry(0.03, 1.24, 0.03), mats.woodPlank, true, false);
    rail.position.set(lx, 0.62, 0);
    ladder.add(rail);
  }
  for (let i = 1; i <= 5; i++) {
    const rung = makeMesh(new THREE.BoxGeometry(0.22, 0.024, 0.024), mats.woodDark, false, false);
    rung.position.set(0, i * 0.2, 0);
    ladder.add(rung);
  }
  g.add(ladder);

  return {
    group: g,
    animate(timeSec: number) {
      flag.rotation.y = Math.sin(timeSec * 4.5) * 0.3;
      alarmBell.rotation.z = Math.sin(timeSec * 1.4) * 0.08;
    },
  };
}

function buildHealer3D(mats: PaintedMaterialBank): AnimatedModel {
  const g = new THREE.Group();

  // Serene stone-based half-timbered apothecary cottage
  const plinth = makeMesh(new THREE.BoxGeometry(1.44, 0.22, 1.3), mats.stoneMasonry, true, true);
  plinth.position.set(0, 0.11, -0.04);
  g.add(plinth);

  const body = makeMesh(new THREE.BoxGeometry(1.4, 0.72, 1.26), mats.plasterFachwerk, true, true);
  body.position.set(0, 0.58, -0.04);
  g.add(body);

  const trim = createTimberFrameTrim(1.4, 0.72, 1.26, mats.woodDark);
  trim.position.set(0, 0.22, -0.04);
  g.add(trim);

  // Arched apothecary doorway with green-tile hood & glowing lantern
  const door = createArchedPortal(0.32, 0.48, mats.stoneDark, mats.woodPlank, mats.stoneDark, {
    roofMat: mats.roofGreen,
    trimMat: mats.woodDark,
  });
  door.position.set(0.28, 0.18, 0.59);
  g.add(door);

  const win = createFramedWindow(0.3, 0.3, mats.woodDark, mats.windowGlow, {
    shutterMat: mats.roofGreen,
    flowerBox: { boxMat: mats.woodPlank, foliageMat: mats.foliageOakSun, bloomMat: mats.pennantOchre },
  });
  win.position.set(-0.28, 0.58, 0.595);
  g.add(win);

  for (const sx of [-1, 1]) {
    const sWin = createFramedWindow(0.26, 0.28, mats.woodDark, mats.windowGlow);
    sWin.position.set(sx * 0.705, 0.58, -0.04);
    sWin.rotation.y = sx * (Math.PI / 2);
    g.add(sWin);
  }

  // Sweeping curved verdant green glazed-tile roof + cozy dormer & apothecary chimney
  const roof = createCurvedGableRoof(1.46, 1.32, 0.84, mats.roofGreen, mats.plasterPlain, mats.woodDark, {
    eaveOut: 0.15,
    gableOut: 0.15,
    rafterTails: true,
    finials: true,
  });
  roof.position.set(0, 0.94, -0.04);
  g.add(roof);

  g.add(createSteppedChimney(mats.stoneMasonry, mats.stoneDark, mats.roofTerracotta, -0.44, 1.32, -0.24, 0.5, 1));
  const smoke = createSmokeEmitter(-0.44, 1.94, -0.24, 1.3);
  g.add(smoke.group);

  // Framed white apothecary medallion & green cross mounted prominently on the front roof gable/eave
  const badgeRim = makeMesh(new THREE.CylinderGeometry(0.21, 0.21, 0.05, 12), mats.woodDark, true, false);
  badgeRim.rotation.x = Math.PI / 2;
  badgeRim.position.set(0, 1.24, 0.65);
  const badge = makeMesh(new THREE.CylinderGeometry(0.18, 0.18, 0.06, 12), mats.woolWhite, false, false);
  badge.rotation.x = Math.PI / 2;
  badge.position.set(0, 1.24, 0.66);
  const c1 = makeMesh(new THREE.BoxGeometry(0.22, 0.068, 0.068), mats.roofGreen, false, false);
  c1.position.set(0, 1.24, 0.675);
  const c2 = makeMesh(new THREE.BoxGeometry(0.068, 0.22, 0.068), mats.roofGreen, false, false);
  c2.position.set(0, 1.24, 0.675);
  g.add(badgeRim, badge, c1, c2);

  // Terraced medicinal herb planter bed with colorful herbs & blossoms + climbing ivy trellis
  const planter = makeMesh(new THREE.BoxGeometry(0.76, 0.18, 0.3), mats.woodPlank, true, true);
  planter.position.set(-0.34, 0.09, 0.78);
  const soil = makeMesh(new THREE.BoxGeometry(0.68, 0.04, 0.22), mats.bark, false, true);
  soil.position.set(-0.34, 0.18, 0.78);
  g.add(planter, soil);

  const tuftGeo = new THREE.DodecahedronGeometry(0.072, 0);
  const herbMats = [mats.foliageOakSun, mats.foliageOak, mats.foliagePineLight];
  for (let i = 0; i < 4; i++) {
    const h = makeMesh(tuftGeo, herbMats[i % herbMats.length]!, false, false);
    h.position.set(-0.56 + i * 0.15, 0.24, 0.78 + (i % 2 === 0 ? -0.02 : 0.02));
    g.add(h);
  }
  const flowerGeo = new THREE.DodecahedronGeometry(0.032, 0);
  for (const [fx, fMat] of [
    [-0.5, mats.pennantOchre],
    [-0.22, mats.pennantRed],
    [-0.08, mats.pennantOchre],
  ] as const) {
    const fl = makeMesh(flowerGeo, fMat, false, false);
    fl.position.set(fx, 0.3, 0.78);
    g.add(fl);
  }

  const vine = createClimbingVine(mats, 0.85, 0.18, true);
  vine.position.set(-0.71, 0.12, 0.42);
  vine.rotation.y = -Math.PI / 2;
  g.add(vine);

  return {
    group: g,
    animate(timeSec: number) {
      smoke.animate(timeSec + 1.3);
    },
  };
}

// --- Trees, Construction Sites, Carriers, Sailing Cog & Seagulls ---

export function buildTreeCluster3D(mats: PaintedMaterialBank, variant: number): AnimatedModel {
  const g = new THREE.Group();
  const isPine = variant % 2 === 0;

  if (isPine) {
    const offsets = [
      { x: -0.28, z: -0.2, s: 0.96, r: 0.3 },
      { x: 0.26, z: 0.22, s: 0.82, r: 1.4 },
    ];
    for (const o of offsets) {
      const t = new THREE.Group();
      const trunk = makeMesh(new THREE.CylinderGeometry(0.07 * o.s, 0.13 * o.s, 0.56 * o.s, 6), mats.bark, true, false);
      trunk.position.y = 0.28 * o.s;
      t.add(trunk);

      const c1 = makeMesh(new THREE.ConeGeometry(0.56 * o.s, 0.82 * o.s, 7), mats.foliagePineDark, true, true);
      c1.position.y = 0.78 * o.s;
      c1.rotation.y = o.r;
      const c2 = makeMesh(new THREE.ConeGeometry(0.44 * o.s, 0.74 * o.s, 7), mats.foliagePineLight, true, true);
      c2.position.y = 1.24 * o.s;
      c2.rotation.y = o.r + 0.5;
      const c3 = makeMesh(new THREE.ConeGeometry(0.28 * o.s, 0.58 * o.s, 7), mats.foliageOakSun, true, false);
      c3.position.y = 1.66 * o.s;
      c3.rotation.y = o.r + 1.1;
      t.add(c1, c2, c3);
      t.position.set(o.x, 0, o.z);
      g.add(t);
    }
  } else {
    // Lush sculpted sunlit European oak tree with flared roots & layered foliage lobes
    const trunk = makeMesh(new THREE.CylinderGeometry(0.1, 0.19, 0.68, 7), mats.bark, true, true);
    trunk.position.y = 0.34;
    g.add(trunk);

    const lobes: Array<[number, number, number, number, THREE.Material]> = [
      [0, 1.06, 0, 0.54, mats.foliageOak],
      [-0.24, 1.32, -0.14, 0.4, mats.foliageOakSun],
      [0.28, 0.98, 0.2, 0.36, mats.foliagePineLight],
      [-0.22, 0.94, 0.24, 0.32, mats.foliageOak],
      [0.16, 1.34, -0.18, 0.34, mats.foliageOakSun],
    ];
    for (const [lx, ly, lz, r, mat] of lobes) {
      const crown = makeMesh(new THREE.DodecahedronGeometry(r, 1), mat, true, true);
      crown.position.set(lx, ly, lz);
      g.add(crown);
    }
  }

  return {
    group: g,
    animate(timeSec: number) {
      g.rotation.z = Math.sin(timeSec * 1.1 + variant * 1.7) * 0.025;
    },
  };
}

export function buildConstructionSite3D(
  mats: PaintedMaterialBank,
  footprint: number,
): { group: THREE.Group; setProgress: (pct: number) => void; animate: (timeSec: number) => void } {
  const g = new THREE.Group();
  const half = footprint * 0.4;

  // Packed dirt construction pad bordered by corner survey stakes
  const pad = makeMesh(new THREE.BoxGeometry(footprint * 0.88, 0.06, footprint * 0.88), mats.roadDirt, false, true);
  pad.position.y = 0.03;
  g.add(pad);

  // Stacked timber beams & dressed stone blocks waiting on site
  const plankGeo = new THREE.BoxGeometry(0.54, 0.06, 0.12);
  for (let i = 0; i < 3; i++) {
    const pl = makeMesh(plankGeo, mats.woodPlank, true, true);
    pl.position.set(-half + 0.12, 0.09 + i * 0.065, half - 0.1);
    pl.rotation.y = 0.08 * (i - 1);
    g.add(pl);
  }
  const stoneStack = makeMesh(new THREE.BoxGeometry(0.32, 0.22, 0.28), mats.stoneMasonry, true, true);
  stoneStack.position.set(half - 0.15, 0.17, half - 0.12);
  g.add(stoneStack);

  // Rising timber scaffolding & post-and-beam frame (scales vertically with progress)
  const frameGroup = new THREE.Group();
  const poleGeo = new THREE.BoxGeometry(0.08, 1.32, 0.08);
  for (const [px, pz] of [
    [-half, -half],
    [half, -half],
    [-half, half],
    [half, half],
  ] as const) {
    const p = makeMesh(poleGeo, mats.woodPlank, true, false);
    p.position.set(px, 0.66, pz);
    frameGroup.add(p);
  }
  // Perimeter top tie beams & diagonal construction braces
  const tieX = new THREE.BoxGeometry(half * 2.08, 0.085, 0.085);
  const tieZ = new THREE.BoxGeometry(0.085, 0.085, half * 2.08);
  for (const s of [-half, half]) {
    const bx = makeMesh(tieX, mats.woodDark, true, false);
    bx.position.set(0, 1.24, s);
    const bz = makeMesh(tieZ, mats.woodDark, true, false);
    bz.position.set(s, 1.24, 0);
    frameGroup.add(bx, bz);
  }
  // Rising gable rafters & ridge beam silhouette
  const ridge = makeMesh(new THREE.BoxGeometry(half * 2.0, 0.07, 0.07), mats.woodDark, true, false);
  ridge.position.set(0, 1.78, 0);
  frameGroup.add(ridge);
  const rafterLen = Math.hypot(half, 0.56);
  const rafterAngle = Math.atan2(0.56, half);
  const rafterGeo = new THREE.BoxGeometry(0.06, 0.06, rafterLen);
  for (const rx of [-half * 0.85, 0, half * 0.85]) {
    for (const sz of [-1, 1]) {
      const raf = makeMesh(rafterGeo, mats.woodPlank, true, false);
      raf.position.set(rx, 1.52, sz * (half * 0.5));
      raf.rotation.x = sz * rafterAngle;
      frameGroup.add(raf);
    }
  }
  // Scaffolding walkway plank
  const scaf = makeMesh(new THREE.BoxGeometry(half * 2.2, 0.05, 0.24), mats.woodPlank, true, true);
  scaf.position.set(0, 0.66, half + 0.04);
  frameGroup.add(scaf);
  g.add(frameGroup);

  // Animated carpenter swinging a wooden-handled iron mallet with sighting pauses
  const builder = createVillager3D(mats, 0x8a5b2b, 0x5c3e24, {
    role: "carpenter",
    seed: 600 + footprint * 11,
  });
  builder.group.name = "construction-builder";
  builder.group.userData.animated = true;
  builder.group.position.set(0, 0, half + 0.28);
  builder.group.rotation.y = Math.PI;
  const malletHandle = makeMesh(new THREE.CylinderGeometry(0.015, 0.017, 0.24, 5), mats.woodPlank, false, false);
  malletHandle.position.set(0, -0.194, 0.11);
  malletHandle.rotation.x = Math.PI / 2;
  const malletHead = makeMesh(new THREE.BoxGeometry(0.085, 0.065, 0.068), mats.stoneDark, false, false);
  malletHead.position.set(0, -0.194, 0.22);
  builder.rightArm.add(malletHandle, malletHead);
  g.add(builder.group);

  return {
    group: g,
    setProgress(pct: number) {
      frameGroup.scale.y = Math.max(0.2, pct / 100);
    },
    animate(timeSec: number) {
      animateCarpenterWork(builder, timeSec, footprint * 0.9);
    },
  };
}

export interface Carrier3D {
  group: THREE.Group;
  setCargo: (good: GoodType | null) => void;
  animate: (timeSec: number, moving: boolean) => void;
}

/** Spoked medieval wooden cart wheel centered at (0,0,0), rolling around local X axis. */
function createSpokedWheel(mats: PaintedMaterialBank): THREE.Group {
  const wheel = new THREE.Group();
  const rim = makeMesh(new THREE.TorusGeometry(0.135, 0.022, 6, 12), mats.woodDark, true, false);
  rim.rotation.y = Math.PI / 2;
  wheel.add(rim);
  const hub = makeMesh(new THREE.CylinderGeometry(0.032, 0.032, 0.06, 6), mats.woodPlank, false, false);
  hub.rotation.z = Math.PI / 2;
  wheel.add(hub);
  const spokeGeo = new THREE.CylinderGeometry(0.01, 0.01, 0.26, 4);
  for (let i = 0; i < 4; i++) {
    const sp = makeMesh(spokeGeo, mats.woodPlank, false, false);
    sp.rotation.x = (i * Math.PI) / 4;
    wheel.add(sp);
  }
  return wheel;
}

export function buildCarrier3D(mats: PaintedMaterialBank): Carrier3D {
  const g = new THREE.Group();

  // Authentic wooden two-wheeled medieval handcart with slatted sides & twin push-handles
  const bed = makeMesh(new THREE.BoxGeometry(0.36, 0.05, 0.48), mats.woodPlank, true, true);
  bed.position.set(0, 0.19, 0.14);
  g.add(bed);

  // Slatted wooden side rails & front headboard
  const sideGeo = new THREE.BoxGeometry(0.03, 0.11, 0.5);
  for (const sx of [-0.18, 0.18]) {
    const side = makeMesh(sideGeo, mats.woodDark, true, false);
    side.position.set(sx, 0.26, 0.14);
    g.add(side);
  }
  const frontBoard = makeMesh(new THREE.BoxGeometry(0.38, 0.12, 0.035), mats.woodDark, true, false);
  frontBoard.position.set(0, 0.265, 0.38);
  g.add(frontBoard);

  // Twin wooden push handles rising gently back to the carrier's gripping hands
  const handleGeo = new THREE.CylinderGeometry(0.015, 0.018, 0.34, 5);
  handleGeo.rotateX(Math.PI / 2);
  for (const sx of [-0.14, 0.14]) {
    const h = makeMesh(handleGeo, mats.woodPlank, false, false);
    h.position.set(sx, 0.25, -0.18);
    h.rotation.x = 0.22;
    g.add(h);
  }

  const axle = makeMesh(new THREE.CylinderGeometry(0.018, 0.018, 0.46, 5), mats.woodDark, false, false);
  axle.rotation.z = Math.PI / 2;
  axle.position.set(0, 0.15, 0.14);
  g.add(axle);

  const wL = createSpokedWheel(mats);
  wL.position.set(-0.22, 0.15, 0.14);
  const wR = createSpokedWheel(mats);
  wR.position.set(0.22, 0.15, 0.14);
  g.add(wL, wR);

  // Rich sculpted 3D cargo bundles matching every GoodType
  const cargoGroup = new THREE.Group();
  cargoGroup.position.set(0, 0.24, 0.14);
  g.add(cargoGroup);

  const makeWoodBundle = (): THREE.Group => {
    const cg = new THREE.Group();
    const lg = new THREE.CylinderGeometry(0.055, 0.055, 0.42, 6);
    lg.rotateX(Math.PI / 2);
    for (const [lx, ly] of [
      [-0.06, 0.06],
      [0.06, 0.06],
      [0, 0.15],
    ] as const) {
      const m = makeMesh(lg, mats.bark, true, false);
      m.position.set(lx, ly, 0);
      cg.add(m);
    }
    return cg;
  };

  const makeFishCrate = (): THREE.Group => {
    const cg = new THREE.Group();
    const box = makeMesh(new THREE.BoxGeometry(0.28, 0.14, 0.34), mats.woodPlank, true, false);
    box.position.y = 0.07;
    const catchTop = makeMesh(new THREE.DodecahedronGeometry(0.11, 0), mats.pennantBlue, false, false);
    catchTop.scale.set(1.1, 0.55, 1.3);
    catchTop.position.y = 0.15;
    cg.add(box, catchTop);
    return cg;
  };

  const makeWoolBales = (): THREE.Group => {
    const cg = new THREE.Group();
    const sg = new THREE.DodecahedronGeometry(0.12, 1);
    for (const [sx, sy, sz] of [
      [-0.06, 0.09, -0.07],
      [0.06, 0.09, 0.07],
      [0, 0.19, 0],
    ] as const) {
      const s = makeMesh(sg, mats.woolWhite, true, false);
      s.position.set(sx, sy, sz);
      cg.add(s);
    }
    return cg;
  };

  const makeClothBolts = (): THREE.Group => {
    const cg = new THREE.Group();
    const rg = new THREE.CylinderGeometry(0.062, 0.062, 0.32, 7);
    rg.rotateZ(Math.PI / 2);
    const r1 = makeMesh(rg, mats.pennantRed, true, false);
    r1.position.set(0, 0.07, -0.07);
    const r2 = makeMesh(rg, mats.pennantOchre, true, false);
    r2.position.set(0, 0.07, 0.07);
    const r3 = makeMesh(rg, mats.pennantBlue, true, false);
    r3.position.set(0, 0.17, 0);
    cg.add(r1, r2, r3);
    return cg;
  };

  const makeToolChest = (): THREE.Group => {
    const cg = new THREE.Group();
    const chest = createBracedCrate(mats.stoneDark, mats.gold, 0.24);
    cg.add(chest);
    return cg;
  };

  const makeGrainSheaves = (): THREE.Group => {
    const cg = new THREE.Group();
    const sg = new THREE.CylinderGeometry(0.065, 0.085, 0.38, 6);
    sg.rotateX(Math.PI / 2);
    for (const [gx, gy] of [
      [-0.07, 0.07],
      [0.07, 0.07],
      [0, 0.16],
    ] as const) {
      const sh = makeMesh(sg, mats.pennantOchre, true, false);
      sh.position.set(gx, gy, 0);
      cg.add(sh);
    }
    return cg;
  };

  const makeFlourSacks = (): THREE.Group => {
    const cg = new THREE.Group();
    const sg = new THREE.SphereGeometry(0.11, 7, 6);
    for (const [sx, sy, sz] of [
      [-0.06, 0.08, -0.06],
      [0.06, 0.08, 0.06],
      [0, 0.17, 0],
    ] as const) {
      const s = makeMesh(sg, mats.pennantCream, true, false);
      s.scale.set(1.05, 0.82, 1.15);
      s.position.set(sx, sy, sz);
      cg.add(s);
    }
    return cg;
  };

  const makeBreadBasket = (): THREE.Group => {
    const cg = new THREE.Group();
    const box = makeMesh(new THREE.BoxGeometry(0.28, 0.12, 0.34), mats.ropeHemp, true, false);
    box.position.y = 0.06;
    const loafGeo = new THREE.SphereGeometry(0.075, 7, 5);
    for (const lz of [-0.08, 0.08]) {
      const loaf = makeMesh(loafGeo, mats.roofShingle, true, false);
      loaf.scale.set(1.2, 0.65, 0.9);
      loaf.position.set(0, 0.14, lz);
      cg.add(loaf);
    }
    cg.add(box);
    return cg;
  };

  const makeOreLoad = (): THREE.Group => {
    const cg = new THREE.Group();
    const rockGeo = new THREE.DodecahedronGeometry(0.095, 0);
    for (const [ox, oy, oz] of [
      [-0.06, 0.08, -0.06],
      [0.07, 0.08, 0.06],
      [0, 0.15, 0],
    ] as const) {
      const r = makeMesh(rockGeo, mats.stoneDark, true, false);
      r.position.set(ox, oy, oz);
      cg.add(r);
    }
    return cg;
  };

  const makeAppleCrate = (): THREE.Group => {
    const cg = new THREE.Group();
    const box = makeMesh(new THREE.BoxGeometry(0.28, 0.12, 0.34), mats.woodPlank, true, false);
    box.position.y = 0.06;
    const aGeo = new THREE.SphereGeometry(0.048, 6, 5);
    for (const [ax, az] of [
      [-0.06, -0.08],
      [0.06, -0.06],
      [0, 0.04],
      [-0.05, 0.1],
      [0.07, 0.09],
    ] as const) {
      const a = makeMesh(aGeo, mats.pennantRed, false, false);
      a.position.set(ax, 0.14, az);
      cg.add(a);
    }
    cg.add(box);
    return cg;
  };

  const makeCiderBarrel = (): THREE.Group => {
    const cg = new THREE.Group();
    const b = createStavedBarrel(mats.woodPlank, mats.gold, 0.12, 0.28);
    b.rotation.x = Math.PI / 2;
    b.position.set(0, 0.12, -0.14);
    cg.add(b);
    return cg;
  };

  const cargoMeshes: Record<GoodType, THREE.Object3D> = {
    wood: makeWoodBundle(),
    fish: makeFishCrate(),
    wool: makeWoolBales(),
    cloth: makeClothBolts(),
    tools: makeToolChest(),
    grain: makeGrainSheaves(),
    flour: makeFlourSacks(),
    bread: makeBreadBasket(),
    ore: makeOreLoad(),
    apples: makeAppleCrate(),
    cider: makeCiderBarrel(),
  };

  for (const m of Object.values(cargoMeshes)) {
    m.visible = false;
    cargoGroup.add(m);
  }

  // Animated medieval carrier villager pushing the handcart
  const pusher = createVillager3D(mats, 0x3f6e99, 0x5c4228, {
    role: "carrier",
    seed: 707,
    scale: 1.0,
  });
  pusher.group.name = "carrier-pusher";
  pusher.group.position.set(0, 0, -0.44);
  animateCarrierPush(pusher, 0, false);
  g.add(pusher.group);

  return {
    group: g,
    setCargo(good: GoodType | null) {
      for (const [k, obj] of Object.entries(cargoMeshes)) {
        obj.visible = k === good;
      }
    },
    animate(timeSec: number, moving: boolean) {
      animateCarrierPush(pusher, timeSec, moving);
      // The fleet reuses this rig. A stopped cart supplies its frozen phase,
      // otherwise it would inherit the previous cart's wheel rotation.
      wL.rotation.x = timeSec * 7.2;
      wR.rotation.x = timeSec * 7.2;
    },
  };
}

function buildJib(head: THREE.Vector3, tack: THREE.Vector3, clew: THREE.Vector3, cloth: THREE.Material) {
  const vertices: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  const steps = 9;
  for (let row = 0; row <= steps; row++) {
    const start = vertices.length / 3;
    for (let col = 0; col <= row; col++) {
      const t = col / steps;
      const c = (row - col) / steps;
      const h = 1 - row / steps;
      const point = head.clone().multiplyScalar(h).addScaledVector(tack, t).addScaledVector(clew, c);
      point.z += 0.8 * c * (1 - c) * (1 - 0.6 * t);
      point.y += 0.32 * c * t;
      vertices.push(point.x, point.y, point.z);
      // Reuse the stitched linen above the mainsail's coat of arms.
      uv.push(0.03 + t * 0.94, 0.79 + h * 0.2);
      if (row === steps) continue;
      const i = start + col;
      const next = i + row + 1;
      indices.push(i, next, next + 1);
      if (col < row) indices.push(i, next + 1, i + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return makeMesh(geo, cloth, true, false);
}

/**
 * High-craft original Hanseatic Merchant Cog ("Kogge"):
 * sculpted curved clinker hull with sheer sweep, painted crimson sheer band,
 * forecastle & sunlit windowed sterncastle with golden stern lantern, bowsprit & rudder,
 * crow's nest mast, standing rigging ropes, doubly-curved billowing square mainsail + staysail,
 * and fluttering swallowtail masthead pennant. Bow points along local +X.
 */
export function buildTraderShip3D(mats: PaintedMaterialBank): AnimatedModel & {
  trimSails: (docked: boolean, dt: number, snap: boolean) => void;
  moor: ReturnType<typeof merchantMooring>;
} {
  const g = new THREE.Group();

  g.rotation.order = "YXZ";
  g.add(harborModel("cog", mats));

  // Angled bowsprit extending proudly past the bow (+X)
  const bowsprit = makeMesh(new THREE.CylinderGeometry(0.032, 0.052, 1.12, 7), mats.woodDark, true, false);
  bowsprit.rotation.z = -Math.PI * 0.36;
  bowsprit.position.set(1.94, 0.92, 0);
  g.add(bowsprit);

  // Golden stern lantern crowning the aft castle
  const sternLanternPost = makeMesh(new THREE.CylinderGeometry(0.022, 0.025, 0.34, 6), mats.gold, false, false);
  sternLanternPost.position.set(-1.55, 1.46, 0);
  const sternLanternGlass = makeMesh(new THREE.CylinderGeometry(0.075, 0.058, 0.16, 6), mats.windowGlow, false, false);
  sternLanternGlass.position.set(-1.55, 1.66, 0);
  const sternLanternCap = makeMesh(new THREE.ConeGeometry(0.1, 0.09, 6), mats.gold, false, false);
  sternLanternCap.position.set(-1.55, 1.78, 0);
  g.add(sternLanternPost, sternLanternGlass, sternLanternCap);

  // Deck cargo hatch, stacked crates & banded trade barrels amidships
  const hatch = makeMesh(new THREE.BoxGeometry(0.68, 0.12, 0.56), mats.woodDark, true, true);
  hatch.position.set(-0.22, 0.58, 0);
  g.add(hatch);
  const deckCrate = createBracedCrate(mats.woodPlank, mats.woodDark, 0.24);
  deckCrate.position.set(-0.24, 0.64, -0.06);
  const deckBarrel = createStavedBarrel(mats.woodDark, mats.gold, 0.1, 0.22);
  deckBarrel.position.set(-0.04, 0.64, 0.12);
  g.add(deckCrate, deckBarrel);

  // Tapered main mast, crow's nest (Mastkorb), & yardarm
  const mastX = 0.16;
  const mast = makeMesh(new THREE.CylinderGeometry(0.052, 0.088, 2.86, 8), mats.woodDark, true, false);
  mast.position.set(mastX, 1.92, 0);
  g.add(mast);

  const crowsNest = makeMesh(new THREE.CylinderGeometry(0.19, 0.14, 0.2, 8), mats.woodPlank, true, false);
  crowsNest.position.set(mastX, 2.94, 0);
  const nestRim = makeMesh(new THREE.TorusGeometry(0.185, 0.022, 5, 8), mats.woodDark, false, false);
  nestRim.rotation.x = Math.PI / 2;
  nestRim.position.set(mastX, 3.04, 0);
  g.add(crowsNest, nestRim);

  const yard = makeMesh(new THREE.CylinderGeometry(0.036, 0.042, 1.88, 7), mats.woodDark, true, false);
  yard.rotation.x = Math.PI / 2;
  yard.position.set(mastX + 0.06, 2.68, 0);
  g.add(yard);

  // Standing rigging (forestay, backstay, and port/starboard shrouds)
  g.add(
    createRopeLine(new THREE.Vector3(mastX, 2.92, 0), new THREE.Vector3(2.36, 1.14, 0), 0.012, mats.ropeHemp),
    createRopeLine(new THREE.Vector3(mastX, 2.92, 0), new THREE.Vector3(-1.44, 1.32, 0), 0.012, mats.ropeHemp),
    createRopeLine(new THREE.Vector3(mastX, 2.84, 0), new THREE.Vector3(mastX - 0.18, 0.72, 0.56), 0.01, mats.ropeHemp),
    createRopeLine(new THREE.Vector3(mastX, 2.84, 0), new THREE.Vector3(mastX - 0.18, 0.72, -0.56), 0.01, mats.ropeHemp),
    createRopeLine(new THREE.Vector3(mastX, 2.84, 0), new THREE.Vector3(mastX + 0.12, 0.72, 0.56), 0.01, mats.ropeHemp),
    createRopeLine(new THREE.Vector3(mastX, 2.84, 0), new THREE.Vector3(mastX + 0.12, 0.72, -0.56), 0.01, mats.ropeHemp),
  );

  // Doubly-curved wind-billowed square mainsail centered around x=0.22, y=1.92 (pickable!)
  const sail = createBillowingSail(1.74, 1.54, 0.42, mats.sailCloth);
  sail.name = "trader-main";
  sail.userData.animated = true;
  sail.position.set(mastX + 0.08, 1.9, 0);
  g.add(sail);

  // The head and tack lie on the forestay. The clew pulls away from the
  // centreline, keeping the filled canvas clear of the main and deck cargo.
  const head = new THREE.Vector3(mastX, 2.92, 0).lerp(new THREE.Vector3(2.36, 1.14, 0), 0.21);
  const tack = new THREE.Vector3(2.36, 1.14, 0);
  const clew = new THREE.Vector3(0.85, 1.16, 0.31);
  const jib = buildJib(head, tack, clew, mats.sailCloth);
  jib.name = "trader-jib";
  jib.userData.animated = true;
  const sheet = createRopeLine(clew, new THREE.Vector3(0.49, 0.71, 0.53), 0.009, mats.ropeHemp);
  sheet.userData.animated = true;
  g.add(jib, sheet);

  // Gather the mainsail in scallops under the yard and draw the jib up
  // against the forestay. Keep the original buffers for a reversible reef.
  const mainOpen = sail.geometry.getAttribute("position").clone();
  const jibOpen = jib.geometry.getAttribute("position").clone();
  let reef = 0;
  function trimSails(docked: boolean, dt: number, snap: boolean) {
    const next = snap ? Number(docked) : THREE.MathUtils.clamp(reef + (docked ? dt : -dt) * .85, 0, 1);
    if (reef === next) return;
    reef = next;
    const f = THREE.MathUtils.smoothstep(reef, 0, 1);
    const main = sail.geometry.getAttribute("position");
    const jibPos = jib.geometry.getAttribute("position");
    for (let i = 0; i < main.count; i++) {
      const u = sail.geometry.getAttribute("uv").getX(i);
      const v = 1 - sail.geometry.getAttribute("uv").getY(i);
      const sag = .11 + .084 * Math.sin(u * Math.PI * 5) ** 2;
      main.setY(i, THREE.MathUtils.lerp(mainOpen.getY(i), .77 - v * sag, f));
      main.setZ(i, THREE.MathUtils.lerp(mainOpen.getZ(i), .055 + .051 * Math.sin(v * Math.PI * 5), f));
    }
    for (let i = 0; i < jibPos.count; i++) {
      const x = jibOpen.getX(i);
      const stayY = head.y + (tack.y - head.y) * (x - head.x) / (tack.x - head.x);
      jibPos.setY(i, THREE.MathUtils.lerp(jibOpen.getY(i), stayY, f * .946));
      jibPos.setZ(i, jibOpen.getZ(i) * (1 - .86 * f));
    }
    sheet.visible = reef === 0;
    main.needsUpdate = jibPos.needsUpdate = true;
    sail.geometry.computeVertexNormals();
    jib.geometry.computeVertexNormals();
    sail.geometry.computeBoundingSphere();
    jib.geometry.computeBoundingSphere();
  }

  // Long streaming crimson swallowtail masthead pennant
  const pennant = createSwallowtailFlag(0.92, 0.22, mats.pennantRed);
  pennant.userData.animated = true;
  pennant.position.set(mastX, 3.28, 0);
  g.add(pennant);

  return {
    group: g,
    trimSails,
    moor: merchantMooring(g, mats),
    animate(timeSec: number) {
      // Sample the swell at both ends of the keel and across the beam.
      // Local +X is the bow. Yaw stays in the hands of the navigation rig.
      const { x, z } = g.position;
      const c = Math.cos(g.rotation.y), s = Math.sin(g.rotation.y);
      const bow = sampleWaveY(x + 1.5 * c, z - 1.5 * s, timeSec);
      const stern = sampleWaveY(x - 1.5 * c, z + 1.5 * s, timeSec);
      const port = sampleWaveY(x - 0.55 * s, z - 0.55 * c, timeSec);
      const starboard = sampleWaveY(x + 0.55 * s, z + 0.55 * c, timeSec);
      g.position.y = (bow + stern + port + starboard) / 4;
      g.rotation.z = Math.atan2(bow - stern, 3);
      g.rotation.x = Math.atan2(port - starboard, 1.1);
      pennant.rotation.y = Math.PI + Math.sin(timeSec * 5.2) * 0.28;
      // Gentle living wind-fill breathing on the billowed mainsail
      sail.scale.z = 1 + Math.sin(timeSec * 2.4) * 0.055 * (1 - reef);
    },
  };
}

/**
 * Graceful organic coastal seagull with sleek white body, bent two-segment swept wings,
 * charcoal wingtips, and tiny ochre beak.
 */
export function buildSeagull3D(mats: PaintedMaterialBank): AnimatedModel {
  const g = new THREE.Group();

  const body = makeMesh(new THREE.SphereGeometry(0.06, 7, 5), mats.woolWhite, false, false);
  body.scale.set(0.75, 0.65, 2.2);
  g.add(body);

  const beak = makeMesh(new THREE.ConeGeometry(0.018, 0.065, 5), mats.pennantOchre, false, false);
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, -0.005, 0.15);
  g.add(beak);

  const tail = makeMesh(new THREE.BoxGeometry(0.08, 0.014, 0.08), mats.woolWhite, false, false);
  tail.position.set(0, 0.005, -0.14);
  g.add(tail);

  // Two-segment swept gull wings
  const makeWing = (side: -1 | 1): THREE.Group => {
    const w = new THREE.Group();
    const inner = makeMesh(new THREE.BoxGeometry(0.18, 0.018, 0.085), mats.woolWhite, false, false);
    inner.position.set(side * 0.09, 0.012, 0.01);
    inner.rotation.z = side * 0.16;
    const outer = makeMesh(new THREE.BoxGeometry(0.16, 0.014, 0.062), mats.stoneDark, false, false);
    outer.position.set(side * 0.24, 0.005, -0.025);
    outer.rotation.z = -side * 0.18;
    outer.rotation.y = side * 0.24;
    w.add(inner, outer);
    return w;
  };

  const left = makeWing(-1);
  const right = makeWing(1);
  g.add(left, right);

  return {
    group: g,
    animate(timeSec: number) {
      const flap = Math.sin(timeSec * 7.2) * 0.44;
      left.rotation.z = flap;
      right.rotation.z = -flap;
    },
  };
}
