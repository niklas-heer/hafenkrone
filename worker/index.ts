import * as invites from "./invitations.ts";
import type { Admission } from "../src/account/invitations.ts";
import * as recordings from "./recordings.ts";
import { countReport } from "./metrics.ts";
import { parsePacket } from "./packet.ts";
import { cutoff, settings, share, feedback, report, recordDay } from "./reports.ts";
import { examples } from "../src/account/insights.ts";
import { isArchiveVersion, MAX_ARCHIVE_BYTES, parseName } from "../src/account/rules.ts";
// Hafenkrone accounts API: passkey-only sign-in and one private, versioned save archive per account.
// Serves /api/* and checks access to the game entry module. State lives in D1 (see migrations/0001_accounts.sql); no email or password.
import type { D1Database, D1PreparedStatement } from "@cloudflare/workers-types";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";

export interface Env {
  DB: D1Database;
  ASSETS?: { fetch(request: Request): Promise<Response> };
  samples?: Record<string, string>;
  /** Exact app origin, e.g. https://hafenkrone.example. Plain http is accepted only for localhost. */
  APP_ORIGIN: string;
}

interface Ctx {
  waitUntil(promise: Promise<unknown>): void;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const SESSION_TTL = 30 * DAY;
const SESSION_REFRESH_AFTER = 15 * DAY; // sliding renewal once half the lifetime has passed
const CHALLENGE_TTL = 5 * MINUTE;
const WEBAUTHN_TIMEOUT = 3 * MINUTE;
/** JSON string escaping can at most double a JSON document's size; leave room for the envelope. */
const MAX_ARCHIVE_BODY = MAX_ARCHIVE_BYTES * 2 + 1024;
const MAX_SMALL_BODY = 64 * 1024;
const RATE_WINDOW = 10 * MINUTE;
const RP_NAME = "Hafenkrone";

type Config = { origin: string; rpID: string; secure: boolean };
type Session = { createdAt: number; admin: number; sharing: number | null; userId: string; name: string; tokenHash: string; expiresAt: number };

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly cookies: string[] = [],
    readonly headers: Record<string, string> = {},
  ) {
    super(code);
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    try {
      return await handle(request, env, ctx);
    } catch (error) {
      if (error instanceof HttpError) {
        return json(error.status, { error: error.code }, error.cookies, error.headers);
      }
      console.error("api error", error instanceof Error ? error.message : String(error));
      return json(500, { error: "server_error" });
    }
  },
};

type Handler = (request: Request, env: Env, cfg: Config, ctx: Ctx) => Promise<Response>;

const routes: Record<string, Partial<Record<string, Handler>>> = {
  "/api/access": { GET: access },
  "/api/invitation": { POST: enter },
  "/api/admin/invitations": { GET: manageInvitations, POST: manageInvitations },
  "/api/recording": { POST: recording },
  "/api/recording/world": { POST: recordWorld },
  "/api/admin/sessions": { GET: sessionReport },
  "/api/admin/world": { GET: sharedWorld },
  "/api/admin/counts": { GET: dailyCounts },
  "/api/admin/player": { GET: playerSessions },
  "/api/playtest": { GET: playtest, PUT: playtest },
  "/api/admin": { GET: dashboard },
  "/api/admin/example": { GET: example },
  "/api/session": { GET: getSession },
  "/api/register/options": { POST: registerOptions },
  "/api/register/verify": { POST: registerVerify },
  "/api/login/options": { POST: loginOptions },
  "/api/login/verify": { POST: loginVerify },
  "/api/logout": { POST: logout },
  "/api/delete": { POST: deleteAccount },
  "/api/archive": { GET: getArchive, PUT: putArchive },
};

