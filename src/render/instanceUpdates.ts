import type { BufferAttribute } from "#island-scene";

/** Only the first count instances participate in this draw, even when the pool has spare capacity. */
export function uploadActive(attribute: BufferAttribute, count: number) {
  if (!count) return;
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}

/** Pixels of the canvas per CSS pixel. Large dense screens stay below their own
 * count. Nobody sees the difference, and every frame costs up to half as much. */
export function islandPixelRatio(width: number, height: number, ratio: number) {
  const max = Math.max(1, Math.sqrt(4_500_000 / Math.max(1, width * height)));
  return Math.min(ratio || 1, 2, max);
}

/** Below this many pixels the scene is drawn in full. */
const SCENE_PIXELS = 1_200_000;

/** Pixels of the drawn scene per CSS pixel. Larger canvases get fewer than they
 * have, and the renderer rebuilds the edges at full size. Dense displays hide
 * more of the difference, so they go lower. */
export function scenePixelRatio(width: number, height: number, canvas: number) {
  const area = Math.max(1, width * height) * canvas * canvas;
  return canvas * Math.min(1, Math.max(canvas >= 1.5 ? 0.6 : 0.7, Math.sqrt(SCENE_PIXELS / area)));
}

export const MAX_QUALITY_LEVEL = 5;

/** The scene never drops below this many pixels per CSS pixel. */
export const MIN_SCENE_RATIO = 0.64;

export interface QualityProfile {
  /** 0 = full detail, 1..2 = reduced effects, 3..5 = reduced effects and resolution. */
  readonly level: number;
  /** Multiplier applied to scene ceiling pixel ratio (1.0 while only effects are trimmed). */
  readonly sceneScale: number;
  /** Output canvas the scene is enlarged into: "full" keeps canvasRatio, "css" caps at one pixel per CSS pixel. */
  readonly canvasMode: "full" | "css";
  /** Ambient occlusion passes (WebGPU). */
  readonly ao: boolean;
  /** HDR bloom pyramid passes. */
  readonly bloom: boolean;
  /** Coastal reflection mirror pass. */
  readonly mirror: boolean;
  /** Grass and wildflower density multiplier (0..1). */
  readonly grassScale: number;
  /** Post-pass edge smoothing for single-sampled displays. */
  readonly edges: boolean;
  /** Shadows may lag this many milliseconds of display time (0 = default pace). */
  readonly shadowIntervalMs: number;
  /** Minimum seconds between sea-wave spectrum updates. */
  readonly waveIntervalSec: number;
  /** Budget multiplier for articulated close-up character rigs (0 = compact GPU crowd only). */
  readonly detailCharacters: number;
}

/**
 * Progressive quality ladder: expensive GPU/CPU effects drop first (levels 1-2)
 * while preserving full resolution, then resolution and detail rigs step down
 * (levels 3-5) so even a tablet running at 6 fps reaches a smooth cadence.
 */
export const QUALITY_PROFILES: readonly QualityProfile[] = [
  { level: 0, sceneScale: 1.0, canvasMode: "full", ao: true, bloom: true, mirror: true, grassScale: 1.0, edges: true, shadowIntervalMs: 0, waveIntervalSec: 1 / 70, detailCharacters: 1.0 },
  { level: 1, sceneScale: 1.0, canvasMode: "full", ao: false, bloom: false, mirror: false, grassScale: 0.45, edges: true, shadowIntervalMs: 0, waveIntervalSec: 1 / 20, detailCharacters: 0.5 },
  { level: 2, sceneScale: 1.0, canvasMode: "full", ao: false, bloom: false, mirror: false, grassScale: 0.0, edges: false, shadowIntervalMs: 130, waveIntervalSec: 1 / 12, detailCharacters: 0.0 },
  { level: 3, sceneScale: 0.8, canvasMode: "css", ao: false, bloom: false, mirror: false, grassScale: 0.0, edges: false, shadowIntervalMs: 130, waveIntervalSec: 1 / 12, detailCharacters: 0.0 },
  { level: 4, sceneScale: 0.64, canvasMode: "css", ao: false, bloom: false, mirror: false, grassScale: 0.0, edges: false, shadowIntervalMs: 200, waveIntervalSec: 1 / 10, detailCharacters: 0.0 },
  { level: 5, sceneScale: 0.5, canvasMode: "css", ao: false, bloom: false, mirror: false, grassScale: 0.0, edges: false, shadowIntervalMs: 400, waveIntervalSec: 1 / 6, detailCharacters: 0.0 },
];

