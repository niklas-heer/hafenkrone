import { describe, expect, it } from "vitest";
import { createInitialState } from "../engine/simulation.ts";
import { ACHIEVEMENTS, ISLANDS, RANKS, emptyProgress, type Progress } from "../engine/voyages.ts";
import { achievementName, islandName, rankName } from "../i18n/atlas.ts";
import { renderAtlas } from "./atlas.ts";
import { renderIslandChart } from "./atlasChart.ts";

describe("atlas i18n helpers", () => {
  it("resolves German names for every named island, achievement, and rank", () => {
    for (const island of ISLANDS) {
      const name = islandName(island.seed);
      expect(name.length).toBeGreaterThan(3);
      expect(name).not.toContain("#");
    }
    expect(islandName(999999)).toContain("999999");

    for (const ach of ACHIEVEMENTS) {
      const name = achievementName(ach.id);
      expect(name.length).toBeGreaterThan(3);
      expect(name).not.toBe(ach.id);
    }

    for (let i = 0; i < RANKS.length; i++) {
      expect(rankName(i).length).toBeGreaterThan(3);
    }
    expect(rankName(-1)).toBe(rankName(0));
    expect(rankName(99)).toBe(rankName(RANKS.length - 1));
  });
});

describe("atlas SVG nautical charts", () => {
  it("generates distinct smoothed SVG contours for all five voyage islands", () => {
    const charts = ISLANDS.map((island) =>
      renderIslandChart(island.seed, {
        lit: island.id === "heimat",
        locked: island.id === "krone",
        current: island.id === "heimat",
        alt: `Seekarte ${island.id}`,
      }),
    );

    for (const svg of charts) {
      expect(svg).toContain("<svg");
      expect(svg).toContain('viewBox="0 0 260 166"');
      expect(svg).toContain("Q"); // quadratic Bézier coastline curves
      expect(svg).toContain("</svg>");
    }
    // Every island seed produces its own distinct outline
    expect(new Set(charts).size).toBe(ISLANDS.length);
  });
});

describe("renderAtlas modal", () => {
  it("renders modal shell, tab controls, sail actions, and saved/current/locked states", () => {
    const state = createInitialState(1492);
    const progress: Progress = {
      earned: ["timber", "fish", "village"], // 60 XP -> unlocks wald (50), keeps riff (130) & krone (240) locked
      lit: ["heimat"],
    };
    const buchtSeed = ISLANDS.find((i) => i.id === "bucht")!.seed;
    const waldSeed = ISLANDS.find((i) => i.id === "wald")!.seed;
    const riffSeed = ISLANDS.find((i) => i.id === "riff")!.seed;

    const html = renderAtlas(state, progress, "maps", [1492, buchtSeed]);

    // Standard modal shell contract
    expect(html).toContain('class="modal-backdrop" data-action="close-modal-bg"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('data-action="open-modal" data-modal=""');

    // Tab buttons
    expect(html).toContain('data-action="atlas-tab" data-tab="maps"');
    expect(html).toContain('data-action="atlas-tab" data-tab="medals"');

    // Sail buttons: current (1492) disabled, visited bucht enabled + labeled saved/resume, wald enabled, riff locked disabled
    expect(html).toMatch(/data-action="sail" data-seed="1492" disabled/);
    expect(html).toMatch(new RegExp(`data-action="sail" data-seed="${buchtSeed}"\\s*>`));
    expect(html).toContain("Gespeichert");
    expect(html).toContain("Weiterbauen");
    expect(html).toMatch(new RegExp(`data-action="sail" data-seed="${waldSeed}"\\s*>`));
    expect(html).toContain("Segel setzen");
    expect(html).toMatch(new RegExp(`data-action="sail" data-seed="${riffSeed}" disabled`));
  });

  it("renders all illustrated medals with earned and live progress states", () => {
    const state = createInitialState(1492);
    const progress: Progress = { ...emptyProgress(), earned: ["timber", "light"], lit: ["heimat"] };

    const html = renderAtlas(state, progress, "medals", [1492]);

    expect(html).toContain('data-action="atlas-tab" data-tab="medals"');
    expect(html).toContain("Errungen");
    for (const ach of ACHIEVEMENTS) {
      expect(html).toContain(achievementName(ach.id));
    }
    const badgeCount = (html.match(/class="atlas-medal-svg /g) ?? []).length;
    expect(badgeCount).toBe(ACHIEVEMENTS.length);
  });
});
