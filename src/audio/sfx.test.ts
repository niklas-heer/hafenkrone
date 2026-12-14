import { describe, expect, it } from "vitest";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import { peak, rms } from "./dsp.ts";
import { SFX_NAMES, SFX_SAMPLE_RATE, renderSfx, selectSfxFor, type SfxName } from "./sfx.ts";
import { energyAbove, isFinite32 } from "./testing/signal.ts";

const SR = SFX_SAMPLE_RATE;

function at(data: Float32Array, from: number, to: number): number {
  return rms(data, Math.round(from * SR), Math.round(to * SR));
}

/** Times (seconds) where loudness jumps sharply: hammer blows, clinks, knocks. */
function onsets(data: Float32Array, until: number): number[] {
  const frame = Math.round(0.005 * SR);
  const levels: number[] = [];
  for (let i = 0; i + frame <= Math.min(data.length, until * SR); i += frame) levels.push(rms(data, i, i + frame));
  const loudest = Math.max(...levels);
  const found: number[] = [];
  for (let k = 0; k < levels.length; k++) {
    const before = Math.max(levels[k - 1] ?? 0, levels[k - 2] ?? 0);
    if (levels[k]! > loudest * 0.25 && levels[k]! > before * 2.2) found.push((k * frame) / SR);
  }
  return found;
}

const cache = new Map<SfxName, Float32Array>();
function sfx(name: SfxName): Float32Array {
  let data = cache.get(name);
  if (!data) cache.set(name, (data = renderSfx(name, SR, 1)));
  return data;
}

describe("sound effects are tactile, round and click-free", () => {
  it("renders every effect cleanly: audible, unclipped, soft edges, no harsh hiss", () => {
    for (const name of SFX_NAMES) {
      const data = sfx(name);
      expect(isFinite32(data), name).toBe(true);
      expect(peak(data), name).toBeGreaterThan(0.2);
      expect(peak(data), name).toBeLessThanOrEqual(0.6 + 1e-6);
      expect(Math.abs(data[0]!), name).toBeLessThan(0.02);
      expect(Math.abs(data[data.length - 1]!), name).toBeLessThan(0.002);
      expect(energyAbove(data, SR, 6000), name).toBeLessThan(0.025);
    }
  });

  it("keeps the interface tap the quietest and shortest sound", () => {
    const tap = sfx("tap");
    for (const name of SFX_NAMES.filter((n) => n !== "tap")) {
      expect(peak(tap)).toBeLessThan(peak(sfx(name)));
      expect(tap.length).toBeLessThan(sfx(name).length);
    }
  });

  it("hammers a building together with three blows and a settling tail", () => {
    const build = sfx("build");
    expect(onsets(build, 0.42).length).toBeGreaterThanOrEqual(3);
    expect(at(build, 0.6, 1)).toBeGreaterThan(0.01);
  });

  it("lets demolition debris keep settling after the crash", () => {
    const data = sfx("demolish");
    const crash = at(data, 0.3, 0.45);
    expect(at(data, 0.8, 1.2)).toBeGreaterThan(crash * 0.05);
    expect(at(data, 0, 0.25)).toBeLessThan(crash);
  });

  it("rings metal longer than wood: coins and anvils shimmer, knocks are dry", () => {
    const ringRatio = (d: Float32Array, hitAt: number) => at(d, hitAt + 0.35, hitAt + 0.5) / at(d, hitAt, hitAt + 0.05);
    expect(ringRatio(sfx("select_anvil"), 0.26)).toBeGreaterThan(ringRatio(sfx("select_house"), 0.18) * 3);
  });

  it("gives every building its own select sound and falls back to the tap", () => {
    const types = Object.keys(BUILDING_DEFS);
    const names = types.map(selectSfxFor);
    expect(names.every((n) => n.startsWith("select_"))).toBe(true);
    expect(new Set(names).size).toBe(types.length);
    expect(selectSfxFor("unknown-building")).toBe("tap");
  });

  it("renders variants that differ slightly but repeat exactly per seed", () => {
    for (const name of ["build", "coin", "road", "select_water"] as const) {
      expect(renderSfx(name, SR, 2)).toEqual(renderSfx(name, SR, 2));
      expect(renderSfx(name, SR, 2)).not.toEqual(renderSfx(name, SR, 3));
    }
  });
});
