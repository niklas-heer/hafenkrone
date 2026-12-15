import { describe, expect, it } from "vitest";
import { TICKS_PER_DAY, TICKS_PER_HOUR } from "./calendar.ts";
import {
  familyChapter,
  gathering,
  islandDay,
  nextMarket,
  nextTradition,
  showerStart,
  traditionOn,
  weather,
} from "./islandLife.ts";

describe("dates on the island", () => {
  it("counts from midnight and keeps market weeks intact across New Year", () => {
    expect(islandDay(15 * TICKS_PER_HOUR - 1)).toBe(0);
    expect(islandDay(15 * TICKS_PER_HOUR)).toBe(1);
    expect(nextMarket(0, 8)).toBe(0);
    expect(nextMarket(0, 14)).toBe(7);
    expect(nextMarket(11, 22)).toBe(14);
    expect(nextTradition(10, 21)).toBe(13);
    expect(traditionOn(13)).toBe("blossom");
    expect(gathering(7, 9)).toBe("market");
    expect(gathering(7, 14)).toBeUndefined();
    expect(gathering(7, 16)).toBe("harvest");
    expect(gathering(10, 16)).toBeUndefined();
    expect(gathering(10, 17)).toBe("lanterns");
    expect(gathering(10, 21)).toBeUndefined();
    expect(gathering(4, 17)).toBe("music");
  });

  it("gives a stable local forecast and lets puddles linger after the rainbow", () => {
    const seed = 1240001492;
    const days = Array.from({ length: 84 }, (_, d) => showerStart(seed, d));
    expect(new Set(days).size).toBeGreaterThan(3);
    expect(days).toContain(undefined);
    for (const [d, start] of days.entries()) {
      expect(showerStart(seed, d)).toBe(start);
      if (start === undefined) continue;
      expect(weather(seed, d, start + 0.4).rain).toBe(1);
      expect(weather(seed, d, start + 1.5)).toEqual({ rain: 0, wet: 1, rainbow: 1 });
      expect(weather(seed, d, start + 2.2).wet).toBeGreaterThan(0);
      expect(weather(seed, d, start + 3)).toEqual({ rain: 0, wet: 0, rainbow: 0 });
      if (d % 7 === 0) expect(start).toBe(14);
    }
  });

  it("bases anniversaries on the letter date, even if the family moves", () => {
    expect(familyChapter({ home: 1 }, 100000)).toBe(0);
    const opened = 11 * TICKS_PER_DAY + 100;
    const chapter = (days: number) =>
      familyChapter({ home: null, opened, path: 0 }, opened + days * TICKS_PER_DAY);
    expect([0, 1, 12, 13, 24, 25, 36, 37, 120].map(chapter)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
});
