import { PlaySession } from "../src/recording/session.ts";
import { captureTown } from "../src/recording/recorder.ts";
import { recordDay } from "./reports.ts";
import { detail, registerRecorder, storePacket } from "./recordings.ts";
import { createInitialState } from "../src/engine/simulation.ts";
import { startArchive, encodeArchive } from "../src/account/archive.ts";
import { MAX_ARCHIVE_BYTES, parseName } from "../src/account/rules.ts";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { isoBase64URL, isoCBOR } from "@simplewebauthn/server/helpers";
import type { D1Database } from "@cloudflare/workers-types";
import worker, { cleanup, type Env } from "./index";

const ORIGIN = "http://localhost:8787";
const ctx = { waitUntil: (promise: Promise<unknown>) => void promise };

// Minimal D1 stand-in on real SQLite: the API surface worker/index.ts uses.
function fakeD1(): D1Database {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(readFileSync(new URL("../migrations/0001_accounts.sql", import.meta.url), "utf8"));
  db.exec(readFileSync(new URL("../migrations/0002_playtest.sql", import.meta.url), "utf8"));
  db.exec(readFileSync(new URL("../migrations/0003_recordings.sql", import.meta.url), "utf8"));
  db.exec(readFileSync(new URL("../migrations/0004_invitations.sql", import.meta.url), "utf8"));
  db.exec(readFileSync(new URL("../migrations/0005_counts.sql", import.meta.url), "utf8"));
  const statement = (sql: string, params: unknown[] = []) => {
    const exec = () =>
      db
        .prepare(sql)
        .all(...(params as never[]))
        .map((row) => ({ ...row }));
    return {
      bind: (...values: unknown[]) => statement(sql, values),
      first: async () => exec()[0] ?? null,
      all: async () => ({ results: exec(), success: true, meta: {} }),
      run: async () => ({ results: exec(), success: true, meta: {} }),
      exec,
    };
  };
  return {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: ReturnType<typeof statement>[]) => {
      db.exec("BEGIN");
      try {
        const results = statements.map((s) => ({ results: s.exec(), success: true, meta: {} }));
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  } as unknown as D1Database;
}

class Browser {
  cookies = new Map<string, string>();
  constructor(private env: Env) {}

  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const init: RequestInit & { headers: Record<string, string> } = {
      method,
      headers: { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", ...headers },
    };
    if (this.cookies.size) init.headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    if (body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = typeof body === "string" ? body : JSON.stringify(body);
    }
    const response = await worker.fetch(new Request(ORIGIN + path, init), this.env, ctx);
    for (const cookie of response.headers.getSetCookie()) {
      const [pair, ...attrs] = cookie.split("; ");
      const [name, value] = pair!.split("=") as [string, string];
      if (attrs.includes("Max-Age=0")) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    return { status: response.status, body: (await response.json()) as any };
  }
}

// Software passkey: ES256 key, "none" attestation, user verification always performed.
class Passkey {
  id = isoBase64URL.fromBuffer(crypto.getRandomValues(new Uint8Array(16)));
  counter = 0;
  userHandle = "";
  private keys!: CryptoKeyPair;

  private async authData(rpID: string, extra: Uint8Array = new Uint8Array()) {
    const rpIdHash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rpID)));
    const flags = 0x01 | 0x04 | (extra.length ? 0x40 : 0);
    const count = new Uint8Array(4);
    new DataView(count.buffer).setUint32(0, this.counter);
    return concat(rpIdHash, Uint8Array.of(flags), count, extra);
  }

  async create(options: any) {
    this.keys = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
    ])) as CryptoKeyPair;
    this.userHandle = options.user.id;
    const jwk = await crypto.subtle.exportKey("jwk", this.keys.publicKey);
    const cose = isoCBOR.encode(
      new Map<number, number | Uint8Array>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, isoBase64URL.toBuffer(jwk.x!)],
        [-3, isoBase64URL.toBuffer(jwk.y!)],
      ]),
    );
    const rawId = isoBase64URL.toBuffer(this.id);
    const attested = concat(new Uint8Array(16), Uint8Array.of(0, rawId.length), rawId, cose);
    const authData = await this.authData(options.rp.id, attested);
    const attestationObject = isoCBOR.encode(
      new Map<string, unknown>([
        ["fmt", "none"],
        ["attStmt", new Map()],
        ["authData", authData],
      ]) as never,
    );
    return {
      id: this.id,
      rawId: this.id,
      type: "public-key",
      clientExtensionResults: { credProps: { rk: true } },
      response: {
        clientDataJSON: clientData("webauthn.create", options.challenge),
        attestationObject: isoBase64URL.fromBuffer(attestationObject),
        transports: ["internal"],
      },
    };
  }

  async get(options: any) {
    this.counter += 1;
    const authData = await this.authData(options.rpId);
    const clientDataJSON = clientData("webauthn.get", options.challenge);
    const clientHash = new Uint8Array(await crypto.subtle.digest("SHA-256", isoBase64URL.toBuffer(clientDataJSON)));
    const raw = new Uint8Array(
      await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, this.keys.privateKey, concat(authData, clientHash)),
    );
    return {
      id: this.id,
      rawId: this.id,
      type: "public-key",
      clientExtensionResults: {},
      response: {
        clientDataJSON,
        authenticatorData: isoBase64URL.fromBuffer(authData),
        signature: isoBase64URL.fromBuffer(derSignature(raw)),
        userHandle: this.userHandle,
      },
    };
  }
}

