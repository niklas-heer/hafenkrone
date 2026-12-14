import { describe, expect, it } from "vitest";
import { BUILDING_DEFS, BUILD_MENU_ORDER } from "./buildings.ts";
import {
  DISCOVERIES,
  DISCOVERY_COST_STEP,
  DISCOVERY_TIER_GOLD,
  MILESTONES,
  discoveryCost,
  discoveryPoints,
  discoveryStatus,
  earnedDiscoveryPoints,
  hasDiscovery,
  normalizeDiscoveries,
  research,
  unlockedBuilding,
} from "./discoveries.ts";
import { createInitialState } from "./simulation.ts";
import type { Building, BuildingType, GameState } from "./types.ts";

function addOperating(state: GameState, type: BuildingType): Building {
  const b: Building = {
    id: state.nextBuildingId++,
    type,
    x: 0,
    y: 0,
    buildProgress: 100,
    inputBuffer: 0,
    outputBuffer: 0,
    productionProgress: 0,
    efficiency: 1,
    tier: 1,
    residents: 0,
    satisfaction: 0,
    upgradeProgress: 0,
    onFire: false,
    fireTicks: 0,
    sick: false,
    sickTicks: 0,
    paused: false,
  };
  state.buildings.push(b);
  return b;
}

function maxStats(state: GameState): void {
  Object.assign(state.stats, {
    peakPopulation: 500,
    upgradesCompleted: 50,
    festivals: 9,
    harborStage: 5,
    contractsCompleted: 9,
    toolsProduced: 99,
    breadProduced: 99,
    ciderProduced: 99,
  });
}

describe("discovery buildings", () => {
  it("defines school, library and observatory outside the build menu", () => {
    expect(BUILDING_DEFS.school).toMatchObject({ footprint: 2, serviceRadius: 12, buildable: true });
    expect(BUILDING_DEFS.library).toMatchObject({ footprint: 3, storageBonus: 25, buildable: true });
    expect(BUILDING_DEFS.observatory).toMatchObject({ footprint: 3, influenceRadius: 20, buildable: true });
    expect(BUILDING_DEFS.observatory.maxCarts).toBeUndefined();
    for (const type of ["school", "library", "observatory"] as const) expect(BUILD_MENU_ORDER).not.toContain(type);
  });

  it("gates only the three discovery buildings", () => {
    const state = createInitialState(3);
    for (const type of Object.keys(BUILDING_DEFS) as BuildingType[]) {
      const gated = type === "school" || type === "library" || type === "observatory";
      expect(unlockedBuilding(state, type), type).toBe(!gated);
    }
    state.discoveries = ["tutors"];
    expect(unlockedBuilding(state, "school")).toBe(true);
    expect(unlockedBuilding(state, "library")).toBe(false);
  });
});

describe("discovery points", () => {
  it("starts with nothing and earns one point per permanent milestone", () => {
    const state = createInitialState(3);
    expect(discoveryPoints(state)).toBe(0);
    expect(research(state, "tutors")).toBe(false);
    state.stats.peakPopulation = 20;
    expect(discoveryPoints(state)).toBe(1);
    state.stats.harborStage = 3;
    state.stats.upgradesCompleted = 3;
    expect(discoveryPoints(state)).toBe(4);
  });

  it("offers more milestones than discoveries so every node is reachable", () => {
    expect(MILESTONES.length).toBeGreaterThan(DISCOVERIES.length);
    expect(new Set(MILESTONES.map((m) => m.id)).size).toBe(MILESTONES.length);
  });

  it("treats missing or broken stats as zero", () => {
    const state = createInitialState(3);
    delete state.stats.harborStage;
    state.stats.festivals = Number.NaN;
    expect(earnedDiscoveryPoints(state)).toBe(0);
  });
});

