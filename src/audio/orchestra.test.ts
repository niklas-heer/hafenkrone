import { afterEach, describe, expect, it, vi } from "vitest";
import { Orchestra, RECORDING_RATE, decoderShift } from "./orchestra.ts";
import { MARK } from "./recordings.ts";

function decoded(delay = 0): AudioBuffer {
  const data = new Float32Array(RECORDING_RATE);
  const at = Math.round((MARK + delay) * RECORDING_RATE);
  for (let i = 0; i < 32; i++) data[at + i] = 0.7 * Math.sin((Math.PI * i) / 32);
  return { sampleRate: RECORDING_RATE, getChannelData: () => data } as unknown as AudioBuffer;
}

const context = (delay = 0) => ({ decodeAudioData: vi.fn(async () => decoded(delay)) }) as unknown as BaseAudioContext;

afterEach(() => vi.unstubAllGlobals());

describe("Orchestra", () => {
  it("measures how far a decoder moved the sound", () => {
    for (const delay of [0, 0.0345, -0.01]) {
      const buffer = decoded(delay);
      expect(decoderShift(buffer.getChannelData(0), buffer.sampleRate)).toBeCloseTo(delay, 3);
    }
    expect(decoderShift(new Float32Array(8000), RECORDING_RATE)).toBe(0);
  });

  it("loads each instrument once, keeps shared ones for the next piece and lets the others go", async () => {
    const get = vi.fn(async (_url: string) => new Response(new Uint8Array(4)));
    vi.stubGlobal("fetch", get);
    const orchestra = new Orchestra(context(0.03));
    expect(orchestra.player("harp")).toBeUndefined();
    await orchestra.seat(["harp", "flute", "harp"]);
    expect(get.mock.calls.map(([url]) => url)).toEqual(["music/harp.mp3", "music/flute.mp3"]);
    expect(orchestra.player("harp")!.shift).toBeCloseTo(0.03, 3);
    await orchestra.seat(["harp", "oboe"]);
    expect(get).toHaveBeenCalledTimes(3);
    expect(orchestra.player("flute")).toBeUndefined();
    expect(orchestra.player("oboe")).toBeDefined();
  });

  it("tries a failed download again", async () => {
    let online = false;
    vi.stubGlobal("fetch", async () => new Response(new Uint8Array(4), { status: online ? 200 : 503 }));
    const orchestra = new Orchestra(context());
    await expect(orchestra.seat(["harp"])).rejects.toThrow("503");
    online = true;
    await orchestra.seat(["harp"]);
    expect(orchestra.player("harp")).toBeDefined();
  });
});
