import { encodeArchive, startArchive } from "../account/archive.ts";
import type { User } from "../account/profile.ts";
import type { GameState, GridPos } from "../engine/types.ts";
import { gameData } from "./world.ts";
import { PlaySession } from "./session.ts";
import type { Action, Input, Packet } from "./types.ts";

interface View {
  user: User | null;
  state: GameState;
  foreground: boolean;
  running: boolean;
  title: boolean;
  tutorial: boolean;
}
interface Grant {
  token: string;
  worlds: boolean;
  deleting?: boolean;
}
const prefix = "hafenkrone.recording.v1.";
const storageKey = (user: User | null) => prefix + (user?.id ?? "guest");
const clock = () => Math.floor(performance.now());
function read(key: string): Grant | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null");
    return typeof value?.token === "string" && /^[0-9a-f]{64}$/.test(value.token) && typeof value.worlds === "boolean"
      ? value
      : null;
  } catch {
    return null;
  }
}
async function post(token: string, user: User | null, body: unknown, world = false, keepalive = false) {
  const res = await fetch(world ? "/api/recording/world" : "/api/recording", {
    method: "POST",
    cache: "no-store",
    keepalive,
    headers: {
      "Content-Type": "application/json",
      "X-Hafenkrone-Recorder": token,
      ...(user ? { "X-Hafenkrone-User": user.id } : {}),
    },
    signal: AbortSignal.timeout(12000),
    body: JSON.stringify(body),
  });
  return res.ok && res.headers.get("content-type")?.includes("application/json") ? 200 : res.ok ? 503 : res.status;
}
const bundle = import.meta.url.match(/\/index-([\w-]+)\.js/)?.[1] ?? "local";
function layout() {
  if (innerWidth <= 580 || innerHeight <= 580) return "phone";
  return innerWidth < innerHeight ? "portrait" : matchMedia("(pointer:coarse)").matches ? "landscape" : "desktop";
}

