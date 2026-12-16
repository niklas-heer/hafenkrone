import * as THREE from "#island-scene";
import { StaticMeshBuilder } from "./threeIndustryGeo.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

export type HonorMotifKind = "garden" | "trade" | "craft" | "study" | "island";

export type HonorAnimMode =
  | "sway_ribbons"
  | "spin_compass"
  | "spin_wheel"
  | "precess_ring"
  | "orbit_halo";

export interface HonorLayerPart {
  readonly name: string;
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.Material;
}

export interface HonorAnimatedPart extends HonorLayerPart {
  readonly mode: HonorAnimMode;
  readonly pivotY: number;
}

export interface HonorMotifSpec {
  readonly kind: HonorMotifKind;
  readonly bodyParts: readonly HonorLayerPart[];
  readonly animParts: readonly HonorAnimatedPart[];
}

function finalizeGeometry(
  positions: number[],
  uvs: number[],
  indices: number[],
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

function bakeBuilderParts(
  builder: StaticMeshBuilder,
  prefix: string,
): HonorLayerPart[] {
  const tempGroup = new THREE.Group();
  builder.buildInto(tempGroup, prefix);
  const parts: HonorLayerPart[] = [];
  let idx = 0;
  for (const child of tempGroup.children) {
    if (!(child instanceof THREE.Mesh) || Array.isArray(child.material)) continue;
    parts.push({
      name: `${prefix}-${idx++}`,
      geometry: child.geometry,
      material: child.material,
    });
  }
  tempGroup.clear();
  return parts;
}

/**
 * Watertight 3D double-pyramid faceted star in the XY plane with thickness along Z.
 * Reads crisply from every orbit angle without disappearing edge-on.
 */
export function createFacetedStarGeo(
  points = 4,
  outerR = 0.14,
  innerR = 0.052,
  halfDepth = 0.036,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const frontTip = 0;
  pos.push(0, 0, halfDepth);
  uv.push(0.5, 0.5);

  const backTip = 1;
  pos.push(0, 0, -halfDepth);
  uv.push(0.5, 0.5);

  const ringStart = 2;
  const ringCount = points * 2;
  for (let i = 0; i < ringCount; i++) {
    const a = (i / ringCount) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    pos.push(x, y, 0);
    uv.push(0.5 + x / (outerR * 2), 0.5 + y / (outerR * 2));
  }

  for (let i = 0; i < ringCount; i++) {
    const a = ringStart + i;
    const b = ringStart + ((i + 1) % ringCount);
    // Front cap (+Z)
    idx.push(frontTip, a, b);
    // Back cap (-Z)
    idx.push(backTip, b, a);
  }

  return finalizeGeometry(pos, uv, idx);
}

/**
 * Sculpted flat heraldic shield / escutcheon extruded along Z with chamfered point.
 */
function createEscutcheonGeo(
  halfW: number,
  height: number,
  depth: number,
): THREE.BufferGeometry {
  const halfH = height * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-halfW, halfH);
  shape.lineTo(halfW, halfH);
  shape.lineTo(halfW, -halfH * 0.12);
  shape.quadraticCurveTo(halfW * 0.85, -halfH * 0.72, 0, -halfH);
  shape.quadraticCurveTo(-halfW * 0.85, -halfH * 0.72, -halfW, -halfH * 0.12);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.35,
    bevelSize: halfW * 0.09,
    bevelSegments: 2,
    curveSegments: 6,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Graceful swallowtail Hanseatic pennant extending along +X with a gentle wave along Z.
 */
function createSwallowtailPennantGeo(
  length: number,
  height: number,
  notchDepth: number,
  segments = 8,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const x = u * length;
    const halfH = height * 0.5 * (1 - u * 0.34);
    const waveZ = Math.sin(u * Math.PI * 1.65) * 0.045 * u;
    const midX = i === segments ? x - notchDepth : x;
    const midZ = Math.sin(Math.max(0, u - 0.12) * Math.PI * 1.65) * 0.036 * u;

    // 3 vertices per column: top, center (indented at tip for swallowtail), bottom
    pos.push(x, halfH, waveZ);
    uv.push(u, 1);

    pos.push(midX, 0, midZ);
    uv.push(midX / length, 0.5);

    pos.push(x, -halfH, waveZ);
    uv.push(u, 0);
  }

  for (let i = 0; i < segments; i++) {
    const c0 = i * 3;
    const c1 = (i + 1) * 3;
    // Top half (c0+0, c0+1, c1+1, c1+0)
    idx.push(c0, c0 + 1, c1 + 1, c0, c1 + 1, c1);
    // Bottom half (c0+1, c0+2, c1+2, c1+1)
    idx.push(c0 + 1, c0 + 2, c1 + 2, c0 + 1, c1 + 2, c1 + 1);
  }

  return finalizeGeometry(pos, uv, idx);
}

