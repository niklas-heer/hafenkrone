import { expect, it } from "vitest";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import { createInitialState, getKontor } from "../engine/simulation.ts";
import type { BuildingType } from "../engine/types.ts";
import { renderInspector } from "./inspector.ts";
import { renderPlacementBar } from "./panels.ts";

it("offers both turns and a reset on previews, sites and finished buildings", () => {
  const state = createInitialState();
  const quay = getKontor(state)!;
  const pos = { x: quay.x - 4, y: quay.y - 5 };
  for (const type of Object.keys(BUILDING_DEFS) as BuildingType[]) {
    if (type === "road") continue;
    const building = { ...quay, type, facing: 3 as const };
    const views = [
      renderInspector(state, building, false),
      renderInspector(state, { ...building, buildProgress: 20 }, false),
    ];
    if (type !== "kontor") views.push(renderPlacementBar(state, type, pos, null, false, null, "dirt", null, 3));
    for (const html of views) {
      expect(html, type).toContain('data-action="building-turn" aria-keyshortcuts="R"');
      expect(html, type).toContain('data-action="building-reverse" aria-keyshortcuts="Shift+R"');
      expect(html, type).toContain('data-action="building-auto" aria-pressed="false"');
      expect(html, type).toContain("· West");
    }
  }
});

it("shows automatic alignment and hides turning on roads and during demolition", () => {
  const state = createInitialState();
  const house = { ...getKontor(state)!, type: "house" as const };
  expect(renderInspector(state, house, false)).toContain('data-action="building-auto" aria-pressed="true"');
  expect(renderInspector(state, house, true)).not.toContain("building-turn");
  expect(renderInspector(state, { ...house, type: "road" }, false)).not.toContain("building-turn");
  expect(renderPlacementBar(state, "road", null, null, false)).not.toContain("building-turn");
});
