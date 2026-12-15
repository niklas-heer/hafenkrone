import { DAYS_PER_SEASON, DAYS_PER_YEAR, TICKS_PER_DAY, TICKS_PER_HOUR, START_HOUR } from "./calendar.ts";
import { nextRandom } from "./rng.ts";
import { residentHome } from "./neighbors.ts";
import type { GameState, Building, BuildingType } from "./types.ts";
import type { Neighbor } from "./story.ts";

export const TRADITIONS = ["blossom", "music", "harvest", "lanterns"] as const;
export type Gathering = "market" | (typeof TRADITIONS)[number];

export function islandDay(tick: number) {
  return Math.floor((tick + START_HOUR * TICKS_PER_HOUR) / TICKS_PER_DAY);
}

export function fairOn(day: number) {
  return day % 7 === 0;
}

export function traditionOn(day: number) {
  if (day % DAYS_PER_SEASON !== 1) return;
  return TRADITIONS[Math.floor((day % DAYS_PER_YEAR) / DAYS_PER_SEASON)]!;
}

export function gathering(day: number, hour: number): Gathering | undefined {
  if (fairOn(day) && hour >= 9 && hour < 14) return "market";
  const tradition = traditionOn(day);
  if (tradition && hour >= (tradition === "lanterns" ? 17 : 16) && hour < 21) return tradition;
}

export function nextMarket(day: number, hour: number) {
  return day + (fairOn(day) && hour < 14 ? 0 : 7 - (day % 7));
}

export function nextTradition(day: number, hour: number) {
  const offset = (1 - (day % DAYS_PER_SEASON) + DAYS_PER_SEASON) % DAYS_PER_SEASON;
  return day + (offset === 0 && hour >= 21 ? DAYS_PER_SEASON : offset);
}

// An isolated daily draw keeps weather independent from fires, trade and saves.
// The first shower comes after the opening market. The rainbow fades before dusk.
export function showerStart(seed: number, day: number): number | undefined {
  const draw = nextRandom(seed ^ Math.imul(day + 1, 0x759d4e13));
  if (day && draw.value > 0.46 && day % 4 !== 0) return;
  return fairOn(day) ? 14 : 9 + Math.floor(nextRandom(draw.nextState).value * 5);
}
function pulse(t: number, duration: number, edge: number) {
  const x = Math.max(0, Math.min(1, t / edge, (duration - t) / edge));
  return x * x * (3 - 2 * x);
}

export function weather(seed: number, day: number, hour: number) {
  const since = hour - (showerStart(seed, day) ?? 30);
  return {
    rain: pulse(since, 1, 0.17),
    wet: pulse(since - 0.08, 2.75, 0.55),
    rainbow: pulse(since - 0.9, 1.1, 0.23),
  };
}

export function working(b: Building) {
  return b.buildProgress >= 100 && !b.paused && !b.onFire;
}

export function square(s: GameState, event?: Gathering): Building | undefined {
  const find = (type: BuildingType) => s.buildings.find((b) => b.type === type && working(b));
  const plaza = find("market");
  return (
    (event === "blossom" && (find("rose_garden") ?? find("linden"))) ||
    ((event === "music" || event === "market") && find("fountain")) ||
    plaza ||
    find("kontor")
  );
}

// A household's timeline follows the letter, even after a move. These are
// portraits of the people already counted by the simulation.
export function familyChapter(n: Neighbor, tick: number) {
  if (n.opened === undefined) return 0;
  const days = Math.floor((tick - n.opened) / TICKS_PER_DAY);
  if (days < 1) return 0;
  return Math.min(4, 1 + Math.floor((days - 1) / DAYS_PER_YEAR));
}

export function firstHome(s: GameState) {
  return (
    s.buildings.find((b) => residentHome(b) && !b.onFire && b.id % 3 !== 0) ??
    s.buildings.find((b) => residentHome(b) && !b.onFire)
  );
}
