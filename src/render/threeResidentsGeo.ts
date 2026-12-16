import * as THREE from "three";
import type { CitizenTier } from "../engine/types.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

/** Body silhouette styles for distinguishable townsperson forms. */
export type TorsoStyle = 0 | 1 | 2 | 3; // 0=tunic, 1=dress, 2=coat, 3=cape
/** Hair styles worn under or without hats. */
export type HairStyle = 0 | 1 | 2; // 0=short crop, 1=braided bun, 2=shoulder waves
/** Headgear variants (null = bareheaded). */
export type HatStyle = 0 | 1 | 2 | 3 | null; // 0=straw sunhat, 1=hanseatic beret, 2=linen coif, 3=mariner cap
/** Carried errand bundles and evening lantern. */
export type PropKind = "none" | "basket" | "sack" | "satchel" | "lantern";

export const TORSO_STYLE_COUNT = 4;
export const HAIR_STYLE_COUNT = 3;
export const HAT_STYLE_COUNT = 4;

/** Joint anchors in resident local space (feet rest at y = 0, forward is +Z). */
export const RESIDENT_RIG = {
  hipY: 0.195,
  hipHalfWidth: 0.052,
  shoulderX: 0.124,
  shoulderY: 0.212, // relative to hipY
  neckY: 0.268, // relative to hipY
  neckZ: 0.004,
  collarY: 0.242, // relative to hipY
  handOffsetY: -0.194,
  handOffsetZ: 0.022,
} as const;

export interface ResidentAppearance {
  torsoStyle: TorsoStyle;
  hairStyle: HairStyle;
  hatStyle: HatStyle;
  heightScale: number;
  buildScale: number;
  skinColor: number;
  garmentColor: number;
  legColor: number;
  collarColor: number;
  hairColor: number;
  hatColor: number;
  propColor: number;
}

export interface ResidentGeometryBank {
  leg: THREE.BufferGeometry;
  torsos: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
  collar: THREE.BufferGeometry;
  sleeve: THREE.BufferGeometry;
  hand: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  hairs: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
  hats: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
  basket: THREE.BufferGeometry;
  sack: THREE.BufferGeometry;
  satchel: THREE.BufferGeometry;
  lantern: THREE.BufferGeometry;
  shadow: THREE.BufferGeometry;
}

export interface ResidentMaterialBank {
  /** Matte painterly fabric/leather material multiplied by vertex color and instance color. */
  cloth: THREE.MeshStandardMaterial;
  /** Warm skin material multiplied by subtle facial vertex shading and per-resident skin tone. */
  skin: THREE.MeshStandardMaterial;
  /** Slightly softer matte hair material. */
  hair: THREE.MeshStandardMaterial;
  /** Warm glowing glass for handheld dusk/night lanterns (borrowed from PaintedMaterialBank). */
  lanternGlow: THREE.MeshStandardMaterial;
  /** Soft contact shadow grounding residents on cobblestones and grass. */
  shadow: THREE.MeshBasicMaterial;
  /** Materials owned by this bank that must be disposed (excludes borrowed PaintedMaterialBank materials). */
  owned: THREE.Material[];
}

// Warm historic Hanseatic color palettes tuned to harmonize with Hafenkrone's painted terrain & roofs
const SKIN_PALETTE = [0xf2ccb0, 0xe7bc98, 0xd8a37c, 0xf6d8be, 0xc98e67, 0xdfb18c] as const;

const HAIR_PALETTE = [
  0x4b3322, // warm chestnut
  0x7a5432, // light brown
  0xc89b52, // flaxen blonde
  0x2b211c, // dark espresso
  0x8f4728, // auburn
  0xa9a297, // silver-grey elder
  0x5e4229, // hazel brown
] as const;

const GARMENT_BY_TIER: Record<CitizenTier, readonly number[]> = {
  1: [
    0x6e7f5a, // sage wool
    0x8c6747, // russet brown
    0x56718a, // coastal slate blue
    0xb58644, // warm ochre
    0x9b5346, // madder brick
    0x7d7262, // undyed homespun
    0x4e7a6d, // sea pine
  ],
  2: [
    0x3b658c, // hanseatic indigo
    0xab4338, // crimson madder
    0xc99238, // guild ochre
    0x487858, // meadow green
    0x6f5478, // mulberry wool
    0x407578, // harbor teal
    0x9c6b42, // spiced chestnut
  ],
  3: [
    0x27476e, // deep navy brocade
    0x8e2c34, // patrician burgundy
    0x2f5e4e, // emerald velvet
    0x5a3b64, // royal plum
    0xb8862d, // burnished gold
    0x374c5c, // charcoal blue
    0x994832, // venetian terracotta
  ],
};

