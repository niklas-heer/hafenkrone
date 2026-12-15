import { beforeAll, describe, expect, it } from "vitest";
import { generate } from "../dev/scenarios.ts";
import { fulfillHarborOrder } from "../engine/harbor.ts";
import { bookStall } from "../engine/market.ts";
import { neighbors, replyToNeighbor, settleNeighbors } from "../engine/neighbors.ts";
import { createInitialState, placeBuilding, stepSimulation } from "../engine/simulation.ts";
import { surveySites } from "../engine/sites.ts";
import { PROJECTS, storyOf } from "../engine/story.ts";
import type { GameState } from "../engine/types.ts";
import { PEOPLE } from "../i18n/neighbors.ts";
import { NUDGES } from "../i18n/nudges.ts";
import { currentGoal, NudgeGuide, NUDGE_TIMING as T, nudges, type Nudge, type NudgeMemory } from "./advice.ts";
import { renderNudge } from "./start.ts";

function memory() {
  const saved = new Map<number, string[]>();
  const store: NudgeMemory = {
    read: (seed) => saved.get(seed) ?? [],
    write: (seed, keys) => void saved.set(seed, keys),
  };
  return { saved, store };
}
const keys = (s: GameState) => nudges(s).map((n) => n.key);
const html = (s: GameState, key: string) => renderNudge(s, nudges(s).find((n) => n.key === key) ?? null);

let lighthouse: GameState;
let market: GameState;
let town: GameState;
beforeAll(() => {
  lighthouse = generate("lighthouse");
  market = generate("market");
  town = generate("town");
}, 60_000);

/** Advances only the clock, so a test controls which suggestions are open. */
function wait(guide: NudgeGuide, s: GameState, ticks: number, free = true, open = true) {
  let shown: Nudge | null = null;
  for (let i = 0; i < ticks; i++) {
    s.tick++;
    shown = guide.update(s, free, open);
  }
  return shown;
}

describe("suggestions", () => {
  it("stays silent on a new island while the harbor book asks for a building", () => {
    const s = createInitialState(1492);
    expect(currentGoal(s).advice.action?.kind).toBe("tool");
    expect(nudges(s)).toEqual([]);
  });

  it("introduces the first neighbor, then points at the exact letter that is ready", () => {
    const s = structuredClone(lighthouse);
    const person = neighbors(s).findIndex((n) => n.home !== null);
    expect(html(s, "meet")).toContain(`data-modal="neighbors" data-person="${person}"`);
    const home = neighbors(s)[person]!.home!;
    expect(replyToNeighbor(s, person, home, 0)).toBe(true);
    expect(keys(s)).not.toContain("meet");
    expect(keys(s)).not.toContain(`post-${person}`);
    const house = s.buildings.find((b) => b.id === home)!;
    const garden = s.buildings.find((b) => b.type === "kontor")!;
    s.buildings.push({ ...garden, id: 99_999, type: "rose_garden", x: house.x + 2, y: house.y, buildProgress: 100 });
    expect(html(s, `post-${person}`)).toContain(`data-person="${person}"`);
    expect(replyToNeighbor(s, person, home, "open")).toBe(true);
    expect(keys(s)).not.toContain(`post-${person}`);
  });

  it("offers a dream after the lighthouse until one is followed", () => {
    const s = structuredClone(lighthouse);
    expect(html(s, "dream")).toContain('data-modal="harbor" data-tab="goals"');
    storyOf(s).focus = "garden";
    expect(keys(s)).not.toContain("dream");
  });

  it("invites players to market day and only mentions booking before noon", () => {
    const s = structuredClone(market);
    delete s.story!.stall;
    s.tick = 7 * 1440 + 60;
    expect(html(s, "market")).toContain(NUDGES.market.book[1]);
    expect(bookStall(s, "bread")).toBe(true);
    expect(html(s, "market")).toContain(NUDGES.market.watch[1]);
    expect(keys(s)).not.toContain("stall");
    s.tick += 6 * 60;
    expect(keys(s)).not.toContain("market");
  });

  it("never spends the materials needed for the next goal on a garden", () => {
    const s = structuredClone(lighthouse);
    s.buildings = s.buildings.filter((b) => !["rose_garden", "linden", "fountain"].includes(b.type));
    s.gold = 5000;
    s.goods.wood = 40;
    expect(html(s, "garden")).toContain('data-tool="rose_garden"');
    s.goods.wood = 5;
    expect(keys(s)).not.toContain("garden");
  });
});

