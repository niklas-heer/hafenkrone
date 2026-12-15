import { describe, expect, it } from "vitest";
import { encodeArchive, selectTown, startArchive } from "../src/account/archive.ts";
import type { ProgressSample } from "../src/account/insights.ts";
import { ARCHIVE_VERSION } from "../src/account/rules.ts";
import { BUILDING_DEFS } from "../src/engine/buildings.ts";
import { CAMPAIGN_BASE, DESTINATIONS, STAGES } from "../src/engine/destinations.ts";
import { DISCOVERIES, normalizeDiscoveries } from "../src/engine/discoveries.ts";
import { MODES } from "../src/engine/economyMode.ts";
import { getHarborStage } from "../src/engine/harbor.ts";
import { createShipping, shippingSummary } from "../src/engine/shipping.ts";
import { computeEconomySummary, createInitialState } from "../src/engine/simulation.ts";
import { AMBITIONS, PROJECTS, WORKS } from "../src/engine/story.ts";
import type { Building, BuildingType, GameState } from "../src/engine/types.ts";
import { worksBuilt } from "../src/engine/works.ts";
import { summarize } from "./progress.ts";

const SAMPLE_KEYS: (keyof ProgressSample)[] = [
  "seed",
  "mode",
  "tick",
  "islands",
  "population",
  "peak",
  "homes",
  "buildings",
  "gold",
  "stage",
  "festivals",
  "honors",
  "works",
  "voyages",
  "discoveries",
  "seals",
  "letters",
  "shortages",
];

function makeBuilding(id: number, type: BuildingType, patch: Partial<Building> = {}): Building {
  return {
    id,
    type,
    x: 10,
    y: 10,
    buildProgress: 100,
    inputBuffer: 0,
    outputBuffer: 0,
    productionProgress: 0,
    efficiency: 1,
    tier: 1,
    residents: 0,
    satisfaction: 75,
    upgradeProgress: 0,
    onFire: false,
    fireTicks: 0,
    sick: false,
    sickTicks: 0,
    paused: false,
    ...patch,
  };
}

function minimalTown(patch: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 3,
    seed: 1492,
    tick: 500,
    gold: 1200,
    goods: { fish: 10, wood: 20, tools: 8, cloth: 5 },
    buildings: [{ id: 1, type: "kontor", x: 10, y: 10 }],
    stats: { peakPopulation: 0, harborStage: 0 },
    ...patch,
  };
}

function minimalArchive(townPatch: Record<string, unknown> = {}, archivePatch: Record<string, unknown> = {}) {
  const town = minimalTown(townPatch);
  return {
    version: ARCHIVE_VERSION,
    active: town.seed,
    towns: [town],
    ...archivePatch,
  };
}

