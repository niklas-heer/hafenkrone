import type { GameState } from "./engine/types.ts";
import type { PlayEventName } from "./site-events.ts";

/** Seconds without input before play stops counting as active. Playtest recordings use the same limit. */
const IDLE = 60_000;
const MINUTES = [5, 15, 30, 60] as const;
/** Active play after which the next visit may ask why it ended. */
const LONG_GAME = 10 * 60_000;
const RESIDENTS = [50, 100, 200] as const;

/** Progress read from the game state. A later sample with a higher value means something just happened. */
function progress(s: GameState) {
  return {
    step: s.stats.harborStage ?? 0,
    peak: s.stats.peakPopulation,
    festival: s.stats.festivals ?? 0,
    trade: s.stats.tradesCompleted,
    order: s.stats.contractsCompleted ?? 0,
    ship: s.shipping?.ships.length ?? 0,
    council: Object.values(s.neighborhood?.picks ?? {}).reduce((n, picks) => n + picks.length, 0),
    honor: Object.keys(s.story?.honors ?? {}).length,
  };
}
const COUNTED = ["festival", "trade", "order", "ship", "council", "honor"] as const;

export interface Scene {
  state: GameState;
  /** The island is open in the foreground. */
  playing: boolean;
}

/**
 * Turns play into a few coarse, anonymous milestones. It keeps its numbers in memory for this page
 * load only and never reads or writes device storage.
 */
export class Pulse {
  private active = 0;
  private clock?: number;
  private input = -Infinity;
  private town?: { seed: number; tick: number; at: ReturnType<typeof progress> };

  constructor(
    private emit: (event: PlayEventName) => void,
    private context: () => PlayEventName[],
    private longGame = () => {},
  ) {}

  touch(now: number) {
    this.input = now;
  }

  step(now: number, { state, playing }: Scene) {
    const before = this.clock ?? now;
    this.clock = now;
    if (!playing) return;
    const at = progress(state);
    const last = this.town;
    this.town = { seed: state.seed, tick: state.tick, at };
    if (!last) for (const event of this.context()) this.emit(event);
    if (state.expedition && last?.seed !== state.seed) this.emit("campaign");

    const previous = this.active;
    this.active += Math.max(0, Math.min(this.input + IDLE, now) - before);
    for (const m of MINUTES) if (previous < m * 60_000 && this.active >= m * 60_000) this.emit(`minutes${m}`);
    if (previous < LONG_GAME && this.active >= LONG_GAME) this.longGame();

    // Another island or an earlier save starts a new comparison. Its old progress is not today's.
    if (!last || last.seed !== state.seed || state.tick < last.tick) return;
    for (let step = last.at.step + 1; step <= Math.min(5, at.step); step++)
      this.emit(`step${step as 1 | 2 | 3 | 4 | 5}`);
    for (const n of RESIDENTS) if (last.at.peak < n && at.peak >= n) this.emit(`residents${n}`);
    for (const key of COUNTED) if (at[key] > last.at[key]) this.emit(key);
  }
}

export function watchPlay(
  scene: () => Scene,
  emit: (event: PlayEventName) => void,
  context: () => PlayEventName[],
  longGame: () => void,
) {
  const pulse = new Pulse(emit, context, longGame);
  const touch = () => pulse.touch(performance.now());
  document.addEventListener("pointerdown", touch, true);
  document.addEventListener("keydown", touch, true);
  const failed = () => { if (scene().playing) emit("error"); };
  window.addEventListener("error", failed);
  document.querySelector("canvas")?.addEventListener("webglcontextlost", failed);
  setInterval(() => pulse.step(performance.now(), scene()), 1000);
}