const LEG_PALETTE = [0x4c3a2c, 0x3b383c, 0x5d4530, 0x364352, 0x564c40, 0x453528] as const;
const COLLAR_PALETTE = [0xf5ecda, 0xebe0c8, 0xe8d4a8, 0xdbe4ea, 0xebd3c5] as const;
const HAT_PALETTE = [0x6e4d30, 0x3e4d5e, 0x8b4236, 0x4f6348, 0xc9a968, 0x453a36, 0x624558] as const;
const COIF_PALETTE = [0xf6efe0, 0xefe5cf, 0xf2ead9] as const;
const STRAW_PALETTE = [0xd9b974, 0xcfa962, 0xe0c482] as const;
const PROP_PALETTE = [0xc89d60, 0x9c7146, 0xb88c52, 0xd8c8a8, 0x7c5c3e] as const;

function pick<T>(arr: readonly T[], hash: number): T {
  return arr[Math.abs(hash) % arr.length]!;
}

/** Deterministic appearance generator for a resident ID and home tier. */
export function generateResidentAppearance(residentSeed: number, tier: CitizenTier): ResidentAppearance {
  const h1 = Math.imul(residentSeed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  const h2 = Math.imul(h1 ^ 0xc2b2ae35, 0x27d4eb2f) >>> 0;
  const h3 = Math.imul(h2 ^ 0x165667b1, 0x9e3779b1) >>> 0;
  const h4 = Math.imul(h3 ^ 0x45d9f3b, 0x45d9f3b) >>> 0;

  // Silhouettes reflect tier & natural town diversity (tunics, dresses, burgher coats, capelets)
  const silRoll = (h1 % 100) / 100;
  let torsoStyle: TorsoStyle;
  if (tier === 1) {
    torsoStyle = silRoll < 0.42 ? 0 : silRoll < 0.80 ? 1 : silRoll < 0.92 ? 3 : 2;
  } else if (tier === 2) {
    torsoStyle = silRoll < 0.30 ? 0 : silRoll < 0.64 ? 1 : silRoll < 0.84 ? 2 : 3;
  } else {
    torsoStyle = silRoll < 0.18 ? 0 : silRoll < 0.50 ? 1 : silRoll < 0.82 ? 2 : 3;
  }

  // Hair style matched naturally to silhouette while staying diverse
  const hairRoll = (h2 % 100) / 100;
  let hairStyle: HairStyle;
  if (torsoStyle === 1) {
    hairStyle = hairRoll < 0.52 ? 1 : hairRoll < 0.90 ? 2 : 0;
  } else {
    hairStyle = hairRoll < 0.68 ? 0 : hairRoll < 0.88 ? 2 : 1;
  }

  // ~66% wear hats/coifs; ~34% go bareheaded so hair styles shine
  const hatRoll = ((h2 >>> 8) % 100) / 100;
  let hatStyle: HatStyle = null;
  if (hatRoll < 0.68) {
    const typeRoll = ((h2 >>> 16) % 100) / 100;
    if (torsoStyle === 1) {
      hatStyle = typeRoll < 0.46 ? 2 : typeRoll < 0.78 ? 0 : 1;
    } else if (tier === 3 || torsoStyle === 2) {
      hatStyle = typeRoll < 0.58 ? 1 : typeRoll < 0.82 ? 0 : 3;
    } else {
      hatStyle = typeRoll < 0.38 ? 3 : typeRoll < 0.72 ? 0 : 1;
    }
  }

  const heightNorm = ((h3 & 0xff) / 255) * 2 - 1; // [-1, 1]
  const buildNorm = (((h3 >>> 8) & 0xff) / 255) * 2 - 1;

  const heightScale = 0.91 + (heightNorm * 0.5 + 0.5) * 0.17; // 0.91..1.08
  const buildScale = 0.93 + (buildNorm * 0.5 + 0.5) * 0.15; // 0.93..1.08

  const hatColor =
    hatStyle === 2
      ? pick(COIF_PALETTE, h4)
      : hatStyle === 0
        ? pick(STRAW_PALETTE, h4)
        : pick(HAT_PALETTE, h4);

  return {
    torsoStyle,
    hairStyle,
    hatStyle,
    heightScale,
    buildScale,
    skinColor: pick(SKIN_PALETTE, h1 >>> 12),
    garmentColor: pick(GARMENT_BY_TIER[tier], h1 >>> 4),
    legColor: pick(LEG_PALETTE, h2 >>> 4),
    collarColor: pick(COLLAR_PALETTE, h3 >>> 16),
    hairColor: pick(HAIR_PALETTE, h4 >>> 8),
    hatColor,
    propColor: pick(PROP_PALETTE, h4 >>> 16),
  };
}

interface SubPartSpec {
  geo: THREE.BufferGeometry;
  matrix?: THREE.Matrix4;
  color?: number;
  /** Keep linen, leather and metal independent of the wearer's dye. */
  undyed?: boolean;
  /** Optional vertical gradient: multiplies vertex color from bottomMul (minY) to topMul (maxY). */
  shade?: (x: number, y: number, z: number, out: THREE.Color) => void;
}

/**
 * Merges sculpted sub-parts into one clean indexed BufferGeometry with guaranteed
 * finite positions, normals, UVs, and RGB vertex colors. Disposes temporary inputs.
 */
function mergeColoredParts(parts: readonly SubPartSpec[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const undyed: number[] = [];
  const indices: number[] = [];

  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const c = new THREE.Color();
  const normalMat = new THREE.Matrix3();

  for (const part of parts) {
    const geo = part.geo;
    if (!geo.attributes.normal) {
      geo.computeVertexNormals();
    }
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const normAttr = geo.attributes.normal as THREE.BufferAttribute;
    const uvAttr = geo.attributes.uv as THREE.BufferAttribute | undefined;
    const baseVertex = positions.length / 3;
    const baseColor = part.color ?? 0xffffff;

    if (part.matrix) {
      normalMat.getNormalMatrix(part.matrix);
    }

    for (let i = 0; i < posAttr.count; i++) {
      v.fromBufferAttribute(posAttr, i);
      n.fromBufferAttribute(normAttr, i);
      if (part.matrix) {
        v.applyMatrix4(part.matrix);
        n.applyMatrix3(normalMat).normalize();
      }
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y) || !Number.isFinite(n.z) || n.lengthSq() < 1e-6) {
        n.set(0, 1, 0);
      }

      positions.push(v.x, v.y, v.z);
      normals.push(n.x, n.y, n.z);
      if (uvAttr) {
        uvs.push(uvAttr.getX(i), uvAttr.getY(i));
      } else {
        uvs.push(0.5, 0.5);
      }

      c.setHex(baseColor);
      if (part.shade) {
        part.shade(v.x, v.y, v.z, c);
      }
      colors.push(c.r, c.g, c.b);
      undyed.push(part.undyed ? 1 : 0);
    }

    const idx = geo.index;
    if (idx) {
      for (let i = 0; i < idx.count; i++) {
        indices.push(baseVertex + idx.getX(i));
      }
    } else {
      for (let i = 0; i < posAttr.count; i++) {
        indices.push(baseVertex + i);
      }
    }

    geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  merged.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  merged.setAttribute("undyed", new THREE.Uint8BufferAttribute(undyed, 1));
  merged.setIndex(indices);
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}

function matTRS(
  tx: number,
  ty: number,
  tz: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  m.compose(new THREE.Vector3(tx, ty, tz), q, new THREE.Vector3(sx, sy, sz));
  return m;
}

function buildLegGeometry(): THREE.BufferGeometry {
  // Hip-pivoted trouser + cuffed leather boot reaching down to sole at y = -0.195
  const shaft = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.004, -0.195),
      new THREE.Vector2(0.036, -0.192),
      new THREE.Vector2(0.034, -0.112),
      new THREE.Vector2(0.041, -0.104), // boot cuff ridge
      new THREE.Vector2(0.035, -0.095),
      new THREE.Vector2(0.041, -0.015),
      new THREE.Vector2(0.034, 0.004),
      new THREE.Vector2(0.004, 0.008),
    ],
    7,
  );
  const foot = new THREE.CylinderGeometry(.026, .034, .035, 8);
  return mergeColoredParts([
    {
      geo: shaft,
      color: 0xffffff,
      shade: (_x, y, _z, out) => {
        if (y < -0.102) {
          // Dark leather boot below the cuff
          out.multiplyScalar(0.56);
        } else {
          const t = (y + 0.1) / 0.11;
          out.multiplyScalar(0.84 + t * 0.16);
        }
      },
    },
    {
      geo: foot,
      matrix: matTRS(0, -.177, .022, 0, 0, 0, 1, 1, 1.53),
      color: 0x44291d, undyed: true,
    },
  ]);
}