describe("worker/progress summarize", () => {
  it("projects a real multi-island packed archive and matches engine calculations", () => {
    const home = createInitialState(1492, 64, "classic");
    home.tick = 4800;
    home.gold = 9450;
    home.goods.fish = 12;
    home.goods.wood = 25;
    home.goods.tools = 14;
    home.goods.cloth = 9;
    let id = home.nextBuildingId;
    home.buildings.push(
      makeBuilding(id++, "house", { tier: 1, residents: 8 }),
      makeBuilding(id++, "house", { tier: 2, residents: 14 }),
      makeBuilding(id++, "house", { tier: 3, residents: 22 }),
      // Burning finished house: still counts as a home, excluded from live population.
      makeBuilding(id++, "house", { tier: 2, residents: 10, onFire: true }),
      // Under-construction house: counts as a building, excluded from finished homes and population.
      makeBuilding(id++, "house", { tier: 1, residents: 2, buildProgress: 45 }),
      makeBuilding(id++, "woodcutter"),
      makeBuilding(id++, "road", { roadKind: "stone" }),
    );
    home.nextBuildingId = id;
    home.stats.peakPopulation = 60;
    home.stats.harborStage = 5;
    home.stats.festivals = 4;
    home.discoveries = ["tutors", "archives", "depots"];
    home.shipping = { ...createShipping(home), voyages: 17 };
    home.story = {
      firsts: { family: { tick: 120, building: 1 } },
      honors: { garden: 1200, craft: 2400, study: 3600 },
      works: { garden: 2, quay: 1, academy: 3 },
      neighbors: [
        { home: 10, path: 0, opened: 500 },
        { home: 11, path: 1, opened: 900 },
        { home: 12, path: 0 }, // unopened
        { home: 13, opened: 1000 }, // missing path
        { home: null, path: 1, opened: 1200 },
        { home: 14, path: 0, opened: 4800 },
      ],
    };

    const second = createInitialState(104729, 64, "cozy");
    const campaign = createInitialState(CAMPAIGN_BASE + 9, 64, "challenge");
    campaign.expedition = { stage: STAGES, paid: [0, 0], automatic: false, charter: "work" };

    let archive = startArchive(second);
    archive = selectTown(archive, campaign);
    archive = selectTown(archive, home);
    archive.seals = [0, 3, 9];

    const packed: unknown = JSON.parse(encodeArchive(archive));
    const sample = summarize(packed);
    expect(sample).not.toBeNull();

    const econ = computeEconomySummary(home);
    expect(sample).toEqual({
      seed: 1492,
      mode: "classic",
      tick: 4800,
      islands: 3,
      population: econ.totalPopulation, // 8 + 14 + 22 = 44
      peak: 60,
      homes: 4,
      buildings: home.buildings.filter((b) => b.type !== "road").length,
      gold: 9450,
      stage: getHarborStage(home),
      festivals: 4,
      honors: 3,
      works: worksBuilt(home),
      voyages: shippingSummary(home).voyages,
      discoveries: normalizeDiscoveries(home.discoveries).length,
      seals: 3,
      letters: 4,
      shortages: [],
    });
    expect(Object.keys(sample!).sort()).toEqual([...SAMPLE_KEYS].sort());
  });

  it("counts an unrecorded completed campaign town toward seals without double-counting", () => {
    const campaign: GameState = createInitialState(CAMPAIGN_BASE + 12, 64);
    campaign.expedition = { stage: STAGES, paid: [0, 0], automatic: false, charter: "sail" };
    // startArchive does not call recordVictory yet; summarize still counts the finished mission.
    const packed = JSON.parse(encodeArchive(startArchive(campaign)));
    expect(packed.seals).toBeUndefined();
    expect(summarize(packed)?.seals).toBe(1);

    packed.seals = [12, 12, 42];
    expect(summarize(packed)?.seals).toBe(2);
  });

  it("stays in sync with engine building types, modes, ambitions, works, discoveries and neighbor slots", () => {
    const nonRoadTypes = (Object.keys(BUILDING_DEFS) as BuildingType[]).filter((t) => t !== "road");
    const buildings: unknown[] = [
      ...nonRoadTypes.map((type, i) => ({ id: i + 1, type, x: 1, y: 1 })),
      [900, 1, 1],
      [901, 2, 1, "stone"],
      { id: 902, type: "road", x: 3, y: 1, satisfaction: 50 },
    ];
    const archive = minimalArchive({
      tick: 1000,
      buildings,
      stats: { harborStage: 5, peakPopulation: 0 },
      discoveries: DISCOVERIES.map((d) => d.id),
      story: {
        honors: Object.fromEntries(AMBITIONS.map((k, i) => [k, i * 10])),
        works: Object.fromEntries(WORKS.map((k) => [k, 3])),
        neighbors: PROJECTS.map((_, i) => ({ home: i + 1, path: (i % 2) as 0 | 1, opened: i * 10 })),
      },
    });

    const sample = summarize(archive)!;
    expect(sample.buildings).toBe(nonRoadTypes.length);
    expect(sample.honors).toBe(AMBITIONS.length);
    expect(sample.works).toBe(WORKS.length * 3);
    expect(sample.discoveries).toBe(DISCOVERIES.length);
    expect(sample.letters).toBe(PROJECTS.length);

    for (const mode of MODES) {
      expect(summarize(minimalArchive({ mode }))?.mode).toBe(mode);
    }
    expect(summarize(minimalArchive({ mode: undefined }))?.mode).toBe("legacy");
    expect(summarize(minimalArchive({ mode: "custom" }))?.mode).toBe("legacy");
  });

  it("reports only meaningful shortages in canonical order", () => {
    // Fresh island with no homes: cloth=0 and fish=0 are not shortages yet.
    expect(
      summarize(minimalArchive({ goods: { fish: 0, wood: 10, tools: 5, cloth: 0 } }))?.shortages,
    ).toEqual([]);

    // Tier-1 settlement: fish shortage counts, cloth=0 does not.
    expect(
      summarize(
        minimalArchive({
          buildings: [
            { id: 1, type: "kontor" },
            { id: 2, type: "house", residents: 6 },
            // Unfinished tier-2 house does not trigger cloth demand yet.
            { id: 3, type: "house", tier: 2, buildProgress: 60, residents: 2 },
          ],
          goods: { fish: 0, wood: 10, tools: 5, cloth: 0 },
        }),
      )?.shortages,
    ).toEqual(["fish"]);

    // Tier-2+ settlement with all four empty reports canonical order.
    expect(
      summarize(
        minimalArchive({
          buildings: [
            { id: 1, type: "kontor" },
            { id: 2, type: "house", tier: 2, residents: 10 },
          ],
          goods: { fish: 0, wood: -2, tools: Number.NaN, cloth: 0 },
        }),
      )?.shortages,
    ).toEqual(["fish", "wood", "tools", "cloth"]);
  });

  it("returns null without throwing on malformed archives and hostile JS values", () => {
    const badInputs: unknown[] = [
      null,
      undefined,
      0,
      "archive",
      [],
      {},
      { version: 0, active: 1492, towns: [minimalTown()] },
      { version: ARCHIVE_VERSION + 1, active: 1492, towns: [minimalTown()] },
      { version: 1.5, active: 1492, towns: [minimalTown()] },
      { version: ARCHIVE_VERSION, active: Number.NaN, towns: [minimalTown()] },
      { version: ARCHIVE_VERSION, active: 2 ** 32, towns: [minimalTown({ seed: 2 ** 32 })] },
      { version: ARCHIVE_VERSION, active: 1492, towns: [] },
      {
        version: ARCHIVE_VERSION,
        active: 1492,
        towns: Array.from({ length: 8 }, (_, i) => minimalTown({ seed: 1492 + i })),
      },
      { version: ARCHIVE_VERSION, active: 1492, towns: [minimalTown(), minimalTown()] },
      { version: ARCHIVE_VERSION, active: 9999, towns: [minimalTown()] },
      minimalArchive({ version: 2 }),
      minimalArchive({ version: 4 }),
      minimalArchive({ buildings: "not-an-array" }),
      minimalArchive({ buildings: new Array(256 * 256 + 1) }),
      minimalArchive({ goods: null }),
      minimalArchive({ gold: Number.POSITIVE_INFINITY }),
      {
        get version() {
          throw new Error("hostile getter");
        },
      },
      new Proxy(
        {},
        {
          get() {
            throw new Error("hostile proxy");
          },
        },
      ),
    ];

    for (const input of badInputs) {
      expect(() => summarize(input)).not.toThrow();
      expect(summarize(input)).toBeNull();
    }
  });

  it("bounds hostile values, enforces prerequisites/invariants, and leaks no raw fields", () => {
    const proto = { garden: 10, quay: 3, fish: 999, wood: 999, tools: 999, cloth: 999 };
    const hostileGoods = Object.create(proto) as Record<string, unknown>;
    hostileGoods.fish = 5;
    hostileGoods.wood = 5;
    hostileGoods.tools = 5;
    hostileGoods.cloth = 5;

    const hostileWorks = Object.create(proto) as Record<string, unknown>;
    hostileWorks.garden = 99;
    hostileWorks.academy = 2;
    hostileWorks.evil = 3;

    const hostileArchive = minimalArchive(
      {
        seed: -0,
        mode: "<script>alert(1)</script>",
        tick: Number.POSITIVE_INFINITY,
        gold: 1e30,
        goods: hostileGoods,
        extraSecret: "do-not-leak",
        buildings: [
          { id: 1, type: "kontor", note: "raw" },
          { id: 1, type: "house", residents: 20 }, // duplicate id
          { id: 2, type: "kontor" }, // duplicate kontor
          { id: 3, type: "evil_building", residents: 20 }, // unknown type
          { id: -4, type: "house", residents: 20 }, // invalid id
          { id: 5, type: "house", residents: 999, tier: 9 }, // residents clamped to 24, tier falls back to 1
          { id: 6, type: "house", residents: -10 },
          { id: 7, type: "road" },
          [8, 1, 2, "stone"],
        ],
        stats: {
          peakPopulation: 1e12,
          harborStage: 4.9, // floors to 4 -> honors must be 0
          festivals: 1e12,
        },
        shipping: { voyages: 1e12, ships: [{ id: 1, name: "secret" }] },
        // Missing prerequisites ("stars" needs tutors->archives; "markets" needs forestry->craft) + duplicates + noise.
        discoveries: ["stars", "markets", "tutors", "tutors", "unknown", ...new Array(200).fill("depots")],
        story: {
          honors: { garden: 0, trade: 0, evil: 0 },
          works: hostileWorks,
          neighbors: [
            { home: 5, path: 0, opened: 0 },
            { home: 5, path: 2, opened: 0 }, // invalid path
            { home: 5, path: 1, opened: 50 }, // > tick (tick fell back to 0)
            { home: 5, path: 0, opened: -1 },
            { home: 5, path: 1, opened: 0 },
            { home: 5, path: 0, opened: 0 },
            { home: 5, path: 0, opened: 0 }, // 7th entry beyond 6 slots
          ],
        },
      },
      {
        seals: [-1, DESTINATIONS, 1.5, "5", 7, 7, ...new Array(300).fill(9)],
        rawMeta: "should-not-appear",
      },
    );

    const sample = summarize(hostileArchive)!;
    expect(sample).not.toBeNull();
    expect(Object.is(sample.seed, 0)).toBe(true);
    expect(sample.mode).toBe("legacy");
    expect(sample.tick).toBe(0);
    expect(sample.gold).toBe(1_000_000_000);
    expect(sample.buildings).toBe(3); // kontor + houses 5 & 6
    expect(sample.homes).toBe(2);
    expect(sample.population).toBe(24);
    expect(sample.peak).toBe(128 * 128 * 24);
    expect(sample.stage).toBe(4);
    expect(sample.festivals).toBe(1_000_000);
    expect(sample.honors).toBe(0); // stage < 5
    expect(sample.works).toBe(2); // only own valid academy=2; inherited quay=3 and garden=99 ignored
    expect(sample.voyages).toBe(10_000_000);
    expect(sample.discoveries).toBe(2); // tutors + depots only
    expect(sample.seals).toBe(2); // 7 and 9 only
    expect(sample.letters).toBe(3); // indices 0, 4, 5 only
    expect(sample.shortages).toEqual([]);
    expect(Object.keys(sample).sort()).toEqual([...SAMPLE_KEYS].sort());
    expect(JSON.stringify(sample)).not.toContain("do-not-leak");
    expect(JSON.stringify(sample)).not.toContain("should-not-appear");
    expect(JSON.stringify(sample)).not.toContain("script");
  });

  it("rejects honors with future ticks even at harbor stage 5", () => {
    const sample = summarize(
      minimalArchive({
        tick: 100,
        stats: { harborStage: 5 },
        story: {
          honors: { garden: 100, trade: 101, craft: -1, study: 50.5, island: "50" },
        },
      }),
    )!;
    expect(sample.stage).toBe(5);
    expect(sample.honors).toBe(1);
  });
});
