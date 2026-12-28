import * as THREE from "#island-scene";
import { DAYS_PER_SEASON, SEASONS_PER_YEAR, START_HOUR, TICKS_PER_DAY, TICKS_PER_HOUR } from "../engine/calendar.ts";
import type { InstancedForestLayer } from "./threeNature.ts";
import type { TerrainRig } from "./threeTerrain.ts";

// Linear colour multipliers for spring, summer, autumn and winter. Oaks hold
// their copper leaves later than beeches. Frost picks out the top of each bough.
const colours = {
  meadow: [[1.02, 1.04, 1.03], [1, 0.97, 0.91], [1.32, 0.86, 0.73], [0.87, 0.87, 1.03]],
  oak: [[1.12, 1.13, 0.92], [0.91, 1, 1], [2.4, 0.57, 0.37], [1.16, 0.68, 0.64]],
  beech: [[1.25, 1.09, 0.92], [1, 1, 1], [2.18, 0.89, 0.32], [1.09, 0.72, 0.68]],
  fir: [[1, 1.07, 1], [1, 1, 1], [1, 0.92, 0.91], [0.85, 0.86, 1.12]],
} as const;

type Surface = keyof typeof colours;
const STEPS_PER_SEASON = 96;
const originals = new WeakMap<THREE.BufferAttribute, { rgb: Float32Array; step: number }>();

const seasonStep = (tick: number) =>
  Math.floor((tick + START_HOUR * TICKS_PER_HOUR) * STEPS_PER_SEASON / (DAYS_PER_SEASON * TICKS_PER_DAY))
    % (SEASONS_PER_YEAR * STEPS_PER_SEASON);

/** Colour multipliers and frost for one surface. The GPU renderer reads the meadow. */
function seasonAt(surface: Surface, step: number) {
  const when = (step / STEPS_PER_SEASON + (surface === "oak" ? -0.07 : 0) + SEASONS_PER_YEAR) % SEASONS_PER_YEAR;
  const season = Math.floor(when);
  const t = THREE.MathUtils.smoothstep(when - season, 0.48, 1);
  const current = colours[surface][season]!;
  const next = colours[surface][(season + 1) % SEASONS_PER_YEAR]!;
  return {
    red: THREE.MathUtils.lerp(current[0], next[0], t),
    green: THREE.MathUtils.lerp(current[1], next[1], t),
    blue: THREE.MathUtils.lerp(current[2], next[2], t),
    frost: (season === 2 ? t : season === 3 ? 1 - t : 0) * (surface === "meadow" ? 0.38 : 0.76),
  };
}

export const meadowSeason = (tick: number) => seasonAt("meadow", seasonStep(tick));

function paint(mesh: THREE.Mesh, surface: Surface, step: number) {
  const attr = mesh.geometry.getAttribute("color") as THREE.BufferAttribute;
  if (!attr) return;
  let source = originals.get(attr);
  if (!source) {
    source = { rgb: new Float32Array(attr.array), step: -1 };
    originals.set(attr, source);
  }
  if (source.step === step) return;
  source.step = step;

  const { red, green, blue, frost } = seasonAt(surface, step);
  const { rgb } = source;
  const normal = mesh.geometry.getAttribute("normal");
  const pos = mesh.geometry.getAttribute("position");
  for (let i = 0; i < attr.count; i++) {
    const r = rgb[3 * i]!, g = rgb[3 * i + 1]!, b = rgb[3 * i + 2]!;
    if (surface === "meadow" && (pos.getY(i) < 0.32 || g <= r || g <= b)) continue;
    const ice = frost * Math.max(0, normal.getY(i)) ** 2;
    attr.setXYZ(i,
      THREE.MathUtils.lerp(r * red, 0.69, ice),
      THREE.MathUtils.lerp(g * green, 0.80, ice),
      THREE.MathUtils.lerp(b * blue, 0.92, ice));
  }
  attr.needsUpdate = true;
}

/** At most one buffer update per 11 simulated seconds. Always tint from the painted original. */
export function colourSeasons(tick: number, ground: TerrainRig, trees: InstancedForestLayer, paintGround = true) {
  const step = seasonStep(tick);
  if (paintGround) paint(ground.terrainMesh, "meadow", step);
  for (const tree of trees.canopyGroup.children) {
    const kind = tree.name.includes("-oak-") ? "oak" : tree.name.includes("-beech-") ? "beech" : "fir";
    paint(tree as THREE.Mesh, kind, step);
  }
}
