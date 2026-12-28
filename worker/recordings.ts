import type { D1Database } from "@cloudflare/workers-types";
import type { Packet, PlayerSessions, SessionDetail, SessionReport, SessionRow } from "../src/recording/types.ts";
import { MAX_ARCHIVE_BYTES, ARCHIVE_VERSION } from "../src/account/rules.ts";
import { gameData } from "../src/recording/world.ts";
import { summarize } from "./progress.ts";

const DAY = 86400000;
export const keepSessions = 28 * DAY;
export const keepWorld = 7 * DAY;
// At one upload every 15 seconds, preserve the first 90 minutes and
// the most recent 30. Empty heartbeats consume no timeline space.
const opening = 360;
const recent = 120;

export function pruneRecordings(db: D1Database, now: number) {
  return [
    db.prepare("DELETE FROM play_worlds WHERE updated<?").bind(now - keepWorld),
    db.prepare("DELETE FROM play_sessions WHERE updated<?").bind(now - keepSessions),
    db.prepare("DELETE FROM recorders WHERE touched<?").bind(now - keepSessions),
  ];
}

export async function registerRecorder(db: D1Database, key: string, user: string | null, worlds: boolean) {
  // A retry can only acknowledge the same grant, never change the active scope.
  const row = await db
    .prepare(
      `INSERT INTO recorders(digest,alias,user_id,worlds,touched)
    SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM recorders)<1000
    ON CONFLICT(digest) DO UPDATE SET touched=excluded.touched
      WHERE recorders.user_id IS excluded.user_id AND recorders.worlds=excluded.worlds
    RETURNING alias`,
    )
    .bind(key, crypto.randomUUID(), user, Number(worlds), Date.now())
    .first();
  return !!row;
}

export async function storePacket(db: D1Database, key: string, user: string | null, packet: Packet) {
  const { stats, seq, events } = packet;
  const now = Date.now();
  // Check consent, account, sequence and owner in the transaction. Retrying
  // a lost response must not duplicate events or inflate time and counters.
  const [result] = await db.batch([
    db
      .prepare(
        `INSERT INTO play_sessions(id,owner,started,updated,seq,stats)
      SELECT ?,digest,?,?,?,? FROM recorders WHERE digest=? AND user_id IS ? AND touched>=?
      ON CONFLICT(id) DO UPDATE SET updated=excluded.updated, seq=excluded.seq, stats=excluded.stats
      WHERE play_sessions.owner=excluded.owner AND play_sessions.seq < excluded.seq
      RETURNING id`,
      )
      .bind(stats.id, now - stats.elapsed, now, seq, JSON.stringify(stats), key, user, now - keepSessions),
    db
      .prepare(
        `INSERT OR IGNORE INTO play_packets(session,seq,size,events)
      SELECT id,seq,?,? FROM play_sessions WHERE id=? AND owner=? AND seq=? AND ?>0 AND EXISTS (SELECT 1 FROM recorders WHERE digest=? AND user_id IS ? AND touched>=?)`,
      )
      .bind(events.length, JSON.stringify(events), stats.id, key, seq, events.length, key, user, now - keepSessions),
    db
      .prepare("UPDATE recorders SET touched=? WHERE digest=? AND user_id IS ? AND touched>=?")
      .bind(now, key, user, now - keepSessions),
    // Keep an empty marker at the cut. Gaps in sequence numbers alone
    // cannot distinguish dropped history from empty heartbeats.
    ...(events.length && seq > opening + recent ? [
      db.prepare(`UPDATE play_packets SET size=0, events='[]'
        WHERE session=?1 AND seq=(SELECT seq FROM play_packets WHERE session=?1 ORDER BY seq LIMIT 1 OFFSET ?2)
        AND size>0 AND seq < (SELECT seq FROM play_packets WHERE session=?1 ORDER BY seq DESC LIMIT 1 OFFSET ?3)
        AND EXISTS(SELECT 1 FROM play_sessions WHERE id=?1 AND owner=?4)`)
        .bind(stats.id, opening, recent - 1, key),
      db.prepare(`DELETE FROM play_packets WHERE session=?1
        AND seq > (SELECT seq FROM play_packets WHERE session=?1 ORDER BY seq LIMIT 1 OFFSET ?2)
        AND seq < (SELECT seq FROM play_packets WHERE session=?1 ORDER BY seq DESC LIMIT 1 OFFSET ?3)
        AND EXISTS(SELECT 1 FROM play_sessions WHERE id=?1 AND owner=?4)`)
        .bind(stats.id, opening, recent - 1, key),
    ] : []),
    db
      .prepare(
        `DELETE FROM play_sessions WHERE owner=? AND id IN
      (SELECT id FROM play_sessions WHERE owner=? ORDER BY updated DESC,rowid DESC LIMIT -1 OFFSET 120)`,
      )
      .bind(key, key),
  ]);
  if (result!.results.length) return true;
  return !!(await db
    .prepare(
      `SELECT 1 FROM play_sessions s JOIN recorders r ON r.digest=s.owner
    WHERE s.owner=? AND s.id=? AND s.seq>=? AND r.user_id IS ? AND r.touched>=?`,
    )
    .bind(key, stats.id, seq, user, now - keepSessions)
    .first());
}

