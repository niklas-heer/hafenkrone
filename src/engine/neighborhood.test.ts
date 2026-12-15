import { describe, expect, it } from "vitest";
import {
  CHAPTERS,
  RESIDENT_POOL,
  THREADS,
  TOTAL_CHAPTERS,
  bonuses,
  chapter,
  chapterCount,
  decide,
  decideBlock,
  featProgress,
  history,
  landmark,
  normalizeNeighborhood,
  pendingCount,
  residentIndex,
  threadStatus,
  unlockedChapters,
  type Neighborhood,
  type Thread,
} from "./neighborhood.ts";
import { createInitialState } from "./simulation.ts";
import type { Building, BuildingType, GameState, GoodType } from "./types.ts";
import {
  NEIGHBORHOOD_STORIES,
  costText,
  effectText,
  featText,
  neighborhoodView,
  residentName,
  threadView,
} from "../i18n/neighborhood.ts";

type WithN = GameState & { neighborhood?: Neighborhood };

function fresh(seed = 1492): WithN {
  const s = createInitialState(seed) as WithN;
  s.gold = 10_000;
  for (const g of Object.keys(s.goods) as GoodType[]) s.goods[g] = 500;
  return s;
}

function add(state: GameState, type: BuildingType, extra: Partial<Building> = {}): void {
  state.buildings.push({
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
    satisfaction: 50,
    upgradeProgress: 0,
    onFire: false,
    fireTicks: 0,
    sick: false,
    sickTicks: 0,
    paused: false,
    ...extra,
  });
}

/** Satisfies every feat in the table. */
function grown(state: WithN): WithN {
  for (const t of ["woodcutter", "fishery", "smithy", "orchard"] as BuildingType[]) add(state, t);
  for (let i = 0; i < 8; i++) add(state, "house", { residents: 15, tier: 3 });
  state.stats.festivals = 3;
  state.stats.tradesCompleted = 5;
  state.stats.toolsProduced = 100;
  state.shipping = { voyages: 10 } as GameState["shipping"];
  return state;
}

describe("chapter table", () => {
  it("has three threads with 3 or 4 chapters and two options each", () => {
    expect(THREADS).toEqual(["garden", "craft", "sail"]);
    for (const t of THREADS) {
      expect(chapterCount(t)).toBeGreaterThanOrEqual(3);
      expect(chapterCount(t)).toBeLessThanOrEqual(4);
      for (const ch of CHAPTERS[t]) {
        expect(ch.options).toHaveLength(2);
        for (const o of ch.options) expect(o.effects.length).toBeGreaterThan(0);
      }
    }
    expect(TOTAL_CHAPTERS).toBe(11);
  });

  it("keeps the opening chapters reachable with almost no town", () => {
    expect(CHAPTERS.garden[0]!.feat).toEqual({ kind: "none" });
    expect(CHAPTERS.craft[0]!.feat).toEqual({ kind: "building", building: "woodcutter", n: 1 });
    expect(CHAPTERS.sail[0]!.feat).toEqual({ kind: "building", building: "fishery", n: 1 });
    for (const t of THREADS) {
      // every opening chapter has a free option and nothing costs gold
      const opts = CHAPTERS[t][0]!.options;
      expect(opts.some((o) => o.cost.gold === 0 && Object.keys(o.cost.goods).length === 0)).toBe(true);
      expect(opts.every((o) => o.cost.gold === 0)).toBe(true);
    }
  });

  it("uses at most eight effect hooks", () => {
    const hooks = new Set<string>();
    for (const t of THREADS) for (const ch of CHAPTERS[t]) for (const o of ch.options) for (const e of o.effects) hooks.add(e.hook);
    expect(hooks.size).toBeLessThanOrEqual(8);
    expect(hooks.size).toBeGreaterThanOrEqual(6);
  });

  it("the two options of a chapter offer different kinds of bonus", () => {
    for (const t of THREADS) {
      for (const ch of CHAPTERS[t]) {
        const key = (i: 0 | 1) => ch.options[i].effects.map((e) => (e.hook === "production" ? `p:${e.good}` : e.hook)).join();
        expect(key(0)).not.toBe(key(1));
      }
    }
  });
});

