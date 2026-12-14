import { describe, expect, it } from "vitest";
import { TICKS_PER_DAY, islandTime, phaseForHour, yearProgress } from "./calendar.ts";

const at = (day: number, hour: number) => (day - 1) * TICKS_PER_DAY + (hour - 9) * 60;

describe("islandTime", () => {
  it("starts at Year 1, Day 1, 09:00 in spring daylight", () => {
    expect(islandTime(0)).toEqual({ hour: 9, day: 1, year: 1, season: 0, phase: "day" });
  });

  it("keeps fractional ticks in the hour", () => {
    expect(islandTime(30.5).hour).toBeCloseTo(9 + 30.5 / 60);
  });

  it("rolls the date at midnight", () => {
    const beforeMidnight = 15 * 60 - 1;
    expect(islandTime(beforeMidnight)).toMatchObject({ day: 1, year: 1 });
    expect(islandTime(beforeMidnight).hour).toBeCloseTo(23 + 59 / 60);
    expect(islandTime(15 * 60)).toMatchObject({ hour: 0, day: 2, phase: "night" });
  });

  it("walks three days per season and twelve per year", () => {
    expect(islandTime(at(3, 12)).season).toBe(0);
    expect(islandTime(at(4, 12))).toMatchObject({ day: 4, season: 1 });
    expect(islandTime(at(7, 12)).season).toBe(2);
    expect(islandTime(at(12, 23))).toMatchObject({ day: 12, season: 3, year: 1 });
    expect(islandTime(at(13, 0))).toMatchObject({ day: 1, season: 0, year: 2 });
    expect(islandTime(at(12 * 5 + 1, 10))).toMatchObject({ day: 1, year: 6 });
  });

  it("names the phases at their boundaries", () => {
    expect([4.99, 5, 7.99, 8, 16.99, 17, 19.99, 20].map(phaseForHour)).toEqual([
      "night", "dawn", "dawn", "day", "day", "dusk", "dusk", "night",
    ]);
  });

  it("is deterministic and tolerates invalid ticks", () => {
    expect(islandTime(123_456)).toEqual(islandTime(123_456));
    expect(islandTime(-50)).toEqual(islandTime(0));
    expect(islandTime(Number.NaN)).toEqual(islandTime(0));
  });

  it("reports year progress between 0 and 1", () => {
    expect(yearProgress(islandTime(0))).toBeCloseTo(9 / 24 / 12);
    expect(yearProgress(islandTime(at(12, 23.99)))).toBeLessThan(1);
  });
});