function brass(x: number, y: number, z: number, radius = .008): SubPartSpec {
  return {geo: new THREE.OctahedronGeometry(radius), matrix: matTRS(x, y, z), color: 0xffc15e, undyed: true};
}

function buildTunicTorsoGeometry(): THREE.BufferGeometry {
  // Flared belted craftsman/villager tunic (relative to hipY)
  const pts = [
    new THREE.Vector2(0.008, -0.058),
    new THREE.Vector2(0.126, -0.052),
    new THREE.Vector2(0.114, 0.012),
    new THREE.Vector2(0.095, 0.056),
    new THREE.Vector2(0.118, 0.172),
    new THREE.Vector2(0.106, 0.228),
    new THREE.Vector2(0.074, 0.252),
    new THREE.Vector2(0.008, 0.254),
  ];
  const body = new THREE.LatheGeometry(pts, 9);
  const belt = new THREE.CylinderGeometry(0.103, 0.106, 0.034, 9);
  const pouch = new THREE.BoxGeometry(0.044, 0.052, 0.034);
  return mergeColoredParts([
    {
      geo: body,
      matrix: matTRS(0, 0, 0, 0, 0, 0, 1.06, 1, 0.8),
      color: 0xffffff,
      shade: (_x, y, z, out) => {
        const lift = 0.84 + Math.max(0, (y + 0.06) / 0.32) * 0.2;
        const front = z > 0.02 ? 1.04 : 0.96;
        out.multiplyScalar(lift * front);
      },
    },
    {
      geo: belt,
      matrix: matTRS(0, 0.058, 0, 0, 0, 0, 1.07, 1, 0.82),
      color: 0x533321, undyed: true,
    },
    {
      geo: pouch,
      matrix: matTRS(0.094, 0.036, 0.04, 0, 0.3, 0.1),
      color: 0x986039, undyed: true,
    },
    {geo: new THREE.BoxGeometry(.033, .025, .009), matrix: matTRS(0, .058, .086), color: 0xe9a844, undyed: true},
    {geo: new THREE.BoxGeometry(.017, .012, .006), matrix: matTRS(0, .058, .091), color: 0x54382a, undyed: true},
    brass(0, .134, .089),
    brass(0, .172, .095),
    brass(.099, .039, .057),
    {geo: new THREE.BoxGeometry(.046, .021, .036),
      matrix: matTRS(.094, .055, .04, 0, .3, .1), color: 0x653824, undyed: true},
    ...[-1, 1].map(side => ({
      geo: new THREE.BoxGeometry(.013, .081, .009),
      matrix: matTRS(side * .026, .206, .089, -.12, side * .28, -side * .57),
      color: 0xffdfa0, undyed: true,
    })),
  ]);
}

