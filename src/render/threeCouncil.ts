import * as THREE from "#island-scene";
import {
  bakeGroupIntoBuilder,
  CouncilBatch,
  createArchRibGeo,
  createBermudaSailGeo,
  createBronzeBellGeo,
  createBuntingFlagsGeo,
  createChamferedPlinthGeo,
  createClockHandGeo,
  createFountainJetBundleGeo,
  createRibbedDomeGeo,
  createSculptedCanopyGeo,
  createSculptedGearGeo,
} from "./threeCouncilGeo.ts";
import {
  createBarrelGeo,
  createHippedRoofGeo,
  createLocalRng,
  createOnionSpireGeo,
  createStoneArchwayGeo,
} from "./threeIndustryGeo.ts";
import {
  createArchedPortal,
  createBracedCrate,
  createCurvedBoatHull,
  createCurvedGableRoof,
  createDrapedAwning,
  createRopeLine,
  createSwallowtailFlag,
} from "./threeModelParts.ts";
import { FIGURE } from "./figureRig.ts";
import { createVillager3D, type VillagerRig } from "./threeWorkers.ts";
import type { AnimatedModel } from "./threeModels.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

export const COUNCIL_THREADS = ["garden", "craft", "sail"] as const;
export type CouncilThread = (typeof COUNCIL_THREADS)[number];
export type CouncilChoice = 0 | 1;

// ============================================================================
// Shared Architectural Detail Helpers (all baked into caller's CouncilBatch)
// ============================================================================

function clampLevel(level: number): 1 | 2 | 3 | 4 {
  if (!Number.isFinite(level)) return 1;
  const rounded = Math.round(level);
  if (rounded <= 1) return 1;
  if (rounded >= 4) return 4;
  return rounded as 1 | 2 | 3 | 4;
}

function normalizeChoice(choice: number): CouncilChoice {
  return choice === 1 ? 1 : 0;
}

function addPostLantern(
  b: CouncilBatch,
  mats: PaintedMaterialBank,
  x: number,
  y: number,
  z: number,
  postHeight: number,
  postMat: THREE.Material = mats.woodDark,
): void {
  b.addCylinder(0.032, 0.044, postHeight, 6, postMat, {
    pos: [x, y + postHeight * 0.5, z],
  });
  // Lantern collar & warm luminous globe
  b.addCylinder(0.068, 0.046, 0.035, 6, mats.gold, {
    pos: [x, y + postHeight + 0.015, z],
  });
  b.addCylinder(0.058, 0.05, 0.13, 6, mats.windowGlow, {
    pos: [x, y + postHeight + 0.095, z],
  });
  // Pointed lantern cap
  b.addCone(0.088, 0.085, 6, mats.copperPatina, {
    pos: [x, y + postHeight + 0.2, z],
  });
}

function addMooringBollard(
  b: CouncilBatch,
  mats: PaintedMaterialBank,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material = mats.woodDark,
): void {
  b.addCylinder(0.052, 0.062, 0.18, 6, mat, { pos: [x, y + 0.09, z] });
  b.addCylinder(0.068, 0.068, 0.036, 6, mats.gold, { pos: [x, y + 0.18, z] });
  b.addCylinder(0.06, 0.06, 0.045, 6, mats.ropeHemp, { pos: [x, y + 0.08, z] });
}

function addRope(
  b: CouncilBatch,
  mats: PaintedMaterialBank,
  a: readonly [number, number, number],
  c: readonly [number, number, number],
  radius = 0.015,
): void {
  const rope = createRopeLine(
    new THREE.Vector3(a[0], a[1], a[2]),
    new THREE.Vector3(c[0], c[1], c[2]),
    radius,
    mats.ropeHemp,
  );
  bakeGroupIntoBuilder(b, rope);
}

function addSculptedUrn(
  b: CouncilBatch,
  mats: PaintedMaterialBank,
  x: number,
  y: number,
  z: number,
  urnMat: THREE.Material,
  blossomMat: THREE.Material,
  foliageMat: THREE.Material,
): void {
  b.addBox(0.16, 0.08, 0.16, mats.stoneDark, { pos: [x, y + 0.04, z] });
  b.addCylinder(0.065, 0.048, 0.07, 7, urnMat, { pos: [x, y + 0.11, z] });
  b.addCylinder(0.11, 0.062, 0.13, 7, urnMat, { pos: [x, y + 0.2, z] });
  b.addCylinder(0.125, 0.105, 0.032, 7, mats.gold, { pos: [x, y + 0.275, z] });
  // Overflowing foliage + vivid blossom crown
  b.add(new THREE.IcosahedronGeometry(0.105, 0), foliageMat, {
    pos: [x, y + 0.33, z],
    scale: [1.1, 0.78, 1.1],
  });
  b.add(new THREE.IcosahedronGeometry(0.068, 0), blossomMat, {
    pos: [x + 0.04, y + 0.39, z + 0.03],
  });
  b.add(new THREE.IcosahedronGeometry(0.058, 0), blossomMat, {
    pos: [x - 0.045, y + 0.37, z - 0.025],
  });
}

function addBalustradeRun(
  b: CouncilBatch,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  y: number,
  railMat: THREE.Material,
  postMat: THREE.Material,
  posts: number,
): void {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 0.05) return;
  const yaw = Math.atan2(dx, dz);
  const mx = (x0 + x1) * 0.5;
  const mz = (z0 + z1) * 0.5;

  // Top & bottom rails
  b.addBox(0.065, 0.05, len, railMat, { pos: [mx, y + 0.24, mz], rot: [0, yaw, 0] });
  b.addBox(0.072, 0.045, len, postMat, { pos: [mx, y + 0.03, mz], rot: [0, yaw, 0] });

  const count = Math.max(2, posts);
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const px = x0 + dx * t;
    const pz = z0 + dz * t;
    b.addCylinder(0.024, 0.03, 0.21, 5, postMat, { pos: [px, y + 0.13, pz] });
  }
}

// ============================================================================
// 1. GARDEN LANDMARK — Flowering Pleasure Garden & Arched Glass Orangery
// ============================================================================

interface GardenPalette {
  readonly blossomA: THREE.Material;
  readonly blossomB: THREE.Material;
  readonly blossomC: THREE.Material;
  readonly urnMat: THREE.Material;
  readonly awningMat: THREE.Material;
  readonly roofAccent: THREE.Material;
  readonly bannerMat: THREE.Material;
  readonly foliageAccent: THREE.Material;
}

function getGardenPalette(mats: PaintedMaterialBank, choice: CouncilChoice): GardenPalette {
  if (choice === 0) {
    // Rose & Terracotta Summer Pleasure Garden
    return {
      blossomA: mats.pennantRed,
      blossomB: mats.pennantOchre,
      blossomC: mats.roofTerracotta,
      urnMat: mats.roofTerracotta,
      awningMat: mats.stripeRed,
      roofAccent: mats.copperPatina,
      bannerMat: mats.pennantRed,
      foliageAccent: mats.foliageOak,
    };
  }
  // Cornflower Azure & Golden Botanical Garden
  return {
    blossomA: mats.pennantBlue,
    blossomB: mats.pennantCream,
    blossomC: mats.pennantOchre,
    urnMat: mats.roofSlate,
    awningMat: mats.stripeBlue,
    roofAccent: mats.roofSlate,
    bannerMat: mats.pennantBlue,
    foliageAccent: mats.foliageOakSun,
  };
}

