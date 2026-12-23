import type { Coast } from "./coast.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FIRST_MUSIC_DELAY_MS, MUSIC_STORAGE_KEY, SOUND_STORAGE_KEY, SoundEngine } from "./sound.ts";

class FakeAudioParam {
  public value = 0;
  public cancelScheduledValues = vi.fn();
  public setValueAtTime = vi.fn((v: number) => {
    this.value = v;
  });
  public linearRampToValueAtTime = vi.fn((v: number) => {
    this.value = v;
  });
  public exponentialRampToValueAtTime = vi.fn((v: number) => {
    this.value = v;
  });
}

class FakeNode {
  public connected = false;
  public disconnected = false;
  public connect = vi.fn(() => {
    this.connected = true;
  });
  public disconnect = vi.fn(() => {
    this.disconnected = true;
  });
}

class FakeGainNode extends FakeNode {
  public gain = new FakeAudioParam();
}

class FakeOscillatorNode extends FakeNode {
  public type: OscillatorType = "sine";
  public frequency = new FakeAudioParam();
  public started = false;
  public stopped = false;
  public onended: (() => void) | null = null;
  public start = vi.fn(() => {
    this.started = true;
  });
  public stop = vi.fn(() => {
    this.stopped = true;
  });
}

class FakeBufferSourceNode extends FakeNode {
  public buffer: AudioBuffer | null = null;
  public loop = false;
  public loopStart = 0;
  public loopEnd = 0;
  public playbackRate = new FakeAudioParam();
  public started = false;
  public stopped = false;
  public startedAt = -1;
  public onended: (() => void) | null = null;
  public start = vi.fn((when = 0) => {
    this.started = true;
    this.startedAt = when;
  });
  public stop = vi.fn(() => {
    this.stopped = true;
  });
}

class FakeConvolverNode extends FakeNode {
  public buffer: AudioBuffer | null = null;
}

class FakeCompressorNode extends FakeNode {
  public threshold = new FakeAudioParam();
  public knee = new FakeAudioParam();
  public ratio = new FakeAudioParam();
  public attack = new FakeAudioParam();
  public release = new FakeAudioParam();
}

class FakeBiquadFilterNode extends FakeNode {
  public type: BiquadFilterType = "lowpass";
  public frequency = new FakeAudioParam();
  public Q = new FakeAudioParam();
}

class FakeStereoPannerNode extends FakeNode {
  public pan = new FakeAudioParam();
}

class FakeAudioContext {
  public static instances: FakeAudioContext[] = [];
  public state: AudioContextState = "suspended";
  public sampleRate = 44100;
  public currentTime = 1.0;
  public destination = new FakeNode();

  public gains: FakeGainNode[] = [];
  public oscillators: FakeOscillatorNode[] = [];
  public bufferSources: FakeBufferSourceNode[] = [];
  public filters: FakeBiquadFilterNode[] = [];

  public resume = vi.fn(async () => {
    this.state = "running";
  });
  public suspend = vi.fn(async () => {
    this.state = "suspended";
  });
  public close = vi.fn(async () => {
    this.state = "closed";
  });

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  public decodeAudioData = vi.fn(async () => this.createBuffer(1, 12000, 24000));

  public createGain(): FakeGainNode {
    const g = new FakeGainNode();
    this.gains.push(g);
    return g;
  }

  public createOscillator(): FakeOscillatorNode {
    const o = new FakeOscillatorNode();
    this.oscillators.push(o);
    return o;
  }

  public createBufferSource(): FakeBufferSourceNode {
    const s = new FakeBufferSourceNode();
    this.bufferSources.push(s);
    return s;
  }

  public createBiquadFilter(): FakeBiquadFilterNode {
    const f = new FakeBiquadFilterNode();
    this.filters.push(f);
    return f;
  }

  public createStereoPanner(): FakeStereoPannerNode {
    return new FakeStereoPannerNode();
  }

  public createConvolver(): FakeConvolverNode {
    return new FakeConvolverNode();
  }

  public createDynamicsCompressor(): FakeCompressorNode {
    return new FakeCompressorNode();
  }

  public createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      duration: length / sampleRate,
      length,
      numberOfChannels: channels,
      sampleRate,
      getChannelData: (c: number) => data[c],
    } as unknown as AudioBuffer;
  }
}

class FakeStorage {
  private map = new Map<string, string>();
  public getItem = vi.fn((k: string) => this.map.get(k) ?? null);
  public setItem = vi.fn((k: string, v: string) => {
    this.map.set(k, v);
  });
  public removeItem = vi.fn((k: string) => {
    this.map.delete(k);
  });
}

