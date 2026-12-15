import { expect, it } from "vitest";
import type { SessionReport, SessionRow } from "../recording/types.ts";
import { renderSessions } from "./sessionReport.ts";
import { axisEnd, DAY, dayOf, dominant, friction, groups, isUnknown, MINUTE, rejectRate, totals, trend } from "./sessionTrendsData.ts";

const NOW = Date.parse("2026-12-15T12:00:00Z");
let serial = 0;
function row(player: string, ago: number, patch: Partial<SessionRow> = {}): SessionRow {
  const started = NOW - ago * DAY - 60 * MINUTE;
  return {
    id: `s${++serial}`, player, name: null, started, updated: started + 10 * MINUTE, snapshot: null, recorded: 0,
    elapsed: 10 * MINUTE, visible: 8 * MINUTE, active: 6 * MINUTE, playing: 5 * MINUTE, stage: 1, tick: 2400, population: 12,
    layout: "landscape", mode: "classic", counts: {}, last: "place", build: "abc", ...patch,
  };
}
const report = (sessions: SessionRow[], patch: Partial<SessionReport> = {}): SessionReport => ({ version: 1, sessions, truncated: false, since: NOW - 28 * DAY, now: NOW, ...patch });

it("counts people once per day and keeps quiet days apart from unknown ones", () => {
  const { days } = trend(report([row("a", 0), row("a", 2), row("a", 2), row("b", 2), row("b", 4)]), 7);
  expect(days.map((d) => d.players)).toEqual([0, 0, 1, 0, 2, 0, 1]);
  expect(days.map((d) => d.state)).toEqual(["before", "before", "full", "full", "full", "full", "today"]);
  expect(days.map(isUnknown)).toEqual([true, true, false, false, false, false, false]);
  expect(days[4]).toMatchObject({ sessions: 3, active: 18 * MINUTE, median: 6 * MINUTE });
});

it("assigns a session across midnight to the UTC day it began", () => {
  const started = Date.parse("2026-12-13T23:58:00Z");
  const { days } = trend(report([row("a", 1, { started, updated: started + 30 * MINUTE })]), 7);
  expect(days.filter((d) => d.sessions).map((d) => d.day)).toEqual([dayOf(started)]);
});

it("compares equal spans and only with full coverage", () => {
  const sessions = [row("a", 0), row("b", 7), row("late", 7, { started: NOW - 7 * DAY + MINUTE }), row("c", 13), row("c", 20)];
  expect(trend(report(sessions), 7)).toMatchObject({ now: { players: 1 }, previous: { players: 2, sessions: 2 } });
  expect(trend(report(sessions.slice(0, 3)), 7).previous).toBeNull();
  expect(trend(report(sessions.slice(0, 4), { truncated: true }), 7).previous).toBeNull();
  expect(trend(report(sessions), 28).previous).toBeNull();
});

it("marks days that a shortened report may not cover", () => {
  const { days } = trend(report([row("a", 0), row("b", 3)], { truncated: true }), 7);
  expect(days.map((d) => d.state)).toEqual(["cut", "cut", "cut", "cut", "full", "full", "today"]);
  expect(days.map(isUnknown)).toEqual([true, true, true, false, false, false, false]);
});

it("gives each person one vote and leaves finished charters out of progress", () => {
  const all = groups([
    row("a", 1, { layout: "phone", counts: { stage: 1, reject: 3 } }), row("a", 2, { layout: "phone", counts: { reject: 9 } }),
    row("b", 1, { layout: "phone", stage: 5 }), row("c", 1, { layout: "phone", stage: 5, counts: { stage: 1 } }), row("a", 1, { layout: "desktop" }),
  ], "layout");
  expect(all.map((g) => g.key)).toEqual(["phone", "desktop"]);
  expect(all[0]).toMatchObject({ players: 3, sessions: 4, open: 2, progressed: 2, stuck: 1, rejects: 12 });
  expect(all[0]!.worst?.counts.reject).toBe(9);
  expect(all[1]!.worst).toBeNull();
});

it("lists newer builds first", () => {
  expect(groups([row("a", 9, { build: "old" }), row("a", 1, { build: "new" }), row("b", 2, { build: "old" })], "build").map((g) => g.key)).toEqual(["new", "old"]);
});

it("names friction only for groups with at least five people and a clear gap", () => {
  const team = (layout: SessionRow["layout"], size: number, stuck: number) =>
    Array.from({ length: size }, (_, i) => row(`${layout}${i}`, 1, { layout, counts: { reject: i < stuck ? 3 : 0 } }));
  const gap = (rows: SessionRow[]) => friction(groups(rows, "layout"))?.worst.key;
  expect(gap([...team("phone", 5, 4), ...team("desktop", 5, 1)])).toBe("phone");
  expect(gap([...team("phone", 4, 4), ...team("desktop", 5, 1)])).toBeUndefined();
  expect(gap([...team("phone", 10, 2), ...team("desktop", 10, 1)])).toBeUndefined();
});

it("guards rates and shares against tiny samples", () => {
  expect(rejectRate(totals([row("a", 1, { counts: { reject: 4 } })]))).toBeNull();
  expect(rejectRate(totals([row("a", 1, { active: 20 * MINUTE, counts: { reject: 4 } })]))).toBe(2);
  expect(dominant([row("a", 1)])).toBeNull();
  expect(dominant([row("a", 1, { active: 9 * MINUTE }), row("b", 1, { active: 3 * MINUTE })])).toBe(0.75);
  expect(dominant([row("a", 1, { active: 0 }), row("b", 1, { active: 0 })])).toBeNull();
});

it("rounds axes so that the middle is round too", () => {
  expect([0, 1, 3, 11, 900].map((n) => axisEnd(n, "count"))).toEqual([2, 2, 4, 20, 1000]);
  expect([45_000, 12 * MINUTE, 50 * 60 * MINUTE].map((n) => axisEnd(n, "time") / MINUTE)).toEqual([2, 20, 4800]);
});

it("renders charts, equal tables and escaped groups before any script runs", () => {
  const html = renderSessions(report([row("a", 1, { layout: "<b>" as SessionRow["layout"], counts: { reject: 5 } }), row("b", 0)]));
  expect(html.match(/role="slider"/g)).toHaveLength(2);
  expect(html).toContain('data-trend-range="14" aria-pressed="true"');
  expect(html).toContain('aria-valuetext="Dienstag, 15. Dezember: 1. Dieser Tag läuft noch."');
  expect(html).toContain("Alle Tage als Tabelle");
  expect(html).toContain("Unbekannt");
  expect(html).toContain("Sitzung mit 5 Ablehnungen öffnen");
  expect(html).not.toContain("<b>,");
  expect(html).toContain("&lt;b&gt;");
  expect(html).not.toMatch(/NaN|undefined|Infinity/);
});

it("says so when the chosen range is empty", () => {
  const html = renderSessions(report([row("a", 20)]));
  expect(html).toContain("In den letzten 14 Tagen hat keine Sitzung begonnen");
  expect(html).toContain('data-trend-range="28"');
});