function buildGardenLandmark(
  mats: PaintedMaterialBank,
  level: 1 | 2 | 3 | 4,
  choice: CouncilChoice,
): AnimatedModel {
  const pal = getGardenPalette(mats, choice);
  const group = new THREE.Group();
  group.name = `council-garden-l${level}-c${choice}`;

  const staticB = new CouncilBatch(mats);

  // 1. Sculpted Octagonal Stone Sea-Terrace Foundation (anchored below y=0 waterline)
  const rx = level === 1 ? 1.26 : level === 2 ? 1.48 : 1.62;
  const rz = level === 1 ? 1.18 : level === 2 ? 1.40 : 1.54;
  const chamfer = level === 1 ? 0.34 : 0.44;
  const deckY = 0.24;

  // Submerged dark sea-wall caisson plinth (-0.42..+0.08)
  staticB.add(
    createChamferedPlinthGeo(rx + 0.08, rz + 0.08, -0.42, 0.08, chamfer + 0.04),
    mats.stoneDark,
  );
  // Dressed sandstone island terrace (+0.08..+0.24)
  staticB.add(
    createChamferedPlinthGeo(rx, rz, 0.08, deckY, chamfer),
    mats.stoneMasonry,
  );
  // Warm cobble promenade inlay on deck top
  staticB.add(
    createChamferedPlinthGeo(rx - 0.12, rz - 0.12, deckY, deckY + 0.025, chamfer * 0.85),
    mats.cobble,
  );

  // Welcoming +Z stone landing stairs descending toward the water
  const stairW = level >= 3 ? 0.86 : 0.66;
  staticB.addBox(stairW, 0.16, 0.2, mats.stoneMasonry, { pos: [0, 0.16, rz + 0.04] });
  staticB.addBox(stairW + 0.08, 0.12, 0.18, mats.stoneDark, { pos: [0, 0.05, rz + 0.13] });
  // Flanking stone stair cheek piers
  for (const sx of [-1, 1]) {
    staticB.addBox(0.12, 0.32, 0.24, mats.stoneMasonry, {
      pos: [sx * (stairW * 0.5 + 0.06), 0.18, rz + 0.03],
    });
    staticB.add(new THREE.SphereGeometry(0.065, 6, 5), mats.gold, {
      pos: [sx * (stairW * 0.5 + 0.06), 0.38, rz + 0.03],
    });
  }

  // Mooring bollards on front-flank corners
  addMooringBollard(staticB, mats, -(rx - 0.22), deckY, rz - 0.26, mats.stoneDark);
  addMooringBollard(staticB, mats, rx - 0.22, deckY, rz - 0.26, mats.stoneDark);

  // 2. Lush Terraced Flowerbeds & Vivid Blossoms
  const rng = createLocalRng(4109 + level * 73 + choice * 211);
  const bedConfigs: ReadonlyArray<readonly [number, number, number, number]> =
    level === 1
      ? [
          [-0.76, -0.18, 0.34, 0.52],
          [0.76, -0.18, 0.34, 0.52],
          [0, -0.76, 0.56, 0.26],
        ]
      : [
          [-1.02, 0.34, 0.36, 0.56],
          [1.02, 0.34, 0.36, 0.56],
          [-0.98, -0.64, 0.42, 0.48],
          [0.98, -0.64, 0.42, 0.48],
        ];

  const blossomMats = [pal.blossomA, pal.blossomB, pal.blossomC];
  for (let i = 0; i < bedConfigs.length; i++) {
    const [bx, bz, bw, bd] = bedConfigs[i]!;
    // Low stone garden curb
    staticB.addBox(bw + 0.08, 0.11, bd + 0.08, mats.stoneMasonry, { pos: [bx, deckY + 0.055, bz] });
    // Rich green turf mound
    staticB.addBox(bw, 0.13, bd, i % 2 === 0 ? mats.foliagePineLight : pal.foliageAccent, {
      pos: [bx, deckY + 0.075, bz],
    });
    // Vivid clustered flowers on each bed
    const bloomCount = level >= 3 ? 6 : 4;
    for (let k = 0; k < bloomCount; k++) {
      const fx = bx + (rng() - 0.5) * (bw * 0.78);
      const fz = bz + (rng() - 0.5) * (bd * 0.78);
      const bMat = blossomMats[(i + k) % blossomMats.length]!;
      const rad = 0.055 + rng() * 0.032;
      staticB.add(new THREE.IcosahedronGeometry(rad, 0), bMat, {
        pos: [fx, deckY + 0.16 + rad * 0.45, fz],
        scale: [1.15, 0.85, 1.15],
      });
    }
  }

  if (level === 1 && choice === 1) {
    // Three straw skeps, each on a little wooden stool by the flowerbeds.
    for (const [x,z] of [[-.76,.42],[.76,.42],[.45,-.66]] as const) {
      staticB.addBox(.3,.1,.28,mats.woodDark,{pos:[x,deckY+.05,z]});
      for(let j=0;j<5;j++){
        const radius=.145-.004*j*j;
        staticB.addCylinder(radius-.009,radius,.062,9,j%2 ? mats.pennantOchre : mats.gold,
          {pos:[x,deckY+.13+j*.058,z]});
      }
      staticB.addBox(.076,.046,.023,mats.woodDark,{pos:[x,deckY+.157,z+.134]});
    }
  }

  // Carved stone balustrades on levels 2-4
  if (level >= 2) {
    const bx = rx - 0.1;
    const bz = rz - 0.1;
    const ch = chamfer * 0.92;
    addBalustradeRun(staticB, -bx, bz - ch, -bx, -bz + ch, deckY, mats.stoneMasonry, mats.stoneDark, 4);
    addBalustradeRun(staticB, bx, bz - ch, bx, -bz + ch, deckY, mats.stoneMasonry, mats.stoneDark, 4);
    // Leave an opening for the landward walk.
    addBalustradeRun(staticB, -bx + ch, -bz, -.4, -bz, deckY, mats.stoneMasonry, mats.stoneDark, 2);
    addBalustradeRun(staticB, .4, -bz, bx - ch, -bz, deckY, mats.stoneMasonry, mats.stoneDark, 2);
  }

  // Ornate corner blossom urns (Level 3-4)
  if (level >= 3) {
    const urnSpots: ReadonlyArray<readonly [number, number]> = [
      [-1.16, 1.06],
      [1.16, 1.06],
      [-1.24, -1.04],
      [1.24, -1.04],
    ];
    for (let i = 0; i < urnSpots.length; i++) {
      const [ux, uz] = urnSpots[i]!;
      addSculptedUrn(
        staticB,
        mats,
        ux,
        deckY,
        uz,
        pal.urnMat,
        i % 2 === 0 ? pal.blossomA : pal.blossomB,
        mats.foliagePineLight,
      );
    }
  }

  // Warm garden post lanterns (always luminous at night)
  const lanternCoords: ReadonlyArray<readonly [number, number]> =
    level === 1
      ? [
          [-0.64, 0.84],
          [0.64, 0.84],
        ]
      : [
          [-0.74, 1.18],
          [0.74, 1.18],
          [-1.34, -0.06],
          [1.34, -0.06],
        ];
  for (const [lx, lz] of lanternCoords) {
    addPostLantern(staticB, mats, lx, deckY, lz, level === 1 ? 0.56 : 0.68, mats.stoneDark);
  }

  // 3. Central Sculpted Fountain (grows across all 4 stages; choice changes centerpiece exhibit!)
  const fZ = level === 1 ? 0.22 : level === 2 ? 0.44 : 0.64;
  const basinR = level === 1 ? 0.36 : level === 2 ? 0.45 : 0.52;
  // Outer octagonal stone fountain rim
  staticB.addCylinder(basinR, basinR + 0.04, 0.2, 8, mats.stoneMasonry, {
    pos: [0, deckY + 0.1, fZ],
  });
  // Glowing aqua/copper reflective fountain water pool
  staticB.addCylinder(basinR - 0.06, basinR - 0.06, 0.17, 8, mats.copperPatina, {
    pos: [0, deckY + 0.105, fZ],
  });
  // Central fountain pedestal
  const pedH = level === 1 ? 0.34 : level === 2 ? 0.56 : 0.72;
  staticB.addCylinder(0.08, 0.13, pedH, 8, mats.stoneMasonry, {
    pos: [0, deckY + 0.1 + pedH * 0.5, fZ],
  });

  if (level >= 2) {
    // Second sculpted bowl tier
    staticB.addCylinder(0.24, 0.11, 0.12, 8, mats.stoneMasonry, {
      pos: [0, deckY + 0.54, fZ],
    });
    staticB.addCylinder(0.2, 0.2, 0.03, 8, mats.copperPatina, {
      pos: [0, deckY + 0.59, fZ],
    });
  }
  if (level >= 3) {
    // Third upper basin rim + warm underwater lantern ring
    staticB.addCylinder(0.15, 0.07, 0.1, 8, mats.gold, {
      pos: [0, deckY + 0.82, fZ],
    });
    staticB.addCylinder(0.06, 0.06, 0.06, 6, mats.windowGlow, {
      pos: [0, deckY + 0.64, fZ],
    });
  }

  // Choice-distinctive fountain & garden exhibit sculpture!
  const exhibitY = deckY + (level === 1 ? 0.46 : level === 2 ? 0.68 : 0.9);
  if (choice === 0) {
    // Choice 0 Exhibit: Blooming Gilded Rose-Lotus Crown (arching crimson & gold petals)
    for (let p = 0; p < 6; p++) {
      const a = (p / 6) * Math.PI * 2;
      staticB.addCone(0.055, 0.18, 5, p % 2 === 0 ? mats.gold : mats.pennantRed, {
        pos: [Math.cos(a) * 0.09, exhibitY + 0.06, fZ + Math.sin(a) * 0.09],
        rot: [Math.sin(a) * 0.55, 0, -Math.cos(a) * 0.55],
      });
    }
    staticB.add(new THREE.OctahedronGeometry(0.065, 0), mats.gold, {
      pos: [0, exhibitY + 0.14, fZ],
    });
  } else {
    // Choice 1 Exhibit: Botanical Copper-Patina Armillary Sundial & Azure Pearl
    staticB.add(new THREE.TorusGeometry(0.13, 0.018, 5, 12), mats.copperPatina, {
      pos: [0, exhibitY + 0.11, fZ],
      rot: [0.4, 0, 0],
    });
    staticB.add(new THREE.TorusGeometry(0.13, 0.018, 5, 12), mats.gold, {
      pos: [0, exhibitY + 0.11, fZ],
      rot: [0.4, Math.PI * 0.5, 0.25],
    });
    staticB.add(new THREE.IcosahedronGeometry(0.055, 0), mats.pennantBlue, {
      pos: [0, exhibitY + 0.11, fZ],
    });
  }

  // Level 1 humble garden bench framed by a petite climbing-blossom trellis arch
  if (level === 1) {
    staticB.addBox(0.56, 0.05, 0.2, mats.woodPlank, { pos: [0, deckY + 0.24, -0.44] });
    staticB.addBox(0.56, 0.18, 0.05, mats.woodPlank, { pos: [0, deckY + 0.36, -0.52] });
    for (const sx of [-0.22, 0.22]) {
      staticB.addBox(0.06, 0.24, 0.18, mats.stoneDark, { pos: [sx, deckY + 0.12, -0.44] });
    }
    // Petite timber garden arch behind bench (reads clearly at default zoom, y ~ 1.36)
    const archZ = -0.62;
    for (const sx of [-0.38, 0.38]) {
      staticB.addCylinder(0.032, 0.042, 0.78, 6, mats.woodDark, {
        pos: [sx, deckY + 0.39, archZ],
      });
    }
    staticB.add(createArchRibGeo(0.76, 0.32, 0.055, 0.075, 6), mats.woodDark, {
      pos: [0, deckY + 0.76, archZ],
    });
    for (let k = 0; k < 5; k++) {
      const a = Math.PI * (0.14 + (k / 4) * 0.72);
      const ax = Math.cos(a) * 0.4;
      const ay = deckY + 0.78 + Math.sin(a) * 0.34;
      staticB.add(new THREE.IcosahedronGeometry(0.07, 0), mats.foliagePineLight, {
        pos: [ax, ay, archZ + 0.02],
      });
      staticB.add(new THREE.IcosahedronGeometry(0.048, 0), k % 2 === 0 ? pal.blossomA : pal.blossomB, {
        pos: [ax, ay + 0.045, archZ + 0.06],
      });
    }
  }

  // Level 2 Rear Floral Rose Pergola Arch
  if (level === 2) {
    const pZ = -0.78;
    for (const sx of [-0.54, 0.54]) {
      staticB.addCylinder(0.055, 0.07, 1.24, 6, mats.plasterPlain, {
        pos: [sx, deckY + 0.62, pZ],
      });
      staticB.addBox(0.16, 0.1, 0.16, mats.stoneMasonry, { pos: [sx, deckY + 0.05, pZ] });
      staticB.addBox(0.16, 0.08, 0.16, mats.stoneMasonry, { pos: [sx, deckY + 1.26, pZ] });
    }
    staticB.add(createArchRibGeo(1.08, 0.44, 0.08, 0.14, 8), mats.woodDark, {
      pos: [0, deckY + 1.26, pZ],
    });
    // Cross trellis slats & climbing blossoms along pergola
    for (let k = -2; k <= 2; k++) {
      staticB.addBox(0.04, 0.04, 0.42, mats.woodPlank, {
        pos: [k * 0.24, deckY + 1.48 + (1 - Math.abs(k) * 0.28) * 0.22, pZ],
      });
    }
    for (let k = 0; k < 7; k++) {
      const a = Math.PI * (0.08 + (k / 6) * 0.84);
      const ax = Math.cos(a) * 0.56;
      const ay = deckY + 1.28 + Math.sin(a) * 0.46;
      staticB.add(new THREE.IcosahedronGeometry(0.085, 0), mats.foliagePineLight, {
        pos: [ax, ay, pZ + 0.04],
      });
      staticB.add(new THREE.IcosahedronGeometry(0.055, 0), k % 2 === 0 ? pal.blossomA : pal.blossomB, {
        pos: [ax, ay + 0.05, pZ + 0.09],
      });
    }
    // Hanging warm lantern inside pergola arch
    staticB.addCylinder(0.015, 0.015, 0.2, 4, mats.gold, { pos: [0, deckY + 1.56, pZ] });
    staticB.add(new THREE.OctahedronGeometry(0.09, 0), mats.windowGlow, {
      pos: [0, deckY + 1.4, pZ],
    });
  }

  // 4. Level 3-4: Arched Glass Orangery Gazebo (+ Level 4 Conservatory Cupola & Wings!)
  if (level >= 3) {
    const oZ = -0.46;
    const oR = 0.62;
    const baseY = deckY + 0.14;
    // Octagonal stepped marble/stone orangery plinth
    staticB.addCylinder(oR + 0.12, oR + 0.16, 0.14, 8, mats.stoneMasonry, {
      pos: [0, deckY + 0.07, oZ],
    });
    // Low kneewall under glass arches
    staticB.addCylinder(oR + 0.02, oR + 0.04, 0.24, 8, mats.plasterPlain, {
      pos: [0, baseY + 0.12, oZ],
    });
    // Glowing conservatory glass cylinder core (visible through arched colonnade ribs!)
    const glassH = 1.18;
    staticB.addCylinder(oR - 0.06, oR - 0.06, glassH, 8, mats.windowGlow, {
      pos: [0, baseY + 0.22 + glassH * 0.5, oZ],
    });
    // 8 sculpted perimeter stone pilasters & arched copper/gold conservatory ribs
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const px = Math.cos(ang) * oR;
      const pz = oZ + Math.sin(ang) * oR;
      staticB.addCylinder(0.036, 0.044, glassH + 0.14, 6, mats.plasterPlain, {
        pos: [px, baseY + 0.2 + (glassH + 0.14) * 0.5, pz],
      });
      // Arched conservatory frame spanning between adjacent pilasters
      const nextAng = ((i + 1) / 8) * Math.PI * 2 + Math.PI / 8;
      const midAng = (ang + nextAng) * 0.5;
      const span = 2 * oR * Math.sin(Math.PI / 8);
      const ax = Math.cos(midAng) * (oR * Math.cos(Math.PI / 8));
      const az = oZ + Math.sin(midAng) * (oR * Math.cos(Math.PI / 8));
      staticB.add(createArchRibGeo(span, 0.22, 0.036, 0.055, 6), mats.gold, {
        pos: [ax, baseY + 0.22 + glassH - 0.22, az],
        rot: [0, -midAng + Math.PI * 0.5, 0],
      });
    }
    // Ornate cornice ring
    const corniceY = baseY + 0.22 + glassH;
    staticB.addCylinder(oR + 0.1, oR + 0.04, 0.1, 8, mats.plasterPlain, {
      pos: [0, corniceY + 0.05, oZ],
    });
    staticB.addCylinder(oR + 0.12, oR + 0.12, 0.04, 8, mats.gold, {
      pos: [0, corniceY + 0.11, oZ],
    });

    // Ribbed Glass & Patina Orangery Dome
    const domeY = corniceY + 0.12;
    const domeH = level === 3 ? 0.72 : 0.66;
    staticB.add(createRibbedDomeGeo(oR + 0.03, domeH, 8, 5), pal.roofAccent, {
      pos: [0, domeY, oZ],
    });
    // Vertical gilded dome ribs curving over the dome
    for (let i = 0; i < 4; i++) {
      staticB.add(createArchRibGeo((oR + 0.045) * 2, domeH + 0.02, 0.028, 0.03, 8), mats.gold, {
        pos: [0, domeY, oZ],
        rot: [0, (i / 4) * Math.PI, 0],
      });
    }

    // Welcoming +Z arched glass conservatory portal projecting forward
    const portal = createArchedPortal(0.54, 0.92, mats.stoneMasonry, mats.windowGlow, mats.stoneDark);
    bakeGroupIntoBuilder(staticB, portal, [0, baseY, oZ + oR - 0.02]);

    if (level === 3) {
      // Level 3 ornamental dome spire cap
      staticB.addCylinder(0.08, 0.14, 0.16, 8, mats.gold, { pos: [0, domeY + domeH + 0.04, oZ] });
      staticB.addCone(0.07, 0.28, 6, mats.copperPatina, { pos: [0, domeY + domeH + 0.24, oZ] });
    } else {
      // Level 4: Second-Story Vaulted Glass Cupola Lantern + Flanking Floral Colonnade Wings!
      const cupBaseY = domeY + domeH - 0.04;
      staticB.addCylinder(0.28, 0.31, 0.08, 8, mats.plasterPlain, { pos: [0, cupBaseY + 0.04, oZ] });
      staticB.addCylinder(0.23, 0.23, 0.44, 8, mats.windowGlow, { pos: [0, cupBaseY + 0.3, oZ] });
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        staticB.addCylinder(0.018, 0.022, 0.46, 5, mats.gold, {
          pos: [Math.cos(ang) * 0.25, cupBaseY + 0.3, oZ + Math.sin(ang) * 0.25],
        });
      }
      staticB.add(createRibbedDomeGeo(0.29, 0.34, 8, 4), pal.roofAccent, {
        pos: [0, cupBaseY + 0.52, oZ],
      });
      staticB.addCylinder(0.025, 0.04, 0.2, 6, mats.gold, {
        pos: [0, cupBaseY + 0.92, oZ],
      });

      // Flanking Arched Floral Colonnade Wings with striped garden sun-awnings
      for (const sx of [-1, 1]) {
        const wx = sx * 0.92;
        const wz = oZ + 0.02;
        staticB.addBox(0.56, 0.1, 0.44, mats.stoneMasonry, { pos: [wx, deckY + 0.05, wz] });
        staticB.addCylinder(0.036, 0.044, 1.06, 6, mats.plasterPlain, {
          pos: [wx + sx * 0.22, deckY + 0.62, wz + 0.16],
        });
        staticB.addCylinder(0.036, 0.044, 1.06, 6, mats.plasterPlain, {
          pos: [wx + sx * 0.22, deckY + 0.62, wz - 0.16],
        });
        staticB.add(createArchRibGeo(0.46, 0.24, 0.038, 0.06, 6), mats.gold, {
          pos: [wx, deckY + 1.06, wz + 0.16],
        });
        const awning = createDrapedAwning(0.54, 0.36, 0.18, pal.awningMat, mats.woodDark);
        bakeGroupIntoBuilder(staticB, awning, [wx, deckY + 1.24, wz + 0.12]);
        // Flowering window boxes atop wing cornice
        staticB.add(new THREE.IcosahedronGeometry(0.11, 0), pal.blossomA, {
          pos: [wx + sx * 0.06, deckY + 1.38, wz - 0.02],
          scale: [1.3, 0.7, 1.0],
        });
      }

      // Grand Golden Entrance Rose-Arch framing the +Z stairs
      const archZ = 1.32;
      for (const sx of [-0.42, 0.42]) {
        staticB.addCylinder(0.038, 0.048, 0.98, 6, mats.plasterPlain, {
          pos: [sx, deckY + 0.49, archZ],
        });
      }
      staticB.add(createArchRibGeo(0.84, 0.38, 0.055, 0.08, 8), mats.gold, {
        pos: [0, deckY + 0.96, archZ],
      });
      for (let k = 0; k < 5; k++) {
        const a = Math.PI * (0.12 + (k / 4) * 0.76);
        staticB.add(new THREE.IcosahedronGeometry(0.065, 0), k % 2 === 0 ? pal.blossomA : pal.blossomB, {
          pos: [Math.cos(a) * 0.44, deckY + 0.98 + Math.sin(a) * 0.4, archZ + 0.03],
        });
      }
    }
  }

  // 5. Sculpted Ornamental Tree Trunks (static) & Swaying Blossoming Canopies (batched animated!)
  const canopyGroup = new THREE.Group();
  canopyGroup.name = "garden-canopies";
  canopyGroup.userData.animated = true;
  group.add(canopyGroup);
  const canopyB = new CouncilBatch(mats);

  interface TreeSpec {
    readonly x: number;
    readonly z: number;
    readonly trunkH: number;
    readonly crownR: number;
    readonly style: "broad" | "cypress" | "shrub";
    readonly seed: number;
  }

  const trees: TreeSpec[] =
    level === 1
      ? [
          { x: -0.82, z: -0.22, trunkH: 0.24, crownR: 0.28, style: "shrub", seed: 11 },
          { x: 0.82, z: -0.22, trunkH: 0.24, crownR: 0.28, style: "shrub", seed: 23 },
        ]
      : level === 2
        ? [
            { x: -1.04, z: -0.08, trunkH: 0.74, crownR: 0.4, style: "broad", seed: 31 },
            { x: 1.04, z: -0.08, trunkH: 0.74, crownR: 0.4, style: "broad", seed: 47 },
            { x: -0.92, z: -0.92, trunkH: 0.42, crownR: 0.24, style: "cypress", seed: 53 },
            { x: 0.92, z: -0.92, trunkH: 0.42, crownR: 0.24, style: "cypress", seed: 61 },
          ]
        : [
            { x: -1.16, z: 0.46, trunkH: 0.72, crownR: 0.36, style: "broad", seed: 71 },
            { x: 1.16, z: 0.46, trunkH: 0.72, crownR: 0.36, style: "broad", seed: 83 },
            { x: -1.18, z: -0.82, trunkH: 0.5, crownR: 0.25, style: "cypress", seed: 97 },
            { x: 1.18, z: -0.82, trunkH: 0.5, crownR: 0.25, style: "cypress", seed: 107 },
          ];

  for (const tr of trees) {
    // Trunk in static island batch
    staticB.addCylinder(0.048, 0.082, tr.trunkH, 6, mats.bark, {
      pos: [tr.x, deckY + 0.1 + tr.trunkH * 0.5, tr.z],
    });
    const topY = deckY + 0.1 + tr.trunkH;
    if (tr.style === "cypress") {
      // Sculpted tiered Mediterranean garden cypress spire
      canopyB.addCone(tr.crownR, tr.crownR * 3.1, 7, mats.foliagePineDark, {
        pos: [tr.x, topY + tr.crownR * 1.35, tr.z],
      });
      canopyB.addCone(tr.crownR * 0.74, tr.crownR * 2.2, 7, mats.foliagePineLight, {
        pos: [tr.x, topY + tr.crownR * 2.2, tr.z],
      });
      canopyB.add(new THREE.OctahedronGeometry(0.075, 0), pal.blossomB, {
        pos: [tr.x, topY + tr.crownR * 3.35, tr.z],
      });
    } else {
      // Lush multi-lobe sculpted canopy dotted with colorful blossoms
      canopyB.add(
        createSculptedCanopyGeo(tr.crownR, tr.crownR * 0.82, tr.crownR, tr.seed),
        tr.style === "shrub" ? mats.foliagePineLight : pal.foliageAccent,
        { pos: [tr.x, topY + tr.crownR * 0.55, tr.z] },
      );
      canopyB.add(
        createSculptedCanopyGeo(tr.crownR * 0.72, tr.crownR * 0.65, tr.crownR * 0.72, tr.seed + 5),
        mats.foliageOakSun,
        { pos: [tr.x + tr.crownR * 0.25, topY + tr.crownR * 0.88, tr.z + tr.crownR * 0.16] },
      );
      // Vivid flower clusters nestled across the canopy
      const bloomPts: ReadonlyArray<readonly [number, number, number]> = [
        [tr.crownR * 0.62, tr.crownR * 0.65, tr.crownR * 0.45],
        [-tr.crownR * 0.55, tr.crownR * 0.72, tr.crownR * 0.36],
        [0.04, tr.crownR * 1.12, -tr.crownR * 0.12],
        [-tr.crownR * 0.3, tr.crownR * 0.45, -tr.crownR * 0.55],
      ];
      for (let bIdx = 0; bIdx < bloomPts.length; bIdx++) {
        const [ox, oy, oz] = bloomPts[bIdx]!;
        canopyB.add(
          new THREE.IcosahedronGeometry(0.072, 0),
          bIdx % 2 === 0 ? pal.blossomA : pal.blossomB,
          { pos: [tr.x + ox, topY + oy, tr.z + oz] },
        );
      }
    }
  }
  canopyB.buildInto(canopyGroup, "garden-canopies-batch");

  // Flag poles on Levels 3-4 go directly into staticB for single-batch efficiency
  const gardenFlagPoles: ReadonlyArray<readonly [number, number, number]> =
    level >= 3
      ? [
          [-1.36, deckY + 1.38, 0.88],
          [1.36, deckY + 1.38, 0.88],
        ]
      : [];
  for (const [fx, , fz] of gardenFlagPoles) {
    staticB.addCylinder(0.016, 0.024, 1.36, 5, mats.woodDark, { pos: [fx, deckY + 0.68, fz] });
  }

  // Flush static island geometry
  staticB.buildInto(group, "garden-static");

  // 6. Animated Fountain Water Jets (1 draw call for entire leaping multi-jet bundle!)
  const fountainGroup = new THREE.Group();
  fountainGroup.name = "garden-fountain-jets";
  fountainGroup.userData.animated = true;
  const jetBaseY = deckY + (level === 1 ? 0.32 : level === 2 ? 0.58 : 0.78);
  fountainGroup.position.set(0, jetBaseY, fZ);
  group.add(fountainGroup);

  const jetCount = level === 1 ? 4 : level === 2 ? 4 : 6;
  const jetArcR = level === 1 ? 0.26 : level === 2 ? 0.34 : 0.42;
  const jetArcH = level === 1 ? 0.32 : level === 2 ? 0.48 : 0.62;
  const outerJetsMesh = new THREE.Mesh(
    createFountainJetBundleGeo(jetCount, jetArcR, jetArcH, 0.022, false),
    mats.pennantCream,
  );
  outerJetsMesh.name = "garden-jets-outer";
  fountainGroup.add(outerJetsMesh);

  const centerPlumeMesh = new THREE.Mesh(
    createFountainJetBundleGeo(3, jetArcR * 0.42, jetArcH * 1.18, 0.024, true),
    mats.woolWhite,
  );
  centerPlumeMesh.name = "garden-jets-plume";
  fountainGroup.add(centerPlumeMesh);

  // 7. Level 4 Kinetic Spinning Botanical Wind-Flower Finial + Floating Lotus Lanterns + Garden Pennants
  let cupolaSpinner: THREE.Group | null = null;
  if (level >= 4) {
    cupolaSpinner = new THREE.Group();
    cupolaSpinner.name = "garden-cupola-finial";
    cupolaSpinner.userData.animated = true;
    // Cupola apex height: deckY(0.24)+0.14 + 0.22 + 1.18 + 0.12 + 0.66 - 0.04 + 0.92 = 3.44
    const finY = 3.56;
    cupolaSpinner.position.set(0, finY, -0.46);
    const finB = new CouncilBatch(mats);
    finB.addCylinder(0.02, 0.028, 0.42, 6, mats.gold, { pos: [0, 0.21, 0] });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      finB.addCone(0.05, 0.22, 5, i % 2 === 0 ? mats.gold : pal.blossomA, {
        pos: [Math.cos(a) * 0.14, 0.28, Math.sin(a) * 0.14],
        rot: [Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1],
      });
    }
    finB.add(new THREE.OctahedronGeometry(0.085, 0), mats.windowGlow, { pos: [0, 0.46, 0] });
    finB.buildInto(cupolaSpinner, "garden-finial-batch");
    group.add(cupolaSpinner);
  }

  // Fluttering garden pennants (Levels 3-4)
  const flags: Array<{ mesh: THREE.Object3D; baseYaw: number; phase: number }> = [];
  if (gardenFlagPoles.length > 0) {
    const flagGroup = new THREE.Group();
    flagGroup.name = "garden-flags";
    flagGroup.userData.animated = true;
    group.add(flagGroup);
    for (let i = 0; i < gardenFlagPoles.length; i++) {
      const [fx, fy, fz] = gardenFlagPoles[i]!;
      const fl = createSwallowtailFlag(0.36, 0.15, i === 0 ? pal.bannerMat : pal.blossomB);
      fl.position.set(fx, fy - 0.08, fz);
      flagGroup.add(fl);
      flags.push({ mesh: fl, baseYaw: i === 0 ? 0.2 : -0.2, phase: 0.7 + i * 2.1 });
    }
  }

  // Level 4 twin floating water-lily lantern floats at the front water corners (y = 0)
  let lotusFloatGroup: THREE.Group | null = null;
  if (level >= 4) {
    lotusFloatGroup = new THREE.Group();
    lotusFloatGroup.name = "garden-lotus-floats";
    lotusFloatGroup.userData.animated = true;
    const lfB = new CouncilBatch(mats);
    for (const sx of [-1, 1]) {
      const lx = sx * 1.44;
      const lz = 1.44;
      // Floating lily pad base
      lfB.addCylinder(0.16, 0.18, 0.05, 7, mats.foliagePineLight, { pos: [lx, 0.01, lz] });
      // Lotus petals & warm glowing core
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2;
        lfB.addCone(0.045, 0.12, 4, pal.blossomA, {
          pos: [lx + Math.cos(a) * 0.075, 0.07, lz + Math.sin(a) * 0.075],
          rot: [Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7],
        });
      }
      lfB.add(new THREE.OctahedronGeometry(0.06, 0), mats.windowGlow, { pos: [lx, 0.1, lz] });
    }
    lfB.buildInto(lotusFloatGroup, "garden-lotus-batch");
    group.add(lotusFloatGroup);
  }

  const phaseOff = choice * 1.15;
  const animate = (timeSec: number, _islandHour?: number): void => {
    const t = Number.isFinite(timeSec) ? timeSec : 0;

    // Lively pulsing fountain water jets & gentle rotating spray mist
    const pulse1 = 0.88 + Math.sin(t * 3.4 + phaseOff) * 0.14;
    const pulse2 = 0.86 + Math.sin(t * 4.2 + phaseOff + 1.4) * 0.18;
    outerJetsMesh.scale.set(1, pulse1, 1);
    outerJetsMesh.rotation.y = t * 0.35;
    centerPlumeMesh.scale.set(1, pulse2, 1);
    centerPlumeMesh.rotation.y = -t * 0.55;

    // Gentle harbor breeze rustling sculpted flowering canopies (tiny amplitude keeps strict bounds)
    canopyGroup.position.x = Math.sin(t * 1.35 + phaseOff) * 0.022;
    canopyGroup.position.z = Math.cos(t * 1.05 + phaseOff) * 0.016;

    // Fluttering garden pennants
    for (let i = 0; i < flags.length; i++) {
      const f = flags[i]!;
      f.mesh.rotation.y = f.baseYaw + Math.sin(t * 3.3 + f.phase) * 0.24;
    }

    // Level 4 rotating botanical cupola wind-flower finial
    if (cupolaSpinner) {
      cupolaSpinner.rotation.y = t * 0.75 + phaseOff;
    }

    // Level 4 bobbing lotus water lanterns
    if (lotusFloatGroup) {
      lotusFloatGroup.position.y = Math.sin(t * 1.85 + phaseOff) * 0.032;
    }
  };

  animate(0);
  return { group, animate };
}