describe("research", () => {
  it("spends one point and the gold price, once", () => {
    const state = createInitialState(3);
    state.stats.peakPopulation = 20;
    const gold = state.gold;
    expect(discoveryCost(state, "tutors")).toBe(DISCOVERY_TIER_GOLD[1]);
    expect(gold).toBeGreaterThanOrEqual(discoveryCost(state, "tutors"));
    expect(research(state, "tutors")).toBe(true);
    expect(state.gold).toBe(gold - DISCOVERY_TIER_GOLD[1]);
    expect(hasDiscovery(state, "tutors")).toBe(true);
    expect(discoveryPoints(state)).toBe(0);
    state.stats.upgradesCompleted = 3;
    expect(discoveryStatus(state, "tutors").block).toBe("owned");
    expect(research(state, "tutors")).toBe(false);
    expect(research(state, "nonsense")).toBe(false);
  });

  it("follows each branch in order and needs operating buildings for the learning line", () => {
    const state = createInitialState(3);
    maxStats(state);
    state.gold = 99_999;
    expect(discoveryStatus(state, "archives").block).toBe("previous");
    expect(discoveryStatus(state, "axles").block).toBe("previous");
    expect(research(state, "tutors")).toBe(true);
    expect(discoveryStatus(state, "archives").block).toBe("building");
    const school = addOperating(state, "school");
    school.paused = true;
    expect(discoveryStatus(state, "archives").block).toBe("building");
    school.paused = false;
    expect(research(state, "archives")).toBe(true);
    expect(discoveryStatus(state, "stars").block).toBe("building");
    const library = addOperating(state, "library");
    library.buildProgress = 60;
    expect(research(state, "stars")).toBe(false);
    library.buildProgress = 100;
    expect(research(state, "stars")).toBe(true);
    expect(unlockedBuilding(state, "observatory")).toBe(true);
  });

  it("refuses when gold is short and leaves the state untouched", () => {
    const state = createInitialState(3);
    state.stats.peakPopulation = 20;
    state.gold = DISCOVERY_TIER_GOLD[1] - 1;
    const before = JSON.stringify(state);
    expect(discoveryStatus(state, "forestry").block).toBe("gold");
    expect(research(state, "forestry")).toBe(false);
    expect(JSON.stringify(state)).toBe(before);
  });

  it("raises prices with the tier and with every discovery made", () => {
    const state = createInitialState(3);
    maxStats(state);
    state.gold = 99_999;
    expect(discoveryCost(state, "markets")).toBe(DISCOVERY_TIER_GOLD[3]);
    research(state, "depots");
    research(state, "forestry");
    expect(discoveryCost(state, "axles")).toBe(DISCOVERY_TIER_GOLD[2] + 2 * DISCOVERY_COST_STEP);
    expect(discoveryCost(state, "survey")).toBeGreaterThan(discoveryCost(state, "axles"));
  });

  it("can research all nine nodes once the island has grown", () => {
    const state = createInitialState(3);
    maxStats(state);
    state.gold = 99_999;
    addOperating(state, "school");
    addOperating(state, "library");
    const rngState = state.rngState;
    for (const id of ["forestry", "depots", "craft", "tutors", "axles", "markets", "archives", "survey", "stars"]) {
      expect(research(state, id), id).toBe(true);
    }
    expect(state.discoveries).toEqual(DISCOVERIES.map((d) => d.id));
    expect(discoveryPoints(state)).toBe(MILESTONES.length - DISCOVERIES.length);
    expect(state.rngState).toBe(rngState);
  });
});

describe("normalizeDiscoveries", () => {
  it("keeps known ids with their prerequisites, once, in canonical order", () => {
    expect(normalizeDiscoveries(undefined)).toEqual([]);
    expect(normalizeDiscoveries("tutors")).toEqual([]);
    expect(normalizeDiscoveries(["axles", "depots", 4, "depots", "ghost", "craft", "tutors"])).toEqual([
      "tutors",
      "depots",
      "axles",
    ]);
    expect(normalizeDiscoveries(["stars", "archives"])).toEqual([]);
  });
});