describe("decide", () => {
  it("opens the garden intro right away on a brand-new island", () => {
    const s = createInitialState(7) as WithN;
    expect(unlockedChapters(s)).toEqual([{ thread: "garden", chapter: 0 }]);
    expect(decide(s, "garden", 0)).toBe(true);
    expect(chapter(s, "garden")).toBe(1);
    expect(bonuses(s).satisfaction).toBe(3);
  });

  it("lets a new island afford both opening options with starting stock", () => {
    for (const t of THREADS) {
      for (const option of [0, 1] as const) {
        const s = createInitialState(11) as WithN;
        add(s, "woodcutter");
        add(s, "fishery");
        expect(decide(s, t, option)).toBe(true);
      }
    }
  });

  it("pays the exact cost and records the tick", () => {
    const s = fresh();
    s.tick = 321;
    add(s, "woodcutter");
    const wood = s.goods.wood;
    expect(decide(s, "craft", 0)).toBe(true);
    expect(s.goods.wood).toBe(wood - 5);
    expect(s.neighborhood!.picks.craft).toEqual([{ option: 0, tick: 321 }]);
  });

  it("refuses a locked chapter without changing anything", () => {
    const s = fresh();
    const before = JSON.stringify(s);
    expect(decideBlock(s, "craft", 0)).toBe("locked");
    expect(decide(s, "craft", 0)).toBe(false);
    expect(JSON.stringify(s)).toBe(before);
  });

  it("refuses an unaffordable option atomically", () => {
    const s = fresh();
    decide(s, "garden", 0);
    for (let i = 0; i < 4; i++) add(s, "house", { residents: 5 });
    s.gold = 59; // option 0 needs 60
    const goods = { ...s.goods };
    expect(decideBlock(s, "garden", 0)).toBe("cost");
    expect(decide(s, "garden", 0)).toBe(false);
    expect(s.gold).toBe(59);
    expect(s.goods).toEqual(goods);
    expect(chapter(s, "garden")).toBe(1);
    // the free-of-gold alternative still works
    expect(decide(s, "garden", 1)).toBe(true);
  });

  it("does not count unfinished buildings toward feats", () => {
    const s = fresh();
    add(s, "woodcutter", { buildProgress: 50 });
    expect(featProgress(s, CHAPTERS.craft[0]!.feat)).toEqual({ current: 0, required: 1, met: false });
  });

  it("rejects invalid input and finished threads", () => {
    const s = grown(fresh());
    expect(decide(s, "nope" as Thread, 0)).toBe(false);
    expect(decide(s, "sail", 2 as 0)).toBe(false);
    for (let i = 0; i < chapterCount("sail"); i++) expect(decide(s, "sail", 1)).toBe(true);
    expect(decideBlock(s, "sail", 0)).toBe("complete");
    expect(decide(s, "sail", 0)).toBe(false);
    expect(threadStatus(s, "sail").current).toBeNull();
  });
});

describe("bonuses", () => {
  it("sums every pick across threads", () => {
    const s = grown(fresh());
    for (const t of THREADS) for (let i = 0; i < chapterCount(t); i++) expect(decide(s, t, 0)).toBe(true);
    const b = bonuses(s);
    expect(b.satisfaction).toBe(3 + 6);
    expect(b.taxPerCycle).toBe(3);
    expect(b.festivalGold).toBe(40);
    expect(b.cartSpeed).toBeCloseTo(0.25);
    expect(b.storage).toBe(25);
    expect(b.tradeIncome).toBeCloseTo(0.08 + 0.12);
    expect(b.shipSpeed).toBeCloseTo(0.15);
    expect(b.production).toEqual({ fish: 0.15 });
  });

  it("follows the other branch", () => {
    const s = grown(fresh());
    for (const t of THREADS) for (let i = 0; i < chapterCount(t); i++) expect(decide(s, t, 1)).toBe(true);
    const b = bonuses(s);
    expect(b.satisfaction).toBe(2);
    expect(b.taxPerCycle).toBe(8 + 5);
    expect(b.storage).toBe(20 + 30);
    expect(b.festivalGold).toBe(25);
    expect(b.production.grain).toBeCloseTo(0.25);
    expect(b.production.wood).toBeCloseTo(0.12);
    expect(b.cartSpeed).toBe(0);
  });

  it("is empty without a neighborhood", () => {
    const b = bonuses(createInitialState(3));
    expect(b).toEqual({ taxPerCycle: 0, satisfaction: 0, production: {}, shipSpeed: 0, cartSpeed: 0, storage: 0, tradeIncome: 0, festivalGold: 0 });
  });
});

