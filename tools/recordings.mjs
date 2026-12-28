// Turn Hafenamt exports into spreadsheets, a short analysis and paused lab towns.
// Everything runs on local files. Captain names stay out unless --names is given.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { activeTown, decodeArchive, encodeArchive } from "../src/account/archive.ts";
import { restore, snapshot } from "../src/dev/scenarios.ts";
import { clockShare, perSecond } from "../src/pace.ts";
import { actions } from "../src/recording/types.ts";
import { parsePacket } from "../worker/packet.ts";
import { summarize } from "../worker/progress.ts";

const USAGE = `Usage: node tools/recordings.mjs EXPORT.json [MORE.json ...] --out=DIR [--names]

Accepts session reports, session details and single-town worlds in any mix.
DIR must not exist yet. --names adds captain names to sessions.csv.`;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const EVENT_BATCH = 80; // the most events parsePacket accepts at once

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isTime = (v) => Number.isSafeInteger(v) && v >= 0 && v <= 253402300799999; // year 9999
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function readSession(value, events = []) {
  if (!isObject(value)) return null;
  const { player, name, started, updated, snapshot: shared, recorded, owner: _owner, ...stats } = value;
  const valid =
    typeof player === "string" &&
    UUID.test(player) &&
    (name === null || typeof name === "string") &&
    isTime(started) &&
    isTime(updated) &&
    (shared === null || isTime(shared)) &&
    Number.isSafeInteger(recorded) &&
    recorded >= 0;
  if (!valid) return null;
  // The Worker's own check covers the statistics and every event field.
  for (let i = 0; i === 0 || i < events.length; i += EVENT_BATCH) {
    if (!parsePacket({ version: 1, seq: 1, stats, events: events.slice(i, i + EVENT_BATCH) })) return null;
  }
  return value;
}

/** Game data holds only lowercase identifiers. The loader keeps unknown fields, so check for anything else. */
function hasForeignText(value) {
  if (typeof value === "string") return !/^[a-z][a-z0-9_]*$/.test(value);
  if (Array.isArray(value)) return value.some(hasForeignText);
  return (
    isObject(value) &&
    Object.entries(value).some(
      ([key, item]) => !/^[A-Za-z0-9_]+$/.test(key) || (key !== "tiles" && hasForeignText(item)),
    )
  );
}

function readWorld(raw, data) {
  if (data.towns.length !== 1) throw Error("expected a world with exactly one town");
  const archive = decodeArchive(raw);
  const summary = summarize(data);
  if (!archive || !summary) throw Error("invalid or newer Hafenkrone world");
  const town = activeTown(archive);
  if (town.buildings.length !== data.towns[0].buildings.length) throw Error("world contains invalid buildings");
  if (hasForeignText(JSON.parse(encodeArchive(archive)))) throw Error("world contains unexpected text");
  const droppedCarts = data.towns[0].carts.length - town.carts.length;
  town.speed = 0;
  const content = snapshot(archive, { scenario: "import", tutorial: false, daylightOnly: false });
  if (encodeArchive(restore(content).archive) !== encodeArchive(archive))
    throw Error("world changes when the lab reloads it");
  return { content, summary, droppedCarts };
}

/** Errors describe the problem without quoting the file, which may hold names. */
export function readExport(raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw Error("not valid JSON");
  }
  if (Array.isArray(data?.towns)) return { world: readWorld(raw, data) };
  if (Array.isArray(data?.sessions)) {
    if (data.version !== 1) throw Error("unsupported report version");
    if (typeof data.truncated !== "boolean" || !isTime(data.since) || !isTime(data.now))
      throw Error("invalid report header");
    data.sessions.forEach((row, i) => {
      if (!readSession(row)) throw Error(`invalid session at position ${i + 1}`);
    });
    return { report: data };
  }
  if (isObject(data?.session) && Array.isArray(data.events)) {
    if (data.version !== 1) throw Error("unsupported session version");
    if (data.breakAt !== undefined && (!Number.isInteger(data.breakAt) || data.breakAt <= 0 || data.breakAt >= data.events.length))
      throw Error("invalid timeline break");
    if (!readSession(data.session, data.events)) throw Error("invalid session or event");
    return { detail: data };
  }
  throw Error("expected a session report, a session detail or a single-town world");
}

