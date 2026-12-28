import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { MAX_ARCHIVE_BYTES } from "./rules.ts";
import { loadFromBrowserStorage } from "../engine/save.ts";
import { createInitialState } from "../engine/simulation.ts";
import { encodeFrontierSeed } from "../engine/frontiers.ts";
import { ARCHIVE_VERSION, decodeArchive, encodeArchive, startArchive, type Archive } from "./archive.ts";

export interface User {
  admin?: boolean;
  id: string;
  name: string;
}
interface Snapshot {
  revision: number;
  archive: string | null;
  updatedAt: number;
}
interface LocalSnapshot extends Snapshot {
  dirty: boolean;
  /** UTC day this captain last played in this browser. It stays here and never reaches the server. */
  played?: number;
}
const DAY = 86_400_000;
export type SyncState = "guest" | "ready" | "pending" | "saving" | "offline" | "conflict" | "expired" | "tooLarge" | "failed";
export interface AccountView {
  trial?: boolean;
  user: User | null;
  status: SyncState;
  updatedAt: number;
  busy: boolean;
}

export class ApiError extends Error {
  constructor(public status: number) {
    super(String(status));
  }
}

export async function request<T>(path: string, method = "GET", data?: unknown, user?: User, timeoutMs = 12000): Promise<T> {
  const res = await fetch("/api/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(user ? { "X-Hafenkrone-User": user.id } : {}),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
    cache: "no-store",
    signal: AbortSignal.timeout(path === "session" ? 2200 : timeoutMs),
  });
  if (!res.ok) throw new ApiError(res.status);
  if (!res.headers.get("content-type")?.includes("application/json")) throw new ApiError(503);
  return res.json();
}

export async function authenticate(name?: string): Promise<User> {
  const action = name === undefined ? "login" : "register";
  const credential =
    name === undefined
      ? await startAuthentication({ optionsJSON: await request("login/options", "POST", {}) })
      : await startRegistration({ optionsJSON: await request("register/options", "POST", { name }) });
  return (await request<{ user: User }>(action + "/verify", "POST", credential)).user;
}

const storageKey = (user: User | null, version = ARCHIVE_VERSION) => `hafenkrone.voyage.v${version}.${user?.id ?? "guest"}`;

