import { describe, expect, it } from "vitest";
import { createInitialState, getKontor, placeBuilding } from "../engine/simulation.ts";
import type { BuildingType } from "../engine/types.ts";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import { DE } from "../i18n/de.ts";
import { renderInspector } from "./inspector.ts";

function makeBuilding(type: BuildingType, overrides: Partial<ReturnType<typeof getKontor>> = {}) {
  const state = createInitialState(1_340_000_042);
  const kontor = getKontor(state)!;
  const placed = placeBuilding(state, type, kontor.x - 4, kontor.y - 5);
  const building = placed.ok
    ? placed.building
    : { ...kontor, id: 99, type, x: kontor.x - 4, y: kontor.y - 5, buildProgress: 100 };
  Object.assign(building, { buildProgress: 100, paused: false, onFire: false }, overrides);
  return { state, building };
}

function countAction(html: string, action: string): number {
  return html.match(new RegExp(`data-action="${action}"`, "g"))?.length ?? 0;
}

describe("building inspector workshop recovery", () => {
  it("shows each workshop’s share of upkeep in the current mode and zero during a pause", () => {
    const { state, building } = makeBuilding("woodcutter");
    state.mode = "challenge";
    expect(renderInspector(state, building, false)).toContain(DE.inspector.upkeepValue(BUILDING_DEFS.woodcutter.upkeep * 1.2));
    building.paused = true;
    expect(renderInspector(state, building, false)).toContain(DE.inspector.upkeepValue(0));
  });

  it("puts primary resume action next to the paused warning without duplicating or hiding actions", () => {
    const { state, building } = makeBuilding("woodcutter", { paused: true });
    const html = renderInspector(state, building, false);

    expect(html).toContain('class="panel inspector is-paused"');
    expect(html).toContain('class="status-line tone-warn is-paused"');
    expect(html).toContain(DE.production.paused);
    expect(html).toContain(`class="btn btn-teal status-action" data-action="toggle-pause" data-id="${building.id}"`);
    expect(html).toContain(`<span>${DE.inspector.resume}</span>`);
    expect(countAction(html, "toggle-pause")).toBe(1);

    // Recovery banner sits at the top of the inspector body, before facing controls and footer.
    const statusAt = html.indexOf('class="status-line tone-warn is-paused"');
    const resumeAt = html.indexOf('data-action="toggle-pause"');
    const facingAt = html.indexOf('class="facing-controls"');
    const footerAt = html.indexOf('<footer class="inspector-actions');
    expect(statusAt).toBeGreaterThan(-1);
    expect(resumeAt).toBeGreaterThan(statusAt);
    expect(resumeAt).toBeLessThan(facingAt);
    expect(facingAt).toBeLessThan(footerAt);

    // Existing actions remain available and unhidden.
    expect(countAction(html, "building-turn")).toBe(1);
    expect(countAction(html, "building-reverse")).toBe(1);
    expect(countAction(html, "building-auto")).toBe(1);
    expect(countAction(html, "open-modal")).toBe(1);
    expect(countAction(html, "demolish-now")).toBe(1);
    expect(countAction(html, "close-inspector")).toBe(1);
  });

  it("keeps pause as a secondary footer action for running workshops", () => {
    const { state, building } = makeBuilding("woodcutter", { paused: false });
    const html = renderInspector(state, building, false);

    expect(html).not.toContain("is-paused");
    expect(countAction(html, "toggle-pause")).toBe(1);
    const footerAt = html.indexOf('<footer class="inspector-actions');
    const pauseAt = html.indexOf('data-action="toggle-pause"');
    expect(pauseAt).toBeGreaterThan(footerAt);
    expect(html).toContain(`<span>${DE.inspector.pause}</span>`);
  });

  it("handles demolition confirmation, fire, construction and paused services without duplicates", () => {
    const { state, building: woodcutter } = makeBuilding("woodcutter", { paused: true });

    const demolishing = renderInspector(state, woodcutter, true);
    expect(countAction(demolishing, "toggle-pause")).toBe(0);
    expect(countAction(demolishing, "cancel-demolish")).toBe(1);
    expect(countAction(demolishing, "confirm-demolish")).toBe(1);

    const burning = renderInspector(state, { ...woodcutter, onFire: true }, false);
    expect(burning).not.toContain('class="status-line tone-warn is-paused"');
    expect(countAction(burning, "extinguish")).toBe(1);
    expect(countAction(burning, "toggle-pause")).toBe(1);

    const site = renderInspector(state, { ...woodcutter, buildProgress: 40 }, false);
    expect(site).not.toContain('class="status-line tone-warn is-paused"');
    expect(countAction(site, "toggle-pause")).toBe(1);

    const { state: marketState, building: market } = makeBuilding("market", { paused: true });
    const pausedMarket = renderInspector(marketState, market, false);
    expect(pausedMarket).toContain(`class="btn btn-teal" data-action="toggle-pause" data-id="${market.id}"`);
    expect(countAction(pausedMarket, "toggle-pause")).toBe(1);
  });
});