describe("SoundEngine coastal ambience, gesture unlock, mute, and lifecycle", () => {
  let storage: FakeStorage;
  let docListeners: Map<string, Set<() => void>>;
  let winListeners: Map<string, Set<() => void>>;
  let docHidden: boolean;
  let originalWindow: typeof globalThis.window;
  let originalDocument: typeof globalThis.document;
  let originalNavigator: typeof globalThis.navigator;
  let originalLocalStorage: typeof globalThis.localStorage;

  beforeEach(() => {
    vi.useFakeTimers();
    FakeAudioContext.instances = [];
    storage = new FakeStorage();
    docListeners = new Map();
    winListeners = new Map();
    docHidden = false;
    vi.stubGlobal("fetch", async () => new Response(new Uint8Array([1])));

    originalWindow = globalThis.window;
    originalDocument = globalThis.document;
    originalNavigator = globalThis.navigator;
    originalLocalStorage = globalThis.localStorage;

    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: storage,
    });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        AudioContext: FakeAudioContext,
        addEventListener(type: string, cb: () => void) {
          const set = winListeners.get(type) ?? new Set();
          set.add(cb);
          winListeners.set(type, set);
        },
        removeEventListener(type: string, cb: () => void) {
          winListeners.get(type)?.delete(cb);
        },
      },
    });
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        get hidden() {
          return docHidden;
        },
        get visibilityState() {
          return docHidden ? "hidden" : "visible";
        },
        addEventListener(type: string, cb: () => void) {
          const set = docListeners.get(type) ?? new Set();
          set.add(cb);
          docListeners.set(type, set);
        },
        removeEventListener(type: string, cb: () => void) {
          docListeners.get(type)?.delete(cb);
        },
      },
    });
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        userActivation: { isActive: false },
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    Object.defineProperty(globalThis, "window", { configurable: true, value: originalWindow });
    Object.defineProperty(globalThis, "document", { configurable: true, value: originalDocument });
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: originalNavigator,
    });
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: originalLocalStorage,
    });
  });

  function emitVisibility(hidden: boolean): void {
    docHidden = hidden;
    for (const cb of docListeners.get("visibilitychange") ?? []) {
      cb();
    }
  }

  const coast = { data: { surf: new Float32Array(20), left: new Float32Array(20), right: new Float32Array(20) } };

  it("prepares sound away from the render loop and resumes the interrupted job", () => {
    const workers: FakeWorker[] = [];
    class FakeWorker {
      postMessage = vi.fn();
      terminate = vi.fn();
      onmessage?: (event: { data: Coast | { data: Float32Array; sampleRate: number } }) => void;
      onerror?: (event: { preventDefault(): void }) => void;
      constructor() { workers.push(this); }
    }
    vi.stubGlobal("Worker", FakeWorker);
    const sound = new SoundEngine();
    expect(workers).toHaveLength(0);
    sound.unlock();
    sound.unlock();
    expect(workers).toHaveLength(1);
    const first = workers[0]!;
    const ctx = FakeAudioContext.instances[0]!;
    expect(first.postMessage).toHaveBeenCalledWith({ coast: ctx.sampleRate });
    expect(ctx.bufferSources).toHaveLength(0);
    first.onmessage!(coast);
    expect(ctx.bufferSources).toHaveLength(2);
    expect(first.postMessage).toHaveBeenCalledWith({ effect: "tap" });
    const sample = { data: { data: new Float32Array(20), sampleRate: 22050 } };
    first.onmessage!(sample);
    expect(first.postMessage).toHaveBeenLastCalledWith({ effect: "build" });
    emitVisibility(true);
    expect(first.terminate).toHaveBeenCalledOnce();
    first.onmessage!(sample);
    emitVisibility(false);
    const resumed = workers[1]!;
    expect(resumed.postMessage).toHaveBeenCalledWith({ effect: "build" });
    resumed.onerror!({ preventDefault: vi.fn() });
    expect(resumed.terminate).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(200);
    expect(workers).toHaveLength(2);
    sound.dispose();
  });

  it("ignores late surf after suspension and restores ambience if the worker fails", () => {
    const workers: FakeWorker[] = [];
    class FakeWorker {
      postMessage = vi.fn();
      terminate = vi.fn();
      onmessage?: (event: { data: Coast }) => void;
      onerror?: (event: { preventDefault(): void }) => void;
      constructor() { workers.push(this); }
    }
    vi.stubGlobal("Worker", FakeWorker);
    const sound = new SoundEngine();
    sound.unlock();
    const ctx = FakeAudioContext.instances[0]!;
    emitVisibility(true);
    workers[0]!.onmessage!(coast);
    expect(ctx.bufferSources).toHaveLength(0);
    emitVisibility(false);
    expect(workers[1]!.postMessage).toHaveBeenCalledWith({ coast: ctx.sampleRate });
    workers[1]!.onerror!({ preventDefault: vi.fn() });
    expect(ctx.bufferSources).toHaveLength(2);
    expect(ctx.bufferSources.every(source => source.loop)).toBe(true);
    sound.dispose();
  });

  it("renders un-warmed ship and speed effects on the worker without blocking and drops stale cues", () => {
    const workers: FakeWorker[] = [];
    class FakeWorker {
      postMessage = vi.fn();
      terminate = vi.fn();
      onmessage?: (event: { data: Coast | { data: Float32Array; sampleRate: number } }) => void;
      onerror?: (event: { preventDefault(): void }) => void;
      constructor() { workers.push(this); }
    }
    vi.stubGlobal("Worker", FakeWorker);

    // Simulation notice must never construct an AudioContext even with transient user activation.
    Object.defineProperty(navigator.userActivation, "isActive", { value: true });
    const silent = new SoundEngine();
    silent.playShip();
    expect(FakeAudioContext.instances).toHaveLength(0);
    silent.dispose();

    const sound = new SoundEngine();
    sound.unlock();
    const ctx = FakeAudioContext.instances[0]!;
    const worker = workers[0]!;
    worker.onmessage!(coast);
    expect(worker.postMessage).toHaveBeenCalledWith({ effect: "tap" });
    const baseSources = ctx.bufferSources.length;

    // Requesting un-warmed speed_01 and ship enqueues urgent worker jobs without synchronous playback.
    sound.playSpeedChange(0, 1);
    sound.playSpeedChange(1, 2); // supersedes speed_01 before worker finishes
    sound.playShip();
    expect(ctx.bufferSources).toHaveLength(baseSources);

    const sample = { data: { data: new Float32Array(20), sampleRate: 32000 } };
    worker.onmessage!(sample); // finishes initial "tap"
    expect(worker.postMessage).toHaveBeenLastCalledWith({ effect: "speed_01" });
    worker.onmessage!(sample); // finishes superseded speed_01: cached, NOT played
    expect(ctx.bufferSources).toHaveLength(baseSources);
    expect(worker.postMessage).toHaveBeenLastCalledWith({ effect: "speed_12" });
    worker.onmessage!(sample); // finishes latest speed_12: played
    expect(ctx.bufferSources).toHaveLength(baseSources + 1);
    expect(worker.postMessage).toHaveBeenLastCalledWith({ effect: "ship" });
    worker.onmessage!(sample); // finishes ship: played
    expect(ctx.bufferSources).toHaveLength(baseSources + 2);
    sound.dispose();
  });

  it("stays silent and creates no AudioContext before a user gesture", () => {
    const sound = new SoundEngine();
    expect(sound.enabled).toBe(true);
    expect(FakeAudioContext.instances.length).toBe(0);

    // Simulation notices before user interaction must not unlock AudioContext
    sound.playAlert(true);
    sound.playUpgrade();
    vi.advanceTimersByTime(60_000);

    expect(FakeAudioContext.instances.length).toBe(0);
    sound.dispose();
  });

  it("unlocks coastal waves and occasional soft gulls on unlock(), without duplicating ambience", async () => {
    const sound = new SoundEngine();
    sound.unlock();
    await Promise.resolve();

    expect(FakeAudioContext.instances.length).toBe(1);
    const ctx = FakeAudioContext.instances[0]!;
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    // 2 looping coastal wave buffer sources
    expect(ctx.bufferSources.length).toBe(2);
    expect(ctx.bufferSources.every((s) => s.loop && s.started)).toBe(true);
    // 2 slow LFO oscillators for gentle wave swells
    expect(ctx.oscillators.length).toBe(2);

    // Repeated canvas pointerdown unlocks do not duplicate ambience nodes
    sound.unlock();
    sound.unlock();
    expect(ctx.bufferSources.length).toBe(2);

    // Advance time to allow an occasional distant gull call to fire
    const oscBeforeGull = ctx.oscillators.length;
    vi.advanceTimersByTime(16_000);
    expect(ctx.oscillators.length).toBeGreaterThan(oscBeforeGull);

    sound.dispose();
  });

  it("lets waves play alone overnight and brings back gulls in daylight", async () => {
    const sound = new SoundEngine();
    sound.musicEnabled = false;
    sound.setMoment("night");
    sound.unlock();
    await Promise.resolve();
    const ctx = FakeAudioContext.instances[0]!;
    vi.advanceTimersByTime(40_000);
    expect(ctx.bufferSources.filter((s) => s.loop && !s.stopped)).toHaveLength(2);
    expect(ctx.oscillators).toHaveLength(2);
    sound.setMoment("day");
    vi.advanceTimersByTime(37_000);
    expect(ctx.oscillators.length).toBeGreaterThan(2);
    sound.dispose();
  });

  it("respects mute immediately including already-scheduled SFX and gull timers, and persists preference", async () => {
    const sound = new SoundEngine();
    sound.unlock();
    await Promise.resolve();

    const ctx = FakeAudioContext.instances[0]!;
    // Trigger 3-note upgrade chime (schedules notes 2 & 3 at +90ms and +180ms)
    sound.playUpgrade();
    const oscCountAfterNote1 = ctx.oscillators.length;
    const note1Osc = ctx.oscillators[oscCountAfterNote1 - 1]!;

    // Immediately mute before scheduled notes 2 & 3 or gulls fire
    expect(sound.toggle()).toBe(false);
    expect(sound.enabled).toBe(false);
    expect(storage.setItem).toHaveBeenCalledWith(SOUND_STORAGE_KEY, "false");
    expect(note1Osc.stop).toHaveBeenCalled();
    expect(note1Osc.disconnect).toHaveBeenCalled();
    expect(ctx.bufferSources.every((s) => s.stopped && s.disconnected)).toBe(true);
    expect(ctx.suspend).toHaveBeenCalled();

    // Advance well past scheduled notes and gull intervals: nothing new should fire
    vi.advanceTimersByTime(60_000);
    expect(ctx.oscillators.length).toBe(oscCountAfterNote1);

    sound.dispose();

    // A reloaded session inherits persisted muted preference and creates no AudioContext on unlock
    FakeAudioContext.instances = [];
    const reloaded = new SoundEngine();
    expect(reloaded.enabled).toBe(false);
    reloaded.unlock();
    expect(FakeAudioContext.instances.length).toBe(0);

    // Unmuting persists true and unlocks audio cleanly
    expect(reloaded.toggle()).toBe(true);
    expect(storage.setItem).toHaveBeenCalledWith(SOUND_STORAGE_KEY, "true");
    expect(FakeAudioContext.instances.length).toBe(1);
    reloaded.dispose();
  });

  it("suspends audio when tab is hidden and resumes cleanly when visible again", async () => {
    const sound = new SoundEngine();
    sound.unlock();
    await Promise.resolve();

    const ctx = FakeAudioContext.instances[0]!;
    sound.playBuild(); // schedules second hammer pulse at +55ms

    emitVisibility(true);
    expect(ctx.suspend).toHaveBeenCalledTimes(1);
    expect(ctx.bufferSources.every((s) => s.stopped)).toBe(true);

    const oscCountWhileHidden = ctx.oscillators.length;
    vi.advanceTimersByTime(60_000);
    // No scheduled hammer pulse or gull fires while tab is hidden
    expect(ctx.oscillators.length).toBe(oscCountWhileHidden);

    // Returning to visible resumes context and restarts wave ambience
    emitVisibility(false);
    await Promise.resolve();
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    // 2 fresh looping wave sources after clean teardown (the hammer effect is a one-shot source)
    expect(ctx.bufferSources.filter((s) => s.loop).length).toBe(4);

    sound.dispose();
    expect(ctx.close).toHaveBeenCalledTimes(1);
    expect(docListeners.get("visibilitychange")?.size ?? 0).toBe(0);
    expect(winListeners.get("pagehide")?.size ?? 0).toBe(0);
  });

  it("never breaks gameplay when AudioContext or storage throws", () => {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem() {
          throw new Error("SecurityError");
        },
        setItem() {
          throw new Error("QuotaExceededError");
        },
      },
    });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        AudioContext: class BrokenAudioContext {
          constructor() {
            throw new Error("AudioContext blocked");
          }
        },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    const sound = new SoundEngine();
    expect(() => {
      sound.unlock();
      sound.playTap();
      sound.playBuild();
      sound.playCoin();
      sound.playDemolish();
      sound.playUpgrade();
      sound.playAlert(true);
      sound.playRoad();
      sound.playShip();
      sound.playSail();
      sound.playSelect("smithy");
      sound.playSpeedChange(1, 0);
      sound.toggleMusic();
      sound.setMusicIntensity(0.8);
      sound.toggle();
      sound.toggle();
      sound.dispose();
    }).not.toThrow();
  });

  async function unlocked(): Promise<{ sound: SoundEngine; ctx: FakeAudioContext }> {
    const sound = new SoundEngine();
    sound.unlock();
    await Promise.resolve();
    return { sound, ctx: FakeAudioContext.instances[0]! };
  }

  /** Music and effect sources (the waves play the context-rate surf buffer). */
  function rendered(ctx: FakeAudioContext): FakeBufferSourceNode[] {
    return ctx.bufferSources.filter((s) => s.buffer !== null && s.buffer.sampleRate !== ctx.sampleRate);
  }

  /** Advances the audio clock and the timers together, like a real running context. */
  async function play(ctx: FakeAudioContext, ms: number): Promise<void> {
    for (let t = 0; t < ms; t += 200) {
      ctx.currentTime += 0.2;
      await vi.advanceTimersByTimeAsync(200);
    }
  }

  it("plays the voice alone after unlocking and stops immediately on narrator mute", async () => {
    const get = vi.fn(async () => new Response(new Uint8Array([1])));
    vi.stubGlobal("fetch", get);
    const sound = new SoundEngine();
    sound.enterIsland("welcome");
    sound.updateNarration(0);
    expect(get).not.toHaveBeenCalled();
    sound.setVolume("music", 0);
    sound.setVolume("effects", 0);
    sound.setVolume("voice", 53);
    sound.unlock();
    const ctx = FakeAudioContext.instances[0]!;
    sound.updateNarration(100);
    sound.updateNarration(150);
    await vi.waitFor(() => expect(ctx.bufferSources).toHaveLength(1));
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0]).toContain("/voice/de/welcome-0.mp3");
    expect(ctx.gains.some(g => g.gain.value === 0.46)).toBe(true);
    sound.toggleChannel("voice");
    expect(ctx.bufferSources[0]?.stopped).toBe(true);
    expect(ctx.state).toBe("suspended");
    expect(ctx.gains.every(g => g.gain.value !== 0.46)).toBe(true);
    sound.previewVoice();
    expect(get).toHaveBeenCalledTimes(1);
    sound.dispose();
    const reload = new SoundEngine();
    expect(reload.mix).toMatchObject({voice:0,effects:0,music:0});
    reload.toggleChannel("voice");
    expect(reload.mix).toMatchObject({voice:53,effects:0,music:0});
    reload.dispose();
  });

  it.each(["hide", "master", "voice"])("keeps narration history but clears pending lines on %s", async (mode) => {
    // Only the narrator may ask for downloads here.
    storage.setItem(MUSIC_STORAGE_KEY, "false");
    const get = vi.fn(async () => new Response(new Uint8Array([1])));
    vi.stubGlobal("fetch", get);
    const sound = new SoundEngine();
    sound.unlock();
    const ctx = FakeAudioContext.instances[0]!;
    const interrupt = () => {
      if (mode === "hide") {
        emitVisibility(true);
        emitVisibility(false);
      } else if (mode === "master") {
        sound.toggle();
        sound.toggle();
      } else {
        sound.toggleChannel("voice");
        sound.toggleChannel("voice");
      }
    };
    const arrival = () => {
      sound.narrate(["trader_arrived"]);
      sound.updateNarration(performance.now());
    };
    arrival();
    await vi.waitFor(() => expect(ctx.decodeAudioData).toHaveBeenCalledTimes(1));
    expect(get.mock.calls[0]).toContain("/voice/de/trader_arrived-0.mp3");
    sound.narrate(["harbor_5"]);
    interrupt();
    vi.advanceTimersByTime(5000);
    arrival();
    expect(get).toHaveBeenCalledTimes(1);
    // After the original cooldown, the next arrival uses a different line.
    vi.advanceTimersByTime(300_000);
    arrival();
    expect(get.mock.calls[1]).toContain("/voice/de/trader_arrived-1.mp3");
    sound.enterIsland(null);
    arrival();
    expect(get.mock.calls[2]).toContain("/voice/de/trader_arrived-0.mp3");
    sound.dispose();
  });

  it("preserves music-only preferences when older installations gain a narrator", () => {
    storage.setItem("hafenkrone.effects.enabled.v1", "false");
    const sound = new SoundEngine();
    expect(sound.mix.voice).toBe(0);
    sound.toggleChannel("effects");
    sound.dispose();
    const next = new SoundEngine();
    expect(next.mix.voice).toBe(0);
    next.dispose();
  });

  it("discards a pending voice download on switch, master mute or hiding the game", async () => {
    for (const stop of ["switch", "mute", "hide"]) {
      const sound = new SoundEngine();
      sound.unlock();
      const ctx = FakeAudioContext.instances.at(-1)!;
      const before = ctx.bufferSources.length;
      let finish!: (buffer: AudioBuffer) => void;
      ctx.decodeAudioData.mockImplementationOnce(() => new Promise(resolve => {finish = resolve;}));
      vi.stubGlobal("fetch", async () => new Response(new Uint8Array([1])));
      sound.narrate(["harbor_5"]);
      sound.updateNarration(performance.now());
      await vi.waitFor(() => expect(ctx.decodeAudioData).toHaveBeenCalled());
      if (stop === "switch") sound.enterIsland("voyage");
      if (stop === "mute") sound.toggle();
      if (stop === "hide") emitVisibility(true);
      finish(ctx.createBuffer(1,12000,24000));
      await Promise.resolve();
      await Promise.resolve();
      expect(ctx.bufferSources).toHaveLength(before);
      sound.dispose();
      storage.setItem(SOUND_STORAGE_KEY, "true");
    }
  });

  it("runs a music-only session without harbor sounds, scheduled gulls or effect ducking", async () => {
    const { sound, ctx } = await unlocked();
    sound.toggleChannel("effects");
    expect(sound.mix).toMatchObject({ effects: 0, music: 75 });
    expect(ctx.bufferSources.every((s) => s.disconnected)).toBe(true);
    await play(ctx, 22_000);
    const count = rendered(ctx).length;
    expect(count).toBeGreaterThan(0);
    expect(ctx.oscillators).toHaveLength(2); // Only the two original swell oscillators.
    const ramps = ctx.gains.map((g) => g.gain.linearRampToValueAtTime.mock.calls.length);
    sound.playSpeedChange(1, 3);
    sound.playRoad();
    sound.playRotate();
    sound.playShip();
    sound.playSail();
    sound.playUpgrade();
    expect(rendered(ctx)).toHaveLength(count);
    expect(ctx.gains.map((g) => g.gain.linearRampToValueAtTime.mock.calls.length)).toEqual(ramps);
    emitVisibility(true);
    emitVisibility(false);
    await play(ctx, 4_000);
    expect(ctx.oscillators).toHaveLength(2);
    expect(rendered(ctx).length).toBeGreaterThan(count);
    sound.dispose();
  });

  it("keeps levels and solo selections across master mute, reload and independent unmute", async () => {
    const { sound, ctx } = await unlocked();
    sound.setVolume("music", 38);
    sound.setVolume("effects", 82);
    for (const level of [38, 82]) {
      expect(ctx.gains.some((node) => node.gain.value === (level / 75) ** 1.5)).toBe(true);
    }
    sound.setVolume("effects", 0);
    sound.toggle();
    expect(sound.mix).toMatchObject({ music: 0, effects: 0 });
    sound.dispose();
    const reloaded = new SoundEngine();
    expect(reloaded.mix).toMatchObject({ music: 0, effects: 0 });
    reloaded.toggle();
    expect(reloaded.mix).toMatchObject({ music: 38, effects: 0 });
    reloaded.toggle();
    reloaded.toggleChannel("effects");
    expect(reloaded.mix).toMatchObject({ music: 0, effects: 82 });
    reloaded.toggleChannel("effects");
    expect(reloaded.mix).toMatchObject({ music: 0, effects: 0 });
    reloaded.toggle();
    expect(reloaded.mix).toMatchObject({ music: 38, effects: 82 });
    reloaded.dispose();
  });

  it("restores the level from before a drag to zero and retries blocked playback on a gesture", async () => {
    const { sound, ctx } = await unlocked();
    sound.setVolume("music", 67);
    sound.setVolume("music", 8, false);
    expect(sound.mix.music).toBe(8);
    sound.setVolume("music", 0);
    sound.toggleChannel("music");
    expect(sound.mix.music).toBe(67);
    sound.toggleChannel("voice");
    sound.setVolume("music", 2, false);
    sound.setVolume("music", 0);
    sound.toggleChannel("effects");
    sound.toggle();
    expect(sound.mix.music).toBe(67);
    ctx.state = "suspended";
    Object.defineProperty(navigator.userActivation, "isActive", { value: true });
    sound.setVolume("music", 67);
    expect(ctx.state).toBe("running");
    sound.dispose();
  });

  it("keeps the previous fade intact through rapid track skips", async () => {
    const { sound, ctx } = await unlocked();
    await play(ctx, FIRST_MUSIC_DELAY_MS + 800);
    expect(sound.mix.theme).toBe("morgenhafen");
    sound.nextPiece();
    sound.nextPiece();
    await play(ctx, 200);
    expect(sound.mix.theme).toBeNull();
    await play(ctx, 400);
    expect(sound.mix.theme).toBe("marktgassen");
    sound.dispose();
  });

  it("limits fader values and ignores corrupt preferences", () => {
    storage.setItem("hafenkrone.music.volume.v1", "NaN");
    storage.setItem("hafenkrone.effects.volume.v1", "-5");
    const sound = new SoundEngine();
    expect(sound.mix).toMatchObject({ music: 75, effects: 65 });
    sound.setVolume("music", NaN);
    sound.setVolume("effects", 123);
    expect(sound.mix).toMatchObject({ music: 75, effects: 100 });
    sound.setVolume("music", -1);
    expect(sound.mix.music).toBe(0);
    sound.dispose();
  });

  it("opens quietly at night and can skip without restarting the waves", async () => {
    const { sound, ctx } = await unlocked();
    sound.setMoment("night");
    await play(ctx, FIRST_MUSIC_DELAY_MS + 800);
    expect(sound.mix.theme).toBe("nachtwache");
    sound.nextPiece();
    await play(ctx, 800);
    expect(sound.mix.theme).toBe("morgenhafen");
    expect(ctx.oscillators).toHaveLength(2);
    sound.toggleChannel("music");
    sound.nextPiece();
    await play(ctx, 2_000);
    expect(sound.mix.theme).toBeNull();
    sound.dispose();
  });

  it("plays composed music after the waves settle: phrased melody, chords and sustained strings", async () => {
    const { sound, ctx } = await unlocked();
    expect(sound.musicEnabled).toBe(true);

    vi.advanceTimersByTime(FIRST_MUSIC_DELAY_MS - 100);
    expect(rendered(ctx).length).toBe(0);

    await play(ctx, 60_000);
    const notes = rendered(ctx);
    expect(notes.length).toBeGreaterThan(80);
    // Many distinct pitches (melody and harmony), all resampled close to a recorded note.
    const pitches = new Set(notes.map((n) => `${(n.start.mock.calls[0] as unknown[])[1]}@${n.playbackRate.value.toFixed(4)}`));
    expect(pitches.size).toBeGreaterThan(10);
    expect(notes.every((n) => n.playbackRate.value > 0.66 && n.playbackRate.value < 1.51)).toBe(true);
    // Sustained flute or string notes loop a seamless region of their sample.
    const held = notes.filter((n) => n.loop);
    expect(held.length).toBeGreaterThan(0);
    expect(held.every((n) => n.loopEnd > n.loopStart && n.loopStart > 0)).toBe(true);
    // Notes are scheduled ahead on the audio clock, not fired late.
    expect(notes.every((n) => n.startedAt >= 1)).toBe(true);
    sound.dispose();
  });

  it("keeps the waves alone when the instruments cannot be loaded, and tries again later", async () => {
    let online = false;
    vi.stubGlobal("fetch", async () => new Response(new Uint8Array([1]), { status: online ? 200 : 503 }));
    const { sound, ctx } = await unlocked();
    await play(ctx, 10_000);
    expect(rendered(ctx)).toHaveLength(0);
    expect(sound.mix.theme).toBeNull();
    online = true;
    await play(ctx, 30_000);
    expect(sound.mix.theme).toBe("morgenhafen");
    expect(rendered(ctx).length).toBeGreaterThan(0);
    sound.dispose();
  });

  it("never starts a piece that was stopped while its instruments were loading", async () => {
    let arrive!: () => void;
    const gate = new Promise<void>((resolve) => { arrive = resolve; });
    vi.stubGlobal("fetch", async () => { await gate; return new Response(new Uint8Array([1])); });
    const { sound, ctx } = await unlocked();
    await play(ctx, FIRST_MUSIC_DELAY_MS + 1_000);
    sound.toggleMusic();
    arrive();
    await play(ctx, 5_000);
    expect(rendered(ctx)).toHaveLength(0);
    sound.dispose();
  });

  it("toggleMusic fades out only the music, persists the choice, and brings it back", async () => {
    const { sound, ctx } = await unlocked();
    await play(ctx, FIRST_MUSIC_DELAY_MS + 3_000);
    const music = rendered(ctx);
    expect(music.length).toBeGreaterThan(0);

    expect(sound.toggleMusic()).toBe(false);
    expect(sound.musicEnabled).toBe(false);
    expect(sound.enabled).toBe(true);
    expect(storage.setItem).toHaveBeenCalledWith(MUSIC_STORAGE_KEY, "false");
    expect(music.every((n) => n.stopped)).toBe(true);
    // The waves keep rolling.
    const waves = ctx.bufferSources.filter((s) => s.buffer?.sampleRate === ctx.sampleRate);
    expect(waves.some((w) => !w.stopped)).toBe(true);

    await play(ctx, 60_000);
    expect(rendered(ctx).length).toBe(music.length);

    expect(sound.toggleMusic()).toBe(true);
    expect(storage.setItem).toHaveBeenCalledWith(MUSIC_STORAGE_KEY, "true");
    await play(ctx, 2_000);
    expect(rendered(ctx).length).toBeGreaterThan(music.length);
    sound.dispose();
  });

  it("remembers music off across sessions while effects and waves still play", async () => {
    storage.setItem(MUSIC_STORAGE_KEY, "false");
    const { sound, ctx } = await unlocked();
    expect(sound.musicEnabled).toBe(false);
    expect(ctx.bufferSources.filter((s) => s.loop).length).toBe(2);

    await play(ctx, 60_000);
    expect(rendered(ctx).length).toBe(0);

    sound.playBuild();
    expect(rendered(ctx).length).toBe(1);
    sound.dispose();
  });

  it("master mute and a hidden tab stop the music at once; it returns when allowed again", async () => {
    const { sound, ctx } = await unlocked();
    await play(ctx, FIRST_MUSIC_DELAY_MS + 3_000);
    let music = rendered(ctx);
    expect(music.length).toBeGreaterThan(0);

    sound.enabled = false;
    expect(music.every((n) => n.stopped && n.disconnected)).toBe(true);
    await play(ctx, 60_000);
    expect(rendered(ctx).length).toBe(music.length);
    expect(sound.musicEnabled).toBe(true);

    sound.enabled = true;
    await Promise.resolve();
    await play(ctx, 4_000);
    music = rendered(ctx);
    expect(music.length).toBeGreaterThan(0);

    emitVisibility(true);
    expect(music.every((n) => n.stopped && n.disconnected)).toBe(true);
    await play(ctx, 60_000);
    expect(rendered(ctx).length).toBe(music.length);

    emitVisibility(false);
    await Promise.resolve();
    await play(ctx, 4_000);
    expect(rendered(ctx).length).toBeGreaterThan(music.length);
    sound.dispose();
  });

  it("rests in silence between pieces, then starts a new one", async () => {
    const { sound, ctx } = await unlocked();
    await play(ctx, FIRST_MUSIC_DELAY_MS + 1_000);
    // Jump past the end of any piece; the remaining notes are skipped, not crammed in.
    ctx.currentTime += 1_000;
    vi.advanceTimersByTime(200);
    const before = rendered(ctx).length;

    await play(ctx, 23_000);
    expect(rendered(ctx).length).toBe(before);
    await play(ctx, 40_000);
    expect(rendered(ctx).length).toBeGreaterThan(before);
    sound.dispose();
  });

  it("plays road, ship, sail and contextual building sounds only once unlocked", async () => {
    const early = new SoundEngine();
    early.playRoad();
    early.playShip();
    early.playSail();
    early.playSelect("smithy");
    expect(FakeAudioContext.instances.length).toBe(0);
    early.dispose();

    const { sound, ctx } = await unlocked();
    // Dragging a road: rapid calls become a short, staggered cascade of stones.
    for (let i = 0; i < 10; i++) sound.playRoad();
    const stones = rendered(ctx);
    expect(stones.length).toBeGreaterThanOrEqual(4);
    expect(stones.length).toBeLessThanOrEqual(6);
    const starts = stones.map((s) => s.startedAt);
    expect(starts.every((t, i) => i === 0 || t > starts[i - 1]!)).toBe(true);
    expect(starts[starts.length - 1]! - ctx.currentTime).toBeLessThanOrEqual(0.3);

    const count = rendered(ctx).length;
    sound.playShip();
    sound.playSail();
    sound.playSelect("smithy");
    sound.playSelect("fishery");
    sound.playSelect("not-a-building");
    const added = rendered(ctx).slice(count);
    expect(added.length).toBe(5);
    // Each context has its own recording: different lengths of rendered sound.
    expect(new Set(added.map((s) => s.buffer!.length)).size).toBe(5);
    sound.dispose();
  });

  it("plays speed cues only for real changes, in exact tune, once unlocked and audible", async () => {
    const early = new SoundEngine();
    early.playSpeedChange(1, 0);
    expect(FakeAudioContext.instances.length).toBe(0);
    early.dispose();

    const { sound, ctx } = await unlocked();
    sound.playSpeedChange(2, 2);
    expect(rendered(ctx)).toHaveLength(0);

    sound.playSpeedChange(1, 0);
    sound.playSpeedChange(0, 1);
    sound.playSpeedChange(1, 3);
    sound.playSpeedChange(3, 1);
    const cues = rendered(ctx);
    expect(cues).toHaveLength(4);
    expect(new Set(cues.map((c) => c.buffer!.length)).size).toBe(4);
    expect(cues.every((c) => c.playbackRate.value === 1)).toBe(true);

    sound.enabled = false;
    sound.playSpeedChange(1, 2);
    sound.enabled = true;
    emitVisibility(true);
    sound.playSpeedChange(2, 3);
    emitVisibility(false);
    expect(rendered(ctx)).toHaveLength(4);
    sound.dispose();
  });

  it("lets a new speed cue fade out one still ringing, so rapid taps never pile up", async () => {
    const { sound, ctx } = await unlocked();
    const speeds = [1, 2, 3, 2, 1, 0] as const;
    for (let i = 1; i < speeds.length; i++) sound.playSpeedChange(speeds[i - 1]!, speeds[i]!);
    const cues = rendered(ctx);
    expect(cues).toHaveLength(5);
    // Every cue but the last is stopped within a few hundredths of a second, after a gain fade.
    const lastStop = (cue: FakeBufferSourceNode) => (cue.stop.mock.calls.at(-1) as unknown[] | undefined)?.[0] as number | undefined;
    for (const cue of cues.slice(0, -1)) {
      const stopAt = lastStop(cue);
      expect(stopAt).toBeDefined();
      expect(stopAt! - ctx.currentTime).toBeLessThan(0.06);
      const fade = ctx.gains.find((g) => cue.connect.mock.calls.some((c) => (c as unknown[])[0] === g))!;
      expect(fade.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, expect.any(Number));
    }
    expect(lastStop(cues.at(-1)!)).toBeGreaterThan(ctx.currentTime + 0.5);
    sound.dispose();
  });

  it("keeps waves and music playing in real time through a pause", async () => {
    const { sound, ctx } = await unlocked();
    await play(ctx, FIRST_MUSIC_DELAY_MS + 2_000);
    const notesBefore = rendered(ctx).length;
    sound.playSpeedChange(1, 0);
    await play(ctx, 4_000);
    expect(ctx.bufferSources.filter((s) => s.loop && s.buffer?.sampleRate === ctx.sampleRate && !s.stopped)).toHaveLength(2);
    expect(rendered(ctx).length).toBeGreaterThan(notesBefore + 1);
    sound.dispose();
  });

  it("unlocks from a live user gesture when a select sound is the first input", () => {
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { userActivation: { isActive: true } },
    });
    const sound = new SoundEngine();
    sound.playSelect("tavern");
    expect(FakeAudioContext.instances.length).toBe(1);
    expect(rendered(FakeAudioContext.instances[0]!).length).toBe(1);
    sound.dispose();
  });
});