async function handle(request: Request, env: Env, ctx: Ctx): Promise<Response> {
  const cfg = config(env);
  const path = new URL(request.url).pathname;
  if (path.startsWith("/play/") && env.ASSETS) {
    checkOrigin(request, cfg);
    if (!(await admission(request, env, cfg)).allowed)
      throw new HttpError(403, "invitation_required", [], { "X-Hafenkrone-Access": "required" });
    const asset = await env.ASSETS.fetch(request);
    const headers = new Headers(asset.headers);
    headers.set("Cache-Control", "no-store");
    return new Response(asset.body, {status: asset.status, headers});
  }
  const route = routes[path];
  if (!route) throw new HttpError(404, "not_found");
  const handler = route[request.method];
  if (!handler) throw new HttpError(405, "method_not_allowed", [], { Allow: Object.keys(route).join(", ") });
  checkOrigin(request, cfg);
  return handler(request, env, cfg, ctx);
}

// --- Configuration and request hygiene ---

function config(env: Env): Config {
  let url: URL;
  try {
    url = new URL(env.APP_ORIGIN);
  } catch {
    throw new HttpError(500, "misconfigured");
  }
  const secure = url.protocol === "https:";
  const local = url.protocol === "http:" && url.hostname === "localhost";
  if ((!secure && !local) || url.origin !== env.APP_ORIGIN.replace(/\/$/, "").toLowerCase()) {
    throw new HttpError(500, "misconfigured");
  }
  return { origin: url.origin, rpID: url.hostname, secure };
}

function checkOrigin(request: Request, cfg: Config): void {
  const origin = request.headers.get("Origin");
  const site = request.headers.get("Sec-Fetch-Site");
  const safe = request.method === "GET" || request.method === "HEAD";
  const crossSite = site !== null && site !== "same-origin" && site !== "none";
  if (crossSite || (safe ? origin !== null && origin !== cfg.origin : origin !== cfg.origin)) {
    throw new HttpError(403, "forbidden_origin");
  }
}

async function readJson(request: Request, maxBytes: number): Promise<unknown> {
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("Content-Type") ?? "")) {
    throw new HttpError(415, "unsupported_media_type");
  }
  if (Number(request.headers.get("Content-Length") ?? 0) > maxBytes) throw new HttpError(413, "payload_too_large");
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "bad_request");
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new HttpError(413, "payload_too_large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new HttpError(400, "bad_request");
  }
}

function json(status: number, body: unknown, cookies: string[] = [], extra: Record<string, string> = {}): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...extra,
  });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(JSON.stringify(body), { status, headers });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// --- Cookies, tokens and abuse controls ---

const sessionCookieName = (cfg: Config) => (cfg.secure ? "__Host-hk_session" : "hk_session");
const challengeCookieName = (cfg: Config) => (cfg.secure ? "__Host-hk_challenge" : "hk_challenge");

function setCookie(cfg: Config, name: string, value: string, maxAgeMs: number): string {
  const secure = cfg.secure ? "; Secure" : "";
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(maxAgeMs / 1000)}${secure}`;
}

function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name) {
      const value = part.slice(eq + 1).trim();
      return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
    }
  }
  return null;
}

function randomToken(): string {
  return isoBase64URL.fromBuffer(crypto.getRandomValues(new Uint8Array(32)));
}

async function sha256Hex(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function rateLimit(env: Env, scope: string, id: string, limit: number): Promise<void> {
  const now = Date.now();
  const windowStart = now - (now % RATE_WINDOW);
  const key = await sha256Hex(`${scope}:${id}`);
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start = excluded.window_start THEN rate_limits.count + 1 ELSE 1 END,
       window_start = excluded.window_start
     RETURNING count`,
  )
    .bind(key, windowStart)
    .first<{ count: number }>();
  if (row && row.count > limit) {
    const retry = Math.ceil((windowStart + RATE_WINDOW - now) / 1000);
    throw new HttpError(429, "rate_limited", [], { "Retry-After": String(retry) });
  }
}

const clientIp = (request: Request) => request.headers.get("CF-Connecting-IP") ?? "unknown";

