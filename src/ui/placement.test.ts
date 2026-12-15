import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isLandTile } from "../engine/pathfinding.ts";
import { planRoad } from "../engine/roads.ts";
import { canPlaceBuilding, createInitialState, getKontor, placeBuilding } from "../engine/simulation.ts";
import { surveySites } from "../engine/sites.ts";
import { DE } from "../i18n/de.ts";
import { PLAN } from "../i18n/planning.ts";
import { renderPlacementBar } from "./panels.ts";

function findWaterTile(state: ReturnType<typeof createInitialState>) {
  const tile = state.tiles.find((t) => !isLandTile(t));
  if (!tile) throw new Error("No water tile found");
  return { x: tile.x, y: tile.y };
}

function findOutsideLandTile(state: ReturnType<typeof createInitialState>) {
  const tile = state.tiles.find((t) => {
    const check = canPlaceBuilding(state, "house", t.x, t.y);
    return !check.ok && check.reason === "outside_territory";
  });
  if (!tile) throw new Error("No outside-territory land tile found");
  return { x: tile.x, y: tile.y };
}

describe("placement previews and mistake prevention", () => {
  it("explains blocked building sites with concise corrective hints and hides confirm", () => {
    const state = createInitialState(1_340_000_042);
    const kontor = getKontor(state)!;
    const validHouse = surveySites(state, "house").best!;
    const water = findWaterTile(state);
    const farLand = findOutsideLandTile(state);

    // Valid site keeps explicit manual confirmation.
    const okHtml = renderPlacementBar(state, "house", validHouse, null, false);
    expect(okHtml).toContain("is-valid");
    expect(okHtml).toContain('data-action="confirm-placement"');
    expect(okHtml).toContain(DE.placement.confirmHint);

    // Occupied by Kontor names the blocking building and drops irrelevant site notes.
    const occupied = renderPlacementBar(state, "house", { x: kontor.x, y: kontor.y }, null, false);
    expect(occupied).toContain("is-invalid");
    expect(occupied).toContain(DE.placementErrors.occupied);
    expect(occupied).toContain(PLAN.placeHint.occupied(DE.buildings.kontor.name));
    expect(occupied).not.toContain(DE.preview.house_market_ok());
    expect(occupied).not.toContain('data-action="confirm-placement"');

    // Occupied by road gives a road-specific hint.
    const roadRes = placeBuilding(state, "road", validHouse.x, validHouse.y);
    expect(roadRes.ok).toBe(true);
    const onRoad = renderPlacementBar(state, "house", validHouse, null, false);
    expect(onRoad).toContain(PLAN.placeHint.occupiedRoad);
    expect(onRoad).not.toContain('data-action="confirm-placement"');

    // Water tap for a fishery explains tapping the green shore instead of water.
    const fisheryWater = renderPlacementBar(state, "fishery", water, null, false);
    expect(fisheryWater).toContain(DE.placementErrors.invalid_terrain);
    expect(fisheryWater).toContain(PLAN.placeHint.fisheryWater);
    expect(fisheryWater).not.toContain('data-action="confirm-placement"');

    // Inland tap for a fishery explains needing the coast.
    const inlandSite = surveySites(state, "house").best!;
    const fisheryInland = renderPlacementBar(state, "fishery", inlandSite, null, false);
    expect(fisheryInland).toContain(DE.placementErrors.needs_coast);
    expect(fisheryInland).toContain(PLAN.placeHint.needs_coast);
    expect(fisheryInland).not.toContain('data-action="confirm-placement"');

    // Outside territory and out of bounds explain how to correct.
    const outside = renderPlacementBar(state, "house", farLand, null, false);
    expect(outside).toContain(DE.placementErrors.outside_territory);
    expect(outside).toContain(PLAN.placeHint.outside_territory);
    expect(outside).not.toContain('data-action="confirm-placement"');

    const oob = renderPlacementBar(state, "house", { x: -1, y: -1 }, null, false);
    expect(oob).toContain(DE.placementErrors.out_of_bounds);
    expect(oob).toContain(PLAN.placeHint.out_of_bounds);
    expect(oob).not.toContain('data-action="confirm-placement"');

    // Resource shortages explain how to replenish and keep site details without confirm.
    const broke = renderPlacementBar({ ...state, gold: 0 }, "house", inlandSite, null, false);
    expect(broke).toContain(DE.placementErrors.not_enough_gold);
    expect(broke).toContain(PLAN.placeHint.not_enough_gold);
    expect(broke).not.toContain('data-action="confirm-placement"');
  });

  it("explains house move previews, blockers, same spot, and market warnings", () => {
    const state = createInitialState(1_340_000_042);
    const kontor = getKontor(state)!;
    const siteA = surveySites(state, "house").best!;
    const placed = placeBuilding(state, "house", siteA.x, siteA.y);
    if (!placed.ok) throw new Error(placed.reason);
    const house = placed.building;
    house.buildProgress = 100;
    house.tier = 2;

    const pick = renderPlacementBar(state, "house", null, null, false, null, "dirt", house.id);
    expect(pick).toContain(PLAN.move.pick);
    expect(pick).not.toContain('data-action="confirm-placement"');

    const sameSpot = renderPlacementBar(state, "house", { x: house.x, y: house.y }, null, false, null, "dirt", house.id);
    expect(sameSpot).toContain("is-valid");
    expect(sameSpot).toContain(PLAN.move.ready(DE.tierHouse[2]));
    expect(sameSpot).toContain(PLAN.move.sameSpot);
    expect(sameSpot).toContain('data-action="confirm-placement"');

    const blockedKontor = renderPlacementBar(state, "house", { x: kontor.x, y: kontor.y }, null, false, null, "dirt", house.id);
    expect(blockedKontor).toContain("is-invalid");
    expect(blockedKontor).toContain(DE.placementErrors.occupied);
    expect(blockedKontor).toContain(PLAN.move.blockedOccupied(DE.buildings.kontor.name));
    expect(blockedKontor).not.toContain('data-action="confirm-placement"');

    const blockedWater = renderPlacementBar(state, "house", findWaterTile(state), null, false, null, "dirt", house.id);
    expect(blockedWater).toContain("is-invalid");
    expect(blockedWater).toContain(PLAN.move.blockedWater);
    expect(blockedWater).not.toContain('data-action="confirm-placement"');

    const blockedFar = renderPlacementBar(state, "house", findOutsideLandTile(state), null, false, null, "dirt", house.id);
    expect(blockedFar).toContain("is-invalid");
    expect(blockedFar).toContain(PLAN.move.blockedTerritory);
    expect(blockedFar).not.toContain('data-action="confirm-placement"');
  });

  it("explains blocked, already-built, and unaffordable road plans without allowing confirm", () => {
    const state = createInitialState(1_340_000_042);
    const site = surveySites(state, "house").best!;
    const from = { x: site.x, y: site.y };
    const next = { x: site.x + 1, y: site.y };

    // Blocked destination in water.
    const waterPlan = planRoad(state, from, findWaterTile(state), "dirt");
    const waterHtml = renderPlacementBar(state, "road", waterPlan.to, null, false, waterPlan, "dirt");
    expect(waterHtml).toContain("is-invalid");
    expect(waterHtml).toContain(PLAN.roadIssue.waterTitle);
    expect(waterHtml).toContain(PLAN.roadIssue.waterHint);
    expect(waterHtml).not.toContain('data-action="confirm-placement"');

    // Blocked destination outside territory.
    const farPlan = planRoad(state, from, findOutsideLandTile(state), "dirt");
    const farHtml = renderPlacementBar(state, "road", farPlan.to, null, false, farPlan, "dirt");
    expect(farHtml).toContain("is-invalid");
    expect(farHtml).toContain(PLAN.roadIssue.territoryTitle);
    expect(farHtml).toContain(PLAN.roadIssue.territoryHint);
    expect(farHtml).not.toContain('data-action="confirm-placement"');

    // Unaffordable stone road shows exact shortfall and suggests Feldweg.
    const stonePlan = planRoad(state, from, next, "stone");
    const brokeHtml = renderPlacementBar({ ...state, gold: 4 }, "road", next, null, false, stonePlan, "stone");
    expect(brokeHtml).toContain("is-invalid");
    expect(brokeHtml).toContain(PLAN.roadIssue.fundsShort(stonePlan.gold - 4, true));
    expect(brokeHtml).not.toContain('data-action="confirm-placement"');

    // Valid road plan keeps manual confirmation.
    const okPlan = planRoad(state, from, next, "dirt");
    const okHtml = renderPlacementBar(state, "road", next, null, false, okPlan, "dirt");
    expect(okHtml).toContain('data-action="confirm-placement"');

    // Existing dirt road suggests switching to Pflaster.
    expect(placeBuilding(state, "road", from.x, from.y).ok).toBe(true);
    expect(placeBuilding(state, "road", next.x, next.y).ok).toBe(true);
    const alreadyDirt = planRoad(state, from, next, "dirt");
    const alreadyDirtHtml = renderPlacementBar(state, "road", next, null, false, alreadyDirt, "dirt");
    expect(alreadyDirtHtml).toContain(PLAN.already);
    expect(alreadyDirtHtml).toContain(PLAN.roadIssue.alreadyCanPave);
    expect(alreadyDirtHtml).not.toContain('data-action="confirm-placement"');
  });

  it("adds mistake-prevention hints to demolish previews", () => {
    const state = createInitialState(1_340_000_042);
    const kontor = getKontor(state)!;
    const site = surveySites(state, "house").best!;

    // Empty ground tap explains tapping directly on a building or road.
    const empty = renderPlacementBar(state, "demolish", site, null, false);
    expect(empty).toContain("is-invalid");
    expect(empty).toContain(DE.placement.nothingToDemolish);
    expect(empty).toContain(PLAN.demolishHint.empty);
    expect(empty).not.toContain('data-action="confirm-placement"');

    // Kontor stays protected with a clear next-step hint.
    const kontorHtml = renderPlacementBar(state, "demolish", kontor, kontor.id, false);
    expect(kontorHtml).toContain("is-invalid");
    expect(kontorHtml).toContain(DE.placement.kontorStays);
    expect(kontorHtml).toContain(PLAN.demolishHint.kontor);
    expect(kontorHtml).not.toContain('data-action="confirm-placement"');

    // Finished house highlights resident loss and reminds about free relocation.
    const placed = placeBuilding(state, "house", site.x, site.y);
    if (!placed.ok) throw new Error(placed.reason);
    placed.building.buildProgress = 100;
    placed.building.tier = 3;
    placed.building.residents = 8;
    const houseDemolish = renderPlacementBar(state, "demolish", site, placed.building.id, false);
    expect(houseDemolish).toContain("has-target");
    expect(houseDemolish).toContain(DE.tierHouse[3]);
    expect(houseDemolish).toContain(`class="tone-warn">${DE.placement.demolishResidents(8)}`);
    expect(houseDemolish).toContain(PLAN.demolishHint.moveInstead);
    expect(houseDemolish).toContain('data-action="confirm-placement"');

    // Paved road uses Pflasterstraße rather than Feldweg.
    const roadPos = { x: site.x + 3, y: site.y };
    const roadRes = placeBuilding(state, "road", roadPos.x, roadPos.y);
    if (!roadRes.ok) throw new Error(roadRes.reason);
    roadRes.building.roadKind = "stone";
    const stoneDemolish = renderPlacementBar(state, "demolish", roadPos, roadRes.building.id, false);
    expect(stoneDemolish).toContain(DE.ui.stone);
    expect(stoneDemolish).toContain('data-action="confirm-placement"');
  });

  it("keeps 44px touch targets and safe action spacing in planning styles", () => {
    const css = readFileSync(new URL("../styles/planning.css", import.meta.url), "utf8");
    expect(css).toContain(".place-bar .btn");
    expect(css).toContain("min-height: 44px");
    expect(css).toContain("min-width: 44px");
    expect(css).toContain(".place-bar.is-demolish .place-actions");
    expect(css).toContain(".place-bar.is-demolish.has-target");
  });
});