// ============================================================================
// 2. CRAFT LANDMARK — Whimsical Clockmakers' Workshop & Brass Gear Clocktower
// ============================================================================

interface CraftPalette {
  readonly roofMain: THREE.Material;
  readonly roofAccent: THREE.Material;
  readonly awningMat: THREE.Material;
  readonly bannerA: THREE.Material;
  readonly bannerB: THREE.Material;
  readonly automatonAccent: THREE.Material;
}

function getCraftPalette(mats: PaintedMaterialBank, choice: CouncilChoice): CraftPalette {
  if (choice === 0) {
    // Sun & Brass Horology Atelier
    return {
      roofMain: mats.roofTerracotta,
      roofAccent: mats.roofCrimson,
      awningMat: mats.stripeOchre,
      bannerA: mats.pennantRed,
      bannerB: mats.pennantOchre,
      automatonAccent: mats.gold,
    };
  }
  // Star & Patina-Copper Horology Atelier
  return {
    roofMain: mats.roofSlate,
    roofAccent: mats.copperPatina,
    awningMat: mats.stripeBlue,
    bannerA: mats.pennantBlue,
    bannerB: mats.pennantCream,
    automatonAccent: mats.copperPatina,
  };
}

interface Automaton {
  rig: THREE.Group;
  figure: VillagerRig;
  strikes: boolean;
}

