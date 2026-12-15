import { beforeAll, describe, expect, it } from "vitest";
import { generate } from "../dev/scenarios.ts";
import { fulfillHarborOrder } from "../engine/harbor.ts";
import { bookStall } from "../engine/market.ts";
import { neighbors, replyToNeighbor } from "../engine/neighbors.ts";
import { createInitialState, placeBuilding, stepSimulation } from "../engine/simulation.ts";
import { surveySites } from "../engine/sites.ts";
import { storyOf } from "../engine/story.ts";
import type { GameState } from "../engine/types.ts";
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
beforeAll(() => {
  lighthouse = generate("lighthouse");
  market = generate("market");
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
