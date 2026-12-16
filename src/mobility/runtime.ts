import { Mobility } from "../engine/mobility.ts";
import { clock } from "../engine/traffic.ts";
import type { GameState } from "../engine/types.ts";
import { planKey, planTown, planTownSync } from "./planner.ts";
import type { Day, StreetFrame } from "./types.ts";

// Each simulation step needs a matching plan. The renderer can finish the
// previous step's movements while the worker is preparing its replacement.
export class StreetRuntime {
  private state?: GameState;
  private version?: number;
  private pending?: AbortController;
  private nextDay?: Day;
  private installedAt = -1;
  private failed = false;
  private checkedTick = -1;
  day?: Day;
  economy?: Mobility;

  private readonly purchased = (id: number) => {
    const row = this.day!.routines;
    return !!this.economy!.sales.get(row[id*10]! * 32 + row[id*10+3]!)?.item;
  };

  private readonly invalidate: () => void;
  constructor(invalidate: () => void) {
    this.invalidate = invalidate;
  }

  get planning() { return !!this.pending; }

  private install(state: GameState, day: Day) {
    const economy = this.economy ?? new Mobility(state);
    economy.plan(day);
    this.economy = economy;
    this.day = day;
    this.installedAt = state.tick;
  }

  // Keep the walker's schedule, the cart movements and the inspector on the
  // same plan for the whole interval, even if the worker answers halfway in.
  beginStep() {
    if (this.pending) throw new Error("Cannot advance while planning routes");
    if (this.nextDay) {
      this.install(this.state!, this.nextDay);
      this.nextDay = undefined;
    }
    return this.economy;
  }

  prepare(state: GameState, sync = false, edited = true) {
    if (this.state !== state) {
      this.pending?.abort();
      this.pending = undefined;
      this.economy?.traffic.dispose();
      this.state = state;
      this.version = this.day = this.economy = undefined;
      this.failed = false;
    } else if (!edited && this.checkedTick === state.tick && !sync) return;
    this.checkedTick = state.tick;
    const key = planKey(state);
    if (this.version === key && !(sync && this.pending)) return;
    this.version = key;
    this.nextDay = undefined;
    this.pending?.abort();
    this.pending = undefined;
    const accept = (day: Day) => {
      if (!sync && !edited && this.day && state.tick > this.installedAt) {
        this.nextDay = day;
        return;
      }
      this.install(state, day);
      this.invalidate();
    };
    // Explicit lab steps run in a single JS turn. Use the same planner there
    // and in browsers that cannot start a dedicated worker.
    const immediate = () => {
      try {
        accept(planTownSync(state));
      } catch (error) {
        this.economy?.traffic.dispose();
        this.day = this.economy = undefined;
        console.warn("Street planner unavailable", error);
        this.invalidate();
      }
    };
    if (sync || this.failed) return immediate();
    const task = this.pending = new AbortController();
    const timeout = setTimeout(() => {
      if (this.pending !== task) return;
      task.abort();
      this.failed = true;
      this.pending = undefined;
      immediate();
    }, 10000);
    task.signal.addEventListener("abort", () => clearTimeout(timeout), {once:true});
    planTown(state, task.signal).then(day => {
      if (this.pending === task) accept(day);
    }).catch(() => {
      if (this.pending !== task) return;
      this.failed = true;
      immediate();
    }).finally(() => {
      clearTimeout(timeout);
      if (this.pending === task) this.pending = undefined;
    });
  }

  services(state: GameState) {
    this.prepare(state, true);
    return this.beginStep();
  }

  frame(state: GameState, fraction: number): StreetFrame | null {
    if (!this.day || !this.economy || state !== this.state) return null;
    const hasMotion = state.tick > this.installedAt;
    const time = clock(state.tick - (hasMotion ? 1 - fraction : 0));
    const slot = Math.floor(time);
    return {
      walkers: this.day.frames[slot]!,
      fraction: time - slot,
      carts: hasMotion ? this.economy.traffic.moving : undefined,
      cartFraction: fraction,
      routines: this.day.routines,
      purchased: this.purchased,
      slot,
    };
  }
}
