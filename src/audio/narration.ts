import { NARRATION, type NarrationEvent } from "../i18n/narration.ts";

/**
 * Decides when the harbor master speaks. Pure and deterministic: no DOM, no timers, no randomness.
 *
 * The game offers the event codes it raised each frame and asks for a line whenever the narrator is idle.
 * The director keeps at most one pending line, lets the most important one win, drops lines that went stale,
 * keeps quiet between announcements and throttles each subject and the whole narration on wall-clock time,
 * so a faster game speed does not make the narrator chattier.
 */

export interface NarrationPick {
  event: NarrationEvent;
  index: number;
}

interface Rule {
  /** Events sharing a subject share one cooldown. */
  subject: string;
  /** Higher wins when two lines compete for the single pending slot. */
  priority: number;
  /** How long a line may wait before it is no longer worth saying. */
  ttlMs: number;
  /** Quiet time for the subject after it was spoken. */
  cooldownMs: number;
  /** Low-value lines double their cooldown each time they are spoken, up to this cap. */
  maxCooldownMs?: number;
  /** Spoken at most once per session. */
  once?: boolean;
  /** Pending alerts this event makes obsolete. */
  resolves?: readonly NarrationEvent[];
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** Lines at or above this priority need almost no breath and do not count toward the rate limit. */
export const CRITICAL_PRIORITY = 90;
/** Lines at or above this priority need only a short breath and are never held back by the rate limit. */
export const URGENT_PRIORITY = 70;
/** Lines below this priority are flavor: delayed by the calm opening and spaced out further. */
export const LOW_PRIORITY = 40;

/** Minimum time between the starts of two lines, by importance. */
export const GAP_CRITICAL_MS = 3 * SECOND;
export const GAP_URGENT_MS = 6 * SECOND;
export const GAP_NORMAL_MS = 15 * SECOND;
export const GAP_LOW_MS = 40 * SECOND;
/** The opening minutes of a session stay calm: only notable lines, spaced further apart. */
export const CALM_MS = 2 * MINUTE;
export const GAP_CALM_MS = 25 * SECOND;
/** At most this many ordinary lines in any rolling window; urgent lines count but are never held back. */
export const WINDOW_MS = 2 * MINUTE;
export const WINDOW_MAX = 4;

const once = (subject: string, priority: number, ttlMs: number): Rule => ({
  subject,
  priority,
  ttlMs,
  cooldownMs: 0,
  once: true,
});

const flavor = (subject: string, priority: number, cooldownMs: number, maxCooldownMs: number): Rule => ({
  subject,
  priority,
  ttlMs: 10 * SECOND,
  cooldownMs,
  maxCooldownMs,
});

export const NARRATION_RULES: Record<NarrationEvent, Rule> = {
  welcome: once("session", 96, 20 * SECOND),
  return: once("session", 96, 20 * SECOND),
  voyage: once("voyage", 94, 20 * SECOND),
  harbor_1: once("harbor_1", 91, 30 * SECOND),
  harbor_2: once("harbor_2", 92, 30 * SECOND),
  harbor_3: once("harbor_3", 93, 30 * SECOND),
  harbor_4: once("harbor_4", 94, 30 * SECOND),
  // The lighthouse is the final milestone: it outranks everything and waits longest for its moment.
  harbor_5: once("harbor_5", 100, 60 * SECOND),
  // Fires matter, but a warning that waited is worse than none.
  fire_started: { subject: "fire", priority: 80, ttlMs: 6 * SECOND, cooldownMs: 90 * SECOND },
  fire_extinguished: {
    subject: "fire_over",
    priority: 55,
    ttlMs: 10 * SECOND,
    cooldownMs: 90 * SECOND,
    resolves: ["fire_started"],
  },
  fire_rebuilding: {
    subject: "fire_over",
    priority: 50,
    ttlMs: 10 * SECOND,
    cooldownMs: 90 * SECOND,
    resolves: ["fire_started"],
  },
  illness_started: { subject: "illness", priority: 72, ttlMs: 10 * SECOND, cooldownMs: 3 * MINUTE },
  drought_started: { subject: "drought", priority: 72, ttlMs: 10 * SECOND, cooldownMs: 3 * MINUTE },
  drought_ended: {
    subject: "drought_over",
    priority: 52,
    ttlMs: 12 * SECOND,
    cooldownMs: 3 * MINUTE,
    resolves: ["drought_started"],
  },
  low_treasury: { subject: "treasury", priority: 65, ttlMs: 8 * SECOND, cooldownMs: 4 * MINUTE },
  fish_shortage: { subject: "fish", priority: 60, ttlMs: 8 * SECOND, cooldownMs: 4 * MINUTE },
  cloth_shortage: { subject: "cloth", priority: 60, ttlMs: 8 * SECOND, cooldownMs: 4 * MINUTE },
  unreachable: { subject: "unreachable", priority: 58, ttlMs: 8 * SECOND, cooldownMs: 3 * MINUTE, maxCooldownMs: 15 * MINUTE },
  discovery: { subject: "discovery", priority: 62, ttlMs: 12 * SECOND, cooldownMs: 1 * MINUTE },
  upgrade_settlers: { subject: "upgrade_settlers", priority: 48, ttlMs: 10 * SECOND, cooldownMs: 3 * MINUTE, maxCooldownMs: 20 * MINUTE },
  upgrade_citizens: { subject: "upgrade_citizens", priority: 50, ttlMs: 10 * SECOND, cooldownMs: 3 * MINUTE, maxCooldownMs: 20 * MINUTE },
  order: flavor("order", 36, 3 * MINUTE, 20 * MINUTE),
  new_year: flavor("new_year", 34, 4 * MINUTE, 16 * MINUTE),
  trader_arrived: flavor("trader", 41, 5 * MINUTE, 30 * MINUTE),
  festival: flavor("festival", 30, 6 * MINUTE, 30 * MINUTE),
  sunset: flavor("sunset", 20, 8 * MINUTE, 32 * MINUTE),
};

/** Codes the game raises that share a line with another event. */
const ALIASES: Readonly<Record<string, NarrationEvent>> = {
  fire_put_out_by_station: "fire_extinguished",
};

/** Resolves a raw game code to a narration event, or null for codes the narrator does not voice. */
export function narrationEventFor(code: string): NarrationEvent | null {
  if (Object.prototype.hasOwnProperty.call(NARRATION_RULES, code)) return code as NarrationEvent;
  return Object.hasOwn(ALIASES, code) ? ALIASES[code]! : null;
}

interface Pending {
  event: NarrationEvent;
  rule: Rule;
  offeredAt: number;
}

export class NarrationDirector {
  private pending: Pending | null = null;
  private sessionStart: number | null = null;
  private lastSpokenAt: number | null = null;
  private recent: number[] = [];
  private readonly subjectReadyAt = new Map<string, number>();
  private readonly subjectCount = new Map<string, number>();
  private readonly eventCount = new Map<NarrationEvent, number>();