export function cleanup(env: Env): Promise<unknown> {
  const now = Date.now();
  return env.DB.batch([
    invites.pruneInvitations(env.DB, now),
    ...recordings.pruneRecordings(env.DB, now),
    env.DB.prepare("DELETE FROM play_days WHERE day < ?").bind(cutoff(now)),
    env.DB.prepare("DELETE FROM playtest WHERE sharing=0 AND feedback IS NULL"),
    env.DB.prepare("DELETE FROM challenges WHERE expires_at <= ?").bind(now),
    env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
    env.DB.prepare("DELETE FROM rate_limits WHERE window_start < ?").bind(now - 2 * RATE_WINDOW),
  ]).catch((error: unknown) => console.error("cleanup failed", error instanceof Error ? error.message : ""));
}

// --- Sessions ---

async function currentSession(request: Request, env: Env, cfg: Config): Promise<Session | null> {
  const token = readCookie(request, sessionCookieName(cfg));
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT s.user_id AS userId, s.created_at AS createdAt, s.expires_at AS expiresAt, u.name AS name,
       EXISTS(SELECT 1 FROM harbor_admin WHERE user_id = u.id) AS admin, p.sharing
     FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN playtest p ON p.user_id = u.id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
  )
    .bind(tokenHash, Date.now())
    .first<Omit<Session, "tokenHash">>();
  return row ? { ...row, tokenHash } : null;
}

async function requireSession(request: Request, env: Env, cfg: Config): Promise<Session> {
  const session = await currentSession(request, env, cfg);
  if (!session) throw new HttpError(401, "unauthorized", [setCookie(cfg, sessionCookieName(cfg), "", 0)]);
  // Another tab may have signed in to a different account since this game loaded.
  const expected = request.headers.get("X-Hafenkrone-User");
  if (expected !== null && expected !== session.userId) throw new HttpError(401, "account_changed");
  return session;
}

/** Statements and cookie that start a new session, replacing any session this browser already holds. */
async function startSession(request: Request, env: Env, cfg: Config, userId: string, now: number) {
  const token = randomToken();
  const statements: D1PreparedStatement[] = [
    env.DB.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").bind(
      await sha256Hex(token),
      userId,
      now,
      now + SESSION_TTL,
    ),
  ];
  const previous = readCookie(request, sessionCookieName(cfg));
  if (previous) {
    statements.push(env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256Hex(previous)));
  }
  return { statements, cookie: setCookie(cfg, sessionCookieName(cfg), token, SESSION_TTL) };
}

async function getSession(request: Request, env: Env, cfg: Config): Promise<Response> {
  const session = await currentSession(request, env, cfg);
  if (!session) {
    const stale = readCookie(request, sessionCookieName(cfg)) !== null;
    return json(200, { user: null }, stale ? [setCookie(cfg, sessionCookieName(cfg), "", 0)] : []);
  }
  const cookies: string[] = [];
  const now = Date.now();
  if (session.expiresAt - now < SESSION_TTL - SESSION_REFRESH_AFTER) {
    await env.DB.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?")
      .bind(now + SESSION_TTL, session.tokenHash)
      .run();
    const token = readCookie(request, sessionCookieName(cfg));
    if (token) cookies.push(setCookie(cfg, sessionCookieName(cfg), token, SESSION_TTL));
  }
  return json(200, { user: { id: session.userId, name: session.name, ...(session.admin ? { admin: true } : {}) } }, cookies);
}

async function logout(request: Request, env: Env, cfg: Config): Promise<Response> {
  if (request.headers.has("X-Hafenkrone-User")) await requireSession(request, env, cfg);
  const token = readCookie(request, sessionCookieName(cfg));
  if (token)
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?")
      .bind(await sha256Hex(token))
      .run();
  return json(200, { ok: true }, [setCookie(cfg, sessionCookieName(cfg), "", 0)]);
}

async function deleteAccount(request: Request, env: Env, cfg: Config): Promise<Response> {
  const { userId } = await requireSession(request, env, cfg);
  await env.DB.batch(
    ["recorders", "play_days", "playtest", "harbor_admin", "archives", "credentials", "sessions", "challenges"]
      .map((table) => env.DB.prepare(`DELETE FROM ${table} WHERE user_id = ?`).bind(userId))
      .concat(env.DB.prepare("DELETE FROM users WHERE id = ?").bind(userId)),
  );
  return json(200, { ok: true }, [setCookie(cfg, sessionCookieName(cfg), "", 0)]);
}

