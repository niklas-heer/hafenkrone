import { describe, expect, it } from "vitest";
import { BUILDING_DEFS } from "../src/engine/buildings.ts";
import { GUILDS } from "../src/engine/campaign.ts";
import { DISCOVERIES } from "../src/engine/discoveries.ts";
import { THREADS } from "../src/engine/neighborhood.ts";
import { isTarget } from "../src/recording/targets.ts";
import { actions } from "../src/recording/types.ts";
import { parsePacket } from "./packet.ts";

const HOURS_48 = 172_800_000;
const ID = "3f2b8c1e-9d47-4a6b-8e21-5c0d7f9a1b34";
type Fields = Record<string, unknown>;
const event = (patch: Fields = {}): Fields => ({ at: 100, tick: 5, action: "place", ...patch });
const stats = (patch: Fields = {}): Fields => ({
  id: ID, elapsed: 1000, visible: 900, active: 800, playing: 700, stage: 1, tick: 50, population: 12,
  layout: "phone", mode: "cozy", counts: { place: 2, pan: 0 }, last: "place", build: "index-B_4x9", ...patch,
});
const packet = (patch: Fields = {}): Fields => ({ version: 1, seq: 1, stats: stats(), events: [event()], ...patch });

const ok = (value: unknown) => parsePacket(JSON.parse(JSON.stringify(value))) !== null;
const okStats = (patch: Fields) => ok(packet({ stats: stats(patch), events: [] }));
const okEvent = (patch: Fields) => ok(packet({ events: [event(patch)] }));

describe("recording targets", () => {
  it("covers the game's buildings, goods, research and council threads", () => {
    const names = [...Object.keys(BUILDING_DEFS), ...GUILDS, ...DISCOVERIES.map((d) => d.id), ...THREADS, "flour"];
    expect(names.filter((name) => !isTarget(name))).toEqual([]);
  });

  it("refuses private dialogs, free text and inherited names", () => {
    for (const bad of ["account", "saves", "", " ", "Market", "my island", "constructor", "__proto__", null, 1, ["market"]])
      expect(isTarget(bad), String(bad)).toBe(false);
  });
});

