/** Pure calculations for the play-test trends. Every day is a UTC day and a session belongs to the day it began. */
import { formatNumber } from "../i18n/de.ts";
import type { SessionReport, SessionRow } from "../recording/types.ts";

export const DAY = 86_400_000;
export const MINUTE = 60_000;
/** Reports with fewer participants describe single people. */
export const FEW = 5;
/** Rejections in one session before it counts as friction. */
export const REPEATED = 3;
export const RANGES = [7, 14, 28] as const;
export type Range = (typeof RANGES)[number];
export type GroupBy = "layout" | "build";
export const dayOf = (ms: number) => Math.floor(ms / DAY);

/** 45 s, 3 min 20 s, 25 min, 2 h 5 min */
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  if (!minutes) return `${seconds} s`;
  if (minutes < 10) return `${minutes} min${seconds % 60 ? ` ${seconds % 60} s` : ""}`;
  if (minutes < 60) return `${minutes} min`;
  return `${formatNumber(Math.floor(minutes / 60))} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

const sum = (rows: SessionRow[], value: (s: SessionRow) => number) => rows.reduce((n, s) => n + value(s), 0);
const players = (rows: SessionRow[]) => new Set(rows.map((s) => s.player)).size;

export interface Totals {
  players: number;
  sessions: number;
  active: number;
  rejects: number;
  errors: number;
  steps: number;
}
export const totals = (rows: SessionRow[]): Totals => ({
  players: players(rows),
  sessions: rows.length,
  active: sum(rows, (s) => s.active),
  rejects: sum(rows, (s) => s.counts.reject ?? 0),
  errors: sum(rows, (s) => s.counts.error ?? 0),
  steps: sum(rows, (s) => s.counts.stage ?? 0),
});

/**
 * today: still running. cut: the report limit may have dropped sessions of this day.
 * before: older than the first session in the report, so an empty day proves nothing.
 */
export type DayState = "full" | "today" | "cut" | "before";
export interface TrendDay extends Totals {
  day: number;
  state: DayState;
  rows: SessionRow[];
  median: number | null;
}
/** An empty day without full coverage is unknown. It must never read as zero. */
export const isUnknown = (d: TrendDay) => !d.sessions && (d.state === "cut" || d.state === "before");

export interface Trend {
  range: Range;
  days: TrendDay[]; // oldest first
  rows: SessionRow[];
  now: Totals;
  /** The same length directly before, cut at the same time of day. Null without full coverage. */
  previous: Totals | null;
}

export function trend(report: SessionReport, range: Range): Trend {
  const { sessions, now, truncated } = report;
  const today = dayOf(now);
  const start = today - range + 1;
  const first = sessions.length ? Math.min(...sessions.map((s) => dayOf(s.started))) : today;
  // The server keeps the most recently updated sessions, so everything up to the oldest update can have holes.
  const edge = truncated && sessions.length ? dayOf(Math.min(...sessions.map((s) => s.updated))) : -Infinity;
  const days = Array.from({ length: range }, (_, i): TrendDay => {
    const day = start + i;
    const rows = sessions.filter((s) => dayOf(s.started) === day).sort((a, b) => b.started - a.started);
    const state = day <= edge ? "cut" : day === today ? "today" : day < first ? "before" : "full";
    return { day, state, rows, median: median(rows.map((s) => s.active)), ...totals(rows) };
  });
  const before = start - range;
  const covered = before >= first && before > edge && before > dayOf(report.since);
  const rows = days.flatMap((d) => d.rows);
  return {
    range,
    days,
    rows,
    now: totals(rows),
    previous: covered
      ? totals(sessions.filter((s) => dayOf(s.started) >= before && s.started <= now - range * DAY))
      : null,
  };
}

export interface Group extends Totals {
  key: string;
  first: number;
  /** People who still had a charter step to reach, and those who reached one. */
  open: number;
  progressed: number;
  stuck: number;
  failed: number;
  /** The session with the most rejections, if any session has enough of them. */
  worst: SessionRow | null;
}

const LAYOUTS = ["phone", "portrait", "landscape", "desktop"];
const isStuck = (s: SessionRow) => (s.counts.reject ?? 0) >= REPEATED;

/** Counts people, so one busy tester has one vote per group. Someone can appear in several groups. */
export function groups(rows: SessionRow[], by: GroupBy): Group[] {
  const found = new Map<string, SessionRow[]>();
  for (const s of rows) found.set(s[by], [...(found.get(s[by]) ?? []), s]);
  const rank = (key: string) => (LAYOUTS.includes(key) ? LAYOUTS.indexOf(key) : LAYOUTS.length);
  return [...found]
    .map(([key, part]): Group => {
      const stepped = (s: SessionRow) => (s.counts.stage ?? 0) > 0;
      return {
        key,
        ...totals(part),
        first: Math.min(...part.map((s) => s.started)),
        open: players(part.filter((s) => s.stage < 5 || stepped(s))),
        progressed: players(part.filter(stepped)),
        stuck: players(part.filter(isStuck)),
        failed: players(part.filter((s) => (s.counts.error ?? 0) > 0)),
        worst:
          part.filter(isStuck).sort((a, b) => b.counts.reject! - a.counts.reject! || b.started - a.started)[0] ?? null,
      };
    })
    .sort((a, b) => (by === "layout" ? rank(a.key) - rank(b.key) : b.first - a.first));
}

/** Rejections per ten active minutes. Null below ten minutes, where one tap would swing the rate. */
export const rejectRate = (t: Totals) => (t.active < 10 * MINUTE ? null : (t.rejects / t.active) * 10 * MINUTE);

/** The person with at least half of the active time, unless they are the only one. */
export function dominant(rows: SessionRow[]): number | null {
  const total = sum(rows, (s) => s.active);
  const each = new Map<string, number>();
  for (const s of rows) each.set(s.player, (each.get(s.player) ?? 0) + s.active);
  const share = total ? Math.max(...each.values()) / total : 0;
  return each.size > 1 && share >= 0.5 ? share : null;
}

/** The group where clearly more people get stuck. Needs two groups of useful size and a gap of 20 points. */
export function friction(all: Group[]): { worst: Group; best: Group } | null {
  const usable = all.filter((g) => g.players >= FEW).sort((a, b) => b.stuck / b.players - a.stuck / a.players);
  const worst = usable[0];
  const best = usable.at(-1);
  return worst && best && worst.stuck / worst.players - best.stuck / best.players >= 0.2 ? { worst, best } : null;
}

/** Axis ends whose half is a round number too. */
export function axisEnd(value: number, unit: "count" | "time"): number {
  const steps =
    unit === "count"
      ? [2, 4, 6, 8, 10, 20, 40, 60, 80, 100, 200, 400, 500]
      : [2, 10, 20, 30, 60, 120, 240, 480, 720, 1200, 2400].map((m) => m * MINUTE);
  const last = steps.at(-1)!;
  return steps.find((s) => s >= value) ?? Math.ceil(value / last) * last;
}
