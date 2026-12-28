/** What a new visit may tell from the time stored with the local save. Nothing here leaves the browser as a time. */
import { countable } from "./metrics.ts";
import type { PlayEventName } from "./site-events.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

/** Time since the island was last played. Null without a stored time or when a clock must have been wrong. */
function away(lastPlayed: number, now: number): number | null {
  const gap = now - lastPlayed;
  return lastPlayed > 0 && gap >= 0 && gap <= 365 * DAY ? gap : null;
}

/** A week away is also a day away, so both totals share the same meaning of "at least". */
export function returnEvents(lastPlayed: number, now: number): PlayEventName[] {
  const gap = away(lastPlayed, now) ?? 0;
  return gap >= WEEK ? ["return-day", "return-week"] : gap >= DAY ? ["return-day"] : [];
}

/** `due` after a game of ten active minutes, `asked` when the question last appeared. Never sent. */
interface Memory {
  due?: boolean;
  asked?: number;
}
export const questionKey = "hafenkrone.question.v1";
/** A reload, a language change or an update soon after playing is not a new visit. */
const NEW_VISIT = HOUR;
/** An update can reload the start screen while the question is open. */
const SAME_ASKING = 5 * 60_000;

function read(): Memory {
  try {
    const value = JSON.parse(localStorage.getItem(questionKey) ?? "null");
    return { due: value?.due === true, asked: typeof value?.asked === "number" ? value.asked : undefined };
  } catch {
    return {};
  }
}
/** Returns false when the browser cannot remember, because then the question could come back every time. */
function write({ due, asked }: Memory): boolean {
  try {
    const text = JSON.stringify({ ...(due ? { due } : {}), ...(asked === undefined ? {} : { asked }) });
    if (text === "{}") localStorage.removeItem(questionKey);
    else localStorage.setItem(questionKey, text);
    return true;
  } catch {
    return false;
  }
}

/** The current game reached ten active minutes, so the next visit may ask why it ended. */
export function noteLongGame() {
  if (countable()) write({ ...read(), due: true });
}

/** Whether the start screen may ask now. `again` continues the same asking after a reload. */
export function askNow(lastPlayed: number, now: number): "first" | "again" | null {
  if (!countable() || !navigator.onLine) return null;
  const { due, asked } = read();
  if (!due || (away(lastPlayed, now) ?? 0) < NEW_VISIT) return null;
  const since = asked === undefined ? Infinity : now - asked;
  if (since >= 0 && since <= SAME_ASKING) return "again";
  if (since >= WEEK) return write({ due, asked: now }) ? "first" : null;
  // Too soon for another question. A time in the future came from a wrong clock and starts over.
  write({ asked: since < 0 ? now : asked });
  return null;
}

/** The player deleted their account and its local data. */
export function forgetQuestion() {
  write({});
}

/** Answered, dismissed or left behind by starting to play. False if another tab has settled it already. */
export function settleQuestion(): boolean {
  const { due, asked } = read();
  return write({ asked }) && due === true;
}
