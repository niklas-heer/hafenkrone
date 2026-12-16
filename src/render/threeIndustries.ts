import * as THREE from "#island-scene";
import {
  createBarrelGeo,
  createBellCastGableRoofParts,
  createBoulderGeo,
  createGambrelRoofParts,
  createHippedRoofGeo,
  createIndustrySmokeRig,
  createLocalRng,
  createOnionSpireGeo,
  createStoneArchwayGeo,
  createWheatSheafGeo,
  createWheatTuftGeo,
  StaticMeshBuilder,
} from "./threeIndustryGeo.ts";
import type { AnimatedModel } from "./threeModels.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

/**
 * Builds original artisan-scale 3D models for the nine industry & civic buildings.
 * Returns null for unrecognized building types so callers can fall back cleanly.
 *
 * All static geometry is merged per material for iPad draw-call efficiency and uses
 * only PaintedMaterialBank materials. Every animated subtree root is tagged with
 * `userData.animated = true` so callers may batch static meshes safely.
 */
export function buildIndustry3D(
  type: string,
  mats: PaintedMaterialBank,
  seedId: number,
): AnimatedModel | null {
  switch (type) {
    case "grain_farm":
      return buildGrainFarm3D(mats, seedId);
    case "windmill":
      return buildWindmill3D(mats, seedId);
    case "bakery":
      return buildBakery3D(mats, seedId);
    case "iron_mine":
      return buildIronMine3D(mats, seedId);
    case "smithy":
      return buildSmithy3D(mats, seedId);
    case "orchard":
      return buildOrchard3D(mats, seedId);
    case "cider_press":
      return buildCiderPress3D(mats, seedId);
    case "tavern":
      return buildTavern3D(mats, seedId);
    case "guildhall":
      return buildGuildhall3D(mats, seedId);
    default:
      return null;
  }
}

/** Helper to add a curved-stave barrel with two dark iron/oak hoops into a StaticMeshBuilder. */
function addBandedBarrel(
  sb: StaticMeshBuilder,
  mats: PaintedMaterialBank,
  barrelGeo: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  rot: readonly [number, number, number] = [0, 0, 0],
  scale = 1,
  staveMat: THREE.Material = mats.woodPlank,
): void {
  sb.add(barrelGeo, staveMat, { pos: [x, y, z], rot, scale, keepGeometry: true });
  const hoopGeo = new THREE.CylinderGeometry(0.138 * scale, 0.138 * scale, 0.026 * scale, 10, 1, true);
  if (rot[0] === 0 && rot[2] === 0) {
    sb.add(hoopGeo, mats.woodDark, { pos: [x, y + 0.075 * scale, z], keepGeometry: true });
    sb.add(hoopGeo, mats.woodDark, { pos: [x, y + 0.225 * scale, z] });
  } else {
    // Rotate hoops around the barrel's local axis
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], "XYZ"));
    const off1 = new THREE.Vector3(0, 0.075 * scale, 0).applyQuaternion(q);
    const off2 = new THREE.Vector3(0, 0.225 * scale, 0).applyQuaternion(q);
    m.compose(new THREE.Vector3(x + off1.x, y + off1.y, z + off1.z), q, new THREE.Vector3(1, 1, 1));
    sb.add(hoopGeo, mats.woodDark, { matrix: m, keepGeometry: true });
    m.compose(new THREE.Vector3(x + off2.x, y + off2.y, z + off2.z), q, new THREE.Vector3(1, 1, 1));
    sb.add(hoopGeo, mats.woodDark, { matrix: m });
  }
}

// ============================================================================
// 1. GRAIN FARM (3x3) — Golden wheat rows, harvest sheaves & gambrel barn
// ============================================================================
function buildGrainFarm3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();
  g.name = "industry-grain_farm";
  const rng = createLocalRng(seedId * 97 + 11);
  const sb = new StaticMeshBuilder();

  // Warm threshing yard apron in front of the barn
  sb.addBox(1.36, 0.05, 1.32, mats.roadDirt, {
    pos: [-0.66, 0.025, 0.56],
    castShadow: false,
    receiveShadow: true,
  });

  // Back-left half-timbered harvest barn with stone plinth & gambrel roof
  const bx = -0.64;
  const bz = -0.64;
  sb.addBox(1.26, 0.18, 1.08, mats.stoneMasonry, { pos: [bx, 0.09, bz] });
  sb.addBox(1.18, 0.64, 1.0, mats.plasterFachwerk, { pos: [bx, 0.5, bz] });

  // Double oak barn doors + cross-bracing on the front (+Z) face
  sb.addBox(0.56, 0.54, 0.06, mats.woodDark, { pos: [bx, 0.35, bz + 0.5] });
  sb.addBox(0.48, 0.48, 0.07, mats.woodPlank, { pos: [bx, 0.35, bz + 0.51] });
  sb.addBox(0.04, 0.5, 0.08, mats.woodDark, { pos: [bx, 0.35, bz + 0.52] });
  sb.addBox(0.5, 0.045, 0.08, mats.woodDark, { pos: [bx, 0.5, bz + 0.52] });

  // Gambrel barn roof with overhanging ridge & hayloft hoist beam
  const gambrel = createGambrelRoofParts(1.22, 1.04, 0.42, 0.36);
  sb.add(gambrel.shell, mats.roofShingle, { pos: [bx, 0.82, bz] });
  sb.add(gambrel.gable, mats.plasterPlain, { pos: [bx, 0.82, bz] });
  sb.addBox(1.44, 0.06, 0.07, mats.woodDark, { pos: [bx, 1.65, bz] });
  // Projecting hayloft dormer & pulley beam on front slope
  sb.addBox(0.36, 0.32, 0.28, mats.woodPlank, { pos: [bx, 1.06, bz + 0.44] });
  sb.addBox(0.24, 0.22, 0.05, mats.woodDark, { pos: [bx, 1.05, bz + 0.58] });
  sb.addBox(0.08, 0.07, 0.46, mats.woodDark, { pos: [bx, 1.28, bz + 0.62] });

  // Tilled earth furrow beds on the right & front-right field
  const rowXs = [0.24, 0.56, 0.88, 1.2];
  for (const rx of rowXs) {
    sb.addBox(0.24, 0.055, 2.48, mats.bark, {
      pos: [rx, 0.0275, -0.02],
      castShadow: false,
      receiveShadow: true,
    });
  }

  // Stacked golden wheat sheaves (stooks) in the threshing yard
  const sheafGeo = createWheatSheafGeo(0.145, 0.44);
  const sheafBandGeo = new THREE.CylinderGeometry(0.086, 0.086, 0.04, 8);
  const sheafSpots: ReadonlyArray<readonly [number, number, number, number]> = [
    [-0.22, 0.48, 0.14, 0.12],
    [-0.12, 0.64, -0.15, -0.1],
    [-0.36, 0.68, 0.12, -0.16],
    [-0.24, 0.86, -0.08, 0.14],
    [-0.18, 1.06, 0.1, -0.08],
  ];
  for (let i = 0; i < sheafSpots.length; i++) {
    const [sx, sz, tiltX, tiltZ] = sheafSpots[i]!;
    const mat = i % 2 === 0 ? mats.pennantOchre : mats.ropeHemp;
    sb.add(sheafGeo, mat, {
      pos: [sx, 0.04, sz],
      rot: [tiltX, rng() * Math.PI, tiltZ],
      keepGeometry: true,
    });
    sb.add(sheafBandGeo, mats.woodDark, {
      pos: [sx, 0.23, sz],
      rot: [tiltX, 0, tiltZ],
      keepGeometry: true,
    });
  }
  sheafGeo.dispose();
  sheafBandGeo.dispose();

  // Wooden harvest wain (cart) loaded with golden sheaves
  const wx = -0.94;
  const wz = 0.72;
  sb.addBox(0.56, 0.14, 0.78, mats.woodPlank, { pos: [wx, 0.26, wz] });
  sb.addBox(0.58, 0.05, 0.05, mats.woodDark, { pos: [wx, 0.36, wz - 0.37] });
  sb.addBox(0.58, 0.05, 0.05, mats.woodDark, { pos: [wx, 0.36, wz + 0.37] });
  sb.addBox(0.05, 0.16, 0.78, mats.woodDark, { pos: [wx - 0.26, 0.36, wz] });
  sb.addBox(0.05, 0.16, 0.78, mats.woodDark, { pos: [wx + 0.26, 0.36, wz] });
  // Cart handles + wheels
  for (const side of [-0.14, 0.14]) {
    sb.addBox(0.04, 0.04, 0.42, mats.woodDark, { pos: [wx + side, 0.22, wz + 0.56] });
  }
  const wheelGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.055, 10);
  wheelGeo.rotateZ(Math.PI / 2);
  sb.add(wheelGeo, mats.woodDark, { pos: [wx - 0.31, 0.18, wz], keepGeometry: true });
  sb.add(wheelGeo, mats.woodDark, { pos: [wx + 0.31, 0.18, wz] });
  // Golden grain mound on the cart
  sb.add(new THREE.SphereGeometry(0.24, 8, 6), mats.pennantOchre, {
    pos: [wx, 0.4, wz - 0.04],
    scale: [1.0, 0.7, 1.35],
  });

  // Low split-rail wooden farm fence framing north & east borders
  const postGeo = new THREE.BoxGeometry(0.065, 0.32, 0.065);
  for (let i = 0; i < 4; i++) {
    sb.add(postGeo, mats.woodDark, { pos: [0.12 + i * 0.42, 0.16, -1.36], keepGeometry: true });
    sb.add(postGeo, mats.woodDark, { pos: [1.38, 0.16, -1.36 + i * 0.88], keepGeometry: true });
  }
  sb.add(postGeo, mats.woodDark, { pos: [1.38, 0.16, 1.32] });
  sb.addBox(1.3, 0.04, 0.04, mats.woodPlank, { pos: [0.74, 0.24, -1.36] });
  sb.addBox(1.3, 0.04, 0.04, mats.woodPlank, { pos: [0.74, 0.13, -1.36] });
  sb.addBox(0.04, 0.04, 2.7, mats.woodPlank, { pos: [1.38, 0.24, -0.02] });
  sb.addBox(0.04, 0.04, 2.7, mats.woodPlank, { pos: [1.38, 0.13, -0.02] });

  sb.buildInto(g, "grain_farm-static");

  // Animated rolling wind-wave wheat bands (3 merged bands -> 6 draw calls total for 72 dense tufts!)
  const wheatRoot = new THREE.Group();
  wheatRoot.name = "grain_farm-wheat-sway";
  wheatRoot.userData.animated = true;

  const tuftGeo = createWheatTuftGeo(0.38, 0.085);
  const wheatBands: THREE.Group[] = [];
  const bandZs: ReadonlyArray<readonly [number, number]> = [
    [-1.16, -0.42],
    [-0.38, 0.38],
    [0.42, 1.16],
  ];

  for (let bIdx = 0; bIdx < bandZs.length; bIdx++) {
    const [zMin, zMax] = bandZs[bIdx]!;
    const centerZ = (zMin + zMax) * 0.5;
    const bandGroup = new THREE.Group();
    bandGroup.position.set(0.72, 0.045, centerZ);
    const wb = new StaticMeshBuilder();

    for (let r = 0; r < rowXs.length; r++) {
      const rx = rowXs[r]! - 0.72;
      const steps = 6;
      for (let s = 0; s < steps; s++) {
        const frac = (s + 0.5) / steps;
        const tz = zMin + frac * (zMax - zMin) - centerZ;
        const jx = (rng() - 0.5) * 0.06;
        const jz = (rng() - 0.5) * 0.05;
        const sc = 0.88 + rng() * 0.26;
        const mat = (r + s) % 3 === 0 ? mats.ropeHemp : mats.pennantOchre;
        wb.add(tuftGeo, mat, {
          pos: [rx + jx, 0, tz + jz],
          rot: [0, rng() * Math.PI * 2, 0],
          scale: [sc, sc, sc],
          castShadow: false,
          receiveShadow: true,
          keepGeometry: true,
        });
      }
    }
    wb.buildInto(bandGroup, `wheat-band-${bIdx}`);
    wheatRoot.add(bandGroup);
    wheatBands.push(bandGroup);
  }
  tuftGeo.dispose();
  g.add(wheatRoot);

  // Animated suspended grain sack swaying under the barn's hayloft pulley beam
  const hoistPivot = new THREE.Group();
  hoistPivot.name = "grain_farm-hoist-sack";
  hoistPivot.userData.animated = true;
  hoistPivot.position.set(bx, 1.26, bz + 0.8);
  const hb = new StaticMeshBuilder();
  hb.addCylinder(0.012, 0.012, 0.34, 5, mats.ropeHemp, { pos: [0, -0.17, 0] });
  hb.add(new THREE.SphereGeometry(0.11, 7, 6), mats.woolWhite, {
    pos: [0, -0.38, 0],
    scale: [0.95, 1.25, 0.85],
  });
  hb.buildInto(hoistPivot, "hoist-sack");
  g.add(hoistPivot);

  return {
    group: g,
    animate(timeSec: number) {
      const base = timeSec * 1.9 + seedId * 0.7;
      for (let i = 0; i < wheatBands.length; i++) {
        const band = wheatBands[i]!;
        band.rotation.z = Math.sin(base - i * 0.85) * 0.095;
        band.rotation.x = Math.cos(base * 0.75 - i * 0.65) * 0.045;
      }
      hoistPivot.rotation.z = Math.sin(timeSec * 1.45 + seedId) * 0.14;
      hoistPivot.rotation.x = Math.cos(timeSec * 1.1 + seedId) * 0.07;
    },
  };
}