function buildDressTorsoGeometry(): THREE.BufferGeometry {
  // Graceful ankle-length gathered skirt + fitted bodice + light linen apron front
  const pts = [
    new THREE.Vector2(0.008, -0.172),
    new THREE.Vector2(0.156, -0.168),
    new THREE.Vector2(0.138, -0.075),
    new THREE.Vector2(0.11, 0.005),
    new THREE.Vector2(0.084, 0.068),
    new THREE.Vector2(0.104, 0.168),
    new THREE.Vector2(0.094, 0.224),
    new THREE.Vector2(0.068, 0.246),
    new THREE.Vector2(0.008, 0.248),
  ];
  const dress = new THREE.LatheGeometry(pts, 12);
  const sash = new THREE.CylinderGeometry(0.09, 0.094, 0.028, 9);
  // Follow the skirt in an open arc. Each pleat is part of the apron.
  const apron = new THREE.LatheGeometry([
    new THREE.Vector2(.16, -.133), new THREE.Vector2(.158, -.122),
    new THREE.Vector2(.157, -.115), new THREE.Vector2(.155, -.105),
    new THREE.Vector2(.149, -.075),
    new THREE.Vector2(.12, .005), new THREE.Vector2(.096, .065),
  ], 10, -.81, 1.62);
  const cloth = apron.getAttribute("position");
  for (let i = 0; i < cloth.count; i++) {
    if (Math.floor(i / apron.parameters.points.length) % 2) cloth.setZ(i, cloth.getZ(i) + .008);
  }
  apron.computeVertexNormals();
  return mergeColoredParts([
    {
      geo: dress,
      matrix: matTRS(0, 0, 0, 0, 0, 0, 1.04, 1, 0.88),
      color: 0xffffff,
      shade: (x, y, z, out) => {
        // Gentle pleated shading around the skirt & sunlit bodice
        const pleat = y < 0.05 ? 0.94 + Math.sin(Math.atan2(z, x) * 6) * 0.05 : 1.0;
        const grad = 0.82 + Math.max(0, (y + 0.17) / 0.42) * 0.22;
        out.multiplyScalar(pleat * grad);
      },
    },
    {
      geo: sash,
      matrix: matTRS(0, 0.068, 0, 0, 0, 0, 1.04, 1, 0.9),
      color: 0x763a26, undyed: true,
    },
    {geo: apron, matrix: matTRS(0, 0, .002, 0, 0, 0, 1.04, 1, .88), color: 0xffefd0, undyed: true,
      shade: (_x, y, _z, out) => {
        if (y > -.127 && y < -.11) out.setHex(0x9f4c38);
      }},
    {geo: new THREE.CylinderGeometry(.156, .158, .016, 12, 1, true), matrix: matTRS(0, -.151, 0, 0, 0, 0, 1.04, 1, .88), color: 0xe5a553, undyed: true},
    brass(0, .069, .089, .014),
    ...[-1, 1].map(side => ({
      geo: new THREE.BoxGeometry(.017, .15, .012),
      matrix: matTRS(side * .044, .154, .076, .105, side * .43, -side * .19),
      color: 0xffecd4, undyed: true,
    })),
  ]);
}

