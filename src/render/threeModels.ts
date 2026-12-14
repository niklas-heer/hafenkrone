import * as THREE from "three";
import type { BuildingType, CitizenTier, GoodType } from "../engine/types.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

export interface AnimatedModel {
  group: THREE.Group;
  animate: (timeSec: number) => void;
}

export interface VillagerRig {
  group: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
}

/**
 * Helper to create a pitched gable roof prism centered at x=0, z=0 resting on y=0.
 * Width along X, depth along Z, ridge running along X.
 */
function createGableRoof(
  width: number,
  depth: number,
  height: number,
  roofMat: THREE.Material,
  gableMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  const halfD = depth / 2;
  const slopeLen = Math.hypot(halfD, height) + 0.12;
  const angle = Math.atan2(height, halfD);

  const slabGeo = new THREE.BoxGeometry(width + 0.16, 0.08, slopeLen);
  const frontSlope = new THREE.Mesh(slabGeo, roofMat);
  frontSlope.position.set(0, height / 2, halfD / 2);
  frontSlope.rotation.x = angle;
  frontSlope.castShadow = true;
  frontSlope.receiveShadow = true;
  g.add(frontSlope);

  const backSlope = new THREE.Mesh(slabGeo, roofMat);
  backSlope.position.set(0, height / 2, -halfD / 2);
  backSlope.rotation.x = -angle;
  backSlope.castShadow = true;
  backSlope.receiveShadow = true;
  g.add(backSlope);

  // Solid triangular gable infill walls on both ends
  const shape = new THREE.Shape();
  shape.moveTo(-halfD + 0.04, 0);
  shape.lineTo(halfD - 0.04, 0);
  shape.lineTo(0, height - 0.02);
  shape.closePath();

  const extrude = new THREE.ExtrudeGeometry(shape, { depth: width - 0.08, bevelEnabled: false });
  extrude.rotateY(Math.PI / 2);
  extrude.translate(-(width - 0.08) / 2, 0, 0);
  const gableMesh = new THREE.Mesh(extrude, gableMat);
  gableMesh.castShadow = true;
  gableMesh.receiveShadow = true;
  g.add(gableMesh);

  return g;
}

function createChimney(mat: THREE.Material, x: number, y: number, z: number, h = 0.55): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.22, h, 0.22), mat);
  mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = true;
  return mesh;
}

function createSmokeEmitter(originX: number, originY: number, originZ: number): AnimatedModel {
  const group = new THREE.Group();
  const puffs: THREE.Mesh[] = [];
  const mat = new THREE.MeshStandardMaterial({
    color: 0xf7f2e6,
    transparent: true,
    opacity: 0.5,
    roughness: 1,
  });
  const geo = new THREE.SphereGeometry(0.11, 7, 6);
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(geo, mat.clone());
    group.add(m);
    puffs.push(m);
  }
  return {
    group,
    animate(timeSec: number) {
      for (let i = 0; i < puffs.length; i++) {
        const phase = (timeSec * 0.45 + i * 0.25) % 1;
        const p = puffs[i]!;
        p.position.set(
          originX + Math.sin(phase * 5 + i) * 0.14,
          originY + phase * 1.15,
          originZ + Math.cos(phase * 4) * 0.1,
        );
        const s = 0.55 + phase * 1.4;
        p.scale.setScalar(s);
        (p.material as THREE.MeshStandardMaterial).opacity = (1 - phase) * 0.48;
      }
    },
  };
}

export function createVillager3D(
  mats: PaintedMaterialBank,
  tunicColor: number,
  hatColor = 0x5c3e24,
): VillagerRig {
  const group = new THREE.Group();
  const tunicMat = new THREE.MeshStandardMaterial({ color: tunicColor, roughness: 0.88 });
  const legMat = new THREE.MeshStandardMaterial({ color: 0x453528, roughness: 0.92 });
  const hatMat = new THREE.MeshStandardMaterial({ color: hatColor, roughness: 0.9 });

  const legGeo = new THREE.BoxGeometry(0.08, 0.18, 0.08);
  const leftLeg = new THREE.Mesh(legGeo, legMat);
  leftLeg.position.set(-0.05, 0.09, 0);
  leftLeg.castShadow = true;
  group.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, legMat);
  rightLeg.position.set(0.05, 0.09, 0);
  rightLeg.castShadow = true;
  group.add(rightLeg);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.24, 0.13), tunicMat);
  torso.position.set(0, 0.3, 0);
  torso.castShadow = true;
  group.add(torso);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.095, 8, 7), mats.skinTone);
  head.position.set(0, 0.5, 0);
  head.castShadow = true;
  group.add(head);

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.06, 8), hatMat);
  cap.position.set(0, 0.57, 0);
  group.add(cap);

  const armGeo = new THREE.BoxGeometry(0.065, 0.19, 0.065);
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.13, 0.39, 0);
  const leftArmMesh = new THREE.Mesh(armGeo, tunicMat);
  leftArmMesh.position.y = -0.08;
  leftArm.add(leftArmMesh);
  group.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.13, 0.39, 0);
  const rightArmMesh = new THREE.Mesh(armGeo, tunicMat);
  rightArmMesh.position.y = -0.08;
  rightArm.add(rightArmMesh);
  group.add(rightArm);

  return { group, leftLeg, rightLeg, leftArm, rightArm };
}

function animateWalk(v: VillagerRig, phase: number): void {
  const s = Math.sin(phase) * 0.65;
  v.leftLeg.rotation.x = s;
  v.rightLeg.rotation.x = -s;
  v.leftArm.rotation.x = -s * 0.7;
  v.rightArm.rotation.x = s * 0.7;
}

// --- Building Models (Warm Stylized 3D Architecture + Living Workers) ---

/** Coast-facing layout for a fishery: built facing local +Z, turned toward real water. */
export interface FisheryModelLayout {
  /** Local X of the adjacent water tile where the rowboat moors (-0.5, 0 or 0.5). */
  boatAlong: number;
  /** Water surface height in the model's local frame. */
  waterLocalY: number;
  /** False when no adjacent water exists (for example an invalid placement preview). */
  hasWater: boolean;
}

export function buildBuilding3D(
  type: BuildingType,
  tier: CitizenTier,
  mats: PaintedMaterialBank,
  seedId: number,
  fisheryLayout?: FisheryModelLayout,
): AnimatedModel {
  switch (type) {
    case "kontor":
      return buildKontor3D(mats);
    case "house":
      return buildHouse3D(tier, mats, seedId);
    case "woodcutter":
      return buildWoodcutter3D(mats, seedId);
    case "fishery":
      return buildFishery3D(mats, seedId, fisheryLayout);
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
  }
}

