import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { activeTown, decodeArchive, encodeArchive, startArchive } from "../src/account/archive.ts";
import { generate, restore } from "../src/dev/scenarios.ts";
import { stepSimulation } from "../src/engine/simulation.ts";

const cli = join(import.meta.dirname, "recordings.mjs");
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const START = Date.UTC(2026, 11, 1);
const session = (n, patch = {}) => ({
  id: uuid(n), elapsed: 600000, visible: 500000, active: 300000, playing: 240000,
  stage: 1, tick: 960, population: 12, layout: "landscape", mode: "classic",
  counts: { place: 2, reject: 1 }, last: "place", lastTarget: "house", build: "abc12345",
  player: uuid(900 + n), name: "Käpt'n Geheim", started: START + n, updated: START + 600000,
  snapshot: null, recorded: 3, ...patch,
});
const report = (sessions, patch = {}) => ({ version: 1, sessions, truncated: false, since: START, now: START + 1e6, ...patch });
const detail = (row, events) => ({ version: 1, session: row, events });
const event = (at, action, patch = {}) => ({ at, tick: Math.floor(at / 250), action, ...patch });

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), "hk-recordings-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let count = 0;
  const save = (data) => {
    const path = join(dir, `input-${++count}.json`);
    writeFileSync(path, typeof data === "string" ? data : JSON.stringify(data));
    return path;
  };
  const run = (inputs, { out = join(dir, `out-${++count}`), flags = [] } = {}) => {
    const r = spawnSync(process.execPath, [cli, ...inputs, "--out=" + out, ...flags], { encoding: "utf8" });
    const read = (name) => readFileSync(join(out, name), "utf8");
    return { ...r, out, read, log: r.stdout + r.stderr };
  };
  return { dir, save, run };
}
// None of the fixtures except the name test contain quoted cells.
function table(text) {
  const [head, ...rows] = text.replace(/^﻿/, "").trimEnd().split("\r\n").map((line) => line.split(","));
  return rows.map((row) => Object.fromEntries(head.map((key, i) => [key, row[i]])));
}

test("overlapping exports become one table per kind, whatever the file order", (t) => {
  const { save, run } = workspace(t);
  const old = session(1, { updated: START + 300000, stage: 0 });
  const twice = event(2000, "reject", { target: "occupied", input: "touch", x: 4, y: 9 });
  const measured = session(1, { pace: { time: 100000, frames: 650, slow: 90000, clock: 65000, dpr: 200, graphics: "webgl" } });
  const files = [
    report([measured, session(2)]),
    report([old]),
    detail(old, [event(1000, "start"), twice, twice]),
    detail(measured, [twice, twice, event(200000, "place", { target: "house", value: -5 })]),
  ].map(save);
  const a = run(files);
  assert.equal(a.status, 0, a.log);
  const rows = table(a.read("sessions.csv"));
  assert.deepEqual(rows.map((r) => [r.session, r.stage, r.events_exported]), [[uuid(2), "1", ""], [uuid(1), "1", "4"]]);
  assert.equal(rows[0].active_s, "300");
  assert.equal(rows[0].count_place, "2");
  assert.equal(rows[0].count_error, "0");
  // Games before version 1.5 never measured. A newer one did.
  assert.deepEqual([rows[0].pictures_per_s, rows[0].graphics], ["", ""]);
  assert.deepEqual([rows[1].pictures_per_s, rows[1].slow_percent, rows[1].clock_percent, rows[1].graphics], ["6.5", "90", "65", "webgl"]);
  const events = table(a.read("timeline.csv"));
  assert.deepEqual(events.map((e) => [e.event, e.at_s, e.action]), [["1", "1", "start"], ["2", "2", "reject"], ["3", "2", "reject"], ["4", "200", "place"]]);
  assert.equal(events[3].value, "-5");
  const analysis = a.read("analysis.txt");
  assert.match(analysis, /2 sessions from 2 players/);
  assert.match(analysis, /1 of 2 sessions include a timeline/);
  assert.match(analysis, /Refusals: occupied 2/);
  assert.match(analysis, /3\.3 min after reject\/occupied/);
  const b = run(files.toReversed());
  for (const name of readdirSync(a.out)) assert.equal(a.read(name), b.read(name), name);
});

test("names stay private by default and cannot become formulas", (t) => {
  const { save, run } = workspace(t);
  const file = save(report([
    session(1, { name: '=HYPERLINK("http://x","y")' }),
    session(2, { name: "Anna;=1+1\r\n@SUM(A1)" }),
    session(3, { name: null }),
  ]));
  const quiet = run([file]);
  assert.equal(quiet.status, 0, quiet.log);
  for (const text of [quiet.log, ...readdirSync(quiet.out).map(quiet.read)]) assert.doesNotMatch(text, /HYPERLINK|Anna/);
  assert.deepEqual(table(quiet.read("sessions.csv")).map((r) => r.account), ["guest", "captain", "captain"]);
  const open = run([file], { flags: ["--names"] });
  const csv = open.read("sessions.csv");
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"",""y"")"`));
  assert.ok(csv.includes("Anna =1+1 @SUM(A1)"));
  assert.equal(csv.trimEnd().split("\r\n").length, 4);
  if (process.platform !== "win32") assert.equal(statSync(join(open.out, "sessions.csv")).mode & 0o077, 0);
});

