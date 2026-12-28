import { expect, it } from "vitest";
import { parsePacket } from "../../worker/packet.ts";
import { validWorld } from "../../worker/recordings.ts";
import { createInitialState } from "../engine/simulation.ts";
import { setTradeRule } from "../engine/trade.ts";
import { activeTown, decodeArchive } from "../account/archive.ts";
import { PlaySession } from "./session.ts";
import { captureTown } from "./recorder.ts";

const state = createInitialState(1492);

it("distinguishes time with input, paused time, background and a running island", () => {
  const session = new PlaySession(100, "phone", "local");
  session.advance(100, true, true);
  session.note(0, "start", "system", "play");
  session.advance(90100, true, false);
  session.note(100, "speed", "touch", undefined, undefined, 0);
  session.advance(100100, false, false);
  session.note(100, "hidden", "system");
  session.advance(250100, true, true);
  session.note(100, "return", "system");
  session.advance(251100, true, true);
  const packet = session.packet(state);
  expect(packet.stats).toMatchObject({
    elapsed: 251000,
    visible: 101000,
    playing: 91000,
    active: 70000,
    last: "speed",
  });
  expect(parsePacket(packet)).toBe(packet);
  expect(session.packet(state)).toMatchObject({
    seq: 2,
    events: [],
    stats: { counts: { start: 1, speed: 1, hidden: 1, return: 1 } },
  });
});

it("carries frame rates only when the island has run", () => {
  const session = new PlaySession(0, "phone", "local");
  const pace = { time: 5000, frames: 120, slow: 0, clock: 4990, dpr: 300, graphics: "webgl" as const };
  expect(session.packet(state)).not.toHaveProperty("stats.pace");
  const packet = session.packet(state, pace);
  expect(packet.stats.pace).toEqual(pace);
  expect(parsePacket(packet)).toBe(packet);
});

it("marks repeats on one tile and quick reversals without labelling other tiles as mistakes", () => {
  const session = new PlaySession(0, "portrait", "local");
  const pos = { x: 2, y: 4 };
  session.note(0, "preview", "touch", "house", pos);
  session.note(0, "preview", "touch", "house", { x: 1, y: 4 });
  session.advance(500, true, false);
  session.note(1, "preview", "touch", "house", { x: 1, y: 4 });
  session.note(1, "cancel", "touch", "house");
  session.note(1, "place", "touch", "house", pos);
  session.note(1, "demolish", "touch", "house", { x: 2, y: 5 });
  session.advance(3000, true, true);
  session.note(2, "demolish", "touch", "house", pos);
  const p = session.packet(state);
  expect(p.events.map((e) => e.action)).toEqual([
    "preview",
    "preview",
    "repeat",
    "preview",
    "undo",
    "cancel",
    "place",
    "demolish",
    "demolish",
  ]);
  expect(parsePacket(p)).toBe(p);
});

it("caps unsent history and omits text, invalid tiles and non-integer values", () => {
  const session = new PlaySession(0, "desktop", "local");
  for (let i = 0; i < 555; i++) session.note(i, "inspect", "mouse", "private words", { x: -1, y: 0 }, 1.5);
  expect(session.queued).toBeLessThanOrEqual(320);
  const p = session.packet(state);
  expect(p.stats.counts.inspect).toBe(555);
  expect(p.events).toHaveLength(80);
  expect(JSON.stringify(p)).not.toContain("private");
  expect(p.events.find((e) => e.action === "inspect")).toEqual({
    at: 0,
    action: "inspect",
    tick: expect.any(Number),
    input: "mouse",
  });
  expect(parsePacket(p)).toBe(p);
});

it("captures a playable town without notices and refuses arbitrary text", () => {
  const archive = captureTown({ ...state, notices: [{ text: "private notice" } as any] });
  expect(validWorld(archive)).toBe(true);
  expect(archive).not.toContain("private");
  const town = activeTown(decodeArchive(archive)!);
  expect(town.seed).toBe(state.seed);
  expect(town.buildings).toEqual(state.buildings);
  expect(() => captureTown({ ...state, extra: "my personal notes" } as any)).toThrow();
  expect(validWorld(archive.replace('"towns":', '"extra":"my personal notes","towns":'))).toBe(false);
});

it("counts a repeated blocked preview once and keeps the reason for the last refusal", () => {
  const session = new PlaySession(0, "phone", "local");
  for (const time of [1, 205]) {
    session.advance(time, true, true);
    session.note(0, "preview", "touch", "house", { x: 1, y: 2 });
    session.note(0, "reject", "touch", "occupied", { x: 1, y: 2 });
  }
  expect(session.packet(state).stats).toMatchObject({
    last: "reject",
    lastTarget: "occupied",
    counts: { repeat: 1, reject: 2, preview: 2 },
  });
});

it("shares merchant rules with a town and keeps automatic trades apart from the player's actions", () => {
  const town = createInitialState(1492);
  setTradeRule(town, "tools", "buy", 20);
  setTradeRule(town, "cloth", "sell", 40);
  const archive = captureTown(town);
  expect(validWorld(archive)).toBe(true);
  expect(activeTown(decodeArchive(archive)!).trader.rules).toEqual(town.trader.rules);

  const session = new PlaySession(0, "phone", "local");
  session.note(1, "trade", "touch", "wood", undefined, -37);
  session.note(2, "open", "touch", "trader");
  session.note(3, "trade", "system", "tools", undefined, 8);
  const packet = session.packet(town);
  expect(packet.events.map((e) => [e.action, e.input, e.target, e.value])).toEqual([
    ["trade", "touch", "wood", -37],
    ["open", "touch", "trader", undefined],
    ["trade", "system", "tools", 8],
  ]);
  expect(packet.stats).toMatchObject({ last: "open", lastTarget: "trader", counts: { trade: 2 } });
  expect(parsePacket(packet)).toBe(packet);
});

it("tells a moved road end from a new route and still counts both as a checked spot", () => {
  const session = new PlaySession(0, "landscape", "local");
  for (const target of ["road", "road_start", "road_end"]) session.note(1, "preview", "touch", target, { x: 4, y: 7 });
  const packet = session.packet(state);
  expect(packet.events.map((e) => e.target)).toEqual(["road", "road_start", "road_end"]);
  expect(packet.stats.counts).toEqual({ preview: 3 });
  expect(parsePacket(packet)).toBe(packet);
});