/** A settled town whose residents have not been met. Returns their houses in album order. */
function newcomers() {
  const s = structuredClone(town);
  delete s.story!.neighbors;
  settleNeighbors(s, s.buildings.filter((b) => b.type === "house" && b.buildProgress >= 100 && b.residents > 0));
  const homes = s.story!.neighbors!.map((n) => s.buildings.find((b) => b.id === n.home)!);
  expect(homes.length).toBeGreaterThanOrEqual(3);
  return { s, homes };
}
/** Finishes the rose garden Jette asks for. */
function plantRoses(s: GameState, home: GameState["buildings"][number]) {
  const kontor = s.buildings.find((b) => b.type === "kontor")!;
  s.buildings.push({ ...kontor, id: 99_999, type: "rose_garden", x: home.x + 2, y: home.y, buildProgress: 100 });
}
const meets = (s: GameState) => keys(s).filter((key) => key.startsWith("meet"));

describe("later residents", () => {
  it("invites the next resident only after a letter was read", () => {
    const { s, homes } = newcomers();
    s.buildings = s.buildings.filter((b) => b.type !== "rose_garden");
    expect(meets(s)).toEqual(["meet"]);
    expect(replyToNeighbor(s, 0, homes[0]!.id, 0)).toBe(true);
    expect(meets(s)).toEqual([]);
    plantRoses(s, homes[0]!);
    expect(keys(s)).toContain("post-0");
    expect(meets(s)).toEqual([]);
    expect(replyToNeighbor(s, 0, homes[0]!.id, "open")).toBe(true);
    expect(meets(s)[0]).toBe("meet-1");
    const next = nudges(s).find((n) => n.key === "meet-1");
    expect(next).toMatchObject({ code: "meet", person: 1, action: { kind: "open", modal: "neighbors", person: 1 } });
    expect(html(s, "meet-1")).toContain('data-modal="neighbors" data-person="1" data-nudge="meet-1"');
  });

  it("skips residents with a reply, a burning house or no home", () => {
    const { s, homes } = newcomers();
    const cast = s.story!.neighbors!;
    cast[0] = { ...cast[0]!, path: 0, opened: s.tick };
    expect(meets(s)).toContain("meet-1");
    expect(meets(s)).toContain("meet-2");
    homes[1]!.onFire = true;
    expect(meets(s)[0]).toBe("meet-2");
    homes[1]!.onFire = false;
    cast[1] = { ...cast[1]!, home: null };
    expect(meets(s)[0]).toBe("meet-2");
    cast[1] = { home: homes[1]!.id, path: 0 };
    expect(meets(s)).not.toContain("meet-1");
    for (const [i, n] of cast.entries()) cast[i] = { ...n, path: 0, opened: s.tick };
    expect(meets(s)).toEqual([]);
  });

  it("lets a waiting letter go first, even after its reminder was dismissed", () => {
    const { s, homes } = newcomers();
    const cast = s.story!.neighbors!;
    cast[0] = { ...cast[0]!, path: 0 };
    cast[2] = { ...cast[2]!, path: 0, opened: s.tick };
    plantRoses(s, homes[0]!);
    expect(keys(s)).toContain("post-0");
    expect(meets(s)).toEqual([]);
    const guide = new NudgeGuide({ read: () => ["post-0"], write: () => {} });
    guide.update(s, true, true);
    for (let i = 0; i < T.betweenMeets; i++) expect(wait(guide, s, 1)?.code).not.toBe("meet");
  });

  it("has a personal line for everyone in the album", () => {
    expect(NUDGES.meetNext).toHaveLength(PROJECTS.length);
    expect(PEOPLE.people).toHaveLength(PROJECTS.length);
  });

  for (const answer of ["used", "dismissed", "ignored"] as const)
    it(`leaves room for other discoveries once an introduction was ${answer}`, () => {
      const { s } = newcomers();
      const cast = s.story!.neighbors!;
      cast[0] = { ...cast[0]!, path: 0, opened: s.tick };
      const guide = new NudgeGuide(memory().store);
      guide.update(s, true, true);
      const starts: { key: string; tick: number }[] = [];
      let last: string | undefined;
      let end = 0;
      for (let i = 0; i < T.betweenMeets * 2; i++) {
        const shown = wait(guide, s, 1);
        if (last?.startsWith("meet") && shown?.key !== last) end = s.tick;
        if (shown && shown.key !== last) {
          if (shown.key === "meet-2") expect(s.tick - end).toBeGreaterThanOrEqual(T.betweenMeets - 1);
          starts.push({ key: shown.key, tick: s.tick });
          if (answer !== "ignored") guide.settle(answer === "used");
        }
        last = shown?.key;
      }
      const found = starts.map((n) => n.key);
      expect(new Set(found).size).toBe(found.length);
      expect(found).toContain("meet-1");
      expect(found).toContain("meet-2");
      expect(found.slice(found.indexOf("meet-1") + 1, found.indexOf("meet-2")).length).toBeGreaterThan(0);
    });

  it("brings an interrupted introduction back without the long pause", () => {
    const { s } = newcomers();
    const cast = s.story!.neighbors!;
    cast[0] = { ...cast[0]!, path: 0, opened: s.tick };
    const guide = new NudgeGuide({ read: () => ["market", "dream", "stall", "garden", "council", "walk"], write: () => {} });
    guide.update(s, true, true);
    expect(wait(guide, s, T.settle)?.key).toBe("meet-1");
    const home = cast[1]!.home;
    cast[1]!.home = null;
    expect(wait(guide, s, 1)).toBeNull();
    cast[1]!.home = home;
    expect(wait(guide, s, T.afterInterruption + T.settle)?.key).toBe("meet-1");
  });

  it("replays the same story: meet Jette, read the letter, then meet Pelle", () => {
    const holdings = (s: GameState) => JSON.stringify([s.gold, s.goods, s.story, s.buildings.length]);
    const play = () => {
      const { s, homes } = newcomers();
      s.buildings = s.buildings.filter((b) => b.type !== "rose_garden");
      const guide = new NudgeGuide(memory().store);
      guide.update(s, true, true);
      const log: string[] = [];
      for (let i = 0; i < T.betweenMeets * 3 && log.at(-1) !== "meet-1"; i++) {
        stepSimulation(s);
        // The growing town needs more supplies. That repair comes before any suggestion.
        const { advice } = currentGoal(s);
        if (s.tick % 60 === 0 && advice.code === "capacity" && advice.action?.kind === "tool") {
          const site = surveySites(s, advice.action.tool).best;
          if (site) placeBuilding(s, advice.action.tool, site.x, site.y);
        }
        const before = holdings(s);
        const shown = guide.update(s, true, true);
        // A suggestion only points. It never opens, spends or decides anything.
        expect(holdings(s)).toBe(before);
        if (!shown) continue;
        log.push(shown.key);
        guide.settle(true);
        if (shown.key === "meet") {
          expect(replyToNeighbor(s, 0, homes[0]!.id, 0)).toBe(true);
          plantRoses(s, homes[0]!);
        }
        if (shown.key === "post-0") expect(replyToNeighbor(s, 0, homes[0]!.id, "open")).toBe(true);
      }
      return log;
    };
    const log = play();
    expect(log.filter((key) => /^(meet|post)/.test(key))).toEqual(["meet", "post-0", "meet-1"]);
    expect(log.indexOf("meet-1") - log.indexOf("post-0")).toBeGreaterThan(1);
    expect(play()).toEqual(log);
  });
});