// ============================================================================
// 2. WINDMILL (2x2) — Tapered round stone tower & spinning lattice cloth sails
// ============================================================================
function buildWindmill3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();
  g.name = "industry-windmill";
  const sb = new StaticMeshBuilder();

  // Octagonal cobblestone courtyard & stone foundation step
  sb.addCylinder(0.92, 0.96, 0.08, 8, mats.cobble, {
    pos: [0, 0.04, 0],
    castShadow: false,
    receiveShadow: true,
  });
  sb.addCylinder(0.7, 0.76, 0.16, 12, mats.stoneDark, { pos: [0, 0.14, 0] });

  // Gracefully tapered round stone tower (LatheGeometry with gentle coastal batter)
  const towerPts = [
    new THREE.Vector2(0.64, 0.2),
    new THREE.Vector2(0.6, 0.55),
    new THREE.Vector2(0.53, 1.05),
    new THREE.Vector2(0.46, 1.55),
    new THREE.Vector2(0.41, 2.02),
    new THREE.Vector2(0.44, 2.06),
  ];
  sb.add(new THREE.LatheGeometry(towerPts, 14), mats.stoneMasonry);

  // Carved stone belt rings & warm glowing mill windows
  sb.addCylinder(0.57, 0.58, 0.06, 14, mats.stoneDark, { pos: [0, 0.82, 0] });
  sb.addCylinder(0.45, 0.43, 0.08, 14, mats.stoneDark, { pos: [0, 2.02, 0] });

  // Arched stone mill doorway facing front-left
  const doorAngle = -0.45;
  const doorR = 0.59;
  sb.add(createStoneArchwayGeo(0.42, 0.56, 0.16, 0.08, 0.08), mats.stoneDark, {
    pos: [Math.sin(doorAngle) * doorR, 0.2, Math.cos(doorAngle) * doorR],
    rot: [0, doorAngle, 0],
  });
  sb.addBox(0.24, 0.44, 0.08, mats.woodDark, {
    pos: [Math.sin(doorAngle) * (doorR - 0.02), 0.42, Math.cos(doorAngle) * (doorR - 0.02)],
    rot: [0, doorAngle, 0],
  });

  // Glowing casement windows around the tapered shaft
  for (const [wy, ang, wr] of [
    [1.34, 0.35, 0.49],
    [1.34, -1.9, 0.49],
    [1.68, 1.65, 0.44],
  ] as const) {
    sb.addBox(0.15, 0.24, 0.08, mats.woodDark, {
      pos: [Math.sin(ang) * wr, wy, Math.cos(ang) * wr],
      rot: [0, ang, 0],
    });
    sb.addBox(0.1, 0.18, 0.09, mats.windowGlow, {
      pos: [Math.sin(ang) * (wr + 0.006), wy, Math.cos(ang) * (wr + 0.006)],
      rot: [0, ang, 0],
    });
  }

  // Corbelled timber miller's gallery deck + balustrade (Galerieholländer)
  sb.addCylinder(0.74, 0.74, 0.06, 8, mats.woodPlank, { pos: [0, 0.84, 0] });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Angled timber corbel strut under deck
    sb.addBox(0.055, 0.28, 0.055, mats.woodDark, {
      pos: [ca * 0.62, 0.71, sa * 0.62],
      rot: [0, -a, 0.55],
    });
    // Railing post
    sb.addBox(0.04, 0.22, 0.04, mats.woodDark, { pos: [ca * 0.71, 0.97, sa * 0.71] });
  }
  const railGeo = new THREE.TorusGeometry(0.71, 0.022, 5, 16);
  railGeo.rotateX(Math.PI / 2);
  sb.add(railGeo, mats.woodDark, { pos: [0, 1.08, 0] });

  // Boat-shaped / ogee slate windmill cap
  const capPts = [
    new THREE.Vector2(0.47, 0),
    new THREE.Vector2(0.45, 0.14),
    new THREE.Vector2(0.36, 0.34),
    new THREE.Vector2(0.2, 0.48),
    new THREE.Vector2(0.02, 0.56),
  ];
  sb.add(new THREE.LatheGeometry(capPts, 12), mats.roofSlate, {
    pos: [0, 2.04, 0],
    scale: [1.0, 1.0, 1.15],
  });
  // Rear wooden tailpole brace descending toward the gallery
  sb.addBox(0.06, 0.06, 0.92, mats.woodDark, {
    pos: [0, 1.72, -0.58],
    rot: [0.95, 0, 0],
  });
  sb.addBox(0.04, 0.04, 0.72, mats.woodPlank, {
    pos: [-0.22, 1.76, -0.52],
    rot: [0.9, -0.25, 0],
  });
  sb.addBox(0.04, 0.04, 0.72, mats.woodPlank, {
    pos: [0.22, 1.76, -0.52],
    rot: [0.9, 0.25, 0],
  });

  // Flour sacks & grain barrels beside the base
  const sackGeo = new THREE.SphereGeometry(0.125, 7, 6);
  sb.add(sackGeo, mats.woolWhite, { pos: [0.58, 0.2, 0.48], scale: [1.0, 1.35, 0.9], keepGeometry: true });
  sb.add(sackGeo, mats.woolWhite, { pos: [0.42, 0.18, 0.62], scale: [0.95, 1.2, 0.95] });
  const barrelGeo = createBarrelGeo(0.105, 0.13, 0.28, 10);
  addBandedBarrel(sb, mats, barrelGeo, -0.62, 0.08, 0.56);
  barrelGeo.dispose();

  sb.buildInto(g, "windmill-static");

  // Animated 4-blade wooden lattice & billowing canvas sail rotor
  const rotorGroup = new THREE.Group();
  rotorGroup.name = "windmill-rotor";
  rotorGroup.userData.animated = true;
  rotorGroup.position.set(0, 2.22, 0.56);
  // Slight upward shaft tilt like real Dutch/German windmills so tips clear the stone tower
  rotorGroup.rotation.x = -0.1;

  const rb = new StaticMeshBuilder();
  // Windshaft axle + gilded brass hub boss
  rb.addCylinder(0.085, 0.095, 0.34, 8, mats.woodDark, {
    pos: [0, 0, -0.1],
    rot: [Math.PI / 2, 0, 0],
  });
  rb.add(new THREE.SphereGeometry(0.105, 8, 6), mats.gold, { pos: [0, 0, 0.08] });

  // 4 lattice sails merged cleanly into 3 meshes (woodDark frame, pennantCream cloth, sailCloth stripe)
  const sailLen = 0.96;
  const sailW = 0.27;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const armQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a);
    const pitchQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.22);
    const sailQ = armQ.clone().multiply(pitchQ);

    const placeOnArm = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      lx: number,
      ly: number,
      lz: number,
      usePitch = true,
    ): void => {
      const q = usePitch ? sailQ : armQ;
      const offset = new THREE.Vector3(lx, ly, lz).applyQuaternion(armQ);
      const m = new THREE.Matrix4().compose(offset, q, new THREE.Vector3(1, 1, 1));
      rb.add(geo, mat, { matrix: m });
    };

    // Main stock spar
    placeOnArm(new THREE.BoxGeometry(0.055, sailLen, 0.055), mats.woodDark, 0, sailLen * 0.5, 0, false);
    // Outer lattice rail along the trailing edge
    placeOnArm(new THREE.BoxGeometry(0.025, sailLen * 0.78, 0.025), mats.woodDark, sailW, sailLen * 0.61, 0.02);
    // 5 wooden lattice cross-bars
    for (let r = 0; r < 5; r++) {
      const ry = 0.24 + r * 0.17;
      placeOnArm(new THREE.BoxGeometry(sailW + 0.04, 0.022, 0.026), mats.woodDark, sailW * 0.5, ry, 0.01);
    }
    // Billowing cream linen sail sheet + heraldic golden stripe accent
    placeOnArm(
      new THREE.BoxGeometry(sailW - 0.02, sailLen * 0.74, 0.018),
      mats.pennantCream,
      sailW * 0.52,
      sailLen * 0.61,
      0.028,
    );
    placeOnArm(
      new THREE.BoxGeometry(0.055, sailLen * 0.74, 0.022),
      mats.sailCloth,
      0.06,
      sailLen * 0.61,
      0.032,
    );
  }
  rb.buildInto(rotorGroup, "windmill-sails");
  g.add(rotorGroup);

  // Small brass weathervane finial atop the mill cap
  const vaneGroup = new THREE.Group();
  vaneGroup.name = "windmill-vane";
  vaneGroup.userData.animated = true;
  vaneGroup.position.set(0, 2.6, 0);
  const vb = new StaticMeshBuilder();
  vb.addCylinder(0.014, 0.02, 0.26, 6, mats.gold, { pos: [0, 0.12, 0] });
  vb.addBox(0.22, 0.08, 0.018, mats.pennantRed, { pos: [0.1, 0.2, 0] });
  vb.buildInto(vaneGroup, "windmill-vane");
  g.add(vaneGroup);

  return {
    group: g,
    animate(timeSec: number) {
      rotorGroup.rotation.z = -(timeSec * 0.92 + seedId * 1.1);
      vaneGroup.rotation.y = Math.sin(timeSec * 1.3 + seedId) * 0.35;
    },
  };
}