/**
 * Gently draped hanging silk streamer ribbon (vertical along -Y, forked bottom tip).
 */
function createHangingStreamerGeo(
  length: number,
  width: number,
  curveX: number,
  segments = 6,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const v = i / segments;
    const y = -v * length;
    const xOff = Math.sin(v * Math.PI * 1.2) * curveX * v;
    const zOff = Math.sin(v * Math.PI * 1.8) * 0.028 * v;
    const hw = width * 0.5 * (1 - v * 0.25);

    pos.push(xOff - hw, y, zOff);
    uv.push(0, 1 - v);

    pos.push(xOff, i === segments ? y + length * 0.12 : y, zOff + 0.008);
    uv.push(0.5, 1 - v);

    pos.push(xOff + hw, y, zOff);
    uv.push(1, 1 - v);
  }

  for (let i = 0; i < segments; i++) {
    const r0 = i * 3;
    const r1 = (i + 1) * 3;
    idx.push(r0, r1, r1 + 1, r0, r1 + 1, r0 + 1);
    idx.push(r0 + 1, r1 + 1, r1 + 2, r0 + 1, r1 + 2, r0 + 2);
  }

  return finalizeGeometry(pos, uv, idx);
}

/**
 * Solid 3D sculpted botanical leaf (front & back facets) so it shades richly from 360°
 * even when using FrontSide foliage materials from PaintedMaterialBank.
 */
function createSculptedLeafGeo(length: number, width: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const pos = [
    0, 0, 0, // 0 stem
    -hw, length * 0.42, 0, // 1 left shoulder
    0, length * 0.46, 0.024, // 2 front mid vein
    hw, length * 0.42, 0, // 3 right shoulder
    -hw * 0.62, length * 0.78, 0, // 4 left upper
    hw * 0.62, length * 0.78, 0, // 5 right upper
    0, length, 0, // 6 tip
    0, length * 0.46, -0.024, // 7 back mid vein
  ];
  const uv = [
    0.5, 0,
    0, 0.42,
    0.5, 0.46,
    1, 0.42,
    0.18, 0.78,
    0.82, 0.78,
    0.5, 1,
    0.5, 0.46,
  ];
  const idx = [
    // Front (+Z) facets
    0, 2, 1,
    0, 3, 2,
    1, 2, 4,
    2, 3, 5,
    4, 2, 6,
    2, 5, 6,
    // Back (-Z) facets
    0, 1, 7,
    0, 7, 3,
    1, 4, 7,
    7, 5, 3,
    4, 6, 7,
    7, 6, 5,
  ];
  return finalizeGeometry(pos, uv, idx);
}

/**
 * Builds the 5 distinct, sculpted Hanseatic city-ambition honor motifs using only
 * shared materials from `PaintedMaterialBank`. Each motif sits centered around Y=0
 * (spanning roughly Y in [-0.45, +0.58], radius ~0.48) so it reads clearly at normal zoom.
 */
export function buildAllHonorMotifs(
  mats: PaintedMaterialBank,
): Record<HonorMotifKind, HonorMotifSpec> {
  return {
    garden: buildGardenMotif(mats),
    trade: buildTradeMotif(mats),
    craft: buildCraftMotif(mats),
    study: buildStudyMotif(mats),
    island: buildIslandMotif(mats),
  };
}

/**
 * 1. GARDEN — "Blütenkranz-Standarte":
 * Woven golden-and-verdant linden wreath topped with a 5-petal crimson rose & glowing stamen,
 * with twin swaying cream silk streamers suspended from the gilded base knot.
 */
