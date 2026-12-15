import { describe, expect, it } from "vitest";
import { TICKS_PER_DAY, islandTime } from "../engine/calendar.ts";
import { activeTown, decodeArchive, encodeArchive, selectTown, startArchive } from "../account/archive.ts";
import { renderTopBar } from "./panels.ts";
import { computeEconomySummary, createInitialState, stepSimulation } from "../engine/simulation.ts";
import { CAL, formatIslandClock, islandDateTimeLabel } from "../i18n/calendar.ts";
import { renderCalendar, renderTimeBadge } from "./calendar.ts";

it("names the first three supplies, then keeps textiles visible through shortages", () => {
  const town = createInitialState();
  const bar = () => renderTopBar(town, computeEconomySummary(town), { music: 75, effects: 65, voice: 80 });
  expect(bar().match(/class="stock-name"/g)).toHaveLength(3);
  expect(bar()).not.toContain('data-good="cloth"');
  town.goods.wool = 1;
  expect(bar()).toContain('data-good="cloth"');
  town.goods.wool = 0;
  town.stats.harborStage = 3;
  expect(bar()).toContain('data-good="wool"');
});

it("marks the current speed and advertises the pause and number shortcuts", () => {
  const town = createInitialState();
  for (const speed of [0, 1, 2, 3] as const) {
    town.speed = speed;
    const bar = renderTopBar(town, computeEconomySummary(town), { music: 75, effects: 65, voice: 80 });
    const buttons = bar.match(/<button [^>]*data-speed="\d"[^>]*>/g)!;
    expect(buttons).toHaveLength(4);
    expect(buttons.filter((b) => b.includes('aria-pressed="true"'))).toEqual([buttons[speed]]);
    expect(buttons[speed]).toContain(`aria-keyshortcuts="${speed === 0 ? "0 Space" : speed}"`);
  }
});

describe("calendar labels", () => {
  it("displays all 1440 consecutive minutes without repeating any at the hour boundary", () => {
    const labels = Array.from({ length: TICKS_PER_DAY }, (_, i) => formatIslandClock(islandTime(i).hour));
    expect(new Set(labels).size).toBe(TICKS_PER_DAY);
    expect(labels[900]).toBe("00:00");
  });

  it("formats clock and concise date-time labels", () => {
    expect(formatIslandClock(9)).toBe("09:00");
    expect(formatIslandClock(23 + 59.9 / 60)).toBe("23:59");
    expect(islandDateTimeLabel(0)).toBe("Frühling, Tag 1 · Jahr 1 · 09:00");
    expect(islandDateTimeLabel(4 * TICKS_PER_DAY + 65)).toBe("Sommer, Tag 5 · Jahr 1 · 10:05");
  });
});

it("reopens each island at its own date across a saved New Year", () => {
  const town = createInitialState(1492);
  town.tick = 12 * TICKS_PER_DAY - 9 * 60 - 1;
  const away = selectTown(startArchive(town), createInitialState(104729));
  stepSimulation(activeTown(away));
  const loaded = decodeArchive(encodeArchive(away))!;
  expect(islandDateTimeLabel(activeTown(loaded).tick)).toBe("Frühling, Tag 1 · Jahr 1 · 09:01");
  const home = loaded.towns.find((s) => s.seed === town.seed)!;
  expect(islandDateTimeLabel(home.tick)).toBe("Winter, Tag 12 · Jahr 1 · 23:59");
  stepSimulation(home);
  expect(islandDateTimeLabel(home.tick)).toBe("Frühling, Tag 1 · Jahr 2 · 00:00");
});

describe("renderTimeBadge", () => {
  it("opens the calendar and shows time and year", () => {
    const html = renderTimeBadge(0, false);
    expect(html).toContain('data-action="open-modal"');
    expect(html).toContain('data-modal="calendar"');
    expect(html).toContain('class="time-badge cal-phase-day"');
    expect(html).toContain("09:00");
    expect(html).toContain("Jahr 1");
    expect(html).not.toContain(" id=");
  });

  it("marks the daylight setting", () => {
    expect(renderTimeBadge(15 * 60 + 60, true)).toContain("is-daylight");
  });
});

describe("renderCalendar", () => {
  const state = { ...createInitialState(7), tick: 4 * TICKS_PER_DAY + 9 * 60 };

  it("shows today, era, season and all twelve days", () => {
    const html = renderCalendar(state, false);
    expect(html).toContain(CAL.era(1));
    expect(html).toContain(CAL.dayNames[4]);
    expect(html.match(/class="cal-day /g)).toHaveLength(12);
    expect(html.match(/aria-current="date"/g)).toHaveLength(1);
    expect(html).toContain(CAL.howDay);
    expect(html).toContain(CAL.howNarrative);
    expect(html).not.toContain(" id=");
  });

  it("offers the daylight toggle with its pressed state", () => {
    expect(renderCalendar(state, false)).toMatch(/data-action="toggle-daylight" aria-pressed="false"/);
    expect(renderCalendar(state, true)).toMatch(/data-action="toggle-daylight" aria-pressed="true"/);
  });
});