// ============================================================================
// 3. BAKERY (2x2) — Glowing stone hearth oven, crusty bread stall & chimney smoke
// ============================================================================
function buildBakery3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();
  g.name = "industry-bakery";
  const sb = new StaticMeshBuilder();

  // Warm cobblestone terrace
  sb.addBox(1.86, 0.08, 1.86, mats.cobble, {
    pos: [0, 0.04, 0],
    castShadow: false,
    receiveShadow: true,
  });

  // Main half-timbered bakehouse body
  const hx = -0.22;
  const hz = -0.2;
  sb.addBox(1.18, 0.24, 1.06, mats.stoneMasonry, { pos: [hx, 0.2, hz] });
  sb.addBox(1.14, 0.72, 1.02, mats.plasterFachwerk, { pos: [hx, 0.68, hz] });

  // Bell-cast hipped terracotta roof with oak ridge beam
  sb.add(createHippedRoofGeo(1.36, 1.24, 0.78, 0.34, 0.62, 0.1), mats.roofTerracotta, {
    pos: [hx, 1.04, hz],
  });
  sb.addBox(0.72, 0.06, 0.07, mats.woodDark, { pos: [hx, 1.82, hz] });

  // Tall tapered stone bake-chimney
  sb.addCylinder(0.14, 0.2, 1.08, 4, mats.stoneMasonry, {
    pos: [-0.52, 1.62, -0.34],
    rot: [0, Math.PI / 4, 0],
  });
  sb.addBox(0.28, 0.08, 0.28, mats.stoneDark, { pos: [-0.52, 2.18, -0.34] });

  // Signature external domed stone beehive bread oven on the right side
  const ox = 0.56;
  const oz = -0.06;
  sb.addBox(0.62, 0.4, 0.68, mats.stoneDark, { pos: [ox, 0.28, oz] });
  // Stacked split firewood tucked beside the oven base
  const logGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.32, 6);
  logGeo.rotateZ(Math.PI / 2);
  for (let i = 0; i < 3; i++) {
    sb.add(logGeo, mats.bark, { pos: [ox, 0.125, oz + 0.35 + i * 0.082], keepGeometry: true });
  }
  for (let i = 0; i < 2; i++) {
    sb.add(logGeo, mats.timberLog, { pos: [ox, 0.195, oz + 0.39 + i * 0.082], keepGeometry: true });
  }
  logGeo.dispose();

  // Vaulted stone oven dome (LatheGeometry) + terracotta collar + flue stack
  const domePts = [
    new THREE.Vector2(0.34, 0),
    new THREE.Vector2(0.35, 0.16),
    new THREE.Vector2(0.31, 0.34),
    new THREE.Vector2(0.22, 0.48),
    new THREE.Vector2(0.08, 0.56),
    new THREE.Vector2(0, 0.58),
  ];
  sb.add(new THREE.LatheGeometry(domePts, 12), mats.stoneMasonry, { pos: [ox, 0.48, oz] });
  sb.addCylinder(0.36, 0.37, 0.07, 12, mats.roofTerracotta, { pos: [ox, 0.49, oz] });
  sb.addCylinder(0.08, 0.1, 0.52, 8, mats.stoneDark, { pos: [ox - 0.08, 1.24, oz - 0.12] });

  // Genuine open stone oven mouth arch + deep glowing ember backwall
  sb.add(createStoneArchwayGeo(0.46, 0.42, 0.18, 0.09, 0.06), mats.stoneDark, {
    pos: [ox, 0.48, oz + 0.28],
  });
  sb.addBox(0.3, 0.28, 0.06, mats.windowGlow, {
    pos: [ox, 0.62, oz + 0.18],
    castShadow: false,
  });
  // Hearth sill shelf in front of oven mouth
  sb.addBox(0.5, 0.06, 0.18, mats.stoneMasonry, { pos: [ox, 0.46, oz + 0.42] });

  // Front outdoor bread counter + crimson-striped baker's awning
  sb.addBox(1.06, 0.34, 0.42, mats.woodPlank, { pos: [-0.18, 0.25, 0.58] });
  sb.addBox(1.12, 0.05, 0.48, mats.woodDark, { pos: [-0.18, 0.43, 0.58] });
  for (const px of [-0.68, 0.32]) {
    sb.addBox(0.055, 0.72, 0.055, mats.woodDark, { pos: [px, 0.68, 0.72] });
  }
  sb.addBox(1.16, 0.05, 0.6, mats.stripeRed, {
    pos: [-0.18, 1.02, 0.54],
    rot: [0.3, 0, 0],
  });

  // Chunky freshly baked golden loaves & boules on display (scaled to read clearly at normal zoom!)
  const loafGeo = new THREE.SphereGeometry(0.11, 8, 6);
  const loafSpecs: ReadonlyArray<readonly [number, number, number, THREE.Material, readonly [number, number, number]]> = [
    [-0.5, 0.5, 0.54, mats.pennantOchre, [1.45, 0.72, 0.9]],
    [-0.22, 0.5, 0.56, mats.roofShingle, [1.35, 0.76, 0.95]],
    [0.06, 0.5, 0.54, mats.pennantOchre, [1.1, 0.85, 1.1]],
    [-0.36, 0.52, 0.68, mats.skinTone, [0.9, 0.7, 0.9]],
    [-0.08, 0.52, 0.68, mats.pennantOchre, [0.95, 0.72, 0.95]],
    [0.2, 0.5, 0.64, mats.roofShingle, [1.15, 0.7, 0.85]],
  ];
  for (const [lx, ly, lz, lmat, lsc] of loafSpecs) {
    sb.add(loafGeo, lmat, { pos: [lx, ly, lz], scale: lsc, keepGeometry: true });
  }
  loafGeo.dispose();

  // White flour sacks + baker's wooden peel leaning by the oven
  const sackGeo = new THREE.SphereGeometry(0.13, 7, 6);
  sb.add(sackGeo, mats.woolWhite, { pos: [-0.76, 0.22, 0.54], scale: [1.0, 1.35, 0.9] });
  sb.addCylinder(0.018, 0.018, 0.92, 5, mats.woodPlank, {
    pos: [0.76, 0.48, 0.42],
    rot: [0.16, 0, 0.14],
  });
  sb.addBox(0.16, 0.025, 0.2, mats.woodPlank, {
    pos: [0.71, 0.88, 0.48],
    rot: [0.16, 0, 0.14],
  });

  sb.buildInto(g, "bakery-static");

  // Animated glowing oven flames flickering inside the stone arch (zero shared material mutation!)
  const flamesRoot = new THREE.Group();
  flamesRoot.name = "bakery-oven-flames";
  flamesRoot.userData.animated = true;
  flamesRoot.position.set(ox, 0.5, oz + 0.28);

  const flameMeshes: THREE.Mesh[] = [];
  const flameOffsets: ReadonlyArray<readonly [number, number, THREE.Material]> = [
    [-0.08, 0.0, mats.pennantRed],
    [0.0, 0.02, mats.windowGlow],
    [0.08, -0.01, mats.pennantOchre],
  ];
  const flameGeo = new THREE.ConeGeometry(0.055, 0.19, 5);
  flameGeo.translate(0, 0.095, 0);
  for (let i = 0; i < flameOffsets.length; i++) {
    const [fx, fz, fmat] = flameOffsets[i]!;
    const m = new THREE.Mesh(flameGeo, fmat);
    m.position.set(fx, 0, fz);
    m.castShadow = false;
    flamesRoot.add(m);
    flameMeshes.push(m);
  }
  g.add(flamesRoot);

  // Rising warm bakehouse smoke
  const smoke = createIndustrySmokeRig(-0.52, 2.26, -0.34, {
    puffCount: 4,
    color: 0xfaf2e4,
    maxRise: 1.05,
    baseRadius: 0.095,
    phaseOffset: (seedId * 0.23) % 1,
  });
  g.add(smoke.group);

  return {
    group: g,
    animate(timeSec: number) {
      smoke.animate(timeSec);
      for (let i = 0; i < flameMeshes.length; i++) {
        const f = flameMeshes[i]!;
        const flicker = Math.sin(timeSec * 11.5 + seedId * 2.1 + i * 2.3);
        f.scale.set(0.88 + flicker * 0.14, 0.78 + Math.abs(flicker) * 0.45, 0.88 + flicker * 0.12);
        f.rotation.z = Math.cos(timeSec * 8.2 + i * 1.7) * 0.18;
      }
    },
  };
}