function buildKontor3D(mats: PaintedMaterialBank): AnimatedModel {
  const g = new THREE.Group();

  // Dressed-stone harbor quay (3x3 footprint) with deep foundation & coping trim
  const quay = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.68, 2.85), mats.stoneMasonry);
  quay.position.set(0, 0.06, 0);
  quay.castShadow = true;
  quay.receiveShadow = true;
  g.add(quay);

  const coping = new THREE.Mesh(new THREE.BoxGeometry(2.94, 0.07, 2.94), mats.stoneDark);
  coping.position.set(0, 0.405, 0);
  coping.receiveShadow = true;
  g.add(coping);

  // Seaward timber fender pilings dipping into harbor water
  const fenderGeo = new THREE.CylinderGeometry(0.065, 0.075, 0.96, 7);
  for (const fx of [-1.25, -0.58, 0.58, 1.25]) {
    const f = new THREE.Mesh(fenderGeo, mats.woodDark);
    f.position.set(fx, 0.05, 1.46);
    f.castShadow = true;
    g.add(f);
  }
  for (const fz of [-0.9, 0.15, 1.15]) {
    const fL = new THREE.Mesh(fenderGeo, mats.woodDark);
    fL.position.set(-1.46, 0.05, fz);
    g.add(fL);
  }

  // Mooring bollards with coiled hemp ropes along the seaward apron
  const bollardGeo = new THREE.CylinderGeometry(0.06, 0.075, 0.22, 8);
  const coilGeo = new THREE.TorusGeometry(0.095, 0.024, 6, 12);
  coilGeo.rotateX(Math.PI / 2);
  for (const [bx, bz] of [
    [-1.2, 1.24],
    [-0.08, 1.26],
    [1.22, 1.22],
  ] as const) {
    const bol = new THREE.Mesh(bollardGeo, mats.stoneDark);
    bol.position.set(bx, 0.53, bz);
    bol.castShadow = true;
    g.add(bol);
    const coil = new THREE.Mesh(coilGeo, mats.ropeHemp);
    coil.position.set(bx, 0.455, bz);
    g.add(coil);
  }

  // Two-story timbered warehouse on back-left of quay
  const baseWall = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.65, 1.35), mats.stoneMasonry);
  baseWall.position.set(-0.2, 0.75, -0.35);
  baseWall.castShadow = true;
  baseWall.receiveShadow = true;
  g.add(baseWall);

  const upperWall = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.72, 1.48), mats.plasterFachwerk);
  upperWall.position.set(-0.2, 1.41, -0.35);
  upperWall.castShadow = true;
  upperWall.receiveShadow = true;
  g.add(upperWall);

  const roof = createGableRoof(1.9, 1.54, 0.95, mats.roofShingle, mats.woodPlank);
  roof.position.set(-0.2, 1.77, -0.35);
  g.add(roof);

  // Colorful striped canvas harbor awning over the quay loading bay
  const awning = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.05, 0.56), mats.stripeOchre);
  awning.position.set(-0.2, 1.06, 0.54);
  awning.rotation.x = 0.34;
  awning.castShadow = true;
  g.add(awning);
  for (const ax of [-0.72, 0.32]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.64, 0.05), mats.woodDark);
    strut.position.set(ax, 0.74, 0.74);
    g.add(strut);
  }

  // Warm harbor lantern post at seaward-west quay corner
  const lanternPost = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.042, 1.22, 6), mats.woodDark);
  lanternPost.position.set(-1.24, 1.02, 1.08);
  lanternPost.castShadow = true;
  g.add(lanternPost);
  const lanternArm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.035, 0.035), mats.woodDark);
  lanternArm.position.set(-1.14, 1.58, 1.08);
  g.add(lanternArm);
  const lanternGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.06, 0.16, 6), mats.windowGlow);
  lanternGlass.position.set(-1.04, 1.48, 1.08);
  g.add(lanternGlass);
  const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.08, 6), mats.copperPatina);
  lanternCap.position.set(-1.04, 1.59, 1.08);
  g.add(lanternCap);

  // Stacked cargo crates, banded barrels & colorful trade cloth rolls
  const crate1 = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 0.38), mats.woodPlank);
  crate1.position.set(-0.92, 0.61, 0.72);
  crate1.castShadow = true;
  g.add(crate1);
  const crate2 = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.26), mats.timberLog);
  crate2.position.set(-0.9, 0.89, 0.7);
  crate2.rotation.y = 0.28;
  crate2.castShadow = true;
  g.add(crate2);

  const barrelGeo = new THREE.CylinderGeometry(0.135, 0.14, 0.3, 8);
  const b1 = new THREE.Mesh(barrelGeo, mats.woodDark);
  b1.position.set(-0.46, 0.59, 0.92);
  b1.castShadow = true;
  g.add(b1);
  const b2 = new THREE.Mesh(barrelGeo, mats.woodPlank);
  b2.position.set(-0.18, 0.59, 0.96);
  b2.castShadow = true;
  g.add(b2);

  // Rolled crimson & marine-blue trade cloth bolts resting beside the awning
  const rollGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.34, 8);
  rollGeo.rotateZ(Math.PI / 2);
  const rollRed = new THREE.Mesh(rollGeo, mats.pennantRed);
  rollRed.position.set(-1.02, 0.515, 0.28);
  rollRed.rotation.y = 0.18;
  rollRed.castShadow = true;
  const rollBlue = new THREE.Mesh(rollGeo, mats.pennantBlue);
  rollBlue.position.set(-1.02, 0.515, 0.09);
  rollBlue.rotation.y = -0.1;
  rollBlue.castShadow = true;
  g.add(rollRed, rollBlue);

  // Animated wooden harbor crane with suspended cargo crate
  const cranePivot = new THREE.Group();
  cranePivot.position.set(0.95, 0.44, 0.55);
  const mast = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.4, 0.15), mats.woodDark);
  mast.position.y = 0.7;
  mast.castShadow = true;
  cranePivot.add(mast);
  const boom = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 1.05), mats.woodPlank);
  boom.position.set(0, 1.3, 0.42);
  boom.rotation.x = -0.25;
  cranePivot.add(boom);
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.62, 5), mats.ropeHemp);
  rope.position.set(0, 1.1, 0.88);
  cranePivot.add(rope);
  const slungCrate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.24), mats.woodPlank);
  slungCrate.position.set(0, 0.72, 0.88);
  slungCrate.castShadow = true;
  cranePivot.add(slungCrate);
  g.add(cranePivot);

  // Festive maritime pennant bunting line strung across the sunlit quay
  const pennantMeshes: THREE.Mesh[] = [];
  const pennantMats = [mats.pennantRed, mats.pennantOchre, mats.pennantCream, mats.pennantBlue];
  const pennantGeo = new THREE.ConeGeometry(0.09, 0.21, 3);
  pennantGeo.rotateX(Math.PI);

  const addBunting = (start: THREE.Vector3, end: THREE.Vector3, count: number): void => {
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, len, 4), mats.ropeHemp);
    cord.position.copy(start).addScaledVector(dir, 0.5);
    cord.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    g.add(cord);

    for (let i = 1; i <= count; i++) {
      const t = i / (count + 1);
      const sag = Math.sin(t * Math.PI) * 0.11;
      const p = new THREE.Mesh(pennantGeo, pennantMats[(i + count) % pennantMats.length]!);
      p.position.set(
        start.x + dir.x * t,
        start.y + dir.y * t - sag - 0.09,
        start.z + dir.z * t,
      );
      g.add(p);
      pennantMeshes.push(p);
    }
  };
  addBunting(new THREE.Vector3(-0.2, 2.52, 0.35), new THREE.Vector3(-1.24, 1.62, 1.08), 4);
  addBunting(new THREE.Vector3(-0.2, 2.52, 0.35), new THREE.Vector3(0.95, 1.82, 0.55), 4);

  // Waving golden crown banner on roof ridge
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.88, 6), mats.woodDark);
  pole.position.set(-0.2, 3.04, -0.35);
  g.add(pole);
  const flag = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.24, 0.03), mats.gold);
  flag.position.set(0.06, 3.3, -0.35);
  g.add(flag);

  // Moored wooden harbor skiff (Beiboot) bobbing gently beside the seaward quay
  const skiff = new THREE.Group();
  skiff.position.set(0.24, -0.34, 1.84);
  skiff.rotation.y = 0.08;

  const skiffHull = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.2, 0.44), mats.woodDark);
  skiffHull.castShadow = true;
  skiff.add(skiffHull);
  const skiffBow = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.32, 4), mats.woodDark);
  skiffBow.rotation.z = -Math.PI / 2;
  skiffBow.rotation.x = Math.PI / 4;
  skiffBow.scale.set(0.62, 1, 1.15);
  skiffBow.position.set(0.56, 0.01, 0);
  skiff.add(skiffBow);
  const skiffGunwale = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.055, 0.48), mats.pennantBlue);
  skiffGunwale.position.y = 0.1;
  skiff.add(skiffGunwale);
  const skiffTrim = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.04, 0.36), mats.woodPlank);
  skiffTrim.position.y = 0.06;
  skiff.add(skiffTrim);
  const skiffBench = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.42), mats.woodPlank);
  skiffBench.position.set(-0.08, 0.12, 0);
  skiff.add(skiffBench);
  const oar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.78, 5), mats.woodPlank);
  oar.rotation.z = Math.PI / 2;
  oar.rotation.y = 0.24;
  oar.position.set(0.05, 0.15, 0.06);
  skiff.add(oar);
  g.add(skiff);

  // Taut mooring rope linking the skiff bow to the central seaward bollard
  const moorStart = new THREE.Vector3(-0.08, 0.56, 1.26);
  const moorEnd = new THREE.Vector3(0.7, -0.22, 1.84);
  const moorDir = new THREE.Vector3().subVectors(moorEnd, moorStart);
  const moorRope = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.012, moorDir.length(), 4),
    mats.ropeHemp,
  );
  moorRope.position.copy(moorStart).addScaledVector(moorDir, 0.5);
  moorRope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), moorDir.clone().normalize());
  g.add(moorRope);

  // Harbor master checking cargo on the quay
  const master = createVillager3D(mats, 0x3b6796, 0x452c16);
  master.group.position.set(0.25, 0.44, 0.75);
  g.add(master.group);

  return {
    group: g,
    animate(timeSec: number) {
      cranePivot.rotation.y = Math.sin(timeSec * 0.45) * 0.42;
      slungCrate.rotation.y = timeSec * 0.5;
      flag.rotation.y = Math.sin(timeSec * 3.8) * 0.25;
      for (let i = 0; i < pennantMeshes.length; i++) {
        pennantMeshes[i]!.rotation.z = Math.sin(timeSec * 4.4 + i * 0.75) * 0.24;
      }
      skiff.position.y = -0.34 + Math.sin(timeSec * 1.9) * 0.038;
      skiff.rotation.z = Math.cos(timeSec * 1.45) * 0.045;
      skiff.rotation.x = Math.sin(timeSec * 1.25) * 0.035;
      master.group.position.x = 0.25 + Math.sin(timeSec * 0.6) * 0.42;
      master.group.rotation.y = Math.cos(timeSec * 0.6) >= 0 ? Math.PI / 2 : -Math.PI / 2;
      animateWalk(master, timeSec * 4.5);
    },
  };
}

