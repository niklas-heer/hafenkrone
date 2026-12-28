import { expect, it } from "vitest";
import { examples, type AdminReport, type CaptainReport, type PlayDay, type ProgressSample } from "../account/insights.ts";
import { findPatterns, renderAdmin } from "./admin.ts";

const NOW = Date.parse("2026-12-15T12:00:00Z");
const TODAY = Math.floor(NOW / 86_400_000);
const DAY = 86_400_000;

function day(ago: number, patch: Partial<ProgressSample> = {}): PlayDay {
  return {
    day: new Date(NOW - ago * DAY).toISOString().slice(0, 10),
    saves: 3,
    sample: {
      seed: 1_240_001_492, mode: "classic", tick: 20_000 - ago * 100, islands: 1, population: 40, peak: 40, homes: 8,
      buildings: 20, gold: 1234, stage: 2, festivals: 0, honors: 0, works: 0, voyages: 0, discoveries: 0, seals: 0,
      letters: 0, shortages: [], ...patch,
    },
  };
}
function captain(patch: Partial<CaptainReport> = {}): CaptainReport {
  return { owner: false, name: "Hein", createdAt: NOW - 20 * DAY, savedAt: NOW, recording: "off", sharing: true, history: [day(0), day(2)], feedback: null, ...patch };
}
const render = (accounts: CaptainReport[], patch: Partial<AdminReport> = {}) =>
  renderAdmin({ accounts, total: accounts.length, offset: 0, ...patch }, NOW);

it("escapes names and feedback and hides map numbers", () => {
  const html = render([captain({ name: `<b>"A&B`, feedback: { text: "<script>x</script>\nZeile 2", at: NOW } })]);
  expect(html).toContain("&lt;b&gt;&quot;A&amp;B");
  expect(html).toContain("&lt;script&gt;x&lt;/script&gt;\nZeile 2");
  expect(html).not.toContain("<script>");
  expect(html).not.toContain("1240001492");
});

it("offers every test island and says nothing is saved", () => {
  const html = render([]);
  for (const id of examples) expect(html).toContain(`data-example="${id}"`);
  expect(html).toContain("Nichts wird gespeichert");
  expect(html).toContain("Noch hat niemand ein Konto angelegt");
});

it("pages by 25 and recovers from a page past the end", () => {
  const targets = (html: string) => [...html.matchAll(/data-admin-page="(\d+)"/g)].map((m) => +m[1]!);
  expect(targets(render([captain()]))).toEqual([]);
  expect(targets(render([captain()], { total: 25 }))).toEqual([]);
  expect(targets(render([captain()], { total: 60 }))).toEqual([25]);
  expect(targets(render([captain()], { total: 60, offset: 25 }))).toEqual([0, 50]);
  expect(targets(render([captain()], { total: 60, offset: 50 }))).toEqual([25]);
  expect(targets(render([], { total: 20, offset: 75 }))).toEqual([0]);
});

it("never shows progress without sharing, even when history is present", () => {
  const html = render([captain({ sharing: false, feedback: { text: "Schöner Hafen", at: NOW } })]);
  expect(html).toContain("Teilt keine Tagesberichte");
  expect(html).toContain("Schöner Hafen");
  expect(html).not.toContain("admin-progress");
  expect(html).not.toContain("is-returned");
  expect(html).not.toContain("0 von 0");
});

it("shows playtest opt-ins and received sessions even without daily reports", () => {
  const html = render([
    captain({ recording: "received", sharing: false, history: [] }),
    captain({ recording: "joined", sharing: false, history: [] }),
  ]);
  expect(html).toMatch(/Spieltest eingeschaltet<\/dt>.*2 von 2.*Sitzungen von 1 Kapitän/);
  expect(html).toMatch(/Teilen Tagesberichte<\/dt>.*0 von 2/);
  expect(html).toContain("Spieltest an, Sitzung erhalten");
  expect(html).toContain("Spieltest an, noch keine Sitzung");
  expect(html).toContain("unter „Spieltests“");
  expect(html).not.toContain("admin-progress");
  expect(render([captain({ history: [] })])).toContain("keine Tagesberichte vor");
});

it("counts active and returning captains separately", () => {
  const html = render([
    captain(),
    captain({ history: [day(0)] }),
    captain({ savedAt: NOW - 8 * DAY, history: [day(8), day(9)] }),
    captain({ savedAt: null, sharing: false, history: [] }),
  ]);
  const tiles = [...html.matchAll(/<strong class="num">([^<]+)</g)].map((m) => m[1]);
  expect(tiles).toEqual(["4", "2 von 4", "0 von 4", "3 von 4"]);
  expect(html).toContain("Davon haben 2 Kapitäne an mindestens 2 Tagen gespeichert.");
  expect(html).toContain("Einzelfälle");
});

it("recognizes patterns only on one continuous island", () => {
  const find = (...days: PlayDay[]) => findPatterns(days, TODAY);
  expect(find()).toEqual([]);
  expect(find(day(0))).toEqual([]);
  expect(find(day(0, { population: 50, peak: 50 }), day(1))).toEqual(["growing"]);
  expect(find(day(0), day(1), day(2))).toEqual(["stuck"]);
  expect(find(day(0, { shortages: ["wood"] }), day(1, { shortages: ["wood"] }))).toEqual(["shortage"]);
  expect(find(day(0, { shortages: ["wood"] }), day(1, { shortages: ["fish"] }))).toEqual([]);
  expect(find(day(0, { population: 30 }))).toEqual(["leaving"]);
  expect(find(day(7))).toEqual(["away"]);
  // A new founding is neither growth nor a standstill.
  expect(find(day(0, { tick: 50, population: 45, peak: 45 }), day(1), day(2))).toEqual(["fresh"]);
});