// ============================================================================
// 4. IRON MINE (2x2) — Rocky crag adit, timber shoring, ore rails & hoist winch
// ============================================================================
function buildIronMine3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();
  g.name = "industry-iron_mine";
  const sb = new StaticMeshBuilder();

  // Compacted rocky mine yard pad
  sb.addBox(1.86, 0.07, 1.86, mats.roadDirt, {
    pos: [0, 0.035, 0],
    castShadow: false,
    receiveShadow: true,
  });

  // Sculpted layered craggy iron-ore cliff face occupying rear half
  const cliffSpecs: ReadonlyArray<readonly [number, number, number, number, THREE.Material, readonly [number, number, number]]> = [
    [-0.2, 0.62, -0.44, 0.66, mats.stoneDark, [1.45, 1.15, 0.95]],
    [0.42, 0.5, -0.48, 0.52, mats.stoneMasonry, [1.1, 1.05, 0.9]],
    [-0.64, 0.46, -0.36, 0.46, mats.stoneMasonry, [0.95, 1.1, 0.95]],
    [-0.12, 1.08, -0.58, 0.44, mats.stoneDark, [1.35, 0.85, 0.82]],
    [0.54, 0.24, -0.06, 0.3, mats.stoneDark, [1.0, 0.8, 0.9]],
    [-0.72, 0.24, 0.12, 0.28, mats.stoneDark, [0.95, 0.75, 0.95]],
  ];
  for (let i = 0; i < cliffSpecs.length; i++) {
    const [cx, cy, cz, r, mat, sc] = cliffSpecs[i]!;
    sb.add(createBoulderGeo(r, seedId * 13 + i * 29 + 5), mat, {
      pos: [cx, cy, cz],
      scale: sc,
    });
  }

  // Exposed dark metallic iron-ore veins & rusty hematite patches on the cliff
  const oreGeo = createBoulderGeo(0.15, seedId + 71);
  sb.add(oreGeo, mats.roofSlate, { pos: [0.36, 0.78, -0.14], scale: [1.2, 0.8, 0.9], keepGeometry: true });
  sb.add(oreGeo, mats.roofTerracotta, { pos: [-0.56, 0.82, -0.1], scale: [1.1, 0.75, 0.85], keepGeometry: true });
  sb.add(oreGeo, mats.roofSlate, { pos: [-0.66, 0.16, 0.64], scale: [1.35, 0.9, 1.15], keepGeometry: true });
  sb.add(oreGeo, mats.stoneDark, { pos: [-0.52, 0.14, 0.74], scale: [1.1, 0.8, 1.0] });

  // Alpine pine perched atop the left crag shoulder
  sb.addCylinder(0.035, 0.055, 0.26, 6, mats.bark, { pos: [-0.62, 0.92, -0.44] });
  sb.addCone(0.24, 0.42, 7, mats.foliagePineDark, { pos: [-0.62, 1.18, -0.44] });
  sb.addCone(0.17, 0.34, 7, mats.foliagePineLight, { pos: [-0.62, 1.42, -0.44] });

  // Heavy timber-shored mine adit tunnel portal
  const ax = -0.2;
  const az = 0.06;
  // Dark shadowed tunnel interior recess
  sb.addBox(0.56, 0.64, 0.34, mats.woodDark, { pos: [ax, 0.38, az - 0.12] });
  // Twin notched log portal frames (front + inner frame)
  for (const dz of [-0.04, 0.18]) {
    sb.addBox(0.11, 0.72, 0.11, mats.timberLog, { pos: [ax - 0.31, 0.4, az + dz] });
    sb.addBox(0.11, 0.72, 0.11, mats.timberLog, { pos: [ax + 0.31, 0.4, az + dz] });
    sb.addBox(0.8, 0.12, 0.12, mats.woodDark, { pos: [ax, 0.78, az + dz] });
  }
  // Diagonal corner timber knee-braces & sloped log portal roof
  sb.addBox(0.08, 0.24, 0.08, mats.woodPlank, { pos: [ax - 0.21, 0.64, az + 0.18], rot: [0, 0, -0.7] });
  sb.addBox(0.08, 0.24, 0.08, mats.woodPlank, { pos: [ax + 0.21, 0.64, az + 0.18], rot: [0, 0, 0.7] });
  sb.addBox(0.84, 0.07, 0.38, mats.woodPlank, { pos: [ax, 0.86, az + 0.08] });

  // Mine rail track emerging from adit out toward +Z
  for (let i = 0; i < 6; i++) {
    sb.addBox(0.42, 0.03, 0.06, mats.woodDark, {
      pos: [ax, 0.085, 0.1 + i * 0.15],
      castShadow: false,
      receiveShadow: true,
    });
  }
  for (const railOff of [-0.14, 0.14]) {
    sb.addBox(0.032, 0.035, 0.92, mats.roofSlate, {
      pos: [ax + railOff, 0.11, 0.48],
      castShadow: false,
    });
  }

  // Timber A-frame ore winch / hoist derrick on the right side
  const wx = 0.56;
  const wz = 0.46;
  // Stone mine shaft pit curb beneath the winch
  sb.addCylinder(0.28, 0.32, 0.14, 8, mats.stoneDark, { pos: [wx, 0.12, wz] });
  sb.addCylinder(0.2, 0.2, 0.04, 8, mats.woodDark, { pos: [wx, 0.18, wz], castShadow: false });
  // A-frame wooden legs & overhead hoist beam
  for (const side of [-0.32, 0.32]) {
    sb.addBox(0.07, 1.18, 0.07, mats.woodDark, {
      pos: [wx + side, 0.62, wz - 0.14],
      rot: [0.16, 0, 0],
    });
    sb.addBox(0.07, 1.18, 0.07, mats.woodDark, {
      pos: [wx + side, 0.62, wz + 0.14],
      rot: [-0.16, 0, 0],
    });
  }
  sb.addBox(0.76, 0.08, 0.09, mats.woodDark, { pos: [wx, 1.18, wz] });
  sb.add(createHippedRoofGeo(0.84, 0.46, 0.24, 0.18, 0.23, 0.04), mats.roofShingle, {
    pos: [wx, 1.2, wz],
  });

  sb.buildInto(g, "iron_mine-static");

  // Animated 1: Swinging miner's lantern at the adit beam
  const lanternPivot = new THREE.Group();
  lanternPivot.name = "iron_mine-lantern";
  lanternPivot.userData.animated = true;
  lanternPivot.position.set(ax + 0.2, 0.74, az + 0.2);
  const lb = new StaticMeshBuilder();
  lb.addCylinder(0.01, 0.01, 0.12, 4, mats.woodDark, { pos: [0, -0.06, 0] });
  lb.addCylinder(0.055, 0.048, 0.12, 6, mats.windowGlow, { pos: [0, -0.16, 0] });
  lb.addCone(0.072, 0.06, 6, mats.gold, { pos: [0, -0.09, 0] });
  lb.buildInto(lanternPivot, "mine-lantern");
  g.add(lanternPivot);

  // Animated 2: Rotating timber windlass drum + raising/lowering ore bucket
  const winchRoot = new THREE.Group();
  winchRoot.name = "iron_mine-winch";
  winchRoot.userData.animated = true;
  winchRoot.position.set(wx, 0, wz);

  const drumGroup = new THREE.Group();
  drumGroup.position.set(0, 0.88, 0);
  const db = new StaticMeshBuilder();
  db.addCylinder(0.085, 0.085, 0.62, 8, mats.woodPlank, { rot: [0, 0, Math.PI / 2] });
  db.addCylinder(0.095, 0.095, 0.34, 8, mats.ropeHemp, { rot: [0, 0, Math.PI / 2] });
  // Hand crank handle on outer right side
  db.addBox(0.04, 0.2, 0.04, mats.woodDark, { pos: [0.36, 0.08, 0] });
  db.addCylinder(0.025, 0.025, 0.12, 6, mats.woodPlank, {
    pos: [0.42, 0.16, 0],
    rot: [0, 0, Math.PI / 2],
  });
  db.buildInto(drumGroup, "winch-drum");
  winchRoot.add(drumGroup);

  const ropeMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.014, 1.0, 5),
    mats.ropeHemp,
  );
  ropeMesh.position.set(0, 0.62, 0);
  winchRoot.add(ropeMesh);

  const bucketGroup = new THREE.Group();
  bucketGroup.position.set(0, 0.38, 0);
  const bb = new StaticMeshBuilder();
  bb.addCylinder(0.11, 0.085, 0.18, 8, mats.stoneDark, { pos: [0, 0, 0] });
  bb.add(new THREE.DodecahedronGeometry(0.08, 0), mats.roofSlate, { pos: [0, 0.09, 0] });
  bb.buildInto(bucketGroup, "winch-bucket");
  winchRoot.add(bucketGroup);
  g.add(winchRoot);

  // Animated 3: Shuttling timber ore cart on the adit rails
  const cartGroup = new THREE.Group();
  cartGroup.name = "iron_mine-ore-cart";
  cartGroup.userData.animated = true;
  cartGroup.position.set(ax, 0.12, 0.56);
  const cb = new StaticMeshBuilder();
  cb.addBox(0.32, 0.18, 0.42, mats.woodPlank, { pos: [0, 0.16, 0] });
  cb.addBox(0.35, 0.04, 0.45, mats.woodDark, { pos: [0, 0.25, 0] });
  const cwGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.04, 8);
  cwGeo.rotateZ(Math.PI / 2);
  for (const [cx, cz] of [
    [-0.16, -0.13],
    [0.16, -0.13],
    [-0.16, 0.13],
    [0.16, 0.13],
  ] as const) {
    cb.add(cwGeo, mats.roofSlate, { pos: [cx, 0.07, cz], keepGeometry: true });
  }
  cwGeo.dispose();
  // Heaped iron ore inside cart
  cb.add(createBoulderGeo(0.12, seedId + 3), mats.roofSlate, { pos: [-0.04, 0.27, -0.05] });
  cb.add(createBoulderGeo(0.11, seedId + 17), mats.stoneDark, { pos: [0.05, 0.26, 0.06] });
  cb.buildInto(cartGroup, "mine-cart");
  g.add(cartGroup);

  return {
    group: g,
    animate(timeSec: number) {
      const t = timeSec * 1.15 + seedId * 0.9;
      lanternPivot.rotation.z = Math.sin(timeSec * 2.3 + seedId) * 0.16;

      // Winch lifts and lowers ore bucket smoothly
      const hoistWave = 0.5 + 0.5 * Math.sin(t);
      const bucketY = 0.28 + hoistWave * 0.36;
      bucketGroup.position.y = bucketY;
      bucketGroup.rotation.y = Math.sin(t * 0.7) * 0.35;
      drumGroup.rotation.x = hoistWave * Math.PI * 3.0;
      const ropeLen = Math.max(0.12, 0.88 - bucketY);
      ropeMesh.scale.y = ropeLen;
      ropeMesh.position.y = 0.88 - ropeLen * 0.5;

      // Gentle cart roll along rails
      cartGroup.position.z = 0.48 + Math.sin(timeSec * 0.65 + seedId * 1.4) * 0.2;
    },
  };
}

// ============================================================================
// 5. SMITHY (2x2) — Glowing coal forge, slate roof, iron anvil & forging hammer
// ============================================================================
function buildSmithy3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();
  g.name = "industry-smithy";
  const sb = new StaticMeshBuilder();

  // Dark cobblestone forge courtyard
  sb.addBox(1.86, 0.08, 1.86, mats.cobble, {
    pos: [0, 0.04, 0],
    castShadow: false,
    receiveShadow: true,
  });

  // Main rear-left stone & half-timbered smithy workshop
  const sx = -0.3;
  const sz = -0.22;
  sb.addBox(1.06, 0.34, 1.0, mats.stoneMasonry, { pos: [sx, 0.25, sz] });
  sb.addBox(1.04, 0.58, 0.98, mats.plasterFachwerk, { pos: [sx, 0.7, sz] });

  // Bell-cast slate gable roof
  const roof = createBellCastGableRoofParts(1.06, 1.0, 0.74, 0.1);
  sb.add(roof.shell, mats.roofSlate, { pos: [sx, 0.99, sz] });
  sb.add(roof.gable, mats.plasterPlain, { pos: [sx, 0.99, sz] });
  sb.addBox(1.24, 0.055, 0.065, mats.woodDark, { pos: [sx, 1.78, sz] });

  // Tall massive stone forge chimney & hood rising beside the workshop
  sb.addBox(0.56, 0.62, 0.54, mats.stoneDark, { pos: [0.46, 0.39, -0.24] });
  sb.addCylinder(0.18, 0.34, 0.58, 4, mats.stoneMasonry, {
    pos: [0.42, 1.24, -0.26],
    rot: [0, Math.PI / 4, 0],
  });
  sb.addBox(0.32, 0.72, 0.32, mats.stoneDark, { pos: [0.42, 1.86, -0.26] });
  sb.addBox(0.38, 0.08, 0.38, mats.stoneMasonry, { pos: [0.42, 2.24, -0.26] });

  // Open timber-columned forge lean-to shelter over the right work bay
  sb.addBox(0.84, 0.06, 1.16, mats.roofSlate, {
    pos: [0.48, 1.18, 0.22],
    rot: [0, 0, -0.24],
  });
  for (const [px, pz] of [
    [0.84, -0.28],
    [0.84, 0.74],
    [0.14, 0.74],
  ] as const) {
    sb.addBox(0.075, 1.04, 0.075, mats.woodDark, { pos: [px, 0.58, pz] });
  }

  // Glowing coal bed heaped atop the stone forge hearth
  sb.add(new THREE.DodecahedronGeometry(0.19, 1), mats.windowGlow, {
    pos: [0.48, 0.72, -0.16],
    scale: [1.15, 0.55, 1.05],
    castShadow: false,
  });
  sb.add(new THREE.DodecahedronGeometry(0.12, 0), mats.pennantRed, {
    pos: [0.56, 0.74, -0.1],
    scale: [1.1, 0.5, 0.9],
    castShadow: false,
  });

  // Heavy sculpted iron anvil on a stout oak stump
  const anx = 0.42;
  const anz = 0.44;
  sb.addCylinder(0.16, 0.19, 0.34, 8, mats.bark, { pos: [anx, 0.25, anz] });
  // Anvil foot, tapered waist, wide working face & pointed horn
  sb.addBox(0.24, 0.06, 0.18, mats.stoneDark, { pos: [anx, 0.45, anz] });
  sb.addBox(0.14, 0.09, 0.13, mats.roofSlate, { pos: [anx, 0.52, anz] });
  sb.addBox(0.32, 0.09, 0.16, mats.roofSlate, { pos: [anx - 0.02, 0.6, anz] });
  sb.addCone(0.065, 0.18, 6, mats.roofSlate, {
    pos: [anx + 0.2, 0.61, anz],
    rot: [0, 0, -Math.PI / 2],
  });

  // Quenching water barrel & forged tool rack
  const barrelGeo = createBarrelGeo(0.12, 0.145, 0.32, 10);
  addBandedBarrel(sb, mats, barrelGeo, -0.14, 0.08, 0.54, [0, 0, 0], 1, mats.woodDark);
  barrelGeo.dispose();
  sb.addCylinder(0.11, 0.11, 0.025, 10, mats.pennantBlue, {
    pos: [-0.14, 0.385, 0.54],
    castShadow: false,
  });

  // Outdoor timber tool rack holding forged pickaxes / hammers
  sb.addBox(0.54, 0.05, 0.08, mats.woodDark, { pos: [-0.58, 0.54, 0.58] });
  sb.addBox(0.06, 0.52, 0.08, mats.woodDark, { pos: [-0.82, 0.32, 0.58] });
  sb.addBox(0.06, 0.52, 0.08, mats.woodDark, { pos: [-0.34, 0.32, 0.58] });
  for (let i = 0; i < 3; i++) {
    const tx = -0.72 + i * 0.14;
    sb.addCylinder(0.016, 0.016, 0.44, 5, mats.woodPlank, { pos: [tx, 0.36, 0.62], rot: [0.15, 0, 0] });
    sb.addBox(0.11, 0.055, 0.04, mats.roofSlate, { pos: [tx, 0.55, 0.65] });
  }

  sb.buildInto(g, "smithy-static");

  // Animated 1: Pivoted blacksmith forging hammer striking the anvil + impact sparks
  const hammerRoot = new THREE.Group();
  hammerRoot.name = "smithy-hammer";
  hammerRoot.userData.animated = true;
  hammerRoot.position.set(anx - 0.34, 0.66, anz);

  const hammerArm = new THREE.Group();
  const hb = new StaticMeshBuilder();
  hb.addCylinder(0.032, 0.032, 0.12, 6, mats.woodDark, { pos: [0, 0, 0], rot: [Math.PI / 2, 0, 0] });
  hb.addBox(0.36, 0.042, 0.042, mats.woodPlank, { pos: [0.18, 0, 0] });
  hb.addBox(0.11, 0.15, 0.1, mats.roofSlate, { pos: [0.34, -0.02, 0] });
  hb.buildInto(hammerArm, "forging-hammer");
  hammerRoot.add(hammerArm);

  // Hot metal ingot resting on anvil + 3 burst sparks on impact
  const sparks: THREE.Mesh[] = [];
  const sparkGeo = new THREE.OctahedronGeometry(0.032, 0);
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Mesh(sparkGeo, i === 0 ? mats.windowGlow : mats.gold);
    sp.castShadow = false;
    sp.visible = false;
    hammerRoot.add(sp);
    sparks.push(sp);
  }
  g.add(hammerRoot);

  // Animated 2: Pumping leather/wood forge bellows next to the hearth
  const bellowsPivot = new THREE.Group();
  bellowsPivot.name = "smithy-bellows";
  bellowsPivot.userData.animated = true;
  bellowsPivot.position.set(0.68, 0.72, -0.14);
  const belB = new StaticMeshBuilder();
  belB.addBox(0.24, 0.04, 0.18, mats.woodPlank, { pos: [0.1, 0.04, 0] });
  belB.addBox(0.2, 0.07, 0.15, mats.woodDark, { pos: [0.09, 0.0, 0] });
  belB.buildInto(bellowsPivot, "forge-bellows");
  g.add(bellowsPivot);

  // Animated 3: Dark-warm forge chimney smoke
  const smoke = createIndustrySmokeRig(0.42, 2.32, -0.26, {
    puffCount: 4,
    color: 0xd8d0c4,
    maxRise: 1.15,
    baseRadius: 0.11,
    maxOpacity: 0.5,
    speed: 0.5,
    phaseOffset: (seedId * 0.37) % 1,
  });
  g.add(smoke.group);

  return {
    group: g,
    animate(timeSec: number) {
      smoke.animate(timeSec);
      // Sharp hammer strike curve: slow lift, snappy strike down onto anvil
      const cycle = ((timeSec * 1.65 + seedId * 0.7) % 1 + 1) % 1;
      let swingAngle: number;
      if (cycle < 0.65) {
        // Raising hammer
        const u = cycle / 0.65;
        swingAngle = 0.02 + Math.sin(u * Math.PI * 0.5) * 0.85;
      } else if (cycle < 0.8) {
        // Snappy downward strike
        const u = (cycle - 0.65) / 0.15;
        swingAngle = 0.87 * (1 - u * u);
      } else {
        // Brief rebound on anvil face
        const u = (cycle - 0.8) / 0.2;
        swingAngle = Math.sin(u * Math.PI) * 0.14;
      }
      hammerArm.rotation.z = swingAngle;

      // Sparks burst immediately after impact (cycle in [0.78, 0.98])
      const sparkActive = cycle >= 0.78 && cycle <= 0.98;
      const spT = (cycle - 0.78) / 0.2;
      for (let i = 0; i < sparks.length; i++) {
        const sp = sparks[i]!;
        sp.visible = sparkActive;
        if (sparkActive) {
          const dirAngle = (i - 1) * 0.95 + 0.35;
          sp.position.set(
            0.34 + Math.cos(dirAngle) * spT * 0.22,
            0.02 + Math.sin(spT * Math.PI) * (0.24 + i * 0.05),
            Math.sin(dirAngle) * spT * 0.22,
          );
          sp.scale.setScalar(1.0 - spT * 0.65);
        }
      }

      // Pumping bellows
      bellowsPivot.rotation.z = -0.15 + Math.sin(timeSec * 2.4 + seedId) * 0.16;
    },
  };
}