/** A clockwork citizen on a brass pedestal, with a winding key in the back. */
function buildAutomatonRig(mats: PaintedMaterialBank, choice: CouncilChoice, name: string): Automaton {
  const rig = new THREE.Group();
  rig.name = name;
  rig.userData.animated = true;
  const b = new CouncilBatch(mats);
  b.addCylinder(0.115, 0.135, 0.03, 10, mats.woodDark, { pos: [0, 0.015, 0] });
  b.addCylinder(0.1, 0.112, 0.03, 10, mats.gold, { pos: [0, 0.045, 0] });
  // Winding key
  b.addCylinder(0.007, 0.007, 0.07, 5, mats.gold, { pos: [0, 0.29, -0.085], rot: [Math.PI / 2, 0, 0] });
  for (const side of [-1, 1]) {
    b.add(new THREE.TorusGeometry(0.022, 0.007, 4, 8), mats.gold, { pos: [side * 0.022, 0.29, -0.12] });
  }
  b.buildInto(rig, `${name}-batch`);

  // The smith strikes the hour. The stargazer lifts an astrolabe.
  const strikes = choice === 0;
  const figure = createVillager3D(mats, strikes ? 0x96693f : 0x4d617c, strikes ? 0x6b5e4e : 0x4c535b, strikes
    ? { garmentStyle: "apron", hatStyle: "flatcap", beard: "beard", neckwear: "kerchief", shirtColor: 0xb0543e, seed: 811, scale: 0.6, closeUp: true }
    : { garmentStyle: "coat", hatStyle: "bowler", beard: "whiskers", old: true, neckwear: "cravat", accentColor: 0x9c7434, seed: 812, scale: 0.6, closeUp: true });
  figure.group.position.y = 0.06;
  const held = new CouncilBatch(mats);
  if (strikes) {
    held.addCylinder(0.011, 0.013, 0.24, 5, mats.woodPlank, { pos: [0, FIGURE.hand, 0.1], rot: [Math.PI / 2, 0, 0] });
    held.addBox(0.05, 0.1, 0.055, mats.gold, { pos: [0, FIGURE.hand, 0.21] });
  } else {
    held.add(new THREE.TorusGeometry(0.075, 0.011, 4, 12), mats.copperPatina, { pos: [0, FIGURE.hand - 0.08, 0.05] });
    held.add(new THREE.TorusGeometry(0.052, 0.008, 4, 9), mats.gold, { pos: [0, FIGURE.hand - 0.08, 0.05], rot: [0.5, 1.1, 0] });
    held.add(new THREE.OctahedronGeometry(0.026, 0), mats.windowGlow, { pos: [0, FIGURE.hand - 0.08, 0.05] });
  }
  held.buildInto(figure.rightArm, `${name}-tool`);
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

function buildCraftLandmark(
  mats: PaintedMaterialBank,
  level: 1 | 2 | 3 | 4,
  choice: CouncilChoice,
): AnimatedModel {
  const pal = getCraftPalette(mats, choice);
  const group = new THREE.Group();
  group.name = `council-craft-l${level}-c${choice}`;

  const staticB = new CouncilBatch(mats);

  // 1. Bolted Timber-Piling Wharf Platform (anchored below waterline y = -0.44)
  const rx = level === 1 ? 1.22 : level === 2 ? 1.44 : 1.56;
  const rz = level === 1 ? 1.12 : level === 2 ? 1.32 : 1.46;
  const deckY = 0.26;

  // Heavy seabed timber pilings grid plunging deep below y=0
  const pileXs = level === 1 ? [-1.08, 0, 1.08] : [-1.34, -0.46, 0.46, 1.34];
  const pileZs = level === 1 ? [-0.98, 0, 0.98] : [-1.26, -0.42, 0.42, 1.26];
  for (const px of pileXs) {
    for (const pz of pileZs) {
      // At Level 4, keep the front-right corner open for the moored supply skiff berth
      if (level >= 4 && px > 0.7 && pz > 0.6) continue;
      staticB.addCylinder(0.085, 0.095, 0.76, 6, mats.timberLog, {
        pos: [px, -0.06, pz],
      });
    }
  }
  // Stone counterweight foundation caisson under the clocktower core
  staticB.add(createChamferedPlinthGeo(0.86, 0.82, -0.42, deckY - 0.04, 0.18), mats.stoneDark, {
    pos: [0.06, 0, -0.22],
  });

  // Heavy dark timber deck stringers & planked wharf floor
  if (level >= 4) {
    // L-shaped cutaway wharf deck leaving open water berth at (+x, +z) for moored skiff
    staticB.addBox(rx * 2, 0.1, rz * 1.26, mats.woodDark, { pos: [0, deckY - 0.08, -rz * 0.37] });
    staticB.addBox(rx * 1.94, 0.08, rz * 1.22, mats.woodPlank, { pos: [0, deckY - 0.01, -rz * 0.37] });
    staticB.addBox(rx * 1.24, 0.1, rz * 0.8, mats.woodDark, { pos: [-rx * 0.38, deckY - 0.08, rz * 0.6] });
    staticB.addBox(rx * 1.18, 0.08, rz * 0.76, mats.woodPlank, { pos: [-rx * 0.38, deckY - 0.01, rz * 0.6] });
  } else {
    staticB.add(createChamferedPlinthGeo(rx, rz, deckY - 0.14, deckY - 0.04, 0.2), mats.woodDark);
    staticB.add(createChamferedPlinthGeo(rx - 0.04, rz - 0.04, deckY - 0.04, deckY + 0.03, 0.18), mats.woodPlank);
  }

  // +Z wooden landing steps & mooring bollards
  const stepX = level >= 4 ? -0.44 : 0;
  staticB.addBox(0.68, 0.14, 0.22, mats.woodPlank, { pos: [stepX, 0.15, rz + 0.06] });
  staticB.addBox(0.68, 0.1, 0.18, mats.woodDark, { pos: [stepX, 0.04, rz + 0.16] });
  addMooringBollard(staticB, mats, -rx + 0.2, deckY + 0.02, rz - 0.22, mats.woodDark);
  if (level < 4) {
    addMooringBollard(staticB, mats, rx - 0.2, deckY + 0.02, rz - 0.22, mats.woodDark);
  } else {
    addMooringBollard(staticB, mats, 0.24, deckY + 0.02, rz - 0.22, mats.woodDark);
  }

  // Craftsman dockside props: barrels, crates, work bench & glowing wharf lanterns
  const crate = createBracedCrate(mats.woodPlank, mats.woodDark, 0.28);
  bakeGroupIntoBuilder(staticB, crate, [-rx + 0.34, deckY + 0.03, 0.48], [0, 0.25, 0]);
  staticB.add(createBarrelGeo(0.11, 0.28), mats.timberLog, {
    pos: [-rx + 0.68, deckY + 0.03, 0.62],
  });
  addPostLantern(staticB, mats, -rx + 0.24, deckY + 0.02, rz - 0.52, 0.62, mats.woodDark);
  addPostLantern(
    staticB,
    mats,
    level >= 4 ? 0.26 : rx - 0.24,
    deckY + 0.02,
    rz - 0.52,
    0.62,
    mats.woodDark,
  );

  // 2. Whimsical Half-Timbered Clockmaker's Workshop Building
  const wsW = level === 1 ? 1.24 : level === 2 ? 1.38 : 1.56;
  const wsD = level === 1 ? 0.96 : 1.04;
  const wsH = level === 1 ? 0.66 : 0.78;
  const wsX = level >= 3 ? -0.34 : -0.1;
  const wsZ = -0.22;

  // Stone masonry base & half-timbered fachwerk walls
  staticB.addBox(wsW + 0.06, 0.16, wsD + 0.06, mats.stoneMasonry, { pos: [wsX, deckY + 0.1, wsZ] });
  staticB.addBox(wsW, wsH, wsD, mats.plasterFachwerk, { pos: [wsX, deckY + 0.18 + wsH * 0.5, wsZ] });
  // Corner dark timber posts
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      staticB.addBox(0.08, wsH + 0.06, 0.08, mats.woodDark, {
        pos: [wsX + sx * (wsW * 0.5), deckY + 0.18 + wsH * 0.5, wsZ + sz * (wsD * 0.5)],
      });
    }
  }
  // Sweeping bell-cast workshop gable roof
  const wsRoofY = deckY + 0.18 + wsH;
  const wsRoof = createCurvedGableRoof(wsW, wsD, 0.54, pal.roofMain, mats.plasterFachwerk, mats.woodDark, {
    eaveOut: 0.12,
    gableOut: 0.12,
    finials: true,
    rafterTails: true,
  });
  bakeGroupIntoBuilder(staticB, wsRoof, [wsX, wsRoofY, wsZ]);

  // Glowing workshop windows & welcoming +Z arched workshop door
  const door = createArchedPortal(0.36, 0.56, mats.woodDark, mats.windowGlow, mats.stoneDark);
  bakeGroupIntoBuilder(staticB, door, [wsX - 0.24, deckY + 0.16, wsZ + wsD * 0.5 + 0.01]);
  staticB.addBox(0.32, 0.34, 0.06, mats.windowGlow, {
    pos: [wsX + 0.28, deckY + 0.52, wsZ + wsD * 0.5 + 0.01],
  });
  staticB.addBox(0.36, 0.05, 0.08, mats.woodDark, {
    pos: [wsX + 0.28, deckY + 0.35, wsZ + wsD * 0.5 + 0.02],
  });
  // Side glowing workshop window
  staticB.addBox(0.06, 0.32, 0.34, mats.windowGlow, {
    pos: [wsX - wsW * 0.5 - 0.01, deckY + 0.54, wsZ],
  });

  // Level 2+: Striped craftsman awning & stone chimney
  if (level >= 2) {
    const awning = createDrapedAwning(0.76, 0.36, 0.2, pal.awningMat, mats.woodDark);
    bakeGroupIntoBuilder(staticB, awning, [wsX - 0.18, deckY + 0.86, wsZ + wsD * 0.5 + 0.02]);
    // Stepped stone chimney on workshop rear
    staticB.addBox(0.24, 1.38, 0.24, mats.stoneMasonry, {
      pos: [wsX - wsW * 0.36, deckY + 0.72, wsZ - wsD * 0.32],
    });
    staticB.addBox(0.3, 0.08, 0.3, mats.stoneDark, {
      pos: [wsX - wsW * 0.36, deckY + 1.44, wsZ - wsD * 0.32],
    });
  }

  // Choice-distinctive workshop gable emblem on Level 1-2
  if (level <= 2) {
    const embX = wsX - 0.24;
    const embY = wsRoofY + 0.24;
    const embZ = wsZ + wsD * 0.5 + 0.08;
    if (choice === 0) {
      staticB.add(new THREE.OctahedronGeometry(0.11, 0), mats.gold, { pos: [embX, embY, embZ] });
    } else {
      staticB.add(new THREE.TorusGeometry(0.11, 0.022, 5, 10), mats.copperPatina, {
        pos: [embX, embY, embZ],
      });
    }
  }

  // 3. Rising Clocktower & Belfry (Levels 2, 3, 4)
  const towerX = 0.38;
  const towerZ = -0.26;
  const towerW = level === 2 ? 0.74 : 0.86;
  let clockCenterY = 0;
  let clockFaceZ = 0;
  let clockRadius = 0.24;
  let belfryY = 0;

  if (level >= 2) {
    const shaftH = level === 2 ? 1.36 : level === 3 ? 1.88 : 2.02;
    // Masonry clocktower base + overhanging upper half-timbered clock chamber
    staticB.addBox(towerW, 0.68, towerW, mats.stoneMasonry, {
      pos: [towerX, deckY + 0.34, towerZ],
    });
    staticB.addBox(towerW + 0.08, shaftH - 0.62, towerW + 0.08, mats.plasterFachwerk, {
      pos: [towerX, deckY + 0.66 + (shaftH - 0.62) * 0.5, towerZ],
    });
    // Timber corbels & dark trim bands
    staticB.addBox(towerW + 0.14, 0.08, towerW + 0.14, mats.woodDark, {
      pos: [towerX, deckY + 0.68, towerZ],
    });
    staticB.addBox(towerW + 0.16, 0.08, towerW + 0.16, mats.woodDark, {
      pos: [towerX, deckY + shaftH + 0.04, towerZ],
    });

    clockCenterY = deckY + shaftH - 0.32;
    clockFaceZ = towerZ + (towerW + 0.08) * 0.5 + 0.03;
    clockRadius = level === 2 ? 0.25 : 0.33;

    // Prominent Illuminated +Z Clockface (bezel + glowing face + 12 brass hour studs)
    staticB.addCylinder(clockRadius + 0.055, clockRadius + 0.065, 0.07, 12, pal.automatonAccent, {
      pos: [towerX, clockCenterY, clockFaceZ - 0.01],
      rot: [Math.PI * 0.5, 0, 0],
    });
    staticB.addCylinder(clockRadius, clockRadius, 0.05, 12, mats.windowGlow, {
      pos: [towerX, clockCenterY, clockFaceZ + 0.01],
      rot: [Math.PI * 0.5, 0, 0],
    });
    for (let h = 0; h < 12; h++) {
      const a = (h / 12) * Math.PI * 2;
      const rTick = clockRadius * 0.82;
      staticB.addBox(0.022, h % 3 === 0 ? 0.055 : 0.032, 0.02, mats.woodDark, {
        pos: [towerX + Math.sin(a) * rTick, clockCenterY + Math.cos(a) * rTick, clockFaceZ + 0.04],
        rot: [0, 0, -a],
      });
    }

    if (level === 2) {
      // Level 2 steep hipped turret cap
      const capGeo = createHippedRoofGeo(towerW + 0.22, towerW + 0.22, 0.62, 0.4, 0.4, 0.08);
      staticB.add(capGeo, pal.roofAccent, { pos: [towerX, deckY + shaftH + 0.08, towerZ] });
      staticB.addCylinder(0.02, 0.03, 0.22, 5, mats.gold, {
        pos: [towerX, deckY + shaftH + 0.76, towerZ],
      });
    } else {
      // Level 3-4: Open Timber Belfry Gallery with Arches housing Swinging Bronze Bells!
      belfryY = deckY + shaftH + 0.08;
      const belfryH = 0.58;
      const halfB = towerW * 0.46;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          staticB.addBox(0.085, belfryH, 0.085, mats.woodDark, {
            pos: [towerX + sx * halfB, belfryY + belfryH * 0.5, towerZ + sz * halfB],
          });
        }
      }
      // Stone/timber belfry archways on +Z and -Z
      staticB.add(createStoneArchwayGeo(towerW * 0.88, belfryH, 0.1, 0.11), mats.woodDark, {
        pos: [towerX, belfryY, towerZ + halfB],
      });
      // Belfry roof cornice
      const roofBaseY = belfryY + belfryH;
      staticB.addBox(towerW + 0.22, 0.09, towerW + 0.22, mats.woodDark, {
        pos: [towerX, roofBaseY + 0.04, towerZ],
      });

      if (level === 3) {
        // Level 3 tall faceted spire roof
        staticB.addCone(towerW * 0.72, 0.76, 8, pal.roofAccent, {
          pos: [towerX, roofBaseY + 0.46, towerZ],
        });
        staticB.add(new THREE.OctahedronGeometry(0.08, 0), mats.gold, {
          pos: [towerX, roofBaseY + 0.86, towerZ],
        });
      } else {
        // Level 4: Ornate Onion Horologium Spire + Side Artisan Wing + Upper Carillon Gallery!
        const spireGeo = createOnionSpireGeo(towerW * 0.62, 0.94, 8);
        staticB.add(spireGeo, pal.roofAccent, { pos: [towerX, roofBaseY + 0.08, towerZ] });
        staticB.addCylinder(0.05, 0.08, 0.18, 8, mats.gold, {
          pos: [towerX, roofBaseY + 1.06, towerZ],
        });

        // West elevated gable workshop wing (makes Level 4 silhouette dramatically fuller!)
        const w2X = -1.04;
        const w2Z = -0.32;
        staticB.addBox(0.66, 0.96, 0.84, mats.plasterFachwerk, { pos: [w2X, deckY + 0.48, w2Z] });
        const w2Roof = createCurvedGableRoof(0.68, 0.86, 0.56, pal.roofAccent, mats.plasterFachwerk, mats.woodDark, {
          eaveOut: 0.1,
          gableOut: 0.1,
        });
        bakeGroupIntoBuilder(staticB, w2Roof, [w2X, deckY + 0.96, w2Z], [0, Math.PI * 0.5, 0]);
        staticB.addBox(0.28, 0.34, 0.06, mats.windowGlow, {
          pos: [w2X, deckY + 0.62, w2Z + 0.44],
        });
      }

      // Projecting +Z Automaton Theater Balcony on the clocktower facade
      const balcY = deckY + 0.92;
      const balcZ = towerZ + towerW * 0.5 + 0.24;
      staticB.addBox(0.84, 0.09, 0.4, mats.woodDark, { pos: [towerX, balcY, balcZ] });
      staticB.addBox(0.88, 0.05, 0.44, mats.gold, { pos: [towerX, balcY + 0.055, balcZ] });
      // Decorative carved balcony corbels & front scalloped balustrade
      for (const sx of [-0.34, 0.34]) {
        staticB.addBox(0.08, 0.24, 0.28, mats.woodDark, {
          pos: [towerX + sx, balcY - 0.14, balcZ - 0.06],
          rot: [0.45, 0, 0],
        });
      }
      addBalustradeRun(
        staticB,
        towerX - 0.38,
        balcZ + 0.18,
        towerX + 0.38,
        balcZ + 0.18,
        balcY + 0.06,
        mats.gold,
        mats.woodDark,
        4,
      );
      // Warm arched stage backdrop recess behind the automaton
      staticB.addBox(0.54, 0.48, 0.05, mats.windowGlow, {
        pos: [towerX, balcY + 0.34, towerZ + (towerW + 0.08) * 0.5 + 0.01],
      });
    }
  }

  // Guild pennant mast goes directly into staticB (Levels 2-4)
  const craftFlagMastX = -rx + 0.26;
  const craftFlagMastZ = -rz + 0.28;
  const craftFlagMastH = level >= 4 ? 1.88 : 1.52;
  if (level >= 2) {
    staticB.addCylinder(0.018, 0.028, craftFlagMastH, 5, mats.woodDark, {
      pos: [craftFlagMastX, deckY + craftFlagMastH * 0.5, craftFlagMastZ],
    });
  }

  // Flush static wharf & architecture batch
  staticB.buildInto(group, "craft-static");

  // 4. Animated Interlocking External Brass Gears (meshing speed ratios & opposite spins!)
  const gearsGroup = new THREE.Group();
  gearsGroup.name = "craft-gears";
  gearsGroup.userData.animated = true;
  group.add(gearsGroup);

  interface GearSpec {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly r: number;
    readonly teeth: number;
    readonly speed: number;
    readonly rotY?: number;
    readonly mat: THREE.Material;
  }

  const gearSpecs: GearSpec[] =
    level === 1
      ? [
          { x: wsX + 0.32, y: deckY + 0.84, z: wsZ + wsD * 0.5 + 0.08, r: 0.26, teeth: 10, speed: 0.9, mat: mats.gold },
        ]
      : level === 2
        ? [
            { x: wsX + 0.34, y: deckY + 0.92, z: wsZ + wsD * 0.5 + 0.09, r: 0.25, teeth: 10, speed: 0.95, mat: mats.gold },
            { x: wsX + 0.72, y: deckY + 1.06, z: wsZ + wsD * 0.5 + 0.09, r: 0.17, teeth: 8, speed: -1.1875, mat: pal.automatonAccent },
            { x: towerX + towerW * 0.5 + 0.1, y: deckY + 1.12, z: towerZ + 0.06, r: 0.24, teeth: 10, speed: 0.95, rotY: Math.PI * 0.5, mat: mats.gold },
          ]
        : level === 3
          ? [
              { x: wsX + 0.28, y: deckY + 0.98, z: wsZ + wsD * 0.5 + 0.09, r: 0.26, teeth: 10, speed: 0.9, mat: mats.gold },
              { x: wsX + 0.66, y: deckY + 1.14, z: wsZ + wsD * 0.5 + 0.09, r: 0.17, teeth: 8, speed: -1.125, mat: pal.automatonAccent },
              { x: towerX + towerW * 0.5 + 0.1, y: deckY + 1.38, z: towerZ + 0.08, r: 0.28, teeth: 12, speed: 0.75, rotY: Math.PI * 0.5, mat: mats.gold },
              { x: towerX + towerW * 0.5 + 0.1, y: deckY + 1.76, z: towerZ - 0.12, r: 0.18, teeth: 8, speed: -1.125, rotY: Math.PI * 0.5, mat: pal.automatonAccent },
            ]
          : [
              { x: wsX + 0.26, y: deckY + 0.98, z: wsZ + wsD * 0.5 + 0.09, r: 0.27, teeth: 10, speed: 0.9, mat: mats.gold },
              { x: wsX + 0.64, y: deckY + 1.15, z: wsZ + wsD * 0.5 + 0.09, r: 0.17, teeth: 8, speed: -1.125, mat: pal.automatonAccent },
              { x: towerX + towerW * 0.5 + 0.1, y: deckY + 1.34, z: towerZ + 0.1, r: 0.29, teeth: 12, speed: 0.75, rotY: Math.PI * 0.5, mat: mats.gold },
              { x: towerX + towerW * 0.5 + 0.1, y: deckY + 1.74, z: towerZ - 0.1, r: 0.18, teeth: 8, speed: -1.125, rotY: Math.PI * 0.5, mat: pal.automatonAccent },
              { x: -1.04, y: deckY + 1.16, z: 0.18, r: 0.22, teeth: 10, speed: -0.9, mat: mats.gold },
            ];

  const animatedGears: Array<{ mesh: THREE.Mesh; speed: number; axis: "z" | "x" }> = [];
  for (let i = 0; i < gearSpecs.length; i++) {
    const gs = gearSpecs[i]!;
    const gearMesh = new THREE.Mesh(
      createSculptedGearGeo(gs.r, gs.teeth, 0.055, gs.r > 0.22 ? 5 : 4),
      gs.mat,
    );
    gearMesh.castShadow = true;
    gearMesh.receiveShadow = true;
    gearMesh.name = `craft-gear-${i}`;
    gearMesh.position.set(gs.x, gs.y, gs.z);
    if (gs.rotY) {
      gearMesh.rotation.y = gs.rotY;
    }
    gearsGroup.add(gearMesh);
    animatedGears.push({ mesh: gearMesh, speed: gs.speed, axis: gs.rotY ? "x" : "z" });
  }

  // 5. Swinging Brass Pendulum (all levels!)
  const pendulumPivot = new THREE.Group();
  pendulumPivot.name = "craft-pendulum";
  pendulumPivot.userData.animated = true;
  if (level === 1) {
    pendulumPivot.position.set(wsX + 0.32, deckY + 0.84, wsZ + wsD * 0.5 + 0.14);
  } else {
    pendulumPivot.position.set(towerX, deckY + 0.9, towerZ + towerW * 0.5 + 0.12);
  }
  const pendB = new CouncilBatch(mats);
  const pendLen = level === 1 ? 0.42 : 0.54;
  pendB.addCylinder(0.012, 0.012, pendLen, 5, mats.gold, { pos: [0, -pendLen * 0.5, 0] });
  pendB.addCylinder(0.09, 0.09, 0.036, 10, mats.gold, {
    pos: [0, -pendLen, 0],
    rot: [Math.PI * 0.5, 0, 0],
  });
  pendB.buildInto(pendulumPivot, "craft-pendulum-batch");
  group.add(pendulumPivot);

  // 6. Animated Clock Hands on the +Z Clockface (Levels 2-4)
  let minuteHand: THREE.Mesh | null = null;
  let hourHand: THREE.Mesh | null = null;
  if (level >= 2) {
    const handsGroup = new THREE.Group();
    handsGroup.name = "craft-clock-hands";
    handsGroup.userData.animated = true;
    handsGroup.position.set(towerX, clockCenterY, clockFaceZ + 0.045);
    group.add(handsGroup);

    hourHand = new THREE.Mesh(
      createClockHandGeo(clockRadius * 0.58, 0.055, 0.022),
      mats.woodDark,
    );
    hourHand.name = "craft-hand-hour";
    handsGroup.add(hourHand);

    minuteHand = new THREE.Mesh(
      createClockHandGeo(clockRadius * 0.84, 0.04, 0.022),
      mats.woodDark,
    );
    minuteHand.position.z = 0.018;
    minuteHand.name = "craft-hand-minute";
    handsGroup.add(minuteHand);
  }

  // 7. Swinging Bronze Belfry Bells (Levels 3-4)
  const swingingBells: Array<{ mesh: THREE.Mesh; phase: number; amp: number }> = [];
  if (level >= 3) {
    const bellsGroup = new THREE.Group();
    bellsGroup.name = "craft-bells";
    bellsGroup.userData.animated = true;
    group.add(bellsGroup);

    const bellOffsets: ReadonlyArray<readonly [number, number, number, number]> =
      level === 3
        ? [
            [-0.17, belfryY + 0.52, 0, 0.13],
            [0.17, belfryY + 0.52, 0, 0.11],
          ]
        : [
            [-0.21, belfryY + 0.52, 0.04, 0.12],
            [0, belfryY + 0.54, -0.02, 0.15],
            [0.21, belfryY + 0.52, 0.04, 0.12],
          ];

    for (let i = 0; i < bellOffsets.length; i++) {
      const [bx, by, bz, br] = bellOffsets[i]!;
      const bell = new THREE.Mesh(createBronzeBellGeo(br, br * 2.1), mats.gold);
      bell.castShadow = true;
      bell.name = `craft-bell-${i}`;
      bell.position.set(towerX + bx, by, towerZ + bz);
      bellsGroup.add(bell);
      swingingBells.push({ mesh: bell, phase: i * 1.35, amp: 0.36 });
    }
  }

  // 8. Animated Automaton Stage on +Z Balcony (Levels 3-4)
  const automatons: Array<Automaton & { baseX: number; trackAmp: number; phase: number }> = [];
  if (level >= 3) {
    const autoBaseY = deckY + 0.99;
    const autoBaseZ = towerZ + towerW * 0.5 + 0.24;
    const lead = buildAutomatonRig(mats, choice, "craft-automaton-lead");
    lead.rig.position.set(towerX, autoBaseY, autoBaseZ);
    group.add(lead.rig);
    automatons.push({ ...lead, baseX: towerX + (level === 4 ? 0.13 : 0), trackAmp: level === 4 ? 0.04 : 0.16, phase: 0 });

    if (level >= 4) {
      const partner = buildAutomatonRig(mats, choice === 0 ? 1 : 0, "craft-automaton-partner");
      partner.rig.position.set(towerX - 0.16, autoBaseY, autoBaseZ);
      partner.rig.scale.setScalar(0.92);
      group.add(partner.rig);
      automatons.push({ ...partner, baseX: towerX - 0.16, trackAmp: 0.04, phase: 0.5 });
    }
  }

  // 9. Level 4 Rotating Celestial Brass Orrery Finial & Moored Supply Skiff
  let spireOrrery: THREE.Group | null = null;
  let supplySkiff: THREE.Group | null = null;
  if (level >= 4) {
    spireOrrery = new THREE.Group();
    spireOrrery.name = "craft-spire-orrery";
    spireOrrery.userData.animated = true;
    const orrY = belfryY + 0.58 + 1.18;
    spireOrrery.position.set(towerX, orrY, towerZ);
    const orrB = new CouncilBatch(mats);
    orrB.addCylinder(0.018, 0.024, 0.44, 6, mats.gold, { pos: [0, 0.22, 0] });
    orrB.add(new THREE.TorusGeometry(0.18, 0.018, 5, 12), mats.gold, {
      pos: [0, 0.28, 0],
      rot: [0.35, 0, 0],
    });
    orrB.add(new THREE.TorusGeometry(0.14, 0.015, 5, 10), pal.automatonAccent, {
      pos: [0, 0.28, 0],
      rot: [0.35, Math.PI * 0.5, 0.3],
    });
    orrB.add(new THREE.OctahedronGeometry(0.068, 0), mats.windowGlow, { pos: [0, 0.28, 0] });
    orrB.add(new THREE.SphereGeometry(0.042, 6, 5), mats.gold, { pos: [0.18, 0.32, 0] });
    orrB.buildInto(spireOrrery, "craft-orrery-batch");
    group.add(spireOrrery);

    // Moored wooden clockmaker's supply skiff bobbing in the front-right water berth
    supplySkiff = new THREE.Group();
    supplySkiff.name = "craft-supply-skiff";
    supplySkiff.userData.animated = true;
    supplySkiff.position.set(1.24, 0, 1.02);
    supplySkiff.rotation.y = -Math.PI * 0.5 + 0.14;
    const skiffB = new CouncilBatch(mats);
    const hull = createCurvedBoatHull({
      length: 0.88,
      beam: 0.38,
      depth: 0.22,
      style: "pointed",
      hullMat: mats.woodPlank,
      deckMat: mats.timberLog,
      trimMat: mats.woodDark,
      stripeMat: pal.awningMat,
    });
    bakeGroupIntoBuilder(skiffB, hull);
    const skiffCrate = createBracedCrate(mats.woodPlank, mats.gold, 0.2);
    bakeGroupIntoBuilder(skiffB, skiffCrate, [-0.06, 0.05, 0]);
    skiffB.buildInto(supplySkiff, "craft-skiff-batch");
    group.add(supplySkiff);
  }

  // Fluttering Guild Pennant (Levels 2-4)
  let guildFlag: THREE.Mesh | null = null;
  if (level >= 2) {
    guildFlag = createSwallowtailFlag(0.42, 0.18, pal.bannerA);
    guildFlag.name = "craft-guild-flag";
    guildFlag.userData.animated = true;
    guildFlag.position.set(craftFlagMastX, deckY + craftFlagMastH - 0.1, craftFlagMastZ);
    group.add(guildFlag);
  }

  const phaseOff = choice * 0.9;
  const animate = (timeSec: number, _islandHour?: number): void => {
    const t = Number.isFinite(timeSec) ? timeSec : 0;

    // Meshing brass gears rotating at exact interlocking ratios
    for (let i = 0; i < animatedGears.length; i++) {
      const g = animatedGears[i]!;
      const angle = t * g.speed + phaseOff;
      if (g.axis === "z") {
        g.mesh.rotation.z = angle;
      } else {
        g.mesh.rotation.x = angle;
      }
    }

    // Rhythmic swinging pendulum
    pendulumPivot.rotation.z = Math.sin(t * 2.4 + phaseOff) * 0.34;

    // Sweeping horological clock hands
    if (minuteHand && hourHand) {
      minuteHand.rotation.z = -(t * 0.65 + phaseOff);
      hourHand.rotation.z = -(t * 0.08 + phaseOff * 0.5 + 0.7);
    }

    // Swinging bronze belfry bells
    for (let i = 0; i < swingingBells.length; i++) {
      const b = swingingBells[i]!;
      b.mesh.rotation.z = Math.sin(t * 2.4 + b.phase) * b.amp;
    }

    // Clockwork performers gliding and striking on the +Z balcony stage
    for (let i = 0; i < automatons.length; i++) {
      const a = automatons[i]!;
      a.rig.position.x = a.baseX + Math.sin(t * 1.45 + a.phase) * a.trackAmp;
      animateAutomaton(a, t, a.phase);
    }

    // Level 4 celestial spire orrery & bobbing moored supply skiff
    if (spireOrrery) {
      spireOrrery.rotation.y = t * 0.85 + phaseOff;
    }
    if (supplySkiff) {
      supplySkiff.position.y = Math.sin(t * 1.7 + phaseOff) * 0.036;
      supplySkiff.rotation.z = Math.sin(t * 1.3 + phaseOff) * 0.05;
      supplySkiff.rotation.x = Math.cos(t * 1.1 + phaseOff) * 0.03;
    }

    // Fluttering guild pennant
    if (guildFlag) {
      guildFlag.rotation.y = 0.25 + Math.sin(t * 3.2 + phaseOff) * 0.24;
    }
  };

  animate(0);
  return { group, animate };
}

