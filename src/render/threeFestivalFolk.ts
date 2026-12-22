import * as THREE from "#island-scene";
import { FIGURE } from "./figureRig.ts";
import { part } from "./figureBody.ts";
import { assemble, blob, mix, sheet, strand, TURN, type Part } from "./figureSculpt.ts";
import { applyIdlePose, applyWalkPose, createPerson, type VillagerOptions, type VillagerRig } from "./threeWorkers.ts";

type Instrument = "lute" | "shawm";
interface Guest {
  coat: number;
  hat?: number;
  look: VillagerOptions;
  plays?: Instrument;
}

/** Everyone who appears at markets, concerts and lantern walks. */
const GUESTS = {
  lutenist: { coat: 0x8f4746, hat: 0x8a6a3c, plays: "lute", look: { garmentStyle: "vest", hatStyle: "straw", beard: "moustache", accentColor: 0xcf9c48 } },
  piper: { coat: 0x54708c, hat: 0x4a4038, plays: "shawm", look: { garmentStyle: "coat", hatStyle: "bowler", beard: "none", neckwear: "cravat", accentColor: 0xb84434 } },
  greengrocer: { coat: 0xa05446, look: { garmentStyle: "blouse", hatStyle: "coif", hairStyle: "bun", accentColor: 0x6c8a64 } },
  baker: { coat: 0xe6dcc6, hat: 0x6b5e4e, look: { garmentStyle: "apron", hatStyle: "flatcap", beard: "moustache", shirtColor: 0x9aa7ab } },
  boy: { coat: 0x7a6650, hat: 0x5f6f7c, look: { garmentStyle: "shirt", hatStyle: "flatcap", young: true, shirtColor: 0xb0543e, neckwear: "kerchief" } },
  girl: { coat: 0x5f7a90, look: { garmentStyle: "gown", hatStyle: "none", hairStyle: "braids", young: true, hairColor: 0xa87c43 } },
  walker0: { coat: 0x7b5a72, look: { garmentStyle: "gown", hatStyle: "scarf", hairStyle: "tail", accentColor: 0xcf9c48 } },
  walker1: { coat: 0x9a7b4a, hat: 0x4f5a5c, look: { garmentStyle: "vest", hatStyle: "flatcap", young: true, accentColor: 0x54809a } },
  walker2: { coat: 0x4d617c, hat: 0x3c3a3c, look: { garmentStyle: "coat", hatStyle: "bowler", beard: "whiskers", old: true, neckwear: "cravat" } },
  walker3: { coat: 0xb0654c, look: { garmentStyle: "gown", hatStyle: "coif", hairStyle: "braids", young: true } },
  walker4: { coat: 0x53766a, hat: 0x3f5568, look: { garmentStyle: "jacket", hatStyle: "watchcap", beard: "beard", neckwear: "kerchief" } },
  walker5: { coat: 0x6c8a64, look: { garmentStyle: "blouse", hatStyle: "none", hairStyle: "tail", young: true } },
  walker6: { coat: 0x86604a, look: { garmentStyle: "blouse", hatStyle: "scarf", hairStyle: "bun", accentColor: 0x54809a } },
  walker7: { coat: 0x7a6650, hat: 0x8a6a3c, look: { garmentStyle: "shirt", hatStyle: "straw", young: true, shirtColor: 0x8096a8 } },
} satisfies Record<string, Guest>;
export type GuestName = keyof typeof GUESTS;

/** Where the right hand holds the pole of a lantern, for a person of full size at the origin. */
export const POLE_HAND = [FIGURE.shoulderX + 0.02, FIGURE.hip + 0.13, 0.19] as const;

const WOOD = 0xc78a4e, DARK = 0x4a2d1e, GUT = 0xf0e2c0;