/**
 * Original sunlit coastal lighthouse crowning achievement ("Leuchtturm der Hafenkrone"):
 * dressed-stone coastal foundation, spiral-banded limewash tower, corbelled gallery with
 * iron railing, warm glowing lantern room, patinated copper dome cap, and rotating light beam.
 */
export function buildBeacon3D(mats: PaintedMaterialBank): AnimatedModel {
  const g = new THREE.Group();
  g.name = "coastal-beacon";

  // Stepped octagonal dressed-stone coastal foundation anchored into the sea
  const subPier = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.1, 0.96, 8), mats.stoneDark);
  subPier.position.y = -0.36;
  subPier.castShadow = true;
  subPier.receiveShadow = true;
  g.add(subPier);

  const upperPlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.9, 0.42, 8), mats.stoneMasonry);
  upperPlinth.position.y = 0.33;
  upperPlinth.castShadow = true;
  upperPlinth.receiveShadow = true;
  g.add(upperPlinth);

  const plinthCap = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.84, 0.08, 8), mats.stoneDark);
  plinthCap.position.y = 0.56;
  plinthCap.receiveShadow = true;
  g.add(plinthCap);

  // Lower stone tower skirt & cozy arched timber doorway
  const baseSkirt = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.63, 0.48, 16), mats.stoneMasonry);
  baseSkirt.position.y = 0.84;
  baseSkirt.castShadow = true;
  baseSkirt.receiveShadow = true;
  g.add(baseSkirt);

  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.42, 0.14), mats.stoneDark);
  doorFrame.position.set(-0.46, 0.82, -0.32);
  doorFrame.rotation.y = Math.PI * 0.32;
  g.add(doorFrame);
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.36, 0.16), mats.woodDark);
  door.position.set(-0.47, 0.8, -0.33);
  door.rotation.y = Math.PI * 0.32;
  g.add(door);

  // Main gracefully tapered tower with painted maritime crimson spiral band
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.54, 2.32, 20),
    mats.lighthouseBand,
  );
  shaft.position.y = 2.24;
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  g.add(shaft);

  // Subtle physical stone stringcourse rings & glowing coastal slit windows
  const trimRingBottom = new THREE.Mesh(
    new THREE.CylinderGeometry(0.565, 0.565, 0.07, 16),
    mats.stoneDark,
  );
  trimRingBottom.position.y = 1.09;
  g.add(trimRingBottom);

  const trimRingTop = new THREE.Mesh(
    new THREE.CylinderGeometry(0.4, 0.38, 0.08, 16),
    mats.stoneDark,
  );
  trimRingTop.position.y = 3.38;
  g.add(trimRingTop);

  for (const [wy, ang] of [
    [1.68, 0.45],
    [2.32, 2.55],
    [2.88, -0.85],
  ] as const) {
    const r = 0.52 - ((wy - 1.08) / 2.32) * 0.16;
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.22, 0.08), mats.windowGlow);
    win.position.set(Math.sin(ang) * r, wy, Math.cos(ang) * r);
    win.rotation.y = ang;
    g.add(win);
  }

  // Corbelled stone gallery deck & dark wrought-iron balustrade
  const galleryDeck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.58, 0.42, 0.18, 16),
    mats.stoneMasonry,
  );
  galleryDeck.position.y = 3.5;
  galleryDeck.castShadow = true;
  galleryDeck.receiveShadow = true;
  g.add(galleryDeck);

  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x323940,
    metalness: 0.55,
    roughness: 0.45,
  });
  const railRing = new THREE.Mesh(new THREE.TorusGeometry(0.53, 0.02, 6, 20), ironMat);
  railRing.rotation.x = Math.PI / 2;
  railRing.position.y = 3.82;
  g.add(railRing);

  const postGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.25, 5);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const post = new THREE.Mesh(postGeo, ironMat);
    post.position.set(Math.cos(a) * 0.53, 3.7, Math.sin(a) * 0.53);
    g.add(post);
  }

  // Warm glazed lantern room with iron mullions
  const lanternBase = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.39, 0.18, 8), mats.stoneDark);
  lanternBase.position.y = 3.68;
  g.add(lanternBase);

  const lanternGlassMat = new THREE.MeshStandardMaterial({
    color: 0xfff0b8,
    emissive: 0xffbc3b,
    emissiveIntensity: 1.45,
    roughness: 0.22,
    metalness: 0.05,
    transparent: true,
    opacity: 0.92,
  });
  const lanternDrum = new THREE.Mesh(
    new THREE.CylinderGeometry(0.3, 0.3, 0.52, 8),
    lanternGlassMat,
  );
  lanternDrum.position.y = 4.03;
  g.add(lanternDrum);

  const mullionGeo = new THREE.BoxGeometry(0.032, 0.54, 0.032);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const m = new THREE.Mesh(mullionGeo, ironMat);
    m.position.set(Math.cos(a) * 0.31, 4.03, Math.sin(a) * 0.31);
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
  const lanternHalo = new THREE.Mesh(new THREE.SphereGeometry(0.46, 12, 10), haloMat);
  lanternHalo.position.y = 4.03;
  lanternHalo.userData.ignorePick = true;
  g.add(lanternHalo);

  // Patinated copper dome cap & golden weathervane finial
  const capEave = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.43, 0.08, 12), mats.copperPatina);
  capEave.position.y = 4.32;
  capEave.castShadow = true;
  g.add(capEave);

  const copperDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.35, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
    mats.copperPatina,
  );
  copperDome.position.y = 4.34;
  copperDome.castShadow = true;
  g.add(copperDome);

  const finialBall = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 7), mats.gold);
  finialBall.position.y = 4.74;
  g.add(finialBall);

  const finialSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.025, 0.28, 6), mats.gold);
  finialSpire.position.y = 4.9;
  g.add(finialSpire);

  const vane = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.015), mats.gold);
  vane.position.set(0.04, 4.94, 0);
  g.add(vane);

  // Rotating twin volumetric warm light beams sweeping across the harbor
  const beamPivot = new THREE.Group();
  beamPivot.name = "beacon-light-pivot";
  beamPivot.position.y = 4.03;

  // Soft warm beams: front faces only (one additive layer) and vertex colors that fade
  // from the lantern to nothing, so the sweep tints the air instead of hiding roofs.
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
    // Tip at origin, flaring outward along -Y before tilting
    geo.translate(0, -length / 2, 0);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const t = Math.min(1, Math.max(0, -pos.getY(i) / length));
      const fade = Math.pow(1 - t, 1.8);
      colors[i * 3] = fade;
      colors[i * 3 + 1] = fade;
      colors[i * 3 + 2] = fade;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    // Tilt a few degrees above the horizon so the sweep passes over the town's roofs
    geo.rotateX(dirSign * -Math.PI * 0.53);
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
 * Short dressed-stone harbor causeway connecting the Kontor quay to the seaward lighthouse bastion.
 */
