import { describe, expect, it } from "vitest";
import { ambitionReady, CAMPUS, endow, ENDOWMENT, followAmbition, INDUSTRY, objectives } from "./ambitions.ts";
import { AMBITIONS, remember, readStory } from "./story.ts";
import { createInitialState, computeEconomySummary, getStorageCapacity } from "./simulation.ts";
import { createShipping, legTicks, PORT_IDS } from "./shipping.ts";
import { deserializeGameState, serializeGameState } from "./save.ts";
import { DISCOVERIES } from "./discoveries.ts";
import type { BuildingType } from "./types.ts";

function town() {
  const s = createInitialState();
  s.stats.harborStage = 5;
  s.gold = 100000;
  s.tick = 250;
  Object.assign(s.stats, { toolsProduced: 180, breadProduced: 120, ciderProduced: 100 });
  return s;
}

describe("island history and voluntary endowments", () => {
  it("allows changing one's mind without paying and validates the whole gift at confirmation", () => {
    const s = town();
    s.stats.harborStage = 4;
    expect(followAmbition(s, "garden")).toBe(false);
    expect(endow(s, "craft")).toBe(false);
    expect(s.story).toBeUndefined();
    s.stats.harborStage = 5;
    expect(followAmbition(s, "garden")).toBe(true);
    expect(followAmbition(s, "study")).toBe(true);
    expect(s.story?.focus).toBe("study");
    expect(followAmbition(s, "study")).toBe(true);
    expect(s.story?.focus).toBeUndefined();
    expect(s.gold).toBe(100000);
    followAmbition(s, "craft");
    s.gold = ENDOWMENT.craft - 1;
    expect(endow(s, "craft")).toBe(false);
    s.gold++;
    expect(endow(s, "craft")).toBe(true);
    expect(s.gold).toBe(0);
    expect(s.story?.focus).toBeUndefined();
    s.gold = 100000;
    expect(endow(s, "craft")).toBe(false);
    expect(s.gold).toBe(100000);
  });

  it("retains the first event, honors and another active goal through a save, dropping invalid data", () => {
    const s = town();
    remember(s, "contract");
    endow(s, "craft");
    s.tick++;
    remember(s, "contract");
    followAmbition(s, "island");
    const loaded = deserializeGameState(serializeGameState(s))!;
    expect(loaded.story).toEqual(s.story);
    expect(loaded.story!.firsts.contract!.tick).toBe(250);
    loaded.story!.honors.trade = -1;
    loaded.story!.firsts.chain = { tick: 252, building: 1 };
    loaded.story!.focus = "craft";
    readStory(loaded);
    expect(loaded.story).toEqual({ firsts: { contract: s.story!.firsts.contract }, honors: { craft: 250 } });
    delete s.story;
    expect(deserializeGameState(serializeGameState(s))!.story).toBeUndefined();
  });

  it("counts five independent paths on one island and keeps their rewards after rebuilding", () => {
    const s = town();
    const add = (type: BuildingType, x: number, y: number) => {
      const b = { ...s.buildings[0]!, id: s.nextBuildingId++, x, y, type };
      s.buildings.push(b);
      return b;
    };
    for (const x of [10, 12, 14, 16]) {
      for (const y of [10, 15]) add("house", x, y).residents = 10;
    }
    // A plaza between two rows, with the smaller parks facing each other.
    add("fountain", 13, 12);
    add("linden", 13, 14);
    add("rose_garden", 14, 14);
    [...INDUSTRY, ...CAMPUS].forEach((t, i) => add(t, 2 * i, 22));
    s.stats.festivals = 3;
    s.discoveries = DISCOVERIES.slice(0, 6).map((d) => d.id);
    for (const good of ["fish", "cloth", "tools", "bread", "cider"] as const) s.goods[good] = 12;
    const fleet = (s.shipping = createShipping(s));
    fleet.voyages = 30;
    for (const id of PORT_IDS.slice(0, 3)) Object.assign(fleet.ports[id], { visits: 10, relation: 1000 });
    const ticks = () => legTicks(fleet, { kind: "jolle", level: 0 }, "salzwiek", s);
    const before = ticks();
    const cap = getStorageCapacity(s);
    for (const kind of AMBITIONS) {
      expect(ambitionReady(s, kind), JSON.stringify(objectives(s, kind))).toBe(true);
      expect(endow(s, kind)).toBe(true);
    }
    expect(ticks()).toBeLessThan(before);
    expect(getStorageCapacity(s)).toBe(cap + 50);
    s.buildings = s.buildings.filter((b) => b.type === "kontor");
    expect(Object.keys(s.story!.honors)).toEqual(AMBITIONS);
  });

  it("shares only the portion of the operating surplus above 50, never the existing balance", () => {
    const s = town();
    expect(computeEconomySummary(s).residentShare).toBe(0);
    for (let i = 0; i < 8; i++)
      s.buildings.push({ ...s.buildings[0]!, type: "house", id: s.nextBuildingId++, tier: 3, residents: 24 });
    const e = computeEconomySummary(s);
    const gross = e.taxIncomePerCycle - e.upkeepPerCycle + e.prosperityPerCycle;
    expect(gross).toBeGreaterThan(50);
    expect(e.netPerCycle).toBe(50 + Math.ceil((gross - 50) / 10));
    expect(e.residentShare + e.netPerCycle).toBe(gross);
  });
});