describe("parsePacket", () => {
  it("returns a complete packet unchanged", () => {
    const full = packet({
      stats: stats({ lastTarget: "house", counts: Object.fromEntries(actions.map((a) => [a, 1])) }),
      events: [event({ target: "house", input: "touch", x: 0, y: 255, value: -3 })],
    });
    expect(parsePacket(full)).toEqual(full);
    expect(ok(packet({ events: [] }))).toBe(true);
    expect(okStats({ counts: {} })).toBe(true);
  });

  it("accepts frame rates from newer games and still reads older ones without them", () => {
    const pace = { time: 60_000, frames: 1500, slow: 900, clock: 60_100, dpr: 200, drawn: 150, quality: 0, graphics: "webgpu" };
    expect(okStats({ pace })).toBe(true);
    expect(okStats({ pace: { ...pace, drawn: undefined, quality: undefined } })).toBe(true);
    expect(okStats({ pace: { ...pace, quality: 5 } })).toBe(true);
    expect(okStats({})).toBe(true);
    for (const bad of [
      null, 5, {}, { ...pace, time: undefined }, { ...pace, slow: 60_001 }, { ...pace, frames: 1.5 }, { ...pace, clock: -1 },
      { ...pace, dpr: 0 }, { ...pace, quality: 6 }, { ...pace, graphics: "My GPU 3000" }, { ...pace, gpu: "x" },
    ]) expect(okStats({ pace: bad }), JSON.stringify(bad)).toBe(false);
  });

  it("rejects values that are not packets", () => {
    for (const bad of [null, undefined, 1, "{}", [], {}, [packet()]]) expect(parsePacket(bad)).toBeNull();
  });

  it("rejects unknown fields at every level", () => {
    expect(ok(packet({ name: "x" }))).toBe(false);
    expect(okStats({ email: "x" })).toBe(false);
    expect(okStats({ counts: { place: 1, typed: 1 } })).toBe(false);
    expect(okEvent({ text: "x" })).toBe(false);
    const polluted = JSON.stringify(packet()).replace("{", '{"__proto__":{},');
    expect(parsePacket(JSON.parse(polluted))).toBeNull();
  });

  it("rejects a packet with any required field missing", () => {
    for (const key of Object.keys(packet())) expect(ok(packet({ [key]: undefined })), key).toBe(false);
    for (const key of Object.keys(stats())) expect(okStats({ [key]: undefined }), key).toBe(false);
    for (const key of Object.keys(event())) expect(okEvent({ [key]: undefined }), key).toBe(false);
  });

  it.each([
    ["seq", 1, 1_000_000, (seq: unknown) => ok(packet({ seq }))],
    ["stage", 0, 5, (stage: unknown) => okStats({ stage })],
    ["stats tick", 0, 1e10, (tick: unknown) => okStats({ tick })],
    ["elapsed", 0, HOURS_48, (elapsed: unknown) => okStats({ elapsed, visible: 0, active: 0, playing: 0 })],
    ["visible", 800, HOURS_48, (visible: unknown) => okStats({ visible, elapsed: HOURS_48 })],
    ["active", 0, 900, (active: unknown) => okStats({ active })],
    ["playing", 0, 900, (playing: unknown) => okStats({ playing })],
    ["count", 0, 1e7, (place: unknown) => okStats({ counts: { place } })],
    ["at", 0, 1000, (at: unknown) => okEvent({ at })],
    ["event tick", 0, 1e10, (tick: unknown) => okEvent({ tick })],
    ["x", 0, 255, (x: unknown) => okEvent({ x })],
    ["y", 0, 255, (y: unknown) => okEvent({ y })],
    ["value", -2_147_483_647, 2_147_483_647, (value: unknown) => okEvent({ value })],
  ] as const)("keeps %s an integer from %d to %d", (_name, min, max, accepts) => {
    expect([min, max].map(accepts)).toEqual([true, true]);
    for (const bad of [min - 1, max + 1, min + 0.5, String(min), null, true]) expect(accepts(bad), String(bad)).toBe(false);
  });

  it("does not accept more time in the foreground than the session lasted", () => {
    expect(okStats({elapsed:899,visible:900})).toBe(false);
  });

  it("limits events to 80 in chronological order", () => {
    const at = (...times: number[]) => ok(packet({ events: times.map((t) => event({ at: t })) }));
    expect(at(0, 5, 5, 1000)).toBe(true);
    expect(at(6, 5)).toBe(false);
    expect(at(...Array<number>(80).fill(1))).toBe(true);
    expect(at(...Array<number>(81).fill(1))).toBe(false);
    expect(ok(packet({ events: {} }))).toBe(false);
    expect(ok(packet({ events: [null] }))).toBe(false);
  });

  it("accepts only a version 4 UUID and a URL-safe build", () => {
    for (const id of [ID.toUpperCase(), ID.replace("-4a6b", "-1a6b"), ID.replace("-8e21", "-ce21"), `${ID}\n`, "", 4])
      expect(okStats({ id }), String(id)).toBe(false);
    for (const build of ["abcde", "a".repeat(24)]) expect(okStats({ build })).toBe(true);
    for (const build of ["abcd", "a".repeat(25), "abc/de", "abcde\n", "äbcde", 12345]) expect(okStats({ build })).toBe(false);
  });

  it("accepts only known words", () => {
    expect(ok(packet({ version: 2 }))).toBe(false);
    for (const word of ["hello", "account", "constructor", ["place"]]) {
      for (const key of ["layout", "mode", "last", "lastTarget"]) expect(okStats({ [key]: word }), key).toBe(false);
      for (const key of ["action", "target", "input"]) expect(okEvent({ [key]: word }), key).toBe(false);
    }
  });
});