export function buildKontorBeaconCauseway(mats: PaintedMaterialBank): THREE.Group {
  const g = new THREE.Group();
  const deck = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.58, 0.72), mats.stoneMasonry);
  deck.position.set(0, 0.05, 0);
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);

  const cap = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.07, 0.78), mats.stoneDark);
  cap.position.set(0, 0.36, 0);
  cap.receiveShadow = true;
  g.add(cap);

  for (const side of [-0.33, 0.33]) {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.14, 0.08), mats.stoneDark);
    curb.position.set(0, 0.45, side);
    g.add(curb);
  }
  return g;
}

function buildHouse3D(tier: CitizenTier, mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();
  const rotStep = (seedId % 4) * (Math.PI / 2);
  const houseBody = new THREE.Group();
  houseBody.rotation.y = rotStep;
  g.add(houseBody);

  let smoke: AnimatedModel | null = null;

  if (tier === 1) {
    // Cozy Pioneer cottage (2x2) with rustic shingled roof & vegetable garden
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.2, 1.24), mats.stoneMasonry);
    plinth.position.set(0.1, 0.1, -0.08);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    houseBody.add(plinth);

    const wall = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.68, 1.18), mats.plasterFachwerk);
    wall.position.set(0.1, 0.54, -0.08);
    wall.castShadow = true;
    wall.receiveShadow = true;
    houseBody.add(wall);

    const roof = createGableRoof(1.38, 1.24, 0.72, mats.roofShingle, mats.plasterPlain);
    roof.position.set(0.1, 0.88, -0.08);
    houseBody.add(roof);
    houseBody.add(createChimney(mats.stoneMasonry, -0.25, 1.22, -0.28, 0.5));

    // Tiny veggie garden patch
    const patch = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.06, 0.45),
      new THREE.MeshStandardMaterial({ color: 0x7c5d3b, roughness: 1 }),
    );
    patch.position.set(-0.32, 0.03, 0.65);
    houseBody.add(patch);
    for (let i = 0; i < 3; i++) {
      const veg = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 5), mats.foliageOak);
      veg.position.set(-0.48 + i * 0.16, 0.09, 0.65);
      houseBody.add(veg);
    }
  } else if (tier === 2) {
    // Two-story Settler half-timbered house with terracotta roof & smoke
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.42, 1.38), mats.stoneMasonry);
    base.position.set(0, 0.21, 0);
    base.castShadow = true;
    base.receiveShadow = true;
    houseBody.add(base);

    const upper = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.78, 1.48), mats.plasterFachwerk);
    upper.position.set(0, 0.8, 0);
    upper.castShadow = true;
    upper.receiveShadow = true;
    houseBody.add(upper);

    const roof = createGableRoof(1.68, 1.54, 0.85, mats.roofTerracotta, mats.plasterPlain);
    roof.position.set(0, 1.19, 0);
    houseBody.add(roof);
    houseBody.add(createChimney(mats.stoneMasonry, 0.4, 1.6, -0.22, 0.55));
    smoke = createSmokeEmitter(0.4, 2.2, -0.22);
    houseBody.add(smoke.group);
  } else {
    // Stately Citizen patrician townhouse with crimson gabled roof, dormer, & warm lanterns
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.55, 1.5), mats.stoneMasonry);
    base.position.set(0, 0.275, 0);
    base.castShadow = true;
    base.receiveShadow = true;
    houseBody.add(base);

    const mid = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.98, 1.6), mats.plasterFachwerk);
    mid.position.set(0, 1.04, 0);
    mid.castShadow = true;
    mid.receiveShadow = true;
    houseBody.add(mid);

    const roof = createGableRoof(1.8, 1.66, 1.02, mats.roofCrimson, mats.plasterPlain);
    roof.position.set(0, 1.53, 0);
    houseBody.add(roof);

    // Rooftop dormer
    const dormer = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.4, 0.45), mats.plasterFachwerk);
    dormer.position.set(-0.2, 2.02, 0.48);
    dormer.castShadow = true;
    houseBody.add(dormer);
    const dormerRoof = createGableRoof(0.5, 0.5, 0.28, mats.roofCrimson, mats.plasterPlain);
    dormerRoof.position.set(-0.2, 2.22, 0.48);
    houseBody.add(dormerRoof);

    // Glowing entrance lanterns
    const l1 = new THREE.Mesh(new THREE.SphereGeometry(0.065, 6, 5), mats.windowGlow);
    l1.position.set(-0.32, 0.42, 0.78);
    const l2 = l1.clone();
    l2.position.set(0.32, 0.42, 0.78);
    houseBody.add(l1, l2);

    houseBody.add(createChimney(mats.stoneMasonry, 0.48, 2.05, -0.22, 0.6));
    smoke = createSmokeEmitter(0.48, 2.7, -0.22);
    houseBody.add(smoke.group);
  }

  // Resident strolling peacefully beside the house
  const resident = createVillager3D(
    mats,
    tier === 3 ? 0x99352b : tier === 2 ? 0x3f6e99 : 0x5c7d42,
  );
  resident.group.position.set(0, 0, 0.92);
  g.add(resident.group);

  return {
    group: g,
    animate(timeSec: number) {
      if (smoke) smoke.animate(timeSec + seedId);
      const t = timeSec * 0.7 + seedId * 1.9;
      resident.group.position.x = Math.sin(t) * 0.52;
      resident.group.position.z = 0.88 + Math.cos(t * 0.5) * 0.08;
      resident.group.rotation.y = Math.cos(t) >= 0 ? Math.PI / 2 : -Math.PI / 2;
      animateWalk(resident, t * 5.2);
    },
  };
}

