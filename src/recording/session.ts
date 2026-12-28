import type { GameState, GridPos } from "../engine/types.ts";
import type { Action, SessionStats, SessionPace, Packet, PlayEvent, Input } from "./types.ts";
import { isTarget } from "./targets.ts";

const passive = new Set<Action>(["hidden", "return", "end", "repeat", "undo", "stage", "festival", "error"]);
const reversals: Partial<Record<Action, Action>> = {
  close: "open",
  cancel: "preview",
  demolish: "place",
  resume: "pause",
  pause: "resume",
};

/** A monotonic clock, even across a system time change. Actions never carry DOM or keyboard content. */
export class PlaySession {
  private cursor: number;
  private recent: number;
  private visible = 0;
  private active = 0;
  private playing = 0;
  private foreground = true;
  private running = false;
  private seq = 0;
  private counts: SessionStats["counts"] = {};
  private last?: PlayEvent;
  private lastGesture?: PlayEvent;
  private pending: PlayEvent[] = [];
  constructor(
    readonly start: number,
    readonly layout: SessionStats["layout"],
    readonly build: string,
    readonly id = crypto.randomUUID(),
  ) {
    this.cursor = this.recent = start;
  }
  advance(now: number, foreground: boolean, running: boolean) {
    now = Math.max(now, this.cursor);
    const delta = now - this.cursor;
    if (this.foreground) {
      this.visible += delta;
      if (this.running) this.playing += delta;
      this.active += Math.max(0, Math.min(this.recent + 60000, now) - this.cursor);
    }
    this.cursor = now;
    this.foreground = foreground;
    this.running = running;
  }
  input() {
    this.recent = this.cursor;
  }
  private append(e: PlayEvent) {
    this.counts[e.action] = (this.counts[e.action] ?? 0) + 1;
    this.pending.push(e);
    // Keep game memory bounded during a long offline visit.
    if (this.pending.length > 320) this.pending.splice(0, 80);
  }
  note(tick: number, action: Action, input: Input, target?: string, pos?: GridPos, value?: number) {
    const at = this.cursor - this.start;
    const event: PlayEvent = { at, tick, action, input };
    if (isTarget(target)) event.target = target;
    if (
      pos &&
      Number.isInteger(pos.x) &&
      Number.isInteger(pos.y) &&
      pos.x >= 0 &&
      pos.y >= 0 &&
      pos.x <= 255 &&
      pos.y <= 255
    ) {
      event.x = pos.x;
      event.y = pos.y;
    }
    if (value !== undefined && Number.isSafeInteger(value) && Math.abs(value) <= 2147483647) event.value = value;
    const prev = this.lastGesture;
    // The merchant rules trade on their own. Keep them out of the last meaningful action.
    if (!passive.has(action) && !(action === "trade" && input === "system")) {
      if (input !== "system") this.input();
      if (
        prev &&
        at - prev.at <= 700 &&
        prev.action === action &&
        prev.target === event.target &&
        prev.x === event.x &&
        prev.y === event.y &&
        prev.value === event.value &&
        ["ground", "preview", "inspect", "reject", "select", "open", "hint"].includes(action)
      ) {
        this.append({ ...event, action: "repeat" });
      } else if (
        prev &&
        at - prev.at <= 1800 &&
        reversals[action] === prev.action &&
        event.target === prev.target &&
        (action !== "demolish" || (event.x === prev.x && event.y === prev.y))
      ) {
        this.append({ ...event, action: "undo" });
      }
      // An invalid map tap emits a preview and its rejection. Compare the next
      // tap with the preview, so one repeated tap produces exactly one marker.
      if (!(
        action === "reject" &&
        prev?.action === "preview" &&
        prev.x === event.x &&
        prev.y === event.y &&
        at - prev.at <= 50
      ))
        this.lastGesture = event;
      this.last = event;
    }
    this.append(event);
  }
  get queued() {
    return this.pending.length;
  }
  packet(s: GameState, pace?: SessionPace): Packet {
    return {
      version: 1,
      seq: ++this.seq,
      events: this.pending.splice(0, 80),
      stats: {
        id: this.id,
        elapsed: this.cursor - this.start,
        visible: this.visible,
        active: this.active,
        playing: this.playing,
        tick: s.tick,
        stage: s.stats.harborStage ?? 0,
        mode: s.mode ?? "legacy",
        layout: this.layout,
        build: this.build,
        population: s.buildings.reduce((n, b) => n + b.residents, 0),
        counts: { ...this.counts },
        last: this.last?.action ?? "start",
        lastTarget: this.last?.target,
        ...(pace ? { pace } : {}),
      },
    };
  }
}