// ============================================================================
// 6. ORCHARD (3x3) — Fruit-laden trees, dry-stone wall, shed & harvest ladder
// ============================================================================
function buildOrchard3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();
  g.name = "industry-orchard";
  const rng = createLocalRng(seedId * 53 + 19);
  const sb = new StaticMeshBuilder();

  // Low rustic dry-stone garden wall framing north, west, and upper east borders
  sb.addBox(2.74, 0.26, 0.16, mats.stoneMasonry, { pos: [0, 0.13, -1.34] });
  sb.addBox(2.8, 0.05, 0.2, mats.stoneDark, { pos: [0, 0.28, -1.34] });
  sb.addBox(0.16, 0.26, 2.74, mats.stoneMasonry, { pos: [-1.34, 0.13, 0] });
  sb.addBox(0.2, 0.05, 2.8, mats.stoneDark, { pos: [-1.34, 0.28, 0] });
  sb.addBox(0.16, 0.26, 1.56, mats.stoneMasonry, { pos: [1.34, 0.13, -0.56] });
  sb.addBox(0.2, 0.05, 1.6, mats.stoneDark, { pos: [1.34, 0.28, -0.56] });
  // Front wooden orchard gate posts
  sb.addBox(0.11, 0.48, 0.11, mats.woodDark, { pos: [-1.34, 0.24, 1.34] });
  sb.addBox(0.11, 0.48, 0.11, mats.woodDark, { pos: [1.34, 0.24, 0.24] });

  // Back-left cozy orchard keeper's shed with hipped mossy-green roof
  const shX = -0.8;
  const shZ = -0.8;
  sb.addBox(0.96, 0.14, 0.84, mats.stoneMasonry, { pos: [shX, 0.07, shZ] });
  sb.addBox(0.9, 0.56, 0.78, mats.timberLog, { pos: [shX, 0.42, shZ] });
  sb.addBox(0.32, 0.46, 0.06, mats.woodDark, { pos: [shX + 0.12, 0.36, shZ + 0.39] });
  sb.add(createHippedRoofGeo(1.08, 0.96, 0.52, 0.26, 0.48, 0.08), mats.roofGreen, {
    pos: [shX, 0.7, shZ],
  });
  sb.addBox(0.56, 0.05, 0.055, mats.woodDark, { pos: [shX, 1.22, shZ] });

  // Orchard fruit tree positions (6 sculpted trees across the 3x3 garden)
  const treeSpots: ReadonlyArray<readonly [number, number, number]> = [
    [0.14, -0.78, 0.96],
    [0.92, -0.74, 0.9],
    [-0.82, 0.28, 0.92],
    [0.06, 0.16, 1.02],
    [0.9, 0.24, 0.94],
    [0.44, 0.92, 1.06], // Front-right hero harvest tree with ladder!
  ];

  // Static gnarly trunks + forked branches
  for (let i = 0; i < treeSpots.length; i++) {
    const [tx, tz, sc] = treeSpots[i]!;
    const rotY = (i * 1.17 + seedId * 0.6) % (Math.PI * 2);
    sb.addCylinder(0.075 * sc, 0.125 * sc, 0.54 * sc, 6, mats.bark, {
      pos: [tx, 0.27 * sc, tz],
      rot: [0, rotY, 0],
    });
    // Two angled upper limbs
    sb.addCylinder(0.04 * sc, 0.065 * sc, 0.28 * sc, 5, mats.bark, {
      pos: [tx + Math.cos(rotY) * 0.08 * sc, 0.56 * sc, tz + Math.sin(rotY) * 0.08 * sc],
      rot: [0.4, rotY, -0.45],
    });
    sb.addCylinder(0.04 * sc, 0.065 * sc, 0.26 * sc, 5, mats.bark, {
      pos: [tx - Math.cos(rotY) * 0.07 * sc, 0.55 * sc, tz - Math.sin(rotY) * 0.07 * sc],
      rot: [-0.35, rotY, 0.42],
    });
  }

  // Wooden harvest ladder propped diagonally against the front-right hero tree (0.44, 0.92)
  const lx = 0.05;
  const lz = 1.06;
  const ladderTiltZ = -0.34;
  const ladderYaw = -0.25;
  const ladderQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ladderYaw, ladderTiltZ, "YXZ"));
  const ladderOrigin = new THREE.Vector3(lx, 0.02, lz);
  const addLadderPart = (w: number, h: number, d: number, ox: number, oy: number, oz: number): void => {
    const p = new THREE.Vector3(ox, oy, oz).applyQuaternion(ladderQ).add(ladderOrigin);
    const m = new THREE.Matrix4().compose(p, ladderQ, new THREE.Vector3(1, 1, 1));
    sb.add(new THREE.BoxGeometry(w, h, d), mats.woodPlank, { matrix: m });
  };
  addLadderPart(0.036, 1.02, 0.036, 0, 0.51, -0.11);
  addLadderPart(0.036, 1.02, 0.036, 0, 0.51, 0.11);
  for (let r = 0; r < 6; r++) {
    addLadderPart(0.028, 0.028, 0.24, 0, 0.14 + r * 0.15, 0);
  }

  // Brimming apple harvest baskets & crates near the ladder and shed
  const appleGeo = new THREE.IcosahedronGeometry(0.052, 0);
  const basketSpots: ReadonlyArray<readonly [number, number]> = [
    [-0.22, 1.02],
    [0.02, 0.82],
    [-0.58, -0.24],
    [-0.86, -0.2],
  ];
  for (let b = 0; b < basketSpots.length; b++) {
    const [bx, bz] = basketSpots[b]!;
    if (b < 2) {
      sb.addCylinder(0.14, 0.105, 0.18, 8, mats.ropeHemp, { pos: [bx, 0.09, bz] });
    } else {
      sb.addBox(0.28, 0.18, 0.24, mats.woodPlank, { pos: [bx, 0.09, bz], rot: [0, b * 0.2, 0] });
    }
    for (let a = 0; a < 4; a++) {
      const ang = (a / 4) * Math.PI * 2 + b;
      sb.add(appleGeo, a % 3 === 0 ? mats.pennantOchre : mats.pennantRed, {
        pos: [bx + Math.cos(ang) * 0.055, 0.19, bz + Math.sin(ang) * 0.055],
        keepGeometry: true,
      });
    }
  }

  // Wooden orchard harvest bench on front-left
  sb.addBox(0.58, 0.05, 0.22, mats.woodPlank, { pos: [-0.82, 0.22, 0.98], rot: [0, 0.15, 0] });
  sb.addBox(0.06, 0.2, 0.18, mats.woodDark, { pos: [-1.02, 0.1, 1.01], rot: [0, 0.15, 0] });
  sb.addBox(0.06, 0.2, 0.18, mats.woodDark, { pos: [-0.62, 0.1, 0.95], rot: [0, 0.15, 0] });

  sb.buildInto(g, "orchard-static");

  // Animated 1: Gently swaying fruit-laden orchard canopies (merged into ~5 draw calls!)
  const canopyGroup = new THREE.Group();
  canopyGroup.name = "orchard-canopies";
  canopyGroup.userData.animated = true;
  const cb = new StaticMeshBuilder();
  const crownGeo = new THREE.IcosahedronGeometry(0.36, 1);

  for (let i = 0; i < treeSpots.length; i++) {
    const [tx, tz, sc] = treeSpots[i]!;
    const cy = 0.88 * sc;
    // Layered lush painterly foliage crown
    cb.add(crownGeo, mats.foliageOak, {
      pos: [tx, cy, tz],
      scale: [1.12 * sc, 0.88 * sc, 1.08 * sc],
      keepGeometry: true,
    });
    cb.add(crownGeo, mats.foliageOakSun, {
      pos: [tx - 0.14 * sc, cy + 0.16 * sc, tz - 0.1 * sc],
      scale: [0.76 * sc, 0.68 * sc, 0.74 * sc],
      keepGeometry: true,
    });
    cb.add(crownGeo, mats.foliagePineLight, {
      pos: [tx + 0.17 * sc, cy - 0.04 * sc, tz + 0.14 * sc],
      scale: [0.7 * sc, 0.62 * sc, 0.68 * sc],
      keepGeometry: true,
    });

    // 7 bright crimson & golden apples studded visibly around the outer crown
    for (let a = 0; a < 7; a++) {
      const ang = (a / 7) * Math.PI * 2 + rng() * 0.4;
      const elev = (a % 3 - 1) * 0.14 * sc;
      const rad = (0.37 + (a % 2) * 0.04) * sc;
      cb.add(appleGeo, a % 4 === 0 ? mats.pennantOchre : mats.pennantRed, {
        pos: [tx + Math.cos(ang) * rad, cy + elev, tz + Math.sin(ang) * rad],
        castShadow: false,
        keepGeometry: true,
      });
    }
  }
  crownGeo.dispose();
  appleGeo.dispose();
  cb.buildInto(canopyGroup, "orchard-canopy");
  g.add(canopyGroup);

  // Animated 2: Softly drifting orchard leaf/blossom motes
  const motesGroup = new THREE.Group();
  motesGroup.name = "orchard-motes";
  motesGroup.userData.animated = true;
  const moteGeo = new THREE.PlaneGeometry(0.055, 0.055);
  const motes: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(moteGeo, i % 2 === 0 ? mats.pennantCream : mats.foliageOakSun);
    m.castShadow = false;
    m.receiveShadow = false;
    m.userData.ignorePick = true;
    motesGroup.add(m);
    motes.push(m);
  }
  g.add(motesGroup);

  return {
    group: g,
    animate(timeSec: number) {
      const breeze = timeSec * 1.35 + seedId * 0.8;
      canopyGroup.position.x = Math.sin(breeze) * 0.028;
      canopyGroup.position.z = Math.cos(breeze * 0.85) * 0.018;
      canopyGroup.rotation.z = Math.sin(breeze) * 0.014;

      for (let i = 0; i < motes.length; i++) {
        const p = (((timeSec * 0.28 + seedId * 0.19 + i * 0.25) % 1) + 1) % 1;
        const m = motes[i]!;
        const anchor = treeSpots[(i * 2 + 1) % treeSpots.length]!;
        m.position.set(
          anchor[0] + Math.sin(p * 6 + i * 1.8) * 0.28,
          1.15 - p * 0.98,
          anchor[1] + Math.cos(p * 5 + i * 1.3) * 0.24,
        );
        m.rotation.set(p * 5 + i, p * 4, p * 3);
      }
    },
  };
}