function buildWoodcutter3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();

  // Rustic horizontal log cabin
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.72, 1.05), mats.timberLog);
  cabin.position.set(-0.18, 0.36, -0.18);
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  g.add(cabin);

  const roof = createGableRoof(1.32, 1.12, 0.65, mats.roofShingle, mats.timberLog);
  roof.position.set(-0.18, 0.72, -0.18);
  g.add(roof);
  g.add(createChimney(mats.stoneMasonry, -0.45, 1.08, -0.25, 0.45));
  const smoke = createSmokeEmitter(-0.45, 1.58, -0.25);
  g.add(smoke.group);

  // Stacked cut timber logs
  const logGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.65, 7);
  logGeo.rotateZ(Math.PI / 2);
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 3 - row; i++) {
      const log = new THREE.Mesh(logGeo, mats.bark);
      log.position.set(-0.2, 0.1 + row * 0.14, 0.52 + i * 0.16 + row * 0.08);
      log.castShadow = true;
      g.add(log);
    }
  }

  // Chopping stump + animated 3D lumberjack swinging an axe!
  const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.26, 8), mats.bark);
  stump.position.set(0.62, 0.13, 0.45);
  stump.castShadow = true;
  g.add(stump);

  const worker = createVillager3D(mats, 0x456e38, 0x5c3e24);
  worker.group.position.set(0.62, 0, 0.1);
  // Axe attached to worker's right arm
  const axeHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.38, 5), mats.woodPlank);
  axeHandle.position.set(0, -0.16, 0.15);
  axeHandle.rotation.x = Math.PI / 2;
  const axeHead = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.12, 0.14),
    new THREE.MeshStandardMaterial({ color: 0x8e99a6, metalness: 0.6, roughness: 0.3 }),
  );
  axeHead.position.set(0, -0.16, 0.32);
  worker.rightArm.add(axeHandle, axeHead);
  g.add(worker.group);

  // Flying woodchips on axe impact
  const chip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.07), mats.woodPlank);
  g.add(chip);

  return {
    group: g,
    animate(timeSec: number) {
      smoke.animate(timeSec + seedId);
      const t = timeSec * 4.2 + seedId;
      const chop = Math.sin(t);
      worker.rightArm.rotation.x = -0.8 + chop * 1.1;
      worker.leftArm.rotation.x = -0.5 + chop * 0.7;
      if (chop > 0.65) {
        const p = (chop - 0.65) / 0.35;
        chip.visible = true;
        chip.position.set(0.62 + p * 0.25, 0.28 + Math.sin(p * Math.PI) * 0.3, 0.45 + p * 0.15);
        chip.rotation.y = p * 5;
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
): AnimatedModel {
  const g = new THREE.Group();
  // The model faces its water side along local +Z; the renderer turns it toward the sea.
  const boatX = layout.boatAlong;
  const side = boatX >= 0 ? 1 : -1;

  // Wooden pier deck on pilings
  const deck = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.12, 1.8), mats.woodPlank);
  deck.position.set(0, 0.18, 0);
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);

  const pilingGeo = new THREE.CylinderGeometry(0.08, 0.09, 0.9, 7);
  for (const [px, pz] of [
    [-0.75, -0.75],
    [0.75, -0.75],
    [-0.75, 0.75],
    [0.75, 0.75],
  ]) {
    const p = new THREE.Mesh(pilingGeo, mats.woodDark);
    p.position.set(px!, -0.2, pz!);
    g.add(p);
  }

  // Narrow finger jetty reaching over the adjacent water tile beside the moored boat
  const fingerX = boatX - side * 0.37;
  const finger = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 0.82), mats.woodPlank);
  finger.position.set(fingerX, 0.16, 1.3);
  finger.castShadow = true;
  finger.receiveShadow = true;
  g.add(finger);
  const fingerPileTop = 0.12;
  const fingerPileBottom = layout.waterLocalY - 0.3;
  const fingerPileGeo = new THREE.CylinderGeometry(0.05, 0.06, fingerPileTop - fingerPileBottom, 6);
  for (const fz of [1.12, 1.62]) {
    const fp = new THREE.Mesh(fingerPileGeo, mats.woodDark);
    fp.position.set(fingerX, (fingerPileTop + fingerPileBottom) / 2, fz);
    g.add(fp);
  }

  // Fisherman's hut
  const hut = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.68, 0.95), mats.timberLog);
  hut.position.set(-0.22, 0.58, -0.25);
  hut.castShadow = true;
  g.add(hut);

  const roof = createGableRoof(1.12, 1.02, 0.62, mats.roofShingle, mats.woodPlank);
  roof.position.set(-0.22, 0.92, -0.25);
  g.add(roof);

  // Fish barrel
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.3, 8), mats.woodDark);
  barrel.position.set(0.45, 0.39, -0.25);
  g.add(barrel);

  // Rowboat floating on the adjacent water tile, bow pointing out to sea
  const boatBaseY = layout.waterLocalY + 0.05;
  const boat = new THREE.Group();
  boat.name = "fishery-boat";
  boat.position.set(boatX, boatBaseY, 1.55);
  boat.visible = layout.hasWater;
  const hull = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.22, 0.82), mats.woodDark);
  hull.castShadow = true;
  boat.add(hull);
  const bench = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.14), mats.woodPlank);
  bench.position.y = 0.08;
  boat.add(bench);
  g.add(boat);

  // Animated fisherman casting a rod from the seaward deck edge
  const fisher = createVillager3D(mats, 0x3b6e8c, 0x7a5c38);
  fisher.group.position.set(-side * 0.45, 0.24, 0.66);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.95, 5), mats.woodPlank);
  rod.position.set(0, -0.05, 0.42);
  rod.rotation.x = Math.PI / 3;
  fisher.rightArm.add(rod);
  g.add(fisher.group);

  return {
    group: g,
    animate(timeSec: number) {
      const t = timeSec * 1.8 + seedId;
      boat.position.y = boatBaseY + Math.sin(t) * 0.03;
      boat.rotation.z = Math.cos(t * 0.8) * 0.06;
      fisher.rightArm.rotation.x = -0.2 + Math.sin(t * 0.9) * 0.18;
    },
  };
}

