import type { D1Database } from "@cloudflare/workers-types";
import type { Invitation, InvitationReport } from "../src/account/invitations.ts";

const DAY = 86_400_000;
export const guestLifetime = 30 * DAY;

// Reuse the same predicate when checking a cookie and when consuming it
// inside the registration transaction. A second tab cannot spend it twice.
const usable = "guest_hash = ? AND revoked IS NULL AND registered IS NULL AND redeemed > ?";
export async function permission(db: D1Database, guest: string | null, now: number) {
  const row = await db
    .prepare(
      `SELECT closed,
      (SELECT redeemed FROM invitations WHERE ${usable}) AS redeemed
    FROM admission WHERE slot = 1`,
    )
    .bind(guest, now - guestLifetime)
    .first<{ closed: number; redeemed: number | null }>();
  if (!row) throw Error("Missing admission policy");
  return { closed: !!row.closed, expires: row.redeemed === null ? 0 : row.redeemed + guestLifetime };
}

export async function invitationReport(db: D1Database): Promise<InvitationReport> {
  const now = Date.now();
  const { closed } = await permission(db, null, now);
  const rows = await db
    .prepare(
      `SELECT i.id, i.label, i.created, i.expires, i.redeemed, i.revoked,
    i.registered, u.name FROM invitations i LEFT JOIN users u ON u.id = i.user_id
    ORDER BY i.created DESC, i.rowid DESC`,
    )
    .all<Invitation>();
  return { closed, now, invitations: rows.results };
}

export async function issue(db: D1Database, label: string, days: number, hash: string) {
  const now = Date.now();
  return db
    .prepare(
      `INSERT INTO invitations(id,label,created,expires,code_hash)
    SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM invitations) < 1000 RETURNING id`,
    )
    .bind(crypto.randomUUID(), label, now, now + days * DAY, hash)
    .first();
}

export async function redeem(db: D1Database, codeHash: string, guestHash: string) {
  const now = Date.now();
  return db
    .prepare(
      `UPDATE invitations SET code_hash = NULL, guest_hash = ?, redeemed = ?
    WHERE code_hash = ? AND redeemed IS NULL AND revoked IS NULL AND expires > ? RETURNING id`,
    )
    .bind(guestHash, now, codeHash, now)
    .first();
}

export async function revoke(db: D1Database, id: string) {
  return db
    .prepare(
      `UPDATE invitations SET code_hash = NULL, guest_hash = NULL, revoked = ?
    WHERE id = ? AND registered IS NULL AND revoked IS NULL RETURNING id`,
    )
    .bind(Date.now(), id)
    .first();
}

export function pruneInvitations(db: D1Database, now: number) {
  return db
    .prepare(
      `DELETE FROM invitations WHERE
    COALESCE(registered, revoked, redeemed + ?, expires) < ?`,
    )
    .bind(guestLifetime, now - 90 * DAY);
}

export function createCaptain(db: D1Database, guest: string | null, id: string, name: string, now: number) {
  // The following credential and session inserts reference this user by FK.
  // If the grant was just revoked/used, D1 rolls back the complete batch.
  return [
    db
      .prepare(
        `INSERT INTO users (id,name,created_at)
      SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM admission WHERE slot=1 AND closed=0)
      OR EXISTS(SELECT 1 FROM invitations WHERE ${usable})`,
      )
      .bind(id, name, now, guest, now - guestLifetime),
    db
      .prepare(
        `UPDATE invitations SET guest_hash=NULL, registered=?, user_id=?
      WHERE ${usable}`,
      )
      .bind(now, id, guest, now - guestLifetime),
  ];
}
