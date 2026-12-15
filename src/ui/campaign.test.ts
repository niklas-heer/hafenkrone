import { expect, it } from "vitest";
import { createInitialState, computeEconomySummary, placeBuilding } from "../engine/simulation.ts";
import { CAMPAIGN_BASE } from "../engine/destinations.ts";
import { surveySites } from "../engine/sites.ts";
import { currentGoal } from "./advice.ts";
import { renderCampaign } from "./campaign.ts";
import { renderModal } from "./modals.ts";
import { C } from "../i18n/campaign.ts";

it("offers both light modes and direct access to the fleet and campaign", () => {
  const s = createInitialState();
  for (const daylightOnly of [true, false]) {
    const menu = renderModal(s, computeEconomySummary(s), "menu", {
      bookTab: "goals",
      confirmNewIsland: false,
      daylightOnly,
    });
    expect(menu).toContain('data-id="' + daylightOnly + '" aria-pressed="true"');
    expect(menu).toContain('data-modal="campaign"');
    expect(menu).toContain('data-modal="shipping"');
  }
});
it("requires a separate launch confirmation and shows patron goals after choosing", () => {
  const s = createInitialState(CAMPAIGN_BASE + 20);
  const view = { id: 38, browse: true, confirm: false, saved: 20, seals: [1, 2] };
  const list = renderCampaign(s, view);
  expect(list.match(/data-id="port-/g)).toHaveLength(10);
  expect(list).toContain('data-id="begin"');
  expect(list).not.toContain('data-id="start"');
  const confirm = renderCampaign(s, { ...view, confirm: true });
  expect(confirm).toContain('data-id="gift-0"');
  expect(confirm).not.toContain('data-id="gift-1"');
  expect(confirm).toContain(C.name(20));
  expect(confirm).toContain(C.name(38));
  expect(confirm).toContain('data-id="start"');
  s.expedition!.stage = 1;
  s.expedition!.charter = "sail";
  const play = renderCampaign(s, { ...view, browse: false });
  expect(play).toContain('data-id="deliver"');
  expect(play).toContain(C.goals.voyages);
  expect(play).toContain(C.treasury(s.gold));
  expect(play).toContain(C.name(20));
});
it("recommends a second flock for towns where wool is scarce", () => {
  const s = createInitialState(CAMPAIGN_BASE + 4);
  const p = surveySites(s, "sheep_farm").best!;
  expect(placeBuilding(s, "sheep_farm", p.x, p.y).ok).toBe(true);
  s.stats.harborStage = 3;
  expect(currentGoal(s).advice).toEqual({ code: "sparse_wool", action: { kind: "tool", tool: "sheep_farm" } });
});

it("explains competing inn demand and the citizen requirement at the two long-run destinations", () => {
  const town = createInitialState(CAMPAIGN_BASE + 20);
  const view = { id: 20, browse:false, confirm:false, saved:20, seals:[] };
  Object.assign(town.expedition!, {stage:4, charter:"work"});
  expect(renderCampaign(town,view)).not.toContain(C.inn);
  town.buildings.push({...town.buildings[0]!,type:"tavern", id:town.nextBuildingId++});
  expect(renderCampaign(town,view)).toContain(C.inn);
  const fleet = createInitialState(CAMPAIGN_BASE + 89);
  Object.assign(fleet.expedition!, {stage:3, charter:"sail"});
  expect(renderCampaign(fleet,{...view,id:89,saved:89})).toContain(C.citizensHint);
});