// ============================================================================
// 7. CIDER PRESS (2x2) — Animated screw press, apple tub & oak cider barrels
// ============================================================================
function buildCiderPress3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();
  g.name = "industry-cider_press";
  const sb = new StaticMeshBuilder();

  // Warm cobblestone pressing courtyard
  sb.addBox(1.86, 0.08, 1.86, mats.cobble, {
    pos: [0, 0.04, 0],
    castShadow: false,
    receiveShadow: true,
  });

  // Rear-left stone cellar & Fachwerk press house
  const hx = -0.28;
  const hz = -0.24;
  sb.addBox(1.06, 0.36, 0.96, mats.stoneMasonry, { pos: [hx, 0.26, hz] });
  // Arched stone cellar entrance on front
  sb.add(createStoneArchwayGeo(0.46, 0.4, 0.14, 0.09, 0.06), mats.stoneDark, {
    pos: [hx + 0.06, 0.08, hz + 0.47],
  });
  sb.addBox(0.28, 0.34, 0.08, mats.woodDark, { pos: [hx + 0.06, 0.25, hz + 0.44] });

  sb.addBox(1.08, 0.56, 0.98, mats.plasterFachwerk, { pos: [hx, 0.72, hz] });

  // Bell-cast hipped shingled roof topped with patinated copper vent cupola
  sb.add(createHippedRoofGeo(1.24, 1.14, 0.72, 0.3, 0.57, 0.09), mats.roofShingle, {
    pos: [hx, 1.0, hz],
  });
  sb.addCylinder(0.14, 0.16, 0.2, 8, mats.woodDark, { pos: [hx, 1.72, hz] });
  sb.add(createOnionSpireGeo(0.17, 0.38, 10), mats.copperPatina, { pos: [hx, 1.8, hz] });
  sb.add(new THREE.SphereGeometry(0.045, 7, 6), mats.gold, { pos: [hx, 2.2, hz] });

  // Open timber press pavilion on the right side (x = 0.46, z = 0.1)
  const px = 0.46;
  const pz = 0.08;
  // Sloped ochre-striped sun awning sheltering the press
  sb.addBox(0.84, 0.045, 1.12, mats.stripeOchre, {
    pos: [px, 1.24, pz + 0.02],
    rot: [0, 0, -0.22],
  });
  sb.addBox(0.06, 1.08, 0.06, mats.woodDark, { pos: [0.84, 0.6, -0.38] });
  sb.addBox(0.06, 1.08, 0.06, mats.woodDark, { pos: [0.84, 0.6, 0.54] });

  // Heavy oak press frame: stone press bed + twin heavy posts + massive overhead crossbeam
  sb.addBox(0.64, 0.16, 0.58, mats.stoneDark, { pos: [px, 0.16, pz] });
  sb.addBox(0.09, 0.94, 0.1, mats.woodDark, { pos: [px - 0.25, 0.7, pz] });
  sb.addBox(0.09, 0.94, 0.1, mats.woodDark, { pos: [px + 0.25, 0.7, pz] });
  sb.addBox(0.68, 0.13, 0.14, mats.woodDark, { pos: [px, 1.12, pz] });

  // Round slatted wooden cider press tub packed with crushed crimson & golden apples
  sb.addCylinder(0.21, 0.22, 0.32, 12, mats.woodPlank, { pos: [px, 0.4, pz] });
  sb.addCylinder(0.225, 0.225, 0.032, 12, mats.woodDark, { pos: [px, 0.3, pz] });
  sb.addCylinder(0.222, 0.222, 0.032, 12, mats.woodDark, { pos: [px, 0.48, pz] });

  const appleGeo = new THREE.IcosahedronGeometry(0.048, 0);
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    sb.add(appleGeo, i % 3 === 0 ? mats.pennantOchre : mats.pennantRed, {
      pos: [px + Math.cos(ang) * 0.11, 0.54, pz + Math.sin(ang) * 0.11],
      keepGeometry: true,
    });
  }

  // Wooden drainage spout channel extending toward front catch barrel
  sb.addBox(0.08, 0.04, 0.32, mats.woodPlank, { pos: [px, 0.26, pz + 0.34], rot: [0.15, 0, 0] });

  // Curved-stave oak cider barrels (catch barrel + stacked maturing casks)
  const barrelGeo = createBarrelGeo(0.115, 0.145, 0.3, 10);
  // Catch barrel under the press spout
  addBandedBarrel(sb, mats, barrelGeo, px, 0.08, pz + 0.56);
  // Two upright casks on the left stoop
  addBandedBarrel(sb, mats, barrelGeo, -0.68, 0.08, 0.56);
  addBandedBarrel(sb, mats, barrelGeo, -0.38, 0.08, 0.66);
  // Horizontal maturing cask resting on timber chocks
  sb.addBox(0.28, 0.07, 0.06, mats.woodDark, { pos: [-0.02, 0.115, 0.58] });
  sb.addBox(0.28, 0.07, 0.06, mats.woodDark, { pos: [-0.02, 0.115, 0.72] });
  addBandedBarrel(sb, mats, barrelGeo, -0.17, 0.24, 0.65, [0, 0, -Math.PI / 2]);
  barrelGeo.dispose();

  // Wide wooden harvest tub brimming with fresh apples near the front-left
  sb.addCylinder(0.18, 0.14, 0.2, 10, mats.woodPlank, { pos: [-0.66, 0.18, 0.22] });
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    sb.add(appleGeo, i % 3 === 0 ? mats.pennantOchre : mats.pennantRed, {
      pos: [-0.66 + Math.cos(ang) * 0.08, 0.28, 0.22 + Math.sin(ang) * 0.08],
      keepGeometry: true,
    });
  }
  appleGeo.dispose();

  sb.buildInto(g, "cider_press-static");

  // Animated 1: Rotating central press screw, heavy cross-handle bar & descending press platen
  const pressPivot = new THREE.Group();
  pressPivot.name = "cider_press-screw";
  pressPivot.userData.animated = true;
  pressPivot.position.set(px, 0.68, pz);

  const pb = new StaticMeshBuilder();
  // Vertical threaded screw shaft
  pb.addCylinder(0.045, 0.045, 0.64, 8, mats.woodDark, { pos: [0, 0.24, 0] });
  // Brass press collar
  pb.addCylinder(0.075, 0.075, 0.06, 8, mats.gold, { pos: [0, 0.24, 0] });
  // Heavy wooden cross-bar turning handles
  pb.addCylinder(0.028, 0.028, 0.68, 6, mats.woodPlank, {
    pos: [0, 0.24, 0],
    rot: [0, 0, Math.PI / 2],
  });
  pb.addCylinder(0.028, 0.028, 0.68, 6, mats.woodPlank, {
    pos: [0, 0.24, 0],
    rot: [Math.PI / 2, 0, 0],
  });
  // Circular oak press platen pushing down into the apple tub
  pb.addCylinder(0.185, 0.185, 0.055, 10, mats.woodDark, { pos: [0, -0.06, 0] });
  pb.buildInto(pressPivot, "press-screw");
  g.add(pressPivot);

  // Animated 2: Golden cider trickle pulsing into the collecting barrel
  const streamMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.024, 0.18, 6),
    mats.pennantOchre,
  );
  streamMesh.name = "cider_press-stream";
  streamMesh.userData.animated = true;
  streamMesh.position.set(px, 0.34, pz + 0.5);
  streamMesh.castShadow = false;
  g.add(streamMesh);

  return {
    group: g,
    animate(timeSec: number) {
      const t = timeSec * 1.1 + seedId * 0.85;
      // Smooth screw press down-and-up cycle
      const pressDepth = 0.5 + 0.5 * Math.sin(t);
      pressPivot.position.y = 0.72 - pressDepth * 0.14;
      pressPivot.rotation.y = pressDepth * Math.PI * 2.2;

      // Cider stream thickens during the downward squeeze
      const flow = 0.55 + pressDepth * 0.65;
      streamMesh.scale.set(flow, 0.85 + pressDepth * 0.25, flow);
    },
  };
}