  /** Offers the event codes raised since the last frame. Unknown codes are ignored. */
  offer(codes: readonly string[], nowMs: number): void {
    this.start(nowMs);
    this.expire(nowMs);
    for (const code of codes) {
      if ((code === "trader_departed" && this.pending?.event === "trader_arrived") ||
          (code === "illness_cured" && this.pending?.event === "illness_started")) {
        this.pending = null;
      }
      const event = narrationEventFor(code);
      if (!event) continue;
      const rule = NARRATION_RULES[event];
      if (this.pending && rule.resolves?.includes(this.pending.event)) this.pending = null;
      if (this.pending?.event === event) continue;
      if (!this.eligible(event, rule, nowMs)) continue;
      if (this.pending && !this.outranks(rule, this.pending.rule)) continue;
      this.pending = { event, rule, offeredAt: nowMs };
    }
  }

  /** Returns the line to speak now, or null to stay quiet. Call only when the narrator is idle. */
  take(nowMs: number): NarrationPick | null {
    this.start(nowMs);
    this.expire(nowMs);
    const pending = this.pending;
    if (!pending) return null;
    const { event, rule } = pending;
    if (!this.eligible(event, rule, nowMs)) {
      this.pending = null;
      return null;
    }
    if (!this.quietEnough(rule, nowMs)) return null;

    this.pending = null;
    this.lastSpokenAt = nowMs;
    if (rule.priority < CRITICAL_PRIORITY) this.recent.push(nowMs);

    const spoken = this.eventCount.get(event) ?? 0;
    this.eventCount.set(event, spoken + 1);
    const subjectSpoken = (this.subjectCount.get(rule.subject) ?? 0) + 1;
    this.subjectCount.set(rule.subject, subjectSpoken);
    this.subjectReadyAt.set(rule.subject, nowMs + cooldownFor(rule, subjectSpoken));

    const variants = NARRATION[event].length;
    return { event, index: variants > 0 ? spoken % variants : 0 };
  }

  discardPending(): void {
    this.pending = null;
  }

  /** Forgets everything, as at the start of a fresh session. */
  reset(): void {
    this.pending = null;
    this.sessionStart = null;
    this.lastSpokenAt = null;
    this.recent = [];
    this.subjectReadyAt.clear();
    this.subjectCount.clear();
    this.eventCount.clear();
  }

  private start(nowMs: number): void {
    if (this.sessionStart === null) this.sessionStart = nowMs;
  }

  private expire(nowMs: number): void {
    if (this.pending && nowMs - this.pending.offeredAt > this.pending.rule.ttlMs) this.pending = null;
    while (this.recent.length > 0 && nowMs - this.recent[0]! >= WINDOW_MS) this.recent.shift();
  }

  private calm(nowMs: number): boolean {
    return this.sessionStart !== null && nowMs - this.sessionStart < CALM_MS;
  }

  /** Whether the event may be voiced at all right now, regardless of the quiet between lines. */
  private eligible(event: NarrationEvent, rule: Rule, nowMs: number): boolean {
    if (rule.once && (this.eventCount.get(event) ?? 0) > 0) return false;
    if (nowMs < (this.subjectReadyAt.get(rule.subject) ?? -Infinity)) return false;
    if (rule.priority < LOW_PRIORITY && this.calm(nowMs)) return false;
    return true;
  }

  private outranks(next: Rule, current: Rule): boolean {
    // A newer line about the same subject replaces the older one; otherwise only a more important one does.
    return next.priority > current.priority || next.subject === current.subject;
  }

  private quietEnough(rule: Rule, nowMs: number): boolean {
    if (rule.priority < URGENT_PRIORITY && this.recent.length >= WINDOW_MAX) return false;
    if (this.lastSpokenAt === null) return true;
    return nowMs - this.lastSpokenAt >= this.gapFor(rule, nowMs);
  }

  private gapFor(rule: Rule, nowMs: number): number {
    if (rule.priority >= CRITICAL_PRIORITY) return GAP_CRITICAL_MS;
    if (rule.priority >= URGENT_PRIORITY) return GAP_URGENT_MS;
    if (rule.priority < LOW_PRIORITY) return GAP_LOW_MS;
    return this.calm(nowMs) ? GAP_CALM_MS : GAP_NORMAL_MS;
  }
}

function cooldownFor(rule: Rule, timesSpoken: number): number {
  if (rule.maxCooldownMs === undefined) return rule.cooldownMs;
  return Math.min(rule.maxCooldownMs, rule.cooldownMs * 2 ** (timesSpoken - 1));
}