/** Local +X is the bridge end, +Z the sound board. The middle of the body is the origin. */
function lute(): Part[] {
  const width = (t: number): number => 0.066 * Math.sin(Math.PI * Math.min(1, t * 0.94 + 0.02) ** 0.72) ** 0.62;
  const parts = [
    part(sheet(16, 10, (u, v) => {
      const a = u * TURN, r = width(v), up = Math.sin(a);
      return [mix(-0.105, 0.075, v), Math.cos(a) * r, up > 0 ? 0.006 * up ** 0.4 : up * r * 0.72];
    }, { start: 0, end: 0.003, light: (u) => (u > 0.02 && u < 0.48 ? 1.12 : Math.floor(u * 16) % 2 ? 0.62 : 0.5) }), WOOD, "metal"),
    part(blob([0.018, 0.018, 0.002], [-0.012, 0, 0.0065], [0, 0, 0], 1, 10, 4), DARK),
    part(blob([0.004, 0.026, 0.004], [0.05, 0, 0.007], [0, 0, 0], 0.6, 6, 4), DARK),
    part(strand([[-0.09, 0, 0.002], [-0.16, 0, 0.002], [-0.24, 0, 0.002]], () => 0.0125, () => 0.007, [-0.16, 0, -1], 6, 3), DARK),
    // The peg box bends back.
    part(strand([[-0.235, 0, 0.002], [-0.255, 0, -0.012], [-0.268, 0, -0.05]], (t) => 0.0125 - 0.003 * t, () => 0.006, [-0.2, 0, -1], 6, 4), DARK),
  ];
  for (const side of [-1, 1]) for (const at of [-0.02, -0.036]) {
    parts.push(part(blob([0.003, 0.012, 0.003], [-0.262, side * 0.016, at], [0, 0, 0], 0.8, 5, 4), GUT));
  }
  for (const y of [-0.007, 0, 0.007]) parts.push(part(strand([[-0.24, y * 0.8, 0.0105], [0.05, y, 0.0115]], () => 0.001, () => 0.001, [0, 0, -1], 3, 1), GUT));
  return parts;
}

/** A shawm hangs from the mouth at the origin and points along -Y. */
function shawm(): Part[] {
  const bore: readonly (readonly [at: number, r: number])[] = [[0, 0.003], [0.025, 0.004], [0.03, 0.011], [0.05, 0.0095], [0.19, 0.0125], [0.22, 0.017], [0.25, 0.031], [0.254, 0.026], [0.225, 0.011]];
  const parts = [part(sheet(12, bore.length - 1, (u, v) => {
    const [at, r] = bore[Math.round(v * (bore.length - 1))]!;
    return [Math.sin(u * TURN) * r, -at, Math.cos(u * TURN) * r];
  }, { start: 0, end: 0, light: (_u, v) => (v > 0.95 ? 0.25 : 1) }), 0x9a5a30, "metal")];
  for (const at of [0.045, 0.192]) parts.push(part(blob([0.0135, 0.005, 0.0135], [0, -at, 0], [0, 0, 0], 0.7, 10, 4), 0xc99a45, "metal"));
  for (let i = 0; i < 5; i++) parts.push(part(blob([0.003, 0.004, 0.002], [0, -0.075 - i * 0.021, 0.0112], [0, 0, 0], 1, 5, 4), DARK));
  return parts;
}

function person({ coat, hat, look, plays }: Guest, seed: number): VillagerRig {
  const rig = createPerson(coat, hat, { seed, scale: 1, closeUp: true, ...look });
  if (plays) {
    const prop = new THREE.Mesh(assemble(plays === "lute" ? lute() : shawm()), rig.leftLeg.material);
    prop.castShadow = true;
    if (plays === "lute") {
      prop.position.set(0.018, 0.088, 0.128);
      prop.rotation.set(-0.12, 0.12, -0.42);
      rig.body.add(prop);
    } else {
      prop.position.set(0, 0.03, 0.086);
      prop.rotation.x = -0.78;
      rig.head.add(prop);
    }
  }
  return rig;
}

/** The guests come out of the wardrobe one by one, so that no single frame has to sculpt them all. */
export class FestivalFolk extends THREE.Group {
  private readonly people = new Map<GuestName, VillagerRig>();
  private readonly here = new Set<GuestName>();
  private dressed = false;

  constructor() {
    super();
    this.name = "festival-folk";
  }

  begin(): void {
    this.here.clear();
    this.dressed = false;
  }

