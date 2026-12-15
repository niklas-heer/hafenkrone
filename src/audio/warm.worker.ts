import { INSTRUMENTS, type InstrumentName } from "./instruments.ts";
import { renderSfx, SFX_SAMPLE_RATE, type SfxName } from "./sfx.ts";

export type WarmRequest = { effect: SfxName } | { note: string };

self.onmessage = ({ data }: MessageEvent<WarmRequest>) => {
  if ("effect" in data) {
    const pcm = renderSfx(data.effect, SFX_SAMPLE_RATE, 1);
    self.postMessage({ data: pcm, sampleRate: SFX_SAMPLE_RATE }, { transfer: [pcm.buffer] });
  } else {
    const [instrument, root] = data.note.split(":") as [InstrumentName, string];
    const spec = INSTRUMENTS[instrument];
    const sample = spec.render(Number(root), spec.sampleRate, 1);
    self.postMessage(sample, { transfer: [sample.data.buffer] });
  }
};