function buildGardenMotif(mats: PaintedMaterialBank): HonorMotifSpec {
  const body = new StaticMeshBuilder();
  const radius = 0.34;

  // Inner gilded hoop and base knot clasp
  body.add(new THREE.TorusGeometry(radius, 0.028, 7, 22), mats.gold, {
    pos: [0, 0.08, 0],
    castShadow: false,
    receiveShadow: false,
  });
  body.add(new THREE.OctahedronGeometry(0.072, 1), mats.gold, {
    pos: [0, 0.08 - radius, 0],
    scale: [1.3, 0.85, 0.85],
    castShadow: false,
    receiveShadow: false,
  });

  // Twin overlapping arcs of sculpted linden leaves framing the wreath
  const leafCount = 12;
  for (let i = 0; i < leafCount; i++) {
    const side = i < leafCount / 2 ? -1 : 1;
    const step = i % (leafCount / 2);
    const t = (step + 0.5) / (leafCount / 2);
    const angle = -Math.PI * 0.44 + t * Math.PI * 0.86;
    const lx = side * Math.cos(angle) * (radius + 0.02);
    const ly = 0.08 + Math.sin(angle) * (radius + 0.02);
    body.add(createSculptedLeafGeo(0.22, 0.13), mats.foliageOakSun, {
      pos: [lx, ly, (step % 2 === 0 ? 1 : -1) * 0.022],
      rot: [0.18, side * 0.25, side * (angle - Math.PI * 0.32)],
      castShadow: false,
      receiveShadow: false,
    });
  }

  // Sculpted 5-petal crowning rose at apex + burnished golden stamen
  const roseY = 0.08 + radius + 0.05;
  for (let p = 0; p < 5; p++) {
    const a = (p / 5) * Math.PI * 2;
    body.add(new THREE.SphereGeometry(0.085, 7, 5), mats.pennantRed, {
      pos: [Math.cos(a) * 0.082, roseY + Math.sin(a) * 0.082, 0.015],
      scale: [1.05, 0.88, 0.62],
      castShadow: false,
      receiveShadow: false,
    });
  }
  body.add(new THREE.OctahedronGeometry(0.068, 1), mats.gold, {
    pos: [0, roseY, 0.032],
    castShadow: false,
    receiveShadow: false,
  });

  // Animated twin cream silk streamers suspended below the base knot
  const anim = new StaticMeshBuilder();
  anim.add(createHangingStreamerGeo(0.46, 0.095, -0.065), mats.pennantCream, {
    pos: [-0.07, 0, 0.01],
    rot: [0, 0.12, -0.1],
    castShadow: false,
    receiveShadow: false,
  });
  anim.add(createHangingStreamerGeo(0.42, 0.095, 0.065), mats.pennantCream, {
    pos: [0.07, 0, -0.01],
    rot: [0, -0.12, 0.1],
    castShadow: false,
    receiveShadow: false,
  });

  const animParts: HonorAnimatedPart[] = bakeBuilderParts(anim, "honor-garden-anim").map((p) => ({
    ...p,
    mode: "sway_ribbons" as const,
    pivotY: 0.08 - radius,
  }));

  return {
    kind: "garden",
    bodyParts: bakeBuilderParts(body, "honor-garden-body"),
    animParts,
  };
}

/**
 * 2. TRADE — "Hanse-Kompass & Segelbanner":
 * Verdigris maritime meridian ring & gilded anchor-finial mast flying a fluttering
 * swallowtail Hanseatic blue burgee, with a slowly turning 8-point brass compass rose.
 */