describe("readers", () => {
  it("lists history oldest first and builds the landmark", () => {
    const s = grown(fresh());
    s.tick = 10;
    decide(s, "sail", 0);
    s.tick = 20;
    decide(s, "garden", 1);
    s.tick = 30;
    decide(s, "sail", 1);
    expect(history(s)).toEqual([
      { thread: "sail", chapter: 0, option: 0, tick: 10 },
      { thread: "garden", chapter: 0, option: 1, tick: 20 },
      { thread: "sail", chapter: 1, option: 1, tick: 30 },
    ]);
    const lm = landmark(s);
    expect(lm.stage).toBe(3);
    expect(lm.max).toBe(11);
    expect(lm.byThread).toEqual({ garden: 1, craft: 0, sail: 2 });
    expect(lm.complete).toBe(false);
  });

  it("counts pending chapters and reports feat progress", () => {
    const s = fresh();
    expect(pendingCount(s)).toBe(1);
    add(s, "woodcutter");
    add(s, "fishery");
    expect(pendingCount(s)).toBe(3);
    decide(s, "craft", 1);
    const st = threadStatus(s, "craft");
    expect(st.current).toBe(1);
    expect(st.previous).toBe(1);
    expect(st.feat).toEqual({ current: 0, required: 30, met: false });
    expect(st.options.every((o) => o.block === "locked")).toBe(true);
  });

  it("caps progress at the requirement", () => {
    const s = fresh();
    s.stats.festivals = 9;
    expect(featProgress(s, { kind: "stat", stat: "festivals", n: 1 })).toEqual({ current: 1, required: 1, met: true });
  });

  it("picks stable resident names per seed", () => {
    for (const t of THREADS) {
      const i = residentIndex(42, t);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThan(RESIDENT_POOL);
      expect(residentIndex(42, t)).toBe(i);
    }
    const seen = new Set<number>();
    for (let seed = 1; seed < 60; seed++) seen.add(residentIndex(seed, "garden"));
    expect(seen.size).toBeGreaterThan(3);
  });

  it("does not touch the simulation PRNG", () => {
    const s = grown(fresh());
    const rng = s.rngState;
    decide(s, "garden", 0);
    threadStatus(s, "sail");
    expect(s.rngState).toBe(rng);
  });
});

describe("normalizeNeighborhood", () => {
  it("returns undefined for missing data", () => {
    expect(normalizeNeighborhood(undefined)).toBeUndefined();
    expect(normalizeNeighborhood(null)).toBeUndefined();
    expect(normalizeNeighborhood("x")).toBeUndefined();
    expect(normalizeNeighborhood({})).toBeUndefined();
  });

  it("repairs bad entries and keeps chapters contiguous", () => {
    const n = normalizeNeighborhood({
      picks: {
        garden: [{ option: 1, tick: 5 }, { option: 3 }, { option: 0 }],
        craft: "x",
        sail: [{ option: 0, tick: -4 }, { option: 1, tick: 2.7 }, { option: 1 }, { option: 0 }, { option: 0 }],
      },
    })!;
    expect(n.version).toBe(1);
    expect(n.picks.garden).toEqual([{ option: 1, tick: 5 }]);
    expect(n.picks.craft).toEqual([]);
    expect(n.picks.sail).toEqual([
      { option: 0, tick: 0 },
      { option: 1, tick: 2 },
      { option: 1, tick: 0 },
    ]);
  });

  it("round-trips through JSON", () => {
    const s = grown(fresh());
    decide(s, "garden", 0);
    decide(s, "craft", 1);
    const back = normalizeNeighborhood(JSON.parse(JSON.stringify(s.neighborhood)));
    expect(back).toEqual(s.neighborhood);
  });
});

