import * as THREE from "#island-scene";
import type { PaintedMaterialBank } from "./threeTextures.ts";

export type VillagerRole =
  | "harbormaster"
  | "pioneer"
  | "settler"
  | "citizen"
  | "woodcutter"
  | "fisher"
  | "market_vendor"
  | "townsfolk"
  | "carpenter"
  | "carrier";

export type GarmentStyle = "tunic" | "vest" | "coat" | "apron" | "gown";
export type HatStyle = "brimmed" | "captain" | "watchcap" | "flatcap" | "coif" | "none";
export type HairStyle = "cropped" | "wavy" | "bun" | "braids";

export interface VillagerOptions {
  role?: VillagerRole;
  seed?: number;
  garmentStyle?: GarmentStyle;
  hatStyle?: HatStyle;
  hairStyle?: HairStyle;
  hairColor?: number;
  skinColor?: number;
  trouserColor?: number;
  bootColor?: number;
  accentColor?: number;
  hasBeard?: boolean;
  hasPouch?: boolean;
  rolledSleeves?: boolean;
  scale?: number;
}

export interface VillagerRig {
  group: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
}

export type IdleGesture =
  | "relax"
  | "inspect_cargo"
  | "survey_harbor"
  | "browse_stall"
  | "draw_water"
  | "tend_garden"
  | "chat";

export interface PatrolStop {
  x: number;
  z: number;
  /** Seconds spent dwelling at this stop before walking to the next stop. */
  dwellSec: number;
  /** Seconds spent walking from this stop to the next stop. */
  walkSec: number;
  /** Target yaw (radians, 0 = +Z) while dwelling at this stop. */
  faceYaw: number;
  gesture: IdleGesture;
}

/** Hip pivot height above ground (sole sits cleanly at local y = 0). */
export const VILLAGER_HIP_Y = 0.265;
const SHOULDER_LOCAL_Y = 0.194;
const NECK_LOCAL_Y = 0.238;

const SKIN_PALETTE = [0xf2cca4, 0xe8bc91, 0xf6d5b2, 0xdca97d, 0xebc29a] as const;
const HAIR_PALETTE = [0x4a311e, 0x2c2017, 0x7b4b28, 0xa87c43, 0x6b5c50, 0x5c361e] as const;
const TROUSER_PALETTE = [0x4b4036, 0x3b444f, 0x594838, 0x454f44, 0x563f38] as const;

