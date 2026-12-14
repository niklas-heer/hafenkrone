import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SOUND_STORAGE_KEY, SoundEngine } from "./sound.ts";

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
  public playbackRate = new FakeAudioParam();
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

  public createBuffer(_channels: number, length: number, sampleRate: number): AudioBuffer {
    const data = new Float32Array(length);
    return {
      duration: length / sampleRate,
      length,
      numberOfChannels: 1,
      sampleRate,
      getChannelData: () => data,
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
    expect(ctx.bufferSources.length).toBe(4); // 2 fresh wave sources after clean teardown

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
      sound.toggle();
      sound.toggle();
      sound.dispose();
    }).not.toThrow();
  });
});