// --- WebAuthn challenges ---

type ChallengeKind = "register" | "login";
type ChallengeRow = {
  kind: ChallengeKind;
  challenge: string;
  userId: string | null;
  name: string | null;
  expiresAt: number;
};

async function storeChallenge(
  env: Env,
  cfg: Config,
  kind: ChallengeKind,
  challenge: string,
  userId: string | null = null,
  name: string | null = null,
): Promise<string> {
  const token = randomToken();
  await env.DB.prepare(
    "INSERT INTO challenges (token_hash, kind, challenge, user_id, name, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(await sha256Hex(token), kind, challenge, userId, name, Date.now() + CHALLENGE_TTL)
    .run();
  return setCookie(cfg, challengeCookieName(cfg), token, CHALLENGE_TTL);
}

/** Deletes and returns this browser's pending challenge, so each challenge verifies at most once. */
async function consumeChallenge(request: Request, env: Env, cfg: Config, kind: ChallengeKind, clear: string) {
  const token = readCookie(request, challengeCookieName(cfg));
  const row = token
    ? await env.DB.prepare(
        `DELETE FROM challenges WHERE token_hash = ?
         RETURNING kind, challenge, user_id AS userId, name, expires_at AS expiresAt`,
      )
        .bind(await sha256Hex(token))
        .first<ChallengeRow>()
    : null;
  if (!row || row.kind !== kind || row.expiresAt <= Date.now()) {
    throw new HttpError(400, "challenge_expired", [clear]);
  }
  return row;
}

const guestCookie = (cfg: Config) => cfg.secure ? "__Host-hk_guest" : "hk_guest";

async function guestKey(request: Request, cfg: Config) {
  const token = readCookie(request, guestCookie(cfg));
  return token ? sha256Hex(token) : null;
}

async function admission(request: Request, env: Env, cfg: Config): Promise<Admission> {
  const now = Date.now();
  const [account, policy] = await Promise.all([
    currentSession(request, env, cfg),
    invites.permission(env.DB, await guestKey(request, cfg), now),
  ]);
  const allowed = !!account || !policy.closed || policy.expires > now;
  const until = account ? account.expiresAt : policy.closed ? policy.expires : now + 7 * DAY;
  return {
    allowed,
    closed: policy.closed,
    account: !!account,
    guest: policy.expires > now,
    until: Math.min(until, now + 7 * DAY),
  };
}

async function access(request: Request, env: Env, cfg: Config) {
  return json(200, await admission(request, env, cfg));
}

async function guestPermission(request: Request, env: Env, cfg: Config, denied = 403) {
  const key = await guestKey(request, cfg);
  const policy = await invites.permission(env.DB, key, Date.now());
  if (policy.closed && !policy.expires) throw new HttpError(denied, "invitation_required");
  return key;
}

async function enter(request: Request, env: Env, cfg: Config) {
  await rateLimit(env, "invitation", clientIp(request), 40);
  const body = await readJson(request, 512);
  if (!isRecord(body) || typeof body.code !== "string" || !/^[a-zA-Z0-9_-]{24}$/.test(body.code))
    throw new HttpError(400, "invalid_code");
  const current = await admission(request, env, cfg);
  if (current.account || current.guest) throw new HttpError(409, "already_invited");
  const token = randomToken();
  if (!(await invites.redeem(env.DB, await sha256Hex(body.code), await sha256Hex(token))))
    throw new HttpError(410, "unavailable");
  return json(200, { ok: true }, [setCookie(cfg, guestCookie(cfg), token, invites.guestLifetime)]);
}

async function manageInvitations(request: Request, env: Env, cfg: Config) {
  await requireAdmin(request, env, cfg);
  let code: string | undefined;
  if (request.method === "POST") {
    const body = await readJson(request, 1024);
    if (!isRecord(body)) throw new HttpError(400, "invalid_request");
    if (
      body.op === "create" &&
      typeof body.label === "string" &&
      Array.from(body.label.trim()).length <= 48 &&
      !/[\x00-\x1f\x7f]/.test(body.label) &&
      (body.days === 1 || body.days === 7 || body.days === 30)
    ) {
      code = isoBase64URL.fromBuffer(crypto.getRandomValues(new Uint8Array(18)));
      if (!(await invites.issue(env.DB, body.label.trim(), body.days, await sha256Hex(code))))
        throw new HttpError(409, "limit_reached");
    } else if (body.op === "mode" && typeof body.closed === "boolean") {
      await env.DB.prepare("UPDATE admission SET closed=? WHERE slot=1").bind(Number(body.closed)).run();
    } else if (body.op === "revoke" && typeof body.id === "string") {
      if (!(await invites.revoke(env.DB, body.id))) throw new HttpError(409, "unavailable");
    } else throw new HttpError(400, "invalid_request");
  }
  return json(200, { ...(await invites.invitationReport(env.DB)), code });
}

// --- Registration ---

async function registerOptions(request: Request, env: Env, cfg: Config, ctx: Ctx): Promise<Response> {
  await rateLimit(env, "register", clientIp(request), 10);
  const body = await readJson(request, 4096);
  const name = parseName(isRecord(body) ? body.name : undefined);
  if (!name) throw new HttpError(400, "invalid_name");
  await guestPermission(request, env, cfg);
  const userID = crypto.getRandomValues(new Uint8Array(16));
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: cfg.rpID,
    userName: name,
    userDisplayName: name,
    userID,
    timeout: WEBAUTHN_TIMEOUT,
    attestationType: "none",
    authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "required" },
  });
  const cookie = await storeChallenge(env, cfg, "register", options.challenge, isoBase64URL.fromBuffer(userID), name);
  ctx.waitUntil(cleanup(env));
  return json(200, options, [cookie]);
}