function hashUnit(seed: number, salt: number): number {
  let n = Math.imul((seed | 0) + 17, 374761393) + Math.imul(salt + 31, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function pickPalette<T>(items: readonly T[], seed: number, salt: number): T {
  return items[Math.floor(hashUnit(seed, salt) * items.length) % items.length]!;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

/** Shortest signed angle delta from `a` to `b` in [-PI, PI]. */
export function shortestAngleDelta(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

function lerpAngle(a: number, b: number, t: number): number {
  return a + shortestAngleDelta(a, b) * clamp(t, 0, 1);
}

interface PartTransform {
  pos?: readonly [number, number, number];
  rot?: readonly [number, number, number];
  scale?: number | readonly [number, number, number];
  /** Vertical lighting shade multiplier range [bottom, top] for soft painted depth. */
  shade?: readonly [number, number];
  /** Optional subtle warm-cheek tint for sculpted heads. */
  rosyCheeks?: boolean;
}

/**
 * Merges multiple small sculpted primitives into one indexed vertex-colored BufferGeometry
 * so each articulated limb/body part is a single low-draw-call THREE.Mesh.
 */
class ColoredPartBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly colors: number[] = [];
  private readonly indices: number[] = [];
  private vertexCount = 0;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpNormMat = new THREE.Matrix3();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpLocal = new THREE.Vector3();
  private readonly tmpCol = new THREE.Color();
  private readonly cheekCol = new THREE.Color(0xd87a6b);

  public add(geo: THREE.BufferGeometry, hexColor: number, opts: PartTransform = {}): this {
    const posAttr = geo.getAttribute("position");
    if (!posAttr || posAttr.count === 0) {
      geo.dispose();
      return this;
    }
    if (!geo.getAttribute("normal")) {
      geo.computeVertexNormals();
    }
    const normAttr = geo.getAttribute("normal");
    const uvAttr = geo.getAttribute("uv");

    const p = opts.pos;
    const r = opts.rot;
    const sc = opts.scale;
    this.tmpPos.set(p ? p[0] : 0, p ? p[1] : 0, p ? p[2] : 0);
    this.tmpEuler.set(r ? r[0] : 0, r ? r[1] : 0, r ? r[2] : 0, "XYZ");
    this.tmpQuat.setFromEuler(this.tmpEuler);
    if (typeof sc === "number") {
      this.tmpScale.setScalar(sc);
    } else if (sc) {
      this.tmpScale.set(sc[0], sc[1], sc[2]);
    } else {
      this.tmpScale.set(1, 1, 1);
    }
    this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    this.tmpNormMat.getNormalMatrix(this.tmpMat);

    // Find local Y bounds for smooth vertical painterly shading
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < posAttr.count; i++) {
      const ly = posAttr.getY(i);
      if (ly < minY) minY = ly;
      if (ly > maxY) maxY = ly;
    }
    const spanY = Math.max(1e-4, maxY - minY);
    const shadeBot = opts.shade ? opts.shade[0] : 0.88;
    const shadeTop = opts.shade ? opts.shade[1] : 1.04;

    this.tmpCol.setHex(hexColor);
    const baseR = this.tmpCol.r;
    const baseG = this.tmpCol.g;
    const baseB = this.tmpCol.b;

    const flip = this.tmpMat.determinant() < 0;
    const baseVertex = this.vertexCount;

    for (let i = 0; i < posAttr.count; i++) {
      this.tmpLocal.fromBufferAttribute(posAttr, i);
      const tY = clamp((this.tmpLocal.y - minY) / spanY, 0, 1);
      const shade = shadeBot + (shadeTop - shadeBot) * tY;

      this.tmpVec.copy(this.tmpLocal).applyMatrix4(this.tmpMat);
      this.positions.push(this.tmpVec.x, this.tmpVec.y, this.tmpVec.z);

      if (normAttr) {
        this.tmpVec.fromBufferAttribute(normAttr, i).applyMatrix3(this.tmpNormMat);
        if (flip) this.tmpVec.negate();
        const len = this.tmpVec.length();
        if (len > 1e-6) {
          this.tmpVec.divideScalar(len);
        } else {
          this.tmpVec.set(0, 1, 0);
        }
        this.normals.push(this.tmpVec.x, this.tmpVec.y, this.tmpVec.z);
      } else {
        this.normals.push(0, 1, 0);
      }

      if (uvAttr) {
        this.uvs.push(uvAttr.getX(i), uvAttr.getY(i));
      } else {
        this.uvs.push(0, 0);
      }

      let cr = clamp(baseR * shade, 0, 1);
      let cg = clamp(baseG * shade, 0, 1);
      let cb = clamp(baseB * shade, 0, 1);

      if (opts.rosyCheeks && this.tmpLocal.z > 0.025) {
        const ax = Math.abs(this.tmpLocal.x);
        const dy = this.tmpLocal.y + 0.008;
        const cheekWeight =
          Math.exp(-((ax - 0.032) * (ax - 0.032)) / 0.00045) *
          Math.exp(-(dy * dy) / 0.00045) *
          0.26;
        cr = cr * (1 - cheekWeight) + this.cheekCol.r * cheekWeight;
        cg = cg * (1 - cheekWeight) + this.cheekCol.g * cheekWeight;
        cb = cb * (1 - cheekWeight) + this.cheekCol.b * cheekWeight;
      }

      this.colors.push(cr, cg, cb);
    }

    const indexAttr = geo.getIndex();
    if (indexAttr) {
      for (let i = 0; i + 2 < indexAttr.count; i += 3) {
        const a = baseVertex + indexAttr.getX(i);
        const b = baseVertex + indexAttr.getX(i + 1);
        const c = baseVertex + indexAttr.getX(i + 2);
        if (flip) {
          this.indices.push(a, c, b);
        } else {
          this.indices.push(a, b, c);
        }
      }
    } else {
      for (let i = 0; i + 2 < posAttr.count; i += 3) {
        const a = baseVertex + i;
        const b = baseVertex + i + 1;
        const c = baseVertex + i + 2;
        if (flip) {
          this.indices.push(a, c, b);
        } else {
          this.indices.push(a, b, c);
        }
      }
    }

    this.vertexCount += posAttr.count;
    geo.dispose();
    return this;
  }

  public build(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    geo.setIndex(this.indices);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  }
}

interface ResolvedProfile {
  garmentStyle: GarmentStyle;
  hatStyle: HatStyle;
  hairStyle: HairStyle;
  tunicColor: number;
  hatColor: number;
  hairColor: number;
  skinColor: number;
  trouserColor: number;
  bootColor: number;
  accentColor: number;
  shirtColor: number;
  beltColor: number;
  buckleColor: number;
  hasBeard: boolean;
  hasPouch: boolean;
  rolledSleeves: boolean;
  scale: number;
}

function resolveProfile(
  tunicColor: number,
  hatColor: number,
  options?: VillagerOptions,
): ResolvedProfile {
  const seed = options?.seed ?? ((tunicColor * 13 + hatColor * 7) & 0xffff);
  const role = options?.role ?? "townsfolk";
  const r0 = hashUnit(seed, 1);
  const r1 = hashUnit(seed, 2);
  const r2 = hashUnit(seed, 3);

  let garmentStyle: GarmentStyle = "tunic";
  let hatStyle: HatStyle = "brimmed";
  let hairStyle: HairStyle = "cropped";
  let hasBeard = false;
  let hasPouch = false;
  let rolledSleeves = false;
  let accentColor = 0xf2e8d2; // warm unbleached linen
  let bootColor = 0x3b2718;

  switch (role) {
    case "harbormaster":
      garmentStyle = "coat";
      hatStyle = "captain";
      hairStyle = "cropped";
      hasBeard = true;
      hasPouch = true;
      accentColor = 0xe2b64b; // brass/gold trim
      bootColor = 0x2b1d13;
      break;
    case "woodcutter":
      garmentStyle = "vest";
      hatStyle = r0 < 0.72 ? "brimmed" : "watchcap";
      hairStyle = "cropped";
      hasBeard = r1 < 0.75;
      hasPouch = true;
      rolledSleeves = true;
      accentColor = 0x6e4b2c;
      bootColor = 0x3a2515;
      break;
    case "fisher":
      garmentStyle = "apron";
      hatStyle = "watchcap";
      hairStyle = "cropped";
      hasBeard = r0 < 0.8;
      rolledSleeves = true;
      accentColor = 0xb88b4a; // oiled canvas apron
      bootColor = 0x2e231c;
      break;
    case "carpenter":
      garmentStyle = "apron";
      hatStyle = "flatcap";
      hairStyle = "cropped";
      hasBeard = r0 < 0.5;
      hasPouch = true;
      rolledSleeves = true;
      accentColor = 0xa98252; // leather carpentry apron
      bootColor = 0x3c2718;
      break;
    case "carrier":
      garmentStyle = "vest";
      hatStyle = "flatcap";
      hairStyle = "cropped";
      hasBeard = false;
      hasPouch = true;
      rolledSleeves = true;
      accentColor = 0x705136;
      bootColor = 0x392618;
      break;
    case "pioneer":
      garmentStyle = r0 < 0.45 ? "gown" : r0 < 0.78 ? "vest" : "tunic";
      hatStyle = garmentStyle === "gown" ? (r1 < 0.65 ? "coif" : "none") : r1 < 0.6 ? "brimmed" : "flatcap";
      hairStyle = garmentStyle === "gown" ? (r2 < 0.55 ? "bun" : "braids") : "cropped";
      hasBeard = garmentStyle !== "gown" && r2 < 0.35;
      rolledSleeves = garmentStyle === "vest";
      accentColor = garmentStyle === "gown" ? 0xf3ead6 : 0x7d5837;
      break;
    case "settler":
      garmentStyle = r0 < 0.45 ? "gown" : r0 < 0.75 ? "tunic" : "apron";
      hatStyle = garmentStyle === "gown" ? (r1 < 0.58 ? "coif" : "none") : r1 < 0.5 ? "brimmed" : "flatcap";
      hairStyle = garmentStyle === "gown" ? (r2 < 0.5 ? "bun" : "wavy") : "cropped";
      hasBeard = garmentStyle !== "gown" && r2 < 0.28;
      hasPouch = garmentStyle === "tunic";
      accentColor = garmentStyle === "apron" ? 0xede2c9 : 0xf4ecd8;
      break;
    case "citizen":
      garmentStyle = r0 < 0.48 ? "gown" : "coat";
      hatStyle = garmentStyle === "gown" ? (r1 < 0.5 ? "coif" : "none") : r1 < 0.65 ? "brimmed" : "captain";
      hairStyle = garmentStyle === "gown" ? (r2 < 0.55 ? "bun" : "wavy") : "cropped";
      hasBeard = garmentStyle === "coat" && r2 < 0.4;
      accentColor = 0xdfb44f; // patrician gold trim
      bootColor = 0x2c1e15;
      break;
    case "market_vendor":
      garmentStyle = r0 < 0.55 ? "gown" : "apron";
      hatStyle = garmentStyle === "gown" ? "coif" : "flatcap";
      hairStyle = garmentStyle === "gown" ? "bun" : "cropped";
      hasPouch = true;
      accentColor = 0xf5edda;
      break;
    default:
      garmentStyle = r0 < 0.45 ? "gown" : r0 < 0.75 ? "tunic" : "vest";
      hatStyle = garmentStyle === "gown" ? (r1 < 0.55 ? "coif" : "none") : r1 < 0.55 ? "brimmed" : "flatcap";
      hairStyle = garmentStyle === "gown" ? (r2 < 0.5 ? "bun" : "wavy") : "cropped";
      hasBeard = garmentStyle !== "gown" && r2 < 0.25;
      hasPouch = r1 > 0.6;
      accentColor = 0xf3ead6;
      break;
  }

  return {
    garmentStyle: options?.garmentStyle ?? garmentStyle,
    hatStyle: options?.hatStyle ?? hatStyle,
    hairStyle: options?.hairStyle ?? hairStyle,
    tunicColor,
    hatColor,
    hairColor: options?.hairColor ?? pickPalette(HAIR_PALETTE, seed, 5),
    skinColor: options?.skinColor ?? pickPalette(SKIN_PALETTE, seed, 7),
    trouserColor: options?.trouserColor ?? pickPalette(TROUSER_PALETTE, seed, 9),
    bootColor: options?.bootColor ?? bootColor,
    accentColor: options?.accentColor ?? accentColor,
    shirtColor: 0xf4ead4,
    beltColor: 0x3b2617,
    buckleColor: 0xd9ad46,
    hasBeard: options?.hasBeard ?? hasBeard,
    hasPouch: options?.hasPouch ?? hasPouch,
    rolledSleeves: options?.rolledSleeves ?? rolledSleeves,
    scale: options?.scale ?? (0.96 + hashUnit(seed, 11) * 0.08),
  };
}

function buildLegGeometry(profile: ResolvedProfile): THREE.BufferGeometry {
  const b = new ColoredPartBuilder();

  // Hip-pivoted thigh / hose (y = 0 at hip down to -0.140)
  const thighPts = [
    new THREE.Vector2(0.036, 0.01),
    new THREE.Vector2(0.037, -0.055),
    new THREE.Vector2(0.03, -0.14),
  ];
  b.add(new THREE.LatheGeometry(thighPts, 6), profile.trouserColor, {
    scale: [0.95, 1, 1.02],
    shade: [0.85, 1.0],
  });

  // Boot cuff fold & calf shaft (y = -0.132 down to -0.238)
  const bootShaftPts = [
    new THREE.Vector2(0.033, -0.132),
    new THREE.Vector2(0.031, -0.152),
    new THREE.Vector2(0.025, -0.238),
  ];
  b.add(new THREE.LatheGeometry(bootShaftPts, 6), profile.bootColor, {
    shade: [0.86, 1.06],
  });

  // Sculpted forward-pointing leather shoe/boot (sole rests strictly at y = -VILLAGER_HIP_Y = -0.265)
  b.add(new THREE.BoxGeometry(0.046, 0.028, 0.084), profile.bootColor, {
    pos: [0, -VILLAGER_HIP_Y + 0.017, 0.014],
    shade: [0.78, 1.04],
  });
  b.add(new THREE.BoxGeometry(0.048, 0.007, 0.088), 0x221710, {
    pos: [0, -VILLAGER_HIP_Y + 0.0035, 0.014],
    shade: [0.88, 0.96],
  });

  return b.build();
}

function buildTorsoGeometry(profile: ResolvedProfile): THREE.BufferGeometry {
  const b = new ColoredPartBuilder();

  if (profile.garmentStyle === "gown") {
    // Gathered flared midi skirt (y_local -0.145 to +0.045 -> world y 0.12 to 0.31)
    const skirtPts = [
      new THREE.Vector2(0.01, -0.146),
      new THREE.Vector2(0.118, -0.144),
      new THREE.Vector2(0.098, -0.052),
      new THREE.Vector2(0.072, 0.046),
    ];
    b.add(new THREE.LatheGeometry(skirtPts, 7), profile.tunicColor, {
      scale: [1.06, 1, 0.86],
      shade: [0.82, 1.02],
    });

    // Fitted bodice (waist +0.042 to shoulders +0.212)
    const bodicePts = [
      new THREE.Vector2(0.07, 0.042),
      new THREE.Vector2(0.088, 0.148),
      new THREE.Vector2(0.094, 0.186),
      new THREE.Vector2(0.06, 0.214),
      new THREE.Vector2(0.01, 0.214),
    ];
    b.add(new THREE.LatheGeometry(bodicePts, 7), profile.tunicColor, {
      scale: [1.04, 1, 0.72],
      shade: [0.88, 1.06],
    });

    // Crisp cream linen front apron over skirt
    b.add(new THREE.CylinderGeometry(0.066, 0.096, 0.175, 5, 1, true, -0.78, 1.56), profile.accentColor, {
      pos: [0, -0.046, 0.012],
      scale: [1.04, 1, 0.92],
      shade: [0.88, 1.04],
    });

    // Draped warm cream shoulder shawl / kerchief (fichu)
    b.add(new THREE.CylinderGeometry(0.056, 0.104, 0.06, 7, 1, true), profile.shirtColor, {
      pos: [0, 0.186, 0.002],
      scale: [1.05, 1, 0.78],
      shade: [0.92, 1.06],
    });
    // Front crossed shawl tip
    b.add(new THREE.ConeGeometry(0.044, 0.074, 4), profile.shirtColor, {
      pos: [0, 0.138, 0.064],
      rot: [Math.PI, 0, 0],
      scale: [1.05, 1, 0.35],
      shade: [0.92, 1.04],
    });
  } else {
    // Tunic / vest / coat / apron base torso silhouette
    const isCoat = profile.garmentStyle === "coat";
    const hemY = isCoat ? -0.1 : -0.064;
    const hemR = isCoat ? 0.106 : 0.096;
    const torsoBaseColor = profile.garmentStyle === "vest" ? profile.shirtColor : profile.tunicColor;

    const tunicPts = [
      new THREE.Vector2(0.01, hemY - 0.002),
      new THREE.Vector2(hemR, hemY),
      new THREE.Vector2(0.077, 0.044),
      new THREE.Vector2(0.098, 0.16),
      new THREE.Vector2(0.102, 0.194),
      new THREE.Vector2(0.064, 0.216),
      new THREE.Vector2(0.01, 0.218),
    ];
    b.add(new THREE.LatheGeometry(tunicPts, 7), torsoBaseColor, {
      scale: [1.06, 1, 0.72],
      shade: [0.84, 1.06],
    });

    if (profile.garmentStyle === "vest") {
      // Open dyed wool/leather jerkin sides + back leaving linen shirt stripe down front
      const vestPts = [
        new THREE.Vector2(0.096, -0.056),
        new THREE.Vector2(0.083, 0.044),
        new THREE.Vector2(0.104, 0.192),
        new THREE.Vector2(0.07, 0.214),
      ];
      b.add(new THREE.LatheGeometry(vestPts, 6, 0.38, Math.PI * 2 - 0.76), profile.tunicColor, {
        scale: [1.07, 1, 0.75],
        shade: [0.86, 1.06],
      });
      b.add(new THREE.BoxGeometry(0.042, 0.15, 0.018), profile.shirtColor, {
        pos: [0, 0.125, 0.066],
        shade: [0.92, 1.05],
      });
    } else if (profile.garmentStyle === "coat") {
      // Tailored Hanseatic coat shoulder capelet/mantle + dark waistcoat placket + brass buttons
      b.add(new THREE.CylinderGeometry(0.064, 0.114, 0.062, 7, 1, true), profile.tunicColor, {
        pos: [0, 0.184, 0],
        scale: [1.08, 1, 0.76],
        shade: [0.9, 1.08],
      });
      b.add(new THREE.BoxGeometry(0.046, 0.165, 0.02), profile.trouserColor, {
        pos: [0, 0.11, 0.065],
        shade: [0.85, 1.0],
      });
      for (const by of [0.092, 0.148]) {
        b.add(new THREE.BoxGeometry(0.013, 0.013, 0.008), profile.accentColor, {
          pos: [0, by, 0.077],
          shade: [0.95, 1.08],
        });
      }
      // Cream cravat / neckerchief at throat
      b.add(new THREE.BoxGeometry(0.044, 0.054, 0.024), profile.shirtColor, {
        pos: [0, 0.196, 0.058],
        shade: [0.94, 1.06],
      });
    } else if (profile.garmentStyle === "apron") {
      // Heavy craft/fisherman bib apron across chest and thighs
      b.add(new THREE.BoxGeometry(0.11, 0.125, 0.02), profile.accentColor, {
        pos: [0, 0.112, 0.067],
        shade: [0.9, 1.05],
      });
      b.add(new THREE.CylinderGeometry(0.074, 0.104, 0.155, 5, 1, true, -0.9, 1.8), profile.accentColor, {
        pos: [0, -0.026, 0.012],
        scale: [1.05, 1, 0.82],
        shade: [0.86, 1.03],
      });
    }

    // Cream linen collar / folded kerchief around neck base
    b.add(new THREE.CylinderGeometry(0.054, 0.064, 0.022, 7, 1, true), profile.shirtColor, {
      pos: [0, 0.214, 0.004],
      scale: [1.06, 1, 0.88],
      shade: [0.92, 1.06],
    });
  }

  // Cinched leather waist belt + brass buckle
  b.add(new THREE.CylinderGeometry(0.082, 0.085, 0.028, 7, 1, true), profile.beltColor, {
    pos: [0, 0.044, 0],
    scale: [1.07, 1, 0.78],
    shade: [0.84, 1.0],
  });
  b.add(new THREE.BoxGeometry(0.026, 0.024, 0.016), profile.buckleColor, {
    pos: [0, 0.044, 0.068],
    shade: [0.94, 1.1],
  });

  if (profile.hasPouch) {
    b.add(new THREE.BoxGeometry(0.036, 0.048, 0.032), 0x5c3b20, {
      pos: [-0.088, 0.008, 0.016],
      rot: [0, 0.15, 0.1],
      shade: [0.85, 1.04],
    });
  }

  // Slender neck connecting torso to head pivot
  b.add(new THREE.CylinderGeometry(0.027, 0.031, 0.046, 6, 1, true), profile.skinColor, {
    pos: [0, 0.226, 0.002],
    shade: [0.86, 1.0],
  });

  return b.build();
}

function buildHeadGeometry(profile: ResolvedProfile): THREE.BufferGeometry {
  const b = new ColoredPartBuilder();
  const headY = 0.068;

  // Sculpted smooth head oval with subtle rosy cheeks & warm chin shadow
  b.add(new THREE.SphereGeometry(0.063, 8, 5), profile.skinColor, {
    pos: [0, headY, 0],
    scale: [0.9, 1.08, 0.96],
    shade: [0.88, 1.04],
    rosyCheeks: true,
  });

  // Sculpted nose bridge (+Z) — crisp 3/4 & profile silhouette
  b.add(new THREE.ConeGeometry(0.011, 0.024, 4), profile.skinColor, {
    pos: [0, headY - 0.003, 0.062],
    rot: [Math.PI * 0.44, 0, 0],
    scale: [0.85, 1, 0.9],
    shade: [0.9, 1.04],
  });

  // Keep the eyes proud of the cheek at a three-quarter view. The brow
  // and smile follow the curve of the face without adding separate meshes.
  for (const sx of [-1, 1]) {
    b.add(new THREE.SphereGeometry(1, 5, 3), 0x261a14, {
      pos: [sx * 0.021, headY + 0.005, 0.053],
      rot: [0, sx * .36, 0],
      scale: [.007, .01, .005],
      shade: [0.9, 1.0],
    });
    b.add(new THREE.PlaneGeometry(.018, .0045), profile.hairColor, {
      pos: [sx * .022, headY + .021, .054],
      rot: [-.26, sx * .38, sx * -.17],
      shade: [.64, .83],
    });
    if (!profile.hasBeard) {
      b.add(new THREE.PlaneGeometry(.015, .0036), 0x883a2e, {
        pos: [sx * .0065, headY - .022, .057],
        rot: [.25, sx * .15, sx * .21],
      });
    }
    if (profile.hatStyle !== "coif") {
      b.add(new THREE.OctahedronGeometry(1), profile.skinColor, {
        pos: [sx * .054, headY - .004, .002],
        scale: [.01, .016, .012],
        shade: [0.85, 0.98],
      });
    }
  }

  // Optional sculpted beard & mustache for seasoned artisans, sailors, harbor master
  if (profile.hasBeard) {
    b.add(new THREE.ConeGeometry(0.042, 0.054, 5), profile.hairColor, {
      pos: [0, headY - 0.048, 0.026],
      rot: [Math.PI, 0, 0],
      scale: [0.96, 1, 0.85],
      shade: [0.82, 1.0],
    });
    b.add(new THREE.BoxGeometry(0.048, 0.011, 0.016), profile.hairColor, {
      pos: [0, headY - 0.019, 0.055],
      shade: [0.86, 1.02],
    });
  }

  // Hair cap hugging back, temples & nape so head never reads bald from behind
  b.add(new THREE.SphereGeometry(0.065, 6, 4, 0, Math.PI * 2, 0, Math.PI * 0.68), profile.hairColor, {
    pos: [0, headY + 0.008, -0.01],
    rot: [-0.26, 0, 0],
    scale: [0.93, 1.05, 0.96],
    shade: [0.82, 1.02],
  });

  if (profile.hairStyle === "bun") {
    b.add(new THREE.DodecahedronGeometry(0.03, 0), profile.hairColor, {
      pos: [0, headY - 0.004, -0.068],
      scale: [1.02, 0.94, 0.9],
      shade: [0.82, 1.02],
    });
  } else if (profile.hairStyle === "wavy") {
    for (const sx of [-1, 1]) {
      b.add(new THREE.BoxGeometry(0.028, 0.072, 0.034), profile.hairColor, {
        pos: [sx * 0.048, headY - 0.034, -0.022],
        rot: [0.1, 0, sx * -0.14],
        shade: [0.82, 1.0],
      });
    }
    b.add(new THREE.BoxGeometry(0.076, 0.068, 0.034), profile.hairColor, {
      pos: [0, headY - 0.036, -0.048],
      shade: [0.8, 0.98],
    });
  } else if (profile.hairStyle === "braids") {
    for (const sx of [-1, 1]) {
      b.add(new THREE.CylinderGeometry(0.014, 0.01, 0.095, 5), profile.hairColor, {
        pos: [sx * 0.042, headY - 0.05, -0.026],
        rot: [0.18, 0, sx * -0.12],
        shade: [0.84, 1.02],
      });
    }
  }

  // Characterful Hanseatic headgear (distinct small-screen silhouette!)
  switch (profile.hatStyle) {
    case "brimmed": {
      b.add(new THREE.CylinderGeometry(0.104, 0.114, 0.014, 8), profile.hatColor, {
        pos: [0, headY + 0.044, -0.004],
        rot: [-0.08, 0, 0.04],
        shade: [0.86, 1.05],
      });
      b.add(new THREE.CylinderGeometry(0.067, 0.07, 0.016, 7, 1, true), profile.beltColor, {
        pos: [0, headY + 0.056, -0.005],
        rot: [-0.08, 0, 0.04],
        shade: [0.88, 1.02],
      });
      b.add(new THREE.CylinderGeometry(0.05, 0.068, 0.062, 8), profile.hatColor, {
        pos: [0, headY + 0.088, -0.008],
        rot: [-0.1, 0, 0.04],
        shade: [0.88, 1.08],
      });
      break;
    }
    case "captain": {
      b.add(new THREE.CylinderGeometry(0.095, 0.082, 0.024, 7, 1, true), profile.hatColor, {
        pos: [0, headY + 0.048, -0.002],
        rot: [-0.05, 0, 0],
        scale: [1.08, 1, 0.94],
        shade: [0.86, 1.06],
      });
      b.add(new THREE.CylinderGeometry(0.068, 0.068, 0.015, 7, 1, true), profile.accentColor, {
        pos: [0, headY + 0.056, -0.002],
        shade: [0.92, 1.1],
      });
      b.add(new THREE.CylinderGeometry(0.066, 0.064, 0.048, 7), profile.hatColor, {
        pos: [0, headY + 0.084, -0.005],
        rot: [-0.06, 0, 0],
        shade: [0.88, 1.08],
      });
      b.add(new THREE.BoxGeometry(0.078, 0.01, 0.044), 0x221b16, {
        pos: [0, headY + 0.036, 0.058],
        rot: [0.16, 0, 0],
        shade: [0.85, 1.0],
      });
      break;
    }
    case "watchcap": {
      b.add(new THREE.CylinderGeometry(0.067, 0.069, 0.026, 7), profile.hatColor, {
        pos: [0, headY + 0.038, -0.004],
        rot: [-0.14, 0, 0],
        scale: [0.96, 1, 1.02],
        shade: [0.84, 1.04],
      });
      b.add(new THREE.SphereGeometry(0.064, 7, 4), profile.hatColor, {
        pos: [0, headY + 0.06, -0.018],
        rot: [-0.32, 0, 0],
        scale: [0.94, 0.9, 1.12],
        shade: [0.86, 1.08],
      });
      break;
    }
    case "flatcap": {
      b.add(new THREE.CylinderGeometry(0.064, 0.06, 0.018, 7), profile.beltColor, {
        pos: [0, headY + 0.04, -0.004],
        rot: [-0.1, 0, -0.08],
        shade: [0.86, 1.0],
      });
      b.add(new THREE.CylinderGeometry(0.076, 0.08, 0.036, 7), profile.hatColor, {
        pos: [-0.006, headY + 0.064, -0.008],
        rot: [-0.12, 0, -0.1],
        scale: [1.06, 1, 1.02],
        shade: [0.88, 1.08],
      });
      break;
    }
    case "coif": {
      b.add(new THREE.SphereGeometry(0.072, 7, 4, 0, Math.PI * 2, 0, Math.PI * 0.72), 0xf6efe0, {
        pos: [0, headY + 0.012, -0.012],
        rot: [-0.22, 0, 0],
        scale: [0.98, 1.06, 1.04],
        shade: [0.9, 1.06],
      });
      b.add(new THREE.TorusGeometry(0.063, 0.014, 4, 7, Math.PI * 1.18), 0xfaf5e8, {
        pos: [0, headY + 0.012, 0.022],
        rot: [0.12, 0, -Math.PI * 0.09],
        shade: [0.94, 1.08],
      });
      break;
    }
    case "none": {
      b.add(new THREE.SphereGeometry(0.064, 7, 4), profile.hairColor, {
        pos: [0, headY + 0.024, -0.006],
        scale: [0.94, 0.82, 0.96],
        shade: [0.86, 1.06],
      });
      break;
    }
  }

  return b.build();
}

function buildArmGeometry(profile: ResolvedProfile, _side: -1 | 1): THREE.BufferGeometry {
  const b = new ColoredPartBuilder();
  const upperColor = profile.garmentStyle === "vest" ? profile.shirtColor : profile.tunicColor;
  const forearmColor = profile.rolledSleeves ? profile.skinColor : upperColor;

  // Rounded shoulder cap
  b.add(new THREE.OctahedronGeometry(0.031, 0), upperColor, {
    pos: [0, -0.008, 0],
    scale: [0.96, 1.04, 0.96],
    shade: [0.88, 1.06],
  });

  // Upper arm sleeve (shoulder to elbow)
  b.add(new THREE.CylinderGeometry(0.028, 0.024, 0.094, 5, 1, true), upperColor, {
    pos: [0, -0.052, -0.003],
    rot: [0.06, 0, 0],
    shade: [0.86, 1.04],
  });

  // Rolled cuff / shirt trim ring at elbow
  b.add(new THREE.CylinderGeometry(0.027, 0.025, 0.018, 5, 1, true), profile.shirtColor, {
    pos: [0, -0.098, -0.002],
    rot: [-0.22, 0, 0],
    shade: [0.92, 1.06],
  });

  // Forearm with natural slight forward elbow bend (+Z)
  b.add(new THREE.CylinderGeometry(0.022, 0.019, 0.088, 5, 1, true), forearmColor, {
    pos: [0, -0.142, 0.012],
    rot: [-0.26, 0, 0],
    shade: [0.88, 1.04],
  });

  // Sculpted hand at local y ≈ -0.194, z ≈ +0.028
  b.add(new THREE.IcosahedronGeometry(1), profile.skinColor, {
    pos: [0, -0.194, 0.028],
    scale: [.021, .025, .023],
    shade: [0.88, 1.04],
  });

  return b.build();
}

/**
 * Sculpted, characterful medieval Hanseatic townsperson with believable human proportions,
 * layered clothing, facial features, sculpted hair, varied hats, hip-grounded forward boots,
 * and articulated body/head/arm/leg pivots.
 *
 * Uses 6 merged vertex-colored meshes (1 material) so draw calls are half of the legacy
 * 12-mesh figure while remaining 100% compatible with CarrierFleet instancing and disposeObject3D.
 */
export function createVillager3D(
  _mats: PaintedMaterialBank,
  tunicColor: number,
  hatColor = 0x5c3e24,
  options?: VillagerOptions,
): VillagerRig {
  const profile = resolveProfile(tunicColor, hatColor, options);

  const group = new THREE.Group();
  group.userData.isVillager = true;
  const personMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.04,
  });

  // Hip-pivoted sculpted legs with forward-pointing leather boots resting flush on y = 0
  const leftLeg = new THREE.Mesh(buildLegGeometry(profile), personMat);
  leftLeg.castShadow = true;
  leftLeg.receiveShadow = false;
  leftLeg.position.set(-0.044, VILLAGER_HIP_Y, 0);
  group.add(leftLeg);

  const rightLeg = new THREE.Mesh(buildLegGeometry(profile), personMat);
  rightLeg.castShadow = true;
  rightLeg.receiveShadow = false;
  rightLeg.position.set(0.044, VILLAGER_HIP_Y, 0);
  group.add(rightLeg);

  // Pelvis-pivoted upper body so leaning, breathing, and torso twists feel grounded
  const body = new THREE.Group();
  body.position.set(0, VILLAGER_HIP_Y, 0);
  const torsoMesh = new THREE.Mesh(buildTorsoGeometry(profile), personMat);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  body.add(torsoMesh);

  // Neck-pivoted head + face + hair + hat
  const head = new THREE.Group();
  head.position.set(0, NECK_LOCAL_Y, 0);
  const headMesh = new THREE.Mesh(buildHeadGeometry(profile), personMat);
  headMesh.castShadow = true;
  headMesh.receiveShadow = false;
  head.add(headMesh);
  body.add(head);

  // Shoulder-pivoted arms with natural elbow bend & sculpted hands
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.104, SHOULDER_LOCAL_Y, 0);
  const leftArmMesh = new THREE.Mesh(buildArmGeometry(profile, -1), personMat);
  leftArmMesh.castShadow = true;
  leftArmMesh.receiveShadow = false;
  leftArm.add(leftArmMesh);
  body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.104, SHOULDER_LOCAL_Y, 0);
  const rightArmMesh = new THREE.Mesh(buildArmGeometry(profile, 1), personMat);
  rightArmMesh.castShadow = true;
  rightArmMesh.receiveShadow = false;
  rightArm.add(rightArmMesh);
  body.add(rightArm);

  group.add(body);
  group.scale.setScalar(profile.scale);

  return { group, leftLeg, rightLeg, leftArm, rightArm, body, head };
}