function buildCoatTorsoGeometry(): THREE.BufferGeometry {
  // Structured Hanseatic merchant / patrician long overcoat with broad shoulders
  const pts = [
    new THREE.Vector2(0.008, -0.118),
    new THREE.Vector2(0.14, -0.112),
    new THREE.Vector2(0.122, -0.01),
    new THREE.Vector2(0.108, 0.068),
    new THREE.Vector2(0.13, 0.195),
    new THREE.Vector2(0.118, 0.238),
    new THREE.Vector2(0.076, 0.256),
    new THREE.Vector2(0.008, 0.258),
  ];
  const coat = new THREE.LatheGeometry(pts, 9);
  const belt = new THREE.CylinderGeometry(0.114, 0.116, 0.03, 9);
  return mergeColoredParts([
    {
      geo: coat,
      matrix: matTRS(0, 0, 0, 0, 0, 0, 1.08, 1, 0.82),
      color: 0xffffff,
      shade: (_x, y, _z, out) => {
        const grad = 0.8 + Math.max(0, (y + 0.12) / 0.38) * 0.24;
        out.multiplyScalar(grad);
      },
    },
    {
      geo: belt,
      matrix: matTRS(0, 0.068, 0, 0, 0, 0, 1.09, 1, 0.84),
      color: 0x543423, undyed: true,
    },
    ...[-1, 1].flatMap(side => [
      {geo: new THREE.BoxGeometry(.031, .132, .014),
        matrix: matTRS(side * .043, .172, .096, .04, side * .3, -side * .45),
        color: 0xe3aa5b, undyed: true},
      brass(side * .021, .112, .098),
      brass(side * .019, .145, .103),
    ]),
    brass(0, .068, .098, .017),
  ]);
}

function buildCapeTorsoGeometry(): THREE.BufferGeometry {
  // Compact artisan/watchman jerkin with a draped shoulder mantle/capelet
  const jerkin = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.008, -0.055),
      new THREE.Vector2(0.118, -0.05),
      new THREE.Vector2(0.098, 0.055),
      new THREE.Vector2(0.114, 0.185),
      new THREE.Vector2(0.076, 0.248),
      new THREE.Vector2(0.008, 0.252),
    ],
    8,
  );
  const mantle = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.148, 0.088),
      new THREE.Vector2(0.138, 0.165),
      new THREE.Vector2(0.112, 0.228),
      new THREE.Vector2(0.076, 0.252),
    ],
    9,
  );
  const belt = new THREE.CylinderGeometry(0.104, 0.106, 0.032, 8);
  return mergeColoredParts([
    {
      geo: jerkin,
      matrix: matTRS(0, 0, 0, 0, 0, 0, 1.04, 1, 0.8),
      color: 0xd8d0c4,
    },
    {
      geo: mantle,
      matrix: matTRS(0, 0, -0.012, 0.06, 0, 0, 1.06, 1, 0.92),
      color: 0xffffff,
      shade: (x, y, z, out) => {
        const folds = Math.cos(4 * Math.atan2(x, z + .012));
        out.multiplyScalar(0.77 + folds * .16 + Math.max(0, (y - 0.08) / 0.18) * 0.24);
      },
    },
    {
      geo: belt,
      matrix: matTRS(0, 0.055, 0, 0, 0, 0, 1.06, 1, 0.82),
      color: 0x523e2e, undyed: true,
    },
    {geo: new THREE.CylinderGeometry(.147, .151, .018, 9, 1, true),
      matrix: matTRS(0, .099, -.012, .06, 0, 0, 1.06, 1, .92), color: 0xcf833c, undyed: true},
    brass(0, .175, .125, .016),
  ]);
}

function buildCollarGeometry(): THREE.BufferGeometry {
  const ring = new THREE.TorusGeometry(0.068, 0.021, 5, 8);
  const tab = new THREE.ConeGeometry(0.042, 0.062, 5);
  return mergeColoredParts([
    {
      geo: ring,
      matrix: matTRS(0, 0, 0, Math.PI / 2, 0, 0, 1.05, 0.9, 1),
      color: 0xffffff,
    },
    {
      geo: tab,
      matrix: matTRS(0, -0.025, 0.066, Math.PI - 0.28, 0, 0, 1, 1, 0.5),
      color: 0xf4efe4,
    },
  ]);
}

function buildSleeveGeometry(): THREE.BufferGeometry {
  // Shoulder-pivoted sleeve with gentle elbow curve and linen wrist cuff
  const upper = new THREE.LatheGeometry([
    new THREE.Vector2(.032, -.059), new THREE.Vector2(.043, -.025),
    new THREE.Vector2(.043, .024), new THREE.Vector2(.031, .049),
    new THREE.Vector2(0, .059),
  ], 7);
  const fore = new THREE.CylinderGeometry(0.031, 0.027, 0.092, 6, 1, true);
  const cuff = new THREE.CylinderGeometry(0.031, 0.029, 0.024, 6);
  return mergeColoredParts([
    {
      geo: upper,
      matrix: matTRS(0, -0.048, 0.003, -0.06, 0, 0),
      color: 0xffffff,
    },
    {
      geo: fore,
      matrix: matTRS(0, -0.136, 0.014, -0.16, 0, 0),
      color: 0xf4f4f4,
    },
    {
      geo: cuff,
      matrix: matTRS(0, -0.178, 0.02, -0.16, 0, 0),
      color: 0xffedcc, undyed: true,
    },
  ]);
}

function buildHandGeometry(): THREE.BufferGeometry {
  const palm = new THREE.SphereGeometry(0.028, 6, 5);
  return mergeColoredParts([
    {
      geo: palm,
      matrix: matTRS(0, RESIDENT_RIG.handOffsetY, RESIDENT_RIG.handOffsetZ, 0, 0, 0, 0.92, 1.08, 0.95),
      color: 0xffffff,
    },
    {geo: new THREE.IcosahedronGeometry(.012), matrix: matTRS(0, -.187, .046)},
  ]);
}