const newest = (a, b) =>
  b.updated - a.updated ||
  b.elapsed - a.elapsed ||
  b.recorded - a.recorded ||
  compare(JSON.stringify(a), JSON.stringify(b));

const EVENT_FIELDS = ["at", "tick", "action", "target", "input", "x", "y", "value"];
/**
 * Exports of one session overlap. Keep every event seen in any of them, but keep repeats
 * that a single export lists more than once: two equal events can be two real taps.
 */
function mergeEvents(exports) {
  const kept = new Map();
  const merged = [];
  for (const { events } of exports) {
    const seen = new Map();
    for (const event of events) {
      const key = JSON.stringify(EVENT_FIELDS.map((field) => event[field]));
      const count = (seen.get(key) ?? 0) + 1;
      seen.set(key, count);
      if (count <= (kept.get(key) ?? 0)) continue;
      kept.set(key, count);
      merged.push(event);
    }
  }
  return merged.sort((a, b) => a.at - b.at || a.tick - b.tick);
}

/** The result depends on the exports alone, never on the order of the files. */
export function combine(exports) {
  const versions = new Map();
  const details = new Map();
  const worlds = new Map();
  const add = (row) => versions.set(row.id, [...(versions.get(row.id) ?? []), row]);
  for (const { report, detail, world } of exports) {
    report?.sessions.forEach(add);
    if (detail) {
      add(detail.session);
      details.set(detail.session.id, [...(details.get(detail.session.id) ?? []), detail]);
    }
    if (world) worlds.set(world.content, world);
  }
  const sessions = [...versions.values()].map((rows) => {
    if (rows.some((r) => r.player !== rows[0].player)) throw Error(`Session ${rows[0].id} has two players`);
    const row = rows.sort(newest)[0];
    const timeline = details.get(row.id)?.sort(
      (a, b) =>
        newest(a.session, b.session) ||
        b.events.length - a.events.length ||
        compare(JSON.stringify(a.events), JSON.stringify(b.events)),
    );
    return { row, events: timeline && mergeEvents(timeline), trimmed: timeline?.some((d) => d.breakAt !== undefined) };
  });
  sessions.sort((a, b) => b.row.started - a.row.started || compare(a.row.id, b.row.id));
  return {
    sessions,
    worlds: [...worlds.values()].sort((a, b) => compare(a.content, b.content)),
    truncated: exports.some((e) => e.report?.truncated),
  };
}