/**
 * Resets transient limb/body offsets cleanly before applying a deterministic pose.
 */
function resetPose(v: VillagerRig): void {
  v.leftLeg.rotation.set(0, 0, 0);
  v.rightLeg.rotation.set(0, 0, 0);
  v.leftLeg.position.set(-0.044, VILLAGER_HIP_Y, 0);
  v.rightLeg.position.set(0.044, VILLAGER_HIP_Y, 0);
  v.body.position.set(0, VILLAGER_HIP_Y, 0);
  v.body.rotation.set(0, 0, 0);
  v.head.rotation.set(0, 0, 0);
  v.leftArm.rotation.set(0, 0, -0.06);
  v.rightArm.rotation.set(0, 0, 0.06);
}

/**
 * Grounded natural walking gait with stride-synced hip drop (prevents floating boots),
 * gentle pelvis twist, subtle shoulder roll, counter-swinging arms, and stabilized head.
 */
export function applyWalkPose(v: VillagerRig, stridePhase: number, speedFactor = 1): void {
  const amp = clamp(speedFactor, 0, 1);
  const legAngle = Math.sin(stridePhase) * 0.52 * amp;

  // Drop hip height slightly as legs scissor so the planted boot stays grounded on the deck
  const strideDrop = VILLAGER_HIP_Y * (1 - Math.cos(legAngle)) * 0.85;
  const hipY = VILLAGER_HIP_Y - strideDrop;

  v.leftLeg.position.set(-0.044, hipY, 0);
  v.rightLeg.position.set(0.044, hipY, 0);
  v.leftLeg.rotation.set(legAngle, 0, 0);
  v.rightLeg.rotation.set(-legAngle, 0, 0);

  v.body.position.set(0, hipY + Math.abs(Math.cos(stridePhase)) * 0.008 * amp, 0);
  v.body.rotation.set(
    0.055 * amp,
    -Math.sin(stridePhase) * 0.065 * amp,
    Math.cos(stridePhase) * 0.032 * amp,
  );

  // Counter-swinging arms held slightly clear of hips
  v.leftArm.rotation.set(-legAngle * 0.72, 0, -0.07);
  v.rightArm.rotation.set(legAngle * 0.72, 0, 0.07);

  // Head counter-rotates subtly to stay level and focused forward
  v.head.rotation.set(-0.03 * amp, Math.sin(stridePhase) * 0.04 * amp, -Math.cos(stridePhase) * 0.02 * amp);
}