// ============================================================================
// 3. SAIL LANDMARK — Sailors' Yacht Club, Blue Boathouse & Moored Yacht
// ============================================================================

interface SailPalette {
  readonly roofMain: THREE.Material;
  readonly roofTrim: THREE.Material;
  readonly clubBlue: THREE.Material;
  readonly awningMat: THREE.Material;
  readonly flagA: THREE.Material;
  readonly flagB: THREE.Material;
  readonly flagC: THREE.Material;
  readonly yachtHull: THREE.Material;
  readonly yachtStripe: THREE.Material;
}

function getSailPalette(mats: PaintedMaterialBank, choice: CouncilChoice): SailPalette {
  if (choice === 0) {
    // Classic Royal Blue & Crimson Regatta Yacht Club
    return {
      roofMain: mats.roofSlate,
      roofTrim: mats.pennantBlue,
      clubBlue: mats.pennantBlue,
      awningMat: mats.stripeBlue,
      flagA: mats.pennantBlue,
      flagB: mats.pennantRed,
      flagC: mats.pennantCream,
      yachtHull: mats.plasterPlain,
      yachtStripe: mats.pennantBlue,
    };
  }
  // Hanseatic Patina-Copper & Gold Regatta Yacht Club
  return {
    roofMain: mats.roofSlate,
    roofTrim: mats.copperPatina,
    clubBlue: mats.copperPatina,
    awningMat: mats.stripeOchre,
    flagA: mats.pennantOchre,
    flagB: mats.pennantBlue,
    flagC: mats.pennantRed,
    yachtHull: mats.woodPlank,
    yachtStripe: mats.roofCrimson,
  };
}