// A test contains the active town only. No account, named saves, other islands,
// text fields or advisor messages travel with it.
export function captureTown(s: GameState) {
  const raw = encodeArchive(startArchive({ ...s, notices: [] }));
  if (!gameData(JSON.parse(raw))) throw Error("Unsupported world data");
  return raw;
}
export class Recorder extends EventTarget {
  private key = "";
  private grant: Grant | null = null;
  private session?: PlaySession;
  private retry?: Packet;
  private lastAttempt = 0;
  private lastWorld = -Infinity;
  private lastInput: Input = "system";
  private hiddenAt?: number;
  private lastWheel = -Infinity;
  private pending = false;
  private flushAgain = false;
  private stage = 0;
  private festivals = 0;
  private lesson = false;
  private generation = 0;
  private account: User | null = null;
  constructor(private view: () => View) {
    super();
    this.switchSlot();
    window.addEventListener("storage", (e) => {
      if (e.key === this.key || e.key === null) this.switchSlot();
    });
    window.addEventListener("online", () => {
      void this.retryDeletion();
      void this.flush();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.tick();
        this.hiddenAt = clock();
        this.system("hidden");
        void this.flush(true);
      } else {
        if (this.hiddenAt !== undefined && clock() - this.hiddenAt > 30 * 60000) this.reset();
        this.hiddenAt = undefined;
        this.tick();
        this.system("return");
      }
    });
    window.addEventListener("pagehide", () => {
      this.system("end");
      void this.flush(true);
    });
    window.addEventListener("pageshow", (e) => {
      if (e.persisted) {
        this.reset();
        this.tick();
      }
    });
    document.addEventListener(
      "pointerdown",
      (e) => {
        this.input(e.pointerType === "touch" ? "touch" : e.pointerType === "pen" ? "pen" : "mouse");
      },
      true,
    );
    document.addEventListener("keydown", () => this.input("keyboard"), true);
    window.addEventListener("error", () => {
      if (this.view().foreground) this.system("error", "runtime");
    });
    document.querySelector("canvas")?.addEventListener("webglcontextlost", () => this.system("error", "renderer"));
    setInterval(() => {
      this.tick();
      if (this.session && !document.hidden && this.view().foreground && clock() - this.lastAttempt >= 15000)
        void this.flush();
    }, 1000);
  }
  private input(kind: Input) {
    this.lastInput = kind;
    if (!this.session || !this.view().foreground) return;
    this.advance();
    this.session.input();
  }
  private reset() {
    this.generation++;
    this.session = undefined;
    this.retry = undefined;
    this.lastWorld = -Infinity;
    this.lastAttempt = 0;
    this.pending = false;
    this.flushAgain = false;
    this.hiddenAt = undefined;
    this.lastInput = "system";
  }
  forgetDeletedAccount(id: string) {
    try {
      localStorage.removeItem(prefix + id);
    } catch {
      /* The server already deleted this grant. */
    }
    if (this.account?.id === id) this.switchSlot();
  }
  switchSlot() {
    this.reset();
    this.account = this.view().user;
    this.key = storageKey(this.account);
    this.grant = read(this.key);
    this.badge();
    void this.retryDeletion();
  }
  get enabled() {
    return !!this.grant && !this.grant.deleting;
  }
  get worlds() {
    return this.enabled && !!this.grant?.worlds;
  }
  get deleting() {
    return !!this.grant?.deleting;
  }
  private badge() {
    document.body.classList.toggle("recording", this.enabled);
    this.dispatchEvent(new Event("change"));
  }
  async join(worlds: boolean) {
    if (this.grant) throw Error("Existing grant");
    const key = this.key;
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (v) => v.toString(16).padStart(2, "0")).join(
      "",
    );
    if ((await post(token, this.account, { op: "join", worlds })) !== 200) throw Error("Join failed");
    try {
      if (key !== this.key || read(key)) throw Error("Slot changed");
      localStorage.setItem(key, JSON.stringify({ token, worlds }));
    } catch (error) {
      void post(token, null, { op: "stop" }).catch(() => {});
      throw error;
    }
    this.switchSlot();
    this.tick();
  }
  async stop() {
    if (!this.grant) return;
    this.reset();
    this.grant.deleting = true;
    this.badge();
    try {
      localStorage.setItem(this.key, JSON.stringify(this.grant));
    } catch {
      localStorage.removeItem(this.key);
    }
    if (!(await this.retryDeletion())) throw Error("Pending deletion");
  }
  private async retryDeletion() {
    const grant = this.grant,
      key = this.key;
    if (!grant?.deleting) return true;
    try {
      if ((await post(grant.token, null, { op: "stop" })) !== 200) return false;
      if (read(key)?.token === grant.token) localStorage.removeItem(key);
      if (this.grant === grant) this.switchSlot();
      return true;
    } catch {
      return false;
    }
  }
  private advance() {
    const v = this.view();
    this.session?.advance(clock(), !document.hidden && v.foreground, v.running);
  }
  tick() {
    const v = this.view();
    if (this.account?.id !== v.user?.id) this.switchSlot();
    if (!this.enabled) return;
    const now = clock();
    if (this.session && (v.title || now - this.session.start >= 47 * 3600000)) {
      this.system("end");
      void this.flush(true);
      this.reset();
    }
    const stage = v.state.stats.harborStage ?? 0,
      festivals = v.state.stats.festivals ?? 0;
    if (!this.session && v.foreground && !document.hidden && !v.title) {
      this.session = new PlaySession(now, layout(), bundle);
      this.stage = stage;
      this.festivals = festivals;
      this.lesson = v.tutorial;
      this.system("start", v.tutorial ? "tutorial" : "play", stage);
      if (v.tutorial) this.system("tutorial");
      this.lastAttempt = now;
      // Defer the first sample until after the opening frame.
      const generation = this.generation;
      setTimeout(() => {
        if (generation === this.generation) void this.flush();
      }, 1500);
    }
    this.advance();
    if (!this.session || !v.foreground) return;
    if (stage !== this.stage) this.system("stage", undefined, stage);
    if (festivals > this.festivals) this.system("festival", undefined, festivals);
    if (v.tutorial && !this.lesson) this.system("tutorial");
    this.stage = stage;
    this.festivals = festivals;
    this.lesson = v.tutorial;
  }
  private system(action: Action, target?: string, value?: number) {
    if (!this.session) return;
    this.advance();
    this.session.note(this.view().state.tick, action, "system", target, undefined, value);
  }
  event(action: Action, target?: string, pos?: GridPos, value?: number) {
    if (!this.enabled || !this.view().foreground || document.hidden) return;
    if (!this.session || this.account?.id !== this.view().user?.id) this.tick();
    if (!this.session) return;
    this.advance();
    if (action === "zoom") {
      if (clock() - this.lastWheel < 500) return;
      this.lastWheel = clock();
    }
    this.session.note(this.view().state.tick, action, this.lastInput, target, pos, value);
    if (this.session.queued >= 60 && clock() - this.lastAttempt > 4000) void this.flush();
  }
  async sendNow() {
    if (!this.enabled || !this.session || this.pending) return false;
    return this.flush(false, true);
  }
  get canSend() {
    return !!this.session && this.enabled && !this.pending;
  }
  private async flush(leaving = false, forceWorld = false) {
    const session = this.session,
      grant = this.grant,
      generation = this.generation,
      user = this.account;
    if (!session || !this.enabled || !grant || navigator.onLine === false) return false;
    const view = this.view();
    if (user?.id !== view.user?.id) {
      this.switchSlot();
      return false;
    }
    if (!leaving && !forceWorld && (!view.foreground || document.hidden)) return false;
    if (this.pending) {
      if (leaving) this.flushAgain = true;
      return false;
    }
    const saved = read(this.key);
    if (saved?.token !== grant.token || saved.deleting) {
      this.switchSlot();
      return false;
    }
    this.advance();
    this.pending = true;
    this.lastAttempt = clock();
    try {
      const state = this.view().state;
      const packet = this.retry ?? session.packet(state);
      this.retry = packet;
      const status = await post(grant.token, user, packet, false, leaving);
      if (generation !== this.generation) return false;
      if (status === 403) {
        if (read(this.key)?.token === grant.token) localStorage.removeItem(this.key);
        this.switchSlot();
        return false;
      }
      if (status !== 200) return false;
      this.retry = undefined;
      if (
        !leaving &&
        grant.worlds &&
        (forceWorld || clock() - this.lastWorld >= 60000) &&
        this.view().state === state &&
        this.view().user?.id === user?.id &&
        (forceWorld || this.view().foreground)
      ) {
        const archive = captureTown(state);
        if ((await post(grant.token, user, { id: session.id, seq: packet.seq, archive }, true)) !== 200) return false;
        if (generation === this.generation) this.lastWorld = clock();
      }
      return true;
    } catch {
      return false;
    } finally {
      if (generation === this.generation) {
        this.pending = false;
        this.dispatchEvent(new Event("ready"));
        if (this.flushAgain) {
          this.flushAgain = false;
          void this.flush(true);
        }
      }
    }
  }
}
