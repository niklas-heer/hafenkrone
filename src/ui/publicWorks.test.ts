import { expect, it } from "vitest";
import { createInitialState } from "../engine/simulation.ts";
import { commission, communityPlan } from "../engine/works.ts";
import { PEOPLE } from "../i18n/neighbors.ts";
import { WORK_TEXT as L } from "../i18n/works.ts";
import { renderWorks, worksHint } from "./publicWorks.ts";

function town() {
  const s = createInitialState(1492, 48, "classic");
  Object.assign(s.stats, { harborStage: 5, festivals: 1 });
  s.gold = 1000;
  return s;
}

it("shows progress and what to save for without opening the list", () => {
  const s = town();
  s.story = { firsts: {}, honors: {}, works: { garden: 2, quay: 1 } };
  const summary = renderWorks(s).split("</summary>")[0]!;
  expect(summary).toContain(L.progress(3, 9));
  expect(summary).toContain(L.saving(L.academy[1]!, 2500));
  expect(renderWorks(s)).toContain(L.later);
  expect(renderWorks(s)).not.toContain(L.community[0]);
});

it("offers the gift after the last stage, then shows who received it and when the next is due", () => {
  const s = town();
  const house = { ...s.buildings[0]!, id: 77, type: "house" as const, residents: 4, buildProgress: 100 };
  s.buildings.push(house);
  s.story = {
    firsts: {},
    honors: {},
    works: { garden: 3, quay: 3, academy: 3 },
    neighbors: [{ home: 77 }],
  };
  expect(renderWorks(s)).toMatch(/data-id="community-0-0" disabled/);
  expect(worksHint(s)).toBeUndefined();
  s.gold = 12000;
  s.goods.wood = s.goods.bread = 20;
  expect(worksHint(s)).toContain(PEOPLE.people[0]!.name);
  expect(renderWorks(s)).toContain(L.community[1]);
  commission(s, communityPlan(s)!.id);
  const html = renderWorks(s);
  expect(html).toContain(L.giftCount(1));
  expect(html).toContain('data-action="focus-building" data-id="77"');
  expect(html).not.toContain('data-id="community-');
});

it("names the same family in each gift as the album", () => {
  expect(L.community).toHaveLength(1 + PEOPLE.people.length * 2);
  L.community.slice(1).forEach((text, i) =>
    expect(text.startsWith(PEOPLE.people[i % PEOPLE.people.length]!.name)).toBe(true),
  );
});
