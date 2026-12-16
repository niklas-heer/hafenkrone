import { islandTime, type DayPhase, type IslandTime } from "../../engine/calendar.ts";

export const CAL = {
  title: "Inselkalender",
  subtitle: "Almanach der Hafenzeit",
  era: (year: number) => `Jahr ${year} der Hafenzeit`,
  yearShort: (year: number) => `Jahr ${year}`,
  dayOfYear: (day: number) => `Tag ${day} von 12`,
  dayShort: (day: number) => `Tag ${day}`,
  clockSuffix: "Uhr",
  today: "Heute",
  wheelLabel: (season: string, day: number, year: number) =>
    `Jahresrad: ${season}, Tag ${day} von 12, Jahr ${year}`,
  daysHeading: "Die zwölf Inseltage",
  seasonsHeading: "Die vier Zeiten",
  seasons: ["Frühling", "Sommer", "Herbst", "Winter"] as const,
  seasonNotes: [
    "Knospen an den Hecken, Möwen über dem frischen Saatfeld.",
    "Lange Abende, warme Planken und volle Segel vor der Küste.",
    "Äpfel in den Körben, Nebel über dem Hafenbecken.",
    "Sturm an den Klippen, Laternen in jedem Fenster.",
  ] as const,
  /** Original names for the twelve island days, three per season. */
  dayNames: [
    "Knospentag", "Saatentag", "Möwentag",
    "Heutag", "Segeltag", "Lichtwendtag",
    "Erntetag", "Mosttag", "Nebeltag",
    "Sturmtag", "Laternentag", "Stillwassertag",
  ] as const,
  phases: {
    dawn: "Morgengrauen",
    day: "Tag",
    dusk: "Abendrot",
    night: "Nacht",
  } satisfies Record<DayPhase, string>,
  howTitle: "So vergeht die Zeit",
  howDay: "Bei 1× dauert ein Tag 6 Minuten, ein Jahr 72 Minuten.",
  howSpeed: "Die Uhr folgt dem Spieltempo und ruht bei Pause.",
  howIsland: "Jede Insel hat ihre eigene Zeit.",
  howNarrative: "Die Markttage in Übersee wechseln mit den Jahreszeiten. Ernte und Bau bleiben gleich.",
  steady: "Immer Tageslicht",
  changing: "Tag und Nacht",
  cycleHint: "Wähle die Beleuchtung. Uhr und Kalender laufen in beiden Fällen weiter.",
  daylightTitle: "Beleuchtung",
  daylightOn: "Immer hell",
  daylightOff: "Tageslauf zeigen",
  daylightHint: "Mit „Immer hell“ bleibt die Insel auch nachts hell. Die Uhr läuft weiter.",
  badgeLabel: (label: string) => `Inselkalender öffnen: ${label}`,
  badgeDaylight: "Immer hell",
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

/** Date without time, e.g. "Frühling, Tag 2 · Jahr 1". */
export function formatIslandDate(time: IslandTime): string {
  return `${seasonName(time.season)}, ${CAL.dayShort(time.day)} · ${CAL.yearShort(time.year)}`;
}

/**
 * Concise date and time label for journals, notices and tooltips,
 * e.g. "Frühling, Tag 2 · Jahr 1 · 14:05".
 */
export function islandDateTimeLabel(tick: number): string {
  const time = islandTime(tick);
  return `${formatIslandDate(time)} · ${formatIslandClock(time.hour)}`;
}
