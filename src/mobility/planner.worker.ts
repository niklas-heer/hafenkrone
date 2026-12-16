import { runPlan, type PlanInput } from "./runPlan.ts";

self.onmessage = ({ data }: MessageEvent<PlanInput>) => {
  try {
    const day = runPlan(data);
    const transfer: ArrayBufferLike[] = [
      day.routines.buffer,
      day.counts.working.buffer,
      day.counts.shopping.buffer,
    ];
    for (const frame of day.frames) {
      if (frame.length) transfer.push(frame.buffer);
    }
    self.postMessage(day, { transfer: transfer as Transferable[] });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