/**
 * Subtle resting and contextual idle gestures while feet stay firmly planted on the ground.
 */
export function applyIdlePose(v: VillagerRig, timeSec: number, gesture: IdleGesture, seedOffset = 0): void {
  resetPose(v);
  const t = timeSec + seedOffset;
  const breath = Math.sin(t * 1.85);
  const sway = Math.sin(t * 0.75);

  // Grounded relaxed stance with tiny natural weight shift
  v.leftLeg.rotation.set(0.03, -0.06, 0);
  v.rightLeg.rotation.set(-0.04, 0.08, 0);
  v.body.position.y = VILLAGER_HIP_Y + breath * 0.003;
  v.body.rotation.z = sway * 0.024;
  v.body.rotation.x = 0.02 + breath * 0.012;

  switch (gesture) {
    case "inspect_cargo": {
      // Harbor master checking tally/manifest with left hand raised and right hand gesturing/checking
      v.body.rotation.x = 0.07 + breath * 0.012;
      v.body.rotation.y = Math.sin(t * 0.65) * 0.1;
      v.leftArm.rotation.set(-0.62 + Math.sin(t * 1.1) * 0.05, 0.25, -0.14);
      v.rightArm.rotation.set(-0.48 + Math.sin(t * 2.3) * 0.14, -0.22, 0.14);
      v.head.rotation.set(0.12 + Math.sin(t * 1.4) * 0.07, Math.sin(t * 0.9) * 0.24, 0);
      break;
    }
    case "survey_harbor": {
      // Looking out across the quay/water, one hand resting near hip, slow attentive head scan
      v.body.rotation.y = Math.sin(t * 0.5) * 0.12;
      v.leftArm.rotation.set(-0.14, 0, -0.18);
      v.rightArm.rotation.set(-0.22 + Math.sin(t * 0.8) * 0.06, 0, 0.12);
      v.head.rotation.set(-0.04 + Math.sin(t * 0.7) * 0.04, Math.sin(t * 0.65) * 0.36, 0.03 * sway);
      break;
    }
    case "browse_stall": {
      // Leaning slightly toward wares, raising hand to inspect produce or cloth, gentle nod
      v.body.rotation.x = 0.12 + Math.sin(t * 1.1) * 0.025;
      v.leftArm.rotation.set(-0.18, 0, -0.09);
      v.rightArm.rotation.set(-0.56 + Math.sin(t * 1.9) * 0.14, -0.16, 0.12);
      v.head.rotation.set(0.14 + Math.sin(t * 2.1) * 0.08, Math.sin(t * 0.85) * 0.22, 0.04 * Math.sin(t * 1.2));
      break;
    }
    case "draw_water": {
      // Leaning gently toward the market well rim, steady two-hand tending motion
      const lift = Math.sin(t * 1.5);
      v.body.rotation.x = 0.14 - lift * 0.04;
      v.leftArm.rotation.set(-0.52 + lift * 0.16, 0.14, -0.1);
      v.rightArm.rotation.set(-0.56 - lift * 0.16, -0.14, 0.1);
      v.head.rotation.set(0.18 - lift * 0.04, Math.sin(t * 0.7) * 0.12, 0);
      break;
    }
    case "tend_garden": {
      // Looking down warmly at the cottage garden patch or flowers
      v.body.rotation.x = 0.16 + Math.sin(t * 1.2) * 0.03;
      v.leftArm.rotation.set(-0.34 + Math.sin(t * 1.4) * 0.08, 0.12, -0.1);
      v.rightArm.rotation.set(-0.42 + Math.cos(t * 1.6) * 0.1, -0.12, 0.1);
      v.head.rotation.set(0.24 + Math.sin(t * 1.3) * 0.05, Math.sin(t * 0.8) * 0.2, 0);
      break;
    }
    case "chat": {
      // Relaxed neighborly gesturing and attentive nodding
      v.body.rotation.y = Math.sin(t * 0.7) * 0.1;
      v.leftArm.rotation.set(-0.24 + Math.sin(t * 1.7) * 0.12, 0.1, -0.12);
      v.rightArm.rotation.set(-0.36 + Math.cos(t * 2.1) * 0.16, -0.12, 0.14);
      v.head.rotation.set(Math.sin(t * 2.4) * 0.09, Math.sin(t * 0.9) * 0.24, 0.04 * Math.sin(t * 1.1));
      break;
    }
    default: {
      // Calm, breathing street-side rest with natural glances left & right
      v.leftArm.rotation.set(-0.08 + breath * 0.03, 0, -0.08);
      v.rightArm.rotation.set(-0.12 - breath * 0.03, 0, 0.08);
      v.head.rotation.set(Math.sin(t * 0.9) * 0.05, Math.sin(t * 0.62) * 0.32, 0.03 * sway);
      break;
    }
  }
}

