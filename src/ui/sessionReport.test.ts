import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { DE } from "../i18n/de.ts";
import { SESSIONS } from "../i18n/sessionReport.ts";
import { isTarget } from "../recording/targets.ts";
import type { PlayEvent, SessionReport, SessionRow } from "../recording/types.ts";
import { renderAdmin } from "./admin.ts";
import { findSeries, formatDuration, median, participants, renderSession, renderSessions, retention } from "./sessionReport.ts";

const NOW = Date.parse("2026-12-15T12:00:00Z");
const DAY = 86_400_000;
const MINUTE = 60_000;
let serial = 0;

function row(player: string, ago: number, patch: Partial<SessionRow> = {}): SessionRow {
  const started = NOW - ago * DAY - 60 * MINUTE;
  return {
    id: `00000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`, player, name: null, started, updated: started + 10 * MINUTE,
    snapshot: null, recorded: 0, elapsed: 10 * MINUTE, visible: 8 * MINUTE, active: 6 * MINUTE, playing: 5 * MINUTE, stage: 1,
    tick: 2400, population: 12, layout: "landscape", mode: "classic", counts: { place: 4 }, last: "place", lastTarget: "house", build: "abc", ...patch,
  };
}
const report = (sessions: SessionRow[], patch: Partial<SessionReport> = {}): SessionReport => ({
  version: 1, sessions, truncated: false, since: NOW - 30 * DAY, now: NOW, ...patch,
});
const event = (at: number, action: PlayEvent["action"], patch: Partial<PlayEvent> = {}): PlayEvent => ({ at: at * 1000, tick: at * 4, action, ...patch });

it("loads sessions and invitations on demand", () => {
  const html = renderAdmin({ accounts: [], total: 0, offset: 0 }, NOW);
  expect(html.match(/type="radio"/g)).toHaveLength(4);
  expect(html).toContain("Spieltests</label>");
  expect(html).toContain('<div id="invitation-report"></div>');
  expect(html).toContain('<div id="session-report"></div>');
});

it("formats durations and medians", () => {
  expect([0, 45_000, 200_000, 180_000, 25 * MINUTE, 125 * MINUTE].map(formatDuration)).toEqual(["0 s", "45 s", "3 min 20 s", "3 min", "25 min", "2 h 5 min"]);
  expect(median([])).toBeNull();
  expect(median([9, 1, 3])).toBe(3);
  expect(median([1, 3])).toBe(2);
});

it("groups sessions by participant and counts days once", () => {
  const people = participants([row("b", 3), row("a", 1, { name: "Hein" }), row("b", 3), row("a", 0, { name: "Hein" })]);
  expect(people.map((p) => [p.player, p.name, p.days.length])).toEqual([["a", "Hein", 2], ["b", null, 1]]);
});

it("names every recordable target in German", () => {
  const source = readFileSync(new URL("../recording/targets.ts", import.meta.url), "utf8");
  const words = [...source.matchAll(/^ {4}"([a-z_ ]+)",$/gm)].flatMap((m) => m[1]!.split(" "));
  expect(words.length).toBeGreaterThan(100);
  expect(words.every(isTarget)).toBe(true);
  expect(words.filter((w) => !Object.hasOwn(DE.buildings, w) && !Object.hasOwn(DE.goods, w) && !Object.hasOwn(SESSIONS.targets, w))).toEqual([]);
});

it("counts retention only after the whole period has passed", () => {
  const people = participants([row("new", 0), row("yesterday", 1), row("yesterday", 0), row("next", 2), row("next", 1), row("week", 8), row("week", 3), row("month", 20), row("month", 10)]);
  expect(retention(people, NOW)).toEqual([
    { eligible: 3, returned: 1 },
    { eligible: 2, returned: 1 },
    { eligible: 1, returned: 1 },
  ]);
});

it("warns about small samples, missing history and empty reports", () => {
  expect(renderSessions(report([row("a", 1)]))).toContain("Einzelfälle");
  expect(renderSessions(report(["a", "b", "c", "d", "e"].map((p) => row(p, 1))))).not.toContain("Wenige Daten");
  expect(renderSessions(report([row("a", 1)], { truncated: true }))).toContain("nur die neuesten Sitzungen");
  const empty = renderSessions(report([]));
  expect(empty).toContain("keine aufgezeichneten Sitzungen");
  expect(empty).toContain("data-sessions");
  expect(empty).not.toContain("data-report-export");
});

it("does not treat a running session as a stopping point", () => {
  const html = renderSessions(report([row("a", 0, { updated: NOW - MINUTE })]));
  expect(html).toContain("Noch ist keine Sitzung abgeschlossen");
  expect(html).toContain("Läuft vielleicht noch");
});

it("keeps every session reachable and escapes recorded text", () => {
  const sessions = Array.from({ length: 65 }, (_, i) => row(`p${i % 45}`, i % 20, { name: `<img src=x>"${i}`, lastTarget: "<script>" }));
  const html = renderSessions(report(sessions));
  for (const s of sessions) expect(html).toContain(`data-session="${s.id}"`);
  expect(html).not.toContain("<img src=x>");
  expect(html).not.toContain("<script>");
  expect(html).toContain("data-report-export");
});