async function registerVerify(request: Request, env: Env, cfg: Config): Promise<Response> {
  await rateLimit(env, "verify", clientIp(request), 30);
  const body = await readJson(request, MAX_SMALL_BODY);
  const clear = setCookie(cfg, challengeCookieName(cfg), "", 0);
  const pending = await consumeChallenge(request, env, cfg, "register", clear);
  const fail = (code = "verification_failed") => new HttpError(400, code, [clear]);
  if (!isRecord(body) || typeof body.id !== "string" || !pending.userId || !pending.name) throw fail("bad_request");

  const extensions = body.clientExtensionResults;
  const credProps = isRecord(extensions) && isRecord(extensions.credProps) ? extensions.credProps : null;
  if (credProps?.rk === false) throw fail("passkey_not_discoverable");

  let info;
  try {
    const result = await verifyRegistrationResponse({
      response: body as unknown as RegistrationResponseJSON,
      expectedChallenge: pending.challenge,
      expectedOrigin: cfg.origin,
      expectedRPID: cfg.rpID,
      requireUserVerification: true,
    });
    info = result.verified ? result.registrationInfo : null;
  } catch {
    info = null;
  }
  if (!info) throw fail();

  const { credential } = info;
  const exists = await env.DB.prepare("SELECT 1 AS found FROM credentials WHERE id = ?").bind(credential.id).first();
  if (exists) throw new HttpError(409, "credential_exists", [clear]);

  const now = Date.now();
  const guest = await guestPermission(request, env, cfg);
  const session = await startSession(request, env, cfg, pending.userId, now);
  await env.DB.batch([
    ...invites.createCaptain(env.DB, guest, pending.userId, pending.name, now),
    env.DB.prepare(
      "INSERT INTO credentials (id, user_id, public_key, counter, transports, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind(
      credential.id,
      pending.userId,
      isoBase64URL.fromBuffer(credential.publicKey),
      credential.counter,
      credential.transports ? JSON.stringify(credential.transports) : null,
      now,
    ),
    ...session.statements,
  ]).catch(async (error: unknown) => {
    await guestPermission(request, env, cfg);
    throw error;
  });
  return json(200, { user: { id: pending.userId, name: pending.name } }, [
    clear,
    session.cookie,
    setCookie(cfg, guestCookie(cfg), "", 0),
  ]);
}