/**
 * Pure deterministic waypoint patrol animator keyed strictly by supplied `timeSec`.
 * Smoothly accelerates/decelerates between stops, drives footsteps by actual walked distance
 * (zero foot-sliding), blends yaw smoothly (zero instant 180° puppet spins), and performs
 * grounded resting/inspection gestures during each dwell.
 */
export function animatePatrolVillager(
  v: VillagerRig,
  stops: readonly PatrolStop[],
  baseY: number,
  timeSec: number,
  phaseOffset = 0,
): void {
  if (stops.length === 0) return;

  let totalCycle = 0;
  for (let i = 0; i < stops.length; i++) {
    totalCycle += stops[i]!.dwellSec + stops[i]!.walkSec;
  }
  if (totalCycle <= 1e-4) return;

  const raw = timeSec + phaseOffset;
  const cycleTime = ((raw % totalCycle) + totalCycle) % totalCycle;

  let elapsed = 0;
  for (let i = 0; i < stops.length; i++) {
    const cur = stops[i]!;
    const next = stops[(i + 1) % stops.length]!;
    const prev = stops[(i - 1 + stops.length) % stops.length]!;

    // 1) Dwell phase at `cur`
    if (cycleTime < elapsed + cur.dwellSec) {
      const localT = cycleTime - elapsed;
      const incomingYaw = Math.atan2(cur.x - prev.x, cur.z - prev.z);
      const outgoingYaw = Math.atan2(next.x - cur.x, next.z - cur.z);

      // Smoothly continue turning from the incoming walk-end blend into the stop's point of
      // interest, then begin turning gently toward the next departure right before stepping off.
      let yaw = cur.faceYaw;
      const hasIncoming = Math.hypot(cur.x - prev.x, cur.z - prev.z) > 1e-3;
      const hasOutgoing = cur.walkSec > 0 && Math.hypot(next.x - cur.x, next.z - cur.z) > 1e-3;
      const settleDur = Math.min(0.65, cur.dwellSec * 0.35);
      const departDur = Math.min(0.55, cur.dwellSec * 0.3);
      if (localT < settleDur && hasIncoming) {
        const arrivalYaw = lerpAngle(incomingYaw, cur.faceYaw, 0.35);
        yaw = lerpAngle(arrivalYaw, cur.faceYaw, smoothstep(localT / settleDur));
      } else if (localT > cur.dwellSec - departDur && hasOutgoing) {
        const u = (localT - (cur.dwellSec - departDur)) / departDur;
        yaw = lerpAngle(cur.faceYaw, outgoingYaw, smoothstep(u) * 0.45);
      }

      v.group.position.set(cur.x, baseY, cur.z);
      v.group.rotation.y = yaw;
      applyIdlePose(v, timeSec, cur.gesture, phaseOffset + i * 1.7);
      return;
    }
    elapsed += cur.dwellSec;

    // 2) Walk phase from `cur` to `next`
    if (cycleTime < elapsed + cur.walkSec) {
      const localT = cycleTime - elapsed;
      const u = clamp(localT / Math.max(1e-4, cur.walkSec), 0, 1);

      // Smooth S-curve progress: zero velocity at endpoints, steady cruise in the middle
      const progress = 0.5 - 0.5 * Math.cos(Math.PI * u);
      const dx = next.x - cur.x;
      const dz = next.z - cur.z;
      const segDist = Math.hypot(dx, dz);

      const x = cur.x + dx * progress;
      const z = cur.z + dz * progress;

      // Exact derivative of progress gives instantaneous normalized speed in [0, 1]
      const speedNorm = Math.sin(Math.PI * u);
      const speedFactor = smoothstep(speedNorm * 1.45);

      // Smooth C0-continuous yaw blend at departure and arrival
      const walkYaw = segDist > 1e-4 ? Math.atan2(dx, dz) : cur.faceYaw;
      let yaw = walkYaw;
      if (u < 0.2) {
        const startYaw = lerpAngle(cur.faceYaw, walkYaw, 0.45);
        yaw = lerpAngle(startYaw, walkYaw, smoothstep(u / 0.2));
      } else if (u > 0.8) {
        yaw = lerpAngle(walkYaw, next.faceYaw, smoothstep((u - 0.8) / 0.2) * 0.35);
      }

      // Drive footsteps directly from distance walked (~0.24 world units per half-stride)
      const distWalked = segDist * progress;
      const stridePhase = distWalked * 13.5;

      v.group.position.set(x, baseY, z);
      v.group.rotation.y = yaw;
      applyWalkPose(v, stridePhase, speedFactor);
      return;
    }
    elapsed += cur.walkSec;
  }
}

