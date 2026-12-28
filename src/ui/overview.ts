import { region } from "../i18n/locale.ts";
/** The Hafenamt's first page: anonymous totals for everyone, and play style for people who share sessions. */
import "../styles/overview.css";
import type { AdminReport, CaptainReport } from "../account/insights.ts";
import { request, type User } from "../account/profile.ts";
import { formatNumber } from "../i18n/de.ts";
import { OVERVIEW as T } from "../i18n/overview.ts";
import { SESSIONS } from "../i18n/sessionReport.ts";
import type { PlayerSessions, SessionReport } from "../recording/types.ts";
import type { CountReport, GameEvent } from "../site-events.ts";
import { escapeHtml } from "./format.ts";
import { habits, type Habits } from "./habits.ts";
import { icon, type IconName } from "./icons.ts";
import { clockShare, grade, perSecond, type Tally } from "../pace.ts";
import { activeDays, GROUPS, measuredSessions, recentPlayers, slowDevices, SPANS, totals, type GameDay, type Span, type Totals } from "./overviewData.ts";
import { participants, targetName, type Participant } from "./sessionReport.ts";
import { DAY, dayOf, formatDuration, median } from "./sessionTrendsData.ts";

export interface OverviewData {
  report: AdminReport;
  sessions: SessionReport;
  counts: CountReport;
}