function buildSheepFarm3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();

  // Barn at rear-left of the 3x3 paddock
  const barn = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.72, 1.1), mats.plasterFachwerk);
  barn.position.set(-0.62, 0.36, -0.68);
  barn.castShadow = true;
  barn.receiveShadow = true;
  g.add(barn);

  const roof = createGableRoof(1.42, 1.16, 0.68, mats.roofTerracotta, mats.plasterPlain);
  roof.position.set(-0.62, 0.72, -0.68);
  g.add(roof);

  // Split-rail wooden fence enclosing the 3x3 meadow
  const postGeo = new THREE.BoxGeometry(0.08, 0.34, 0.08);
  const railGeoX = new THREE.BoxGeometry(2.6, 0.05, 0.05);
  const railGeoZ = new THREE.BoxGeometry(0.05, 0.05, 2.6);
  for (const s of [-1.3, 1.3]) {
    const rx1 = new THREE.Mesh(railGeoX, mats.woodPlank);
    rx1.position.set(0, 0.24, s);
    const rx2 = new THREE.Mesh(railGeoX, mats.woodPlank);
    rx2.position.set(0, 0.12, s);
    const rz1 = new THREE.Mesh(railGeoZ, mats.woodPlank);
    rz1.position.set(s, 0.24, 0);
    const rz2 = new THREE.Mesh(railGeoZ, mats.woodPlank);
    rz2.position.set(s, 0.12, 0);
    g.add(rx1, rx2, rz1, rz2);
  }
  for (let i = -1; i <= 1; i++) {
    for (const edge of [-1.3, 1.3]) {
      const p1 = new THREE.Mesh(postGeo, mats.woodDark);
      p1.position.set(i * 1.3, 0.17, edge);
      const p2 = new THREE.Mesh(postGeo, mats.woodDark);
      p2.position.set(edge, 0.17, i * 1.3);
      g.add(p1, p2);
    }
  }

  // 4 animated 3D fluffy white sheep grazing & roaming inside the fence!
  interface SheepRig {
    root: THREE.Group;
    head: THREE.Mesh;
    baseX: number;
    baseZ: number;
    phase: number;
  }
  const sheepList: SheepRig[] = [];
  const headMat = new THREE.MeshStandardMaterial({ color: 0x3b312a, roughness: 0.9 });

  const spots = [
    [0.55, -0.5],
    [-0.45, 0.58],
    [0.52, 0.62],
    [0.12, 0.15],
  ] as const;

  spots.forEach(([sx, sz], idx) => {
    const root = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 7), mats.woolWhite);
    body.scale.set(1.25, 0.9, 0.95);
    body.position.y = 0.22;
    body.castShadow = true;
    root.add(body);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.09, 7, 6), headMat);
    head.position.set(0.22, 0.25, 0);
    root.add(head);

    root.position.set(sx, 0, sz);
    g.add(root);
    sheepList.push({ root, head, baseX: sx, baseZ: sz, phase: seedId + idx * 1.7 });
  });

  return {
    group: g,
    animate(timeSec: number) {
      for (const s of sheepList) {
        const t = timeSec * 0.55 + s.phase;
        const nx = s.baseX + Math.sin(t) * 0.34;
        const nz = s.baseZ + Math.cos(t * 0.7) * 0.28;
        const dx = Math.cos(t) * 0.34;
        const dz = -Math.sin(t * 0.7) * 0.28 * 0.7;
        s.root.position.set(nx, 0, nz);
        s.root.rotation.y = Math.atan2(-dz, dx);
        // Periodic head dip to nibble grass
        s.head.position.y = 0.22 - Math.max(0, Math.sin(t * 2.4)) * 0.1;
      }
    },
  };
}

function buildWeaver3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();

  const wall = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.85, 1.24), mats.plasterFachwerk);
  wall.position.set(-0.14, 0.425, -0.08);
  wall.castShadow = true;
  wall.receiveShadow = true;
  g.add(wall);

  const roof = createGableRoof(1.46, 1.3, 0.78, mats.roofSlate, mats.plasterPlain);
  roof.position.set(-0.14, 0.85, -0.08);
  g.add(roof);

  // Outdoor wooden cloth-drying rack with animated fluttering crimson & gold cloth bolts
  const rackPost1 = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.75, 0.07), mats.woodDark);
  rackPost1.position.set(0.75, 0.375, -0.35);
  const rackPost2 = rackPost1.clone();
  rackPost2.position.set(0.75, 0.375, 0.45);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.85), mats.woodPlank);
  bar.position.set(0.75, 0.72, 0.05);
  g.add(rackPost1, rackPost2, bar);

  const cloth1 = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.45, 0.28),
    new THREE.MeshStandardMaterial({ color: 0xcc4433, roughness: 0.85 }),
  );
  cloth1.position.set(0.75, 0.48, -0.1);
  cloth1.castShadow = true;
  const cloth2 = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.45, 0.28),
    new THREE.MeshStandardMaterial({ color: 0xeab642, roughness: 0.85 }),
  );
  cloth2.position.set(0.75, 0.48, 0.24);
  cloth2.castShadow = true;
  g.add(cloth1, cloth2);

  return {
    group: g,
    animate(timeSec: number) {
      const breeze = Math.sin(timeSec * 3.1 + seedId) * 0.16;
      cloth1.rotation.z = breeze;
      cloth2.rotation.z = Math.sin(timeSec * 3.1 + seedId + 0.9) * 0.16;
    },
  };
}

function buildMarket3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();

  // Grand 3x3 warm cobblestone town square
  const plaza = new THREE.Mesh(new THREE.BoxGeometry(2.86, 0.08, 2.86), mats.cobble);
  plaza.position.y = 0.04;
  plaza.receiveShadow = true;
  g.add(plaza);

  const addStall = (x: number, z: number, rotY: number, awningMat: THREE.Material): void => {
    const stall = new THREE.Group();
    stall.position.set(x, 0.08, z);
    stall.rotation.y = rotY;
    const counter = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.34, 0.46), mats.woodPlank);
    counter.position.y = 0.17;
    counter.castShadow = true;
    stall.add(counter);

    for (const px of [-0.4, 0.4]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.82, 0.06), mats.woodDark);
      post.position.set(px, 0.41, -0.18);
      stall.add(post);
    }
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.05, 0.64), awningMat);
    canopy.position.set(0, 0.82, 0.04);
    canopy.rotation.x = 0.28;
    canopy.castShadow = true;
    stall.add(canopy);
    g.add(stall);
  };

  addStall(-0.82, -0.78, 0.2, mats.stripeOchre);
  addStall(0.82, -0.78, -0.2, mats.stripeRed);
  addStall(0.84, 0.72, -Math.PI * 0.72, mats.stripeBlue);

  // Central roofed stone village well
  const wellRim = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.34, 10), mats.stoneMasonry);
  wellRim.position.set(0, 0.25, 0.12);
  wellRim.castShadow = true;
  g.add(wellRim);
  const wellWater = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.24, 0.04, 10),
    new THREE.MeshStandardMaterial({ color: 0x3b8ca8, roughness: 0.2 }),
  );
  wellWater.position.set(0, 0.36, 0.12);
  g.add(wellWater);
  for (const px of [-0.26, 0.26]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.65, 0.06), mats.woodDark);
    p.position.set(px, 0.62, 0.12);
    g.add(p);
  }
  const wellRoof = createGableRoof(0.68, 0.56, 0.35, mats.roofTerracotta, mats.woodPlank);
  wellRoof.position.set(0, 0.92, 0.12);
  g.add(wellRoof);

  // 3 lively villagers strolling around the market square!
  const v1 = createVillager3D(mats, 0xc24836);
  const v2 = createVillager3D(mats, 0x3b6e9e);
  const v3 = createVillager3D(mats, 0x628c42);
  g.add(v1.group, v2.group, v3.group);

  return {
    group: g,
    animate(timeSec: number) {
      const t1 = timeSec * 0.8 + seedId;
      v1.group.position.set(Math.cos(t1) * 0.82, 0.08, Math.sin(t1) * 0.75);
      v1.group.rotation.y = Math.atan2(Math.cos(t1), -Math.sin(t1));
      animateWalk(v1, t1 * 6);

      const t2 = -timeSec * 0.65 + seedId + 2.1;
      v2.group.position.set(-0.4 + Math.sin(t2) * 0.55, 0.08, 0.65 + Math.cos(t2) * 0.35);
      v2.group.rotation.y = Math.atan2(-Math.sin(t2) * 0.35, Math.cos(t2) * 0.55);
      animateWalk(v2, t2 * 5.5);

      const t3 = timeSec * 0.55 + seedId + 4.2;
      v3.group.position.set(0.2 + Math.cos(t3) * 0.45, 0.08, -0.35 + Math.sin(t3) * 0.25);
      v3.group.rotation.y = Math.atan2(Math.cos(t3) * 0.25, -Math.sin(t3) * 0.45);
      animateWalk(v3, t3 * 5);
    },
  };
}