// --- Login ---

async function loginOptions(request: Request, env: Env, cfg: Config, ctx: Ctx): Promise<Response> {
  await rateLimit(env, "login", clientIp(request), 30);
  await readJson(request, 4096);
  const options = await generateAuthenticationOptions({
    rpID: cfg.rpID,
    userVerification: "required",
    timeout: WEBAUTHN_TIMEOUT,
  });
  const cookie = await storeChallenge(env, cfg, "login", options.challenge);
  ctx.waitUntil(cleanup(env));
  return json(200, options, [cookie]);
}

async function loginVerify(request: Request, env: Env, cfg: Config): Promise<Response> {
  await rateLimit(env, "verify", clientIp(request), 30);
  const body = await readJson(request, MAX_SMALL_BODY);
  const clear = setCookie(cfg, challengeCookieName(cfg), "", 0);
  const pending = await consumeChallenge(request, env, cfg, "login", clear);
  const fail = (code = "verification_failed") => new HttpError(400, code, [clear]);
  if (!isRecord(body) || typeof body.id !== "string" || body.id.length > 1400 || !isRecord(body.response)) {
    throw fail("bad_request");
  }

  const stored = await env.DB.prepare(
    `SELECT c.id AS id, c.user_id AS userId, c.public_key AS publicKey, c.counter AS counter,
            c.transports AS transports, u.name AS name
     FROM credentials c JOIN users u ON u.id = c.user_id WHERE c.id = ?`,
  )
    .bind(body.id)
    .first<{
      id: string;
      userId: string;
      publicKey: string;
      counter: number;
      transports: string | null;
      name: string;
    }>();
  if (!stored) throw fail("unknown_credential");
  // Discoverable passkeys always return the user handle; it must name the credential's owner.
  if (body.response.userHandle !== stored.userId) throw fail();

  let newCounter: number | null = null;
  try {
    const result = await verifyAuthenticationResponse({
      response: body as unknown as AuthenticationResponseJSON,
      expectedChallenge: pending.challenge,
      expectedOrigin: cfg.origin,
      expectedRPID: cfg.rpID,
      requireUserVerification: true,
      credential: {
        id: stored.id,
        publicKey: isoBase64URL.toBuffer(stored.publicKey),
        counter: stored.counter,
        transports: stored.transports ? (JSON.parse(stored.transports) as string[]) : undefined,
      },
    });
    if (result.verified) newCounter = result.authenticationInfo.newCounter;
  } catch {
    newCounter = null;
  }
  if (newCounter === null) throw fail();

  const now = Date.now();
  const session = await startSession(request, env, cfg, stored.userId, now);
  await env.DB.batch([
    env.DB.prepare("UPDATE credentials SET counter = ?, last_used_at = ? WHERE id = ?").bind(
      newCounter,
      now,
      stored.id,
    ),
    ...session.statements,
  ]);
  const admin = await env.DB.prepare("SELECT 1 FROM harbor_admin WHERE user_id=?").bind(stored.userId).first();
  return json(200, { user: { id: stored.userId, name: stored.name, ...(admin ? { admin: true } : {}) } }, [clear, session.cookie]);
}

// --- Archive ---

async function getArchive(request: Request, env: Env, cfg: Config): Promise<Response> {
  const { userId } = await requireSession(request, env, cfg);
  await rateLimit(env, "archive-read", userId, 240);
  const row = await env.DB.prepare("SELECT revision, archive, updated_at AS updatedAt FROM archives WHERE user_id = ?")
    .bind(userId)
    .first<{ revision: number; archive: string; updatedAt: number }>();
  return json(200, row ?? { revision: 0, archive: null, updatedAt: 0 });
}