/**
 * Weighted, multi-beat lumberjack axe-chopping cycle with 3 crisp strikes followed by
 * a believable pause to inspect the log and catch breath. Returns chip flight progress
 * in [0, 1] when a fresh woodchip is airborne, or -1 when hidden.
 */
export function animateWoodcutterWork(v: VillagerRig, timeSec: number, seedOffset = 0): number {
  const cycleSec = 6.8;
  const raw = timeSec + seedOffset;
  const u = ((raw % cycleSec) + cycleSec) % cycleSec;

  // Braced wide stance planted firmly on y = 0
  v.leftLeg.position.set(-0.052, VILLAGER_HIP_Y - 0.008, 0.025);
  v.rightLeg.position.set(0.052, VILLAGER_HIP_Y - 0.008, -0.025);
  v.leftLeg.rotation.set(-0.12, -0.14, 0.04);
  v.rightLeg.rotation.set(0.14, 0.16, -0.04);

  const strikeDur = 1.4;
  const activeDur = strikeDur * 3; // 4.2s of 3 chops, then 2.6s rest/check

  if (u < activeDur) {
    const local = u % strikeDur;
    const p = local / strikeDur;
    let swing = 0; // -1 = high wind-up, +1 = deep strike impact
    let chipProgress = -1;

    if (p < 0.46) {
      // Deliberate heavy lift overhead
      const k = smoothstep(p / 0.46);
      swing = 0.25 - k * 1.25; // +0.25 -> -1.0
    } else if (p < 0.62) {
      // Fast weighted accelerating downstroke
      const k = (p - 0.46) / 0.16;
      const accel = k * k;
      swing = -1.0 + accel * 2.0; // -1.0 -> +1.0
    } else if (p < 0.74) {
      // Tactile bite into the chopping stump
      const k = (p - 0.62) / 0.12;
      swing = 1.0 - k * 0.12;
    } else {
      // Smooth recovery back to ready grip
      const k = smoothstep((p - 0.74) / 0.26);
      swing = 0.88 - k * 0.63;
    }

    // Woodchip launches right at impact (p = 0.62 -> 0.96)
    if (p >= 0.61 && p <= 0.96) {
      chipProgress = (p - 0.61) / 0.35;
    }

    const crunch = Math.max(0, swing);
    const windup = Math.max(0, -swing);

    v.body.position.set(0, VILLAGER_HIP_Y - 0.01 - crunch * 0.022, 0);
    v.body.rotation.set(
      0.06 + crunch * 0.22 - windup * 0.15,
      -windup * 0.18 + crunch * 0.08,
      -windup * 0.04,
    );
    v.head.rotation.set(0.18 - windup * 0.14 + crunch * 0.08, windup * 0.12, 0);

    // Both arms drive the axe together naturally (left hand supporting the haft)
    v.rightArm.rotation.set(-0.95 + swing * 1.15, -0.14, 0.06);
    v.leftArm.rotation.set(-0.82 + swing * 0.92, 0.36, -0.16);
    return chipProgress;
  }

  // Short rest & inspect beat (4.2s .. 6.8s): lower axe, straighten back, wipe brow / inspect log
  const restP = (u - activeDur) / (cycleSec - activeDur);
  const ease = Math.sin(restP * Math.PI);
  const breath = Math.sin(timeSec * 2.1 + seedOffset);

  v.body.position.set(0, VILLAGER_HIP_Y - 0.006 + breath * 0.004, 0);
  v.body.rotation.set(0.05 * (1 - ease), Math.sin(restP * Math.PI * 2) * 0.12, 0.02 * breath);
  v.head.rotation.set(0.12 - ease * 0.08, Math.sin(restP * Math.PI * 2) * 0.28, 0);

  // Right arm lowers axe comfortably to side; left arm briefly rises toward brow then rests
  v.rightArm.rotation.set(-0.22 - (1 - ease) * 0.45, -0.06, 0.1);
  const wipe = restP > 0.22 && restP < 0.72 ? Math.sin(((restP - 0.22) / 0.5) * Math.PI) : 0;
  v.leftArm.rotation.set(-0.18 - wipe * 1.08, 0.22 * wipe, -0.12 - wipe * 0.12);
  return -1;
}