describe("German text", () => {
  it("has a story, two options and branching reactions for every chapter", () => {
    for (const t of THREADS) {
      const text = NEIGHBORHOOD_STORIES[t];
      expect(text.chapters).toHaveLength(chapterCount(t));
      expect(text.names.length).toBeGreaterThanOrEqual(RESIDENT_POOL);
      text.chapters.forEach((ch, i) => {
        expect(ch.story("Anna")).toContain("Anna");
        expect(ch.options[0].label).not.toBe(ch.options[1].label);
        if (i === 0) expect(ch.after).toBeUndefined();
        else expect(ch.after![0]("Anna")).not.toBe(ch.after![1]("Anna"));
      });
    }
  });

  it("formats effects, costs and feats", () => {
    expect(effectText({ hook: "taxPerCycle", value: 3 })).toBe("+3 Taler je Steuerrunde");
    expect(effectText({ hook: "production", good: "apples", value: 0.15 })).toBe("Äpfel: +15 % Erzeugung");
    expect(effectText({ hook: "shipSpeed", value: 0.15 })).toBe("+15 % Schiffstempo");
    expect(costText({ gold: 0, goods: {} })).toBe("Kostenlos");
    expect(costText({ gold: 1200, goods: { wood: 12 } })).toBe("1.200 Taler · 12 Holz");
    expect(featText({ kind: "building", building: "house", n: 4 })).toBe("4× Wohnhaus in Betrieb");
    expect(featText({ kind: "voyages", n: 4 })).toBe("4 Fahrten deiner Schiffe");
  });

  it("builds a UI view with hints, progress, costs and blocks", () => {
    const s = createInitialState(5) as WithN;
    const v = neighborhoodView(s);
    expect(v.threads.map((t) => t.thread)).toEqual(["garden", "craft", "sail"]);
    expect(v.pending).toBe(1);
    const garden = v.threads[0]!;
    expect(garden.name).toBe(residentName(5, "garden"));
    expect(garden.unlocked).toBe(true);
    expect(garden.chapterLabel).toBe("Kapitel 1 von 4");
    expect(garden.options[0]!.cost).toBe("Kostenlos");
    expect(garden.options[0]!.effect).toBe("+3 Zufriedenheit in jedem Haus");
    expect(garden.options[0]!.canChoose).toBe(true);
    const craft = v.threads[1]!;
    expect(craft.unlocked).toBe(false);
    expect(craft.hint).toBe("Holzfäller in Betrieb");
    expect(craft.progress).toBe("0 / 1");
    expect(craft.options[0]!.blocked).toBe("Noch nicht freigeschaltet");
  });

  it("shows the reaction to the previous pick, the shortfall and the epilogue", () => {
    const s = grown(fresh());
    decide(s, "garden", 1);
    const name = residentName(s.seed, "garden");
    const v = threadView(s, "garden");
    expect(v.story.startsWith(NEIGHBORHOOD_STORIES.garden.chapters[1]!.after![1](name))).toBe(true);
    s.gold = 10;
    expect(threadView(s, "garden").options[0]!.blocked).toBe("Es fehlen 50 Taler");
    s.gold = 10_000;
    while (decide(s, "garden", 0));
    const done = threadView(s, "garden");
    expect(done.done).toBe(true);
    expect(done.story).toBe(NEIGHBORHOOD_STORIES.garden.epilogue(name));
    const view = neighborhoodView(s);
    expect(view.history).toHaveLength(4);
    expect(view.landmark.pieces).toEqual(["Bienenstand", "Pachtbeete", "Festwiese", "Rosenbogen"]);
  });
});