function cell(value) {
  if (value === undefined || value === null) return "";
  if (typeof value === "number") return String(value);
  // Spreadsheets run cells that start with these characters. An apostrophe keeps them text.
  // A semicolon starts a new cell when a German spreadsheet opens the file.
  let text = value.replace(/[\p{Cc}\p{Cf};]+/gu, " ");
  if (/^\s*[=+\-@＝＋－＠]/u.test(text)) text = "'" + text;
  return /[",]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
export function csv(columns, rows) {
  const lines = [columns.map(([name]) => name), ...rows.map((row) => columns.map(([, read]) => read(row)))];
  return "﻿" + lines.map((line) => line.map(cell).join(",") + "\r\n").join("");
}
const seconds = (ms) => ms / 1000;
const utc = (ms) => (ms === null ? null : new Date(ms).toISOString());

const sessionColumns = (names) => [
  ["session", ({ row }) => row.id],
  ["player", ({ row }) => row.player],
  ["account", ({ row }) => (row.name === null ? "guest" : "captain")],
  ...(names ? [["name", ({ row }) => row.name]] : []),
  ["started_utc", ({ row }) => utc(row.started)],
  ["updated_utc", ({ row }) => utc(row.updated)],
  ...["elapsed", "visible", "active", "playing"].map((key) => [key + "_s", ({ row }) => seconds(row[key])]),
  ...["stage", "tick", "population", "layout", "mode"].map((key) => [key, ({ row }) => row[key]]),
  ["last_action", ({ row }) => row.last],
  ["last_target", ({ row }) => row.lastTarget],
  ["build", ({ row }) => row.build],
  // Blank for games before version 1.5 and until the island has run.
  ["measured_s", ({ row }) => row.pace && seconds(row.pace.time)],
  ["pictures_per_s", ({ row }) => row.pace && Number(perSecond(row.pace).toFixed(1))],
  ["slow_percent", ({ row }) => row.pace && Math.round((100 * row.pace.slow) / Math.max(1, row.pace.time))],
  ["clock_percent", ({ row }) => row.pace && Math.round(100 * clockShare(row.pace))],
  ["pixel_ratio", ({ row }) => row.pace && row.pace.dpr / 100],
  ["drawn_ratio", ({ row }) => row.pace?.drawn && row.pace.drawn / 100],
  ["detail_steps_removed", ({ row }) => row.pace?.quality],
  ["graphics", ({ row }) => row.pace?.graphics],
  ["world_shared_utc", ({ row }) => utc(row.snapshot)],
  ["events_available", ({ row }) => row.recorded],
  ["events_exported", ({ events }) => events?.length], // blank without a detail export
  ...actions.map((action) => ["count_" + action, ({ row }) => row.counts[action] ?? 0]),
];
const timelineColumns = [
  ["session", (e) => e.session],
  ["player", (e) => e.player],
  ["event", (e) => e.number],
  ["at_s", (e) => seconds(e.at)],
  ...EVENT_FIELDS.slice(1).map((key) => [key, (e) => e[key]]),
];

const minutes = (ms) => (ms / 60000).toFixed(1) + " min";
function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
function tally(values, limit = 8) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  const ranked = [...counts].sort((a, b) => b[1] - a[1] || compare(a[0], b[0]));
  const rest = ranked.length - limit;
  return (
    ranked
      .slice(0, limit)
      .map(([value, count]) => `${value} ${count}`)
      .join(", ") + (rest > 0 ? ` and ${rest} more` : "")
  );
}

function sessionAnalysis({ sessions, truncated }) {
  if (!sessions.length) return ["SESSIONS", "The exports contain no sessions."];
  const rows = sessions.map((s) => s.row);
  const players = Map.groupBy(rows, (r) => r.player);
  const best = [...players.values()].map((own) => Math.max(...own.map((r) => r.stage)));
  const total = (action) => rows.reduce((sum, r) => sum + (r.counts[action] ?? 0), 0);
  const starts = rows.map((r) => r.started);
  const lines = [
    "SESSIONS",
    `${rows.length} sessions from ${players.size} players. ${[...players.values()].filter((p) => p.length > 1).length} players have more than one session.`,
    `Started between ${utc(Math.min(...starts))} and ${utc(Math.max(...starts))}.`,
    `Median active time ${minutes(median(rows.map((r) => r.active)))}, median time with the island running ${minutes(median(rows.map((r) => r.playing)))}.`,
    `Layouts: ${tally(rows.map((r) => r.layout))}. Modes: ${tally(rows.map((r) => r.mode))}.`,
    "",
    "Players by highest harbor stage reached:",
    ...[1, 2, 3, 4, 5].map((stage) => `  stage ${stage} or later: ${best.filter((s) => s >= stage).length} of ${best.length}`),
    "",
    `Last meaningful action: ${tally(rows.map((r) => (r.lastTarget ? `${r.last}/${r.lastTarget}` : r.last)))}.`,
    `Refused choices ${total("reject")}, cancelled ${total("cancel")}, undone ${total("undo")}, errors ${total("error")}.`,
  ];
  if (truncated) lines.push("", "A report was cut off at its size limit. Older sessions are missing.");

  const timelines = sessions.filter((s) => s.events);
  lines.push("", "TIMELINES", `${timelines.length} of ${rows.length} sessions include a timeline.`);
  if (!timelines.length) return lines;
  const partial = timelines.filter(({ row, events }) => events.length < Object.values(row.counts).reduce((a, b) => a + b, 0));
  if (partial.length) lines.push(`${partial.length} timelines hold fewer events than the session counted.`);
  for (const [action, label] of [["reject", "Refusals"], ["error", "Errors"]]) {
    const found = timelines.flatMap((s) => s.events.filter((e) => e.action === action).map((e) => e.target ?? "unspecified"));
    if (found.length) lines.push(`${label}: ${tally(found)}.`);
  }
  lines.push("Longest wait between two recorded events. Time after leaving the tab is ignored:");
  for (const { row, events, trimmed } of timelines.slice(0, 20)) {
    if (trimmed) {
      lines.push(`  ${row.id.slice(0, 8)}: wait unknown because a timeline export omitted middle events.`);
      continue;
    }
    let pause = null;
    for (let i = 1; i < events.length; i++) {
      const before = events[i - 1];
      const wait = events[i].at - before.at;
      if (before.action !== "hidden" && wait > (pause?.wait ?? 0)) pause = { wait, before };
    }
    lines.push(
      `  ${row.id.slice(0, 8)}: ` +
        (pause
          ? `${minutes(pause.wait)} after ${pause.before.action}${pause.before.target ? "/" + pause.before.target : ""} at ${minutes(pause.before.at)}`
          : "no wait to measure"),
    );
  }
  if (timelines.length > 20) lines.push(`  ${timelines.length - 20} older timelines are in timeline.csv.`);
  return lines;
}

function worldAnalysis(worlds) {
  return [
    "WORLDS",
    "Each file opens paused in the lab. Load it with Import.",
    ...worlds.flatMap(({ file, summary: s, droppedCarts }) => [
      "",
      file,
      `  Map seed ${s.seed}, mode ${s.mode}, tick ${s.tick} (${(s.tick / 240).toFixed(1)} min at normal speed).`,
      `  ${s.population} residents (peak ${s.peak}) in ${s.homes} homes, ${s.buildings} buildings, ${s.gold} Taler.`,
      `  Harbor stage ${s.stage}, festivals ${s.festivals}, voyages ${s.voyages}, discoveries ${s.discoveries}, letters ${s.letters}.`,
      `  Empty stores: ${s.shortages.join(", ") || "none"}.`,
      ...(droppedCarts ? [`  The game removed ${droppedCarts} invalid carts while loading.`] : []),
    ]),
  ];
}

export function buildFiles({ sessions, worlds, truncated }, { names = false, hasSessions = true } = {}) {
  const files = new Map();
  const analysis = ["HAFENKRONE RECORDINGS", "Recording is voluntary, so these players may not represent everyone."];
  if (hasSessions) {
    files.set("sessions.csv", csv(sessionColumns(names), sessions));
    if (sessions.some((s) => s.events)) {
      const rows = sessions.flatMap(({ row, events = [] }) =>
        events.map((e, i) => ({ ...e, session: row.id, player: row.player, number: i + 1 })),
      );
      files.set("timeline.csv", csv(timelineColumns, rows));
    }
    analysis.push("", ...sessionAnalysis({ sessions, truncated }));
  }
  if (worlds.length) {
    const named = worlds.map((w, i) => ({ ...w, file: `world-${i + 1}-${w.summary.seed}-${w.summary.tick}.json` }));
    for (const { file, content } of named) files.set(file, content);
    analysis.push("", ...worldAnalysis(named));
  }
  return files.set("analysis.txt", analysis.join("\n") + "\n");
}

/** Claims a new private directory. An existing path, even an empty one, is left alone. */
function writeFolder(dir, files) {
  mkdirSync(dirname(dir), { recursive: true });
  try {
    mkdirSync(dir, { mode: 0o700 });
  } catch (error) {
    throw error.code === "EEXIST" ? Error("--out already exists. Choose a new directory.") : error;
  }
  try {
    for (const [name, content] of files) writeFileSync(join(dir, name), content, { flag: "wx", mode: 0o600 });
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { out: { type: "string" }, names: { type: "boolean" }, help: { type: "boolean", short: "h" } },
  });
  if (values.help) return console.log(USAGE);
  if (!positionals.length || !values.out) throw Error(USAGE);
  const exports = positionals.map((path) => {
    try {
      return readExport(readFileSync(path, "utf8").replace(/^﻿/, ""));
    } catch (error) {
      throw Error(`${path}: ${error.message}`);
    }
  });
  const data = combine(exports);
  const files = buildFiles(data, { names: values.names, hasSessions: exports.some((e) => !e.world) });
  const dir = resolve(values.out);
  writeFolder(dir, files);
  console.log(`${dir}\n${[...files.keys()].map((name) => "  " + name).join("\n")}\n\n${files.get("analysis.txt")}`);
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