function buildTradeMotif(mats: PaintedMaterialBank): HonorMotifSpec {
  const body = new StaticMeshBuilder();

  // Outer verdigris meridian ring + cardinal studs
  body.add(new THREE.TorusGeometry(0.37, 0.032, 8, 24), mats.copperPatina, {
    pos: [0, 0.08, 0],
    castShadow: false,
    receiveShadow: false,
  });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    body.add(new THREE.OctahedronGeometry(0.056, 0), mats.gold, {
      pos: [Math.cos(a) * 0.39, 0.08 + Math.sin(a) * 0.39, 0],
      castShadow: false,
      receiveShadow: false,
    });
  }

  // Stylized maritime finial shaft & anchor flukes below
  body.addCylinder(0.024, 0.03, 0.88, 8, mats.gold, {
    pos: [0, 0.06, 0],
    castShadow: false,
    receiveShadow: false,
  });
  body.add(new THREE.TorusGeometry(0.16, 0.026, 6, 12, Math.PI), mats.gold, {
    pos: [0, -0.24, 0],
    rot: [0, 0, Math.PI],
    castShadow: false,
    receiveShadow: false,
  });
  body.add(new THREE.ConeGeometry(0.055, 0.13, 6), mats.gold, {
    pos: [0, 0.56, 0],
    castShadow: false,
    receiveShadow: false,
  });

  // Crisp Hanseatic sea-blue swallowtail burgee streaming from the masthead
  body.add(createSwallowtailPennantGeo(0.58, 0.25, 0.14), mats.pennantBlue, {
    pos: [0.02, 0.38, 0],
    castShadow: false,
    receiveShadow: false,
  });

  // Animated inner 8-point gilded compass star
  const anim = new StaticMeshBuilder();
  anim.add(createFacetedStarGeo(4, 0.31, 0.095, 0.048), mats.gold, {
    castShadow: false,
    receiveShadow: false,
  });
  anim.add(createFacetedStarGeo(4, 0.22, 0.072, 0.038), mats.gold, {
    rot: [0, 0, Math.PI / 4],
    castShadow: false,
    receiveShadow: false,
  });
  anim.add(new THREE.OctahedronGeometry(0.072, 1), mats.gold, {
    castShadow: false,
    receiveShadow: false,
  });

  const animParts: HonorAnimatedPart[] = bakeBuilderParts(anim, "honor-trade-anim").map((p) => ({
    ...p,
    mode: "spin_compass" as const,
    pivotY: 0.08,
  }));

  return {
    kind: "trade",
    bodyParts: bakeBuilderParts(body, "honor-trade-body"),
    animParts,
  };
}

/**
 * 3. CRAFT — "Zunftwappen mit Zahnrad":
 * Chamfered ochre-and-gold Hanseatic guild escutcheon crowned with a stepped gable arch,
 * flanked by crimson guild tassels, centering a slowly turning copper artisan gear-wheel.
 */
function buildCraftMotif(mats: PaintedMaterialBank): HonorMotifSpec {
  const body = new StaticMeshBuilder();

  // Outer gilded escutcheon rim + recessed ochre heraldic field
  body.add(createEscutcheonGeo(0.35, 0.62, 0.06), mats.gold, {
    pos: [0, 0.04, 0],
    castShadow: false,
    receiveShadow: false,
  });
  body.add(createEscutcheonGeo(0.285, 0.51, 0.072), mats.pennantOchre, {
    pos: [0, 0.045, 0],
    castShadow: false,
    receiveShadow: false,
  });

  // Miniature Hanseatic stepped-gable crest atop the guild shield
  body.addBox(0.46, 0.07, 0.09, mats.gold, {
    pos: [0, 0.38, 0],
    castShadow: false,
    receiveShadow: false,
  });
  body.addBox(0.3, 0.075, 0.085, mats.gold, {
    pos: [0, 0.45, 0],
    castShadow: false,
    receiveShadow: false,
  });
  body.add(new THREE.ConeGeometry(0.07, 0.14, 4), mats.gold, {
    pos: [0, 0.55, 0],
    rot: [0, Math.PI / 4, 0],
    castShadow: false,
    receiveShadow: false,
  });

  // Twin crimson guild tassels hanging cleanly from the upper shield corners
  for (const side of [-1, 1] as const) {
    body.addCylinder(0.014, 0.014, 0.24, 6, mats.gold, {
      pos: [side * 0.37, 0.2, 0],
      castShadow: false,
      receiveShadow: false,
    });
    body.add(new THREE.ConeGeometry(0.055, 0.15, 7), mats.pennantRed, {
      pos: [side * 0.37, 0.03, 0],
      castShadow: false,
      receiveShadow: false,
    });
  }

  // Animated 8-tooth artisan guild wheel + warm forge-amber cabochon hub (proud of shield on both faces)
  const anim = new StaticMeshBuilder();
  for (const faceZ of [-0.072, 0.072] as const) {
    anim.add(new THREE.TorusGeometry(0.155, 0.028, 6, 16), mats.copperPatina, {
      pos: [0, 0, faceZ],
      castShadow: false,
      receiveShadow: false,
    });
    for (let t = 0; t < 8; t++) {
      const a = (t / 8) * Math.PI * 2;
      anim.addBox(0.055, 0.068, 0.036, mats.copperPatina, {
        pos: [Math.cos(a) * 0.195, Math.sin(a) * 0.195, faceZ],
        rot: [0, 0, a],
        castShadow: false,
        receiveShadow: false,
      });
    }
    anim.add(new THREE.OctahedronGeometry(0.068, 1), mats.copperPatina, {
      pos: [0, 0, faceZ + (faceZ > 0 ? 0.018 : -0.018)],
      castShadow: false,
      receiveShadow: false,
    });
  }

  const animParts: HonorAnimatedPart[] = bakeBuilderParts(anim, "honor-craft-anim").map((p) => ({
    ...p,
    mode: "spin_wheel" as const,
    pivotY: 0.06,
  }));

  return {
    kind: "craft",
    bodyParts: bakeBuilderParts(body, "honor-craft-body"),
    animParts,
  };
}

