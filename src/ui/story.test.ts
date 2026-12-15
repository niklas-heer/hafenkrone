import { describe, expect, it } from "vitest";
import { computeEconomySummary, createInitialState } from "../engine/simulation.ts";
import { CAMPUS, endow, ENDOWMENT, followAmbition } from "../engine/ambitions.ts";
import { DISCOVERIES } from "../engine/discoveries.ts";
import { CAMPAIGN_BASE } from "../engine/destinations.ts";
import { deserializeGameState, serializeGameState } from "../engine/save.ts";
import { remember } from "../engine/story.ts";
import type { BuildingType, GameState } from "../engine/types.ts";
import { MEMORY, STORY, TITLES } from "../i18n/story.ts";
import { renderGoalCard, renderTopBar } from "./panels.ts";
import {
  HonorReadinessTracker,
  lessons,
  readyHonors,
  renderDreams,
  renderHonorBanner,
  renderMemories,
} from "./story.ts";

function addBuilding(s: GameState, type: BuildingType, x: number, y: number) {
  const b = { ...s.buildings[0]!, id: s.nextBuildingId++, x, y, type, buildProgress: 100 };
  s.buildings.push(b);
  return b;
}

function makeGardenReady(s: GameState) {
  s.stats.harborStage = 5;
  s.stats.festivals = 3;
  for (const x of [10, 12, 14, 16]) {
    for (const y of [10, 15]) addBuilding(s, "house", x, y).residents = 10;
  }
  addBuilding(s, "fountain", 13, 12);
  addBuilding(s, "linden", 13, 14);
  addBuilding(s, "rose_garden", 14, 14);
  for (let i = 0; i < 4; i++) addBuilding(s, "fishery", 2 + i, 2);
  addBuilding(s, "woodcutter", 8, 8);
}

function makeStudyReady(s: GameState) {
  s.stats.harborStage = 5;
  s.discoveries = DISCOVERIES.slice(0, 6).map((d) => d.id);
  CAMPUS.forEach((t, i) => addBuilding(s, t, 2 * i, 22));
}

function makeCraftReady(s: GameState) {
  Object.assign(s.stats, { harborStage: 5, toolsProduced: 180, breadProduced: 120, ciderProduced: 100 });
}

it("keeps the first page small and gives each later lesson a destination", () => {
  expect(lessons(0)).toContain(STORY.steps[0][0]);
  expect(lessons(0)).not.toContain('data-modal="discoveries"');
  expect(lessons(3)).toContain('data-modal="discoveries"');
  expect(lessons(5).match(/data-modal=/g)).toHaveLength(5);
});

it("shows a real next step and requires a separate confirmation to spend", () => {
  const s = createInitialState();
  makeCraftReady(s);
  s.gold = 9000;
  expect(renderDreams(s)).toContain(STORY.cost(500));
  expect(renderDreams(s)).toContain(STORY.expense(9500));
  s.gold = 30000;
  followAmbition(s, "study");
  expect(renderGoalCard(s, false)).toContain('data-modal="discoveries"');
  s.discoveries = ["tutors"];
  expect(renderGoalCard(s, false)).toContain('data-tool="school"');
  expect(renderDreams(s)).not.toContain('data-id="fund"');
  const confirm = renderDreams(s, "craft");
  expect(confirm).toContain('data-kind="craft" data-id="fund"');
  expect(confirm.indexOf('data-id="back"')).toBeLessThan(confirm.indexOf('data-id="fund"'));
  endow(s, "craft");
  expect(renderDreams(s, "craft")).not.toContain('data-id="fund"');
  expect(renderMemories(s)).toContain(TITLES.craft[0]);
});

it("keeps the campaign link and yields to recovery advice without losing the chosen dream", () => {
  const s = createInitialState(CAMPAIGN_BASE + 4);
  Object.assign(s.stats, { harborStage: 5, festivals: 1 });
  followAmbition(s, "garden");
  s.goods.wood = 0;
  expect(renderGoalCard(s, false)).toContain('data-modal="trader" data-guided="1"');
  expect(renderGoalCard(s, false)).toContain('data-modal="campaign"');
  s.goods.wood = 15;
  expect(renderGoalCard(s, false)).toContain(TITLES.garden[0]);
  expect(renderGoalCard(s, false)).toContain('data-modal="campaign"');
});

it("visits a milestone once and keeps its date when the original home disappears", () => {
  const s = createInitialState();
  const house = { ...s.buildings[0]!, id: 99, type: "house" as const };
  s.buildings.push(house);
  remember(s, "family", house);
  expect(renderMemories(s)).toContain('data-id="99"');
  s.buildings.pop();
  expect(renderMemories(s)).toContain(MEMORY.family);
  expect(renderMemories(s)).not.toContain("focus-building");
});

