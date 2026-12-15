import { describe, it, expect } from "vitest";
import { activeTown, decodeArchive } from "../account/archive.ts";
import { TIER_CONFIGS } from "../engine/buildings.ts";
import { getBuildingAccessTiles } from "../engine/pathfinding.ts";
import { stepSimulation } from "../engine/simulation.ts";
import {
  generate,
  scenarioFile,
  scenarioKind,
  restore,
  snapshot,
  inject,
  DEFAULT_SEED,
} from "./scenarios.ts";
import { tutorialStep } from "../ui/start.ts";

describe("shared lab scenarios", () => {
  it("can finish the first commission in the classic campaign example", () => {
    const s = generate("campaign", undefined, "classic");
    expect(s.expedition?.stage).toBe(1);
    expect(s.expedition?.charter).toBe("work");
  });

  it("uses the actual starter seed, archive reader and tutorial", () => {
    const base = generate("fresh");
    expect([base.seed, base.mapWidth, base.tick]).toEqual([DEFAULT_SEED, 128, 0]);
    const raw = scenarioFile("tutorial");
    expect(raw).toBe(scenarioFile("tutorial"));
    expect(restore(raw).meta.tutorial).toBe(true);
    expect(tutorialStep(activeTown(decodeArchive(raw)!))?.type).toBe("fishery");
  });
  it("replays the same event, camera and ticks after a snapshot", () => {
    const { archive, meta } = restore(scenarioFile("festival"));
    const s = activeTown(archive);
    expect(s.stats.harborStage).toBe(5);
    expect(s.stats.festivals).toBe(1);
    const id = s.buildings.find((b) => b.type === "woodcutter")!.id;
    const camera = { targetX: 31, targetZ: 38, yaw: 1, distance: 11, pitchOffset: 0.1 };
    inject(s, "crisis");
    const raw = snapshot(archive, { ...meta, camera, selected: id });
    const replay = () => {
      const copy = restore(raw);
      expect(copy.meta).toMatchObject({ camera, selected: id });
      const state = activeTown(copy.archive);
      expect(state.buildings.find((b) => b.id === id)?.paused).toBe(true);
      inject(state, "drought");
      for (let i = 0; i < 60; i++) stepSimulation(state);
      expect(state.droughtTicksRemaining).toBe(40);
      return snapshot(copy.archive, copy.meta);
    };
    expect(replay()).toBe(replay());
  });
  it("preserves the synthetic workload through the player codec", () => {
    const s = activeTown(restore(scenarioFile("city")).archive);
    expect(s.buildings.filter((b) => b.type !== "road").length).toBeGreaterThan(300);
    expect(s.carts.length).toBe(30);
    expect(s.nextCartId).toBeGreaterThan(Math.max(...s.carts.map((c) => c.id)));
    expect(scenarioKind("city")).toBe("synthetic");
    expect(scenarioKind("crisis")).toBe("fault injection");
  });
  it("houses the district population on actual streets after loading a snapshot", () => {
    const town = activeTown(restore(scenarioFile("district")).archive);
    expect(scenarioKind("district")).toBe("synthetic");
    const homes = town.buildings.filter(b => b.type === "house");
    const roads = new Set(town.buildings.filter(b => b.type === "road").map(b => b.y * town.mapWidth + b.x));
    expect(homes.reduce((sum, b) => sum + b.residents, 0)).toBe(10_000);
    for (const home of homes) {
      expect(home.residents).toBeLessThanOrEqual(TIER_CONFIGS[home.tier].maxResidents);
      expect(getBuildingAccessTiles(town, home).some(p => roads.has(p.y * town.mapWidth + p.x))).toBe(true);
    }
  });
  it("rejects foreign inputs and ignores malformed optional view settings", () => {
    expect(() => restore("{}")).toThrow();
    expect(() => generate("fresh", -1)).toThrow();
    const raw = JSON.parse(scenarioFile("fresh"));
    raw.lab.camera = { distance: -10 };
    expect(restore(JSON.stringify(raw)).meta.camera).toBeUndefined();
  });
});