// ============================================================================
// 8. TAVERN (2x2) — Jettied crimson inn, swinging wooden sign & outdoor tables
// ============================================================================
function buildTavern3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();
  g.name = "industry-tavern";
  const sb = new StaticMeshBuilder();

  // Warm cobblestone tavern terrace
  sb.addBox(1.88, 0.08, 1.88, mats.cobble, {
    pos: [0, 0.04, 0],
    castShadow: false,
    receiveShadow: true,
  });

  // Two-story jettied (overhanging) half-timbered Hanseatic tavern
  const ix = -0.14;
  const iz = -0.24;
  // Ground limestone story
  sb.addBox(1.26, 0.48, 1.02, mats.stoneMasonry, { pos: [ix, 0.32, iz] });
  // Arched tavern portal & glowing warm windows
  sb.add(createStoneArchwayGeo(0.46, 0.44, 0.14, 0.09, 0.06), mats.stoneDark, {
    pos: [ix - 0.16, 0.08, iz + 0.5],
  });
  sb.addBox(0.28, 0.38, 0.08, mats.woodDark, { pos: [ix - 0.16, 0.27, iz + 0.47] });
  sb.addBox(0.24, 0.22, 0.08, mats.windowGlow, { pos: [ix + 0.32, 0.36, iz + 0.5] });
  sb.addBox(0.28, 0.04, 0.1, mats.woodDark, { pos: [ix + 0.32, 0.24, iz + 0.52] });

  // Corbel brackets supporting cantilevered Fachwerk upper story
  for (const cx of [-0.52, -0.14, 0.24, 0.52]) {
    sb.addBox(0.07, 0.12, 0.16, mats.woodDark, { pos: [ix + cx * 0.9, 0.55, iz + 0.52] });
  }
  sb.addBox(1.38, 0.66, 1.14, mats.plasterFachwerk, { pos: [ix, 0.89, iz] });

  // Steep bell-cast crimson gable roof + charming front dormer + stone chimney
  const roof = createBellCastGableRoofParts(1.4, 1.18, 0.88, 0.12);
  sb.add(roof.shell, mats.roofCrimson, { pos: [ix, 1.22, iz] });
  sb.add(roof.gable, mats.plasterPlain, { pos: [ix, 1.22, iz] });
  sb.addBox(1.62, 0.06, 0.07, mats.woodDark, { pos: [ix, 2.15, iz] });

  // Projecting front dormer window
  sb.addBox(0.42, 0.34, 0.38, mats.plasterFachwerk, { pos: [ix - 0.1, 1.56, iz + 0.44] });
  sb.addBox(0.2, 0.2, 0.05, mats.windowGlow, { pos: [ix - 0.1, 1.55, iz + 0.63] });
  const dormerRoof = createBellCastGableRoofParts(0.46, 0.42, 0.28, 0.06, 0.05);
  sb.add(dormerRoof.shell, mats.roofCrimson, { pos: [ix - 0.1, 1.72, iz + 0.44], rot: [0, Math.PI / 2, 0] });
  sb.add(dormerRoof.gable, mats.plasterPlain, { pos: [ix - 0.1, 1.72, iz + 0.44], rot: [0, Math.PI / 2, 0] });

  // Cozy stone hearth chimney
  sb.addBox(0.24, 0.72, 0.24, mats.stoneMasonry, { pos: [ix + 0.42, 1.86, iz - 0.24] });
  sb.addBox(0.3, 0.07, 0.3, mats.stoneDark, { pos: [ix + 0.42, 2.24, iz - 0.24] });

  // Projecting wrought-iron tavern sign bracket on front-right corner
  const signPostX = 0.66;
  const signPostZ = 0.28;
  sb.addBox(0.065, 1.16, 0.065, mats.woodDark, { pos: [signPostX, 0.64, signPostZ] });
  sb.addBox(0.44, 0.05, 0.05, mats.roofSlate, { pos: [signPostX, 1.18, signPostZ + 0.14], rot: [0, Math.PI / 2, 0] });
  sb.addBox(0.04, 0.26, 0.04, mats.roofSlate, { pos: [signPostX, 1.07, signPostZ + 0.1], rot: [0.75, 0, 0] });

  // Outdoor beer-garden patio: two oak tables with benches & golden ale mugs!
  const addPatioTable = (tx: number, tz: number): void => {
    sb.addBox(0.54, 0.055, 0.32, mats.woodPlank, { pos: [tx, 0.32, tz] });
    sb.addBox(0.055, 0.24, 0.26, mats.woodDark, { pos: [tx - 0.2, 0.2, tz] });
    sb.addBox(0.055, 0.24, 0.26, mats.woodDark, { pos: [tx + 0.2, 0.2, tz] });
    // Twin benches
    sb.addBox(0.5, 0.04, 0.11, mats.woodPlank, { pos: [tx, 0.18, tz - 0.24] });
    sb.addBox(0.5, 0.04, 0.11, mats.woodPlank, { pos: [tx, 0.18, tz + 0.24] });
    // Pair of golden ale mugs with creamy foam tops
    sb.addCylinder(0.032, 0.036, 0.07, 6, mats.gold, { pos: [tx - 0.12, 0.38, tz - 0.04] });
    sb.addCylinder(0.034, 0.034, 0.02, 6, mats.woolWhite, { pos: [tx - 0.12, 0.42, tz - 0.04] });
    sb.addCylinder(0.032, 0.036, 0.07, 6, mats.gold, { pos: [tx + 0.1, 0.38, tz + 0.05] });
    sb.addCylinder(0.034, 0.034, 0.02, 6, mats.woolWhite, { pos: [tx + 0.1, 0.42, tz + 0.05] });
  };
  addPatioTable(-0.46, 0.62);
  addPatioTable(0.28, 0.64);

  // Cheerful blue-striped patio sun canopy over left table + warm patio lantern post
  sb.addBox(0.76, 0.045, 0.56, mats.stripeBlue, {
    pos: [-0.46, 0.96, 0.58],
    rot: [0.22, 0, 0],
  });
  sb.addBox(0.05, 0.88, 0.05, mats.woodDark, { pos: [-0.82, 0.48, 0.78] });
  sb.addBox(0.05, 0.88, 0.05, mats.woodDark, { pos: [-0.1, 0.48, 0.78] });

  // Warm patio lantern post at front-right corner
  sb.addCylinder(0.026, 0.034, 0.96, 6, mats.woodDark, { pos: [0.8, 0.56, 0.76] });
  sb.addCylinder(0.06, 0.05, 0.13, 6, mats.windowGlow, { pos: [0.8, 1.06, 0.76] });
  sb.addCone(0.085, 0.07, 6, mats.copperPatina, { pos: [0.8, 1.15, 0.76] });

  // Stacked ale barrels beside the entrance
  const barrelGeo = createBarrelGeo(0.105, 0.13, 0.28, 10);
  addBandedBarrel(sb, mats, barrelGeo, 0.68, 0.08, -0.06);
  addBandedBarrel(sb, mats, barrelGeo, -0.78, 0.08, 0.18);
  barrelGeo.dispose();

  sb.buildInto(g, "tavern-static");

  // Animated 1: Swinging painted wooden tavern sign hanging from the bracket
  const signPivot = new THREE.Group();
  signPivot.name = "tavern-sign";
  signPivot.userData.animated = true;
  signPivot.position.set(signPostX, 1.16, signPostZ + 0.24);
  const signB = new StaticMeshBuilder();
  // Hanging rings
  signB.addCylinder(0.012, 0.012, 0.08, 5, mats.roofSlate, { pos: [0, -0.04, -0.09] });
  signB.addCylinder(0.012, 0.012, 0.08, 5, mats.roofSlate, { pos: [0, -0.04, 0.09] });
  // Oak frame & cream signboard facing sideways/front cleanly
  signB.addBox(0.055, 0.28, 0.34, mats.woodDark, { pos: [0, -0.22, 0] });
  signB.addBox(0.065, 0.22, 0.27, mats.pennantCream, { pos: [0, -0.22, 0] });
  // Embossed golden tankard emblem on both faces
  signB.addBox(0.082, 0.11, 0.09, mats.gold, { pos: [0, -0.22, 0] });
  signB.addBox(0.082, 0.05, 0.05, mats.gold, { pos: [0, -0.21, 0.06] });
  signB.buildInto(signPivot, "tavern-signboard");
  g.add(signPivot);

  // Animated 2: Festive bunting pennants strung across the patio
  const buntingGroup = new THREE.Group();
  buntingGroup.name = "tavern-bunting";
  buntingGroup.userData.animated = true;
  const start = new THREE.Vector3(-0.1, 0.94, 0.78);
  const end = new THREE.Vector3(0.8, 1.02, 0.76);
  const dir = new THREE.Vector3().subVectors(end, start);
  const cord = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.008, dir.length(), 4),
    mats.ropeHemp,
  );
  cord.position.copy(start).addScaledVector(dir, 0.5);
  cord.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  buntingGroup.add(cord);

  const pennantMeshes: THREE.Mesh[] = [];
  const pGeo = new THREE.ConeGeometry(0.065, 0.14, 3);
  pGeo.rotateX(Math.PI);
  const pMats = [mats.pennantRed, mats.pennantOchre, mats.pennantBlue, mats.pennantRed];
  for (let i = 0; i < 4; i++) {
    const t = (i + 1) / 5;
    const sag = Math.sin(t * Math.PI) * 0.07;
    const p = new THREE.Mesh(pGeo, pMats[i]!);
    p.position.set(start.x + dir.x * t, start.y + dir.y * t - sag - 0.06, start.z + dir.z * t);
    p.castShadow = false;
    buntingGroup.add(p);
    pennantMeshes.push(p);
  }
  g.add(buntingGroup);

  // Animated 3: Cozy tavern chimney smoke
  const smoke = createIndustrySmokeRig(ix + 0.42, 2.32, iz - 0.24, {
    puffCount: 4,
    color: 0xf7f1e5,
    maxRise: 0.98,
    baseRadius: 0.09,
    phaseOffset: (seedId * 0.31) % 1,
  });
  g.add(smoke.group);

  return {
    group: g,
    animate(timeSec: number) {
      smoke.animate(timeSec);
      // Realistic dual-harmonic signboard swing in coastal breeze
      signPivot.rotation.z =
        Math.sin(timeSec * 2.1 + seedId) * 0.22 + Math.sin(timeSec * 4.3 + seedId * 0.5) * 0.06;
      for (let i = 0; i < pennantMeshes.length; i++) {
        pennantMeshes[i]!.rotation.x = Math.sin(timeSec * 4.2 + seedId + i * 0.8) * 0.26;
      }
    },
  };
}

