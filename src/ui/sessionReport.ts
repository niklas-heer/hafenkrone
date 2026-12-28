import { region } from "../i18n/locale.ts";
/** Recorded play sessions for the Hafenamt. Pure HTML: the caller owns loading, downloads and all button actions. */
import "../styles/sessionReport.css";
import { islandTime } from "../engine/calendar.ts";
import { ADMIN } from "../i18n/admin.ts";
import { DE, formatNumber } from "../i18n/de.ts";
import { SESSIONS as T } from "../i18n/sessionReport.ts";
import { TRENDS } from "../i18n/sessionTrends.ts";
import type { Action, PlayEvent, SessionDetail, SessionReport, SessionRow } from "../recording/types.ts";
import { escapeHtml } from "./format.ts";
import { icon, type IconName } from "./icons.ts";
import { attachTrends, renderTrends, type SessionList } from "./sessionTrends.ts";
import { DAY, dayOf, FEW, formatDuration, median, MINUTE, REPEATED } from "./sessionTrendsData.ts";

export { formatDuration, median };
const ENDED = 10 * MINUTE;
const QUIET = 2 * MINUTE;
const SEGMENT = 60;
/** Camera and app bookkeeping happen in nearly every session and say little about what people use. */
const BACKGROUND = new Set<Action>(["pan", "zoom", "turn", "hidden", "return", "start", "end", "close", "preview", "repeat", "undo"]);

