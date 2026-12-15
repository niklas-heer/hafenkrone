import { expect, it } from "vitest";
import { createInitialState } from "../engine/simulation.ts";
import { endow, followAmbition } from "../engine/ambitions.ts";
import { CAMPAIGN_BASE } from "../engine/destinations.ts";
import { remember } from "../engine/story.ts";
import { MEMORY, STORY, TITLES } from "../i18n/story.ts";
import { renderGoalCard } from "./panels.ts";
import { lessons, renderDreams, renderMemories } from "./story.ts";

it("keeps the first page small and gives each later lesson a destination", () => {
  expect(lessons(0)).toContain(STORY.steps[0][0]);
  expect(lessons(0)).not.toContain('data-modal="discoveries"');
  expect(lessons(3)).toContain('data-modal="discoveries"');
  expect(lessons(5).match(/data-modal=/g)).toHaveLength(5);
});

it("shows a real next step and requires a separate confirmation to spend", () => {
  const s = createInitialState();
  Object.assign(s.stats, { harborStage: 5, toolsProduced: 180, breadProduced: 120, ciderProduced: 100 });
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