/**
 * Calm coastal fishing cycle: patient watch with subtle rod-tip twitches,
 * lively bite/tug with two-hand reel motion, and smooth recast.
 * Keeps `v.group.position` untouched so fishery shore-turn placement invariants hold exactly.
 */
export function animateFisherWork(v: VillagerRig, timeSec: number, seedOffset = 0): void {
  const cycleSec = 10.5;
  const raw = timeSec + seedOffset;
  const u = ((raw % cycleSec) + cycleSec) % cycleSec;
  const breath = Math.sin(raw * 1.65);

  // Relaxed sea-legs stance firmly planted on pier deck
  v.leftLeg.position.set(-0.048, VILLAGER_HIP_Y - 0.004, 0.015);
  v.rightLeg.position.set(0.048, VILLAGER_HIP_Y - 0.004, -0.015);
  v.leftLeg.rotation.set(-0.06, -0.1, 0);
  v.rightLeg.rotation.set(0.06, 0.12, 0);

  if (u < 5.8) {
    // Calm waiting & watching the water with subtle rod twitches
    const twitch = Math.sin(raw * 2.2) * 0.05 + Math.sin(raw * 5.3) * 0.02;
    v.body.position.set(0, VILLAGER_HIP_Y - 0.004 + breath * 0.003, 0);
    v.body.rotation.set(0.06 + breath * 0.014, Math.sin(raw * 0.45) * 0.08, Math.sin(raw * 0.6) * 0.02);
    v.head.rotation.set(0.08 + Math.sin(raw * 0.7) * 0.05, Math.sin(raw * 0.55) * 0.26, 0);
    v.rightArm.rotation.set(-0.28 + twitch, -0.06, 0.06);
    v.leftArm.rotation.set(-0.24 + breath * 0.04, 0.16, -0.08);
  } else if (u < 8.2) {
    // Bite & gentle haul-in!
    const p = (u - 5.8) / 2.4;
    const pull = Math.sin(p * Math.PI);
    const tug = Math.sin(p * Math.PI * 5) * 0.09 * pull;
    v.body.position.set(0, VILLAGER_HIP_Y - 0.008, 0);
    v.body.rotation.set(0.04 - pull * 0.13, -pull * 0.08, 0);
    v.head.rotation.set(0.1 - pull * 0.08, -pull * 0.06, 0);
    v.rightArm.rotation.set(-0.28 - pull * 0.46 + tug, -0.08, 0.08);
    // Left hand briskly hauling / cranking line
    v.leftArm.rotation.set(-0.54 + Math.sin(p * Math.PI * 6) * 0.18, 0.26, -0.14);
  } else {
    // Smooth gentle recast & settle
    const p = (u - 8.2) / 2.3;
    const backDraw = p < 0.4 ? smoothstep(p / 0.4) : 1 - smoothstep((p - 0.4) / 0.3);
    const flick = p >= 0.4 && p < 0.78 ? Math.sin(((p - 0.4) / 0.38) * Math.PI) : 0;
    v.body.position.set(0, VILLAGER_HIP_Y - 0.004 + breath * 0.003, 0);
    v.body.rotation.set(0.04 - backDraw * 0.1 + flick * 0.12, -backDraw * 0.1, 0);
    v.head.rotation.set(0.06 - backDraw * 0.06 + flick * 0.08, 0, 0);
    v.rightArm.rotation.set(-0.28 - backDraw * 0.62 + flick * 0.34, -0.06, 0.06);
    v.leftArm.rotation.set(-0.26 - backDraw * 0.12, 0.14, -0.08);
  }
}