async function putArchive(request: Request, env: Env, cfg: Config, ctx: Ctx): Promise<Response> {
  const { userId, sharing } = await requireSession(request, env, cfg);
  await rateLimit(env, "archive-write", userId, 120);
  const body = await readJson(request, MAX_ARCHIVE_BODY);
  if (!isRecord(body)) throw new HttpError(400, "bad_request");
  const { revision, archive } = body;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) {
    throw new HttpError(400, "invalid_revision");
  }
  if (typeof archive !== "string" || archive.length === 0) throw new HttpError(400, "invalid_archive");
  if (new TextEncoder().encode(archive).byteLength > MAX_ARCHIVE_BYTES) throw new HttpError(413, "archive_too_large");
  // A stale client can pick "keep my device" after a conflict. Check the
  // archive format in the same write as the revision, even in that case.
  let format = 1;
  let data: unknown;
  try {
    data = JSON.parse(archive);
    if (isRecord(data) && data.version !== undefined) {
      if (!isArchiveVersion(data.version)) throw new HttpError(400, "invalid_archive");
      format = data.version;
    }
  } catch {
    throw new HttpError(400, "invalid_archive");
  }
  if (/\p{Cs}/u.test(archive)) throw new HttpError(400, "invalid_archive"); // lone surrogates do not survive UTF-8

  const now = Date.now();
  const saved = await (
    revision === 0
      ? env.DB.prepare(
          `INSERT INTO archives (user_id, revision, archive, updated_at) VALUES (?, 1, ?, ?)
         ON CONFLICT(user_id) DO NOTHING RETURNING revision, updated_at AS updatedAt`,
        ).bind(userId, archive, now)
      : env.DB.prepare(
          `UPDATE archives SET revision = revision + 1, archive = ?, updated_at = ?
         WHERE user_id = ? AND revision = ?
           AND ? >= CASE WHEN json_type(archive, '$.version') = 'integer'
                         THEN json_extract(archive, '$.version') ELSE 1 END
         RETURNING revision, updated_at AS updatedAt`,
        ).bind(archive, now, userId, revision, format)
  ).first<{ revision: number; updatedAt: number }>();
  if (saved) {
    if (sharing) ctx.waitUntil(recordDay(env.DB,userId,data,saved.revision,now)
      .catch(() => console.error("Could not update playtest summary")));
    return json(200, saved);
  }

  const current = await env.DB.prepare("SELECT revision FROM archives WHERE user_id = ?")
    .bind(userId)
    .first<{ revision: number }>();
  return json(409, { error: "conflict", revision: current?.revision ?? 0 });
}

