import * as THREE from "#island-scene";
import { FIGURE } from "./figureRig.ts";
import type { ExhibitionChapterId } from "./threeExhibitionChapters.ts";
import { StaticMeshBuilder } from "./threeIndustryGeo.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";
import { applyIdlePose, createVillager3D, type VillagerOptions, type VillagerRig } from "./threeWorkers.ts";

export type Tool = "hammer" | "cloth" | "loaf" | "mug" | "shovel" | "book" | "lantern" | "scroll";
/** The person who shows each trade to visitors, and what they hold. */
export const ARTISANS: Record<ExhibitionChapterId, { tool: Tool; coat: number; look: VillagerOptions }> = {
  carpenters: { tool: "hammer", coat: 0x96693f, look: { garmentStyle: "apron", hatStyle: "flatcap", beard: "moustache" } },
  textile: { tool: "cloth", coat: 0xa05446, look: { garmentStyle: "blouse", hatStyle: "scarf", hairStyle: "tail" } },
  bakers: { tool: "loaf", coat: 0xe6dcc6, look: { garmentStyle: "apron", hatStyle: "none", beard: "moustache", shirtColor: 0x9aa7ab } },
  smiths: { tool: "hammer", coat: 0x6c5947, look: { garmentStyle: "apron", hatStyle: "none", beard: "beard", shirtColor: 0xb0543e } },
  cider: { tool: "mug", coat: 0x7d8768, look: { garmentStyle: "vest", hatStyle: "straw", beard: "whiskers", old: true } },
  roads: { tool: "shovel", coat: 0x7a8890, look: { garmentStyle: "shirt", hatStyle: "flatcap", beard: "beard", shirtColor: 0x8096a8 } },
  learning: { tool: "book", coat: 0x5f7a90, look: { garmentStyle: "gown", hatStyle: "none", hairStyle: "bun" } },
  festivals: { tool: "lantern", coat: 0x8f4746, look: { garmentStyle: "vest", hatStyle: "bowler", beard: "moustache", accentColor: 0xcf9c48 } },
  merchants: { tool: "scroll", coat: 0x4d617c, look: { garmentStyle: "coat", hatStyle: "bowler", beard: "whiskers", old: true, neckwear: "cravat" } },
  city: { tool: "scroll", coat: 0x53766a, look: { garmentStyle: "coat", hatStyle: "bowler", beard: "moustache", neckwear: "cravat" } },
};

/** How far a raised arm leans forward while it carries something that has to stay level. */
const CARRY = 1.02;
/** What someone holds in the right hand. Around it +Y runs up the hanging arm, or straight up if it is carried level. */
function holdTool(mats: PaintedMaterialBank, arm: THREE.Group, tool: Tool, name: string): void {
  const b = new StaticMeshBuilder();
  const grip = new THREE.Group();
  grip.position.set(0, FIGURE.hand - 0.004, FIGURE.handForward);
  if (tool === "cloth" || tool === "loaf" || tool === "book" || tool === "lantern") grip.rotation.x = CARRY;
  arm.add(grip);
  switch (tool) {
    case "hammer":
      b.addCylinder(0.011, 0.013, 0.25, 6, mats.woodPlank, { pos: [0, 0, 0.07], rot: [Math.PI / 2, 0, 0] });
      b.addBox(0.042, 0.095, 0.045, mats.ironDark, { pos: [0, 0, 0.18] });
      break;
    case "shovel":
      b.addCylinder(0.011, 0.012, 0.5, 6, mats.woodPlank, { pos: [0, 0, 0.12], rot: [Math.PI / 2, 0, 0] });
      b.addBox(0.11, 0.014, 0.14, mats.ironDark, { pos: [0, 0, 0.42] });
      break;
    case "cloth":
      for (const [i, mat] of [mats.pennantRed, mats.pennantOchre, mats.pennantBlue].entries()) {
        b.addCylinder(0.031, 0.031, 0.25, 10, mat, { pos: [-0.1, i > 1 ? 0.083 : 0.032, i > 1 ? 0.035 : 0.005 + 0.062 * i], rot: [0, 0, Math.PI / 2] });
      }
      break;
    case "loaf":
      b.addBox(0.25, 0.014, 0.15, mats.woodPlank, { pos: [-0.1, 0.012, 0.035] });
      for (const [dx, dz] of [[-0.165, 0.01], [-0.045, 0.015], [-0.1, 0.07]] as const) {
        b.add(new THREE.SphereGeometry(0.044, 10, 7), mats.pennantOchre, { pos: [dx, 0.044, dz], scale: [1.15, 0.72, 0.86] });
      }
      break;
    case "mug":
      b.addCylinder(0.036, 0.032, 0.082, 10, mats.woodPlank, { pos: [0, 0, 0.055], rot: [Math.PI / 2, 0, 0] });
      b.addCylinder(0.0375, 0.0375, 0.01, 10, mats.gold, { pos: [0, 0, 0.07], rot: [Math.PI / 2, 0, 0] });
      b.add(new THREE.SphereGeometry(0.034, 9, 6), mats.pennantCream, { pos: [0, 0, 0.096], scale: [1, 1, 0.6] });
      break;
    case "book":
      for (const side of [-1, 1]) {
        b.addBox(0.088, 0.012, 0.12, mats.pennantRed, { pos: [-0.1 + side * 0.043, 0.02, 0.02], rot: [0.35, 0, side * 0.2] });
        b.addBox(0.08, 0.016, 0.108, mats.pennantCream, { pos: [-0.1 + side * 0.043, 0.032, 0.024], rot: [0.35, 0, side * 0.2] });
      }
      break;
    case "scroll":
      b.addCylinder(0.019, 0.019, 0.25, 9, mats.pennantCream, { pos: [0, 0, 0.02], rot: [Math.PI / 2, 0, 0] });
      b.addCylinder(0.021, 0.021, 0.022, 9, mats.pennantRed, { pos: [0, 0, 0.07], rot: [Math.PI / 2, 0, 0] });
      break;
    case "lantern":
      b.addCylinder(0.005, 0.005, 0.06, 4, mats.ironDark, { pos: [0, -0.02, 0] });
      b.addCone(0.05, 0.036, 6, mats.ironDark, { pos: [0, -0.055, 0] });
      b.addCylinder(0.036, 0.03, 0.078, 6, mats.windowGlow, { pos: [0, -0.112, 0] });
      b.addCylinder(0.04, 0.04, 0.012, 6, mats.ironDark, { pos: [0, -0.156, 0] });
      break;
  }
  b.buildInto(grip, `${name}-tool`);
}