const dateTime = new Intl.DateTimeFormat(region, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
const shortDate = new Intl.DateTimeFormat(region, { day: "numeric", month: "short", timeZone: "UTC" });
const time = new Intl.DateTimeFormat(region, { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
const relative = new Intl.RelativeTimeFormat(region, { numeric: "auto" });
const stamp = (ms: number) => `${dateTime.format(ms)} UTC`;

export interface Participant {
  player: string;
  name: string | null;
  sessions: SessionRow[]; // newest first
  days: number[]; // UTC days with a session, oldest first
  seen: number;
}

/** Position in the session: 3:07 or 1:02:09 */
function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  const hours = Math.floor(s / 3600);
  return hours ? `${hours}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

export function participants(sessions: SessionRow[]): Participant[] {
  const groups = new Map<string, SessionRow[]>();
  for (const s of sessions) groups.set(s.player, [...(groups.get(s.player) ?? []), s]);
  return [...groups]
    .map(([player, rows]) => {
      rows.sort((a, b) => b.started - a.started);
      return {
        player,
        name: rows[0]!.name,
        sessions: rows,
        days: [...new Set(rows.map((s) => dayOf(s.started)))].sort((a, b) => a - b),
        seen: Math.max(...rows.map((s) => s.updated)),
      };
    })
    .sort((a, b) => b.seen - a.seen);
}

/** Who came back 1, 1 to 7 and 8 to 14 days after the first visit. Recordings expire after 28 days. Counts only people whose whole period is over. */
export function retention(people: Participant[], now: number) {
  const today = dayOf(now);
  return [[1, 1], [1, 7], [8, 14]].map(([from, to]) => {
    const eligible = people.filter((p) => today > p.days[0]! + to!);
    return {
      eligible: eligible.length,
      returned: eligible.filter((p) => p.days.some((d) => d >= p.days[0]! + from! && d <= p.days[0]! + to!)).length,
    };
  });
}

export interface Series {
  targets: string[];
  count: number;
  from: number;
  to: number;
  /** The first success within two minutes of the last rejection. */
  next?: PlayEvent;
}

const SUCCESS = new Set<Action>(["place", "road", "move", "trade", "order", "sail", "research", "project", "council"]);

/** At least three rejections without a success or a two-minute gap between them. */
export function findSeries(events: PlayEvent[]): Series[] {
  const all: Series[] = [];
  let open: Series | undefined;
  for (const e of events) {
    if (open && e.at - open.to > QUIET) open = undefined;
    if (e.action === "reject") {
      if (!open) all.push((open = { targets: [], count: 0, from: e.at, to: e.at }));
      open.count++;
      open.to = e.at;
      if (e.target && !open.targets.includes(e.target)) open.targets.push(e.target);
    } else if (open && SUCCESS.has(e.action) && !(e.action === "trade" && e.input === "system")) {
      open.next = e;
      open = undefined;
    }
  }
  return all.filter((s) => s.count >= REPEATED);
}

// Newer builds can record words this page does not know yet.
const label = (names: Record<string, string>, key: string) => escapeHtml(Object.hasOwn(names, key) ? names[key]! : key);
const actionName = (a: Action) => label(T.actions, a);

export function targetName(target: string | undefined): string {
  if (!target) return "";
  if (Object.hasOwn(DE.buildings, target)) return escapeHtml(DE.buildings[target as keyof typeof DE.buildings].name);
  if (Object.hasOwn(DE.goods, target)) return escapeHtml(DE.goods[target as keyof typeof DE.goods]);
  return label(T.targets, target);
}

const described = (a: Action, target?: string) => actionName(a) + (target ? `: ${targetName(target)}` : "");
const isRunning = (s: SessionRow, now: number) => now - s.updated < ENDED;
const displayName = (p: Pick<Participant, "player" | "name">) => escapeHtml(p.name ?? T.guestName(p.player.slice(0, 8)));
const kind = (name: string | null) => (name === null ? T.guest : T.account);
const hint = (text: string, symbol: IconName = "info") => `<p class="admin-hint">${icon(symbol)}<span>${text}</span></p>`;
const refresh = () => `<button type="button" class="btn" data-sessions>${icon("rotateRight")}${T.refresh}</button>`;

function block(title: string, note: string, body: string, wide = false) {
  return `<section${wide ? ' class="admin-wide"' : ""}><h4>${title}</h4>${note ? `<p>${note}</p>` : ""}${body}</section>`;
}

/** Labels must already be escaped. */
function bars(rows: { label: string; value: number; max: number; text: string }[]) {
  return `<ul class="admin-bars">${rows
    .map(
      (r) =>
        `<li><span>${r.label}</span><span class="num">${r.text}</span><i aria-hidden="true"><b style="width:${Math.min(100, Math.round((r.value / Math.max(1, r.max)) * 100))}%"></b></i></li>`,
    )
    .join("")}</ul>`;
}
const shares = (rows: [string, number][], total: number) =>
  bars(rows.map(([name, value]) => ({ label: name, value, max: total, text: T.of(value, total) })));

function table(caption: string, head: string[], rows: string[][], cls = "") {
  return `<div class="admin-table session-table ${cls}" tabindex="0" role="region" aria-label="${caption}"><table>
    <thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(([first, ...cells]) => `<tr><th scope="row">${first}</th>${cells.map((c) => `<td class="num">${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

/** Long lists stay reachable without filling the page: each batch hides the next behind a native disclosure. */
function batches(items: string[], size: number, cls: string): string {
  let html = "";
  for (let start = Math.floor(Math.max(0, items.length - 1) / size) * size; start >= 0; start -= size) {
    const list = `<ul class="${cls}">${items.slice(start, start + size).join("")}</ul>`;
    const rest = items.length - start - size;
    html = list + (rest > 0 ? `<details class="admin-more"><summary>${T.more(rest)}${icon("chevronDown")}</summary>${html}</details>` : "");
  }
  return html;
}

function tiles(people: Participant[], report: SessionReport) {
  const { sessions, now } = report;
  const accounts = people.filter((p) => p.name !== null).length;
  const t = T.tiles;
  const tile = (name: string, value: string, note: string) =>
    `<div><dt>${name}</dt><dd><strong class="num">${value}</strong><small>${note}</small></dd></div>`;
  return `<dl class="admin-tiles session-tiles">
    ${tile(t.people, formatNumber(people.length), t.peopleNote(accounts, people.length - accounts))}
    ${tile(t.recent, T.of(people.filter((p) => now - p.seen < 7 * DAY).length, people.length), t.recentNote)}
    ${tile(t.returning, T.of(people.filter((p) => p.days.length > 1).length, people.length), t.returningNote)}
    ${tile(t.sessions, formatNumber(sessions.length), t.sessionsNote)}
    ${tile(t.active, formatDuration(sessions.reduce((sum, s) => sum + s.active, 0)), t.activeNote)}
    ${tile(t.typical, formatDuration(median(sessions.map((s) => s.active)) ?? 0), t.typicalNote)}</dl>
    <p class="admin-scope">${T.activeMeaning}</p>`;
}

function endings(people: Participant[], report: SessionReport) {
  const ended = report.sessions.filter((s) => !isRunning(s, report.now));
  // One vote per person, and only once their newest session is over.
  const latest = people.map((p) => p.sessions[0]!).filter((s) => !isRunning(s, report.now));
  if (!ended.length) return block(T.length, T.endedNote, `<p class="admin-reading">${T.noEnded}</p>`, true);
  const edges = [0, 1, 5, 15, 30, Infinity].map((m) => m * MINUTE);
  const lengths = T.buckets.map((name, i): [string, number] => [
    name,
    ended.filter((s) => s.active >= edges[i]! && s.active < edges[i + 1]!).length,
  ]);
  const stages = [...ADMIN.stages, T.allSteps].map((name, i): [string, number] => [name, latest.filter((s) => s.stage === i).length]);
  const last = new Map<string, number>();
  for (const s of latest) last.set(actionName(s.last), (last.get(actionName(s.last)) ?? 0) + 1);
  const lastRows = [...last].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const none = `<p class="admin-reading">${T.noEnded}</p>`;
  return `${block(T.length, `${T.lengthNote(ended.length)} ${T.endedNote}`, shares(lengths, ended.length))}
    ${block(T.where, T.whereNote(latest.length), latest.length ? shares(stages, latest.length) : none)}
    ${block(T.last, T.lastNote, latest.length ? shares(lastRows, latest.length) : none)}`;
}

function comparison(people: Participant[]) {
  const groups = [people.filter((p) => p.name === null), people.filter((p) => p.name !== null)];
  const row = (name: string, value: (group: Participant[]) => string) => [name, ...groups.map(value)];
  const middle = (key: "active" | "playing") => (group: Participant[]) => {
    const value = median(group.flatMap((p) => p.sessions.map((s) => s[key])));
    return value === null ? ADMIN.nothing : formatDuration(value);
  };
  const r = T.compareRows;
  return block(
    T.compare,
    T.compareNote,
    table(T.compare, [T.measure, T.guests, T.accounts], [
      row(r.people, (g) => formatNumber(g.length)),
      row(r.sessions, (g) => formatNumber(g.reduce((n, p) => n + p.sessions.length, 0))),
      row(r.active, middle("active")),
      row(r.playing, middle("playing")),
      row(r.returning, (g) => T.of(g.filter((p) => p.days.length > 1).length, g.length)),
    ]),
  );
}

function cohorts(people: Participant[], now: number) {
  // Weeks start on Monday. Day 0 of the epoch was a Thursday.
  const weekOf = (day: number) => day - ((day + 3) % 7);
  const weeks = [...new Set(people.map((p) => weekOf(p.days[0]!)))].sort((a, b) => b - a).slice(0, 8);
  const cells = (group: Participant[]) => [
    formatNumber(group.length),
    ...retention(group, now).map((r) => (r.eligible ? T.of(r.returned, r.eligible) : T.open)),
  ];
  const few = retention(people, now).every((r) => r.eligible < FEW);
  return block(
    T.retention,
    T.retentionNote,
    `${table(
      T.retention,
      [T.cohort, T.tiles.people, ...T.horizons],
      [[T.allCohorts, ...cells(people)], ...weeks.map((w) => [T.week(shortDate.format(w * DAY)), ...cells(people.filter((p) => weekOf(p.days[0]!) === w))])],
      "is-wide",
    )}<p>${few ? `${T.retentionFew} ` : ""}${T.retentionCaveat}</p>`,
    true,
  );
}

function usage(people: Participant[], sessions: SessionRow[]) {
  const rows = (Object.keys(T.actions) as Action[])
    .map((action) => {
      const using = sessions.filter((s) => (s.counts[action] ?? 0) > 0);
      return {
        action,
        people: new Set(using.map((s) => s.player)).size,
        sessions: using.length,
        total: using.reduce((n, s) => n + s.counts[action]!, 0),
      };
    })
    .filter((r) => r.total)
    .sort((a, b) => b.people - a.people || b.total - a.total);
  if (!rows.length) return "";
  const c = T.table;
  const top = rows.filter((r) => !BACKGROUND.has(r.action)).slice(0, 8);
  return block(
    T.used,
    T.usedNote,
    `${bars(top.map((r) => ({ label: actionName(r.action), value: r.people, max: people.length, text: `${T.of(r.people, people.length)} · ${T.times(r.total)}` })))}
    <details class="admin-more"><summary>${T.allActions}${icon("chevronDown")}</summary>
      ${table(T.allActions, [c.action, c.people, c.sessions, c.total], rows.map((r) => [actionName(r.action), formatNumber(r.people), formatNumber(r.sessions), formatNumber(r.total)]))}</details>`,
    true,
  );
}

function sessionButton(s: SessionRow, now: number, who = "") {
  const rejected = s.counts.reject ?? 0;
  const errors = s.counts.error ?? 0;
  const tags = [
    isRunning(s, now) ? T.running : "",
    rejected >= REPEATED ? T.rejected(rejected) : "",
    errors ? T.errors(errors) : "",
    s.counts.repeat ? T.repeats(s.counts.repeat) : "",
    s.counts.undo ? T.undos(s.counts.undo) : "",
    s.snapshot !== null ? T.world : "",
  ].filter(Boolean);
  return `<li><button type="button" class="session-row" data-session="${escapeHtml(s.id)}">
    <span><strong>${who ? `${who} · ` : ""}${stamp(s.started)}</strong>
      <small>${T.activeTime(formatDuration(s.active))} · ${T.steps(s.stage)} · ${label(T.layouts, s.layout)}</small>
      <small>${T.lastAction(described(s.last, s.lastTarget))}</small>${tags.length ? `<small class="session-tags">${tags.join(" · ")}</small>` : ""}</span>${icon("chevronRight")}</button></li>`;
}

function participant(p: Participant, now: number) {
  const active = p.sessions.reduce((n, s) => n + s.active, 0);
  return `<li><details><summary><span><strong>${displayName(p)}</strong>
      <small>${kind(p.name)} · ${T.sessions(p.sessions.length)} · ${T.activeTime(formatDuration(active))}</small>
      <small>${T.lastSeen(relative.format(Math.min(0, dayOf(p.seen) - dayOf(now)), "day"))}</small></span>${icon("chevronDown")}</summary>
    ${batches(p.sessions.map((s) => sessionButton(s, now)), 10, "session-list")}</details></li>`;
}

/** The same session buttons inside the daily trends. */
const sessionList = (now: number): SessionList => (rows) => batches(rows.map((s) => sessionButton(s, now, displayName(s))), 5, "session-list");

/** Call once after placing `renderSessions` in the panel. Does nothing for a single session. */
export function bindTrends(panel: HTMLElement, report: SessionReport): void {
  attachTrends(panel, report, sessionList(report.now));
}

export function renderSessions(report: SessionReport): string {
  const { sessions, now } = report;
  const people = participants(sessions);
  const head = `<header class="session-head"><div><h3>${T.title}</h3><p class="admin-scope">${T.scope(shortDate.format(report.since), shortDate.format(now))}</p></div>
    <div class="session-actions">${refresh()}${sessions.length ? `<button type="button" class="btn" data-report-export>${icon("download")}${T.exportReport}</button>` : ""}</div></header>`;
  const warnings = report.truncated ? hint(T.truncated, "warning") : "";
  if (!people.length) return `<div class="sessions">${head}${warnings}${hint(T.empty)}</div>`;

  const possibleMisses = sessions
    .filter((s) => (s.counts.repeat ?? 0) + (s.counts.undo ?? 0) >= REPEATED)
    .map((s) => sessionButton(s, now, displayName(s)));
  const repeated = sessions
    .filter((s) => (s.counts.reject ?? 0) >= REPEATED)
    .sort((a, b) => b.counts.reject! - a.counts.reject!)
    .map((s) => sessionButton(s, now, displayName(people.find((p) => p.player === s.player)!)));
  const reached = (action: Action) => people.filter((p) => p.sessions.some((s) => (s.counts[action] ?? 0) > 0)).length;
  const guide = (Object.keys(T.guideRows) as (keyof typeof T.guideRows)[]).map((a): [string, number] => [T.guideRows[a], reached(a)]);
  return `<div class="sessions">${head}${warnings}${people.length < FEW ? hint(T.few) : ""}
    <section class="session-part"><h3>${T.overview}</h3>${tiles(people, report)}</section>
    ${renderTrends(report, sessionList(now))}
    <section class="session-part"><h3>${TRENDS.whole}</h3><p class="admin-scope">${TRENDS.wholeNote}</p>
      <div class="admin-charts">${endings(people, report)}
        ${block(T.guide, T.guideNote, shares(guide, people.length))}
        ${comparison(people)}
        ${block(T.attempts, T.attemptsNote, repeated.length ? batches(repeated, 5, "session-list") : `<p class="admin-reading">${T.noAttempts}</p>`)}
        ${possibleMisses.length ? block(T.misses, T.missesNote, batches(possibleMisses, 5, "session-list")) : ""}
        ${usage(people, sessions)}${cohorts(people, now)}</div></section>
    <section class="session-part"><h3>${T.participants}</h3><p class="admin-scope">${T.participantsNote}</p>
      ${batches(people.map((p) => participant(p, now)), 20, "session-people")}</section>
    ${limits()}</div>`;
}

const limits = () =>
  `<section class="admin-limits session-part"><h3>${T.limits}</h3><ul>${T.limitList.map((t) => `<li>${t}</li>`).join("")}</ul></section>`;

/** Gaps between recorded events. `away` gaps start with the app going to the background. */
function gaps(events: PlayEvent[], minimum: number) {
  const found: { from: number; to: number; away: boolean }[] = [];
  let away = false;
  events.forEach((e, i) => {
    const before = events[i - 1];
    if (before?.action === "hidden") away = true;
    else if (before?.action === "return") away = false;
    if (before && e.at - before.at >= minimum) found.push({ from: before.at, to: e.at, away });
  });
  return found;
}

function signals(events: PlayEvent[]) {
  const rows = [
    ...findSeries(events).map((s) => ({
      at: s.from,
      symbol: "warning" as IconName,
      title: T.series(s.count) + (s.targets.length ? `: ${s.targets.map(targetName).join(", ")}` : ""),
      text: T.seriesTime(clock(s.from), clock(s.to), s.next ? described(s.next.action, s.next.target) : ""),
    })),
    ...events
      .filter((e) => e.action === "error")
      .map((e) => ({ at: e.at, symbol: "fire" as IconName, title: T.errorSignal, text: [clock(e.at), targetName(e.target)].filter(Boolean).join(" · ") })),
    ...gaps(events, QUIET)
      .filter((g) => !g.away)
      .map((g) => ({ at: g.from, symbol: "hourglass" as IconName, title: T.quiet(formatDuration(g.to - g.from)), text: T.quietAt(clock(g.from), clock(g.to)) })),
  ].sort((a, b) => a.at - b.at);
  if (!rows.length) return "";
  return `<ul class="admin-patterns">${rows
    .slice(0, 12)
    .map((r) => `<li>${icon(r.symbol)}<div><strong>${r.title}</strong><p>${r.text}</p></div></li>`)
    .join("")}</ul>${rows.length > 12 ? `<p>${T.moreSignals(rows.length - 12)}</p>` : ""}`;
}

interface Row {
  event: PlayEvent;
  until: number;
  count: number;
  gap: string;
  note: string;
}

function timelineRows(events: PlayEvent[]): Row[] {
  const pauses = new Map(gaps(events, MINUTE).map((g) => [g.to, g]));
  const rows: Row[] = [];
  let previous = -1;
  let note = "";
  events.forEach((event, i) => {
    const pause = event.at !== previous ? pauses.get(event.at) : undefined;
    // The recorder marks quick repeats and reversals with an extra event right before the action itself.
    const marker = event.action === "repeat" || event.action === "undo";
    if (marker && events[i + 1]?.at === event.at) {
      note = event.action === "repeat" ? T.fast : T.reverted;
      return;
    }
    previous = event.at;
    const last = rows.at(-1);
    if (last && !pause && last.event.action === event.action && last.event.target === event.target && last.event.value === event.value &&
      last.event.input === event.input && last.event.x === event.x && last.event.y === event.y) {
      last.count++;
      last.until = event.at;
      last.note ||= note;
    } else {
      const length = pause ? formatDuration(pause.to - pause.from) : "";
      rows.push({ event, until: event.at, count: 1, gap: pause ? (pause.away ? T.away(length) : T.gap(length)) : "", note });
    }
    note = "";
  });
  return rows;
}

function timelineRow({ event: e, until, count, gap, note }: Row) {
  const value = e.value === undefined ? "" : T.eventValue(e.action, e.value);
  const meta = [
    note,
    count > 1 && until > e.at ? T.segment(clock(e.at), clock(until)) : "",
    e.x !== undefined && e.y !== undefined ? T.tile(e.x, e.y) : "",
    value,
    e.input === "system" && e.action === "trade" ? T.automaticTrade : e.input && e.input !== "system" ? label(T.inputs, e.input) : "",
    T.tick(e.tick),
  ].filter(Boolean);
  const tone = e.action === "reject" || e.action === "error" ? ' class="is-notable"' : "";
  return `${gap ? `<li class="session-gap">${gap}</li>` : ""}<li${tone}><time class="num">${clock(e.at)}</time><div><span>${described(e.action, e.target)}${count > 1 ? ` <b class="num">${T.times(count)}</b>` : ""}</span>${meta.length ? `<small>${meta.join(" · ")}</small>` : ""}</div></li>`;
}

function timeline(parts: PlayEvent[][], session: SessionRow, deferred: Array<() => string>) {
  const expected = Math.max(session.recorded, Object.values(session.counts).reduce((sum, n) => sum + n, 0));
  const count = parts.reduce((sum, part) => sum + part.length, 0);
  const missing = count < expected ? hint(T.partial(count, expected)) : "";
  if (!count) return missing + `<p>${T.noEvents}</p>`;
  return missing + parts.map((part) => timelinePart(part, session, deferred)).join(hint(T.trimmed));
}

function timelinePart(events: PlayEvent[], session: SessionRow, deferred: Array<() => string>) {
  const rows = timelineRows(events);
  const segments: Row[][] = [];
  for (let i = 0; i < rows.length; i += SEGMENT) segments.push(rows.slice(i, i + SEGMENT));
  return segments
    .map((part, i) => {
      const first = part[0]!.event;
      const { year, day } = islandTime(first.tick);
      const open = i === 0 || i === segments.length - 1;
      const render = () => part.map(timelineRow).join("");
      const attrs = open ? " open" : ` data-segment="${deferred.push(render) - 1}"`;
      return `<details class="session-segment"${attrs}><summary><span><strong class="num">${T.segment(clock(first.at), clock(part.at(-1)!.until))}</strong>
        <small>${T.segmentNote(time.format(session.started + first.at), part.length)} · ${T.islandClock(year, day)}</small></span>${icon("chevronDown")}</summary>
        <ol class="session-timeline">${open ? render() : ""}</ol></details>`;
    })
    .join("");
}

/** Long recordings can have thousands of rows. Only build visible lists. */
export function mountSession(panel: HTMLElement, detail: SessionDetail) {
  const deferred: Array<() => string> = [];
  panel.innerHTML = renderSession(detail, Date.now(), deferred);
  panel.querySelectorAll<HTMLDetailsElement>("details[data-segment]").forEach((section) => {
    const render = deferred[Number(section.dataset.segment)]!;
    section.ontoggle = () => {
      section.querySelector("ol")!.innerHTML = section.open ? render() : "";
    };
  });
}

export function renderSession(detail: SessionDetail, now = Date.now(), deferred: Array<() => string> = []): string {
  const s = detail.session;
  const id = escapeHtml(s.id);
  // Never infer a long pause or a run of rejections across removed data.
  const { events, breakAt } = detail;
  const parts = breakAt ? [events.slice(0, breakAt), events.slice(breakAt)] : [[...events]];
  for (const part of parts) part.sort((a, b) => a.at - b.at);
  const { year, day } = islandTime(s.tick);
  const inputs = [...new Set(events.map((e) => e.input))].filter((i) => i && i !== "system").map((i) => label(T.inputs, i!));
  const f = T.facts;
  const facts: [string, string][] = [
    [f.stage, T.steps(s.stage)],
    [f.population, formatNumber(s.population)],
    [f.island, T.islandClock(year, day)],
    [f.mode, label(ADMIN.modes, s.mode)],
    [f.layout, label(T.layouts, s.layout)],
    [f.input, inputs.join(", ") || T.unknown],
    [f.last, described(s.last, s.lastTarget)],
    [f.updated, stamp(s.updated)],
    [f.build, escapeHtml(s.build)],
  ];
  const durations = (Object.keys(T.times4) as (keyof typeof T.times4)[]).map((k) => ({
    label: T.times4[k],
    value: s[k],
    max: s.elapsed,
    text: formatDuration(s[k]),
  }));
  const counts = (Object.entries(s.counts) as [Action, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const countRows = counts.map(([a, n]) => `<li><span>${actionName(a)}</span><span class="num">${formatNumber(n)}</span></li>`);
  return `<div class="sessions"><nav class="session-actions">
      <button type="button" class="btn" data-sessions>${icon("chevronLeft")}${T.back}</button>
      <button type="button" class="btn" data-session-export="${id}">${icon("download")}${T.exportSession}</button></nav>
    <header><h3>${displayName(s)}</h3><p class="admin-scope">${kind(s.name)} · ${stamp(s.started)}${isRunning(s, now) ? ` · ${T.running}` : ""}</p></header>
    <div class="admin-charts">
      ${block(T.duration, T.durationNote, bars(durations))}
      ${block(T.context, "", `<dl class="admin-facts">${facts.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join("")}</dl>`)}
      ${block(
        T.worldTitle,
        s.snapshot === null ? T.noWorld : T.worldNote(stamp(s.snapshot)),
        s.snapshot === null
          ? ""
          : `<div class="session-actions"><button type="button" class="btn btn-teal" data-world-open="${id}">${icon("play")}${T.worldOpen}</button>
            <button type="button" class="btn" data-world-export="${id}">${icon("download")}${T.worldExport}</button></div>`,
      )}
      ${block(T.counts, "", countRows.length ? batches(countRows, 8, "session-counts") : `<p>${T.noCounts}</p>`)}
      ${events.length ? block(T.signals, T.signalsNote, parts.map(signals).filter(Boolean).join(hint(T.trimmed)) || `<p>${T.noSignals}</p>`, true) : ""}
    </div>
    <section class="session-part"><h3>${T.timeline}</h3><p class="admin-scope">${T.timelineNote}</p>${timeline(parts, s, deferred)}</section>
    ${limits()}</div>`;
}
