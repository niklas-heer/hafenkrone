import type { BufferAttribute } from "#island-scene";

/** Only the first count instances participate in this draw, even when the pool has spare capacity. */
export function uploadActive(attribute: BufferAttribute, count: number) {
  if (!count) return;
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}

/** Limit the fill cost on large touch screens while retaining sharp HTML controls. */
export function islandPixelRatio(width:number, height:number, ratio:number, touch:boolean) {
  const max = touch ? Math.max(1, Math.sqrt(3_000_000 / Math.max(1,width*height))) : 2;
  return Math.min(ratio || 1, 2, max);
}

/** Change only the 3D framebuffer. Touch coordinates, picking and the HUD
 * stay in CSS pixels. A long recovery window prevents rapid resizing. */
export class IslandResolution {
  private frames = 0;
  private late = 0;
  private elapsed = 0;
  private stable = 0;
  private level = 0;
  private trial?: { late: number; elapsed: number };
  private backoff = 0;
  private retryWindows = 20;

  constructor(readonly ceiling: number) {}

  get ratio() {
    const ratio = this.ceiling - this.level * 0.375;
    return this.level > 0 && ratio < 1.08 ? 1 : ratio;
  }

  sample(dt: number) {
    if (this.ceiling <= 1 || dt <= 0) return;
    if (dt > 24) this.late++;
    this.elapsed += dt;
    if (++this.frames < 90) return;
    const before = this.ratio;
    const { late, elapsed } = this;
    this.frames = this.late = this.elapsed = 0;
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
    if (!this.backoff && late >= 24 && before > 1) {
      this.trial = { late, elapsed };
      this.level++;
    } else if (this.stable >= 8 && this.level > 0) {
      this.level--;
      this.stable = 0;
    }
    if (this.ratio !== before) return this.ratio;
  }
}
