import { describe, expect, it } from "vitest";
import { createInitialState, stepSimulation } from "../engine/simulation.ts";
import { decide } from "../engine/neighborhood.ts";
import { encodeFrontierSeed } from "../engine/frontiers.ts";
import { CAMPAIGN_BASE } from "../engine/destinations.ts";
import { shippingAction } from "../engine/shipping.ts";
import { ISLANDS } from "../engine/voyages.ts";
import { activeTown, canVisit, decodeArchive, encodeArchive, selectTown, startArchive } from "./archive.ts";
import { MAX_ARCHIVE_BYTES } from "./rules.ts";

describe("island archive", () => {
  it("keeps decisions local when old islands join the council and share an archive", () => {
    const a = createInitialState(1492);
    const b = createInitialState(104729);
    const old = JSON.parse(encodeArchive(selectTown(startArchive(a), b)));
    old.version = 5;
    const migrated = decodeArchive(JSON.stringify(old))!;
    const [first, second] = migrated.towns;
    expect(first!.neighborhood).toBeUndefined();
    expect(second!.neighborhood).toBeUndefined();
    expect(decide(first!, "garden", 0)).toBe(true);
    expect(decide(second!, "garden", 1)).toBe(true);
    const loaded = decodeArchive(encodeArchive(migrated))!;
    expect(loaded.towns.map(t => t.neighborhood?.picks.garden[0]?.option)).toEqual([0, 1]);
    expect(loaded.towns.map(t => t.goods.wood)).toEqual([a.goods.wood, b.goods.wood - 6]);
  });

  it("keeps all five towns and one replaceable free island in a compact backup", () => {
    let a = startArchive(createInitialState(17));
    for (const { seed } of ISLANDS) {
      const town = createInitialState(seed);
      for (let i = 0; i < 150; i++) stepSimulation(town);
      town.stats.harborStage = 5;
      a = selectTown(a, town);
    }
    const seed = encodeFrontierSeed({ size: 96, shape: "delta", number: 1492 });
    a = selectTown(a, createInitialState(seed));
    expect(a.towns).toHaveLength(6);
    expect(a.progress.earned).toContain("crown");
    expect(canVisit(a, 17)).toBe(false);
    const raw = encodeArchive(a);
    expect(new TextEncoder().encode(raw).length).toBeLessThan(MAX_ARCHIVE_BYTES / 10);
    const copy = decodeArchive(raw)!;
    expect(copy).toEqual(a);
    expect(activeTown(copy).seed).toBe(seed);
    expect(activeTown(copy).tiles).toHaveLength(96 * 96);
  });

  it("protects the free slot, campaign cargo and permanent seals across all seven towns", () => {
    const free = createInitialState(encodeFrontierSeed({ size: 160, shape: "cape", number: 17 }));
    let archive = startArchive(free);
    for (const { seed } of ISLANDS) archive = selectTown(archive, createInitialState(seed));
    const campaign = createInitialState(CAMPAIGN_BASE + 9);
    campaign.stats.harborStage = 1;
    campaign.expedition = { stage: 2, paid: [13, 7], automatic: true, charter: "work" };
    expect(shippingAction(campaign, "build:jolle")).toBe(true);
    archive = selectTown(archive, campaign);
    const raw = encodeArchive(archive);
    expect(new TextEncoder().encode(raw).length).toBeLessThan(MAX_ARCHIVE_BYTES / 10);
    const copy = decodeArchive(raw)!;
    expect(copy.towns).toHaveLength(7);
    expect(activeTown(copy).shipping).toEqual(campaign.shipping);
    expect(activeTown(copy).expedition).toEqual(campaign.expedition);
    expect(activeTown(copy).buildings).toEqual(campaign.buildings);
    activeTown(copy).expedition!.stage = 5;
    const next = selectTown(copy, createInitialState(CAMPAIGN_BASE));
    const loaded = decodeArchive(encodeArchive(next))!;
    expect(loaded.seals).toEqual([9]);
    expect(loaded.towns).toHaveLength(7);
    expect(loaded.towns.some((s) => s.seed === free.seed)).toBe(true);
    expect(loaded.towns.some((s) => s.seed === campaign.seed)).toBe(false);
  });

  it("keeps seven densely paved towns below the cloud budget without losing road grades", () => {
    let archive = startArchive(createInitialState(encodeFrontierSeed({ size: 160, shape: "cape", number: 1492 })));
    for (const seed of [CAMPAIGN_BASE + 9, ...ISLANDS.map((i) => i.seed)])
      archive = selectTown(archive, createInitialState(seed));
    let count = 0;
    for (const town of archive.towns) {
      const segment = town.buildings.find((b) => b.type === "road")!;
      for (const tile of town.tiles) {
        if (tile.buildingId !== null || tile.terrain === "deep_water" || tile.terrain === "shallow_water") continue;
        tile.buildingId = town.nextBuildingId++;
        town.buildings.push({
          ...segment,
          id: tile.buildingId,
          x: tile.x,
          y: tile.y,
          roadKind: count++ % 2 ? "stone" : "dirt",
        });
      }
    }
    expect(count).toBeGreaterThan(15000);
    const raw = encodeArchive(archive);
    expect(new TextEncoder().encode(raw).length).toBeLessThan(MAX_ARCHIVE_BYTES);
    const loaded = decodeArchive(raw)!;
    for (const [i, town] of loaded.towns.entries()) {
      expect(town.buildings).toHaveLength(archive.towns[i]!.buildings.length);
      expect(town.buildings.at(-1)).toEqual(archive.towns[i]!.buildings.at(-1));
    }
  });

  it("preserves previously played towns even when switching from an old save", () => {
    const home = createInitialState();
    let a = startArchive(home);
    expect(canVisit(a, 104729)).toBe(true);
    expect(canVisit(a, 271828)).toBe(false);
    a = selectTown(a, createInitialState(104729));
    stepSimulation(activeTown(a));
    expect(home.tick).toBe(0);
    a = selectTown(a, home);
    expect(a.towns).toHaveLength(2);
    expect(a.towns[1]?.tick).toBe(1);
    a.progress.earned = ["fish", "order"];
    expect(canVisit(a, 271828)).toBe(true);
  });

  it("rejects broken, duplicate and unaddressable towns", () => {
    const data = JSON.parse(encodeArchive(startArchive(createInitialState())));
    const town = data.towns[0];
    for (const bad of [
      { ...data, active: 0 },
      { ...data, towns: [town, town] },
      { ...data, towns: [{ ...town, tiles: "!" + town.tiles.slice(1) }] },
      { ...data, towns: [] },
    ]) {
      expect(decodeArchive(JSON.stringify(bad))).toBeNull();
    }
  });
});