async function playtest(request: Request, env: Env, cfg: Config) {
  const { userId } = await requireSession(request, env, cfg);
  if (request.headers.get("X-Hafenkrone-User") !== userId) throw new HttpError(401, "account_changed");
  await rateLimit(env, "playtest", userId, 60);
  if (request.method === "PUT") {
    const body = await readJson(request, 8192);
    if (!isRecord(body) || Object.keys(body).length !== 1) throw new HttpError(400, "bad_request");
    if (typeof body.sharing === "boolean") {
      await share(env.DB, userId, body.sharing);
    } else if (typeof body.feedback === "string" && body.feedback.length <= 1000 && !/[\p{Cs}\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u.test(body.feedback)) {
      await feedback(env.DB, userId, body.feedback.trim());
    } else throw new HttpError(400, "bad_request");
  }
  return json(200, await settings(env.DB, userId));
}

async function requireAdmin(request: Request, env: Env, cfg: Config) {
  await rateLimit(env, "admin", clientIp(request), 120);
  const session = await requireSession(request, env, cfg);
  if (request.headers.get("X-Hafenkrone-User") !== session.userId || session.admin !== 1)
    throw new HttpError(403, "forbidden");
  if (Date.now() - session.createdAt >= DAY) throw new HttpError(428, "reauthenticate");
}

async function dashboard(request: Request, env: Env, cfg: Config) {
  await requireAdmin(request, env, cfg);
  const offset = Number(new URL(request.url).searchParams.get("offset") ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) throw new HttpError(400, "bad_request");
  return json(200, await report(env.DB, offset));
}

async function example(request: Request, env: Env, cfg: Config) {
  await requireAdmin(request, env, cfg);
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !examples.some(name => name === id) || !env.samples?.[id]) throw new HttpError(404, "not_found");
  return json(200, { archive: env.samples[id] });
}
// A browser gets a separate, revocable recording grant per guest/account slot.
// Its random secret is never returned in a report or used as an account credential.
async function recorderKey(request: Request) {
  const token = request.headers.get("X-Hafenkrone-Recorder");
  if (!token || !/^[0-9a-f]{64}$/.test(token)) throw new HttpError(400, "invalid_recorder");
  return sha256Hex(token);
}
async function recordingUser(request: Request, env: Env, cfg: Config) {
  const expected = request.headers.get("X-Hafenkrone-User");
  const session = await currentSession(request, env, cfg);
  if (expected !== (session?.userId ?? null)) throw new HttpError(401, "account_changed");
  // 403 means the recording grant itself is gone. Keep it for withdrawal at the entrance.
  if (!session) await guestPermission(request, env, cfg, 401);
  return expected;
}
async function recording(request: Request, env: Env, cfg: Config) {
  const key = await recorderKey(request);
  const body = await readJson(request, 32768);
  if (!isRecord(body)) throw new HttpError(400, "bad_request");
  if (body.op === "stop") {
    // Deletion by the holder must also work after a device signs out.
    await env.DB.prepare("DELETE FROM recorders WHERE digest=?").bind(key).run();
    return json(200, { ok: true });
  }
  await rateLimit(env, "recording", clientIp(request), 1200);
  const user = await recordingUser(request, env, cfg);
  if (body.op === "join" && typeof body.worlds === "boolean") {
    await rateLimit(env, "recording-join", clientIp(request), 40);
    if (!(await recordings.registerRecorder(env.DB, key, user, body.worlds))) throw new HttpError(409, "unavailable");
  } else {
    await rateLimit(env, "packets", key, 180);
    const packet = parsePacket(body);
    if (!packet) throw new HttpError(400, "invalid_packet");
    if (!(await recordings.storePacket(env.DB, key, user, packet))) throw new HttpError(403, "revoked");
  }
  return json(200, { ok: true });
}

async function recordWorld(request: Request, env: Env, cfg: Config) {
  const key = await recorderKey(request);
  await rateLimit(env, "world-ip", clientIp(request), 180);
  const user = await recordingUser(request, env, cfg);
  await rateLimit(env, "world", key, 30);
  const data = await readJson(request, MAX_ARCHIVE_BODY);
  if (
    !isRecord(data) ||
    typeof data.id !== "string" ||
    data.id.length !== 36 ||
    typeof data.seq !== "number" ||
    !Number.isSafeInteger(data.seq) ||
    !recordings.validWorld(data.archive)
  )
    throw new HttpError(400, "invalid_world");
  if (!(await recordings.storeWorld(env.DB, key, user, data.id, data.seq, data.archive)))
    throw new HttpError(403, "revoked");
  return json(200, { ok: true });
}

async function sessionReport(request: Request, env: Env, cfg: Config) {
  await requireAdmin(request, env, cfg);
  const id = new URL(request.url).searchParams.get("id");
  if (id === null) return json(200, await recordings.sessions(env.DB));
  const result = await recordings.detail(env.DB, id);
  if (!result) throw new HttpError(404, "not_found");
  return json(200, result);
}
async function dailyCounts(request: Request, env: Env, cfg: Config) {
  await requireAdmin(request, env, cfg);
  return json(200, await countReport(env.DB, Date.now()));
}
async function playerSessions(request: Request, env: Env, cfg: Config) {
  await requireAdmin(request, env, cfg);
  const result = await recordings.player(env.DB, new URL(request.url).searchParams.get("id") ?? "");
  if (!result.sessions.length) throw new HttpError(404, "not_found");
  return json(200, result);
}
async function sharedWorld(request: Request, env: Env, cfg: Config) {
  await requireAdmin(request, env, cfg);
  const result = await recordings.world(env.DB, new URL(request.url).searchParams.get("id") ?? "");
  if (!result) throw new HttpError(404, "not_found");
  return json(200, result);
}