function clientData(type: string, challenge: string) {
  return isoBase64URL.fromBuffer(
    new TextEncoder().encode(JSON.stringify({ type, challenge, origin: ORIGIN, crossOrigin: false })),
  );
}

function concat(...parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) out.set(part, (offset += part.length) - part.length);
  return out;
}

function derSignature(raw: Uint8Array) {
  const int = (bytes: Uint8Array) => {
    let i = 0;
    while (i < bytes.length - 1 && bytes[i] === 0) i++;
    const trimmed = bytes.slice(i);
    const body = trimmed[0]! & 0x80 ? concat(Uint8Array.of(0), trimmed) : trimmed;
    return concat(Uint8Array.of(0x02, body.length), body);
  };
  const seq = concat(int(raw.slice(0, 32)), int(raw.slice(32)));
  return concat(Uint8Array.of(0x30, seq.length), seq);
}

describe("accounts worker", () => {
  let env: Env;
  let browser: Browser;
  beforeEach(() => {
    env = { DB: fakeD1(), APP_ORIGIN: ORIGIN };
    browser = new Browser(env);
  });

  async function register(name = "Käpt'n Lotte") {
    const passkey = new Passkey();
    const options = await browser.call("POST", "/api/register/options", { name });
    expect(options.status).toBe(200);
    expect(options.body.authenticatorSelection).toMatchObject({
      residentKey: "required",
      userVerification: "required",
    });
    expect(options.body.rp.id).toBe("localhost");
    const credential = await passkey.create(options.body);
    const challengeCookie = browser.cookies.get("hk_challenge")!;
    const verified = await browser.call("POST", "/api/register/verify", credential);
    expect(verified.status).toBe(200);
    return { passkey, credential, challengeCookie, user: verified.body.user };
  }

  async function closeHarbor() {
    const admin = browser;
    const owner = await register("Owner");
    await env.DB.prepare("INSERT INTO harbor_admin VALUES(1,?)").bind(owner.user.id).run();
    const h = { "X-Hafenkrone-User": owner.user.id };
    const manage = (body?: unknown) => admin.call(body ? "POST" : "GET", "/api/admin/invitations", body, h);
    const create = async () => {
      const result = await manage({ op: "create", label: " Test ", days: 7 });
      expect(result.status).toBe(200);
      return result.body;
    };
    expect((await manage()).body.closed).toBe(false);
    expect((await manage({ op: "mode", closed: true })).body.closed).toBe(true);
    browser = new Browser(env);
    return { admin, owner, manage, create };
  }

  it("starts public, protects the game itself when closed, and keeps existing passkeys working", async () => {
    env.ASSETS = { fetch: async () => new Response(JSON.stringify({ game: true })) };
    const path = "/play/main-build.js";
    expect((await browser.call("GET", path)).status).toBe(200);
    const { admin, owner, manage } = await closeHarbor();
    expect((await browser.call("GET", path)).status).toBe(403);
    expect((await browser.call("GET", "/api/access")).body).toMatchObject({ closed: true, allowed: false });
    expect((await browser.call("POST", "/api/register/options", { name: "Guest" })).status).toBe(403);
    expect(
      (
        await browser.call(
          "POST",
          "/api/recording",
          { op: "join", worlds: true },
          { "X-Hafenkrone-Recorder": "a".repeat(64) },
        )
      ).status,
    ).toBe(401);
    expect((await admin.call("GET", path)).body.game).toBe(true);
    expect((await admin.call("POST", "/api/logout", {})).status).toBe(200);
    expect((await admin.call("GET", path)).status).toBe(403);
    const options = await admin.call("POST", "/api/login/options", {});
    const response = await admin.call("POST", "/api/login/verify", await owner.passkey.get(options.body));
    expect(response.body.user.admin).toBe(true);
    expect((await admin.call("GET", path)).status).toBe(200);
    await manage({ op: "mode", closed: false });
    expect((await browser.call("GET", path)).status).toBe(200);
  });

  it("redeems a link once and allows exactly one passkey registration with it", async () => {
    const { create, manage } = await closeHarbor();
    const {
      code,
      invitations: [invite],
    } = await create();
    expect(invite.label).toBe("Test");
    expect(code).toMatch(/^[a-zA-Z0-9_-]{24}$/);
    expect(JSON.stringify(await manage())).not.toContain(code);
    const stranger = new Browser(env);
    expect((await browser.call("POST", "/api/invitation", { code })).status).toBe(200);
    expect((await stranger.call("POST", "/api/invitation", { code })).status).toBe(410);
    const guest = browser.cookies.get("hk_guest")!;
    expect((await browser.call("GET", "/api/access")).body).toMatchObject({
      allowed: true,
      guest: true,
      account: false,
    });
    stranger.cookies.set("hk_guest", guest);
    const { user } = await register("Owner");
    expect(browser.cookies.has("hk_guest")).toBe(false);
    expect((await stranger.call("POST", "/api/register/options", { name: "Second" })).status).toBe(403);
    expect((await browser.call("GET", "/api/access")).body).toMatchObject({
      account: true,
      guest: false,
      allowed: true,
    });
    const report = await manage();
    expect(report.body.invitations[0]).toMatchObject({ registered: expect.any(Number), name: "Owner" });
    expect(JSON.stringify(report)).not.toContain(guest);
    expect(JSON.stringify(report)).not.toContain(user.id);
    expect((await manage({ op: "revoke", id: invite.id })).status).toBe(409);
    expect(
      (
        await browser.call(
          "POST",
          "/api/admin/invitations",
          { op: "mode", closed: false },
          { "X-Hafenkrone-User": user.id },
        )
      ).status,
    ).toBe(403);
    await browser.call("POST", "/api/delete", {});
    expect((await manage()).body.invitations).toEqual([]);
  });

  it("rechecks guest access after the passkey prompt and permits withdrawal after revocation", async () => {
    const { manage, create } = await closeHarbor();
    const {
      code,
      invitations: [invite],
    } = await create();
    await browser.call("POST", "/api/invitation", { code });
    const recording = { "X-Hafenkrone-Recorder": "f".repeat(64) };
    expect((await browser.call("POST", "/api/recording", { op: "join", worlds: false }, recording)).status).toBe(200);
    const options = await browser.call("POST", "/api/register/options", { name: "Anna" });
    const credential = await new Passkey().create(options.body);
    expect((await manage({ op: "revoke", id: invite.id })).status).toBe(200);
    expect((await browser.call("POST", "/api/register/verify", credential)).status).toBe(403);
    expect((await browser.call("GET", "/api/access")).body.allowed).toBe(false);
    expect((await browser.call("POST", "/api/recording", { op: "stop" }, recording)).status).toBe(200);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first()).toEqual({ n: 1 });
  });

  it("allows only one registration when two tabs finish at once", async () => {
    const { create } = await closeHarbor();
    const { code } = await create();
    await browser.call("POST", "/api/invitation", { code });
    const second = new Browser(env);
    second.cookies.set("hk_guest", browser.cookies.get("hk_guest")!);
    const tabs = [browser, second];
    const credentials = await Promise.all(
      tabs.map(async (tab) => {
        const options = await tab.call("POST", "/api/register/options", { name: "Lena" });
        expect(options.status).toBe(200);
        return new Passkey().create(options.body);
      }),
    );
    const responses = await Promise.all(tabs.map((tab, i) => tab.call("POST", "/api/register/verify", credentials[i])));
    expect(responses.map((r) => r.status).sort()).toEqual([200, 403]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE name='Lena'").first()).toEqual({ n: 1 });
  });

  it("validates management, expiry and cancellation, and requires a fresh admin passkey", async () => {
    const { create, manage } = await closeHarbor();
    expect((await manage({ op: "create", label: "x", days: 90 })).status).toBe(400);
    expect((await manage({ op: "create", label: "x".repeat(49), days: 1 })).status).toBe(400);
    expect((await browser.call("GET", "/api/admin/invitations")).status).toBe(401);
    const expired = await create();
    await env.DB.prepare("UPDATE invitations SET expires=0").run();
    expect((await browser.call("POST", "/api/invitation", { code: expired.code })).status).toBe(410);
    const cancelled = await create();
    await manage({ op: "revoke", id: cancelled.invitations[0].id });
    expect((await browser.call("POST", "/api/invitation", { code: cancelled.code })).status).toBe(410);
    const usable = await create();
    await browser.call("POST", "/api/invitation", { code: usable.code });
    await env.DB.prepare("UPDATE invitations SET redeemed=0 WHERE redeemed IS NOT NULL").run();
    expect((await browser.call("GET", "/api/access")).body.allowed).toBe(false);
    await cleanup(env);
    expect((await manage()).body.invitations).toHaveLength(1);
    await env.DB.prepare("UPDATE sessions SET created_at=0").run();
    expect((await manage({ op: "mode", closed: false })).status).toBe(428);
    expect((await manage()).status).toBe(428);
  });

  function play() {
    const s = createInitialState(1492);
    const session = new PlaySession(0, "phone", "local");
    session.note(0, "start", "system", "play");
    const packet = session.packet(s);
    return { packet, world: { id: session.id, seq: 1, archive: captureTown(s) } };
  }

  it("keeps a long session's opening and latest actions, marking only a real cut", async () => {
    const { packet } = play();
    const db = env.DB;
    await registerRecorder(db, "player", null, false);
    const send = async (seq: number, empty = false) => {
      const elapsed = seq * 15000;
      const events = empty ? [] : [{ ...packet.events[0]!, at: elapsed }];
      expect(await storePacket(db, "player", null, { ...packet, seq, events, stats: { ...packet.stats, elapsed } })).toBe(true);
    };
    const read = () => detail(db, packet.stats.id);
    for (let seq = 1; seq <= 481; seq++) await send(seq, seq === 5);
    const complete = await read();
    expect(complete?.breakAt).toBeUndefined();
    expect(complete?.events).toHaveLength(480);
    expect(complete?.events[0]?.at).toBe(15000);
    for (const seq of [482, 483, 484, 484, 3]) await send(seq);
    const trimmed = await read();
    expect(trimmed?.session.recorded).toBe(480);
    expect(trimmed?.breakAt).toBe(360);
    expect(trimmed?.events.map((e) => e.at / 15000)).toEqual(
      Array.from({ length: 484 }, (_, i) => i + 1).filter((seq) => seq !== 5 && (seq <= 361 || seq >= 365)),
    );
    await db.prepare("DELETE FROM recorders").run();
    expect(await read()).toBeNull();
    expect(await db.prepare("SELECT COUNT(*) AS n FROM play_packets").first()).toEqual({ n: 0 });
  });

  it("keeps a guest's identity scoped to one grant and revokes sessions and the world together", async () => {
    const { user } = await register("Niklas");
    const admin = { "X-Hafenkrone-User": user.id };
    const guest = new Browser(env);
    const key = { "X-Hafenkrone-Recorder": "a".repeat(64) };
    const { packet, world } = play();
    const record = (body: unknown, route = "/api/recording") => guest.call("POST", route, body, key);
    const list = "/api/admin/sessions",
      detail = list + "?id=" + world.id,
      snapshot = "/api/admin/world?id=" + world.id;
    for (const url of [list, detail, snapshot]) {
      expect((await guest.call("GET", url)).status).toBe(401);
      expect((await browser.call("GET", url, undefined, admin)).status).toBe(403);
    }
    await env.DB.prepare("INSERT INTO harbor_admin VALUES (1,?)").bind(user.id).run();
    const get = (url: string) => browser.call("GET", url, undefined, admin);
    expect((await record(packet)).status).toBe(403);
    expect((await record({ op: "join", worlds: true })).status).toBe(200);
    expect((await record({ ...packet, events: [{ ...packet.events[0], target: "account" }] })).status).toBe(400);
    expect((await record(packet)).status).toBe(200);
    expect((await record(packet)).status).toBe(200);
    expect((await browser.call("POST", "/api/recording", packet, { ...admin, ...key })).status).toBe(403);
    expect((await record(world, "/api/recording/world")).status).toBe(200);
    expect((await get(snapshot)).body).toEqual({ archive: world.archive });
    const result = (await get(detail)).body;
    expect(result.events).toEqual(packet.events);
    expect(result.session).toMatchObject({ name: null, recorded: 1, snapshot: expect.any(Number) });
    expect((await record(play().packet)).status).toBe(200);
    const report = (await get(list)).body;
    expect(report.sessions.map((r: { player: string }) => r.player)).toEqual([
      result.session.player,
      result.session.player,
    ]);
    for (const secret of [key["X-Hafenkrone-Recorder"], user.id, "archive", "digest", "owner"])
      expect(JSON.stringify(report)).not.toContain(secret);
    expect((await record({ op: "stop" })).status).toBe(200);
    expect((await record({ ...packet, seq: 2 })).status).toBe(403);
    expect((await record(world, "/api/recording/world")).status).toBe(403);
    expect((await get(list)).body.sessions).toEqual([]);
    expect((await get(detail)).status).toBe(404);
    expect((await get(snapshot)).status).toBe(404);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM play_packets").first()).toEqual({ n: 0 });
  });

  it("gives only the owner daily counts and one volunteer's timelines", async () => {
    const { user } = await register("Niklas");
    const admin = { "X-Hafenkrone-User": user.id };
    const guest = new Browser(env);
    const send = async (from: Browser, letter: string, headers = {}) => {
      const h = { ...headers, "X-Hafenkrone-Recorder": letter.repeat(64) };
      await from.call("POST", "/api/recording", { op: "join", worlds: false }, h);
      const { packet } = play();
      expect((await from.call("POST", "/api/recording", packet, h)).status).toBe(200);
      return packet;
    };
    const first = await send(guest, "a");
    const second = await send(guest, "a");
    await send(browser, "b", admin);
    await env.DB.prepare("INSERT INTO play_counts VALUES (?,'start','guest',3)").bind(new Date().toISOString().slice(0, 10)).run();
    for (const url of ["/api/admin/counts", "/api/admin/player?id=x"]) {
      expect((await guest.call("GET", url)).status).toBe(401);
      expect((await browser.call("GET", url, undefined, admin)).status).toBe(403);
    }
    await env.DB.prepare("INSERT INTO harbor_admin VALUES (1,?)").bind(user.id).run();
    const get = async (url: string) => browser.call("GET", "/api/admin" + url, undefined, admin);
    expect((await get("/counts")).body.counts).toMatchObject([{ action: "start", who: "guest", hits: 3 }]);
    const rows = (await get("/sessions")).body.sessions as { player: string; name: string | null; owner?: true }[];
    expect(rows.map((r) => [r.name, r.owner])).toEqual(expect.arrayContaining([[null, undefined], ["Niklas", true]]));
    const alias = rows.find((r) => r.name === null)!.player;
    const { sessions } = (await get("/player?id=" + alias)).body;
    expect(sessions.map((s: { session: { id: string } }) => s.session.id).sort()).toEqual([first.stats.id, second.stats.id].sort());
    expect(sessions[0].events).toEqual(first.events);
    expect((await get("")).body.accounts).toMatchObject([{ name: "Niklas", owner: true }]);
    expect((await get("/player?id=unknown")).status).toBe(404);
    expect((await get("/player")).status).toBe(404);
  });

  it("requires a separate decision for sharing worlds and deletes recordings with the account", async () => {
    const { user } = await register();
    const key = { "X-Hafenkrone-Recorder": "b".repeat(64) };
    const h = { ...key, "X-Hafenkrone-User": user.id };
    const { packet, world } = play();
    const send = (body: unknown, route = "/api/recording") => browser.call("POST", route, body, h);
    expect((await browser.call("POST", "/api/recording", { op: "join", worlds: false }, key)).status).toBe(401);
    expect((await send({ op: "join", worlds: false })).status).toBe(200);
    expect((await send(packet)).status).toBe(200);
    expect((await send({ op: "join", worlds: true })).status).toBe(409);
    expect((await send(world, "/api/recording/world")).status).toBe(403);
    const guest = new Browser(env);
    expect((await guest.call("POST", "/api/recording", packet, key)).status).toBe(403);
    expect((await browser.call("POST", "/api/delete", {}, h)).status).toBe(200);
    for (const table of ["recorders", "play_sessions", "play_packets"])
      expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM " + table).first()).toEqual({ n: 0 });
  });

  it("rejects stale world uploads and removes expired copies before session history", async () => {
    const { packet, world } = play();
    const h = { "X-Hafenkrone-Recorder": "c".repeat(64) };
    const send = (body: unknown, route = "/api/recording") => browser.call("POST", route, body, h);
    await send({ op: "join", worlds: true });
    await send(packet);
    await send({ ...packet, seq: 2, events: [] });
    expect((await send(world, "/api/recording/world")).status).toBe(403);
    expect((await send({ ...world, seq: 2 }, "/api/recording/world")).status).toBe(200);
    await env.DB.prepare("UPDATE play_worlds SET updated=0").run();
    await cleanup(env);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM play_worlds").first()).toEqual({ n: 0 });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM play_sessions").first()).toEqual({ n: 1 });
    await env.DB.prepare("UPDATE play_sessions SET updated=0").run();
    await env.DB.prepare("UPDATE recorders SET touched=0").run();
    await cleanup(env);
    for (const table of ["play_packets", "play_sessions", "recorders"])
      expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM " + table).first()).toEqual({ n: 0 });
  });

  it("uses the passkey account, never the name or a stale tab, for reports and examples", async () => {
    env.samples = { town: "fixture" };
    expect((await browser.call("GET", "/api/admin")).status).toBe(401);
    const owner = await register("Niklas");
    const headers = { "X-Hafenkrone-User": owner.user.id };
    await env.DB.prepare("INSERT INTO harbor_admin VALUES (1,?)").bind(owner.user.id).run();
    const admin = browser;
    browser = new Browser(env);
    const other = await register("Niklas");
    const plain = { "X-Hafenkrone-User": other.user.id };
    const example = "/api/admin/example?id=town";
    for (const url of ["/api/admin",example]) {
      expect((await browser.call("GET",url,undefined,plain)).status).toBe(403);
      expect((await browser.call("GET",url,undefined,headers)).status).toBe(401);
      expect((await admin.call("GET",url)).status).toBe(403);
      expect((await admin.call("GET",url,undefined,{...headers,Origin:"https://another.invalid"})).status).toBe(403);
    }
    expect((await admin.call("GET","/api/session")).body.user.admin).toBe(true);
    expect((await admin.call("GET",example,undefined,headers)).body.archive).toBe("fixture");
    expect((await admin.call("GET","/api/admin/example?id=__proto__",undefined,headers)).status).toBe(404);
    const report = await admin.call("GET","/api/admin",undefined,headers);
    expect(report.body.total).toBe(2);
    expect(report.body.accounts.every((a: {name:string})=>a.name==="Niklas")).toBe(true);
    expect(JSON.stringify(report.body)).not.toContain(owner.user.id);
    expect(JSON.stringify(report.body)).not.toContain(other.user.id);
    expect((await admin.call("GET","/api/admin?offset=25",undefined,headers)).body.accounts).toEqual([]);
    await env.DB.prepare("UPDATE sessions SET created_at=0").run();
    expect((await admin.call("GET","/api/admin",undefined,headers)).status).toBe(428);
    expect((await admin.call("GET",example,undefined,headers)).status).toBe(428);
    expect((await admin.call("GET","/api/archive",undefined,headers)).status).toBe(200);
    await env.DB.prepare("DELETE FROM harbor_admin").run();
    expect((await admin.call("GET","/api/admin",undefined,headers)).status).toBe(403);
  });

  it("reports recording opt-ins and uploads per account independently of daily sharing", async () => {
    const { user } = await register();
    const h = { "X-Hafenkrone-User": user.id };
    await env.DB.prepare("INSERT INTO harbor_admin VALUES (1,?)").bind(user.id).run();
    const report = async () => (await browser.call("GET", "/api/admin", undefined, h)).body;
    const record = (key: string, body: unknown) =>
      browser.call("POST", "/api/recording", body, { ...h, "X-Hafenkrone-Recorder": key.repeat(64) });
    const join = { op: "join", worlds: false };
    expect((await report()).accounts).toMatchObject([{ recording: "off" }]);
    expect((await record("a", join)).status).toBe(200);
    expect((await report()).accounts).toMatchObject([{ recording: "joined" }]);
    expect((await record("a", play().packet)).status).toBe(200);
    expect((await record("b", join)).status).toBe(200);
    expect((await report()).accounts).toMatchObject([{ recording: "received", sharing: false, history: [] }]);
    expect((await record("a", { op: "stop" })).status).toBe(200);
    expect((await report()).accounts).toMatchObject([{ recording: "joined" }]);
    expect((await record("b", play().packet)).status).toBe(200);
    await env.DB.prepare("UPDATE play_sessions SET updated=0").run();
    expect((await report()).accounts).toMatchObject([{ recording: "joined" }]);
    await env.DB.prepare("UPDATE recorders SET touched=0").run();
    expect((await report()).accounts).toMatchObject([{ recording: "off" }]);
  });

  it("keeps feedback separate from opt-in summaries and deletes withdrawn data", async () => {
    const {user} = await register();
    const h = {"X-Hafenkrone-User":user.id};
    await env.DB.prepare("INSERT INTO harbor_admin VALUES (1,?)").bind(user.id).run();
    const update = (body:unknown) => browser.call("PUT","/api/playtest",body,h);
    const account = async () => (await browser.call("GET","/api/admin",undefined,h)).body.accounts[0];
    const state = createInitialState(1492, undefined, "classic");
    const archive=encodeArchive(startArchive(state));
    const sync = (revision:number) => browser.call("PUT","/api/archive",{archive,revision},h);
    expect((await sync(0)).status).toBe(200);
    expect(await account()).toMatchObject({sharing:false, history:[], feedback:null});
    expect((await update({feedback:"x".repeat(1001)})).status).toBe(400);
    expect((await update({feedback:"  Mehr Möwen! "})).status).toBe(200);
    expect(await account()).toMatchObject({sharing:false, history:[], feedback:{text:"Mehr Möwen!"}});
    expect((await update({sharing:true,feedback:""})).status).toBe(400);
    expect((await update({sharing:true})).status).toBe(200);
    expect((await account()).history[0].sample.seed).toBe(1492);
    expect((await sync(1)).status).toBe(200);
    expect((await sync(1)).status).toBe(409);
    expect((await account()).history).toMatchObject([{saves:1,sample:{mode:"classic"}}]);
    expect(JSON.stringify(await account())).not.toContain("tiles");
    await env.DB.prepare("INSERT INTO play_days VALUES (?, '2000-01-01', 1, '{}')").bind(user.id).run();
    await cleanup(env);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM play_days").first())?.n).toBe(1);
    expect((await update({sharing:false})).status).toBe(200);
    await recordDay(env.DB,user.id,JSON.parse(archive),2,Date.now());
    expect(await account()).toMatchObject({sharing:false, history:[], feedback:{text:"Mehr Möwen!"}});
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM play_days").first())?.n).toBe(0);
    expect((await update({feedback:""})).status).toBe(200);
    expect((await account()).feedback).toBeNull();
    expect((await browser.call("GET","/api/archive")).body.archive).toEqual(archive);
    await update({sharing:true});
    await update({feedback:"Danke"});
    await browser.call("POST","/api/delete",{},h);
    for(const table of ["harbor_admin","playtest","play_days"])
      expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM "+table).first())?.n).toBe(0);
  });

  it("rejects account actions from a tab that belongs to a different captain", async () => {
    const { user } = await register();
    const stale = { "X-Hafenkrone-User": "other" };
    expect((await browser.call("GET", "/api/archive", undefined, stale)).status).toBe(401);
    expect((await browser.call("PUT", "/api/archive", { revision: 0, archive: "{}" }, stale)).status).toBe(401);
    expect((await browser.call("POST", "/api/delete", {}, stale)).status).toBe(401);
    expect((await browser.call("POST", "/api/logout", {}, stale)).status).toBe(401);
    expect((await browser.call("GET", "/api/session")).body).toEqual({ user });
  });

  it("registers, logs out, logs back in and deletes the account", async () => {
    expect((await browser.call("GET", "/api/session")).body).toEqual({ user: null });
    const { passkey, credential, challengeCookie, user } = await register();
    expect(user).toEqual({ id: passkey.userHandle, name: "Käpt'n Lotte" });
    expect((await browser.call("GET", "/api/session")).body).toEqual({ user });

    // The challenge was single-use: replaying the same response fails.
    browser.cookies.set("hk_challenge", challengeCookie);
    expect((await browser.call("POST", "/api/register/verify", credential)).body.error).toBe("challenge_expired");

    expect((await browser.call("POST", "/api/logout", {})).status).toBe(200);
    expect((await browser.call("GET", "/api/session")).body).toEqual({ user: null });

    const loginOptions = await browser.call("POST", "/api/login/options", {});
    expect(loginOptions.body.userVerification).toBe("required");
    const assertion = await passkey.get(loginOptions.body);
    const login = await browser.call("POST", "/api/login/verify", assertion);
    expect(login).toEqual({ status: 200, body: { user } });

    // A captured assertion cannot be replayed against a fresh challenge.
    await browser.call("POST", "/api/login/options", {});
    expect((await browser.call("POST", "/api/login/verify", assertion)).status).toBe(400);

    expect((await browser.call("PUT", "/api/archive", { revision: 0, archive: "{}" })).status).toBe(200);
    expect((await browser.call("POST", "/api/delete", {})).status).toBe(200);
    expect((await browser.call("GET", "/api/archive")).status).toBe(401);
    const rows = await env.DB.prepare(
      "SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM archives) AS n",
    ).first<{ n: number }>();
    expect(rows?.n).toBe(0);
  });

  it("accepts a workshop upgrade but rejects a legacy client even at the current revision", async () => {
    await register();
    const save = (revision: number, version: number) =>
      browser.call("PUT", "/api/archive", { revision, archive: JSON.stringify({ version }) });
    expect((await save(0, 1)).status).toBe(200);
    expect((await save(1, 2)).status).toBe(200);
    expect((await save(2, 1)).status).toBe(409);
    expect((await browser.call("GET", "/api/archive")).body).toMatchObject({revision:2, archive:'{"version":2}'});
    expect((await save(2, 2)).status).toBe(200);
    expect((await save(3, 3)).status).toBe(200);
    expect((await save(4, 2)).status).toBe(409);
    expect((await save(4, 1)).status).toBe(409);
    expect((await save(4, 999)).status).toBe(400);
    expect((await save(4, 3)).status).toBe(200);
    expect((await save(5, 4)).status).toBe(200);
    expect((await save(6, 3)).status).toBe(409);
    expect((await save(6, 4)).status).toBe(200);
    expect((await save(7, 5)).status).toBe(200);
    expect((await save(8, 4)).status).toBe(409);
    expect((await save(8, 5)).status).toBe(200);
    expect((await save(9, 6)).status).toBe(200);
    expect((await save(10, 5)).status).toBe(409);
    expect((await save(10, 6)).status).toBe(200);
    expect((await save(11, 7)).status).toBe(200);
    expect((await save(12, 6)).status).toBe(409);
    expect((await save(12, 7)).status).toBe(200);
    expect((await save(13, 8)).status).toBe(200);
    expect((await save(14, 7)).status).toBe(409);
    expect((await save(14, 9)).status).toBe(200);
    expect((await save(15, 8)).status).toBe(409);
  });

  it("stores the archive with optimistic concurrency", async () => {
    await register();
    expect((await browser.call("GET", "/api/archive")).body).toEqual({ revision: 0, archive: null, updatedAt: 0 });
    const first = await browser.call("PUT", "/api/archive", { revision: 0, archive: '{"a":1}' });
    expect(first.body.revision).toBe(1);
    expect(await browser.call("PUT", "/api/archive", { revision: 0, archive: '{"a":2}' })).toEqual({
      status: 409,
      body: { error: "conflict", revision: 1 },
    });
    expect((await browser.call("PUT", "/api/archive", { revision: 1, archive: '{"a":3}' })).body.revision).toBe(2);
    expect((await browser.call("PUT", "/api/archive", { revision: 1, archive: '{"a":4}' })).status).toBe(409);
    const stored = await browser.call("GET", "/api/archive");
    expect(stored.body).toMatchObject({ revision: 2, archive: '{"a":3}' });

    expect((await browser.call("PUT", "/api/archive", { revision: 2, archive: "not json" })).body.error).toBe(
      "invalid_archive",
    );
    expect((await browser.call("PUT", "/api/archive", { revision: 2, archive: "" })).body.error).toBe(
      "invalid_archive",
    );
    expect((await browser.call("PUT", "/api/archive", { revision: -1, archive: "{}" })).body.error).toBe(
      "invalid_revision",
    );
    // Worst realistic escaping: an archive made almost entirely of quotes, right at the size limit.
    const big = `[${'"",'.repeat(Math.floor((MAX_ARCHIVE_BYTES - 4) / 3))}""]`;
    expect(new TextEncoder().encode(big).byteLength).toBeLessThanOrEqual(MAX_ARCHIVE_BYTES);
    expect((await browser.call("PUT", "/api/archive", { revision: 2, archive: big })).status).toBe(200);
    const tooBig = JSON.stringify({ s: "x".repeat(MAX_ARCHIVE_BYTES) });
    expect((await browser.call("PUT", "/api/archive", { revision: 3, archive: tooBig })).status).toBe(413);
  });

  it("rejects cross-origin, unauthenticated and malformed requests", async () => {
    expect((await browser.call("POST", "/api/login/options", {}, { Origin: "https://evil.example" })).status).toBe(403);
    expect((await browser.call("GET", "/api/session", undefined, { "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    expect((await browser.call("GET", "/api/archive")).status).toBe(401);
    expect((await browser.call("POST", "/api/register/options", { name: "" })).body.error).toBe("invalid_name");
    expect((await browser.call("POST", "/api/register/options", "{")).body.error).toBe("bad_request");
    expect((await browser.call("POST", "/api/login/verify", {})).body.error).toBe("challenge_expired");
    expect((await browser.call("GET", "/api/nope")).status).toBe(404);
    expect((await browser.call("DELETE", "/api/archive")).status).toBe(405);
    const bad = new Browser({ DB: env.DB, APP_ORIGIN: "http://example.com" });
    expect((await bad.call("GET", "/api/session")).body.error).toBe("misconfigured");
  });

  it("rate limits registration attempts per client", async () => {
    for (let i = 0; i < 10; i++) {
      expect((await browser.call("POST", "/api/register/options", { name: "Anna" })).status).toBe(200);
    }
    const limited = await browser.call("POST", "/api/register/options", { name: "Anna" });
    expect(limited.status).toBe(429);
  });

  it("normalizes display names", () => {
    expect(parseName("  Hein   Mück ")).toBe("Hein Mück");
    expect(parseName("1234")).toBeNull();
    expect(parseName("a".repeat(29))).toBeNull();
    expect(parseName("<script>")).toBeNull();
  });
});
