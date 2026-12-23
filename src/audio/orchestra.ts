import type { InstrumentName } from "./instruments.ts";
import { MARK } from "./recordings.ts";

/** Recordings are stored at this rate. Decoding to it keeps an instrument near three megabytes. */
export const RECORDING_RATE = 32000;

export interface Player {
  buffer: AudioBuffer;
  /** Seconds by which this browser's decoder delays the sound. */
  shift: number;
}

/** The same paths are precached by the service worker for an offline island. */
export const instrumentPath = (name: InstrumentName): string => `music/${name}.mp3`;

/** Every file opens with a click at a known time, so its place shows what the decoder added or cut. */
export function decoderShift(data: Float32Array, sampleRate: number): number {
  const end = Math.min(data.length, Math.round(sampleRate * (MARK + 0.12)));
  let at = 0;
  for (let i = 0; i < end; i++) if (Math.abs(data[i]!) > Math.abs(data[at]!)) at = i;
  // The click is a half wave of 32 samples; its peak lies in the middle.
  return Math.abs(data[at] ?? 0) > 0.2 ? at / sampleRate - (MARK + 16 / RECORDING_RATE) : 0;
}

/**
 * Loads instruments when a piece calls for them and lets go of those the next piece does not
 * need, so a tablet never holds the whole orchestra decoded at once.
 */
export class Orchestra {
  private readonly players = new Map<InstrumentName, Promise<Player>>();
  private readonly ready = new Map<InstrumentName, Player>();

  constructor(private readonly ctx: BaseAudioContext) {}

  player(name: InstrumentName): Player | undefined {
    return this.ready.get(name);
  }

  /** Resolves once every named instrument can play. A failed download is tried again next time. */
  async seat(names: Iterable<InstrumentName>): Promise<void> {
    const wanted = new Set(names);
    for (const name of [...this.players.keys()]) if (!wanted.has(name)) this.dismiss(name);
    // One after the other: decoding must not compete with the island for every core.
    for (const name of wanted) {
      let player = this.players.get(name);
      if (!player) {
        player = this.load(name);
        this.players.set(name, player);
        player.then((p) => { if (this.players.get(name) === player) this.ready.set(name, p); }, () => this.dismiss(name));
      }
      await player;
    }
  }

  private dismiss(name: InstrumentName): void {
    this.players.delete(name);
    this.ready.delete(name);
  }

  private async load(name: InstrumentName): Promise<Player> {
    const response = await fetch(instrumentPath(name));
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    const decoder = typeof OfflineAudioContext === "function" ? new OfflineAudioContext(1, 1, RECORDING_RATE) : this.ctx;
    const buffer = await decoder.decodeAudioData(bytes);
    return { buffer, shift: decoderShift(buffer.getChannelData(0), buffer.sampleRate) };
  }
}
