import { expect, it } from "vitest";
import type { CaptainReport } from "../account/insights.ts";
import type { PlayEvent, SessionDetail, SessionRow } from "../recording/types.ts";
import type { CountedAudience, DailyCount, GameEvent } from "../site-events.ts";
import { habits } from "./habits.ts";
import { renderHabits, renderOverview } from "./overview.ts";
import { activeDays, recentPlayers, slowDevices, totals } from "./overviewData.ts";

const NOW = Date.parse("2026-12-15T12:00:00Z");
const DAY = 86_400_000;
const MINUTE = 60_000;
let serial = 0;
const plain = (html: string) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");

const count = (ago: number, action: GameEvent, who: CountedAudience, hits: number): DailyCount => ({
  day: new Date(NOW - ago * DAY).toISOString().slice(0, 10), action, who, hits,
});
function row(player: string, name: string | null, ago: number, patch: Partial<SessionRow> = {}): SessionRow {
  const started = NOW - ago * DAY - 30 * MINUTE;
  return {
    id: `00000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`, player, name, started, updated: started + 20 * MINUTE,
    snapshot: null, recorded: 0, elapsed: 20 * MINUTE, visible: 20 * MINUTE, active: 10 * MINUTE, playing: 5 * MINUTE, stage: 1,
    tick: 2400, population: 12, layout: "landscape", mode: "classic", counts: {}, last: "place", build: "abc", ...patch,
  };
}
const account = (name: string, patch: Partial<CaptainReport> = {}): CaptainReport => ({
  owner: false, name, createdAt: NOW - 20 * DAY, savedAt: NOW, recording: "off", sharing: false, history: [], feedback: null, ...patch,
});
const render = (counts: DailyCount[], sessions: SessionRow[] = [], accounts: CaptainReport[] = []) =>
  renderOverview({
    counts: { now: NOW, counts },
    sessions: { version: 1, sessions, truncated: false, since: NOW - 28 * DAY, now: NOW },
    report: { accounts, total: accounts.length, offset: 0 },
  }, 28);
/** A complete timeline: the totals of the session match its events. */
function played(list: [at: number, action: PlayEvent["action"], patch?: Partial<PlayEvent>][], patch: Partial<SessionRow> = {}): SessionDetail {
  const events = list.map(([at, action, extra]): PlayEvent => ({ at: at * 1000, tick: at * 4, action, ...extra }));
  const counts: SessionRow["counts"] = {};
  for (const e of events) counts[e.action] = (counts[e.action] ?? 0) + 1;
  return { version: 1, session: row("a", "Hein", 1, { counts, ...patch }), events } as SessionDetail;
}

it("adds starts and resumed games per day and leaves the owner out", () => {
  const t = totals([
    count(0, "start", "guest", 2), count(0, "resume", "guest", 1), count(0, "start", "owner", 9), count(6, "resume", "captain", 4),
    count(6, "view", "unknown", 50), count(7, "start", "guest", 100), count(9, "start", "unknown", 5),
  ], NOW, 7);
  expect(t.days).toHaveLength(7);
  expect(t.days.at(-1)).toMatchObject({ guest: 3, captain: 0, total: 3 });
  expect(t.days[0]).toMatchObject({ captain: 4, total: 4 });
  expect([t.opened("guest"), t.opened("captain"), t.opened("unknown"), t.opened("owner")]).toEqual([3, 4, 0, 9]);
  // The split began before this span.
  expect(t.split).toBe(Math.floor(NOW / DAY) - 7);
  expect(totals([count(1, "start", "unknown", 5)], NOW, 7).split).toBeNull();
});

it("counts people once across saves and shared sessions, without the owner", () => {
  const sessions = [
    row("a", "Hein", 1), row("a", "Hein", 2), row("b", null, 1), row("b", null, 3), row("c", null, 9),
    row("d", "Niklas", 0, { owner: true }), row("e", "Grete", 2),
  ];
  const accounts = [account("Hein"), account("Niklas", { owner: true }), account("Old", { savedAt: NOW - 8 * DAY }), account("New", { savedAt: null })];
  expect(recentPlayers(accounts, sessions, NOW)).toEqual({ captains: 2, guests: 1 });
});