function buildChapel3D(mats: PaintedMaterialBank): AnimatedModel {
  const g = new THREE.Group();

  // Limestone nave
  const nave = new THREE.Mesh(new THREE.BoxGeometry(1.85, 1.05, 1.35), mats.stoneMasonry);
  nave.position.set(0.25, 0.525, 0);
  nave.castShadow = true;
  nave.receiveShadow = true;
  g.add(nave);

  const naveRoof = createGableRoof(1.94, 1.42, 0.88, mats.roofTerracotta, mats.stoneMasonry);
  naveRoof.position.set(0.25, 1.05, 0);
  g.add(naveRoof);

  // Glowing stained-glass windows
  for (const wx of [-0.1, 0.6]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.45, 1.38), mats.windowGlow);
    win.position.set(wx, 0.62, 0);
    g.add(win);
  }

  // Tall stone bell tower
  const tower = new THREE.Mesh(new THREE.BoxGeometry(0.85, 2.25, 0.85), mats.stoneMasonry);
  tower.position.set(-0.78, 1.125, 0);
  tower.castShadow = true;
  g.add(tower);

  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.68, 1.15, 4), mats.roofTerracotta);
  spire.rotation.y = Math.PI / 4;
  spire.position.set(-0.78, 2.82, 0);
  spire.castShadow = true;
  g.add(spire);

  // Swinging brass bell & golden cross
  const bell = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.22, 8), mats.gold);
  bell.position.set(-0.78, 2.02, 0.44);
  g.add(bell);

  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.46, 0.06), mats.gold);
  crossV.position.set(-0.78, 3.6, 0);
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.06), mats.gold);
  crossH.position.set(-0.78, 3.68, 0);
  g.add(crossV, crossH);

  return {
    group: g,
    animate(timeSec: number) {
      bell.rotation.z = Math.sin(timeSec * 2.2) * 0.22;
    },
  };
}

function buildFireStation3D(mats: PaintedMaterialBank): AnimatedModel {
  const g = new THREE.Group();

  const base = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.82, 1.25), mats.plasterFachwerk);
  base.position.set(-0.15, 0.41, 0);
  base.castShadow = true;
  g.add(base);

  const roof = createGableRoof(1.52, 1.32, 0.72, mats.roofCrimson, mats.plasterPlain);
  roof.position.set(-0.15, 0.82, 0);
  g.add(roof);

  // Wooden watchtower with brass bell & waving red flag
  const tower = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.9, 0.55), mats.woodPlank);
  tower.position.set(0.58, 0.95, -0.25);
  tower.castShadow = true;
  g.add(tower);

  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.48, 0.55, 4), mats.roofCrimson);
  cap.rotation.y = Math.PI / 4;
  cap.position.set(0.58, 2.16, -0.25);
  cap.castShadow = true;
  g.add(cap);

  const flag = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.16, 0.03),
    new THREE.MeshStandardMaterial({ color: 0xcc3828, roughness: 0.7 }),
  );
  flag.position.set(0.75, 2.55, -0.25);
  g.add(flag);

  // Blue-topped water barrels out front
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.3, 8), mats.woodDark);
  barrel.position.set(-0.55, 0.15, 0.75);
  g.add(barrel);

  return {
    group: g,
    animate(timeSec: number) {
      flag.rotation.y = Math.sin(timeSec * 4.5) * 0.3;
    },
  };
}

function buildHealer3D(mats: PaintedMaterialBank): AnimatedModel {
  const g = new THREE.Group();

  const body = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.85, 1.32), mats.plasterFachwerk);
  body.position.y = 0.425;
  body.castShadow = true;
  g.add(body);

  const roof = createGableRoof(1.52, 1.38, 0.78, mats.roofGreen, mats.plasterPlain);
  roof.position.y = 0.85;
  g.add(roof);

  // Green apothecary cross sign on front gable
  const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.05, 12), mats.woolWhite);
  badge.rotation.x = Math.PI / 2;
  badge.position.set(0, 1.15, 0.68);
  g.add(badge);
  const crossMat = new THREE.MeshStandardMaterial({ color: 0x2f854e, roughness: 0.6 });
  const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.07), crossMat);
  c1.position.set(0, 1.15, 0.7);
  const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.22, 0.07), crossMat);
  c2.position.set(0, 1.15, 0.7);
  g.add(c1, c2);

  // Herb planter box
  const planter = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.18, 0.26), mats.woodPlank);
  planter.position.set(-0.32, 0.09, 0.78);
  g.add(planter);
  const herbs = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.12, 0.2), mats.foliageOakSun);
  herbs.position.set(-0.32, 0.22, 0.78);
  g.add(herbs);

  return { group: g, animate: () => {} };
}

// --- Trees, Construction Sites, Carriers, Sailing Cog & Seagulls ---

export function buildTreeCluster3D(mats: PaintedMaterialBank, variant: number): AnimatedModel {
  const g = new THREE.Group();
  const isPine = variant % 2 === 0;

  if (isPine) {
    const offsets = [
      { x: -0.28, z: -0.2, s: 0.95 },
      { x: 0.26, z: 0.22, s: 0.82 },
    ];
    for (const o of offsets) {
      const t = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08 * o.s, 0.12 * o.s, 0.55 * o.s, 6), mats.bark);
      trunk.position.y = 0.28 * o.s;
      trunk.castShadow = true;
      t.add(trunk);

      const c1 = new THREE.Mesh(new THREE.ConeGeometry(0.54 * o.s, 0.85 * o.s, 7), mats.foliagePineDark);
      c1.position.y = 0.82 * o.s;
      c1.castShadow = true;
      const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.42 * o.s, 0.75 * o.s, 7), mats.foliagePineLight);
      c2.position.y = 1.28 * o.s;
      c2.castShadow = true;
      const c3 = new THREE.Mesh(new THREE.ConeGeometry(0.28 * o.s, 0.58 * o.s, 7), mats.foliageOakSun);
      c3.position.y = 1.68 * o.s;
      t.add(c1, c2, c3);
      t.position.set(o.x, 0, o.z);
      g.add(t);
    }
  } else {
    // Lush sunlit European oak tree
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, 0.65, 7), mats.bark);
    trunk.position.y = 0.32;
    trunk.castShadow = true;
    g.add(trunk);

    const crown1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55, 1), mats.foliageOak);
    crown1.position.set(0, 1.05, 0);
    crown1.castShadow = true;
    const crown2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.4, 1), mats.foliageOakSun);
    crown2.position.set(-0.22, 1.32, -0.15);
    crown2.castShadow = true;
    const crown3 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 1), mats.foliagePineLight);
    crown3.position.set(0.28, 0.95, 0.22);
    g.add(crown1, crown2, crown3);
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
  const half = footprint * 0.42;

  // Dirt foundation
  const pad = new THREE.Mesh(
    new THREE.BoxGeometry(footprint * 0.9, 0.06, footprint * 0.9),
    new THREE.MeshStandardMaterial({ color: 0xa6895a, roughness: 1 }),
  );
  pad.position.y = 0.03;
  g.add(pad);

  // Rising timber framing
  const frameGroup = new THREE.Group();
  const poleGeo = new THREE.BoxGeometry(0.08, 1.3, 0.08);
  for (const [px, pz] of [
    [-half, -half],
    [half, -half],
    [-half, half],
    [half, half],
  ]) {
    const p = new THREE.Mesh(poleGeo, mats.woodPlank);
    p.position.set(px!, 0.65, pz!);
    p.castShadow = true;
    frameGroup.add(p);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(half * 2.1, 0.09, half * 2.1), mats.woodDark);
  beam.position.y = 1.25;
  frameGroup.add(beam);
  g.add(frameGroup);

  // Animated 3D carpenter swinging a hammer
  const builder = createVillager3D(mats, 0x8a5b2b, 0x5c3e24);
  builder.group.position.set(0, 0, half + 0.25);
  builder.group.rotation.y = Math.PI;
  const hammer = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.22, 0.06), mats.woodPlank);
  hammer.position.set(0, -0.14, 0.08);
  builder.rightArm.add(hammer);
  g.add(builder.group);

  return {
    group: g,
    setProgress(pct: number) {
      frameGroup.scale.y = Math.max(0.2, pct / 100);
    },
    animate(timeSec: number) {
      builder.rightArm.rotation.x = -0.6 + Math.sin(timeSec * 8) * 0.85;
    },
  };
}