/**
 * 4. STUDY — "Himmels-Armillarsphäre":
 * Scholar's brass celestial armillary with a cobalt meridian band, copper-patina spire,
 * glowing 8-point guiding star core, and smoothly precessing tilted ecliptic rings.
 */
function buildStudyMotif(mats: PaintedMaterialBank): HonorMotifSpec {
  const body = new StaticMeshBuilder();

  // Turned copper-patina spindle, apex finial & celestial meridian band
  body.addCylinder(0.022, 0.036, 0.42, 8, mats.copperPatina, {
    pos: [0, -0.34, 0],
    castShadow: false,
    receiveShadow: false,
  });
  body.add(new THREE.TorusGeometry(0.38, 0.026, 7, 24), mats.pennantBlue, {
    pos: [0, 0.12, 0],
    rot: [0, 0, 0],
    castShadow: false,
    receiveShadow: false,
  });
  body.add(new THREE.TorusGeometry(0.38, 0.024, 7, 24), mats.copperPatina, {
    pos: [0, 0.12, 0],
    rot: [0, Math.PI / 2, 0],
    castShadow: false,
    receiveShadow: false,
  });
  // Apex finial star-point
  body.add(new THREE.ConeGeometry(0.048, 0.16, 6), mats.copperPatina, {
    pos: [0, 0.58, 0],
    castShadow: false,
    receiveShadow: false,
  });

  // Glowing 3D guiding star suspended inside the armillary
  body.add(createFacetedStarGeo(4, 0.18, 0.065, 0.055), mats.windowGlow, {
    pos: [0, 0.12, 0],
    castShadow: false,
    receiveShadow: false,
  });
  body.add(createFacetedStarGeo(4, 0.18, 0.065, 0.055), mats.windowGlow, {
    pos: [0, 0.12, 0],
    rot: [0, Math.PI / 2, 0],
    castShadow: false,
    receiveShadow: false,
  });

  // Animated tilted brass ecliptic rings + orbital moon beads
  const anim = new StaticMeshBuilder();
  anim.add(new THREE.TorusGeometry(0.3, 0.024, 7, 22), mats.gold, {
    rot: [Math.PI * 0.34, 0, 0.38],
    castShadow: false,
    receiveShadow: false,
  });
  anim.add(new THREE.TorusGeometry(0.24, 0.018, 6, 18), mats.gold, {
    rot: [-Math.PI * 0.3, 0.5, -0.4],
    castShadow: false,
    receiveShadow: false,
  });
  for (let i = 0; i < 2; i++) {
    const a = i * Math.PI;
    anim.add(new THREE.SphereGeometry(0.046, 7, 5), mats.gold, {
      pos: [Math.cos(a) * 0.3, Math.sin(a) * 0.14, Math.sin(a) * 0.25],
      castShadow: false,
      receiveShadow: false,
    });
  }

  const animParts: HonorAnimatedPart[] = bakeBuilderParts(anim, "honor-study-anim").map((p) => ({
    ...p,
    mode: "precess_ring" as const,
    pivotY: 0.12,
  }));

  return {
    kind: "study",
    bodyParts: bakeBuilderParts(body, "honor-study-body"),
    animParts,
  };
}

