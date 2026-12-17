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
import { harborModel } from "./threeHarbor.ts";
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

  // Double oak barn doors + cross-bracing cleanly proud of plinth & wall
  sb.addBox(0.56, 0.54, 0.06, mats.woodDark, { pos: [bx, 0.35, bz + 0.53] });
  sb.addBox(0.48, 0.48, 0.04, mats.woodPlank, { pos: [bx, 0.35, bz + 0.555] });
  sb.addBox(0.04, 0.5, 0.03, mats.woodDark, { pos: [bx, 0.35, bz + 0.578] });
  sb.addBox(0.5, 0.045, 0.03, mats.woodDark, { pos: [bx, 0.5, bz + 0.578] });

  // Gambrel barn roof with overhanging ridge & hayloft hoist beam
  const gambrel = createGambrelRoofParts(1.22, 1.04, 0.42, 0.36);
  sb.add(gambrel.shell, mats.roofShingle, { pos: [bx, 0.82, bz] });
  sb.add(gambrel.gable, mats.plasterPlain, { pos: [bx, 0.82, bz] });
  sb.addBox(1.44, 0.06, 0.07, mats.woodDark, { pos: [bx, 1.65, bz] });
  // Projecting hayloft dormer & pulley beam on front slope
  sb.addBox(0.36, 0.32, 0.28, mats.woodPlank, { pos: [bx, 1.06, bz + 0.44] });
  sb.addBox(0.24, 0.22, 0.05, mats.woodDark, { pos: [bx, 1.05, bz + 0.58] });
  sb.addBox(0.08, 0.07, 0.46, mats.woodDark, { pos: [bx, 1.28, bz + 0.62] });

  // Rich tilled earth field bed & plowed soil furrows on the right & front-right field
  sb.addBox(1.36, 0.028, 2.66, mats.roadDirt, {
    pos: [0.72, 0.014, -0.02],
    castShadow: false,
    receiveShadow: true,
  });
  const rowXs = [0.24, 0.56, 0.88, 1.2];
  for (const rx of rowXs) {
    sb.addBox(0.22, 0.028, 2.5, mats.roadDirt, {
      pos: [rx, 0.034, -0.02],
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
  sb.addBox(0.54, 0.14, 0.74, mats.woodPlank, { pos: [wx, 0.26, wz] });
  sb.addBox(0.58, 0.05, 0.05, mats.woodDark, { pos: [wx, 0.36, wz - 0.37] });
  sb.addBox(0.58, 0.05, 0.05, mats.woodDark, { pos: [wx, 0.36, wz + 0.37] });
  sb.addBox(0.05, 0.16, 0.78, mats.woodDark, { pos: [wx - 0.27, 0.36, wz] });
  sb.addBox(0.05, 0.16, 0.78, mats.woodDark, { pos: [wx + 0.27, 0.36, wz] });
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
  g.add(harborModel("windmill", mats));

  // Animated 4-blade authentic Hanseatic wooden lattice & curved billowing linen sail rotor
  const rotorGroup = new THREE.Group();
  rotorGroup.name = "windmill-rotor";
  rotorGroup.userData.animated = true;
  rotorGroup.position.set(0, 2.22, 0.65);
  // Slight upward shaft tilt like real Dutch/German windmills so tips clear the stone tower
  rotorGroup.rotation.x = -0.1;

  const rb = new StaticMeshBuilder();
  // Heavy iron-collared windshaft axle extending solidly into shaft hood + turned gilded brass hub boss
  rb.addCylinder(0.088, 0.102, 0.44, 10, mats.woodDark, {
    pos: [0, 0, -0.15],
    rot: [Math.PI / 2, 0, 0],
  });
  rb.addCylinder(0.112, 0.112, 0.06, 10, mats.stoneDark, {
    pos: [0, 0, -0.02],
    rot: [Math.PI / 2, 0, 0],
  });
  rb.add(new THREE.SphereGeometry(0.115, 10, 8), mats.gold, { pos: [0, 0, 0.085] });

  // 4 detailed wooden lattice sails with leading-edge windboard, 7 cross-bars & curved linen sailcloth
  const sailLen = 0.99;
  const sailW = 0.28;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const armQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a);
    const pitchQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.24);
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
      // Rotate offsets by the same pitched sail quaternion so lattice, cloth, and guild stripe stay coplanar
      const offset = new THREE.Vector3(lx, ly, lz).applyQuaternion(q);
      const m = new THREE.Matrix4().compose(offset, q, new THREE.Vector3(1, 1, 1));
      rb.add(geo, mat, { matrix: m });
    };

    // Tapered main oak stock spar
    placeOnArm(new THREE.CylinderGeometry(0.021, 0.036, sailLen, 6), mats.woodDark, 0, sailLen * 0.5, 0, false);
    // Leading-edge wooden windboard (characteristic of real Northern European mills)
    placeOnArm(new THREE.BoxGeometry(0.068, sailLen * 0.78, 0.016), mats.woodPlank, -0.044, sailLen * 0.60, 0.002);
    // Outer lattice hem rail + mid stringer
    placeOnArm(new THREE.BoxGeometry(0.024, sailLen * 0.80, 0.024), mats.woodDark, sailW, sailLen * 0.60, 0.006);
    placeOnArm(new THREE.BoxGeometry(0.016, sailLen * 0.80, 0.018), mats.woodDark, sailW * 0.5, sailLen * 0.60, 0.006);
    // 7 wooden lattice cross-bars (rungs)
    for (let r = 0; r < 7; r++) {
      const ry = 0.21 + r * 0.128;
      placeOnArm(new THREE.BoxGeometry(sailW + 0.06, 0.020, 0.022), mats.woodDark, sailW * 0.46, ry, 0.004);
    }
    // Cleanly coplanar two-tone cream linen sailcloth seated flush atop the lattice rungs along the sail normal
    placeOnArm(
      new THREE.BoxGeometry(sailW * 0.48, sailLen * 0.76, 0.014),
      mats.woolWhite,
      sailW * 0.28,
      sailLen * 0.60,
      0.025,
    );
    placeOnArm(
      new THREE.BoxGeometry(sailW * 0.48, sailLen * 0.76, 0.014),
      mats.pennantCream,
      sailW * 0.74,
      sailLen * 0.60,
      0.025,
    );
    // Warm crimson guild trim band cleanly seated above both cloth panels along their shared normal
    placeOnArm(
      new THREE.BoxGeometry(sailW - 0.02, 0.085, 0.012),
      mats.pennantRed,
      sailW * 0.50,
      sailLen * 0.90,
      0.040,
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

  // Animated 1: Swinging miner's lantern hung cleanly forward of diagonal knee-braces
  const lanternPivot = new THREE.Group();
  lanternPivot.name = "iron_mine-lantern";
  lanternPivot.userData.animated = true;
  lanternPivot.position.set(ax + 0.16, 0.74, az + 0.27);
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
  // Hand crank handle cleanly outside the right A-frame post (post x=0.32..0.355)
  db.addBox(0.04, 0.2, 0.04, mats.woodDark, { pos: [0.40, 0.08, 0] });
  db.addCylinder(0.025, 0.025, 0.12, 6, mats.woodPlank, {
    pos: [0.46, 0.16, 0],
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

      // Winch lifts and lowers ore bucket smoothly above stone curb
      const hoistWave = 0.5 + 0.5 * Math.sin(t);
      const bucketY = 0.31 + hoistWave * 0.34;
      bucketGroup.position.y = bucketY;
      bucketGroup.rotation.y = Math.sin(t * 0.7) * 0.35;
      drumGroup.rotation.x = hoistWave * Math.PI * 3.0;
      const ropeLen = Math.max(0.12, 0.88 - bucketY);
      ropeMesh.scale.y = ropeLen;
      ropeMesh.position.y = 0.88 - ropeLen * 0.5;

      // Gentle cart roll along rails (rear clears tunnel face cleanly)
      cartGroup.position.z = 0.54 + Math.sin(timeSec * 0.65 + seedId * 1.4) * 0.17;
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

  // Open timber-columned forge lean-to shelter over the right work bay (each post height matches the exact roof pitch)
  const leanRoofY = 1.18;
  const leanRoofX = 0.48;
  const leanPitch = -0.24;
  sb.addBox(0.84, 0.06, 1.16, mats.roofSlate, {
    pos: [leanRoofX, leanRoofY, 0.22],
    rot: [0, 0, leanPitch],
  });
  for (const [px, pz] of [
    [0.84, -0.28],
    [0.84, 0.74],
    [0.14, 0.74],
  ] as const) {
    const roofBottomY = leanRoofY + Math.tan(leanPitch) * (px - leanRoofX) - 0.012;
    const postH = Math.max(0.85, roofBottomY - 0.08);
    sb.addBox(0.075, postH, 0.075, mats.woodDark, { pos: [px, 0.08 + postH * 0.5, pz] });
  }

  // Glowing blacksmith coal bed heaped atop the stone forge hearth (charcoal + glowing embers, no window glass texture)
  sb.add(new THREE.DodecahedronGeometry(0.18, 1), mats.stoneDark, {
    pos: [0.46, 0.71, -0.17],
    scale: [1.22, 0.48, 1.12],
    castShadow: false,
  });
  sb.add(new THREE.DodecahedronGeometry(0.125, 0), mats.pennantRed, {
    pos: [0.48, 0.74, -0.14],
    scale: [1.15, 0.45, 0.95],
    castShadow: false,
  });
  sb.add(new THREE.DodecahedronGeometry(0.085, 0), mats.gold, {
    pos: [0.51, 0.755, -0.12],
    scale: [1.05, 0.42, 0.85],
    castShadow: false,
  });
  sb.add(new THREE.DodecahedronGeometry(0.065, 0), mats.pennantOchre, {
    pos: [0.42, 0.745, -0.18],
    scale: [1.0, 0.4, 0.9],
    castShadow: false,
  });

  // Heavy sculpted forged-iron anvil on a stout oak stump
  const anx = 0.42;
  const anz = 0.44;
  sb.addCylinder(0.16, 0.19, 0.34, 8, mats.bark, { pos: [anx, 0.25, anz] });
  // Anvil foot, tapered waist, wide working face & pointed horn in hammered dark wrought iron
  sb.addBox(0.24, 0.06, 0.18, mats.ironDark, { pos: [anx, 0.45, anz] });
  sb.addBox(0.14, 0.09, 0.13, mats.ironDark, { pos: [anx, 0.52, anz] });
  sb.addBox(0.32, 0.09, 0.16, mats.ironDark, { pos: [anx - 0.02, 0.6, anz] });
  sb.addCone(0.065, 0.18, 6, mats.ironDark, {
    pos: [anx + 0.2, 0.61, anz],
    rot: [0, 0, -Math.PI / 2],
  });
  // Fixed oak fulcrum stanchion & wrought-iron cheek brackets supporting the helve-hammer axle
  sb.addBox(0.08, 0.66, 0.09, mats.woodDark, { pos: [anx - 0.34, 0.41, anz] });
  sb.addBox(0.09, 0.12, 0.022, mats.ironDark, { pos: [anx - 0.34, 0.73, anz - 0.048] });
  sb.addBox(0.09, 0.12, 0.022, mats.ironDark, { pos: [anx - 0.34, 0.73, anz + 0.048] });

  // Quenching water barrel (recessed deep water inside open barrel rim) & forged tool rack
  const barrelGeo = createBarrelGeo(0.12, 0.145, 0.32, 10);
  addBandedBarrel(sb, mats, barrelGeo, -0.14, 0.08, 0.54, [0, 0, 0], 1, mats.woodDark);
  barrelGeo.dispose();
  sb.add(new THREE.TorusGeometry(0.114, 0.014, 6, 12), mats.woodDark, {
    pos: [-0.14, 0.402, 0.54],
    rot: [Math.PI / 2, 0, 0],
  });
  sb.addCylinder(0.104, 0.104, 0.02, 10, mats.copperPatina, {
    pos: [-0.14, 0.392, 0.54],
    castShadow: false,
  });

  // Outdoor timber tool rack holding forged pickaxes / hammers
  sb.addBox(0.54, 0.05, 0.08, mats.woodDark, { pos: [-0.58, 0.54, 0.58] });
  sb.addBox(0.06, 0.52, 0.08, mats.woodDark, { pos: [-0.82, 0.32, 0.58] });
  sb.addBox(0.06, 0.52, 0.08, mats.woodDark, { pos: [-0.34, 0.32, 0.58] });
  for (let i = 0; i < 3; i++) {
    const tx = -0.72 + i * 0.14;
    sb.addCylinder(0.016, 0.016, 0.44, 5, mats.woodPlank, { pos: [tx, 0.36, 0.62], rot: [0.15, 0, 0] });
    sb.addBox(0.11, 0.055, 0.04, mats.ironDark, { pos: [tx, 0.55, 0.65] });
  }

  sb.buildInto(g, "smithy-static");

  // Animated 1: Pivoted blacksmith forging hammer striking the anvil surface cleanly (y=0.645)
  const hammerRoot = new THREE.Group();
  hammerRoot.name = "smithy-hammer";
  hammerRoot.userData.animated = true;
  hammerRoot.position.set(anx - 0.34, 0.74, anz);

  const hammerArm = new THREE.Group();
  const hb = new StaticMeshBuilder();
  hb.addCylinder(0.032, 0.032, 0.13, 6, mats.ironDark, { pos: [0, 0, 0], rot: [Math.PI / 2, 0, 0] });
  hb.addBox(0.36, 0.042, 0.042, mats.woodPlank, { pos: [0.18, 0, 0] });
  hb.addBox(0.10, 0.14, 0.09, mats.ironDark, { pos: [0.34, -0.02, 0] });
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

  // Animated 2: Pumping leather/wood forge bellows positioned cleanly outside the hearth wall
  const bellowsPivot = new THREE.Group();
  bellowsPivot.name = "smithy-bellows";
  bellowsPivot.userData.animated = true;
  bellowsPivot.position.set(0.76, 0.72, -0.14);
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

      // Sparks burst cleanly from the anvil working face (world y=0.645 -> local y=-0.095) right at impact (cycle >= 0.80)
      const sparkActive = cycle >= 0.80 && cycle <= 0.98;
      const spT = (cycle - 0.80) / 0.18;
      for (let i = 0; i < sparks.length; i++) {
        const sp = sparks[i]!;
        sp.visible = sparkActive;
        if (sparkActive) {
          const dirAngle = (i - 1) * 0.95 + 0.35;
          sp.position.set(
            0.34 + Math.cos(dirAngle) * spT * 0.22,
            -0.095 + Math.sin(spT * Math.PI) * (0.20 + i * 0.045),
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
  sb.addBox(0.32, 0.44, 0.06, mats.woodDark, { pos: [shX + 0.12, 0.36, shZ + 0.42] });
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
  // Arched stone cellar entrance on front (door cleanly proud of stone wall at hz + 0.48)
  sb.add(createStoneArchwayGeo(0.46, 0.4, 0.14, 0.09, 0.06), mats.stoneDark, {
    pos: [hx + 0.06, 0.08, hz + 0.47],
  });
  sb.addBox(0.28, 0.34, 0.08, mats.woodDark, { pos: [hx + 0.06, 0.25, hz + 0.465] });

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
  // Vertical threaded screw shaft (kept below canopy roof at y=1.18)
  pb.addCylinder(0.045, 0.045, 0.44, 8, mats.woodDark, { pos: [0, 0.16, 0] });
  // Brass press collar
  pb.addCylinder(0.075, 0.075, 0.06, 8, mats.gold, { pos: [0, 0.24, 0] });
  // Compact wooden cross-bar turning handles clearing the press posts and cellar wall
  pb.addCylinder(0.026, 0.026, 0.36, 6, mats.woodPlank, {
    pos: [0, 0.24, 0],
    rot: [0, 0, Math.PI / 2],
  });
  pb.addCylinder(0.026, 0.026, 0.36, 6, mats.woodPlank, {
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
  g.add(harborModel("tavern", mats));

  const ix = -0.14;
  const iz = -0.24;
  const signPostX = 0.66;
  const signPostZ = 0.28;

  // Animated 1: Swinging painted wooden tavern sign hanging cleanly clear of the diagonal strut
  const signPivot = new THREE.Group();
  signPivot.name = "tavern-sign";
  signPivot.userData.animated = true;
  signPivot.position.set(signPostX, 1.16, signPostZ + 0.36);
  const signB = new StaticMeshBuilder();
  // Hanging rings
  signB.addCylinder(0.012, 0.012, 0.08, 5, mats.roofSlate, { pos: [0, -0.04, -0.09] });
  signB.addCylinder(0.012, 0.012, 0.08, 5, mats.roofSlate, { pos: [0, -0.04, 0.09] });
  // Oak frame & cream signboard with clean Z/X separation (no face overlap)
  signB.addBox(0.046, 0.28, 0.34, mats.woodDark, { pos: [0, -0.22, 0] });
  signB.addBox(0.072, 0.22, 0.27, mats.pennantCream, { pos: [0, -0.22, 0] });
  // Embossed golden tankard emblem on both faces
  signB.addBox(0.092, 0.11, 0.09, mats.gold, { pos: [0, -0.22, 0] });
  signB.addBox(0.092, 0.05, 0.05, mats.gold, { pos: [0, -0.21, 0.06] });
  signB.buildInto(signPivot, "tavern-signboard");
  g.add(signPivot);

  // Animated 2: Festive bunting pennants strung cleanly forward of the swinging sign (z=0.84..0.86 > sign max z=0.81)
  const buntingGroup = new THREE.Group();
  buntingGroup.name = "tavern-bunting";
  buntingGroup.userData.animated = true;
  const start = new THREE.Vector3(-0.08, 0.92, 0.84);
  const end = new THREE.Vector3(0.80, 1.00, 0.86);
  const dir = new THREE.Vector3().subVectors(end, start);
  const cordPt = (t: number) =>
    new THREE.Vector3(
      start.x + dir.x * t,
      start.y + dir.y * t - Math.sin(t * Math.PI) * 0.07,
      start.z + dir.z * t,
    );
  const cordSegs = 6;
  for (let s = 0; s < cordSegs; s++) {
    const a = cordPt(s / cordSegs);
    const b = cordPt((s + 1) / cordSegs);
    const seg = new THREE.Vector3().subVectors(b, a);
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, seg.length(), 4), mats.ropeHemp);
    c.position.copy(a).addScaledVector(seg, 0.5);
    c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), seg.normalize());
    buntingGroup.add(c);
  }

  const pennantMeshes: THREE.Mesh[] = [];
  const pShape = new THREE.Shape();
  pShape.moveTo(-0.055, 0);
  pShape.lineTo(0.055, 0);
  pShape.lineTo(0, -0.14);
  pShape.closePath();
  const pGeo = new THREE.ExtrudeGeometry(pShape, { depth: 0.012, bevelEnabled: false });
  pGeo.translate(0, 0, -0.006);
  const pMats = [mats.pennantRed, mats.pennantOchre, mats.pennantBlue, mats.pennantRed];
  for (let i = 0; i < 4; i++) {
    const t = (i + 1) / 5;
    const pt = cordPt(t);
    const p = new THREE.Mesh(pGeo, pMats[i]!);
    p.position.copy(pt);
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
      // Realistic dual-harmonic signboard swing in coastal breeze (clears strut & corner lamp)
      signPivot.rotation.z =
        Math.sin(timeSec * 2.1 + seedId) * 0.14 + Math.sin(timeSec * 4.3 + seedId * 0.5) * 0.04;
      for (let i = 0; i < pennantMeshes.length; i++) {
        pennantMeshes[i]!.rotation.x = Math.sin(timeSec * 4.2 + seedId + i * 0.8) * 0.24;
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
  g.add(harborModel("guildhall", mats));

  const baseY = 0.3;
  const hallZ = -0.14;
  const upperY = baseY + 0.84;
  const roofY = upperY + 0.94;
  const towerZ = hallZ - 0.06;
  const belfryY = roofY + 1.14;
  const belfryH = 0.56;
  const spireBaseY = belfryY + belfryH + 0.04;

  const bannerAnchors: ReadonlyArray<readonly [number, number, number, number, THREE.Material]> = [
    [-0.36, upperY + 0.56, hallZ + 0.96, 0, mats.pennantBlue],
    [0.36, upperY + 0.56, hallZ + 0.96, 0, mats.pennantBlue],
    [-1.41, baseY + 1.48, hallZ + 0.76, -Math.PI / 2, mats.pennantRed],
    [1.41, baseY + 1.48, hallZ + 0.76, Math.PI / 2, mats.pennantOchre],
  ];

  // Animated 1: Swinging golden civic bell suspended from fixed oak hanger inside the open stone belfry
  const bellPivot = new THREE.Group();
  bellPivot.name = "guildhall-bell";
  bellPivot.userData.animated = true;
  bellPivot.position.set(0, belfryY + belfryH - 0.08, towerZ);
  const bb = new StaticMeshBuilder();
  bb.addBox(0.05, 0.14, 0.05, mats.woodDark, { pos: [0, 0.05, 0] });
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

  // Animated 3: Four fluttering heraldic guild banners (seamless thin notched cloth, swinging outward clear of stone)
  const bannersRoot = new THREE.Group();
  bannersRoot.name = "guildhall-banners";
  bannersRoot.userData.animated = true;
  const bannerPivots: THREE.Group[] = [];

  for (let i = 0; i < bannerAnchors.length; i++) {
    const [bx, by, bz, yaw, bmat] = bannerAnchors[i]!;
    const mount = new THREE.Group();
    mount.position.set(bx, by - 0.01, bz);
    mount.rotation.y = yaw;
    const pivot = new THREE.Group();

    const bnb = new StaticMeshBuilder();
    const clothShape = new THREE.Shape();
    clothShape.moveTo(-0.11, 0);
    clothShape.lineTo(0.11, 0);
    clothShape.lineTo(0.11, -0.50);
    clothShape.lineTo(0, -0.65);
    clothShape.lineTo(-0.11, -0.50);
    clothShape.closePath();
    const clothGeo = new THREE.ExtrudeGeometry(clothShape, { depth: 0.018, bevelEnabled: false });
    clothGeo.translate(0, 0, -0.009);
    bnb.add(clothGeo, bmat);
    bnb.addBox(0.23, 0.065, 0.028, mats.gold, { pos: [0, -0.24, 0] });
    bnb.buildInto(pivot, `guild-banner-${i}`);
    mount.add(pivot);
    bannersRoot.add(mount);
    bannerPivots.push(pivot);
  }
  g.add(bannersRoot);

  return {
    group: g,
    animate(timeSec: number) {
      bellPivot.rotation.z = Math.sin(timeSec * 1.9 + seedId * 0.5) * 0.22;
      vanePivot.rotation.y = Math.sin(timeSec * 0.85 + seedId) * 0.55;
      for (let i = 0; i < bannerPivots.length; i++) {
        const bp = bannerPivots[i]!;
        // Gentle plumb-hanging outward flutter (-1°..-4°) clear of walls & turrets without stiff-plank lean
        bp.rotation.x = -0.02 - (0.5 + 0.5 * Math.sin(timeSec * 3.0 + seedId + i * 0.95)) * 0.05;
        bp.rotation.z = Math.cos(timeSec * 2.1 + i * 1.1) * 0.035;
      }
    },
  };
}