export interface Carrier3D {
  group: THREE.Group;
  setCargo: (good: GoodType | null) => void;
  animate: (timeSec: number, moving: boolean) => void;
}

export function buildCarrier3D(mats: PaintedMaterialBank): Carrier3D {
  const g = new THREE.Group();

  // Wooden two-wheeled medieval handcart
  const bed = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.48), mats.woodPlank);
  bed.position.set(0, 0.22, 0.12);
  bed.castShadow = true;
  g.add(bed);

  const wheelGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.05, 10);
  wheelGeo.rotateZ(Math.PI / 2);
  const wL = new THREE.Mesh(wheelGeo, mats.woodDark);
  wL.position.set(-0.2, 0.14, 0.12);
  const wR = new THREE.Mesh(wheelGeo, mats.woodDark);
  wR.position.set(0.2, 0.14, 0.12);
  g.add(wL, wR);

  // Cargo slot inside the cart (color/shape matches exact transported good!)
  const cargoGroup = new THREE.Group();
  cargoGroup.position.set(0, 0.34, 0.12);
  g.add(cargoGroup);

  const cargoMeshes: Record<GoodType, THREE.Mesh> = {
    wood: new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.36, 7), mats.bark),
    fish: new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.18, 0.34),
      new THREE.MeshStandardMaterial({ color: 0x4ca1c7, roughness: 0.6 }),
    ),
    wool: new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), mats.woolWhite),
    cloth: new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.32, 8),
      new THREE.MeshStandardMaterial({ color: 0xd44935, roughness: 0.75 }),
    ),
    tools: new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.18, 0.26),
      new THREE.MeshStandardMaterial({ color: 0x7a8a9c, metalness: 0.5, roughness: 0.4 }),
    ),
  };
  cargoMeshes.wood.rotation.x = Math.PI / 2;
  cargoMeshes.cloth.rotation.z = Math.PI / 2;

  for (const m of Object.values(cargoMeshes)) {
    m.visible = false;
    m.castShadow = true;
    cargoGroup.add(m);
  }

  // Animated villager pushing the handcart from behind
  const pusher = createVillager3D(mats, 0x3f6e99, 0x6b4b2b);
  pusher.group.position.set(0, 0, -0.28);
  pusher.leftArm.rotation.x = -0.75;
  pusher.rightArm.rotation.x = -0.75;
  g.add(pusher.group);

  return {
    group: g,
    setCargo(good: GoodType | null) {
      for (const [k, mesh] of Object.entries(cargoMeshes)) {
        mesh.visible = k === good;
      }
    },
    animate(timeSec: number, moving: boolean) {
      if (moving) {
        animateWalk(pusher, timeSec * 11);
        pusher.leftArm.rotation.x = -0.75;
        pusher.rightArm.rotation.x = -0.75;
        wL.rotation.x = timeSec * 8;
        wR.rotation.x = timeSec * 8;
      }
    },
  };
}

export function buildTraderShip3D(mats: PaintedMaterialBank): AnimatedModel {
  const g = new THREE.Group();

  // Curved wooden cog hull
  const hull = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.65, 1.15), mats.woodDark);
  hull.position.y = 0.2;
  hull.castShadow = true;
  g.add(hull);

  const bow = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.9, 4), mats.woodDark);
  bow.rotation.z = -Math.PI / 2;
  bow.rotation.x = Math.PI / 4;
  bow.position.set(1.65, 0.24, 0);
  g.add(bow);

  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.1, 1.02), mats.woodPlank);
  deck.position.y = 0.54;
  g.add(deck);

  // Stern castle
  const stern = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.55, 1.08), mats.woodPlank);
  stern.position.set(-0.92, 0.72, 0);
  stern.castShadow = true;
  g.add(stern);

  // Mast, yardarm & billowing cream sail with golden crest
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.75, 8), mats.woodDark);
  mast.position.set(0.15, 1.85, 0);
  mast.castShadow = true;
  g.add(mast);

  const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.75, 6), mats.woodDark);
  yard.rotation.x = Math.PI / 2;
  yard.position.set(0.15, 2.6, 0);
  g.add(yard);

  const sailGeo = new THREE.PlaneGeometry(1.65, 1.48, 8, 4);
  const sPos = sailGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sPos.count; i++) {
    const sy = sPos.getY(i);
    // Wind-billowed forward curve
    const bulge = Math.cos((sy / 0.74) * (Math.PI / 2)) * 0.34;
    sPos.setZ(i, bulge);
  }
  sailGeo.computeVertexNormals();
  const sail = new THREE.Mesh(sailGeo, mats.sailCloth);
  sail.rotation.y = Math.PI / 2;
  sail.position.set(0.2, 1.86, 0);
  sail.castShadow = true;
  g.add(sail);

  // Fluttering crimson masthead pennant
  const pennant = new THREE.Mesh(
    new THREE.BoxGeometry(0.65, 0.18, 0.03),
    new THREE.MeshStandardMaterial({ color: 0xcc3c2c, roughness: 0.7 }),
  );
  pennant.position.set(0.48, 3.16, 0);
  g.add(pennant);

  return {
    group: g,
    animate(timeSec: number) {
      g.position.y = Math.sin(timeSec * 2.1) * 0.07;
      g.rotation.z = Math.sin(timeSec * 1.5) * 0.04;
      g.rotation.x = Math.cos(timeSec * 1.3) * 0.045;
      pennant.rotation.y = Math.sin(timeSec * 5.2) * 0.28;
    },
  };
}

export function buildSeagull3D(mats: PaintedMaterialBank): AnimatedModel {
  const g = new THREE.Group();
  const wingGeo = new THREE.BoxGeometry(0.32, 0.03, 0.12);
  const left = new THREE.Mesh(wingGeo, mats.woolWhite);
  left.position.x = -0.15;
  const right = new THREE.Mesh(wingGeo, mats.woolWhite);
  right.position.x = 0.15;
  g.add(left, right);
  return {
    group: g,
    animate(timeSec: number) {
      const flap = Math.sin(timeSec * 7.5) * 0.45;
      left.rotation.z = flap;
      right.rotation.z = -flap;
    },
  };
}