// ============================================================================
// 9. GUILDHALL (3x3) — Ornate late-game civic centerpiece, bell tower, arches,
//    patinated copper spires & fluttering heraldic banners
// ============================================================================
function buildGuildhall3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();
  g.name = "industry-guildhall";
  const sb = new StaticMeshBuilder();

  // Grand stepped civic stone plaza & ceremonial front stairway
  sb.addBox(2.84, 0.14, 2.84, mats.cobble, {
    pos: [0, 0.07, 0],
    castShadow: false,
    receiveShadow: true,
  });
  sb.addBox(2.58, 0.14, 2.36, mats.stoneMasonry, { pos: [0, 0.2, -0.06] });
  sb.addBox(2.64, 0.05, 2.42, mats.stoneDark, { pos: [0, 0.285, -0.06] });

  // Ceremonial front stone steps descending along +Z
  sb.addBox(1.36, 0.1, 0.24, mats.stoneMasonry, { pos: [0, 0.19, 1.2] });
  sb.addBox(1.5, 0.08, 0.22, mats.stoneDark, { pos: [0, 0.1, 1.32] });

  const baseY = 0.3;
  const hallZ = -0.14;

  // Ground-floor Romanesque stone arcade cloister (open stone arches front + sides!)
  const frontArchZ = hallZ + 0.78;
  for (const ax of [-0.66, 0, 0.66]) {
    sb.add(createStoneArchwayGeo(0.66, 0.78, 0.2, 0.12, 0.1), mats.stoneMasonry, {
      pos: [ax, baseY, frontArchZ],
    });
  }
  // Recessed inner cloister core wall with warm glowing guildhall portals
  sb.addBox(1.96, 0.76, 1.34, mats.stoneDark, { pos: [0, baseY + 0.38, hallZ - 0.04] });
  sb.addBox(0.42, 0.56, 0.08, mats.woodDark, { pos: [0, baseY + 0.28, hallZ + 0.64] });
  sb.addBox(0.32, 0.18, 0.09, mats.windowGlow, { pos: [0, baseY + 0.52, hallZ + 0.65] });
  for (const sideX of [-0.66, 0.66]) {
    sb.addBox(0.28, 0.42, 0.08, mats.windowGlow, { pos: [sideX, baseY + 0.36, hallZ + 0.64] });
  }
  // Flanking side stone arches
  for (const sideX of [-1.04, 1.04]) {
    for (const sz of [-0.34, 0.26]) {
      sb.add(createStoneArchwayGeo(0.6, 0.78, 0.18, 0.11, 0.09), mats.stoneMasonry, {
        pos: [sideX, baseY, hallZ + sz],
        rot: [0, Math.PI / 2, 0],
      });
    }
  }
  // Carved dark stone belt cornice separating arcade from piano nobile
  sb.addBox(2.26, 0.08, 1.78, mats.stoneDark, { pos: [0, baseY + 0.8, hallZ] });

  // Stately upper civic council hall (Piano Nobile)
  const upperY = baseY + 0.84;
  sb.addBox(2.12, 0.88, 1.56, mats.plasterPlain, { pos: [0, upperY + 0.44, hallZ] });
  // Dressed stone pilasters & corner quoins
  for (const px of [-1.02, -0.36, 0.36, 1.02]) {
    sb.addBox(0.14, 0.9, 0.14, mats.stoneMasonry, { pos: [px, upperY + 0.45, hallZ + 0.76] });
    sb.addBox(0.14, 0.9, 0.14, mats.stoneMasonry, { pos: [px, upperY + 0.45, hallZ - 0.76] });
  }
  // Tall glowing arched council windows on front, back & sides
  for (const wx of [-0.68, 0, 0.68]) {
    sb.addBox(0.28, 0.48, 0.08, mats.stoneDark, { pos: [wx, upperY + 0.46, hallZ + 0.78] });
    sb.addBox(0.2, 0.4, 0.09, mats.windowGlow, { pos: [wx, upperY + 0.46, hallZ + 0.79] });
    sb.addBox(0.24, 0.42, 0.08, mats.windowGlow, { pos: [wx, upperY + 0.46, hallZ - 0.78] });
  }
  for (const sideX of [-1.07, 1.07]) {
    for (const wz of [-0.34, 0.28]) {
      sb.addBox(0.08, 0.44, 0.24, mats.windowGlow, { pos: [sideX, upperY + 0.46, hallZ + wz] });
    }
  }
  // Upper stone cornice
  sb.addBox(2.28, 0.09, 1.72, mats.stoneDark, { pos: [0, upperY + 0.9, hallZ] });

  // Grand bell-cast hipped crimson civic roof with gilded ridge cresting & twin front dormers
  const roofY = upperY + 0.94;
  sb.add(createHippedRoofGeo(2.38, 1.82, 0.94, 0.44, 0.91, 0.1), mats.roofCrimson, {
    pos: [0, roofY, hallZ],
  });
  sb.addBox(1.52, 0.07, 0.08, mats.gold, { pos: [0, roofY + 0.95, hallZ] });
  for (const dx of [-0.64, 0.64]) {
    sb.addBox(0.36, 0.34, 0.36, mats.plasterPlain, { pos: [dx, roofY + 0.24, hallZ + 0.6] });
    sb.addBox(0.16, 0.18, 0.06, mats.windowGlow, { pos: [dx, roofY + 0.24, hallZ + 0.78] });
    sb.add(createHippedRoofGeo(0.44, 0.44, 0.28, 0.22, 0.22, 0.06), mats.copperPatina, {
      pos: [dx, roofY + 0.4, hallZ + 0.6],
    });
  }

  // Twin octagonal front flanking corner turrets crowned with patinated copper spires!
  for (const tx of [-1.08, 1.08]) {
    const tz = hallZ + 0.76;
    sb.addCylinder(0.24, 0.27, 1.86, 8, mats.stoneMasonry, { pos: [tx, baseY + 0.93, tz] });
    sb.addCylinder(0.28, 0.26, 0.08, 8, mats.stoneDark, { pos: [tx, baseY + 0.82, tz] });
    sb.addCylinder(0.28, 0.25, 0.09, 8, mats.stoneDark, { pos: [tx, baseY + 1.86, tz] });
    sb.addBox(0.1, 0.24, 0.08, mats.windowGlow, { pos: [tx, baseY + 1.44, tz + 0.23] });
    sb.add(createOnionSpireGeo(0.27, 0.92, 12), mats.copperPatina, { pos: [tx, baseY + 1.9, tz] });
    sb.add(new THREE.SphereGeometry(0.055, 8, 6), mats.gold, { pos: [tx, baseY + 2.86, tz] });
  }

  // Soaring central civic bell & clock tower
  const towerZ = hallZ - 0.06;
  sb.addBox(0.84, 1.24, 0.84, mats.stoneMasonry, { pos: [0, roofY + 0.48, towerZ] });
  sb.addBox(0.92, 0.09, 0.92, mats.stoneDark, { pos: [0, roofY + 1.1, towerZ] });

  // Gilded circular civic clock faces on front & rear of tower
  for (const czSign of [1, -1] as const) {
    const cz = towerZ + czSign * 0.43;
    sb.addCylinder(0.23, 0.23, 0.05, 12, mats.gold, {
      pos: [0, roofY + 0.72, cz],
      rot: [Math.PI / 2, 0, 0],
    });
    sb.addCylinder(0.185, 0.185, 0.06, 12, mats.pennantCream, {
      pos: [0, roofY + 0.72, cz + czSign * 0.008],
      rot: [Math.PI / 2, 0, 0],
    });
    // Clock hands
    sb.addBox(0.025, 0.13, 0.03, mats.woodDark, { pos: [0, roofY + 0.77, cz + czSign * 0.04] });
    sb.addBox(0.1, 0.025, 0.03, mats.woodDark, { pos: [0.04, roofY + 0.72, cz + czSign * 0.04] });
  }

  // Open 4-arch stone belfry lantern stage (so swinging golden bell reads clearly from any angle!)
  const belfryY = roofY + 1.14;
  const belfryH = 0.56;
  sb.add(createStoneArchwayGeo(0.76, belfryH, 0.12, 0.14, 0.08), mats.stoneMasonry, {
    pos: [0, belfryY, towerZ + 0.34],
  });
  sb.add(createStoneArchwayGeo(0.76, belfryH, 0.12, 0.14, 0.08), mats.stoneMasonry, {
    pos: [0, belfryY, towerZ - 0.34],
  });
  sb.add(createStoneArchwayGeo(0.76, belfryH, 0.12, 0.14, 0.08), mats.stoneMasonry, {
    pos: [0.34, belfryY, towerZ],
    rot: [0, Math.PI / 2, 0],
  });
  sb.add(createStoneArchwayGeo(0.76, belfryH, 0.12, 0.14, 0.08), mats.stoneMasonry, {
    pos: [-0.34, belfryY, towerZ],
    rot: [0, Math.PI / 2, 0],
  });
  sb.addBox(0.88, 0.08, 0.88, mats.stoneDark, { pos: [0, belfryY + belfryH, towerZ] });

  // Grand tiered verdigris patinated copper onion dome & slender civic spire
  const spireBaseY = belfryY + belfryH + 0.04;
  sb.add(createOnionSpireGeo(0.44, 1.04, 14), mats.copperPatina, { pos: [0, spireBaseY, towerZ] });
  sb.add(new THREE.SphereGeometry(0.08, 8, 7), mats.gold, { pos: [0, spireBaseY + 1.06, towerZ] });

  // Ceremonial banner cross-bars mounted on arcade piers & outer turret brackets
  const bannerAnchors: ReadonlyArray<readonly [number, number, number, THREE.Material]> = [
    [-0.36, upperY + 0.56, hallZ + 0.89, mats.pennantBlue],
    [0.36, upperY + 0.56, hallZ + 0.89, mats.pennantBlue],
    [-1.24, baseY + 1.48, hallZ + 0.76, mats.pennantRed],
    [1.24, baseY + 1.48, hallZ + 0.76, mats.pennantOchre],
  ];
  for (const [bx, by, bz] of bannerAnchors) {
    sb.addBox(0.28, 0.032, 0.032, mats.gold, { pos: [bx, by, bz] });
  }

  sb.buildInto(g, "guildhall-static");

  // Animated 1: Swinging golden civic bell suspended inside the open stone belfry
  const bellPivot = new THREE.Group();
  bellPivot.name = "guildhall-bell";
  bellPivot.userData.animated = true;
  bellPivot.position.set(0, belfryY + belfryH - 0.08, towerZ);
  const bb = new StaticMeshBuilder();
  bb.addBox(0.24, 0.055, 0.06, mats.woodDark, { pos: [0, -0.02, 0] });
  const bellPts = [
    new THREE.Vector2(0.0, -0.24),
    new THREE.Vector2(0.115, -0.25),
    new THREE.Vector2(0.145, -0.25),
    new THREE.Vector2(0.095, -0.15),
    new THREE.Vector2(0.065, -0.05),
    new THREE.Vector2(0.02, 0),
  ];
  bb.add(new THREE.LatheGeometry(bellPts, 10), mats.gold);
  bb.add(new THREE.SphereGeometry(0.036, 6, 5), mats.gold, { pos: [0, -0.27, 0] });
  bb.buildInto(bellPivot, "civic-bell");
  g.add(bellPivot);

  // Animated 2: Rotating golden Hanseatic weathervane finial atop the central spire
  const vanePivot = new THREE.Group();
  vanePivot.name = "guildhall-vane";
  vanePivot.userData.animated = true;
  vanePivot.position.set(0, spireBaseY + 1.12, towerZ);
  const vb = new StaticMeshBuilder();
  vb.addCylinder(0.015, 0.022, 0.3, 6, mats.gold, { pos: [0, 0.14, 0] });
  vb.addBox(0.28, 0.11, 0.02, mats.gold, { pos: [0.11, 0.22, 0] });
  vb.buildInto(vanePivot, "civic-vane");
  g.add(vanePivot);

  // Animated 3: Four fluttering heraldic guild banners
  const bannersRoot = new THREE.Group();
  bannersRoot.name = "guildhall-banners";
  bannersRoot.userData.animated = true;
  const bannerPivots: THREE.Group[] = [];

  for (let i = 0; i < bannerAnchors.length; i++) {
    const [bx, by, bz, bmat] = bannerAnchors[i]!;
    const pivot = new THREE.Group();
    pivot.position.set(bx, by - 0.01, bz);

    const bnb = new StaticMeshBuilder();
    // Main heraldic cloth + pointed swallowtail tip + gilded emblem stripe
    bnb.addBox(0.22, 0.5, 0.022, bmat, { pos: [0, -0.26, 0] });
    bnb.addCone(0.12, 0.18, 3, bmat, { pos: [0, -0.58, 0], rot: [Math.PI, 0, 0] });
    bnb.addBox(0.23, 0.065, 0.028, mats.gold, { pos: [0, -0.24, 0] });
    bnb.buildInto(pivot, `guild-banner-${i}`);
    bannersRoot.add(pivot);
    bannerPivots.push(pivot);
  }
  g.add(bannersRoot);

  return {
    group: g,
    animate(timeSec: number) {
      bellPivot.rotation.z = Math.sin(timeSec * 1.9 + seedId * 0.5) * 0.26;
      vanePivot.rotation.y = Math.sin(timeSec * 0.85 + seedId) * 0.55;
      for (let i = 0; i < bannerPivots.length; i++) {
        const bp = bannerPivots[i]!;
        bp.rotation.x = 0.08 + Math.sin(timeSec * 3.2 + seedId + i * 0.95) * 0.16;
        bp.rotation.z = Math.cos(timeSec * 2.1 + i * 1.1) * 0.05;
      }
    },
  };
}
