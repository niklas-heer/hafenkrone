import { region } from "../i18n/locale.ts";
/** Interactive daily trends and group comparison for recorded play sessions. Works as plain HTML until bound. */
import "../styles/sessionTrends.css";
import { formatNumber } from "../i18n/de.ts";
import { SESSIONS } from "../i18n/sessionReport.ts";
import { TRENDS as T } from "../i18n/sessionTrends.ts";
import type { SessionReport, SessionRow } from "../recording/types.ts";
import { escapeHtml } from "./format.ts";
import { icon } from "./icons.ts";
import {
  axisEnd,
  DAY,
  dominant,
  FEW,
  formatDuration,
  friction,
  groups,
  isUnknown,
  RANGES,
  rejectRate,
  trend,
  type Group,
  type GroupBy,
  type Range,
  type Trend,
  type TrendDay,
} from "./sessionTrendsData.ts";

/** Draws the report's own session buttons, so opening one works the same everywhere. */
export type SessionList = (rows: SessionRow[]) => string;
type Metric = "players" | "active";

const longDate = new Intl.DateTimeFormat(region, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const shortDate = new Intl.DateTimeFormat(region, {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const axisDate = new Intl.DateTimeFormat(region, { day: "numeric", month: "numeric", timeZone: "UTC" });
const MAX_GROUPS = 4;

/** Survives opening a session and coming back. */
const view: { range: Range; by: GroupBy; day: number | null } = { range: 14, by: "layout", day: null };

const METRICS: Record<Metric, { title: string; note: string; unit: "count" | "time"; text: (n: number) => string }> = {
  players: { title: T.playersChart, note: T.playersNote, unit: "count", text: formatNumber },
  active: { title: T.activeChart, note: T.activeNote, unit: "time", text: formatDuration },
};

const picked = (t: Trend) =>
  t.days.find((d) => d.day === view.day) ?? [...t.days].reverse().find((d) => d.sessions) ?? t.days.at(-1)!;
const valueText = (d: TrendDay, metric: Metric) => (isUnknown(d) ? T.unknown : METRICS[metric].text(d[metric]));
const spoken = (d: TrendDay, metric: Metric) =>
  [`${longDate.format(d.day * DAY)}: ${valueText(d, metric)}`, T.state[d.state]].filter(Boolean).join(". ");

function segmented(name: string, key: string, options: [string | number, string][], current: string | number) {
  return `<div class="trend-options" role="group" aria-label="${name}">${options
    .map(
      ([value, text]) =>
        `<button type="button" data-trend-${key}="${value}" aria-pressed="${value === current}">${text}</button>`,
    )
    .join("")}</div>`;
}

// Chart geometry in SVG units. At phone width one unit is about one CSS pixel.
const W = 360,
  H = 176,
  LEFT = 50,
  TOP = 24,
  BOTTOM = 148;

function chart(t: Trend, metric: Metric): string {
  const m = METRICS[metric];
  const end = axisEnd(Math.max(0, ...t.days.map((d) => d[metric])), m.unit);
  const slot = (W - LEFT) / t.range;
  const width = Math.min(24, slot - 2);
  const y = (value: number) => BOTTOM - (value / end) * (BOTTOM - TOP);
  const selected = picked(t);
  const every = t.range === 7 ? 1 : t.range === 14 ? 3 : 7;
  const lines = [0, end / 2, end]
    .map(
      (v) =>
        `<line x1="${LEFT}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${LEFT - 6}" y="${y(v) + 4}" text-anchor="end">${v ? m.text(v) : "0"}</text>`,
    )
    .join("");
  const marks = t.days
    .map((d, i) => {
      const x = LEFT + i * slot;
      const middle = x + slot / 2;
      const left = middle - width / 2;
      const top = y(d[metric]);
      const r = Math.min(4, width / 2, BOTTOM - top);
      const back = t.range - 1 - i;
      const nearEnd = middle > W - 38;
      const last = back === 0 && t.range > 7;
      const name = back === 0 ? T.today : axisDate.format(d.day * DAY);
      return `<g data-day="${d.day}" class="is-${d.state}${d === selected ? " is-selected" : ""}">
        <rect class="trend-band${isUnknown(d) ? " is-unknown" : ""}" x="${x}" y="${TOP}" width="${slot}" height="${BOTTOM - TOP}"/>
        ${d[metric] ? `<path class="trend-bar" d="M${left} ${BOTTOM}V${top + r}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}V${BOTTOM}z"/>` : ""}
        <text class="trend-value" x="${nearEnd ? x + slot : Math.max(LEFT + 38, middle)}" y="${TOP - 8}" text-anchor="${nearEnd ? "end" : "middle"}">${valueText(d, metric)}</text>
        ${back % every === 0 ? `<text x="${last ? W : middle}" y="${BOTTOM + 18}" text-anchor="${last ? "end" : "middle"}">${name}</text>` : ""}</g>`;
    })
    .join("");
  const index = t.days.indexOf(selected);
  return `<figure class="trend-chart"><figcaption><h4>${m.title}</h4><p>${m.note}</p></figcaption>
    <div class="trend-plot" data-trend-plot="${metric}" role="slider" tabindex="0" aria-label="${T.slider(m.title)}"
      aria-valuemin="1" aria-valuemax="${t.range}" aria-valuenow="${index + 1}" aria-valuetext="${spoken(selected, metric)}">
      <svg viewBox="0 0 ${W} ${H}" aria-hidden="true" focusable="false"><g class="trend-grid">${lines}</g>${marks}</svg>
      <output class="trend-tip" aria-hidden="true" hidden></output></div></figure>`;
}

function table(caption: string, head: string[], rows: string[][]) {
  return `<div class="admin-table session-table is-wide" tabindex="0" role="region" aria-label="${caption}"><table>
    <thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(([first, ...cells]) => `<tr><th scope="row">${first}</th>${cells.map((c) => `<td class="num">${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
const disclosure = (title: string, key: string, body: string) =>
  `<details class="admin-more" data-trend-table="${key}"><summary>${title}${icon("chevronDown")}</summary>${body}</details>`;

/** One source for the day panel and the table, so both always agree. */
const dayFacts = (d: TrendDay): [string, string][] => {
  const f = T.facts;
  const n = (value: number) => (isUnknown(d) ? T.unknown : formatNumber(value));
  return [
    [f.players, n(d.players)],
    [f.sessions, n(d.sessions)],
    [f.active, valueText(d, "active")],
    [f.median, d.median === null ? "–" : formatDuration(d.median)],
    [f.steps, n(d.steps)],
    [f.rejects, n(d.rejects)],
    [f.errors, n(d.errors)],
  ];
};

function dayPanel(t: Trend, list: SessionList) {
  const d = picked(t);
  const index = t.days.indexOf(d);
  const step = (by: -1 | 1, name: string, symbol: "chevronLeft" | "chevronRight") =>
    `<button type="button" class="btn" data-trend-step="${by}" aria-label="${name}" aria-disabled="${!t.days[index + by]}">${icon(symbol)}</button>`;
  const facts = dayFacts(d).map(([name, value]) => `<div><dt>${name}</dt><dd class="num">${value}</dd></div>`);
  return `<header>${step(-1, T.earlier, "chevronLeft")}<div aria-live="polite"><small>${T.day}</small><h4>${longDate.format(d.day * DAY)}</h4></div>${step(1, T.later, "chevronRight")}</header>
    ${T.state[d.state] ? `<p class="admin-hint">${icon("info")}<span>${T.state[d.state]}</span></p>` : ""}
    ${d.sessions ? `<dl class="trend-facts">${facts.join("")}</dl><h5>${T.daySessions}</h5>${list(d.rows)}` : d.state === "before" ? "" : `<p>${T.quiet}</p>`}`;
}

function summary(t: Trend) {
  const tile = (name: string, value: string, before: string | null) =>
    `<div><dt>${name}</dt><dd><strong class="num">${value}</strong>${before === null ? "" : `<small>${T.before(before, t.range)}</small>`}</dd></div>`;
  const p = t.previous;
  return `<dl class="admin-tiles trend-tiles">
    ${tile(T.players, formatNumber(t.now.players), p && formatNumber(p.players))}
    ${tile(T.sessions, formatNumber(t.now.sessions), p && formatNumber(p.sessions))}
    ${tile(T.active, formatDuration(t.now.active), p && formatDuration(p.active))}</dl>
    <p class="admin-scope">${p ? T.beforeNote : T.noBefore}</p>`;
}

const groupName = (g: Group, by: GroupBy) => {
  const names: Record<string, string> = SESSIONS.layouts;
  return by === "build"
    ? T.build(escapeHtml(g.key.slice(0, 12)))
    : escapeHtml(Object.hasOwn(names, g.key) ? names[g.key]! : g.key);
};

function readings(t: Trend, all: Group[]) {
  const lines: string[] = [];
  const failed = new Set(t.rows.filter((s) => (s.counts.error ?? 0) > 0).map((s) => s.player)).size;
  if (t.now.players < FEW) lines.push(T.fewReading(t.now.players));
  if (failed) lines.push(T.errors(failed, t.now.players));
  const gap = friction(all);
  if (gap)
    lines.push(
      T.friction(
        groupName(gap.worst, view.by),
        SESSIONS.of(gap.worst.stuck, gap.worst.players),
        groupName(gap.best, view.by),
        SESSIONS.of(gap.best.stuck, gap.best.players),
      ),
    );
  const share = dominant(t.rows);
  if (share) lines.push(T.dominant(Math.round(share * 100)));
  return `<section class="trend-readings"><h4>${T.readings}</h4><ul>${(lines.length ? lines : [T.nothing]).map((line) => `<li>${line}</li>`).join("")}</ul></section>`;
}

function comparison(all: Group[]) {
  const bar = (name: string, value: number, total: number, cls: string) =>
    `<li class="${cls}"><span>${name}</span><span class="num">${total ? SESSIONS.of(value, total) : T.allDone}</span><i aria-hidden="true"><b style="width:${total ? Math.round((value / total) * 100) : 0}%"></b></i></li>`;
  const cards = all.slice(0, MAX_GROUPS).map(
    (
      g,
    ) => `<li><header><h5>${groupName(g, view.by)}</h5>${g.players < FEW ? `<small>${T.fewGroup}</small>` : ""}</header>
      <p>${T.groupNote(g.players, SESSIONS.sessions(g.sessions), formatDuration(g.active))}${view.by === "build" ? `<br>${T.since(axisDate.format(g.first))}` : ""}</p>
      <ul class="admin-bars">${bar(T.progress, g.progressed, g.open, "is-progress")}${bar(T.stuck, g.stuck, g.players, "is-stuck")}</ul>
      ${g.worst ? `<button type="button" class="btn" data-session="${escapeHtml(g.worst.id)}">${T.worst(g.worst.counts.reject!)}${icon("chevronRight")}</button>` : ""}</li>`,
  );
  const rate = (g: Group) => {
    const value = rejectRate(g);
    return value === null ? T.short : T.decimal(value);
  };
  const rows = all.map((g) => [
    groupName(g, view.by),
    formatNumber(g.players),
    formatNumber(g.sessions),
    formatDuration(g.active),
    g.open ? SESSIONS.of(g.progressed, g.open) : T.allDone,
    SESSIONS.of(g.stuck, g.players),
    SESSIONS.of(g.failed, g.players),
    rate(g),
  ]);
  return `<ul class="trend-groups">${cards.join("")}</ul>
    ${all.length > MAX_GROUPS ? `<p>${T.moreGroups(all.length - MAX_GROUPS)}</p>` : ""}
    ${disclosure(T.groupTable, "groups", `${table(T.groupTable, [T.group, T.facts.players, T.facts.sessions, T.facts.active, T.progress, T.stuck, T.withErrors, T.rate], rows)}${rows.some((r) => r.at(-1) === T.short) ? `<p>${T.shortNote}</p>` : ""}`)}
    <p>${T.compareCaveat}</p>`;
}

function content(report: SessionReport, list: SessionList) {
  const t = trend(report, view.range);
  if (!t.rows.length) return `<p class="admin-hint">${icon("info")}<span>${T.empty(t.range)}</span></p>`;
  const all = groups(t.rows, view.by);
  const shown = [...t.days].reverse();
  const states = [...new Set(shown.map((d) => T.state[d.state]).filter(Boolean))];
  const legend = [
    t.days.some((d) => d.sessions && (d.state === "today" || d.state === "cut")) ? T.legendPartial : "",
    t.days.some(isUnknown) ? T.legendUnknown : "",
  ].filter(Boolean);
  return `${summary(t)}${readings(t, all)}
    <div class="trend-charts">${chart(t, "players")}${chart(t, "active")}</div>
    ${legend.length ? `<p class="admin-scope">${legend.join(" ")}</p>` : ""}
    <section class="trend-day">${dayPanel(t, list)}</section>
    ${disclosure(
      T.table,
      "days",
      `${table(
        T.table,
        [T.date, ...dayFacts(t.days[0]!).map(([name]) => name)],
        shown.map((d) => [
          shortDate.format(d.day * DAY) + (d.state === "full" ? "" : "\u00a0*"),
          ...dayFacts(d).map(([, value]) => value),
        ]),
      )}${states.length ? `<p>* ${states.join(" ")}</p>` : ""}`,
    )}
    <section class="trend-compare"><h4>${T.compare}</h4><p>${T.compareNote}</p>
      ${segmented(
        T.by,
        "by",
        [
          ["layout", T.bys.layout],
          ["build", T.bys.build],
        ],
        view.by,
      )}${comparison(all)}</section>`;
}

export function renderTrends(report: SessionReport, list: SessionList): string {
  return `<section class="session-part session-trends" data-trends><header class="session-head"><div><h3>${T.title}</h3><p class="admin-scope">${T.note}</p></div>
    ${segmented(
      T.range,
      "range",
      RANGES.map((n) => [n, T.days(n)]),
      view.range,
    )}</header>
    <div class="trend-content">${content(report, list)}</div></section>`;
}

/** Adds day, range and group selection to the rendered section. Listeners live and die with that section. */
export function attachTrends(panel: HTMLElement, report: SessionReport, list: SessionList): void {
  const root = panel.querySelector<HTMLElement>("[data-trends]");
  const body = root?.querySelector<HTMLElement>(".trend-content");
  if (!root || !body) return;

  /** Redraws, then returns focus and open tables to where they were. */
  function draw(focus: string) {
    const open = [...body!.querySelectorAll<HTMLElement>("details[data-trend-table][open]")].map(
      (d) => d.dataset.trendTable,
    );
    body!.innerHTML = content(report, list);
    for (const key of open) body!.querySelector(`details[data-trend-table="${key}"]`)?.setAttribute("open", "");
    for (const b of root!.querySelectorAll<HTMLElement>("[data-trend-range]"))
      b.setAttribute("aria-pressed", String(Number(b.dataset.trendRange) === view.range));
    root!.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  }
  function select(index: number, focus: string) {
    const days = trend(report, view.range).days;
    view.day = days[Math.max(0, Math.min(days.length - 1, index))]!.day;
    draw(focus);
  }
  const current = () => {
    const t = trend(report, view.range);
    return t.days.indexOf(picked(t));
  };
  const hit = (plot: HTMLElement, clientX: number) => {
    const box = plot.querySelector("svg")!.getBoundingClientRect();
    const index = Math.floor((((clientX - box.left) / box.width) * W - LEFT) / ((W - LEFT) / view.range));
    return Math.max(0, Math.min(view.range - 1, index));
  };
  const plotOf = (e: Event) => (e.target as Element).closest<HTMLElement>("[data-trend-plot]");

  root.addEventListener("click", (e) => {
    const plot = plotOf(e);
    if (plot) return select(hit(plot, e.clientX), `[data-trend-plot="${plot.dataset.trendPlot}"]`);
    const d = (e.target as Element).closest("button")?.dataset;
    if (!d) return;
    if (d.trendRange) {
      view.range = Number(d.trendRange) as Range;
      draw(`[data-trend-range="${d.trendRange}"]`);
    } else if (d.trendBy) {
      view.by = d.trendBy as GroupBy;
      draw(`[data-trend-by="${d.trendBy}"]`);
    } else if (d.trendStep) select(current() + Number(d.trendStep), `[data-trend-step="${d.trendStep}"]`);
    else return; // Session buttons belong to the surrounding panel.
    e.stopPropagation();
  });
  root.addEventListener("keydown", (e) => {
    const plot = plotOf(e);
    if (!plot || e.altKey || e.ctrlKey || e.metaKey) return;
    const moves: Record<string, number> = {
      ArrowLeft: current() - 1,
      ArrowDown: current() - 1,
      ArrowRight: current() + 1,
      ArrowUp: current() + 1,
      Home: 0,
      End: view.range - 1,
    };
    const next = moves[e.key];
    if (next === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    select(next, `[data-trend-plot="${plot.dataset.trendPlot}"]`);
  });
  const hide = (plot: HTMLElement | null) => {
    plot?.querySelector(".is-hovered")?.classList.remove("is-hovered");
    const tip = plot?.querySelector<HTMLElement>(".trend-tip");
    if (tip) tip.hidden = true;
  };
  root.addEventListener("pointermove", (e) => {
    const plot = plotOf(e);
    if (!plot) return;
    hide(plot);
    const index = hit(plot, e.clientX);
    const d = trend(report, view.range).days[index]!;
    plot.querySelector(`[data-day="${d.day}"]`)?.classList.add("is-hovered");
    const tip = plot.querySelector<HTMLElement>(".trend-tip")!;
    tip.replaceChildren(
      Object.assign(document.createElement("strong"), { textContent: valueText(d, plot.dataset.trendPlot as Metric) }),
      shortDate.format(d.day * DAY),
    );
    tip.hidden = false;
    tip.style.left = `${Math.max(22, Math.min(84, ((LEFT + (index + 0.5) * ((W - LEFT) / view.range)) / W) * 100))}%`;
  });
  root.addEventListener("pointerout", (e) => {
    const plot = plotOf(e);
    if (plot && !plot.contains(e.relatedTarget as Node | null)) hide(plot);
  });
}