test("a trimmed middle does not become a long wait", (t) => {
  const { save, run } = workspace(t);
  const events = [event(0, "start"), event(580000, "place")];
  const result = run([save({ ...detail(session(1), events), breakAt: 1 })]);
  assert.equal(result.status, 0, result.log);
  assert.match(result.read("analysis.txt"), /wait unknown/);
  assert.doesNotMatch(result.read("analysis.txt"), /9\.7 min after/);
});

test("long timelines validate in full", (t) => {
  const { save, run } = workspace(t);
  const events = Array.from({ length: 205 }, (_, i) => event(i * 1000, "pan"));
  const good = run([save(detail(session(1), events))]);
  assert.equal(table(good.read("timeline.csv")).length, 205);
  events[204] = { ...events[204], target: "Geheim" };
  const bad = run([save(detail(session(1), events))]);
  assert.equal(bad.status, 1);
});

test("invalid input is refused without output or quoted content", (t) => {
  const { save, run } = workspace(t);
  const bad = {
    json: '{"name":"Geheim",',
    unknown: { hello: "Geheim" },
    version: report([], { version: 2 }),
    header: report([], { now: "Geheim" }),
    stage: report([session(1), session(2, { stage: 6 })]),
    target: report([session(1, { lastTarget: "Geheim" })]),
    extra: report([session(1, { email: "Geheim" })]),
    alias: report([session(1, { player: "Geheim" })]),
    date: report([session(1, { started: 1e17 })]),
    owner: [report([session(1)]), report([session(1, { player: uuid(999) })])],
  };
  for (const [name, data] of Object.entries(bad)) {
    const result = run([data].flat().map(save));
    assert.equal(result.status, 1, name);
    assert.doesNotMatch(result.log, /Geheim/, name);
    assert.equal(existsSync(result.out), false, name);
  }
});

test("an existing output directory stays untouched", (t) => {
  const { dir, save, run } = workspace(t);
  const out = join(dir, "kept");
  mkdirSync(out);
  writeFileSync(join(out, "sessions.csv"), "mine");
  const result = run([save(report([session(1)]))], { out });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /already exists/);
  assert.deepEqual(readdirSync(out), ["sessions.csv"]);
  assert.equal(result.read("sessions.csv"), "mine");
});

test("a shared world becomes a paused lab snapshot that plays on identically", (t) => {
  const { save, run } = workspace(t);
  const town = generate("town");
  town.speed = 3;
  const raw = encodeArchive(startArchive(town));
  // Equal worlds collapse. The lab field of an input never reaches the output.
  const result = run([save(raw), save({ ...JSON.parse(raw), lab: { scenario: "Geheim" } })]);
  assert.equal(result.status, 0, result.log);
  const name = `world-1-${town.seed}-${town.tick}.json`;
  assert.deepEqual(readdirSync(result.out).sort(), ["analysis.txt", name]);
  const content = result.read(name);
  assert.doesNotMatch(content, /Geheim/);
  const { archive, meta } = restore(content);
  const copy = activeTown(archive);
  assert.equal(copy.speed, 0);
  assert.equal(meta.scenario, "import");
  assert.match(result.read("analysis.txt"), new RegExp(`Map seed ${town.seed}.*\\n.*${town.buildings.filter((b) => b.type !== "road").length} buildings`));
  const original = activeTown(decodeArchive(raw));
  original.speed = 0;
  for (let i = 0; i < 240; i++) {
    stepSimulation(original);
    stepSimulation(copy);
  }
  assert.notEqual(copy.tick, town.tick);
  assert.ok(encodeArchive(startArchive(copy)) === encodeArchive(startArchive(original)), "simulations diverge");
});

test("damaged, mixed or annotated worlds are refused", (t) => {
  const { save, run } = workspace(t);
  const world = (edit) => {
    const data = JSON.parse(encodeArchive(startArchive(generate("fresh"))));
    edit(data, data.towns[0]);
    return data;
  };
  const bad = {
    several: world((data, town) => data.towns.push(town)),
    newer: world((data) => (data.version = 999)),
    building: world((_, town) => town.buildings.push({ id: 9999, type: "castle", x: 1, y: 1 })),
    text: world((_, town) => (town.captain = "Käpt'n Geheim")),
    tiles: world((_, town) => (town.tiles = "!")),
  };
  for (const [name, data] of Object.entries(bad)) {
    const result = run([save(data)]);
    assert.equal(result.status, 1, name);
    assert.doesNotMatch(result.log, /Geheim/, name);
    assert.equal(existsSync(result.out), false, name);
  }
});