/**
 * 5. ISLAND — "Hafenkrone — Die Goldene Inselkrone":
 * Sovereign 5-arch gilded filigree crown inlaid with verdigris coastal jewels, crimson
 * velvet dome, luminous lantern orb & crowning star finial, circled by a drifting laurel halo.
 */
function buildIslandMotif(mats: PaintedMaterialBank): HonorMotifSpec {
  const body = new StaticMeshBuilder();

  // Sculpted lower diadem band (tapered filigree circlet)
  body.addCylinder(0.35, 0.29, 0.16, 16, mats.gold, {
    pos: [0, -0.06, 0],
    castShadow: false,
    receiveShadow: false,
  });
  body.add(new THREE.TorusGeometry(0.355, 0.028, 7, 20), mats.gold, {
    pos: [0, 0.02, 0],
    rot: [Math.PI / 2, 0, 0],
    castShadow: false,
    receiveShadow: false,
  });
  body.add(new THREE.TorusGeometry(0.295, 0.026, 7, 20), mats.gold, {
    pos: [0, -0.14, 0],
    rot: [Math.PI / 2, 0, 0],
    castShadow: false,
    receiveShadow: false,
  });

  // Crimson velvet inner crown cap
  body.add(new THREE.SphereGeometry(0.27, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), mats.pennantRed, {
    pos: [0, 0.0, 0],
    castShadow: false,
    receiveShadow: false,
  });

  // 5 arched golden filigree ribs + coastal verdigris gem cabochons around the band
  const arches = 5;
  for (let i = 0; i < arches; i++) {
    const a = (i / arches) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Jewel cabochon on the circlet
    body.add(new THREE.OctahedronGeometry(0.052, 0), mats.windowGlow, {
      pos: [ca * 0.345, -0.06, sa * 0.345],
      castShadow: false,
      receiveShadow: false,
    });
    // Crown point fleur-tip rising above the band
    body.add(new THREE.ConeGeometry(0.048, 0.14, 5), mats.gold, {
      pos: [ca * 0.33, 0.11, sa * 0.33],
      rot: [sa * 0.22, 0, -ca * 0.22],
      castShadow: false,
      receiveShadow: false,
    });
    // Filigree arch curving inward to the lantern orb
    body.add(new THREE.TorusGeometry(0.24, 0.022, 6, 12, Math.PI * 0.56), mats.gold, {
      pos: [ca * 0.11, 0.09, sa * 0.11],
      rot: [0, -a, -0.15],
      castShadow: false,
      receiveShadow: false,
    });
  }

  // Luminous sovereign lantern orb & crowning 3D maritime star finial
  body.add(new THREE.OctahedronGeometry(0.115, 1), mats.windowGlow, {
    pos: [0, 0.35, 0],
    castShadow: false,
    receiveShadow: false,
  });
  body.add(createFacetedStarGeo(4, 0.14, 0.048, 0.036), mats.gold, {
    pos: [0, 0.55, 0],
    castShadow: false,
    receiveShadow: false,
  });
  body.add(createFacetedStarGeo(4, 0.14, 0.048, 0.036), mats.gold, {
    pos: [0, 0.55, 0],
    rot: [0, Math.PI / 2, 0],
    castShadow: false,
    receiveShadow: false,
  });

  // Animated orbiting coastal-verdigris laurel halo beneath the crown
  const anim = new StaticMeshBuilder();
  anim.add(new THREE.TorusGeometry(0.49, 0.02, 6, 28), mats.copperPatina, {
    rot: [Math.PI / 2, 0, 0],
    castShadow: false,
    receiveShadow: false,
  });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    anim.add(new THREE.OctahedronGeometry(0.044, 0), mats.copperPatina, {
      pos: [Math.cos(a) * 0.49, 0, Math.sin(a) * 0.49],
      castShadow: false,
      receiveShadow: false,
    });
  }

  const animParts: HonorAnimatedPart[] = bakeBuilderParts(anim, "honor-island-anim").map((p) => ({
    ...p,
    mode: "orbit_halo" as const,
    pivotY: -0.16,
  }));

  return {
    kind: "island",
    bodyParts: bakeBuilderParts(body, "honor-island-body"),
    animParts,
  };
}