it("finds repeated rejections and the next success", () => {
  const no = (at: number, target = "occupied") => event(at, "reject", { target });
  const built = event(12, "place", { target: "house" });
  expect(findSeries([no(1), event(2, "pan"), no(5, "needs_coast"), no(9), built])).toEqual([
    { targets: ["occupied", "needs_coast"], count: 3, from: 1000, to: 9000, next: built },
  ]);
  expect(findSeries([no(1), no(2), event(3, "place"), no(4)])).toEqual([]);
  expect(findSeries([no(1), no(2), no(200)])).toEqual([]);
  expect(findSeries([no(1), no(2), no(3), event(300, "place")])[0]?.next).toBeUndefined();
});

it("folds quick-repeat and reversal markers into their actions", () => {
  const events = [event(1, "reject"), event(1.5, "repeat"), event(1.5, "reject"), event(5, "place", { target: "house" }), event(6, "undo", { target: "house" }), event(6, "demolish", { target: "house" })];
  const html = renderSession({ version: 1, session: row("a", 1), events }, NOW);
  expect(html.match(/<time /g)).toHaveLength(3);
  expect(html).toContain("<small>schnell wiederholt");
  expect(html).toContain("<small>macht die Aktion davor rückgängig");
});

it("offers the world only when a snapshot exists", () => {
  const without = row("a", 1);
  const html = renderSession({ version: 1, session: without, events: [] }, NOW);
  expect(html).not.toMatch(/data-world-/);
  expect(html).toContain(`data-session-export="${without.id}"`);
  expect(html).toContain("data-sessions");
  const session = row("a", 1, { snapshot: NOW - DAY });
  const shared = renderSession({ version: 1, session, events: [] }, NOW);
  expect(shared).toContain(`data-world-open="${session.id}"`);
  expect(shared).toContain(`data-world-export="${session.id}"`);
});

it("shows times, places, gaps and grouped actions", () => {
  const events = [event(0, "start"), event(10, "pan"), event(11, "pan"), event(20, "place", { target: "house", x: 12, y: 30, input: "touch" }), event(170, "inspect"), event(180, "hidden"), event(500, "return")];
  const html = renderSession({ version: 1, session: row("a", 1, { recorded: 9 }), events }, NOW);
  expect(html).toContain("Gebaut: Wohnhaus");
  expect(html).toContain("Feld 12 / 30 · Touch");
  expect(html).toContain("2-mal");
  expect(html).toContain('session-gap">2 min 30 s ohne Aktion');
  expect(html).toContain('session-gap">5 min 20 s im Hintergrund');
  expect(html).toContain("7 von 9");
  // Time in the background is not a quiet moment in the game.
  expect(html.match(/ohne aufgezeichnete Aktion</g)).toHaveLength(1);
});

it("keeps the opening and end visible and defers the other segments", () => {
  const events = Array.from({ length: 4000 }, (_, i) => event(i, i % 2 ? "place" : "inspect"));
  const deferred: Array<() => string> = [];
  const html = renderSession({ version: 1, session: row("a", 1, { recorded: 4000 }), events }, NOW, deferred);
  expect(html.match(/<time /g)).toHaveLength(100);
  expect(deferred.map((render) => render()).join("").match(/<time /g)).toHaveLength(3900);
  expect(html).toContain(">0:00</time>");
  expect(html).toContain(">1:06:39</time>");
  expect(html.match(/<details class="session-segment" open>/g)).toHaveLength(2);
});

it("does not mistake trimmed history for a pause", () => {
  const events = [event(0, "start"), event(400, "place")];
  const html = renderSession({ version: 1, session: row("a", 1), events, breakAt: 1 }, NOW);
  expect(html).toContain(SESSIONS.trimmed);
  expect(html.split(SESSIONS.noSignals)).toHaveLength(2);
  expect(html).not.toContain("ohne aufgezeichnete Aktion");
  expect(html).not.toContain("ohne Aktion");
});

it("distinguishes merchant rules from a player's successful retry", () => {
  const events = [
    event(1, "reject"), event(2, "reject"), event(3, "reject"),
    event(4, "trade", { input: "system", target: "wool", value: 10 }),
    event(5, "place", { input: "touch", target: "sheep_farm" }),
  ];
  expect(findSeries(events)[0]?.next?.action).toBe("place");
  expect(renderSession({ version: 1, session: row("a", 1), events }, NOW)).toContain(SESSIONS.automaticTrade);
});

it("keeps adjacent taps and input methods distinct and explains letter choices", () => {
  const events = [
    event(1,"preview",{target:"house",x:2,y:1,input:"touch"}),
    event(2,"preview",{target:"house",x:2,y:2,input:"touch"}),
    event(3,"preview",{target:"house",x:2,y:2,input:"mouse"}),
    event(4,"letter",{target:"neighbors",value:1}),
  ];
  const html = renderSession({version:1,session:row("a",1),events},NOW);
  expect(html).toContain("Feld 2 / 1 · Touch");
  expect(html).toContain("Feld 2 / 2 · Touch");
  expect(html).toContain("Feld 2 / 2 · Maus");
  expect(html).toContain("Jette Mohn · zweite Antwort");
});

it("surfaces likely corrections and discloses gaps even when the server pruned old events", () => {
  const session=row("b", 1, {counts:{repeat:2,undo:1,preview:4},recorded:1});
  expect(renderSessions(report([session]))).toContain("Mögliche Fehltipps");
  expect(renderSession({version:1,session,events:[event(0,"preview")]},NOW)).toContain("1 von 7");
});
