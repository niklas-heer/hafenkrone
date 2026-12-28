import type { D1Database } from "@cloudflare/workers-types";
import type { AdminReport, PlayDay, SharingSettings } from "../src/account/insights.ts";
import { summarize } from "./progress.ts";
import { keepSessions } from "./recordings.ts";

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const cutoff = (now: number) => day(now - 27 * 86400000);

export async function settings(db: D1Database, user: string): Promise<SharingSettings> {
  const row = await db
    .prepare("SELECT sharing, feedback FROM playtest WHERE user_id = ?")
    .bind(user)
    .first<{ sharing: number; feedback: string | null }>();
  return { sharing: row?.sharing === 1, feedback: row?.feedback ?? "" };
}

// Changing one preference never restores a message or consent from a stale tab.
export async function share(db: D1Database, user: string, enabled: boolean) {
  const set = db
    .prepare(
      `INSERT INTO playtest (user_id,sharing) VALUES (?,?)
    ON CONFLICT(user_id) DO UPDATE SET sharing=excluded.sharing`,
    )
    .bind(user, Number(enabled));
  if (!enabled) {
    await db.batch([set, db.prepare("DELETE FROM play_days WHERE user_id=?").bind(user)]);
    return;
  }
  await set.run();
  // Once consent is saved, a failed initial sample should not imply the setting failed.
  try {
    const current = await db
      .prepare("SELECT archive, revision, updated_at FROM archives WHERE user_id=?")
      .bind(user)
      .first<{ archive: string; revision: number; updated_at: number }>();
    if (current) await recordDay(db, user, JSON.parse(current.archive), current.revision, current.updated_at, 0);
  } catch {
    console.warn("Initial playtest summary unavailable");
  }
}

export async function feedback(db: D1Database, user: string, message: string) {
  await db
    .prepare(
      `INSERT INTO playtest (user_id,feedback,feedback_at) VALUES (?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET feedback=excluded.feedback,feedback_at=excluded.feedback_at`,
    )
    .bind(user, message || null, message ? Date.now() : null)
    .run();
}

export async function recordDay(
  db: D1Database,
  user: string,
  data: unknown,
  revision: number,
  when: number,
  count = 1,
) {
  if (day(when) < cutoff(Date.now())) return;
  const sample = summarize(data);
  if (!sample) return;
  // Check consent and the saved revision in the write itself. Revoking sharing
  // or saving from another tab can race a background task.
  await db
    .prepare(
      `INSERT INTO play_days (user_id,day,saves,sample)
    SELECT p.user_id,?,?,? FROM playtest p JOIN archives a ON a.user_id=p.user_id
    WHERE p.user_id=? AND p.sharing=1 AND a.revision=?
    ON CONFLICT(user_id,day) DO UPDATE SET saves=play_days.saves+excluded.saves, sample=excluded.sample`,
    )
    .bind(day(when), count, JSON.stringify(sample), user, revision)
    .run();
}

type Row = {
  id: string;
  owner: number;
  name: string;
  createdAt: number;
  savedAt: number | null;
  recording: "joined" | "received" | null;
  sharing: number | null;
  feedback: string | null;
  at: number | null;
};
export async function report(db: D1Database, offset: number): Promise<AdminReport> {
  const now = Date.now();
  const since = cutoff(now);
  // One status per account, even if several browsers volunteered. Ignore
  // expired grants and sessions between daily cleanup runs.
  const recordingSince = now - keepSessions;
  const [size, people, samples] = await db.batch([
    db.prepare("SELECT COUNT(*) AS total FROM users"),
    db
      .prepare(
        `SELECT u.id,u.name,EXISTS(SELECT 1 FROM harbor_admin WHERE user_id=u.id) AS owner,u.created_at AS createdAt,a.updated_at AS savedAt,p.sharing,
      (SELECT CASE WHEN COUNT(s.id)>0 THEN 'received' WHEN COUNT(r.digest)>0 THEN 'joined' END
        FROM recorders r LEFT JOIN play_sessions s ON s.owner=r.digest AND s.updated>=?
        WHERE r.user_id=u.id AND r.touched>=?) AS recording,
      p.feedback,p.feedback_at AS at FROM users u LEFT JOIN archives a ON u.id=a.user_id
      LEFT JOIN playtest p ON p.user_id=u.id ORDER BY u.created_at DESC,u.id DESC LIMIT 25 OFFSET ?`,
      )
      .bind(recordingSince, recordingSince, offset),
    db
      .prepare(
        `SELECT d.user_id,d.day,d.saves,d.sample FROM play_days d
      JOIN playtest p ON p.user_id=d.user_id AND p.sharing=1 WHERE d.day>=?
      AND d.user_id IN (SELECT id FROM users ORDER BY created_at DESC,id DESC LIMIT 25 OFFSET ?)
      ORDER BY d.day DESC`,
      )
      .bind(since, offset),
  ]);
  const histories = new Map<string, PlayDay[]>();
  for (const item of samples!.results as { user_id: string; day: string; saves: number; sample: string }[]) {
    const history = histories.get(item.user_id) ?? [];
    try {
      const sample = JSON.parse(item.sample);
      if (!sample || !Array.isArray(sample.shortages) || !Number.isSafeInteger(sample.seed)) continue;
      history.push({ day: item.day, saves: item.saves, sample });
    } catch {
      continue;
    }
    histories.set(item.user_id, history);
  }
  return {
    offset,
    total: Number((size!.results[0] as { total: number }).total),
    accounts: (people!.results as Row[]).map((r) => ({
      owner: r.owner === 1,
      name: r.name,
      createdAt: r.createdAt,
      savedAt: r.savedAt,
      recording: r.recording ?? "off",
      sharing: r.sharing === 1,
      history: r.sharing === 1 ? (histories.get(r.id) ?? []) : [],
      feedback: r.feedback && r.at ? { text: r.feedback, at: r.at } : null,
    })),
  };
}