// ============================================================================
// Celebration Instanced Geometries & Soft Watercolor Halo Textures
// ============================================================================

/**
 * Gently cupped botanical blossom petal with subtle central fold.
 */
export function createCuppedPetalGeo(): THREE.BufferGeometry {
  const pos = [
    0, -0.09, 0.012, // 0 base
    -0.068, -0.01, 0.022, // 1 left low
    0, 0.0, -0.012, // 2 center cup
    0.068, -0.01, 0.022, // 3 right low
    -0.058, 0.075, 0.018, // 4 left upper
    0.058, 0.075, 0.018, // 5 right upper
    0, 0.115, 0.005, // 6 rounded apex
  ];
  const uv = [
    0.5, 0,
    0, 0.35,
    0.5, 0.45,
    1, 0.35,
    0.15, 0.8,
    0.85, 0.8,
    0.5, 1,
  ];
  const idx = [
    0, 2, 1,
    0, 3, 2,
    1, 2, 4,
    2, 3, 5,
    4, 2, 6,
    2, 5, 6,
  ];
  return finalizeGeometry(pos, uv, idx);
}

/**
 * Sinuous S-curved silk celebration ribbon with a swallowtail trailing notch.
 */
export function createCurvedRibbonGeo(): THREE.BufferGeometry {
  const segs = 6;
  const length = 0.42;
  const halfW = 0.052;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const y = (u - 0.5) * length;
    const xCurve = Math.sin(u * Math.PI * 2) * 0.042;
    const zCurve = Math.cos(u * Math.PI * 1.5) * 0.032;
    const taper = 1 - u * 0.22;
    const w = halfW * taper;
    const tipY = i === segs ? y - 0.05 : y;

    pos.push(xCurve - w, y, zCurve);
    uv.push(0, u);
    pos.push(xCurve, tipY, zCurve + 0.008);
    uv.push(0.5, u);
    pos.push(xCurve + w, y, zCurve);
    uv.push(1, u);
  }

  for (let i = 0; i < segs; i++) {
    const r0 = i * 3;
    const r1 = (i + 1) * 3;
    idx.push(r0, r0 + 1, r1 + 1, r0, r1 + 1, r1);
    idx.push(r0 + 1, r0 + 2, r1 + 2, r0 + 1, r1 + 2, r1 + 1);
  }

  return finalizeGeometry(pos, uv, idx);
}

/**
 * Rounded-diamond warm sky-lantern / floating luminous lantern silhouette.
 */
export function createSkyLanternGeo(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.001, -0.115),
    new THREE.Vector2(0.052, -0.095),
    new THREE.Vector2(0.088, -0.025),
    new THREE.Vector2(0.095, 0.045),
    new THREE.Vector2(0.068, 0.105),
    new THREE.Vector2(0.001, 0.125),
  ];
  const geo = new THREE.LatheGeometry(pts, 8);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sleek sculpted coastal gull torso, head, and fanned tail oriented forward along +Z.
 */
export function createGullBodyGeo(): THREE.BufferGeometry {
  const sb = new StaticMeshBuilder();
  const dummyMat = new THREE.MeshBasicMaterial();
  // Streamlined torso
  sb.add(new THREE.SphereGeometry(0.062, 8, 6), dummyMat, {
    scale: [0.78, 0.68, 2.35],
    castShadow: false,
    receiveShadow: false,
  });
  // Slight raised head & bill
  sb.add(new THREE.ConeGeometry(0.024, 0.095, 5), dummyMat, {
    pos: [0, 0.004, 0.165],
    rot: [Math.PI / 2, 0, 0],
    castShadow: false,
    receiveShadow: false,
  });
  // Fanned tail wedge
  sb.addBox(0.11, 0.014, 0.1, dummyMat, {
    pos: [0, 0.008, -0.155],
    rot: [-0.08, 0, 0],
    castShadow: false,
    receiveShadow: false,
  });

  const parts = bakeBuilderParts(sb, "gull-body");
  dummyMat.dispose();
  return parts[0]!.geometry;
}

