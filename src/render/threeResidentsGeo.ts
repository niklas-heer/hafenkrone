import * as THREE from "#island-scene";
import type { PaintedMaterialBank } from "./threeTextures.ts";
import { basket, cape, coat, collar, type Dyes, dress, hand, lantern, leg, lifted, neck, sack, satchel, sleeve, tunic } from "./figureBody.ts";
import { FIGURE } from "./figureRig.ts";
import { face, hair, hat } from "./figureHead.ts";
import { assemble, roughly } from "./figureSculpt.ts";
export * from "./residentAppearance.ts";

export interface ResidentGeometryBank {
  leg: THREE.BufferGeometry;
  torsos: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
  collar: THREE.BufferGeometry;
  sleeve: THREE.BufferGeometry;
  hand: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  hairs: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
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

function buildShadowDiscGeometry(): THREE.BufferGeometry {
  const disc = new THREE.CircleGeometry(0.165, 10);
  disc.rotateX(-Math.PI / 2);
  disc.translate(0, 0.01, 0);
  return disc;
}

const WHITE = 0xffffff;
/** The game tints every finished mesh with the colours of its wearer. */
const PLAIN: Dyes = { cloth: WHITE, legs: WHITE, skin: WHITE };

/** For people a little further away. */
export const createRoughResidentGeometries = (): ResidentGeometryBank => roughly(createResidentGeometries);

export function createResidentGeometries(): ResidentGeometryBank {
  return {
    leg: assemble(leg(PLAIN)),
    torsos: [assemble(tunic(PLAIN)), assemble(dress(PLAIN)), assemble(coat(PLAIN)), assemble(cape(PLAIN))],
    collar: assemble(collar(WHITE, false)),
    sleeve: assemble(sleeve(PLAIN)),
    hand: assemble(hand(WHITE)),
    head: assemble([...face(WHITE, 0x4a3023, false), ...lifted([neck(WHITE)], -FIGURE.neck)]),
    hairs: [
      assemble(hair("crop", WHITE, false)),
      assemble(hair("bun", WHITE, false)),
      assemble(hair("waves", WHITE, false)),
      assemble(hair("beard", WHITE, false)),
      assemble(hair("braids", WHITE, false)),
    ],
    hats: [
      assemble(hat("straw", WHITE, false)),
      assemble(hat("beret", WHITE, false)),
      assemble(hat("coif", WHITE, false)),
      assemble(hat("knit", WHITE, false)),
    ],
    basket: assemble(basket()),
    sack: assemble(sack()),
    satchel: assemble(satchel()),
    lantern: assemble(lantern()),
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
  // Trim, eyes and ribbons share a geometry and a draw with the part they sit on.
  const keepTrim = (shader: { vertexShader: string }): void => {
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
  const hairs = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0,
  });
  for (const mat of [cloth, skin, hairs]) mat.onBeforeCompile = keepTrim;
  const shadow = new THREE.MeshBasicMaterial({
    color: 0x1a222b,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });

  return {
    cloth,
    skin,
    hair: hairs,
    // Shared windowGlow material automatically brightens at dusk & night in sync with the town!
    lanternGlow: mats.windowGlow,
    shadow,
    owned: [cloth, skin, hairs, shadow],
  };
}

export function disposeResidentMaterials(bank: ResidentMaterialBank): void {
  for (const mat of bank.owned) {
    mat.dispose();
  }
}
