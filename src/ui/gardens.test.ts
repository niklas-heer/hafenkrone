import { expect, it } from "vitest";
import { activeTown, decodeArchive, encodeArchive, startArchive } from "../account/archive.ts";
import { GARDENS, gardenImpact } from "../engine/gardens.ts";
import { createInitialState, demolishBuilding, getKontor, placeBuilding, stepSimulation, toggleBuildingPause } from "../engine/simulation.ts";
import { surveySites } from "../engine/sites.ts";
import { emptyProgress, ISLANDS, updateProgress, xpFor } from "../engine/voyages.ts";
import { GARDEN } from "../i18n/gardens.ts";
import { missingBuildings } from "./economy.ts";
import { renderInspector } from "./inspector.ts";
import { renderPlacementBar } from "./panels.ts";
import { renderSurvey } from "./planning.ts";

it.each(ISLANDS)("makes Gartenstadt attainable on $id with starting supplies and suggested plots", ({ seed }) => {
  const town = createInitialState(seed);
  const opening = ["woodcutter", "fishery", "house", "house", "house", "house"] as const;
  // Spread-out streets can need several parks of one kind. Skip suggestions
  // with no benefit, exactly as the build panel does.
  for (const type of [...opening, ...GARDENS, ...GARDENS, ...GARDENS]) {
    const site = surveySites(town, type).best!;
    if (site.reason === "service" && site.value === 0) continue;
    expect(placeBuilding(town, type, site.x, site.y).ok, type).toBe(true);
    for (let tick = 0; tick < 60; tick++) stepSimulation(town);
    if (updateProgress(emptyProgress(), town).earned.includes("gardener")) break;
  }
  expect(updateProgress(emptyProgress(), town).earned).toContain("gardener");
});

it("guides a new town through the three parks and keeps Gartenstadt after a reload and redesign", () => {
  const town = createInitialState(1_340_000_042);
  const harbor = getKontor(town)!;
  town.gold = 4000;
  town.goods.wood = 100;
  for (const type of GARDENS) expect(missingBuildings(town)).not.toContain(type);
  const empty = renderSurvey(town, "rose_garden", null, true);
  expect(empty).toContain(GARDEN.nextHome);
  expect(empty).not.toContain('data-action="suggest"');
  const homes = [[-2, -2], [2, -2], [-2, 2], [2, 2]].map(([dx, dy]) => {
    const built = placeBuilding(town, "house", harbor.x - 5 + dx!, harbor.y - 6 + dy!);
    if (!built.ok) throw Error(built.reason);
    built.building.buildProgress = 100;
    built.building.residents = 6;
    return built.building;
  });
  stepSimulation(town);
  const baseline = homes.map(h => h.satisfaction);
  const archive = startArchive(town);
  const start = town.gold;
  for (const [i, type] of GARDENS.entries()) {
    if (i > 0) expect(renderInspector(town, homes[0]!, false)).toContain(`data-tool="${type}"`);
    expect(renderSurvey(town, type, null, true)).toContain('data-action="suggest"');
    const site = surveySites(town, type).best!;
    const completed = i === 2 ? 4 : 0;
    expect(gardenImpact(town, type, site)).toMatchObject({ improved: 4, completed });
    expect(renderPlacementBar(town, type, site, null, false)).toContain(GARDEN.impact(4, completed));
    const broke = renderPlacementBar({ ...town, gold: 0 }, type, site, null, false);
    expect(broke).toContain(GARDEN.impact(4, completed));
    expect(broke).not.toContain('data-action="confirm-placement"');
    const park = placeBuilding(town, type, site.x, site.y);
    if (!park.ok) throw Error(park.reason);
    expect(toggleBuildingPause(town, park.building.id)).toBe(false);
    expect(renderInspector(town, park.building, false, true)).not.toContain(GARDEN.prize);
    expect(renderInspector(town, park.building, false)).toContain(GARDEN.impact(4, completed));
    expect(renderSurvey(town, type, null, true)).toContain(GARDEN.covered);
    stepSimulation(town);
    expect(homes.map(h => h.satisfaction)).toEqual(baseline.map(n => n + [2, 4, 9][i]!));
    const prev = xpFor(archive.progress);
    archive.progress = updateProgress(archive.progress, town);
    expect(xpFor(archive.progress) - prev).toBe(completed ? 35 : 0);
  }
  expect(start - town.gold).toBe(190);
  const saved = decodeArchive(encodeArchive(archive))!;
  const restored = activeTown(saved);
  const fountain = restored.buildings.find(b => b.type === "fountain")!;
  expect(demolishBuilding(restored, fountain.x, fountain.y).ok).toBe(true);
  stepSimulation(restored);
  expect(restored.buildings.filter(b => b.type === "house").map(h => h.satisfaction)).toEqual(baseline.map(n => n + 4));
  expect(updateProgress(saved.progress, restored).earned).toContain("gardener");
});

it("keeps a letter's garden attached to the right house when the preview moves", () => {
  const town = createInitialState(1_240_001_492);
  const plot = surveySites(town, "house").best!;
  const built = placeBuilding(town, "house", plot.x, plot.y);
  if (!built.ok) throw Error(built.reason);
  const home = built.building;
  home.buildProgress = 100;
  home.residents = 4;
  const free = surveySites(town, "linden");
  const far = [...free.sites.values()].find((site) => site.grade !== "blocked" && !site.value)!;
  const guided = surveySites(town, "linden", null, home.id);
  const near = guided.best!;
  const sheet = (site: typeof near) =>
    renderPlacementBar(town, "linden", site, null, false, null, "dirt", null, undefined, home.id);
  expect(gardenImpact(town, "linden", near).ids).toContain(home.id);
  expect(sheet(near)).toContain(GARDEN.nearHome);
  expect(sheet(near)).toContain('data-action="confirm-placement"');
  expect(guided.sites.has(far.y * town.mapWidth + far.x)).toBe(false);
  expect(sheet(far)).toContain(GARDEN.tooFar);
  expect(sheet(far)).toContain('data-action="suggest"');
  expect(sheet(far)).not.toContain('data-action="confirm-placement"');
  expect(renderSurvey(town, "linden", far, true, null, false, home.id)).toContain(GARDEN.byHome);
  expect(renderPlacementBar(town, "linden", far, null, false)).toContain('data-action="confirm-placement"');
});
