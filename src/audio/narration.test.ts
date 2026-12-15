import { describe, expect, it } from "vitest";
import { NARRATION } from "../i18n/narration.ts";
import {
  CALM_MS,
  GAP_LOW_MS,
  GAP_NORMAL_MS,
  NARRATION_RULES,
  NarrationDirector,
  WINDOW_MAX,
  WINDOW_MS,
  narrationEventFor,
} from "./narration.ts";

const S = 1000;
const MIN = 60 * S;
/** A point well past the calm opening of a session. */
const LATER = CALM_MS + 10 * S;

/** A director whose session started at 0 and is now past its calm opening with nothing spoken. */
function settled(): NarrationDirector {
  const d = new NarrationDirector();
  d.offer([], 0);
  return d;
}

describe("NarrationDirector", () => {
  it("has a rule and at least one line for every narration event", () => {
    for (const event of Object.keys(NARRATION) as (keyof typeof NARRATION)[]) {
      expect(NARRATION_RULES[event]).toBeDefined();
      expect(NARRATION[event].length).toBeGreaterThan(0);
    }
  });

  it("speaks the welcome right away in a fresh session", () => {
    const d = new NarrationDirector();
    d.offer(["welcome"], 0);
    expect(d.take(100)).toEqual({ event: "welcome", index: 0 });
    expect(d.take(200)).toBeNull();
  });

  it("ignores unknown codes and maps the fire station to the extinguished line", () => {
    const d = settled();
    d.offer(["building_placed", "nonsense"], LATER);
    expect(d.take(LATER)).toBeNull();
    expect(narrationEventFor("fire_put_out_by_station")).toBe("fire_extinguished");
    d.offer(["fire_put_out_by_station"], LATER);
    expect(d.take(LATER)).toEqual({ event: "fire_extinguished", index: 0 });
  });

  it("keeps only the most important pending line and lets the lighthouse win", () => {
    const d = settled();
    d.offer(["sunset", "fish_shortage"], LATER);
    d.offer(["harbor_5"], LATER + 10);
    d.offer(["fire_started", "harbor_4"], LATER + 20);
    expect(d.take(LATER + 30)?.event).toBe("harbor_5");
    expect(d.take(LATER + 40)).toBeNull();
  });

  it("waits out the lighthouse's moment instead of dropping it while the narrator is busy", () => {
    const d = settled();
    d.offer(["harbor_5"], LATER);
    expect(d.take(LATER + 45 * S)?.event).toBe("harbor_5");
  });

  it("drops a fire warning that could not be spoken promptly", () => {
    const d = settled();
    d.offer(["fire_started"], LATER);
    expect(d.take(LATER + 20 * S)).toBeNull();
  });

  it("drops a pending alert once its resolution arrives", () => {
    const d = settled();
    d.offer(["fire_started"], LATER);
    d.offer(["fire_put_out_by_station"], LATER + 1 * S);
    expect(d.take(LATER + 2 * S)?.event).toBe("fire_extinguished");

    const e = settled();
    e.offer(["drought_started", "drought_ended"], LATER);
    expect(e.take(LATER)?.event).toBe("drought_ended");
    expect(e.take(LATER + GAP_NORMAL_MS)).toBeNull();
  });

  it("does not refresh a pending line that the game keeps offering", () => {
    const d = settled();
    for (let t = LATER; t <= LATER + 7 * S; t += 16) d.offer(["low_treasury"], t);
    expect(d.take(LATER + 9 * S)).toBeNull();
  });

  it("leaves quiet between announcements", () => {
    const d = settled();
    d.offer(["discovery"], LATER);
    expect(d.take(LATER)?.event).toBe("discovery");
    d.offer(["fish_shortage"], LATER + 10 * S);
    expect(d.take(LATER + 11 * S)).toBeNull();
    expect(d.take(LATER + GAP_NORMAL_MS)?.event).toBe("fish_shortage");
  });

  it("throttles each subject so a burst of fires is announced once", () => {
    const d = settled();
    let spoken = 0;
    for (let t = LATER; t < LATER + 80 * S; t += 2 * S) {
      d.offer(["fire_started"], t);
      if (d.take(t)?.event === "fire_started") spoken++;
    }
    expect(spoken).toBe(1);
  });

  it("alternates variants for repeated events", () => {
    const d = settled();
    const indices: number[] = [];
    for (let t = LATER; indices.length < 3 && t < LATER + 20 * MIN; t += 10 * S) {
      d.offer(["fire_started"], t);
      const pick = d.take(t);
      if (pick) indices.push(pick.index);
    }
    expect(indices).toEqual([0, 1, 0]);
  });

  it("keeps the opening calm: notable lines are audible, flavor waits", () => {
    const d = new NarrationDirector();
    d.offer(["welcome"], 0);
    expect(d.take(0)?.event).toBe("welcome");
    d.offer(["trader_arrived", "festival", "sunset"], 10 * S);
    expect(d.take(20 * S)).toBeNull();
    d.offer(["upgrade_settlers"], 30 * S);
    expect(d.take(30 * S)?.event).toBe("upgrade_settlers");
    d.offer(["harbor_1"], 32 * S);
    expect(d.take(35 * S)?.event).toBe("harbor_1");
    d.offer(["trader_arrived"], LATER);
    expect(d.take(LATER)?.event).toBe("trader_arrived");
  });

  it("announces the first trader in an otherwise quiet opening, never after departure", () => {
    const d = new NarrationDirector();
    d.offer(["welcome"], 0);
    d.take(0);
    d.offer(["trader_arrived"], 37 * S);
    expect(d.take(37 * S)?.event).toBe("trader_arrived");
    d.reset();
    d.offer(["trader_arrived", "trader_departed", "illness_started", "illness_cured", "constructor"], 0);
    expect(d.take(S)).toBeNull();
  });

  it("speaks traders and festivals ever more rarely", () => {
    const d = settled();
    const spokenAt: number[] = [];
    for (let t = LATER; t < LATER + 60 * MIN; t += 5 * S) {
      d.offer(["trader_arrived"], t);
      if (d.take(t)) spokenAt.push(t);
    }
    expect(spokenAt.length).toBeLessThanOrEqual(4);
    const gaps = spokenAt.slice(1).map((t, i) => t - spokenAt[i]!);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]!).toBeGreaterThan(gaps[i - 1]!);
    expect(gaps[0]!).toBeGreaterThanOrEqual(5 * MIN);
  });

  it("speaks milestones and the welcome only once", () => {
    const d = settled();
    d.offer(["harbor_2"], LATER);
    expect(d.take(LATER)?.event).toBe("harbor_2");
    d.offer(["harbor_2"], LATER + MIN);
    expect(d.take(LATER + MIN)).toBeNull();
  });

  it("caps the overall pace even when every event fires constantly at triple speed", () => {
    const d = settled();
    const codes = Object.keys(NARRATION).filter((c) => !c.startsWith("harbor_") && c !== "welcome" && c !== "return" && c !== "voyage");
    const spokenAt: number[] = [];
    // A frame every 16 ms for ten minutes, every code each frame.
    for (let t = LATER; t < LATER + 10 * MIN; t += 16) {
      d.offer(codes, t);
      const pick = d.take(t);
      if (pick) spokenAt.push(t);
    }
    for (let i = 0; i < spokenAt.length; i++) {
      const inWindow = spokenAt.filter((t) => t >= spokenAt[i]! && t < spokenAt[i]! + WINDOW_MS).length;
      expect(inWindow).toBeLessThanOrEqual(WINDOW_MAX + 3);
    }
    expect(spokenAt.length).toBeLessThan(30);
    expect(spokenAt.length).toBeGreaterThan(5);
  });

  it("spaces low-value lines further apart than ordinary ones", () => {
    const d = settled();
    d.offer(["discovery"], LATER);
    expect(d.take(LATER)?.event).toBe("discovery");
    d.offer(["sunset"], LATER + GAP_NORMAL_MS);
    expect(d.take(LATER + GAP_NORMAL_MS)).toBeNull();
    d.offer(["sunset"], LATER + GAP_LOW_MS);
    expect(d.take(LATER + GAP_LOW_MS)?.event).toBe("sunset");
  });

  it("is deterministic and forgets everything on reset", () => {
    const run = (d: NarrationDirector) => {
      const out: string[] = [];
      for (let t = 0; t < 5 * MIN; t += 250) {
        d.offer(t % 7000 === 0 ? ["order", "fire_started", "sunset", "welcome"] : [], t);
        const pick = d.take(t);
        if (pick) out.push(`${t}:${pick.event}:${pick.index}`);
      }
      return out;
    };
    const d = new NarrationDirector();
    const first = run(d);
    d.reset();
    expect(run(d)).toEqual(first);
    expect(run(new NarrationDirector())).toEqual(first);
  });
});