it("places active time on the last 28 days", () => {
  const days = activeDays([row("a", null, 0), row("a", null, 0), row("a", null, 27), row("a", null, 40)], NOW);
  expect(days).toHaveLength(28);
  expect([days[27], days[0], days.reduce((a, b) => a + b, 0)]).toEqual([20 * MINUTE, 10 * MINUTE, 30 * MINUTE]);
});

it("shows people before the owner and escapes names and feedback", () => {
  const html = render(
    [count(0, "start", "guest", 2), count(0, "minutes5", "guest", 1), count(0, "start", "owner", 3)],
    [row("d", "Niklas", 0, { owner: true }), row("a", "<b>Hein", 1)],
    [account("<b>Hein", { recording: "received", feedback: { text: "<script>x</script>", at: NOW } }), account("Grete", { savedAt: null })],
  );
  expect(html).not.toContain("<b>Hein");
  expect(html).not.toContain("<script>");
  expect(html.indexOf("&lt;b&gt;Hein</h4>")).toBeLessThan(html.indexOf("Niklas</h4>"));
  expect(html).toContain("Das bist du");
  expect(html).toContain("Deine eigenen 3 Spielstarts zählen hier nicht mit.");
  expect(html).toContain("1 von 2");
  expect(html).toContain("Wenige Daten");
  expect(html).toContain("<strong>Grete</strong> <span>noch nichts gespeichert");
  expect(html).not.toMatch(/undefined|NaN|Infinity/);
});

it("stays readable without any data", () => {
  const html = render([]);
  expect(html).toContain("hat niemand ein Spiel gestartet");
  expect(html).toContain("Noch gibt es keine getrennten Zahlen");
  expect(html).toContain("Zurzeit teilt niemand außer dir Sitzungen");
  expect(html).not.toMatch(/undefined|NaN|Infinity/);
});

const pace = (rate: number, clock: number, minutes = 10): SessionRow["pace"] => ({
  time: minutes * MINUTE, frames: rate * minutes * 60, slow: 0, clock: minutes * MINUTE * clock, dpr: 200, graphics: "webgl",
});

it("compares frame rates, returns and answers with their own totals", () => {
  const html = render([
    // Games from before these counts began must not dilute the shares.
    count(9, "resume", "guest", 40),
    count(3, "resume", "guest", 5), count(3, "return-day", "guest", 2), count(1, "return-week", "guest", 1),
    count(3, "pace-smooth", "guest", 3), count(3, "pace-slow", "guest", 1), count(3, "pace-clock", "guest", 1),
    count(3, "asked", "guest", 7), count(3, "stop-goal", "guest", 4),
  ]);
  const section = (title: string) => plain(html.split(`<h4>${title}</h4>`)[1]!.split("</section>")[0]!);
  expect(section("Wer weiterspielt")).toContain("Nach mindestens einem TagGäste: 2 von 5");
  expect(section("Wer weiterspielt")).toContain("Wer nie zurückkommt");
  expect(section("Wie flüssig es läuft")).toContain("FlüssigGäste: 3 von 4");
  expect(section("Wie flüssig es läuft")).toContain("Inseluhr geht nachGäste: 1 von 4");
  expect(section("Wie flüssig es nach 20 Minuten läuft")).toContain("noch keine Zahlen");
  expect(section("Warum sie aufgehört haben")).toContain("Neues Ziel fehlteGäste: 4 von 7");
  expect(section("Warum sie aufgehört haben")).toContain("antwortet also nie");
  expect(html).not.toMatch(/undefined|NaN|Infinity/);
});

it("lists festivals as something the town reaches, not as a choice", () => {
  const html = render([count(0, "start", "guest", 1), count(0, "festival", "guest", 1)]);
  const [progress, use] = ["Wie weit sie kommen", "Was sie benutzen"].map((t) => html.split(`<h4>${t}</h4>`)[1]!.split("</section>")[0]!);
  expect(progress).toContain("beginnt von selbst");
  expect(use).not.toContain("Stadtfest");
});

