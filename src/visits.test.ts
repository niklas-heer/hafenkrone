import { beforeEach, expect, it, vi, afterEach } from "vitest";
import { gameOrigin } from "./site-events.ts";
import { askNow, forgetQuestion, noteLongGame, questionKey, returnEvents, settleQuestion } from "./visits.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.parse("2027-01-10T18:00:00Z");
let stored: Map<string, string>;

beforeEach(() => {
  stored = new Map();
  vi.stubGlobal("location", new URL(gameOrigin));
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

it("tells a day from a week and distrusts missing or wrong clocks", () => {
  expect(returnEvents(NOW - DAY + 1, NOW)).toEqual([]);
  expect(returnEvents(NOW - DAY, NOW)).toEqual(["return-day"]);
  expect(returnEvents(NOW - 7 * DAY, NOW)).toEqual(["return-day", "return-week"]);
  for (const last of [0, -5, NaN, NOW + DAY, 1000]) expect(returnEvents(last, NOW), String(last)).toEqual([]);
});

it("asks on the next visit after a long game, and only once in seven days", () => {
  expect(askNow(NOW - DAY, NOW)).toBeNull();
  noteLongGame();
  // A reload or a language change right after playing is not a new visit.
  expect(askNow(NOW - 60_000, NOW)).toBeNull();
  expect(askNow(NOW - DAY, NOW)).toBe("first");
  // The start screen loads an update while the question is open.
  expect(askNow(NOW - DAY, NOW + 20_000)).toBe("again");
  expect(settleQuestion()).toBe(true);
  // A second tab may still show the card. Its answer no longer counts.
  expect(settleQuestion()).toBe(false);
  expect(askNow(NOW - DAY, NOW + 30_000)).toBeNull();
  noteLongGame();
  expect(askNow(NOW + 5 * DAY, NOW + 6 * DAY)).toBeNull();
  // That long game is too old now. Only a newer one may lead to a question.
  expect(askNow(NOW + 6 * DAY, NOW + 8 * DAY)).toBeNull();
  noteLongGame();
  expect(askNow(NOW + 7 * DAY, NOW + 8 * DAY)).toBe("first");
});

it("keeps nothing but the due mark and the time of the last question", () => {
  noteLongGame();
  askNow(NOW - DAY, NOW);
  expect([...stored]).toEqual([[questionKey, JSON.stringify({ due: true, asked: NOW })]]);
  settleQuestion();
  expect(JSON.parse(stored.get(questionKey)!)).toEqual({ asked: NOW });
  forgetQuestion();
  expect(stored.size).toBe(0);
});

it("never asks or remembers with privacy signals, in test islands, previews or without storage", () => {
  for (const flags of [{ doNotTrack: "1" }, { globalPrivacyControl: true }, { webdriver: true }]) {
    vi.stubGlobal("navigator", { onLine: true, ...flags });
    noteLongGame();
    expect(stored.size).toBe(0);
  }
  vi.stubGlobal("navigator", { onLine: true });
  noteLongGame();
  for (const flags of [{ onLine: false }, { onLine: true, doNotTrack: "1" }]) {
    vi.stubGlobal("navigator", flags);
    expect(askNow(NOW - DAY, NOW)).toBeNull();
  }
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("location", new URL(gameOrigin + "/?spielprobe=town"));
  expect(askNow(NOW - DAY, NOW)).toBeNull();
  vi.stubGlobal("location", new URL(gameOrigin));
  vi.stubGlobal("localStorage", { getItem: () => '{"due":true}', setItem() { throw Error("full"); } });
  expect(askNow(NOW - DAY, NOW)).toBeNull();
});

it("recovers from a question dated in the future", () => {
  stored.set(questionKey, JSON.stringify({ due: true, asked: NOW + 900 * DAY }));
  expect(askNow(NOW - DAY, NOW)).toBeNull();
  noteLongGame();
  expect(askNow(NOW + 7 * DAY, NOW + 8 * DAY)).toBe("first");
});