function localSnapshot(user: User | null): LocalSnapshot | null {
  for (let v = ARCHIVE_VERSION; v >= 1; v--) {
    const previousKey = storageKey(user, v);
    let original: string | null;
    let snapshot: LocalSnapshot;
    try {
      original = localStorage.getItem(previousKey);
      if (!original) continue;
      snapshot = JSON.parse(original);
    } catch {
      continue;
    }
    if (!snapshot) continue;
    // Retire only the exact old slot we migrated. A newer tab, unrelated
    // account, corrupt backup or a failed local write must keep its copy.
    if (v !== ARCHIVE_VERSION && snapshot.archive && decodeArchive(snapshot.archive)) {
      const nextKey = storageKey(user);
      // Copy the original first, including its revision and any unsynced edits.
      // The next normal save will encode it with the current archive format.
      try {
        if (localStorage.getItem(nextKey) === null && localStorage.getItem(previousKey) === original) {
          localStorage.setItem(nextKey, original);
          if (localStorage.getItem(nextKey) === original && localStorage.getItem(previousKey) === original)
            localStorage.removeItem(previousKey);
        }
      } catch {
        // A full or restricted device can still play from the previous slot.
      }
    }
    return snapshot;
  }
  return null;
}
export const lastPlayer = "hafenkrone.player.v1";

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function store(key: string, value: unknown): boolean {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

// A fresh captain starts on a roomy, sheltered cape. Never regenerate an existing town.
function newCaptain() {
  return createInitialState(encodeFrontierSeed({ size: 128, shape: "cape", number: 1492 }), undefined, "classic");
}

export function guestArchive(): Archive {
  const saved = localSnapshot(null);
  return (
    (saved?.archive && decodeArchive(saved.archive)) || startArchive(loadFromBrowserStorage() ?? newCaptain())
  );
}

export async function resumeUser(remember = true): Promise<{ user: User | null; offline: boolean }> {
  try {
    if (typeof navigator !== "undefined" && navigator.onLine === false) throw new TypeError("offline");
    const { user } = await request<{ user: User | null }>("session");
    if (remember) store(lastPlayer, user && { id:user.id, name:user.name });
    return { user, offline: false };
  } catch {
    const user = remember ? read<User>(lastPlayer) : null;
    return { user: user && typeof user.id === "string" && typeof user.name === "string" ? { id:user.id, name:user.name } : null, offline: true };
  }
}

/** A session owns one local slot. A stale tab must never save into another user's account. */
export class Profile {
  status: SyncState;
  updatedAt = 0;
  private revision = 0;
  private encoded = "";
  private dirty = false;
  private played?: number;
  private pending?: Promise<void>;
  private lastAttempt = 0;

  constructor(
    readonly user: User | null,
    public archive: Archive,
  ) {
    this.status = user ? "pending" : "guest";
  }

  static guest(): Profile {
    const profile = new Profile(null, guestArchive());
    const at = localSnapshot(null)?.updatedAt;
    if (Number.isFinite(at)) profile.updatedAt = at!;
    return profile;
  }

  /**
   * When this voyage was last played, or 0 if nobody knows. The server dates a captain's save. Play it
   * has not seen counts until the end of its day, so one gap never looks like two returns.
   */
  get lastPlayed(): number {
    const { user, dirty, played, updatedAt } = this;
    if (user && played !== undefined && (dirty || played > Math.floor(updatedAt / DAY))) return (played + 1) * DAY;
    return dirty ? 0 : updatedAt;
  }

  static async open(user: User, offline = false): Promise<Profile> {
    const local = localSnapshot(user);
    const saved = local?.archive && decodeArchive(local.archive);
    const profile = new Profile(user, saved || startArchive(newCaptain()));
    if (saved && local) {
      profile.encoded = encodeArchive(saved);
      profile.revision = local.revision;
      profile.updatedAt = local.updatedAt;
      profile.dirty = local.dirty;
      if (Number.isInteger(local.played)) profile.played = local.played;
    }
    store(lastPlayer, { id:user.id, name:user.name });
    if (offline) profile.status = "offline";
    else {
      try {
        // A returning captain with a valid local copy can play offline on a slow
        // connection. First device sign-in still gets the full download window.
        const remote = await profile.fetchArchive(saved ? 2400 : 12000);
        if (profile.dirty && profile.encoded === remote.archive) profile.apply(remote);
        else if (remote.revision !== profile.revision && profile.dirty) profile.status = "conflict";
        else if (remote.archive && (!saved || remote.revision > profile.revision)) profile.apply(remote);
        else profile.status = profile.dirty ? "pending" : "ready";
      } catch (error) {
        profile.handleFailure(error);
      }
    }
    return profile;
  }

  private fetchArchive(timeoutMs?: number) {
    return request<Snapshot>("archive", "GET", undefined, this.user!, timeoutMs);
  }

  private apply(snapshot: Snapshot) {
    const archive = snapshot.archive && decodeArchive(snapshot.archive);
    if (!archive) throw new ApiError(422);
    this.archive = archive;
    this.encoded = encodeArchive(archive);
    this.revision = snapshot.revision;
    this.updatedAt = snapshot.updatedAt;
    this.dirty = false;
    this.status = "ready";
    this.writeLocal();
  }

  private writeLocal(): boolean {
    const key = storageKey(this.user);
    const current = this.user && read<LocalSnapshot>(key);
    if (current && current.revision > this.revision) {
      this.status = "conflict";
      return false;
    }
    return store(key, {
      revision: this.revision,
      archive: this.encoded,
      updatedAt: this.updatedAt,
      dirty: this.dirty,
      ...(this.user && this.played !== undefined ? { played: this.played } : {}),
    });
  }

  /** Commit the replacement locally before handing its town to the simulation. */
  replaceArchive(next: Archive): boolean {
    if (this.status === "conflict") return false;
    const previous = this.encoded;
    const dirty = this.dirty;
    this.encoded = encodeArchive(next);
    this.dirty = Boolean(this.user);
    if (!this.writeLocal()) {
      this.encoded = previous;
      this.dirty = dirty;
      return false;
    }
    this.archive = next;
    if (this.user) this.status = "pending";
    return true;
  }

  /** The server dates a captain's save. A guest save gets the time of play here and keeps it in this browser. */
  save(played = false): boolean {
    if (played && this.user) this.played = Math.floor(Date.now() / DAY);
    else if (played) this.updatedAt = Date.now();
    const next = encodeArchive(this.archive);
    if (this.encoded !== next) {
      this.encoded = next;
      this.dirty = Boolean(this.user);
      if (this.status === "ready") this.status = "pending";
    }
    const ok = this.writeLocal();
    if (this.user && Date.now() - this.lastAttempt > 30000) void this.sync();
    return ok;
  }

  /**
   * Dates the stored save when somebody comes back, so a reload cannot count the same gap again.
   * The stored town stays as it is. False if another tab has played it since this page opened.
   */
  claimReturn(now: number): boolean {
    const key = storageKey(this.user);
    const stored = read<LocalSnapshot>(key);
    if (!stored || stored.updatedAt !== this.updatedAt || stored.played !== this.played) return false;
    if (this.user) this.played = Math.floor(now / DAY);
    else this.updatedAt = now;
    return store(key, { ...stored, ...(this.user ? { played: this.played } : { updatedAt: now }) });
  }

  expire() {
    this.status = "expired";
    if (this.user) {
      delete this.user.admin;
      if (read<User>(lastPlayer)?.id === this.user.id) store(lastPlayer, null);
    }
  }

  private handleFailure(error: unknown) {
    if (error instanceof ApiError && error.status === 401) return this.expire();
    if (error instanceof ApiError && error.status === 413) {
      this.status = "tooLarge";
      return;
    }
    this.status =
      error instanceof ApiError
        ? error.status === 409
          ? "conflict"
          : "failed"
        : "offline";
  }

  async sync(): Promise<void> {
    if (this.pending) await this.pending;
    if (!this.user || this.status === "conflict" || this.status === "expired" || this.pending) return;
    if (!this.dirty) {
      // Returning online with a paused town still needs a revision check.
      if (this.status !== "offline" && this.status !== "failed") return;
      this.lastAttempt = Date.now();
      this.status = "saving";
      this.pending = this.fetchArchive()
        .then((remote) => {
          this.status = remote.revision === this.revision ? (this.dirty ? "pending" : "ready") : "conflict";
        })
        .catch((error) => this.handleFailure(error))
        .finally(() => {
          this.pending = undefined;
        });
      await this.pending;
      return;
    }
    this.lastAttempt = Date.now();
    const archive = this.encoded;
    if (new TextEncoder().encode(archive).byteLength > MAX_ARCHIVE_BYTES) {
      this.status = "tooLarge";
      return;
    }
    this.status = "saving";
    this.pending = request<Snapshot>("archive", "PUT", { revision: this.revision, archive }, this.user)
      .then(({ revision, updatedAt }) => {
        this.revision = revision;
        this.updatedAt = updatedAt;
        this.dirty = this.encoded !== archive;
        this.status = this.dirty ? "pending" : "ready";
        this.writeLocal();
      })
      .catch((e) => this.handleFailure(e))
      .finally(() => {
        this.pending = undefined;
      });
    await this.pending;
  }

  async resolve(useCloud: boolean) {
    await this.pending;
    const remote = await this.fetchArchive();
    if (useCloud) this.apply(remote);
    else {
      this.revision = remote.revision;
      this.status = "pending";
      this.dirty = true;
      await this.sync();
    }
  }

  async signOut(remove: boolean) {
    if (!this.user) return;
    await this.pending;
    if (!remove && this.dirty && this.status !== "expired") {
      await this.sync();
      if (this.dirty) throw new ApiError(409);
    }
    if (this.status !== "expired" || remove) {
      await request(remove ? "delete" : "logout", "POST", {}, this.user);
    }
    if (remove || !this.dirty) {
      for (let v = ARCHIVE_VERSION; v >= 1; v--) store(storageKey(this.user,v), null);
    }
    if (read<User>(lastPlayer)?.id === this.user.id) store(lastPlayer, null);
  }
}