/** Target evaluation window in real milliseconds so slow devices adapt within ~2 seconds. */
const WINDOW_MS = 1800;
const MIN_WINDOW_FRAMES = 4;
const HARD_WINDOW_MS = 3000;
const HARD_MIN_FRAMES = 2;
/** Steady windows before detail restores by one step (~11 seconds at 1.8 s/window). */
const RECOVERY = 6;
const INITIAL_RETRY_WINDOWS = 15;
const MAX_RETRY_WINDOWS = 80;
/** Average frame time (ms) considered severely slow: jump straight past partial effect trim. */
const SEVERE_FRAME_MS = 80;
/** Windows with hardly a fast frame before a 120 Hz display counts as slowed down to 60 Hz. */
const SLOWED_WINDOWS = 4;
/** Average frame times that look like a display held at 30 Hz. */
const HELD_MIN_MS = 30;
const HELD_MAX_MS = 36.7;
/** Windows at a held 30 Hz before one step of detail is tried again (~36 seconds). */
const PROBE_WINDOWS = 20;
const MAX_PROBE_WINDOWS = 160;

/**
 * Adaptive quality and resolution controller driven by uncapped real frame times.
 * Measures in wall-clock windows (~1.8 s) rather than fixed frame counts so a 6 fps
 * device reacts within two seconds instead of fifteen. Lowers expensive effects first
 * and resolution second, undoes ineffective reductions on fixed refresh caps, and
 * restores detail gradually without flicker.
 */
export class IslandResolution {
  private frames = 0;
  private late = 0;
  private elapsed = 0;
  private stable = 0;
  private _level = 0;
  private trial?: { fromLevel: number; lateRate: number; meanDt: number; triedResolution: boolean };
  private backoff = 0;
  /** Pace at which less detail did not help. */
  private failedDt = Infinity;
  private retryWindows = INITIAL_RETRY_WINDOWS;
  private quick = 0;
  private fast = false;
  private recovery = RECOVERY;
  private sinceRaise = Infinity;
  private slowed = 0;
  private held = 0;
  private probeWindows = PROBE_WINDOWS;
  private probe?: { fromLevel: number; meanDt: number };

  constructor(readonly ceiling: number) {}

  get level(): number {
    return this._level;
  }

  get profile(): QualityProfile {
    return QUALITY_PROFILES[this._level]!;
  }

  get ratio(): number {
    return Math.max(Math.min(this.ceiling, MIN_SCENE_RATIO), this.ceiling * this.profile.sceneScale);
  }