const shortDate = new Intl.DateTimeFormat(region, { day: "numeric", month: "short", timeZone: "UTC" });
const longDate = new Intl.DateTimeFormat(region, { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" });
const relative = new Intl.RelativeTimeFormat(region, { numeric: "auto" });
const dateOf = (day: number) => shortDate.format(day * DAY);
const ago = (ms: number, now: number) => relative.format(Math.min(0, dayOf(ms) - dayOf(now)), "day");
const hint = (text: string) => `<p class="admin-hint">${icon("info")}<span>${text}</span></p>`;

/** Below this many games, one evening moves a share by several points. */
const FEW_GAMES = 20;
type Row = keyof typeof T.events;
type Measure = keyof typeof T.partNotes;
const PARTS: Record<Exclude<keyof typeof T.parts, Measure>, Row[]> = {
  stay: ["minutes5", "minutes15", "minutes30", "minutes60"],
  progress: ["build", "step1", "step2", "step3", "step4", "step5", "residents50", "residents100", "residents200", "festival"],
  use: ["trade", "order", "council", "ship", "campaign", "honor", "guide"],
  device: ["phone", "portrait", "landscape", "desktop", "installed", "webgpu", "webgl", "language-de", "language-en", "error"],
};
/** These shares have their own whole: the events in `of` instead of every opened game. */
const MEASURES: Record<Measure, { of: GameEvent[]; rows: Row[] }> = {
  pace: { of: ["pace-smooth", "pace-choppy", "pace-slow"], rows: ["pace-smooth", "pace-choppy", "pace-slow", "pace-clock"] },
  later: { of: ["later-smooth", "later-choppy", "later-slow"], rows: ["later-smooth", "later-choppy", "later-slow", "later-clock"] },
  back: { of: ["resume"], rows: ["return-day", "return-week"] },
  stop: { of: ["asked"], rows: ["stop-time", "stop-lost", "stop-goal", "stop-slow", "stop-steps"] },
};

function tiles({ report, sessions, counts }: OverviewData, t: Totals, span: Span) {
  const { now } = counts;
  const recent = recentPlayers(report.accounts, sessions.sessions, now);
  const shared = sessions.sessions.filter((s) => !s.owner && dayOf(now) - dayOf(s.started) < span);
  const volunteers = report.accounts.filter((a) => a.recording !== "off").length;
  const tile = (name: string, value: string, note: string) =>
    `<div><dt>${name}</dt><dd><strong class="num">${value}</strong><small>${note}</small></dd></div>`;
  const [guest, captain, unknown] = GROUPS.map(t.opened) as [number, number, number];
  return `<dl class="admin-tiles">
    ${tile(T.tiles.recent, formatNumber(recent.captains + recent.guests), T.tiles.recentNote(recent.captains, recent.guests))}
    ${tile(T.tiles.accounts, formatNumber(report.total), T.tiles.accountsNote(volunteers))}
    ${tile(T.tiles.games, formatNumber(guest + captain + unknown), T.tiles.gamesNote(guest, captain, unknown))}
    ${tile(T.tiles.time, formatDuration(shared.reduce((sum, s) => sum + s.active, 0)), T.tiles.timeNote)}</dl>`;
}

const dayText = (d: GameDay) =>
  `<strong>${longDate.format(d.day * DAY)}</strong> ${GROUPS.filter((g) => d[g] || g !== "unknown").map((g) => `${T.groups[g]}: ${formatNumber(d[g])}`).join(" · ")}`;

function chart(t: Totals) {
  const max = Math.max(...t.days.map((d) => d.total));
  if (!max) return `<p class="admin-reading">${T.noGames}</p>`;
  const shown = GROUPS.filter((g) => t.days.some((d) => d[g]) || g !== "unknown");
  const last = t.days.length - 1;
  const columns = t.days
    .map(
      (d, i) =>
        `<i data-day="${i}"${i === last ? ' class="is-selected"' : ""}>${shown
          .filter((g) => d[g])
          .map((g) => `<b class="is-${g}" style="height:${(d[g] / max) * 100}%"></b>`)
          .join("")}</i>`,
    )
    .join("");
  const table = `<div class="admin-table" tabindex="0" role="region" aria-label="${T.table}"><table>
    <thead><tr>${[T.day, ...shown.map((g) => T.groups[g]), T.total].map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead>
    <tbody>${[...t.days].reverse().filter((d) => d.total)
      .map((d) => `<tr><th scope="row">${dateOf(d.day)}</th>${[...shown.map((g) => d[g]), d.total].map((v) => `<td class="num">${formatNumber(v)}</td>`).join("")}</tr>`)
      .join("")}</tbody></table></div>`;
  return `<ul class="overview-legend">${shown.map((g) => `<li><i class="is-${g}" aria-hidden="true"></i>${T.groups[g]}</li>`).join("")}</ul>
    <div class="overview-chart" data-overview-chart tabindex="0" role="slider" aria-label="${T.gamesAlt(max)}"
      aria-valuemin="1" aria-valuemax="${last + 1}" aria-valuenow="${last + 1}" aria-valuetext="${plain(dayText(t.days[last]!))}">
      <span class="overview-max num" aria-hidden="true">${formatNumber(max)}</span>
      <div class="overview-columns" style="--days:${t.days.length}">${columns}</div>
      <div class="admin-axis" aria-hidden="true"><span>${dateOf(t.days[0]!.day)}</span><span>${T.today}</span></div></div>
    <p class="overview-day" data-overview-day aria-hidden="true">${dayText(t.days[last]!)}</p>
    ${shown.includes("unknown") ? `<p>${T.unknownNote}</p>` : ""}
    <details class="admin-more"><summary>${T.table}${icon("chevronDown")}</summary>${table}</details>`;
}
const plain = (html: string) => html.replace(/<[^>]+>/g, "");

function comparison(t: Totals) {
  const opened = { guest: t.opened("guest"), captain: t.opened("captain") };
  if (t.split === null) return hint(T.noSplit);
  const cell = (hits: number, total: number, who: "guest" | "captain") => {
    // One page load can open two islands, so a share never exceeds the whole.
    const share = total ? Math.min(100, Math.round((hits / total) * 100)) : 0;
    return `<span class="overview-share"><span class="num"><span class="overview-who">${T.groups[who]}: </span>${total ? T.of(hits, total) : T.empty}</span><i aria-hidden="true"><b class="is-${who}" style="width:${share}%"></b></i></span>`;
  };
  const part = (key: keyof typeof PARTS) => {
    // Rows without a single hit would only add noise, except where a zero is the finding.
    const rows = PARTS[key].filter((e) => key !== "device" || t.hits(e, "guest") + t.hits(e, "captain"));
    return `<section><h4>${T.parts[key]}</h4><ul class="overview-shares">${rows
      .map((e) => `<li><span>${T.events[e]}</span>${cell(t.hits(e, "guest"), opened.guest, "guest")}${cell(t.hits(e, "captain"), opened.captain, "captain")}</li>`)
      .join("")}</ul></section>`;
  };
  const measure = (key: Measure) => {
    const { of, rows } = MEASURES[key];
    const whole = (who: "guest" | "captain") => of.reduce((sum, e) => sum + t.since(e, who), 0);
    const [guest, captain] = [whole("guest"), whole("captain")];
    return `<section><h4>${T.parts[key]}</h4><p>${T.partNotes[key]}</p>${guest + captain ? `<ul class="overview-shares">${rows
      .map((e) => `<li><span>${T.events[e]}</span>${cell(t.since(e, "guest"), guest, "guest")}${cell(t.since(e, "captain"), captain, "captain")}</li>`)
      .join("")}</ul>` : `<p class="admin-reading">${T.partEmpty}</p>`}</section>`;
  };
  const legend = `<ul class="overview-legend">${(["guest", "captain"] as const).map((g) => `<li><i class="is-${g}" aria-hidden="true"></i>${T.groups[g]}</li>`).join("")}</ul>`;
  return `<p>${T.journeyNote} ${T.since(dateOf(t.split))}</p>
    ${Math.min(opened.guest, opened.captain) < FEW_GAMES ? hint(T.few) : ""}
    ${legend}
    <div class="admin-charts">${(Object.keys(PARTS) as (keyof typeof PARTS)[]).map(part).join("")}</div>
    ${t.measured === null ? "" : `<p>${T.partSince(dateOf(t.measured))}</p>`}
    ${legend}
    <div class="admin-charts">${(Object.keys(MEASURES) as Measure[]).map(measure).join("")}</div>`;
}

/** 60 pictures a second fill the bar. Faster screens gain nothing the eye would miss. */
const FULL_RATE = 60;
const percent = (t: Tally) => Math.round(clockShare(t) * 100);
function paceOf(p: Participant) {
  const rows = measuredSessions(p.sessions).slice(0, 6);
  if (!rows.length) return `<div><h5>${T.pace}</h5><p>${T.paceNone}</p></div>`;
  const findings = slowDevices(p.sessions).map((d) =>
    T.tooSlow(SESSIONS.layouts[d.layout], Math.round(perSecond(d.sum)), percent(d.sum), d.sessions));
  return `<div class="overview-pace"><h5>${T.pace}</h5><p>${T.paceNote}</p>
    ${findings.length ? `<ul class="admin-patterns">${findings.map(([title, text]) => `<li>${icon("warning")}<div><strong>${title}</strong><p>${text}</p></div></li>`).join("")}</ul>` : ""}
    <ul class="admin-bars">${rows
      .map(({ started, layout, pace }) => {
        const rate = perSecond(pace);
        const how = grade(pace);
        return `<li><span>${shortDate.format(started)} · ${SESSIONS.layouts[layout]} · ${T.grades[how]}</span><span class="num">${T.paceRow(Math.round(rate), percent(pace))}</span><i aria-hidden="true"><b class="is-${how}" style="width:${Math.min(100, Math.round((rate / FULL_RATE) * 100))}%"></b></i></li>`;
      })
      .join("")}</ul></div>`;
}

const nameOf = (p: Participant) => escapeHtml(p.name ?? SESSIONS.guestName(p.player.slice(0, 8)));

function player(p: Participant, now: number, open: boolean) {
  const owner = p.sessions[0]!.owner;
  const days = activeDays(p.sessions, now);
  const longest = Math.max(...days);
  const today = dayOf(now);
  const views = [...new Set(p.sessions.map((s) => SESSIONS.layouts[s.layout]))].join(", ");
  const facts: [string, string][] = [
    [T.facts.sessions, formatNumber(p.sessions.length)],
    [T.facts.days, formatNumber(p.days.length)],
    [T.facts.time, formatDuration(p.sessions.reduce((sum, s) => sum + s.active, 0))],
    [T.facts.typical, formatDuration(median(p.sessions.map((s) => s.active)) ?? 0)],
    [T.facts.seen, ago(p.seen, now)],
    [T.facts.layout, views],
  ];
  const active = now - p.seen < 7 * DAY;
  return `<li class="overview-player"><header><h4>${nameOf(p)}</h4><ul class="admin-chips">
      ${owner ? `<li>${T.you}</li>` : `<li class="${active ? "is-active" : ""}">${active ? T.active : T.resting}</li>`}
      <li>${p.name === null ? SESSIONS.guest : SESSIONS.account}</li></ul></header>
    <dl class="overview-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd class="num">${v}</dd></div>`).join("")}</dl>
    <div><h5>${T.strip}</h5><div class="admin-chart"><span class="admin-chart-max num" aria-hidden="true">${formatDuration(longest)}</span>
      <div class="admin-columns" role="img" aria-label="${T.stripAlt(p.days.length, formatDuration(longest))}">${days
        .map((ms, i) => (ms ? `<i class="has-data" title="${dateOf(today - 27 + i)}: ${formatDuration(ms)}"><b style="height:${Math.max(3, (ms / longest) * 100)}%"></b></i>` : "<i></i>"))
        .join("")}</div>
      <div class="admin-axis" aria-hidden="true"><span>${dateOf(today - 27)}</span><span>${T.today}</span></div></div></div>
    ${paceOf(p)}
    <details class="admin-more" data-style="${escapeHtml(p.player)}"${open ? " open" : ""}><summary>${T.style(nameOf(p))}${icon("chevronDown")}</summary><div data-style-body><p role="status">${T.loading}</p></div></details>
    <button type="button" class="btn" data-overview-session="${escapeHtml(p.sessions[0]!.id)}">${T.latest}${icon("chevronRight")}</button></li>`;
}

/** Findings from the recorded sessions, the most useful for changing the game first. */
export function renderHabits(h: Habits): string {
  const list: [IconName, string[]][] = [];
  const t = T.habits;
  if (h.errors) list.push(["warning", t.errors(h.errors)]);
  if (h.leftover >= 3) list.push(["pin", t.leftover(h.leftover, h.occupied)]);
  const share = h.menus.of ? h.menus.total / h.menus.of : 0;
  if (share >= 0.2) list.push(["hourglass", t.menus(Math.round(share * 100), targetName(h.menus.by[0]![0]), formatDuration(h.menus.by[0]![1]))]);
  const planned = h.roads.built + h.roads.dropped;
  if (h.roads.dropped >= 5 && h.roads.dropped / planned >= 0.15) list.push(["compass", t.roads(h.roads.dropped, planned)]);
  if (h.trades.runs >= 3) list.push(["coin", t.trades(h.trades.runs, h.trades.longest, targetName(h.trades.good))]);
  if (h.charter.length) list.push(["flag", t.charter(h.charter.map(formatDuration).join(", "), h.charter.length)]);
  if (h.fresh > 1) list.push(["island", t.fresh(h.fresh)]);
  // A few minutes of play say nothing about what someone ignores.
  if (h.menus.of >= 60 * 60_000 && h.unused.length) list.push(["info", t.unused(h.unused.map((f) => T.features[f]).join(", "))]);
  if (!list.length) return `<p>${T.noStyle}</p>`;
  return `<p>${T.styleNote(h.sessions, h.partial)}</p><ul class="admin-patterns">${list
    .map(([symbol, [title, text]]) => `<li>${icon(symbol)}<div><strong>${title}</strong><p>${text}</p></div></li>`)
    .join("")}</ul>`;
}

function people({ report, sessions }: OverviewData, now: number) {
  const all = participants(sessions.sessions);
  const others = all.filter((p) => !p.sessions[0]!.owner);
  const own = all.filter((p) => p.sessions[0]!.owner);
  const silent = report.accounts.filter((a) => a.recording !== "received");
  const line = (a: CaptainReport) =>
    `<li><strong>${escapeHtml(a.name)}</strong> ${a.owner ? `(${T.you}) ` : ""}<span>${a.savedAt === null ? T.never : T.saved(ago(a.savedAt, now))}</span></li>`;
  return `<section><h3>${T.players}</h3><p class="admin-scope">${T.playersNote}</p>
    ${others.length ? "" : `<p>${T.noPlayers}</p>`}
    <ul class="overview-players">${[...others, ...own].map((p, i) => player(p, now, i === 0 && !!others.length)).join("")}</ul>
    ${silent.length ? `<h4>${T.others}</h4><ul class="overview-silent">${silent.map(line).join("")}</ul>` : ""}</section>`;
}

function messages({ accounts }: AdminReport) {
  const all = accounts.filter((a) => a.feedback).sort((a, b) => b.feedback!.at - a.feedback!.at);
  if (!all.length) return "";
  return `<section><h3>${T.feedback}</h3>${all
    .map((a) => `<figure class="admin-feedback"><figcaption>${T.from(escapeHtml(a.name), shortDate.format(a.feedback!.at))}</figcaption><blockquote>${escapeHtml(a.feedback!.text)}</blockquote></figure>`)
    .join("")}</section>`;
}

export function renderOverview(data: OverviewData, span: Span): string {
  const { now, counts } = data.counts;
  const t = totals(counts, now, span);
  const own = t.opened("owner");
  return `<div class="overview"><header class="session-head"><div><h3>${T.title}</h3><p class="admin-scope">${T.note} ${own ? T.own(own) : ""}</p></div>
      <div class="trend-options" role="group" aria-label="${T.span}">${SPANS.map((s) => `<button type="button" data-span="${s}" aria-pressed="${s === span}">${T.spans(s)}</button>`).join("")}</div></header>
    ${tiles(data, t, span)}
    <section><h3>${T.games}</h3><p>${T.gamesNote}</p>${chart(t)}</section>
    ${people(data, now)}
    ${messages(data.report)}
    <section><h3>${T.journey}</h3>${comparison(t)}</section>
    <section class="admin-limits"><h3>${T.limits}</h3><ul>${T.limitList.map((l) => `<li>${l}</li>`).join("")}</ul></section></div>`;
}

/** Loads and draws the overview. The caller owns the dialog and what happens to a denied request. */
export async function mountOverview(
  panel: HTMLElement,
  user: User,
  report: AdminReport,
  openSession: (id: string) => void,
  denied: (error: unknown) => boolean,
  failed: string,
) {
  const get = <R>(path: string) => request<R>("admin/" + path, "GET", undefined, user);
  let span: Span = 28;
  let data: OverviewData;
  try {
    const [counts, sessions] = await Promise.all([get<CountReport>("counts"), get<SessionReport>("sessions")]);
    data = { report, counts, sessions };
  } catch (error) {
    if (!denied(error) && panel.isConnected) panel.innerHTML = `<p role="alert">${failed}</p>`;
    return;
  }

  const styles = new Map<string, string>();
  async function style(box: HTMLDetailsElement) {
    const id = box.dataset.style!;
    const body = box.querySelector<HTMLElement>("[data-style-body]")!;
    try {
      if (!styles.has(id)) styles.set(id, renderHabits(habits((await get<PlayerSessions>("player?id=" + encodeURIComponent(id))).sessions)));
      if (body.isConnected) body.innerHTML = styles.get(id)!;
    } catch (error) {
      if (!denied(error) && body.isConnected) body.textContent = T.failed;
    }
  }
  function draw() {
    if (!panel.isConnected) return;
    panel.innerHTML = renderOverview(data, span);
    for (const box of panel.querySelectorAll<HTMLDetailsElement>("[data-style]")) {
      box.addEventListener("toggle", () => { if (box.open) void style(box); });
    }
  }
  function select(index: number) {
    const days = totals(data.counts.counts, data.counts.now, span).days;
    const i = Math.max(0, Math.min(days.length - 1, index));
    const plot = panel.querySelector<HTMLElement>("[data-overview-chart]")!;
    plot.querySelector(".is-selected")?.classList.remove("is-selected");
    plot.querySelector(`[data-day="${i}"]`)!.classList.add("is-selected");
    plot.ariaValueNow = String(i + 1);
    plot.ariaValueText = plain(dayText(days[i]!));
    panel.querySelector("[data-overview-day]")!.innerHTML = dayText(days[i]!);
  }
  const point = (e: PointerEvent) => {
    const columns = (e.target as Element).closest("[data-overview-chart]")?.querySelector(".overview-columns");
    if (!columns) return;
    const box = columns.getBoundingClientRect();
    select(Math.floor(((e.clientX - box.left) / box.width) * span));
  };
  panel.onpointermove = point;
  panel.onpointerdown = point;
  panel.onkeydown = (e) => {
    const plot = (e.target as Element).closest<HTMLElement>("[data-overview-chart]");
    if (!plot) return;
    const at = Number(plot.ariaValueNow) - 1;
    const next = { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, Home: 0, End: span - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    select(next);
  };
  panel.onclick = (e) => {
    const d = (e.target as Element).closest("button")?.dataset;
    if (d?.overviewSession) openSession(d.overviewSession);
    if (!d?.span) return;
    span = Number(d.span) as Span;
    draw();
    panel.querySelector<HTMLElement>(`[data-span="${span}"]`)?.focus({ preventScroll: true });
  };
  draw();
}
