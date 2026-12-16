import { islandTime, type DayPhase, type IslandTime } from "../../engine/calendar.ts";

export const CAL = {
  title: "Island Calendar",
  subtitle: "Almanac of Harbour Time",
  era: (year: number) => `Year ${year} of Harbour Time`,
  yearShort: (year: number) => `Year ${year}`,
  dayOfYear: (day: number) => `Day ${day} of 12`,
  dayShort: (day: number) => `Day ${day}`,
  clockSuffix: "hrs",
  today: "Today",
  wheelLabel: (season: string, day: number, year: number) =>
    `Year wheel: ${season}, Day ${day} of 12, Year ${year}`,
  daysHeading: "The Twelve Island Days",
  seasonsHeading: "The Four Seasons",
  seasons: ["Spring", "Summer", "Autumn", "Winter"] as const,
  seasonNotes: [
    "Buds on the hedges, gulls above the freshly sown field.",
    "Long evenings, warm planks and full sails off the coast.",
    "Apples in the baskets, mist over the harbour basin.",
    "Gales along the cliffs, lanterns in every window.",
  ] as const,
  /** Original names for the twelve island days, three per season. */
  dayNames: [
    "Budding Day", "Sowing Day", "Gull Day",
    "Hay Day", "Sailing Day", "Solstice Day",
    "Harvest Day", "Cider Day", "Mist Day",
    "Gale Day", "Lantern Day", "Stillwater Day",
  ] as const,
  phases: {
    dawn: "Dawn",
    day: "Day",
    dusk: "Dusk",
    night: "Night",
  } satisfies Record<DayPhase, string>,
  howTitle: "How time passes",
  howDay: "At 1× speed a day takes 6 minutes, and a year takes 72 minutes.",
  howSpeed: "The clock follows the game speed and rests while paused.",
  howIsland: "Every island keeps its own time.",
  howNarrative: "Market days overseas shift with the seasons. Harvests and construction stay the same.",
  steady: "Always daylight",
  changing: "Day and night",
  cycleHint: "Choose the lighting. Both clock and calendar keep running either way.",
  daylightTitle: "Lighting",
  daylightOn: "Always bright",
  daylightOff: "Show day cycle",
  daylightHint: "With “Always bright”, the island stays lit at night too. The clock keeps running.",
  badgeLabel: (label: string) => `Open Island Calendar: ${label}`,
  badgeDaylight: "Always bright",
} as const;

/** Two-digit 24-hour clock, e.g. "09:05". */
export function formatIslandClock(hour: number): string {
  // Division by 60 can leave an exact minute just below its integer boundary.
  const total = Math.min(1439, Math.floor(hour * 60 + 1e-9));
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function seasonName(season: number): string {
  return CAL.seasons[season] ?? CAL.seasons[0];
}

export function dayName(day: number): string {
  return CAL.dayNames[day - 1] ?? CAL.dayNames[0];
}

/** Date without time, e.g. "Spring, Day 2 · Year 1". */
export function formatIslandDate(time: IslandTime): string {
  return `${seasonName(time.season)}, ${CAL.dayShort(time.day)} · ${CAL.yearShort(time.year)}`;
}

/**
 * Concise date and time label for journals, notices and tooltips,
 * e.g. "Spring, Day 2 · Year 1 · 14:05".
 */
export function islandDateTimeLabel(tick: number): string {
  const time = islandTime(tick);
  return `${formatIslandDate(time)} · ${formatIslandClock(time.hour)}`;
}