  /** Shows a guest at a place, or nothing while they still get dressed. */
  private enter(name: GuestName, x: number, y: number, z: number, yaw: number, scale: number): VillagerRig | undefined {
    let rig = this.people.get(name);
    if (!rig) {
      if (this.dressed) return undefined;
      this.dressed = true;
      rig = person(GUESTS[name], 700 + Object.keys(GUESTS).indexOf(name));
      rig.group.name = `festival-${name}`;
      this.people.set(name, rig);
      this.add(rig.group);
    }
    this.here.add(name);
    rig.group.position.set(x, y, z);
    rig.group.rotation.y = yaw;
    rig.group.scale.setScalar(scale);
    return rig;
  }

  play(name: "lutenist" | "piper", t: number, x: number, y: number, z: number, yaw: number, scale: number): void {
    const rig = this.enter(name, x, y, z, yaw, scale);
    if (!rig) return;
    applyIdlePose(rig, t, "relax");
    const beat = Math.sin(t * 5.2);
    rig.body.rotation.set(0.03, 0.08 * Math.sin(t * 1.3), 0.035 * beat);
    if (name === "lutenist") {
      rig.rightArm.rotation.set(-0.84, 0, -0.42 + 0.07 * Math.sin(t * 10.4));
      rig.leftArm.rotation.set(-1.2 + 0.05 * Math.sin(t * 2.6), 0, -0.36);
      rig.head.rotation.set(0.1, -0.2 + 0.06 * beat, 0.07 * beat);
    } else {
      const lift = 0.09 * Math.sin(t * 2.6);
      rig.head.rotation.set(-0.02 - lift, 0, 0);
      rig.rightArm.rotation.set(-1.42 - lift, 0, -0.52);
      rig.leftArm.rotation.set(-1.24 - lift, 0, 0.52);
    }
  }

  /** Behind the counter of a stall */
  sell(name: "greengrocer" | "baker", t: number, x: number, y: number, z: number, yaw: number, scale: number): void {
    const rig = this.enter(name, x, y, z, yaw, scale);
    if (!rig) return;
    applyIdlePose(rig, t, "browse_stall");
    // Now and then a wave to the people passing by
    const wave = Math.max(0, Math.sin(t * 0.55)) ** 4;
    rig.leftArm.rotation.set(mix(-0.7, -2.6, wave), 0, mix(-0.06, -0.3 + 0.25 * Math.sin(t * 9), wave));
    rig.head.rotation.x *= 1 - wave;
  }

  /** Children run after the gulls. */
  run(name: "boy" | "girl", t: number, phase: number, x: number, y: number, z: number, yaw: number, scale: number): void {
    const rig = this.enter(name, x, y, z, yaw, scale);
    if (!rig) return;
    applyWalkPose(rig, phase);
    const step = Math.sin(phase);
    const stride = name === "girl" ? 0.42 : 0.8;
    rig.leftLeg.rotation.x = stride * step;
    rig.rightLeg.rotation.x = -stride * step;
    // Both feet leave the ground between two steps.
    rig.group.position.y += scale * 0.03 * Math.abs(Math.cos(phase));
    rig.body.rotation.x = 0.16;
    rig.head.rotation.x = -0.24;
    rig.leftArm.rotation.set(-2.5 + 0.2 * Math.sin(t * 3), 0, -0.3);
    rig.rightArm.rotation.set(stride * step - 0.3, 0, 0.16);
  }

  /** Someone in the lantern walk. Says whether they are there yet. */
  carry(index: number, phase: number, x: number, y: number, z: number, yaw: number, scale: number): boolean {
    const rig = this.enter(`walker${index % 8}` as GuestName, x, y, z, yaw, scale);
    if (!rig) return false;
    applyWalkPose(rig, phase, 0.8);
    // The pole stays upright, so the body does not sway.
    rig.body.rotation.set(0.02, 0, 0);
    rig.body.position.y = FIGURE.hip;
    rig.rightArm.rotation.set(-1.17, 0, 0.1);
    return true;
  }

  finish(): void {
    for (const [name, rig] of this.people) rig.group.visible = this.here.has(name);
  }

  dispose(): void {
    this.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      part.geometry.dispose();
      (part.material as THREE.Material).dispose();
    });
    this.people.clear();
    this.clear();
  }
}