export function validWorld(raw: unknown): raw is string {
  if (typeof raw !== "string" || new TextEncoder().encode(raw).length > MAX_ARCHIVE_BYTES) return false;
  try {
    const data = JSON.parse(raw);
    return (
      data?.version === ARCHIVE_VERSION &&
      data.towns?.length === 1 &&
      Array.isArray(data.towns[0].notices) &&
      data.towns[0].notices.length === 0 &&
      gameData(data) &&
      !!summarize(data)
    );
  } catch {
    return false;
  }
}

export async function storeWorld(
  db: D1Database,
  key: string,
  user: string | null,
  id: string,
  seq: number,
  archive: string,
) {
  const now = Date.now();
  return !!(await db
    .prepare(
      `INSERT INTO play_worlds(owner,session,updated,archive)
    SELECT digest,s.id,?,? FROM recorders r JOIN play_sessions s ON r.digest=s.owner
    WHERE r.digest=? AND r.user_id IS ? AND r.worlds=1 AND s.id=? AND s.seq=? AND s.updated>=?
    ON CONFLICT(owner) DO UPDATE SET session=excluded.session,updated=excluded.updated,archive=excluded.archive
    RETURNING session`,
    )
    .bind(now, archive, key, user, id, seq, now - keepSessions)
    .first());
}

const select = `SELECT r.alias AS player,u.name,EXISTS(SELECT 1 FROM harbor_admin WHERE user_id=r.user_id) AS owner,s.started,s.updated,s.stats,w.updated AS snapshot,
  (SELECT COALESCE(SUM(size),0) FROM play_packets WHERE session=s.id) AS recorded
  FROM play_sessions s JOIN recorders r ON r.digest=s.owner LEFT JOIN users u ON u.id=r.user_id
  LEFT JOIN play_worlds w ON w.owner=r.digest AND w.session=s.id AND w.updated>=? AND r.worlds=1
  WHERE s.updated>=?`;

function expand(row: Omit<SessionRow, keyof Packet["stats"] | "owner"> & { stats: string; owner: number }): SessionRow {
  const { stats, owner, ...meta } = row;
  return { ...JSON.parse(stats), ...meta, ...(owner ? { owner: true } : {}) };
}
type Row = Parameters<typeof expand>[0];
export async function sessions(db: D1Database): Promise<SessionReport> {
  const now = Date.now(),
    since = now - keepSessions;
  const rows = await db
    .prepare(select + " ORDER BY s.updated DESC,s.rowid DESC LIMIT 501")
    .bind(now - keepWorld, since)
    .all<Row>();
  return {
    version: 1,
    sessions: rows.results.slice(0, 500).map(expand),
    now,
    since,
    truncated: rows.results.length > 500,
  };
}

export async function detail(db: D1Database, id: string): Promise<SessionDetail | null> {
  const now = Date.now();
  const [rows, packets] = await db.batch([
    db.prepare(select + " AND s.id=?").bind(now - keepWorld, now - keepSessions, id),
    db.prepare("SELECT events FROM play_packets WHERE session=? ORDER BY seq").bind(id),
  ]);
  const row = rows!.results[0] as Row | undefined;
  if (!row) return null;
  return assemble(row, packets!.results as { events: string }[]);
}

function assemble(row: Row, packets: { events: string }[]): SessionDetail {
  const events: SessionDetail["events"] = [];
  let breakAt: number | undefined;
  for (const packet of packets) {
    const batch = JSON.parse(packet.events);
    if (batch.length) events.push(...batch);
    else breakAt = events.length;
  }
  return {
    version: 1,
    session: expand(row),
    events,
    breakAt,
  };
}

/** The newest sessions of one volunteer with their timelines, to describe how that person plays. */
const PLAYER_SESSIONS = 12;
export async function player(db: D1Database, alias: string): Promise<PlayerSessions> {
  const now = Date.now();
  const recent = select + " AND r.alias=? ORDER BY s.updated DESC,s.rowid DESC LIMIT " + PLAYER_SESSIONS;
  const values = [now - keepWorld, now - keepSessions, alias];
  const [rows, packets] = await db.batch([
    db.prepare(recent).bind(...values),
    db
      .prepare(
        `SELECT session,events FROM play_packets WHERE session IN
        (SELECT s.id FROM play_sessions s JOIN recorders r ON r.digest=s.owner WHERE s.updated>=? AND r.alias=?
          ORDER BY s.updated DESC,s.rowid DESC LIMIT ${PLAYER_SESSIONS}) ORDER BY session,seq`,
      )
      .bind(now - keepSessions, alias),
  ]);
  const timelines = new Map<string, { events: string }[]>();
  for (const packet of packets!.results as { session: string; events: string }[])
    if (timelines.has(packet.session)) timelines.get(packet.session)!.push(packet);
    else timelines.set(packet.session, [packet]);
  return {
    version: 1,
    sessions: (rows!.results as Row[]).map((row) => assemble(row, timelines.get(JSON.parse(row.stats).id) ?? [])),
  };
}

export async function world(db: D1Database, id: string) {
  return db
    .prepare(
      `SELECT archive FROM play_worlds w JOIN recorders r ON r.digest=w.owner
    WHERE w.session=? AND w.updated>=? AND r.worlds=1`,
    )
    .bind(id, Date.now() - keepWorld)
    .first<{ archive: string }>();
}
