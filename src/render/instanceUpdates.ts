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

const STEP = 0.8;
const STEPS = 2;
/** Steady windows before detail returns. */
const RECOVERY = 8;

/** Change only the 3D framebuffer. Touch coordinates, picking and the HUD
 * stay in CSS pixels. A long recovery window prevents rapid resizing. A display
 * that has shown more than 100 frames a second is held to that pace. */
export class IslandResolution {
  private frames = 0;
  private late = 0;
  private elapsed = 0;
  private stable = 0;
  private level = 0;
  private trial?: { late: number; elapsed: number };
  private backoff = 0;
  private retryWindows = 20;
  private quick = 0;
  private fast = false;
  private recovery = RECOVERY;
  private sinceRaise = Infinity;

  constructor(readonly ceiling: number) {}

  get ratio() {
    return this.ceiling * STEP ** this.level;
  }

  sample(dt: number) {
    if (dt <= 0) return;
    if (dt < 10) this.quick++;
    if (dt > (this.fast ? 12 : 24)) this.late++;
    this.elapsed += dt;
    if (++this.frames < 90) return;
    const before = this.ratio;
    const { late, elapsed } = this;
    const quick = this.quick;
    this.frames = this.late = this.elapsed = this.quick = 0;
    this.sinceRaise++;
    if (!this.fast && quick >= 45) {
      // This window was judged by the slower pace. Start again with the right one.
      this.fast = true;
      this.trial = undefined;
      return;
    }
    this.stable = late <= 2 ? this.stable + 1 : 0;

    // A fixed refresh cap or CPU bottleneck can keep frames slow at every
    // resolution. Undo a failed trial and wait before trying again.
    if (this.trial) {
      const helped = late < this.trial.late * 0.8 || elapsed < this.trial.elapsed * 0.9;
      this.trial = undefined;
      if (!helped) {
        this.level--;
        this.backoff = this.retryWindows;
        this.retryWindows = Math.min(160, this.retryWindows * 2);
        return this.ratio;
      }
      this.retryWindows = 20;
    }
    if (this.backoff) this.backoff--;
    if (!this.backoff && late >= 24 && this.level < STEPS) {
      this.trial = { late, elapsed };
      this.level++;
      // Full detail was too much again: wait longer before the next attempt.
      if (this.sinceRaise <= 3) this.recovery = Math.min(128, this.recovery * 2);
    } else if (this.stable >= this.recovery && this.level > 0) {
      this.level--;
      this.stable = this.sinceRaise = 0;
    }
    if (this.ratio !== before) return this.ratio;
  }
}
