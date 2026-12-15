import type { BufferAttribute } from "three";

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
