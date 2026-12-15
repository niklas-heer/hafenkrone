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
import { FAMILIES, LIFE } from "../i18n/islandLife.ts";
import { TICKS_PER_DAY } from "../engine/calendar.ts";
import { LETTERS, PEOPLE } from "../i18n/neighbors.ts";
import { renderNeighbors, householdLink } from "./neighbors.ts";
import { renderMemories } from "./story.ts";
import { streetTalk } from "../i18n/streetTalk.ts";
import {
  computeResidentPose,
  type ResidentPose,
  ResidentSimulation,
  SPEAK_SECONDS,
  streetNews,
} from "../render/threeResidentsSim.ts";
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
  it("keeps all six family albums and their doorstep visits with the right letters on reload", () => {
    const {s,homes} = village();
    s.story!.neighbors=homes.map(b=>({home:b.id,opened:0,path:0}));
    expect(renderNeighbors(s)).toContain(LIFE.first);
    expect(renderNeighbors(s)).not.toContain(FAMILIES[0][0]);
    s.tick=37*TICKS_PER_DAY;
    const restored=reload(s);
    for (const [i,home] of homes.entries()) {
      const html=renderNeighbors(restored,i);
      for(const line of FAMILIES[i]!) expect(html).toContain(line);
      expect(html).toContain(LIFE.keepsakes[i]);
      expect(html).toContain(`data-id="life" data-home="${home.id}"`);
      expect(html).not.toContain(LIFE.later);
    }
  });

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
  it("leads from an opened letter to the friend, then waiting post, new faces and open plans", () => {
    const { s, homes } = village();
    const cast = s.story!.neighbors!;
    const next = (from = 0) => /class="folk-next">.*?data-action="folk-page" data-id="(\d)"/s.exec(renderNeighbors(s, from))?.[1];
    expect(next()).toBeUndefined();
    cast[0] = { home: homes[0]!.id, path: 1, opened: 0 };
    s.stats.breadProduced = 8;
    cast[2] = { home: homes[2]!.id, path: 0 };
    const before = JSON.stringify(s);
    expect(next()).toBe("1");
    expect(renderNeighbors(s, 0)).toContain(PEOPLE.people[0].onward);
    expect(JSON.stringify(s)).toBe(before);
    homes[1]!.onFire = true;
    expect(next()).toBe("2");
    expect(renderNeighbors(s, 0)).toContain(PEOPLE.onwardReady("Alva"));
    homes[2]!.onFire = true;
    expect(next()).toBe("3");
    expect(renderNeighbors(s, 0)).toContain(PEOPLE.onwardNew("Sönke"));
    for (const i of [3, 4, 5]) cast[i] = { home: homes[i]!.id, path: 0 };
    expect(next()).toBe("3");
    expect(renderNeighbors(s, 0)).toContain(PEOPLE.onwardPlan("Sönke"));
    homes[1]!.onFire = homes[2]!.onFire = false;
    s.stats.breadProduced = 0;
    cast[1] = { home: homes[1]!.id, path: 0, opened: 0 };
    homes[2]!.residents = 0;
    expect(next()).toBe("3");
    for (const n of cast) Object.assign(n, { path: 0, opened: 0 });
    expect(next()).toBeUndefined();
    expect(renderNeighbors(s, 0)).not.toContain(PEOPLE.someone);
  });
  it("hints at a future neighbor only when nobody is left to visit or return", () => {
    const { s, homes } = village(1);
    s.story!.neighbors = [{ home: homes[0]!.id, path: 1, opened: 0 }];
    const html = renderNeighbors(s, 0);
    expect(html).toContain(PEOPLE.someone);
    expect(html).not.toContain("folk-next");
    expect(html).not.toContain("select-tool");
    s.story!.neighbors.push({ home: null });
    expect(renderNeighbors(s, 0)).not.toContain(PEOPLE.someone);
  });
  it("shows whether Jette's garden already reaches the house and follows its construction", () => {
    const { s, homes } = village(1);
    const home = homes[0]!;
    const html = () => renderNeighbors(s, 0);
    expect(html()).toContain(`${PEOPLE.unmet} · ${PEOPLE.then(PEOPLE.nearby)}`);
    expect(html()).not.toContain(PEOPLE.metNearby);
    const tree = add(s, "linden", home.id);
    expect(html()).toContain(PEOPLE.metNearby);
    expect(html()).not.toContain('data-choice="open"');
    expect(replyToNeighbor(s, 0, home.id, 1)).toBe(true);
    expect(html()).toContain(PEOPLE.fulfilled);
    expect(html()).toContain('data-choice="open"');
    const focus = `class="btn btn-teal" data-action="focus-building" data-id="${tree.id}"`;
    tree.paused = true;
    expect(html()).toContain(PEOPLE.sitePaused);
    expect(html()).toContain(focus);
    tree.paused = false;
    tree.buildProgress = 40;
    expect(html()).toContain(PEOPLE.siteBuilding);
    expect(html()).toContain(focus);
    // A finished tree on the far shore cannot help, so planning beside the house stays useful.
    Object.assign(tree, { buildProgress: 100, x: home.x + 30, y: home.y + 30 });
    expect(html()).toContain(PEOPLE.unmet);
    expect(html()).toContain(`data-action="folk-garden" data-tool="linden" data-home="${home.id}"`);
  });
  it("sends Runa's school plan to research first and to the building menu once it is unlocked", () => {
    const { s, homes } = village();
    expect(replyToNeighbor(s, 4, homes[4]!.id, 0)).toBe(true);
    expect(renderNeighbors(s, 4)).toContain('data-modal="discoveries"');
    s.discoveries = ["tutors"];
    expect(renderNeighbors(s, 4)).toContain('data-action="select-tool" data-tool="school"');
    const school = add(s, "school");
    school.buildProgress = 10;
    expect(renderNeighbors(s, 4)).toContain(`data-action="focus-building" data-id="${school.id}"`);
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
  it("shares a real conversation, takes turns, and resumes the errands without touching island state", () => {
    const { s, homes } = village();
    for (const home of homes) home.residents = 8;
    const green = add(s, "linden", homes[0]!.id);
    const original = JSON.stringify(s);
    const crowd = new ResidentSimulation();
    const seen = new Set<number>();
    let heardBoth = false;
    const cam = { targetX: 0, targetZ: 0, pitchOffset: 0, yaw: 0, distance: 20 };
    const guide = { pedestrians: crowd.agents, carrierPosition: () => undefined, podPosition: () => ({ x: 0, z: 0 }) };
    for (let frame = 0; frame < 320; frame++) {
      const t = frame / 4;
      crowd.update(s, t, 17);
      for (const a of crowd.agents) {
        if (a.active && a.destBuildingId === green.id && a.destCategory === "social") seen.add(a.slot);
      }
      if (heardBoth) continue;
      const a = crowd.agents.find((p) => p.encounter && p.encounter.first === p.slot && p.encounter.elapsed < 0.3);
      if (!a?.encounter) continue;
      const chat = a.encounter;
      const b = crowd.agents[chat.second]!;
      expect(b.encounter).toBe(chat);
      expect([a.gesture, b.gesture]).toEqual(["chat", "chat"]);
      expect(Math.cos(a.targetYaw - b.targetYaw)).toBeCloseTo(-1);
      const walk = new TownVisit("walk", s, cam, false, b.slot);
      walk.update(s, guide, cam, t);
      const line = walk.getView(false).chat!;
      expect(line.replying).toBe(false);
      expect(renderVisit(walk.getView(false))).toContain(line.lines[0]);
      expect(walk.followPartner(guide, b.slot)).toBe(false);
      expect(walk.followPartner(guide, a.slot)).toBe(true);
      walk.update(s, guide, cam, t);
      expect(walk.subject?.id).toBe(a.slot);
      expect(walk.followPartner(guide, b.slot)).toBe(true);
      walk.update(s, guide, cam, t);
      const then = chat.elapsed;
      crowd.update(s, t, 17);
      expect(chat.elapsed).toBe(then);
      crowd.update(s, t + 2, 17);
      crowd.update(s, t + SPEAK_SECONDS + 0.2, 17);
      walk.update(s, guide, cam, t + SPEAK_SECONDS + 0.2);
      expect(walk.getView(false).chat).toEqual({ ...line, replying: true });
      crowd.update(s, t + 5, 17);
      crowd.update(s, t + 7, 17);
      expect(walk.followPartner(guide, a.slot)).toBe(false);
      expect(a.encounter).toBeUndefined();
      expect(b.encounter).toBeUndefined();
      expect(a.activity).not.toBe("pausing");
      heardBoth = true;
      frame += 28;
    }
    expect(heardBoth).toBe(true);
    expect(seen.size).toBeGreaterThan(1);
    expect(JSON.stringify(s)).toBe(original);
  });

  it("shares the latest local milestone briefly, leaving space for seasonal conversations", () => {
    const s = createInitialState();
    s.tick = 100;
    s.story = { firsts: { family: { tick: 20, building: 1 }, light: { tick: 90, building: 1 } }, honors: {} };
    expect(streetNews(s)).toBe("light");
    expect(streetTalk(undefined, 1, false, undefined, false, 0, streetNews(s))[0]).toContain("Licht");
    const seasonal = [0, 1, 2, 3].map((season) => streetTalk(undefined, 2, false, undefined, false, season)[0]);
    expect(new Set(seasonal).size).toBe(4);
    s.tick = 450;
    expect(streetNews(s)).toBeUndefined();
  });

  it("keeps friends' letter callbacks private until both letters have been read", () => {
    expect(streetTalk("linden", 1, false, 0, false).join(" ")).not.toContain("Garnrolle");
    expect(streetTalk("linden", 1, false, 0, true).join(" ")).toContain("Garnrolle");
    expect(streetTalk("fountain", 0, false, undefined, false)[0]).toContain("Tropfen");
    expect(streetTalk(undefined, 0, true, undefined, false)[0]).toContain("Leuchtest");
  });

  it("greets a passing ship with the free arm but never waves at an empty quay or behind its back", () => {
    const { s } = village();
    const crowd = new ResidentSimulation();
    crowd.update(s, 0, 10);
    const a = crowd.agents[0]!;
    Object.assign(a, { x: 10, z: 10, yaw: 0, prop: "basket", gesture: "browse" });
    const pose = () => computeResidentPose(a, {} as ResidentPose, s.trader);
    Object.assign(s.trader, { x: 10, y: 15, phase: "docked", phaseTicks: 6 });
    const still = pose();
    s.trader.phase = "departing";
    expect(pose().leftArmX).toBeLessThan(-2);
    expect(pose().rightArmX).toBe(still.rightArmX);
    s.trader.y = 5;
    expect(pose()).toEqual(still);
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
    expect(renderNeighbors(s, 1)).toContain("zwischen 16 und 18 Uhr unter der Dorflinde");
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
    let met = false;
    const together = new Set<number>();
    for (let frame = 0; frame < 120; frame++) {
      s.tick++;
      crowd.update(s, 600 + (frame + 1) / 4, 16 + frame / 60);
      for (const a of crowd.agents) {
        if (a.rendezvous && a.destBuildingId === park.id && a.neighbor !== undefined) together.add(a.neighbor);
      }
      if (jette.encounter) {
        const partner =
          crowd.agents[jette.encounter.first === jette.slot ? jette.encounter.second : jette.encounter.first]!;
        if (partner.neighbor === 1) met = true;
      }
    }
    expect(together).toEqual(new Set([0, 1]));
    expect(met).toBe(true);
    expect(positions.has(park.id)).toBe(true);
    expect(positions.has(homes[1]!.id)).toBe(true);
    expect(crowd.agents.filter((a) => a.active && a.neighbor === 0)).toHaveLength(1);
  });
});
