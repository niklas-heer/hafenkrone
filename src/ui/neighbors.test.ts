import { describe, expect, it } from "vitest";
import { activeTown, decodeArchive, encodeArchive, startArchive } from "../account/archive.ts";
import { createInitialState, demolishBuilding, placeBuilding, stepSimulation } from "../engine/simulation.ts";
import { surveySites } from "../engine/sites.ts";
import { hasPost, neighbors, PROJECTS, replyToNeighbor } from "../engine/neighbors.ts";
import { readStory } from "../engine/story.ts";
import { DISCOVERIES } from "../engine/discoveries.ts";
import { createShipping } from "../engine/shipping.ts";
import { moveHouse } from "../engine/housing.ts";
import { gardenImpact } from "../engine/gardens.ts";
import type { GameState, BuildingType } from "../engine/types.ts";
import { LETTERS, PEOPLE } from "../i18n/neighbors.ts";
import { renderNeighbors, householdLink } from "./neighbors.ts";
import { renderMemories } from "./story.ts";
import { ResidentSimulation } from "../render/threeResidentsSim.ts";
import { TownVisit } from "../render/townVisit.ts";
import { renderVisit } from "./islandView.ts";

function add(s: GameState, t: BuildingType, home?: number) {
  const p = surveySites(s, t, undefined, home).best!;
  const result = placeBuilding(s, t, p.x, p.y);
  if (!result.ok) throw Error(t + " " + result.reason);
  result.building.buildProgress = 100;
  return result.building;
}
function village(count = 6) {
  const s = createInitialState(1240001492);
  s.gold = 5000;
  s.goods.wood = s.goods.tools = 95;
  const homes = Array.from({ length: count }, () => add(s, "house"));
  stepSimulation(s);
  return { s, homes };
}
const reload = (s: GameState) => activeTown(decodeArchive(encodeArchive(startArchive(s)))!);