function buildSailLandmark(
  mats: PaintedMaterialBank,
  level: 1 | 2 | 3 | 4,
  choice: CouncilChoice,
): AnimatedModel {
  const pal = getSailPalette(mats, choice);
  const group = new THREE.Group();
  group.name = `council-sail-l${level}-c${choice}`;

  const staticB = new CouncilBatch(mats);

  // 1. L-Shaped Maritime Stone Breakwater & Timber Quay Pier (open water berth at +X, +Z!)
  const deckY = 0.24;
  const backMinX = level === 1 ? -1.32 : level === 2 ? -1.48 : -1.6;
  const backMaxX = level === 1 ? 1.02 : level === 2 ? 1.32 : 1.5;
  const backMinZ = level === 1 ? -1.24 : level === 2 ? -1.4 : -1.52;
  const backMaxZ = -0.32;
  const backW = backMaxX - backMinX;
  const backD = backMaxZ - backMinZ;
  const backCx = (backMinX + backMaxX) * 0.5;
  const backCz = (backMinZ + backMaxZ) * 0.5;

  // Rear stone breakwater caisson plunging below waterline (-0.42..+0.20)
  staticB.addBox(backW + 0.08, 0.62, backD + 0.08, mats.stoneDark, {
    pos: [backCx, -0.11, backCz],
  });
  // Timber promenade decking over rear quay
  staticB.addBox(backW, 0.08, backD, mats.woodPlank, {
    pos: [backCx, deckY, backCz],
  });

  // West timber finger-jetty extending along +Z (forming the sheltered yacht berth on its +X side!)
  const jetMinX = backMinX;
  const jetMaxX = -0.24;
  const jetMaxZ = level === 1 ? 1.06 : level === 2 ? 1.32 : 1.48;
  const jetW = jetMaxX - jetMinX;
  const jetD = jetMaxZ - backMaxZ;
  const jetCx = (jetMinX + jetMaxX) * 0.5;
  const jetCz = (backMaxZ + jetMaxZ) * 0.5;

  // Timber pilings supporting the west finger-jetty
  for (const px of [jetMinX + 0.12, jetMaxX - 0.12]) {
    for (const pz of [backMaxZ + 0.2, jetCz, jetMaxZ - 0.14]) {
      staticB.addCylinder(0.08, 0.09, 0.72, 6, mats.timberLog, { pos: [px, -0.08, pz] });
    }
  }
  staticB.addBox(jetW, 0.09, jetD, mats.woodDark, { pos: [jetCx, deckY - 0.07, jetCz] });
  staticB.addBox(jetW - 0.04, 0.07, jetD - 0.02, mats.woodPlank, { pos: [jetCx, deckY, jetCz] });

  // +Z wooden landing steps at end of finger-jetty
  staticB.addBox(0.62, 0.12, 0.18, mats.woodPlank, { pos: [jetCx, 0.14, jetMaxZ + 0.06] });
  staticB.addBox(0.62, 0.1, 0.16, mats.woodDark, { pos: [jetCx, 0.04, jetMaxZ + 0.15] });

  // Slipway fender pilings & brass mooring bollards along the yacht berth edge
  for (const bz of [-0.02, 0.56, jetMaxZ - 0.24]) {
    addMooringBollard(staticB, mats, jetMaxX - 0.12, deckY + 0.03, bz, mats.woodDark);
  }
  addMooringBollard(staticB, mats, backMaxX - 0.22, deckY + 0.03, backMaxZ - 0.14, mats.woodDark);

  // Nautical pier lanterns (warm night glow along jetty & berth)
  addPostLantern(staticB, mats, jetMinX + 0.18, deckY + 0.03, jetMaxZ - 0.22, 0.62, mats.plasterPlain);
  addPostLantern(staticB, mats, backMaxX - 0.2, deckY + 0.03, backMaxZ - 0.2, 0.62, mats.plasterPlain);

  // Maritime lifebuoy & coiled rope detail on jetty
  staticB.add(new THREE.TorusGeometry(0.11, 0.03, 6, 12), mats.pennantRed, {
    pos: [jetMaxX - 0.18, deckY + 0.26, 0.26],
    rot: [0, Math.PI * 0.5, 0],
  });
  staticB.addCylinder(0.1, 0.11, 0.05, 8, mats.ropeHemp, {
    pos: [jetMinX + 0.36, deckY + 0.06, 0.42],
  });

  // Choice-distinctive Jetty Maritime Exhibit (visible at all 4 stages!)
  if (choice === 0) {
    // Choice 0 Exhibit: Gilded Nautical Compass-Rose Pedestal on the quay promenade
    const cx = jetCx;
    const cz = 0.72;
    staticB.addCylinder(0.14, 0.18, 0.24, 8, mats.stoneMasonry, { pos: [cx, deckY + 0.14, cz] });
    staticB.addCylinder(0.16, 0.16, 0.03, 8, mats.pennantBlue, { pos: [cx, deckY + 0.27, cz] });
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      staticB.addCone(0.036, 0.14, 4, mats.gold, {
        pos: [cx + Math.cos(a) * 0.08, deckY + 0.3, cz + Math.sin(a) * 0.08],
        rot: [Math.sin(a) * Math.PI * 0.5, 0, -Math.cos(a) * Math.PI * 0.5],
      });
    }
  } else {
    // Choice 1 Exhibit: Patina-Copper Ship's Bell & Anchor Archway on the quay promenade
    const ax = jetCx;
    const az = 0.72;
    staticB.addCylinder(0.032, 0.04, 0.52, 6, mats.woodDark, { pos: [ax - 0.2, deckY + 0.28, az] });
    staticB.addCylinder(0.032, 0.04, 0.52, 6, mats.woodDark, { pos: [ax + 0.2, deckY + 0.28, az] });
    staticB.add(createArchRibGeo(0.42, 0.18, 0.042, 0.05, 6), mats.copperPatina, {
      pos: [ax, deckY + 0.52, az],
    });
    staticB.add(createBronzeBellGeo(0.085, 0.17), mats.gold, { pos: [ax, deckY + 0.64, az] });
  }

  // 2. Gorgeous Coastal Blue Boathouse Clubhouse (grows from cozy slip shed to grand yacht club!)
  const bhW = level === 1 ? 1.18 : level === 2 ? 1.44 : 1.56;
  const bhD = level === 1 ? 0.76 : 0.86;
  const bhH = level === 1 ? 0.64 : level === 2 ? 0.88 : 1.02;
  const bhX = level >= 3 ? 0.22 : -0.18;
  const bhZ = backCz;

  // Blue timber-clad lower wainscot + crisp whitewashed coastal upper walls
  staticB.addBox(bhW + 0.04, bhH * 0.44, bhD + 0.04, pal.clubBlue, {
    pos: [bhX, deckY + 0.04 + bhH * 0.22, bhZ],
  });
  staticB.addBox(bhW, bhH * 0.58, bhD, mats.plasterPlain, {
    pos: [bhX, deckY + 0.04 + bhH * 0.44 + bhH * 0.29, bhZ],
  });
  // Crisp maritime corner pilasters
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      staticB.addBox(0.075, bhH + 0.04, 0.075, pal.roofMain, {
        pos: [bhX + sx * (bhW * 0.5), deckY + 0.04 + bhH * 0.5, bhZ + sz * (bhD * 0.5)],
      });
    }
  }
  // Sweeping blue slate boathouse gable roof facing +Z
  const bhRoofY = deckY + 0.04 + bhH;
  const bhRoofH = level === 1 ? 0.52 : 0.64;
  const bhRoof = createCurvedGableRoof(
    bhW,
    bhD,
    bhRoofH,
    pal.roofMain,
    pal.clubBlue,
    mats.plasterPlain,
    { eaveOut: 0.14, gableOut: 0.14, finials: true, rafterTails: true },
  );
  bakeGroupIntoBuilder(staticB, bhRoof, [bhX, bhRoofY, bhZ]);

  // Welcoming +Z Arched Boathouse Slipway Portal & Luminous Club Windows
  const bhPortal = createArchedPortal(0.5, 0.62, mats.plasterPlain, mats.windowGlow, pal.clubBlue);
  bakeGroupIntoBuilder(staticB, bhPortal, [bhX, deckY + 0.04, bhZ + bhD * 0.5 + 0.01]);

  // Coastal porthole & upper veranda windows glowing warmly
  for (const sx of [-1, 1]) {
    staticB.addCylinder(0.11, 0.11, 0.06, 8, mats.gold, {
      pos: [bhX + sx * (bhW * 0.34), deckY + 0.56, bhZ + bhD * 0.5 + 0.02],
      rot: [Math.PI * 0.5, 0, 0],
    });
    staticB.addCylinder(0.085, 0.085, 0.07, 8, mats.windowGlow, {
      pos: [bhX + sx * (bhW * 0.34), deckY + 0.56, bhZ + bhD * 0.5 + 0.025],
      rot: [Math.PI * 0.5, 0, 0],
    });
  }

  // Level 2+: Striped Yacht Club Veranda Awning & Upper Harbor Balcony
  if (level >= 2) {
    const verandaAwning = createDrapedAwning(bhW * 0.86, 0.34, 0.18, pal.awningMat, mats.plasterPlain);
    bakeGroupIntoBuilder(staticB, verandaAwning, [bhX, deckY + 0.84, bhZ + bhD * 0.5 + 0.02]);

    // Upper dormer window looking out over the yacht berth (+Z)
    staticB.addBox(0.46, 0.36, 0.3, mats.plasterPlain, {
      pos: [bhX, bhRoofY + 0.22, bhZ + bhD * 0.28],
    });
    staticB.addBox(0.32, 0.24, 0.06, mats.windowGlow, {
      pos: [bhX, bhRoofY + 0.22, bhZ + bhD * 0.28 + 0.14],
    });
    staticB.add(createHippedRoofGeo(0.56, 0.38, 0.24, 0.18, 0.18, 0.05), pal.roofTrim, {
      pos: [bhX, bhRoofY + 0.4, bhZ + bhD * 0.28],
    });
  }

  // Level 4: Ornate Blue-and-Copper Coastal Cupola atop the Boathouse + Regatta Trophy Arch!
  const cupolaApexY = bhRoofY + bhRoofH + 0.68;
  if (level >= 4) {
    const cupY = bhRoofY + bhRoofH - 0.08;
    staticB.addCylinder(0.24, 0.27, 0.08, 8, mats.plasterPlain, { pos: [bhX, cupY + 0.04, bhZ] });
    staticB.addCylinder(0.19, 0.19, 0.34, 8, mats.windowGlow, { pos: [bhX, cupY + 0.25, bhZ] });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      staticB.addCylinder(0.018, 0.02, 0.36, 5, mats.plasterPlain, {
        pos: [bhX + Math.cos(a) * 0.21, cupY + 0.25, bhZ + Math.sin(a) * 0.21],
      });
    }
    staticB.add(createRibbedDomeGeo(0.26, 0.3, 8, 4), pal.roofTrim, {
      pos: [bhX, cupY + 0.42, bhZ],
    });
    staticB.addCylinder(0.016, 0.024, 0.16, 5, mats.gold, { pos: [bhX, cupY + 0.78, bhZ] });
  }

  // 3. Maritime Signal Tower (Levels 3 & 4, rising proudly on the -X/-Z breakwater corner!)
  const sigX = -1.08;
  const sigZ = -0.92;
  let signalTopY = 0;
  let yardarmY = 0;

  if (level >= 3) {
    const baseH = 0.52;
    const shaftH = level === 3 ? 1.56 : 2.02;
    // Octagonal stone seawall tower footing
    staticB.addCylinder(0.38, 0.44, baseH, 8, mats.stoneMasonry, {
      pos: [sigX, deckY + baseH * 0.5, sigZ],
    });
    // Crisp banded coastal signal tower shaft
    staticB.addCylinder(0.28, 0.36, shaftH, 8, mats.lighthouseBand, {
      pos: [sigX, deckY + baseH + shaftH * 0.5, sigZ],
    });
    // Blue coastal gallery deck & railing
    const galY = deckY + baseH + shaftH;
    staticB.addCylinder(0.42, 0.32, 0.12, 8, pal.roofMain, { pos: [sigX, galY + 0.06, sigZ] });
    staticB.add(new THREE.TorusGeometry(0.39, 0.02, 5, 10), mats.plasterPlain, {
      pos: [sigX, galY + 0.28, sigZ],
      rot: [Math.PI * 0.5, 0, 0],
    });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      staticB.addCylinder(0.016, 0.018, 0.18, 5, mats.plasterPlain, {
        pos: [sigX + Math.cos(a) * 0.38, galY + 0.19, sigZ + Math.sin(a) * 0.38],
      });
    }
    // Glowing Signal Lantern Watch Room
    const lanternH = level === 3 ? 0.36 : 0.46;
    staticB.addCylinder(0.24, 0.24, lanternH, 8, mats.windowGlow, {
      pos: [sigX, galY + 0.12 + lanternH * 0.5, sigZ],
    });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      staticB.addCylinder(0.018, 0.018, lanternH + 0.04, 5, pal.roofMain, {
        pos: [sigX + Math.cos(a) * 0.25, galY + 0.12 + lanternH * 0.5, sigZ + Math.sin(a) * 0.25],
      });
    }
    // Signal tower roof dome & top mast
    const domeBaseY = galY + 0.12 + lanternH;
    const domeH = level === 3 ? 0.34 : 0.42;
    staticB.add(createRibbedDomeGeo(0.3, domeH, 8, 4), pal.roofTrim, {
      pos: [sigX, domeBaseY, sigZ],
    });
    signalTopY = domeBaseY + domeH;

    // Horizontal Maritime Signal Yardarm Cross-Spar (flies fluttering signal pennants!)
    yardarmY = galY - 0.18;
    staticB.addCylinder(0.022, 0.022, 1.06, 6, mats.woodDark, {
      pos: [sigX, yardarmY, sigZ + 0.28],
      rot: [0, 0, Math.PI * 0.5],
    });
    addRope(staticB, mats, [sigX - 0.48, yardarmY, sigZ + 0.28], [sigX, galY + 0.1, sigZ]);
    addRope(staticB, mats, [sigX + 0.48, yardarmY, sigZ + 0.28], [sigX, galY + 0.1, sigZ]);
  }

  // 4. Prominent Club Flagstaff on the West Jetty Promenade
  const staffX = jetMinX + 0.26;
  const staffZ = jetMaxZ - 0.58;
  const staffH = level === 1 ? 1.24 : level === 2 ? 1.88 : level === 3 ? 2.18 : 2.34;
  staticB.addCylinder(0.022, 0.036, staffH, 6, mats.plasterPlain, {
    pos: [staffX, deckY + staffH * 0.5, staffZ],
  });
  staticB.add(new THREE.SphereGeometry(0.052, 6, 5), mats.gold, {
    pos: [staffX, deckY + staffH + 0.03, staffZ],
  });
  if (level >= 2) {
    // Nautical cross-tree yardarm on flagstaff
    staticB.addCylinder(0.016, 0.016, 0.52, 5, mats.plasterPlain, {
      pos: [staffX, deckY + staffH * 0.72, staffZ],
      rot: [0, 0, Math.PI * 0.5],
    });
  }

  // Level 4 Festive Regatta Bunting Strings draped across the yacht club!
  if (level >= 4) {
    const pTower: readonly [number, number, number] = [sigX + 0.18, yardarmY + 0.16, sigZ + 0.26];
    const pCupola: readonly [number, number, number] = [bhX, cupolaApexY - 0.1, bhZ];
    const pStaff: readonly [number, number, number] = [staffX, deckY + staffH - 0.12, staffZ];

    addRope(staticB, mats, pTower, pCupola, 0.012);
    addRope(staticB, mats, pTower, pStaff, 0.012);
    addRope(staticB, mats, pCupola, pStaff, 0.012);

    staticB.add(createBuntingFlagsGeo(pTower, pCupola, 0.18, 8, 0.11, 0.15, 0), pal.flagA, {
      castShadow: false,
      receiveShadow: false,
    });
    staticB.add(createBuntingFlagsGeo(pTower, pCupola, 0.18, 8, 0.11, 0.15, 1), pal.flagB, {
      castShadow: false,
      receiveShadow: false,
    });
    staticB.add(createBuntingFlagsGeo(pTower, pStaff, 0.22, 8, 0.11, 0.15, 0), pal.flagB, {
      castShadow: false,
      receiveShadow: false,
    });
    staticB.add(createBuntingFlagsGeo(pTower, pStaff, 0.22, 8, 0.11, 0.15, 1), pal.flagC, {
      castShadow: false,
      receiveShadow: false,
    });
  }

  // Flush static pier, boathouse, and signal tower geometry
  staticB.buildInto(group, "sail-static");

  // 5. Detailed Moored Sailing Yacht bobbing directly in open water (y = 0) inside the berth!
  const yachtGroup = new THREE.Group();
  yachtGroup.name = "sail-moored-yacht";
  yachtGroup.userData.animated = true;
  const yachtX = 0.72;
  const yachtZ = level === 1 ? 0.42 : 0.5;
  const yachtBaseYaw = -Math.PI * 0.5 + 0.12; // Bow points proudly toward +Z!
  yachtGroup.position.set(yachtX, 0, yachtZ);
  yachtGroup.rotation.y = yachtBaseYaw;
  group.add(yachtGroup);

  const yachtLen = level === 1 ? 0.94 : level === 2 ? 1.14 : level === 3 ? 1.28 : 1.38;
  const yachtBeam = level === 1 ? 0.36 : level === 2 ? 0.42 : 0.46;
  const yachtDepth = level === 1 ? 0.22 : 0.26;
  const mastH = level === 1 ? 1.18 : level === 2 ? 1.56 : level === 3 ? 1.88 : 2.12;

  const yachtB = new CouncilBatch(mats);
  const yachtHull = createCurvedBoatHull({
    length: yachtLen,
    beam: yachtBeam,
    depth: yachtDepth,
    style: "pointed",
    hullMat: pal.yachtHull,
    deckMat: mats.woodPlank,
    trimMat: mats.woodDark,
    stripeMat: pal.yachtStripe,
  });
  bakeGroupIntoBuilder(yachtB, yachtHull);

  // Yacht coachroof cabin deckhouse & warm glowing portholes (Levels 2-4)
  if (level >= 2) {
    const cabL = yachtLen * 0.38;
    const cabW = yachtBeam * 0.58;
    yachtB.addBox(cabL, 0.16, cabW, mats.plasterPlain, { pos: [-0.08, 0.18, 0] });
    yachtB.addBox(cabL + 0.04, 0.04, cabW + 0.04, pal.roofMain, { pos: [-0.08, 0.27, 0] });
    for (const sz of [-1, 1]) {
      yachtB.addBox(cabL * 0.6, 0.06, 0.03, mats.windowGlow, {
        pos: [-0.08, 0.19, sz * (cabW * 0.5 + 0.005)],
      });
    }
  }

  // Tapered yacht mast, horizontal boom, bowsprit & shrouds
  const mastX = 0.06;
  yachtB.addCylinder(0.018, 0.032, mastH, 6, mats.timberLog, {
    pos: [mastX, 0.12 + mastH * 0.5, 0],
  });
  // Horizontal boom extending aft (-X)
  const boomLen = yachtLen * 0.56;
  yachtB.addCylinder(0.014, 0.016, boomLen, 5, mats.woodDark, {
    pos: [mastX - boomLen * 0.5, 0.34, 0],
    rot: [0, 0, Math.PI * 0.5],
  });
  // Sleek forward bowsprit (+X) on Levels 2-4
  const bowTipX = yachtLen * 0.5 + (level >= 2 ? 0.22 : 0.04);
  if (level >= 2) {
    yachtB.addCylinder(0.012, 0.02, 0.34, 5, mats.timberLog, {
      pos: [yachtLen * 0.46, 0.24, 0],
      rot: [0, 0, Math.PI * 0.5 - 0.18],
    });
    if (level >= 4) {
      // Flagship gilded bow-scroll ornament
      yachtB.add(new THREE.OctahedronGeometry(0.045, 0), mats.gold, {
        pos: [bowTipX + 0.02, 0.28, 0],
      });
    }
  }

  // Sculpted Billowing Bermuda Mainsail (wind-cambered crisp canvas!)
  const mainSailGeo = createBermudaSailGeo(boomLen * 0.96, mastH * 0.78, 0.13, -1);
  yachtB.add(mainSailGeo, mats.sailCloth, {
    pos: [mastX - 0.02, 0.36, 0],
  });

  // Forward Triangular Headsail / Jib (Levels 2-4)
  if (level >= 2) {
    const jibFoot = bowTipX - mastX - 0.04;
    const jibGeo = createBermudaSailGeo(jibFoot, mastH * 0.68, 0.1, 1);
    yachtB.add(jibGeo, mats.sailCloth, {
      pos: [mastX + 0.03, 0.32, 0],
    });
    // Forestay & backstay rigging ropes
    addRope(yachtB, mats, [mastX, 0.12 + mastH * 0.94, 0], [bowTipX, 0.26, 0], 0.008);
    addRope(yachtB, mats, [mastX, 0.12 + mastH * 0.94, 0], [-yachtLen * 0.48, 0.2, 0], 0.008);
  }

  // Bake entire yacht superstructure into minimal draw calls (~5-6 meshes total!)
  yachtB.buildInto(yachtGroup, "sail-yacht-batch");

  // Fluttering Masthead Yacht Regatta Burgee
  const yachtPennant = createSwallowtailFlag(
    level >= 4 ? 0.38 : 0.28,
    0.11,
    pal.flagB,
  );
  yachtPennant.name = "sail-yacht-pennant";
  yachtPennant.position.set(mastX, 0.12 + mastH - 0.05, 0);
  yachtGroup.add(yachtPennant);

  // 6. Animated Yacht Club & Signal Tower Flags
  const flagsGroup = new THREE.Group();
  flagsGroup.name = "sail-flags";
  flagsGroup.userData.animated = true;
  group.add(flagsGroup);

  const flags: Array<{ mesh: THREE.Object3D; baseYaw: number; phase: number }> = [];
  // Main club burgee atop flagstaff
  const mainBurgee = createSwallowtailFlag(0.44, 0.18, pal.flagA);
  mainBurgee.position.set(staffX, deckY + staffH - 0.1, staffZ);
  flagsGroup.add(mainBurgee);
  flags.push({ mesh: mainBurgee, baseYaw: 0.2, phase: 0.4 });

  if (level >= 2) {
    const subFlag = createSwallowtailFlag(0.32, 0.14, pal.flagB);
    subFlag.position.set(staffX + 0.2, deckY + staffH * 0.72 - 0.08, staffZ);
    flagsGroup.add(subFlag);
    flags.push({ mesh: subFlag, baseYaw: 0.15, phase: 1.9 });
  }

  if (level >= 3) {
    // Twin colorful maritime signal pennants flying from the signal tower yardarm
    const sigL = createSwallowtailFlag(0.34, 0.14, pal.flagB);
    sigL.position.set(sigX - 0.44, yardarmY - 0.06, sigZ + 0.28);
    flagsGroup.add(sigL);
    flags.push({ mesh: sigL, baseYaw: 0.25, phase: 2.8 });

    const sigR = createSwallowtailFlag(0.34, 0.14, pal.flagC);
    sigR.position.set(sigX + 0.44, yardarmY - 0.06, sigZ + 0.28);
    flagsGroup.add(sigR);
    flags.push({ mesh: sigR, baseYaw: -0.1, phase: 4.1 });
  }

  // 7. Animated Signal Tower Semaphore Arms & Level 4 Rotating Brass Beacon / Anemometer
  let semaphoreArmL: THREE.Mesh | null = null;
  let semaphoreArmR: THREE.Mesh | null = null;
  let beaconSpinner: THREE.Group | null = null;

  if (level >= 3) {
    const semGeoL = new THREE.BoxGeometry(0.38, 0.065, 0.03);
    semGeoL.translate(0.19, 0, 0);
    semaphoreArmL = new THREE.Mesh(semGeoL, pal.flagB);
    semaphoreArmL.name = "sail-semaphore-arm-0";
    semaphoreArmL.userData.animated = true;
    semaphoreArmL.position.set(sigX + 0.22, yardarmY + 0.36, sigZ + 0.24);
    group.add(semaphoreArmL);
  }

  if (level >= 4) {
    const semGeoR = new THREE.BoxGeometry(0.36, 0.065, 0.03);
    semGeoR.translate(-0.18, 0, 0);
    semaphoreArmR = new THREE.Mesh(semGeoR, pal.flagA);
    semaphoreArmR.name = "sail-semaphore-arm-1";
    semaphoreArmR.userData.animated = true;
    semaphoreArmR.position.set(sigX - 0.22, yardarmY + 0.36, sigZ + 0.24);
    group.add(semaphoreArmR);

    // Rotating Brass Wind-Cup Anemometer & Signal Beacon Crown atop the Signal Tower!
    beaconSpinner = new THREE.Group();
    beaconSpinner.name = "sail-signal-beacon";
    beaconSpinner.userData.animated = true;
    beaconSpinner.position.set(sigX, signalTopY + 0.02, sigZ);
    const bSpin = new CouncilBatch(mats);
    bSpin.addCylinder(0.02, 0.028, 0.42, 6, mats.gold, { pos: [0, 0.21, 0] });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      bSpin.addBox(0.24, 0.022, 0.022, mats.gold, {
        pos: [Math.cos(a) * 0.12, 0.26, Math.sin(a) * 0.12],
        rot: [0, -a, 0],
      });
      bSpin.add(new THREE.SphereGeometry(0.042, 6, 5), i % 2 === 0 ? mats.copperPatina : mats.gold, {
        pos: [Math.cos(a) * 0.24, 0.26, Math.sin(a) * 0.24],
      });
    }
    bSpin.add(new THREE.OctahedronGeometry(0.075, 0), mats.windowGlow, { pos: [0, 0.45, 0] });
    bSpin.buildInto(beaconSpinner, "sail-beacon-batch");
    group.add(beaconSpinner);
  }

  // 8. Level 4 Bobbing Harbor Channel Marker Buoy at the Berth Entrance (y = 0)
  let channelBuoy: THREE.Group | null = null;
  if (level >= 4) {
    channelBuoy = new THREE.Group();
    channelBuoy.name = "sail-channel-buoy";
    channelBuoy.userData.animated = true;
    channelBuoy.position.set(1.42, 0, 1.36);
    const buoyB = new CouncilBatch(mats);
    buoyB.addCylinder(0.14, 0.16, 0.18, 8, pal.flagB, { pos: [0, 0.02, 0] });
    buoyB.addCone(0.12, 0.26, 6, mats.plasterPlain, { pos: [0, 0.24, 0] });
    buoyB.add(new THREE.OctahedronGeometry(0.06, 0), mats.windowGlow, { pos: [0, 0.42, 0] });
    buoyB.buildInto(channelBuoy, "sail-buoy-batch");
    group.add(channelBuoy);
  }

  const phaseOff = choice * 1.05;
  const animate = (timeSec: number, _islandHour?: number): void => {
    const t = Number.isFinite(timeSec) ? timeSec : 0;

    // Gentle buoyant bob, heel & pitch of the moored sailing yacht in its water berth
    yachtGroup.position.y = Math.sin(t * 1.55 + phaseOff) * 0.04;
    yachtGroup.rotation.z = Math.sin(t * 1.2 + phaseOff + 0.5) * 0.048;
    yachtGroup.rotation.x = Math.cos(t * 1.05 + phaseOff) * 0.028;
    yachtGroup.rotation.y = yachtBaseYaw + Math.sin(t * 0.65 + phaseOff) * 0.032;
    yachtPennant.rotation.y = Math.PI + Math.sin(t * 3.8 + phaseOff) * 0.28;

    // Lively harbor breeze fluttering club & signal flags
    for (let i = 0; i < flags.length; i++) {
      const f = flags[i]!;
      f.mesh.rotation.y =
        f.baseYaw + Math.sin(t * 3.4 + f.phase) * 0.24 + Math.sin(t * 5.7 + f.phase) * 0.08;
    }

    // Signal tower semaphore arm gestures
    if (semaphoreArmL) {
      semaphoreArmL.rotation.z = 0.35 + Math.sin(t * 1.3 + phaseOff) * 0.48;
    }
    if (semaphoreArmR) {
      semaphoreArmR.rotation.z = -0.35 + Math.cos(t * 1.15 + phaseOff) * 0.45;
    }

    // Level 4 rotating brass anemometer / signal beacon crown
    if (beaconSpinner) {
      beaconSpinner.rotation.y = t * 1.4 + phaseOff;
    }

    // Level 4 bobbing channel marker buoy
    if (channelBuoy) {
      channelBuoy.position.y = Math.sin(t * 1.95 + phaseOff + 0.8) * 0.038;
      channelBuoy.rotation.z = Math.sin(t * 1.6 + phaseOff) * 0.09;
      channelBuoy.rotation.x = Math.cos(t * 1.4 + phaseOff) * 0.07;
    }
  };

  animate(0);
  return { group, animate };
}