  sample(dt: number): number | undefined {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (dt < 10) this.quick++;
    if (dt > (this.fast ? 12 : 24)) this.late++;
    this.elapsed += dt;
    this.frames++;
    if (
      !(this.elapsed >= WINDOW_MS && this.frames >= MIN_WINDOW_FRAMES) &&
      !(this.elapsed >= HARD_WINDOW_MS && this.frames >= HARD_MIN_FRAMES)
    ) {
      return;
    }

    const beforeLevel = this._level;
    const { frames, late, elapsed, quick } = this;
    this.frames = this.late = this.elapsed = this.quick = 0;
    this.sinceRaise++;

    if (!this.fast && frames >= 30 && quick >= Math.ceil(frames * 0.5)) {
      // This window was judged by the slower 60 Hz pace. Start again at 120 Hz.
      this.fast = true;
      this.trial = undefined;
      return;
    }

    // Battery saving can slow the display itself. Judge it by its new pace then.
    this.slowed = this.fast && quick <= frames * 0.05 ? this.slowed + 1 : 0;
    if (this.slowed >= SLOWED_WINDOWS) {
      this.fast = false;
      this.slowed = 0;
      this.trial = undefined;
      return;
    }

    const lateRate = late / frames;
    const meanDt = elapsed / frames;

    // Did the step back up cost speed? Then take it back and wait longer next time.
    if (this.probe) {
      const { fromLevel, meanDt: before } = this.probe;
      this.probe = undefined;
      if (meanDt > before * 1.07) {
        this._level = fromLevel;
        this.probeWindows = Math.min(MAX_PROBE_WINDOWS, this.probeWindows * 2);
        return this.ratio;
      }
      this.probeWindows = PROBE_WINDOWS;
      // The level below was no faster, so leave time for the next step up.
      this.backoff = PROBE_WINDOWS + 1;
      this.failedDt = meanDt;
    }
    // A display held at 30 Hz never looks stable at 60 Hz, even with work to
    // spare. Try one more step of detail now and then.
    this.held = this._level > 0 && !this.trial && meanDt >= HELD_MIN_MS && meanDt <= HELD_MAX_MS ? this.held + 1 : 0;
    if (this.held >= this.probeWindows) {
      this.held = 0;
      this.probe = { fromLevel: this._level, meanDt };
      this._level--;
      return this.ratio;
    }
    const isSlow = lateRate >= 0.25;
    const isStable = lateRate <= 0.03 && meanDt <= (this.fast ? 11 : 21);
    this.stable = isStable ? this.stable + 1 : 0;

    // Verify whether the last step actually reduced frame time. A fixed refresh cap
    // (such as a 30 Hz power-saving display) leaves frame intervals unchanged and
    // should keep full detail. When severely slow (>= 50 ms), test at least one
    // resolution step before concluding that rendering reductions cannot help.
    if (this.trial) {
      const helped = lateRate < this.trial.lateRate * 0.85 || meanDt < this.trial.meanDt * 0.93;
      if (!helped && isSlow && meanDt > this.trial.meanDt * 1.15 && this._level < MAX_QUALITY_LEVEL) {
        // Much slower despite less detail: a town loaded or the view changed during
        // the first window, so its pace says nothing. Compare from here instead.
        this._level = meanDt >= 50 ? Math.max(3, this._level + 1) : this._level + 1;
        this.trial = { ...this.trial, lateRate, meanDt, triedResolution: this._level >= 3 };
        return this.ratio;
      }
      if (!helped) {
        if (this._level < 3 && isSlow && meanDt >= 50 && !this.trial.triedResolution) {
          this._level = 3;
          this.trial.triedResolution = true;
          return this.ratio;
        }
        this._level = this.trial.fromLevel;
        this.trial = undefined;
        this.backoff = this.retryWindows;
        this.failedDt = meanDt;
        this.retryWindows = Math.min(MAX_RETRY_WINDOWS, this.retryWindows * 2);
        return this._level !== beforeLevel ? this.ratio : undefined;
      }
      this.trial = undefined;
      this.retryWindows = INITIAL_RETRY_WINDOWS;
    }

    // Far slower than when less detail failed to help: a heavier town, so ask again now.
    if (this.backoff && isSlow && meanDt > this.failedDt * 1.5) {
      this.backoff = 0;
      this.retryWindows = INITIAL_RETRY_WINDOWS;
    }
    if (this.backoff) this.backoff--;
    if (!this.backoff && isSlow && this._level < MAX_QUALITY_LEVEL) {
      this.trial = { fromLevel: this._level, lateRate, meanDt, triedResolution: this._level >= 3 };
      if (this._level === 0 && meanDt >= SEVERE_FRAME_MS) {
        this._level = 2;
      } else {
        this._level = Math.min(MAX_QUALITY_LEVEL, this._level + 1);
      }
      // Detail proved too heavy right after a raise: wait longer before trying again.
      if (this.sinceRaise <= 3) this.recovery = Math.min(64, this.recovery * 2);
    } else if (this.stable >= this.recovery && this._level > 0) {
      this._level--;
      this.stable = this.sinceRaise = 0;
    }

    if (this._level !== beforeLevel) return this.ratio;
  }
}