/** How the figure moves while it shows a tool to visitors. */
export function animateArtisan({ rig, tool, baseYaw, phase }: Artisan, t: number): void {
  applyIdlePose(rig, t, "survey_harbor", phase * 3);
  rig.group.rotation.y = baseYaw + 0.16 * Math.sin(t * 0.55 + phase);
  const calm = 0.05 * Math.sin(t * 1.3 + phase);
  switch (tool) {
    case "hammer": {
      const beat = (((t * 0.75 + phase) % 1) + 1) % 1;
      const lift = beat < 0.7 ? Math.sin((beat / 0.7) * Math.PI * 0.5) : Math.cos(((beat - 0.7) / 0.3) * Math.PI * 0.5);
      rig.rightArm.rotation.set(-0.62 - 1.25 * lift, 0, 0.05);
      rig.leftArm.rotation.set(-0.72, 0.1, -0.02);
      rig.body.rotation.x = 0.17 - 0.12 * lift;
      break;
    }
    case "shovel":
      // Shouldered while telling about the work
      rig.rightArm.rotation.set(-2.35 + calm * 0.6, 0, 0.12);
      rig.leftArm.rotation.set(-0.7 + 0.35 * Math.sin(t * 1.7 + phase), 0, -0.24);
      break;
    case "mug": {
      const toast = Math.max(0, Math.sin(t * 0.8 + phase)) ** 3;
      rig.rightArm.rotation.set(-1.1 - 0.75 * toast + calm, 0, 0.08);
      rig.head.rotation.x -= 0.14 * toast;
      break;
    }
    case "lantern":
      rig.rightArm.rotation.set(-CARRY + calm, 0, 0.12);
      rig.leftArm.rotation.set(-2.5, 0, -0.32 + 0.3 * Math.sin(t * 4.2 + phase) * Math.max(0, Math.sin(t * 0.7 + phase)));
      break;
    case "scroll":
      rig.rightArm.rotation.set(-1.25 + 0.4 * Math.sin(t * 0.9 + phase), 0, 0.2);
      break;
    default:
      // Both hands carry a tray, a book or bolts of cloth.
      rig.rightArm.rotation.set(-CARRY + calm, 0, -0.12);
      rig.leftArm.rotation.set(-CARRY + calm, 0, 0.12);
      break;
  }
}

export interface Artisan {
  rig: VillagerRig;
  tool: Tool;
  baseYaw: number;
  phase: number;
}

export function buildArtisan(mats: PaintedMaterialBank, tool: Tool, coat: number, look: VillagerOptions, name: string): VillagerRig {
  const rig = createVillager3D(mats, coat, 0x5a4e42, { scale: 0.86, closeUp: true, ...look });
  rig.group.name = name;
  rig.group.userData.animated = true;
  holdTool(mats, rig.rightArm, tool, name);
  return rig;
}
