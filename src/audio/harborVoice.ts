import { language, type Language } from "../i18n/locale.ts";
import { NarrationDirector, type NarrationPick } from "./narration.ts";

export type Greeting = "welcome" | "return" | "voyage";

/** The same paths are precached by the service worker for an offline island. */
export function clipPath({ event, index }: NarrationPick, locale: Language = language): string {
  return `voice/${locale}/${event}-${index}.mp3`;
}

/** One short, dry voice over a gently lowered island mix. Never queue decoded audio. */
export class HarborVoice {
  private readonly director = new NarrationDirector();
  private request?: AbortController;
  private source?: AudioBufferSourceNode;
  private quietUntil = 0;

  constructor(
    private readonly ctx: AudioContext,
    private readonly output: GainNode,
    private readonly background: GainNode,
  ) {}

  offer(codes: readonly string[], now: number): void {
    this.director.offer(codes, now);
  }

  update(now: number): void {
    if (this.request || this.source || now < this.quietUntil || this.ctx.state !== "running") return;
    const pick = this.director.take(now);
    if (pick) void this.play(pick);
  }

  preview(): void {
    if (this.source || this.request) return;
    void this.play({ event: "welcome", index: 0 });
  }

  reset(): void {
    this.stop();
    this.director.reset();
  }

  /** Interrupt playback without losing variant order or repeating recent announcements. */
  stop(): void {
    this.director.discardPending();
    this.request?.abort();
    this.request = undefined;
    if (this.source) {
      this.source.onended = null;
      this.source.stop();
      this.source.disconnect();
      this.source = undefined;
      this.fadeTo(1);
    }
    this.quietUntil = 0;
  }

  private fadeTo(level: number): void {
    const gain = this.background.gain;
    const now = this.ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(level, now + (level === 1 ? 0.45 : 0.12));
  }

  private async play(pick: NarrationPick): Promise<void> {
    const request = new AbortController();
    this.request = request;
    const timeout = setTimeout(() => request.abort(), 5000);
    try {
      const response = await fetch(import.meta.env.BASE_URL + clipPath(pick), { signal: request.signal });
      if (!response.ok) return;
      const buffer = await this.ctx.decodeAudioData(await response.arrayBuffer());
      // An island switch or mute can happen while decodeAudioData is in flight.
      if (request.signal.aborted || this.ctx.state !== "running") return;
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.output);
      source.onended = () => {
        source.disconnect();
        if (this.source !== source) return;
        this.source = undefined;
        this.quietUntil = performance.now() + 1200;
        this.fadeTo(1);
      };
      source.start(this.ctx.currentTime + 0.12);
      this.source = source;
      this.fadeTo(0.46);
    } catch {
      // Speech is optional. Notices remain on screen if a download or decoder fails.
    } finally {
      clearTimeout(timeout);
      if (this.request === request) this.request = undefined;
    }
  }
}
