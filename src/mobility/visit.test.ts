import { expect, it } from "vitest";
import { Mobility } from "../engine/mobility.ts";
import { createInitialState } from "../engine/simulation.ts";
import { PEOPLE } from "../i18n/neighbors.ts";
import { generateResidentAppearance, walkerSeed } from "../render/residentAppearance.ts";
import { StreetRuntime } from "./runtime.ts";
import type { StreetFrame } from "./types.ts";
import { StreetVisit } from "./visit.ts";

it("names a walker to fit the figure on the street", () => {
  const seen = new Set<boolean>();
  for (let home = 1; home <= 24; home++) {
    const town = createInitialState(1492, 36);
    const runtime = new StreetRuntime(() => {});
    runtime.economy = new Mobility(town);
    runtime.day = {
      routines: new Uint32Array([home, home, home, 1, 0, 10, 20, 30, 40, 50]),
      frames: [], arrivals: [], size: 1, unserved: 0, wait: 0,
      counts: { working: new Int32Array(), shopping: new Int32Array() },
    };
    runtime.economy.plan(runtime.day);
    const cam = { targetX: 18, targetZ: 18, yaw: 0, distance: 18, pitchOffset: 0 };
    const visit = new StreetVisit(cam, runtime);
    visit.update(town, cam, { walkers: new Float32Array([0, 18, 18, 18, 19]), slot: 1, fraction: 0, cartFraction: 0 });
    const woman = generateResidentAppearance(walkerSeed(town.seed, home, 1), 1).headStyle === 2;
    seen.add(woman);
    expect((woman ? PEOPLE.kin.women : PEOPLE.kin.men).some((name) => visit.getView(true).title.includes(name)), visit.getView(true).title).toBe(true);
  }
  expect(seen.size).toBe(2);
});

it("faces a walker on an open road and holds the angle when they turn", () => {
  const town = createInitialState(1492, 36);
  for (const tile of town.tiles) {
    tile.terrain = "grass";
    tile.buildingId = null;
  }
  const runtime = new StreetRuntime(() => {});
  runtime.economy = new Mobility(town);
  runtime.day = {
    routines: new Uint32Array([1, 2, 3, 0, 0, 10, 20, 30, 40, 50]),
    frames: [], arrivals: [], size: 1, unserved: 0, wait: 0,
    counts: { working: new Int32Array(), shopping: new Int32Array() },
  };
  runtime.economy.plan(runtime.day);
  const cam = {targetX: 18, targetZ: 18, yaw: Math.PI, distance: 18, pitchOffset: 0};
  const visit = new StreetVisit(cam, runtime);
  const frame: StreetFrame = {
    walkers: new Float32Array([0, 18, 18, 18, 19]), slot: 1, fraction: .5, cartFraction: 0,
  };
  visit.update(town, cam, frame);
  expect(frame.focus).toEqual({ x: 18, z: 18.5, walkerId: 0 });
  expect(Math.cos(cam.yaw)).toBeGreaterThan(.9);
  const yaw = cam.yaw;
  frame.walkers.set([0, 18, 19, 19, 19]);
  frame.slot = 2;
  visit.update(town, cam, frame);
  expect(cam.yaw).toBe(yaw);
  expect(frame.focus).toEqual({ x: 18.5, z: 19, walkerId: 0 });
  expect(visit.origin.yaw).toBe(Math.PI);
});