describe("letters from the neighborhood", () => {
  it("welcomes old towns without affecting the economy, random stream or clock", () => {
    const { s, homes } = village(2);
    delete s.story;
    const data = JSON.parse(encodeArchive(startArchive(s)));
    data.version = 8;
    const old = activeTown(decodeArchive(JSON.stringify(data))!);
    const before = JSON.stringify(old);
    expect(renderNeighbors(old)).toContain(PEOPLE.people[0].name);
    expect(renderNeighbors(old)).not.toContain(PEOPLE.people[2].name);
    expect(householdLink(old, homes[1]!)).toContain(PEOPLE.people[1].name);
    expect(JSON.stringify(old)).toBe(before);
    expect(replyToNeighbor(old, 0, homes[0]!.id, 1)).toBe(true);
    for (let i = 0; i < 240; i++) {
      stepSimulation(s);
      stepSimulation(old);
    }
    expect([old.rngState, old.tick, old.gold, old.goods, old.carts]).toEqual([
      s.rngState,
      s.tick,
      s.gold,
      s.goods,
      s.carts,
    ]);
  });
  it("keeps a family together through moving, demolition, a vacant period and resettlement", () => {
    const { s, homes } = village(2);
    const house = homes[0]!;
    expect(replyToNeighbor(s, 0, house.id, 1)).toBe(true);
    const site = surveySites(s, "house", house.id).best!;
    expect(moveHouse(s, house.id, site.x, site.y)).toBe(true);
    expect(neighbors(s)[0]!.home).toBe(house.id);
    const tree = add(s, "linden", house.id);
    expect(hasPost(s)).toBe(true);
    expect(demolishBuilding(s, tree.x, tree.y).ok).toBe(true);
    expect(hasPost(s)).toBe(false);
    expect(replyToNeighbor(s, 0, house.id, "open")).toBe(false);
    expect(replyToNeighbor(s, 0, house.id, 0)).toBe(true);
    add(s, "rose_garden", house.id);
    expect(replyToNeighbor(s, 0, house.id, "open")).toBe(true);
    expect(demolishBuilding(s, house.x, house.y).ok).toBe(true);
    stepSimulation(s);
    expect(neighbors(s)[0]!.home).toBeNull();
    const next = reload(s);
    expect(renderNeighbors(next, 0)).toContain(LETTERS.rose_garden[3]);
    const newHome = add(next, "house");
    stepSimulation(next);
    expect(neighbors(next).map((n) => n.home)).toEqual([newHome.id, homes[1]!.id]);
    expect(replyToNeighbor(next, 0, house.id, 1)).toBe(false);
    expect(renderNeighbors(next, 0)).toContain(LETTERS.rose_garden[3]);
  });
  it.each([0, 1] as const)("checks all six endings, along path %s, and opens each letter once", (path) => {
    const { s, homes } = village();
    for (const [i, b] of homes.entries()) {
      expect(replyToNeighbor(s, i, b.id, path)).toBe(true);
      expect(replyToNeighbor(s, i, b.id, "open")).toBe(false);
    }
    expect(hasPost(s)).toBe(false);
    const garden = PROJECTS[0][path];
    const park = add(s, garden, homes[0]!.id);
    expect(gardenImpact(s, garden, park, park.id).ids).toContain(homes[0]!.id);
    add(s, PROJECTS[1][path]);
    s.discoveries = DISCOVERIES.map((d) => d.id);
    if (path === 0) add(s, "school");
    else add(s, "fountain", homes[5]!.id);
    Object.assign(s.stats, { breadProduced: 8, ciderProduced: 6, toolsProduced: 25, contractsCompleted: 2 });
    s.shipping = createShipping(s);
    s.shipping.voyages = 3;
    const before = { ...s.goods };
    for (const [i, b] of homes.entries()) {
      expect(hasPost(s)).toBe(true);
      expect(renderNeighbors(s, i)).toContain('data-choice="open"');
      expect(replyToNeighbor(s, i, b.id, "open")).toBe(true);
      expect(replyToNeighbor(s, i, b.id, "open")).toBe(false);
      expect(replyToNeighbor(s, i, b.id, path === 1 ? 0 : 1)).toBe(false);
    }
    expect(hasPost(s)).toBe(false);
    expect(s.goods).toEqual(before);
    const after = reload(s);
    expect(after.story).toEqual(s.story);
    for (const [i, pair] of PROJECTS.entries()) {
      const html = renderNeighbors(after, i);
      expect(html).toContain(LETTERS[pair[path]][3]);
      expect(html).toContain(PEOPLE.people[i]!.sequel);
      expect(renderMemories(after)).toContain(PEOPLE.people[i]!.name);
    }
  });
  it("rejects malformed, future and stale replies", () => {
    const { s, homes } = village(2);
    s.story!.neighbors = JSON.parse(
      '[{"home":-1,"path":1,"opened":-7},{"home":null,"path":0,"opened":999},null,{"path":5},false,[],{}]',
    );
    readStory(s);
    expect(neighbors(s)).toHaveLength(6);
    expect(neighbors(s).every((n) => n.opened === undefined)).toBe(true);
    expect(replyToNeighbor(s, 0, homes[1]!.id, 0)).toBe(false);
    expect(replyToNeighbor(s, 8, homes[0]!.id, 0)).toBe(false);
  });
  it("visits a specific neighbor in matching colors, walks to a chosen garden, and visits a friend", () => {
    const { s, homes } = village(2);
    const park = add(s, "linden", homes[0]!.id);
    add(s, "weaver");
    for (const [i, h] of homes.entries()) {
      h.residents = 6;
      replyToNeighbor(s, i, h.id, i === 0 ? 1 : 0);
      replyToNeighbor(s, i, h.id, "open");
    }
    const crowd = new ResidentSimulation();
    crowd.update(s, 0, 10);
    const jette = crowd.agents.find((a) => a.neighbor === 0)!;
    const cam = { targetX: 0, targetZ: 0, pitchOffset: 0, yaw: 0, distance: 20 };
    const tour = new TownVisit("walk", s, cam, false, jette.slot);
    const guide = { pedestrians: crowd.agents, carrierPosition: () => undefined, podPosition: () => ({ x: 0, z: 0 }) };
    tour.update(s, guide, cam, 0);
    expect(renderVisit(tour.getView(false))).toContain("Jette");
    expect(jette.appearance.garmentColor).toBe(0xad4532);
    const positions = new Set<number | null>();
    for (let i = 1; i <= 2400; i++) {
      s.tick++;
      crowd.update(s, i / 4, 11);
      positions.add(jette.destBuildingId);
    }
    expect(positions.has(park.id)).toBe(true);
    expect(positions.has(homes[1]!.id)).toBe(true);
    expect(crowd.agents.filter((a) => a.active && a.neighbor === 0)).toHaveLength(1);
  });
});