/**
 * Rhythmic carpenter hammering cycle with 4 crisp mallet strikes followed by a brief
 * pause to sight along the beam and check alignment.
 */
export function animateCarpenterWork(v: VillagerRig, timeSec: number, seedOffset = 0): void {
  const cycleSec = 5.8;
  const raw = timeSec + seedOffset;
  const u = ((raw % cycleSec) + cycleSec) % cycleSec;

  // Braced stance facing the scaffold beam
  v.leftLeg.position.set(-0.048, VILLAGER_HIP_Y - 0.005, 0.018);
  v.rightLeg.position.set(0.048, VILLAGER_HIP_Y - 0.005, -0.018);
  v.leftLeg.rotation.set(-0.08, -0.08, 0);
  v.rightLeg.rotation.set(0.09, 0.1, 0);

  const strikeDur = 0.9;
  const activeDur = strikeDur * 4; // 3.6s hammering, 2.2s sighting/inspecting

  if (u < activeDur) {
    const p = (u % strikeDur) / strikeDur;
    let armAngle: number;
    let dip = 0;
    if (p < 0.45) {
      const k = smoothstep(p / 0.45);
      armAngle = -0.35 - k * 0.92; // lift mallet
    } else if (p < 0.62) {
      const k = (p - 0.45) / 0.17;
      armAngle = -1.27 + k * k * 1.15; // crisp tap down
      dip = k * k;
    } else {
      const k = smoothstep((p - 0.62) / 0.38);
      armAngle = -0.12 - k * 0.23; // slight rebound
      dip = (1 - k) * 0.6;
    }

    v.body.position.set(0, VILLAGER_HIP_Y - 0.006 - dip * 0.012, 0);
    v.body.rotation.set(0.08 + dip * 0.09, -0.06 + dip * 0.08, 0);
    v.head.rotation.set(0.14 + dip * 0.06, -0.04, 0);
    v.rightArm.rotation.set(armAngle, -0.08, 0.06);
    // Left arm steadies the timber plank in front
    v.leftArm.rotation.set(-0.58 + dip * 0.04, 0.2, -0.1);
  } else {
    // Pause to sight along the frame and nod
    const restP = (u - activeDur) / (cycleSec - activeDur);
    const leanSide = Math.sin(restP * Math.PI * 2) * 0.07;
    v.body.position.set(0, VILLAGER_HIP_Y - 0.004 + Math.sin(raw * 2) * 0.003, 0);
    v.body.rotation.set(0.06, leanSide * 1.4, leanSide);
    v.head.rotation.set(-0.08 + Math.sin(restP * Math.PI * 3) * 0.06, leanSide * 2.2, -leanSide * 0.5);
    v.rightArm.rotation.set(-0.26, 0, 0.08);
    v.leftArm.rotation.set(-0.34, 0.12, -0.12);
  }
}

/**
 * Believable handcart-pushing posture: leaning purposefully into the handles with
 * grounded stride, hands aligned on the wooden push-grips, and head looking down the road.
 */
export function animateCarrierPush(v: VillagerRig, timeSec: number, moving: boolean): void {
  if (!moving) {
    applyIdlePose(v, timeSec, "relax");
    v.body.rotation.x = 0.08;
    v.leftArm.rotation.set(-0.56, 0.06, -0.12);
    v.rightArm.rotation.set(-0.56, -0.06, 0.12);
    return;
  }

  const stridePhase = timeSec * 8.2;
  const legAngle = Math.sin(stridePhase) * 0.48;
  const strideDrop = VILLAGER_HIP_Y * (1 - Math.cos(legAngle)) * 0.85;
  const hipY = VILLAGER_HIP_Y - strideDrop;

  v.leftLeg.position.set(-0.044, hipY, 0);
  v.rightLeg.position.set(0.044, hipY, 0);
  v.leftLeg.rotation.set(legAngle, 0, 0);
  v.rightLeg.rotation.set(-legAngle, 0, 0);

  // Purposeful forward pushing lean with subtle rhythmic effort sway
  v.body.position.set(0, hipY + Math.abs(Math.cos(stridePhase)) * 0.007, 0);
  v.body.rotation.set(
    0.18 + Math.abs(Math.sin(stridePhase)) * 0.025,
    -Math.sin(stridePhase) * 0.045,
    Math.cos(stridePhase) * 0.028,
  );

  // Hands gripping the wooden push handles cleanly (tiny effort push-pull synced to stride)
  const pushEffort = Math.sin(stridePhase) * 0.035;
  v.leftArm.rotation.set(-0.58 - pushEffort, 0.05, -0.12);
  v.rightArm.rotation.set(-0.58 + pushEffort, -0.05, 0.12);

  // Head tilted slightly up to watch the road ahead, gentle natural scan
  v.head.rotation.set(-0.12, Math.sin(timeSec * 0.9) * 0.14, -Math.cos(stridePhase) * 0.02);
}