describe("Stadtehren readiness notifications and claim actions", () => {
  it("surfaces two ready honors when the player tracks Stadt der Meister and keeps explicit cost confirmation", () => {
    const s = createInitialState();
    makeGardenReady(s);
    makeStudyReady(s);
    s.gold = 30000;
    followAmbition(s, "craft");

    expect(readyHonors(s)).toEqual(["garden", "study"]);

    // Top bar Hafenbuch button highlights the count and ready titles.
    const topBar = renderTopBar(s, computeEconomySummary(s), { music: 0.5, effects: 0.5, voice: 0.5 });
    expect(topBar).toContain("ctl-harbor has-ready-honor");
    expect(topBar).toContain('data-ready-honors="2"');
    expect(topBar).toContain(TITLES.garden[0]);
    expect(topBar).toContain(TITLES.study[0]);

    // Goal card keeps tracked Stadt der Meister AND surfaces the two ready honors.
    const goalExpanded = renderGoalCard(s, false);
    expect(goalExpanded).toContain(TITLES.craft[0]);
    expect(goalExpanded).toContain("goal-honor-strip");
    expect(goalExpanded).toContain('data-honor-ready="garden,study"');
    expect(goalExpanded).toContain(STORY.chooseHonor);

    // Collapsed sandbox goal card also surfaces readiness.
    const goalCollapsed = renderGoalCard(s, true);
    expect(goalCollapsed).toContain("has-ready-honor");
    expect(goalCollapsed).toContain(STORY.readyCount(2));

    // Normal-play celebratory banner lists both honors and opens Hafenbuch without spending.
    const banner = renderHonorBanner(s, ["garden", "study"]);
    expect(banner).toContain(STORY.readyCountBang(2));
    expect(banner).toContain(TITLES.garden[0]);
    expect(banner).toContain(TITLES.study[0]);
    expect(banner).toContain('data-modal="harbor" data-tab="goals"');
    expect(banner).toContain('data-action="honor-dismiss"');
    expect(banner).not.toContain('data-id="fund"');

    // Hafenbuch → Ziele places the celebratory callout above the dream cards and still requires confirmation.
    const dreams = renderDreams(s);
    expect(dreams).toContain("honor-ready-callout");
    expect(dreams.indexOf("honor-ready-callout")).toBeLessThan(dreams.indexOf('<div class="dreams">'));
    expect(dreams).toContain('data-kind="garden" data-id="ask"');
    expect(dreams).toContain('data-kind="study" data-id="ask"');
    expect(dreams).not.toContain('data-id="fund"');

    // Explicit confirmation opens for the chosen honor, showing cost, cancel before fund, and remaining count.
    const confirmGarden = renderDreams(s, "garden");
    expect(confirmGarden).toContain('data-confirm-kind="garden"');
    expect(confirmGarden).toContain(STORY.confirm(ENDOWMENT.garden));
    expect(confirmGarden.indexOf('data-id="back"')).toBeLessThan(confirmGarden.indexOf('data-id="fund"'));
    expect(confirmGarden).toContain(STORY.readyAlso(1));
  });

  it("offers a direct confirmation jump when the tracked or single ready honor is claimable", () => {
    const s = createInitialState();
    makeCraftReady(s);
    s.gold = ENDOWMENT.craft;
    followAmbition(s, "craft");

    const goal = renderGoalCard(s, false);
    expect(goal).toContain("has-ready-honor");
    expect(goal).toContain('data-modal="harbor" data-tab="goals" data-dream="craft"');
    expect(goal).toContain(STORY.claimOne(ENDOWMENT.craft));

    const banner = renderHonorBanner(s, ["craft"]);
    expect(banner).toContain(STORY.readyEyebrow);
    expect(banner).toContain(TITLES.craft[0]);
    expect(banner).toContain('data-modal="harbor" data-tab="goals" data-dream="craft"');
  });

  it("celebrates live transitions once, avoids nagging after dismissal across gold dips, and rediscovers on reload", () => {
    const tracker = new HonorReadinessTracker();
    const s = createInitialState();
    makeCraftReady(s);
    s.gold = ENDOWMENT.craft - 100;

    // Initial load before readiness.
    expect(tracker.sync(s, true)).toEqual({ ready: [], bannerHonors: [], newlyReady: [] });

    // Becomes ready while a modal/tool is open: waits to announce until normal play is visible.
    s.gold = ENDOWMENT.craft + 500;
    expect(tracker.sync(s, false)).toEqual({ ready: ["craft"], bannerHonors: [], newlyReady: [] });

    // Returning to normal play celebrates once.
    expect(tracker.sync(s, true)).toEqual({ ready: ["craft"], bannerHonors: ["craft"], newlyReady: ["craft"] });
    // Subsequent ticks do not re-trigger newlyReady chime.
    expect(tracker.sync(s, true)).toEqual({ ready: ["craft"], bannerHonors: ["craft"], newlyReady: [] });

    // Dismissing silences the banner even if gold dips and recovers.
    tracker.dismiss(s);
    expect(tracker.sync(s, true)).toEqual({ ready: ["craft"], bannerHonors: [], newlyReady: [] });
    s.gold = 100;
    expect(tracker.sync(s, true)).toEqual({ ready: [], bannerHonors: [], newlyReady: [] });
    s.gold = 30000;
    expect(tracker.sync(s, true)).toEqual({ ready: ["craft"], bannerHonors: [], newlyReady: [] });

    // Earning a second honor re-surfaces the banner for the newly ready honor and chimes once.
    makeGardenReady(s);
    expect(tracker.sync(s, true)).toEqual({
      ready: ["garden", "craft"],
      bannerHonors: ["garden"],
      newlyReady: ["garden"],
    });
    expect(renderHonorBanner(s, ["garden"], 2)).toContain(STORY.readyAlso(1));

    // Reloading the saved island allows fresh visual discovery without firing a surprise chime.
    const reloaded = deserializeGameState(serializeGameState(s))!;
    // Simulate title screen on load (visible = false), then entering the island (visible = true).
    expect(tracker.sync(reloaded, false)).toEqual({
      ready: ["garden", "craft"],
      bannerHonors: [],
      newlyReady: [],
    });
    expect(tracker.sync(reloaded, true)).toEqual({
      ready: ["garden", "craft"],
      bannerHonors: ["garden", "craft"],
      newlyReady: [],
    });

    // Claiming one honor leaves the second ready honor discoverable until funded or dismissed.
    expect(endow(reloaded, "garden")).toBe(true);
    expect(tracker.sync(reloaded, true)).toEqual({
      ready: ["craft"],
      bannerHonors: ["craft"],
      newlyReady: [],
    });
  });
});
