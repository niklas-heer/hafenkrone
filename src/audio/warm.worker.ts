import { renderCoast } from "./coast.ts";
import { renderSfx, SFX_SAMPLE_RATE, type SfxName } from "./sfx.ts";

export type WarmRequest = { coast: number } | { effect: SfxName; variant?: number };

self.onmessage = ({ data }: MessageEvent<WarmRequest>) => {
  if ("coast" in data) {
    const pcm = renderCoast(data.coast);
    self.postMessage(pcm, { transfer: [pcm.surf.buffer, pcm.left.buffer, pcm.right.buffer] });
  } else {
    const pcm = renderSfx(data.effect, SFX_SAMPLE_RATE, (data.variant ?? 0) + 1);
    self.postMessage({ data: pcm, sampleRate: SFX_SAMPLE_RATE }, { transfer: [pcm.buffer] });
  }
};