it("names a slow device per volunteer and copes with recordings that never measured", () => {
  const old = row("a", "Hein", 5);
  const slow = [row("a", "Hein", 0, { pace: pace(7, 0.65) }), row("a", "Hein", 1, { pace: pace(9, 0.7) })];
  const fine = row("a", "Hein", 2, { layout: "desktop", pace: pace(60, 1) });
  const html = render([], [...slow, fine, old]);
  expect(html).toContain("Dieses Gerät ist zu langsam für das Spiel (Tablet quer)");
  expect(html).toContain("8 Bilder pro Sekunde, die Inseluhr lief mit 68 %");
  expect(html).toContain("langsam</span><span class=\"num\">7 Bilder/s · Uhr 65 %");
  expect(html).toContain("Desktop · flüssig");
  expect(html).not.toContain("(Desktop)");
  expect(render([], [old])).toContain("Noch keine Messwerte");
  // Later sessions on a faster version clear the finding.
  const fixed = [0, 0, 0].map(() => row("a", "Hein", 0, { pace: pace(30, 1) }));
  expect(slowDevices([...fixed, ...slow.map((s) => ({ ...s, started: s.started - 9 * DAY }))])).toEqual([]);
  // Half a minute proves nothing.
  expect(slowDevices([row("a", "Hein", 0, { pace: pace(3, 0.2, 0.5) })])).toEqual([]);
});

it("finds taps on other buildings while a building is still selected", () => {
  const occupied = { target: "occupied", x: 3, y: 4 };
  const h = habits([played([
    [1, "select", { target: "weaver" }], [2, "reject", occupied], [3, "place", { target: "weaver" }],
    [4, "reject", occupied], [5, "reject", occupied], [6, "cancel"], [7, "reject", occupied],
  ])]);
  expect([h.leftover, h.occupied]).toEqual([2, 4]);
});

it("measures dialogs only in complete timelines", () => {
  const open: Parameters<typeof played>[0] = [[60, "open", { target: "trader" }], [90, "open", { target: "goals" }], [360, "close"], [400, "open", { target: "council" }], [460, "hidden"]];
  const h = habits([played(open), played(open, { counts: { open: 500 } })]);
  expect(h.partial).toBe(1);
  expect(h.menus).toEqual({ total: 6 * MINUTE, of: 20 * MINUTE, by: [["trader", 5 * MINUTE], ["council", MINUTE]] });
});

it("recognizes repeated trades, dropped roads and a finished charter", () => {
  const sell = { target: "grain", value: -5, input: "touch" } as const;
  const h = habits([played([
    [0, "start", { value: 0, tick: 0 }], [10, "trade", sell], [12, "trade", sell], [14, "trade", sell], [30, "trade", sell],
    [32, "trade", { ...sell, value: 5 }], [40, "trade", { ...sell, input: "system" }],
    [50, "road"], [51, "cancel", { target: "road", x: 1, y: 1 }], [52, "cancel", { target: "road" }], [600, "stage", { value: 5 }],
  ])]);
  expect(h.trades).toEqual({ taps: 5, runs: 1, longest: 3, good: "grain" });
  expect(h.roads).toEqual({ built: 1, dropped: 1 });
  expect([h.fresh, h.charter]).toEqual([1, [10 * MINUTE]]);
  expect(h.unused).toContain("ships");
});

it("turns only clear habits into findings", () => {
  expect(renderHabits(habits([played([[1, "place"]])]))).toContain("zu wenige Aufzeichnungen");
  const html = renderHabits({
    sessions: 6, partial: 1, menus: { total: 41 * MINUTE, of: 133 * MINUTE, by: [["trader", 21 * MINUTE]] }, leftover: 14, occupied: 14,
    roads: { built: 54, dropped: 13 }, trades: { taps: 108, runs: 14, longest: 6, good: "grain" }, charter: [8 * MINUTE], fresh: 2,
    festivals: 0, errors: 0, unused: ["ships", "research"],
  });
  expect(html.match(/<li>/g)).toHaveLength(7);
  expect(html).toContain("14 von 14");
  expect(html).toContain("31 % der Zeit in Fenstern");
  expect(html).toContain("13 von 67");
  expect(html).toContain("eigene Schiffe, Forschung");
  expect(html).not.toMatch(/undefined|NaN/);
});
