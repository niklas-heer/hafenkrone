import * as THREE from "#island-scene";
import type { PaintedMaterialBank } from "./threeTextures.ts";
import { arm, basket, blouse, coat, craftsman, dress, jacket, labourer, lantern, leg, lifted, neck, neckwear, sack, satchel, shawl, waistcoat } from "./figureBody.ts";
import { FIGURE } from "./figureRig.ts";
import { face, hair, hat, sized } from "./figureHead.ts";
import { assemble, DYES, type Part, roughly } from "./figureSculpt.ts";
export * from "./residentAppearance.ts";

type Geo = THREE.BufferGeometry;
/** One for each side of the body. */
type Pair = [left: Geo, right: Geo];

/** Every vertex names its dye in the `dye` attribute. The lists follow the styles in `residentAppearance.ts`. */
export interface ResidentGeometryBank {
  legs: Pair;
  torsos: Geo[];
  necks: Geo[];
  /** Sleeves with their hands. */
  arms: Pair[];
  heads: Geo[];
  hairs: Geo[];
  hats: Geo[];
  basket: Geo;
  sack: Geo;
  satchel: Geo;
  lantern: Geo;
  shadow: Geo;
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

/** For people a little further away. */
export const createRoughResidentGeometries = (): ResidentGeometryBank => roughly(createResidentGeometries);

export function createResidentGeometries(): ResidentGeometryBank {
  // Left and right are the wearer's own. A person who faces +Z has the left hand at -X here, as the pose solver does.
  const pair = (make: (side: 1 | -1) => Part[]): Pair => [assemble(make(-1)), assemble(make(1))];
  const head = (kind: "man" | "elder" | "woman"): Geo =>
    assemble([...sized(face(kind)), ...lifted([neck(kind === "woman")], -FIGURE.neck)]);
  return {
    legs: pair((side) => leg(side)),
    torsos: [labourer(), dress(), coat(), waistcoat(), craftsman(), blouse(), shawl(), jacket()].map((parts) => assemble(parts)),
    necks: (["kerchief", "collar", "cravat"] as const).map((kind) => assemble(neckwear(kind))),
    arms: [
      pair((side) => arm(side, "rolled", "shirt")),
      pair((side) => arm(side, "long", "cloth")),
      pair((side) => arm(side, "puff", "shirt")),
      pair((side) => arm(side, "fitted", "cloth")),
    ],
    heads: (["man", "elder", "woman"] as const).map(head),
    hairs: (["crop", "bun", "tail", "beard", "braids", "moustache", "whiskers"] as const).map((kind) => assemble(sized(hair(kind)))),
    hats: (["straw", "flat", "coif", "knit", "bowler", "scarf"] as const).map((kind) => assemble(sized(hat(kind)))),
    basket: assemble(basket()),
    sack: assemble(sack()),
    satchel: assemble(satchel()),
    lantern: assemble(lantern()),
    shadow: buildShadowDiscGeometry(),
  };
}

/** Splits a mesh by dye, so each lot can be tinted in its own colour. The lots share their vertices. */
export function dyeLots(geo: Geo): { dye: (typeof DYES)[number]; geo: Geo }[] {
  const dye = geo.getAttribute("dye"), index = geo.getIndex()!;
  const lots = new Map<number, number[]>();
  for (let i = 0; i < index.count; i += 3) {
    const lot = dye.getX(index.getX(i));
    let corners = lots.get(lot);
    if (!corners) lots.set(lot, (corners = []));
    corners.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  }
  return [...lots].map(([lot, corners]) => {
    const part = new THREE.BufferGeometry();
    for (const name of ["position", "normal", "uv", "color"] as const) part.setAttribute(name, geo.getAttribute(name));
    part.setIndex(corners);
    return { dye: DYES[lot]!, geo: part };
  });
}

export function disposeResidentGeometries(geos: ResidentGeometryBank): void {
  for (const g of Object.values(geos).flat(2) as Geo[]) g.dispose();
}

export function createResidentMaterials(mats: PaintedMaterialBank): ResidentMaterialBank {
  const cloth = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
  });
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
