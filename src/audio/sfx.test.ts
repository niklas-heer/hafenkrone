import { describe, expect, it } from "vitest";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import { midiToHz, peak, rms } from "./dsp.ts";
import {
  SFX_NAMES,
  SFX_SAMPLE_RATE,
  SPEED_MIDI,
  renderSfx,
  selectSfxFor,
  speedCuePlan,
  speedSfxFor,
  type GameSpeed,
  type SfxName,
} from "./sfx.ts";
import { energyAbove, estimatePitch, isFinite32 } from "./testing/signal.ts";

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
    for (const name of ["tap", "rotate", "build", "coin", "road", "ship", "select_house", "select_water"] as const) {
      expect(renderSfx(name, SR, 2)).toEqual(renderSfx(name, SR, 2));
      expect(renderSfx(name, SR, 2)).not.toEqual(renderSfx(name, SR, 3));
    }
  });

  it("gives rotate a brief wooden turning glide into a soft detent", () => {
    expect(SFX_NAMES).toContain("rotate");
    const data = sfx("rotate");
    const seconds = data.length / SR;
    expect(seconds).toBeGreaterThan(sfx("tap").length / SR);
    expect(seconds).toBeLessThan(0.35);
    expect(peak(data)).toBeLessThan(peak(sfx("build")));
    const glide = at(data, 0, 0.06);
    const detent = at(data, 0.08, 0.12);
    const tail = at(data, 0.16, 0.22);
    expect(glide).toBeGreaterThan(0.005);
    expect(detent).toBeGreaterThan(glide * 2.5);
    expect(tail).toBeLessThan(detent * 0.15);
    expect(energyAbove(data, SR, 3500)).toBeLessThan(0.05);
  });

  it("keeps the most-heard foley warm and free of shrill upper-mid harshness", () => {
    for (const name of ["tap", "rotate", "build", "road", "ship", "upgrade", "select_harbor", "select_house"] as const) {
      expect(energyAbove(sfx(name), SR, 3500), name).toBeLessThan(0.06);
    }
    for (const name of ["coin", "select_market", "select_anvil", "select_orchard"] as const) {
      expect(energyAbove(sfx(name), SR, 3500), name).toBeLessThan(0.12);
    }
  });

  it("gives trade coins a warm shimmer and docking ships a bell, hull bump and creak", () => {
    const coin = sfx("coin");
    expect(at(coin, 0, 0.25)).toBeGreaterThan(0.04);
    expect(at(coin, 0.4, 0.65)).toBeGreaterThan(0.002);

    const ship = sfx("ship");
    expect(at(ship, 0, 0.45)).toBeGreaterThan(0.04);
    expect(at(ship, 0.65, 0.85)).toBeGreaterThan(0.04);
    expect(at(ship, 0.9, 1.8)).toBeGreaterThan(0.01);
  });
});

describe("game speed cues are short, gentle and tell the speed apart", () => {
  const speeds: GameSpeed[] = [0, 1, 2, 3];
  const pairs = speeds.flatMap((from) => speeds.filter((to) => to !== from).map((to) => [from, to] as const));
  const cue = (from: GameSpeed, to: GameSpeed) => sfx(speedSfxFor(from, to)!);
  const semitones = (hz: number, midi: number) => 12 * Math.log2(hz / midiToHz(midi));

  it("has a cue for every change and none for an unchanged or unknown speed", () => {
    expect(pairs).toHaveLength(12);
    for (const [from, to] of pairs) expect(SFX_NAMES).toContain(speedSfxFor(from, to));
    for (const s of speeds) expect(speedSfxFor(s, s)).toBeNull();
    expect(speedSfxFor(1, 4 as GameSpeed)).toBeNull();
    expect(speedCuePlan(2, 2)).toEqual([]);
  });

  it("keeps every cue to about a second or less and quieter than celebrations", () => {
    for (const [from, to] of pairs) {
      const data = cue(from, to);
      expect(data.length / SR).toBeLessThan(1.05);
      expect(peak(data)).toBeLessThan(peak(sfx("upgrade")));
    }
  });

  it("falls into pause and mirrors it rising on resume", () => {
    for (const s of [1, 2, 3] as const) {
      const pause = speedCuePlan(s, 0).map((n) => n.midi);
      const resume = speedCuePlan(0, s).map((n) => n.midi);
      expect(pause).toEqual([...pause].sort((a, b) => b - a));
      expect(resume).toEqual([...resume].sort((a, b) => a - b));
      expect(pause.at(-1)).toBe(SPEED_MIDI[0]);
      expect(resume[0]).toBe(SPEED_MIDI[0]);
      expect(pause[0]).toBe(SPEED_MIDI[s]);
      expect(resume.at(-1)).toBe(SPEED_MIDI[s]);
    }
    // Pause slows as it settles; resume quickens as it gets under way.
    const [a, b, c] = speedCuePlan(1, 0).map((n) => n.at);
    expect(c! - b!).toBeGreaterThan(b! - a!);
    const [d, e, f] = speedCuePlan(0, 1).map((n) => n.at);
    expect(f! - e!).toBeLessThan(e! - d!);
  });

  it("steps through each speed on the way and strikes the destination once per level", () => {
    for (const [from, to] of pairs.filter(([f, t]) => f > 0 && t > 0)) {
      const plan = speedCuePlan(from, to);
      const run = plan.filter((n) => !n.accent).map((n) => n.midi);
      const strikes = plan.filter((n) => n.accent);
      const step = to > from ? 1 : -1;
      expect(run).toEqual(Array.from({ length: Math.abs(to - from) }, (_, k) => SPEED_MIDI[(from + k * step) as GameSpeed]));
      expect(strikes).toHaveLength(to);
      expect(strikes.every((n) => n.midi === SPEED_MIDI[to])).toBe(true);
      expect(plan.every((n, i) => i === 0 || n.at > plan[i - 1]!.at)).toBe(true);
    }
    // Faster speeds strike more briskly.
    const gap = (to: GameSpeed) => {
      const s = speedCuePlan(1, to).filter((n) => n.accent);
      return s[1]!.at - s[0]!.at;
    };
    expect(gap(3)).toBeLessThan(gap(2));
    expect(SPEED_MIDI[1]).toBeLessThan(SPEED_MIDI[2]);
    expect(SPEED_MIDI[2]).toBeLessThan(SPEED_MIDI[3]);
  });

  it("sounds the planned notes: starts on the origin, lands in tune on the destination", () => {
    for (const [from, to] of pairs) {
      const data = cue(from, to);
      const plan = speedCuePlan(from, to);
      const last = plan.at(-1)!;
      const opening = estimatePitch(data, SR, 0.012, 0.06, 200, 1200);
      const landing = estimatePitch(data, SR, last.at + 0.03, 0.2, 200, 1200);
      expect(Math.abs(semitones(opening, plan[0]!.midi)), `${from}->${to} opening`).toBeLessThan(0.5);
      expect(Math.abs(semitones(landing, last.midi)), `${from}->${to} landing`).toBeLessThan(0.5);
    }
  });
});