// ============================================================================
// Public Entry Point
// ============================================================================

/**
 * Builds one of Hafenkrone's three animated open-water resident council landmarks
 * (`garden`, `craft`, or `sail`), growing across 4 distinct ornate stages (`level` 1..4)
 * with two meaningful visual/exhibit variants (`choice` 0 | 1).
 *
 * - Positioned around local water `y = 0`, grounded below waterline, facade facing `+z`
 * - Strictly contained within `±1.85` world X,Z across all animation phases
 * - Uses exclusively shared materials from `PaintedMaterialBank` (zero allocations/mutations)
 * - Batched static & sub-rig geometry keeping tight iPad budgets (<= 6500 tris, < 45 draw calls)
 * - Deterministic, zero-allocation animation from supplied `timeSec` alone
 */
export function buildCouncilLandmark(
  mats: PaintedMaterialBank,
  thread: CouncilThread,
  level: number,
  choice: CouncilChoice,
): AnimatedModel {
  const safeLevel = clampLevel(level);
  const safeChoice = normalizeChoice(choice);

  switch (thread) {
    case "garden":
      return buildGardenLandmark(mats, safeLevel, safeChoice);
    case "craft":
      return buildCraftLandmark(mats, safeLevel, safeChoice);
    case "sail":
      return buildSailLandmark(mats, safeLevel, safeChoice);
  }
}
