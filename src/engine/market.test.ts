import { it, expect } from "vitest";
import { bookStall, marketNoon, marketOffer, rememberTown } from "./market.ts";
import { deserializeGameState, serializeGameState } from "./save.ts";
import { createInitialState } from "./simulation.ts";
import { settleNeighbors } from "./neighbors.ts";
import { DAYS_PER_YEAR, TICKS_PER_DAY } from "./calendar.ts";
import { storyOf } from "./story.ts";

function town() {
  const s = createInitialState();
  const b = s.buildings[0]!;
  s.buildings.push({ ...b, type: "market", id: 40, buildProgress: 100, paused: false, onFire: false });
  return s;
}
it("sells once, right at noon, and never dips into reserves", () => {
  const s = town();
  expect(bookStall(s, "gold")).toBe(false);
  expect(bookStall(s, "cloth")).toBe(true);
  s.tick = 180;
  s.goods.cloth = 19;
  const gold = s.gold;
  marketNoon(s);
  expect(s.story?.marketDay?.income).toBe(0);
  expect(s.goods.cloth).toBe(19);
  s.goods.cloth++;
  marketNoon(s);
  expect(s.gold).toBe(gold);
  s.tick = marketOffer(s, "cloth").tick;
  expect(s.tick).toBe(7 * TICKS_PER_DAY + 180);
  marketNoon(s);
  expect([s.goods.cloth, s.gold]).toEqual([12, gold + 580]);
  expect(deserializeGameState(serializeGameState(s))?.story?.stall).toBe("cloth");
  expect(bookStall(s, "stop")).toBe(true);
});
it("quotes the right season even between midnight and the opening hour", () => {
  const s = town();
  for (let i = 0; i < 12; i++) {
    s.tick = 7 * i * TICKS_PER_DAY - 280;
    const offer = marketOffer(s, "harvest");
    expect(offer.tick).toBe(7 * i * TICKS_PER_DAY + 180);
    expect(offer.good).toBe(["wool", "grain", "apples", "cider"][Math.floor((i * 7) / 3) % 4]);
  }
});
it("keeps a shared tradition and dates after a household changes address", () => {
  const s = town();
  const h = {
    ...s.buildings[0]!,
    id: 41,
    residents: 4,
    tier: 2 as const,
    type: "house" as const,
    onFire: false,
    buildProgress: 100,
  };
  const friend = { ...h, id: 42 };
  s.buildings.push(h, friend);
  storyOf(s).neighbors = [
    { home: h.id, path: 0, opened: 100 },
    { home: friend.id, path: 1, opened: 105 },
  ];
  s.tick = 180;
  rememberTown(s);
  h.x += 2;
  h.id = 43;
  settleNeighbors(s, [h, friend]);
  s.tick += DAYS_PER_YEAR * TICKS_PER_DAY;
  rememberTown(s);
  const n = deserializeGameState(serializeGameState(s))!.story!.neighbors![0]!;
  expect(n.home).toBe(43);
  expect(n.memories).toEqual({ arrival: 180, upstairs: 180, market: 180, anniversary: s.tick });
});