describe("pacing", () => {
  const town = () => structuredClone(lighthouse);
  const settled = (s: GameState, store: NudgeMemory) => {
    const guide = new NudgeGuide(store);
    // With an open goal card there is nothing to resume.
    guide.update(s, true, true);
    return guide;
  };

  it("waits for a lull, rests after use and does not repeat itself on the next visit", () => {
    const { store } = memory();
    const s = town();
    const guide = settled(s, store);
    expect(wait(guide, s, T.settle - 1)).toBeNull();
    const first = wait(guide, s, 1)!;
    expect(first).not.toBeNull();
    guide.settle(true);
    expect(wait(guide, s, T.afterUse - 1)).toBeNull();
    expect(wait(guide, s, T.settle + 2)?.key).not.toBe(first.key);

    const again = structuredClone(s);
    const next = wait(settled(again, store), again, T.settle);
    expect(next?.key).not.toBe(first.key);
  });

  it("rests longer after a dismissal and lets ignored suggestions return on the next visit", () => {
    const { store } = memory();
    const s = town();
    const guide = settled(s, store);
    const first = wait(guide, s, T.settle)!;
    expect(wait(guide, s, T.visible)).toBeNull();
    expect(wait(guide, s, T.afterIgnore - 1)).toBeNull();
    const second = wait(guide, s, T.settle + 2)!;
    expect(second.key).not.toBe(first.key);
    guide.settle(false);
    expect(wait(guide, s, T.afterDismiss - 1)).toBeNull();

    const again = structuredClone(s);
    expect(wait(settled(again, store), again, T.settle)?.key).toBe(first.key);
  });

  it("hides while the player is busy or a house burns, then keeps the same suggestion", () => {
    const { store } = memory();
    const s = town();
    const guide = settled(s, store);
    const first = wait(guide, s, T.settle)!;
    expect(wait(guide, s, T.visible * 2, false)).toBeNull();
    expect(wait(guide, s, 1)?.key).toBe(first.key);
    const house = s.buildings.find((b) => b.type === "house")!;
    house.onFire = true;
    expect(wait(guide, s, 1)).toBeNull();
  });

  it("recaps the next step at once on return, unless the goal card is open", () => {
    const s = town();
    const card = new NudgeGuide(memory().store);
    expect(card.update(s, true, true)).toBeNull();

    const guide = new NudgeGuide(memory().store);
    expect(guide.update(s, false, false)).toBeNull();
    const back = guide.update(s, true, false);
    expect(back?.code).toBe("resume");
    expect(renderNudge(s, back)).toContain(NUDGES.resume);
    guide.settle(false);
    expect(wait(guide, s, T.afterDismiss - 1, true, false)).toBeNull();

    const fresh = createInitialState(1492);
    expect(new NudgeGuide(memory().store).update(fresh, true, false)).toBeNull();
  });

  it("forgets old answers when the island starts over", () => {
    const { saved, store } = memory();
    saved.set(1492, ["meet", "dream"]);
    new NudgeGuide(store).update(createInitialState(1492), true, true);
    expect(store.read(1492)).toEqual([]);
  });

  it("stays sparse through a first hour and never talks over a required building", () => {
    const s = createInitialState(1_240_001_492);
    const guide = new NudgeGuide(memory().store);
    const starts: { key: string; tick: number }[] = [];
    let last: string | undefined;
    while (s.tick < 60 * 240) {
      const { advice, index, total } = currentGoal(s);
      const shown = guide.update(s, true, true);
      if (shown && index < total) expect(advice.action?.kind).not.toBe("tool");
      // A fire or a required building may interrupt a suggestion. Its return is not a new one.
      if (shown && shown.key !== last) starts.push({ key: shown.key, tick: s.tick });
      last = shown?.key ?? last;
      if (s.tick % 60 === 0) {
        if (advice.action?.kind === "tool") {
          const site = surveySites(s, advice.action.tool).best;
          if (site) placeBuilding(s, advice.action.tool, site.x, site.y);
        }
        if (advice.code === "deliver_order") fulfillHarborOrder(s);
      }
      stepSimulation(s);
    }
    const found = starts.map((n) => n.key);
    expect(found).toContain("meet");
    expect(found).toContain("dream");
    expect(found).toContain("market");
    // After the opening minutes, at least two quiet minutes pass between two suggestions.
    const later = starts.filter((n) => n.tick > 5 * 240);
    expect(new Set(later.map((n) => n.key)).size).toBe(later.length);
    later.slice(1).forEach((n, i) => expect(n.tick - later[i]!.tick).toBeGreaterThanOrEqual(T.visible + T.afterIgnore));
    expect(found.length).toBeLessThanOrEqual(10);
  }, 60_000);
});