function buildHeadGeometry(): THREE.BufferGeometry {
  // A broad forehead, full cheeks and a tapered jaw. Keep a meridian on
  // the nose so the eyes sit at equal depths on either side of the face.
  const skull = new THREE.SphereGeometry(1, 12, 8);
  const position = skull.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    const jaw = 1 + Math.min(0, y + .34) * .32;
    position.setXYZ(i, position.getX(i) * .085 * jaw, .079 + y * .091, position.getZ(i) * .085);
  }
  skull.computeVertexNormals();
  const parts: SubPartSpec[] = [
    { geo: new THREE.CylinderGeometry(.034, .042, .044, 6), matrix: matTRS(0, .008, 0), color: 0xe7c7b2 },
    {
      geo: skull,
      shade: (x, y, z, out) => {
        if (y < .035) out.multiplyScalar(.84);
        if (z > .04 && Math.abs(x) > .025 && y > .035 && y < .08) {
          out.g *= .67;
          out.b *= .68;
        }
      },
    },
    { geo: new THREE.SphereGeometry(.016, 6, 4), matrix: matTRS(0, .066, .083, 0, 0, 0, .87, .94, 1.08), color: 0xffdaca },
  ];
  for (const side of [-1, 1]) {
    const yaw = side * .36;
    parts.push(
      { geo: new THREE.SphereGeometry(1, 5, 3), matrix: matTRS(side * .081, .065, .002, 0, 0, 0, .013, .021, .015), color: 0xffdfd1 },
      { geo: new THREE.SphereGeometry(1, 6, 4), matrix: matTRS(side * .032, .081, .077, 0, yaw, 0, .009, .013, .007), color: 0x321f20 },
      { geo: new THREE.OctahedronGeometry(.0036), matrix: matTRS(side * .033 - .002, .085, .083), color: 0xffffff },
      { geo: new THREE.BoxGeometry(.024, .006, .009), matrix: matTRS(side * .034, .104, .072, 0, yaw, -side * .14), color: 0x674233 },
      { geo: new THREE.BoxGeometry(.019, .0045, .006), matrix: matTRS(side * .008, .041, .076, 0, side * .11, side * .22), color: 0x944135 },
    );
  }
  return mergeColoredParts(parts);
}

// Lift the fringe above the brows and let the hairline fall to the nape.
// The same outline fits under all four hats without a full sphere over the eyes.
function hairCap(): SubPartSpec {
  const cap = new THREE.SphereGeometry(1, 12, 5, 0, Math.PI * 2, 0, Math.PI * .83);
  const p = cap.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const angle = Math.atan2(p.getX(i), p.getZ(i));
    const front = Math.max(0, Math.cos(angle));
    const arc = Math.acos(p.getY(i)) * (1 - .59 * front - .055 * Math.sin(angle) * front);
    const radius = p.getY(i) < -.8 ? .9 : 1;
    p.setXYZ(i, Math.sin(angle) * Math.sin(arc) * .094 * radius,
      .082 + Math.cos(arc) * .101 * radius, Math.cos(angle) * Math.sin(arc) * .097 * radius);
  }
  cap.computeVertexNormals();
  return { geo: cap, shade: (x, y, z, out) => out.multiplyScalar(.72 + y * 1.8 + .09 * Math.cos(9 * Math.atan2(z, x))) };
}

function buildHairCropGeometry(): THREE.BufferGeometry {
  return mergeColoredParts([
    hairCap(),
    {geo: new THREE.SphereGeometry(1, 7, 4), matrix: matTRS(-.025, .134, .057, 0, -.26, .32, .055, .024, .026)},
  ]);
}

function buildHairBunGeometry(): THREE.BufferGeometry {
  return mergeColoredParts([
    hairCap(),
    {geo: new THREE.SphereGeometry(1, 8, 5), matrix: matTRS(0, .078, -.098, 0, 0, 0, .055, .051, .043)},
    {geo: new THREE.TorusGeometry(.046, .006, 3, 8), matrix: matTRS(0, .078, -.116), color: 0xba9986},
  ]);
}

function buildHairWavesGeometry(): THREE.BufferGeometry {
  const parts: SubPartSpec[] = [
    hairCap(),
    {geo: new THREE.SphereGeometry(1, 8, 5), matrix: matTRS(0, .044, -.052, 0, 0, 0, .092, .081, .058), color: 0xe0d4c9},
  ];
  for (const side of [-1,1]) {
    parts.push({geo: new THREE.SphereGeometry(1, 6, 4),
      matrix: matTRS(.071 * side, .056, .013, .14, 0, .18 * side, .027, .072, .038)});
  }
  return mergeColoredParts(parts);
}

