import { DAYS_PER_SEASON, DAYS_PER_YEAR, START_HOUR, TICKS_PER_DAY, TICKS_PER_HOUR } from "./calendar.ts";
import { fairOn, islandDay } from "./islandLife.ts";
import { gardenCoverage } from "./gardens.ts";
import { STALLS, storyOf, type Stall } from "./story.ts";
import type { GameState } from "./types.ts";

export const MARKET_RESERVE = 12;
export const MARKET_LOT = 8;
const crops = ["wool", "grain", "apples", "cider"] as const;
const noon = (12 - START_HOUR) * TICKS_PER_HOUR;
export function marketOffer(s: GameState, stall: Stall) {
  const day = islandDay(s.tick);
  const ahead = fairOn(day) && s.tick < day * TICKS_PER_DAY + noon ? 0 : 7 - (day % 7);
  return offerOn(stall, day + ahead);
}
function offerOn(stall: Stall, next: number) {
  const season = Math.floor(next / DAYS_PER_SEASON) % 4;
  const good = stall === "harvest" ? crops[season]! : stall;
  const income = stall === "harvest" ? 380 : stall === "bread" ? 520 : 580;
  return { good, income, tick: next * TICKS_PER_DAY + noon };
}
export function hasSquare(s: GameState) {
  return s.buildings.some((b) => b.type === "market" && b.buildProgress >= 100 && !b.paused && !b.onFire);
}
export function bookStall(s: GameState, id: string) {
  if (id === "stop" && s.story?.stall) {
    delete s.story.stall;
    return true;
  }
  const stall = STALLS.find((k) => k === id);
  if (!stall || !hasSquare(s) || s.story?.stall === stall) return false;
  storyOf(s).stall = stall;
  return true;
}
// One settlement at noon. Missed deliveries never become debt or a queue.
export function marketNoon(s: GameState) {
  const stall = s.story?.stall;
  if (
    !stall ||
    s.tick % TICKS_PER_DAY !== noon ||
    !fairOn(islandDay(s.tick)) ||
    s.story?.marketDay?.tick === s.tick
  )
    return;
  const { good, income } = offerOn(stall, islandDay(s.tick));
  const paid = hasSquare(s) && s.goods[good] >= MARKET_RESERVE + MARKET_LOT;
  if (paid) {
    s.goods[good] -= MARKET_LOT;
    s.gold += income;
  }
  storyOf(s).marketDay = { tick: s.tick, good, income: paid ? income : 0 };
}

// Household dates follow the people. A new tenant never inherits a predecessor's timeline.
export function rememberTown(s: GameState) {
  const cast = s.story?.neighbors;
  if (!cast?.length || s.tick % TICKS_PER_HOUR !== 0) return;
  const market = fairOn(islandDay(s.tick)) && s.tick % TICKS_PER_DAY === noon;
  for (const [i, n] of cast.entries()) {
    if (
      !n.home ||
      (n.memories?.anniversary !== undefined &&
        n.memories.calling !== undefined &&
        n.memories.market !== undefined &&
        n.memories.upstairs !== undefined)
    )
      continue;
    const b = s.buildings.find((b) => b.id === n.home);
    if (!b || !b.residents || b.onFire) continue;
    const m = (n.memories ??= {});
    m.arrival ??= s.tick;
    if (b.tier > 1) m.upstairs ??= s.tick;
    if (market && cast[i ^ 1]?.home && n.opened !== undefined && cast[i ^ 1]?.opened !== undefined)
      m.market ??= s.tick;
    if (
      m.calling === undefined &&
      ((i === 0 && gardenCoverage(s)(b).kinds.length > 0) ||
        (i === 1 &&
          s.story?.marketDay?.good === "cloth" &&
          s.story.marketDay.income &&
          s.story.marketDay.tick === s.tick) ||
        (i === 2 &&
          (s.stats.breadProduced ?? 0) > 0 &&
          s.story?.firsts.festival &&
          s.story.firsts.festival.tick >= m.arrival) ||
        (i === 3 && (s.shipping?.voyages ?? 0) >= 3) ||
        (i === 4 && (s.discoveries?.length ?? 0) >= 4) ||
        (i === 5 && market && s.buildings.some((b) => b.type === "fountain" && !b.onFire && !b.paused)))
    )
      m.calling = s.tick;
    if (s.tick - m.arrival >= DAYS_PER_YEAR * TICKS_PER_DAY) m.anniversary ??= s.tick;
  }
}