/**
 * Two-segment swept coastal gull wing hinged at the shoulder (0, 0, 0) extending to side * +X.
 */
export function createGullWingGeo(side: -1 | 1): THREE.BufferGeometry {
  const s = side;
  // Inner arm sweeps slightly forward and upward; outer primary sweeps backward and down
  const pos = [
    // Shoulder root (0..2)
    0, 0.012, 0.042,
    0, -0.008, 0.0,
    0, 0.004, -0.046,
    // Mid-wing wrist bend (3..5)
    s * 0.155, 0.032, 0.048,
    s * 0.155, 0.012, 0.002,
    s * 0.155, 0.022, -0.036,
    // Swept tapered wingtip (6..7)
    s * 0.34, -0.01, -0.032,
    s * 0.32, -0.016, -0.068,
  ];
  const uv = [
    0, 1, 0, 0.5, 0, 0,
    0.5, 1, 0.5, 0.5, 0.5, 0,
    1, 0.7, 1, 0.1,
  ];
  const idx =
    s > 0
      ? [
          0, 3, 4, 0, 4, 1,
          1, 4, 5, 1, 5, 2,
          3, 6, 7, 3, 7, 5,
        ]
      : [
          0, 4, 3, 0, 1, 4,
          1, 5, 4, 1, 2, 5,
          3, 7, 6, 3, 5, 7,
        ];
  return finalizeGeometry(pos, uv, idx);
}

/**
 * Soft double-ring watercolor halo texture for peaceful celebration rings (zero hard edges).
 */
export function createCelebrationHaloTexture(): THREE.DataTexture {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = ((x + 0.5) * 2) / size - 1;
      const dy = ((y + 0.5) * 2) / size - 1;
      const r = Math.hypot(dx, dy);
      if (r >= 1) continue;

      // Smooth luminous ring near r=0.72 + delicate inner mist + smooth edge feather from 0.84..1.0
      const outerRing = Math.exp(-((r - 0.72) ** 2) / 0.018);
      const innerRing = Math.exp(-((r - 0.42) ** 2) / 0.025) * 0.44;
      const softCore = Math.max(0, 1 - r) ** 2.6 * 0.34;
      const edgeT = Math.max(0, Math.min(1, (1 - r) / 0.16));
      const edgeFade = edgeT * edgeT * (3 - 2 * edgeT);
      const alpha = Math.min(1, (outerRing + innerRing + softCore) * edgeFade);
      const i = (y * size + x) * 4;
      pixels[i] = 255;
      pixels[i + 1] = 255;
      pixels[i + 2] = 255;
      pixels[i + 3] = Math.round(alpha * 255);
    }
  }
  const tex = new THREE.DataTexture(pixels, size, size);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Soft feathered radiance glow texture for floating honor auras.
 */
export function createHonorGlowTexture(): THREE.DataTexture {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = ((x + 0.5) * 2) / size - 1;
      const dy = ((y + 0.5) * 2) / size - 1;
      const r = Math.hypot(dx, dy);
      if (r >= 1) continue;

      const core = Math.max(0, 1 - r) ** 2.1 * 0.88;
      const halo = Math.exp(-((r - 0.58) ** 2) / 0.032) * 0.55;
      const edgeT = Math.max(0, Math.min(1, (1 - r) / 0.2));
      const edgeFade = edgeT * edgeT * (3 - 2 * edgeT);
      const alpha = Math.min(1, (core + halo) * edgeFade);
      const i = (y * size + x) * 4;
      pixels[i] = 255;
      pixels[i + 1] = 255;
      pixels[i + 2] = 255;
      pixels[i + 3] = Math.round(alpha * 255);
    }
  }
  const tex = new THREE.DataTexture(pixels, size, size);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