function buildStrawHatGeometry(): THREE.BufferGeometry {
  const brim = new THREE.CylinderGeometry(0.156, 0.168, 0.016, 10);
  const band = new THREE.CylinderGeometry(0.096, 0.1, 0.022, 9);
  const crown = new THREE.CylinderGeometry(0.072, 0.095, 0.062, 9);
  return mergeColoredParts([
    {
      geo: brim,
      matrix: matTRS(0, 0.142, -0.004, -0.1, 0, 0),
      color: 0xffffff,
    },
    {
      geo: band,
      matrix: matTRS(0, 0.156, -0.008, -0.1, 0, 0),
      color: 0x80362c, undyed: true,
    },
    {
      geo: crown,
      matrix: matTRS(0, 0.184, -0.012, -0.1, 0, 0),
      color: 0xf7f2e8,
    },
  ]);
}

function buildBeretHatGeometry(): THREE.BufferGeometry {
  // Plush tilted Hanseatic burgher beret
  const band = new THREE.CylinderGeometry(0.088, 0.094, 0.026, 9);
  const puff = new THREE.SphereGeometry(0.118, 9, 6);
  return mergeColoredParts([
    {
      geo: band,
      matrix: matTRS(0, 0.146, -0.004, -0.08, 0, 0.08),
      color: 0xe6e0d4,
    },
    // A gull feather tucked behind a brass pin.
    {geo: new THREE.OctahedronGeometry(1), matrix: matTRS(-.085, .202, .073, -.48, 0, .66, .021, .068, .009),
      color: 0xfff0d2, undyed: true},
    brass(-.053, .165, .098, .014),
    {
      geo: puff,
      matrix: matTRS(0.014, 0.172, -0.01, -0.08, 0, 0.16, 1.06, 0.44, 1.04),
      color: 0xffffff,
    },
  ]);
}

function buildCoifHatGeometry(): THREE.BufferGeometry {
  // Crisp historic linen coif / bonnet framing the crown & back of the head
  const hood = new THREE.SphereGeometry(0.102, 9, 6);
  const gable = new THREE.TorusGeometry(0.09, 0.019, 5, 9, Math.PI * 1.15);
  return mergeColoredParts([
    {
      geo: hood,
      matrix: matTRS(0, 0.108, -0.030, -0.2, 0, 0, 1.0, 0.92, 0.96),
      color: 0xffffff,
    },
    {
      geo: gable,
      matrix: matTRS(0, 0.096, 0.038, -0.06, 0, -Math.PI * 0.075),
      color: 0xfffcf5,
    },
  ]);
}

function buildMarinerCapGeometry(): THREE.BufferGeometry {
  // Snug folded-cuff fisherman / watchman knit cap
  const cuff = new THREE.TorusGeometry(0.084, 0.022, 5, 9);
  const dome = new THREE.SphereGeometry(0.094, 8, 6);
  return mergeColoredParts([
    {
      geo: cuff,
      matrix: matTRS(0, 0.138, -0.006, Math.PI / 2 - 0.14, 0, 0),
      color: 0xe5e5e5,
    },
    // Match the nine facets and starting angle of the cuff underneath.
    {geo: new THREE.CylinderGeometry(.107, .107, .011, 9, 1, true),
      matrix: matTRS(0, .139, -.006, -.14, Math.PI / 2), color: 0xdfa454, undyed: true},
    {
      geo: dome,
      matrix: matTRS(0, 0.168, -0.024, -0.28, 0, 0, 0.94, 0.82, 1.1),
      color: 0xffffff,
    },
  ]);
}

function buildBasketGeometry(): THREE.BufferGeometry {
  // Reed hoops and a linen cover over the shopping.
  const tub = new THREE.CylinderGeometry(0.072, 0.052, 0.094, 8, 5);
  const rim = new THREE.TorusGeometry(0.072, 0.01, 4, 8);
  const handle = new THREE.TorusGeometry(0.068, 0.008, 4, 8, Math.PI);
  return mergeColoredParts([
    {
      geo: tub,
      matrix: matTRS(0, -0.058, 0),
      color: 0xffffff,
      shade: (_, y, __, color) => color.multiplyScalar(Math.round((y + .011) / .0188) % 2 ? .59 : 1.31),
    },
    {
      geo: rim,
      matrix: matTRS(0, -0.012, 0, Math.PI / 2, 0, 0),
      color: 0xebd8b8,
    },
    {
      geo: handle,
      matrix: matTRS(0, -0.012, 0),
      color: 0xd8be94,
    },
    {
      geo: new THREE.SphereGeometry(.067, 8, 4),
      matrix: matTRS(0, -.01, 0, 0, 0, .1, 1, .41, 1),
      color: 0xffebc6, undyed: true,
    },
    {
      geo: new THREE.BoxGeometry(.061, .044, .009),
      matrix: matTRS(.005, -.025, .078, .06, .04, -.12),
      color: 0xb44234, undyed: true,
    },
  ]);
}

function buildSackGeometry(): THREE.BufferGeometry {
  // Cloth trade/flour/wool parcel tucked against shoulder/hip
  const pouch = new THREE.SphereGeometry(0.082, 7, 6);
  const knot = new THREE.ConeGeometry(0.034, 0.056, 6);
  const tie = new THREE.TorusGeometry(0.028, 0.008, 4, 7);
  return mergeColoredParts([
    {
      geo: pouch,
      matrix: matTRS(0, 0, 0, 0.15, 0, 0.1, 0.95, 1.28, 0.82),
      color: 0xffffff,
    },
    {
      geo: knot,
      matrix: matTRS(0, 0.102, 0.01, Math.PI + 0.15, 0, 0),
      color: 0xeee4d2,
    },
    {
      geo: tie,
      matrix: matTRS(0, 0.088, 0.008, Math.PI / 2 + 0.15, 0, 0),
      color: 0x7c5c3e,
    },
  ]);
}

function buildSatchelGeometry(): THREE.BufferGeometry {
  // Artisan wooden tool box / merchant folio satchel carried at side
  const body = new THREE.BoxGeometry(0.052, 0.118, 0.128);
  const flap = new THREE.BoxGeometry(0.058, 0.044, 0.132);
  const clasp = new THREE.BoxGeometry(0.064, 0.02, 0.024);
  return mergeColoredParts([
    {
      geo: body,
      matrix: matTRS(0, -0.058, 0),
      color: 0xffffff,
    },
    {
      geo: flap,
      matrix: matTRS(0, -0.016, 0),
      color: 0xe6dac6,
    },
    {
      geo: clasp,
      matrix: matTRS(0, -0.038, 0),
      color: 0xe2b44c, undyed: true,
    },
  ]);
}

function buildLanternGeometry(): THREE.BufferGeometry {
  // Warm faceted lantern prism suspended from the hand
  const glass = new THREE.CylinderGeometry(0.036, 0.03, 0.072, 6);
  const cap = new THREE.ConeGeometry(0.046, 0.03, 6);
  const base = new THREE.CylinderGeometry(0.036, 0.04, 0.014, 6);
  return mergeColoredParts([
    {
      geo: glass,
      matrix: matTRS(0, -0.056, 0),
      color: 0xffffff,
    },
    {
      geo: cap,
      matrix: matTRS(0, -0.008, 0),
      color: 0x4b4238,
    },
    {
      geo: base,
      matrix: matTRS(0, -0.096, 0),
      color: 0x4b4238,
    },
  ]);
}

function buildShadowDiscGeometry(): THREE.BufferGeometry {
  const disc = new THREE.CircleGeometry(0.165, 10);
  disc.rotateX(-Math.PI / 2);
  disc.translate(0, 0.01, 0);
  return disc;
}

export function createResidentGeometries(): ResidentGeometryBank {
  return {
    leg: buildLegGeometry(),
    torsos: [
      buildTunicTorsoGeometry(),
      buildDressTorsoGeometry(),
      buildCoatTorsoGeometry(),
      buildCapeTorsoGeometry(),
    ],
    collar: buildCollarGeometry(),
    sleeve: buildSleeveGeometry(),
    hand: buildHandGeometry(),
    head: buildHeadGeometry(),
    hairs: [buildHairCropGeometry(), buildHairBunGeometry(), buildHairWavesGeometry()],
    hats: [
      buildStrawHatGeometry(),
      buildBeretHatGeometry(),
      buildCoifHatGeometry(),
      buildMarinerCapGeometry(),
    ],
    basket: buildBasketGeometry(),
    sack: buildSackGeometry(),
    satchel: buildSatchelGeometry(),
    lantern: buildLanternGeometry(),
    shadow: buildShadowDiscGeometry(),
  };
}

export function disposeResidentGeometries(geos: ResidentGeometryBank): void {
  geos.leg.dispose();
  for (const g of geos.torsos) g.dispose();
  geos.collar.dispose();
  geos.sleeve.dispose();
  geos.hand.dispose();
  geos.head.dispose();
  for (const g of geos.hairs) g.dispose();
  for (const g of geos.hats) g.dispose();
  geos.basket.dispose();
  geos.sack.dispose();
  geos.satchel.dispose();
  geos.lantern.dispose();
  geos.shadow.dispose();
}

export function createResidentMaterials(mats: PaintedMaterialBank): ResidentMaterialBank {
  const cloth = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
  });
  // The trim shares the garment's geometry, shadow and instanced draw.
  cloth.onBeforeCompile = shader => {
    shader.vertexShader = "attribute float undyed;\n" + shader.vertexShader.replace(
      "#include <color_vertex>",
      `#include <color_vertex>
       vColor.rgb = mix(vColor.rgb, color.rgb, undyed);`,
    );
  };
  const skin = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: Math.max(0.75, mats.skinTone.roughness),
    metalness: 0,
  });
  const hair = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0,
  });
  const shadow = new THREE.MeshBasicMaterial({
    color: 0x1a222b,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });

  return {
    cloth,
    skin,
    hair,
    // Shared windowGlow material automatically brightens at dusk & night in sync with the town!
    lanternGlow: mats.windowGlow,
    shadow,
    owned: [cloth, skin, hair, shadow],
  };
}

export function disposeResidentMaterials(bank: ResidentMaterialBank): void {
  for (const mat of bank.owned) {
    mat.dispose();
  }
}
