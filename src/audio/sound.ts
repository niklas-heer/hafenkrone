/**
 * Synthesized UI sounds and a quiet coastal ambience (lapping waves, distant gulls) via
 * Web Audio. Needs no audio assets, starts only after a user gesture, remembers the mute
 * preference, and stops everything while muted or while the page is hidden.
 */

export const SOUND_STORAGE_KEY = "hafenkrone.sound.enabled.v1";

/** Nodes that play together and are stopped and disconnected together. */
interface Voice {
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
}

interface WaveLayer {
  rate: number;
  filter: BiquadFilterType;
  freq: number;
  q: number;
  level: number;
  lfoHz: number;
  sweep: number;
  swell: number;
  offset: number;
}

// A slow rolling surf and a softer lapping layer on coprime cycles (~9.5 s and ~5.8 s).
const WAVE_LAYERS: WaveLayer[] = [
  { rate: 0.92, filter: "lowpass", freq: 300, q: 0.65, level: 0.036, lfoHz: 0.105, sweep: 135, swell: 0.018, offset: 0 },
  { rate: 1.08, filter: "bandpass", freq: 680, q: 1.15, level: 0.012, lfoHz: 0.173, sweep: 175, swell: 0.007, offset: 1.75 },
];

function readEnabled(): boolean {
  try {
    return localStorage.getItem(SOUND_STORAGE_KEY) !== "false";
  } catch {
    return true; // Storage can be blocked (private browsing); default to sound on.
  }
}

function writeEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_STORAGE_KEY, String(enabled));
  } catch {
    // Storage can be blocked or full; the preference then lasts only for this session.
  }
}

/** Five seconds of warm pink noise (Paul Kellet's filter) with a click-free loop seam. */
function createSurfNoise(ctx: BaseAudioContext): AudioBuffer {
  const length = ctx.sampleRate * 5;
  const fade = Math.floor(ctx.sampleRate * 0.35);
  const raw = new Float32Array(length + fade);
  let [b0, b1, b2, b3, b4, b5, b6] = [0, 0, 0, 0, 0, 0, 0];
  let peak = 0.001;
  for (let i = 0; i < raw.length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
    b6 = white * 0.115926;
    peak = Math.max(peak, Math.abs(raw[i]!));
  }

  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const channel = buffer.getChannelData(0);
  const norm = 0.65 / peak;
  for (let i = 0; i < length; i++) {
    // Crossfade the head with the overflow tail so the loop point is inaudible.
    const alpha = i < fade ? 0.5 - 0.5 * Math.cos((Math.PI * i) / fade) : 1;
    const tail = i < fade ? raw[length + i]! : 0;
    channel[i] = (raw[i]! * alpha + tail * (1 - alpha)) * norm;
  }
  return buffer;
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private ambienceBus: GainNode | null = null;
  private surfNoise: AudioBuffer | null = null;
  private ambience: Voice | null = null;
  private readonly voices = new Set<Voice>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  private _enabled = readEnabled();
  private unlocked = false;
  private disposed = false;

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) this.halt();
    else this.resume();
  };

  private readonly onPageHide = (): void => this.halt();

  constructor() {
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    window.addEventListener("pagehide", this.onPageHide);
  }

  public get enabled(): boolean {
    return this._enabled;
  }

  public set enabled(value: boolean) {
    this._enabled = value;
    writeEnabled(value);
    if (value) this.resume();
    else this.halt();
  }

  /** Call from a user gesture; browsers only allow audio to start there. */
  public unlock(): void {
    this.unlocked = !this.disposed;
    this.resume();
  }

  public toggle(): boolean {
    this.enabled = !this._enabled;
    if (this._enabled) {
      this.unlock();
      this.playTap();
    }
    return this._enabled;
  }

  public playTap(): void {
    this.unlockFromGesture();
    this.tone(420, 0.045, "triangle", 0.05, 320);
  }

  public playBuild(): void {
    // Warm wooden hammer: two quick pulses.
    this.unlockFromGesture();
    this.tone(185, 0.09, "triangle", 0.14, 95);
    this.later(55, () => this.tone(260, 0.07, "sine", 0.09, 140));
  }

  public playDemolish(): void {
    this.unlockFromGesture();
    this.tone(150, 0.14, "sawtooth", 0.06, 65);
  }

  public playCoin(): void {
    this.unlockFromGesture();
    this.tone(880, 0.08, "sine", 0.08, 1020);
    this.later(60, () => this.tone(1320, 0.12, "sine", 0.07, 1320));
  }

  // Upgrade and alert sounds come from simulation notices, never from a gesture,
  // so they play only once audio is already unlocked.
  public playUpgrade(): void {
    const chime = (freq: number) => () => this.tone(freq, 0.24, "triangle", 0.09, freq);
    chime(523.25)();
    this.later(90, chime(659.25));
    this.later(180, chime(783.99));
  }

  public playAlert(isDanger: boolean): void {
    if (!isDanger) {
      this.tone(659.25, 0.18, "sine", 0.07, 659.25);
      return;
    }
    this.tone(587.33, 0.18, "triangle", 0.11, 520);
    this.later(140, () => this.tone(440, 0.24, "triangle", 0.1, 415));
  }

  public dispose(): void {
    if (this.disposed) return;
    this.halt();
    this.disposed = true;
    this.unlocked = false;
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    window.removeEventListener("pagehide", this.onPageHide);
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  private canPlay(): boolean {
    return this._enabled && this.unlocked && !document.hidden;
  }

  private unlockFromGesture(): void {
    if (!this.unlocked && navigator.userActivation?.isActive) this.unlock();
  }

  /** Returns the audio context, creating it on first use; null if the browser refuses. */
  private context(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      this.ctx = new window.AudioContext();
    } catch {
      return null; // Audio is optional; the game keeps running silently.
    }
    this.ambienceBus = this.ctx.createGain();
    this.ambienceBus.connect(this.ctx.destination);
    return this.ctx;
  }

  /** Resumes playback and starts the coastal ambience if sound is allowed right now. */
  private resume(): void {
    const ctx = this.canPlay() ? this.context() : null;
    if (!ctx) return;
    if (ctx.state !== "running") void ctx.resume().catch(() => {});
    if (this.ambience) return;
    this.startAmbience(ctx);
    this.scheduleGull(8_000 + Math.random() * 7_000);
  }

  /** Stops every sound and pending timer and suspends the context. */
  private halt(): void {
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
    for (const voice of this.voices) this.release(voice);
    this.ambience = null;
    if (this.ctx?.state === "running") void this.ctx.suspend().catch(() => {});
  }

  private later(delayMs: number, fn: () => void): void {
    if (!this.canPlay()) return;
    const id = setTimeout(() => {
      this.timers.delete(id);
      if (this.canPlay()) fn();
    }, delayMs);
    this.timers.add(id);
  }

  private play(sources: AudioScheduledSourceNode[], nodes: AudioNode[], seconds: number): void {
    const voice: Voice = { sources, nodes };
    const now = this.ctx!.currentTime;
    this.voices.add(voice);
    for (const source of sources) {
      source.start(now);
      source.stop(now + seconds);
    }
    sources[0]!.onended = () => this.release(voice);
  }

  private release(voice: Voice): void {
    if (!this.voices.delete(voice)) return;
    for (const source of voice.sources) source.stop();
    for (const node of voice.nodes) node.disconnect();
  }

  private tone(from: number, seconds: number, type: OscillatorType, volume: number, to: number): void {
    const ctx = this.canPlay() ? this.context() : null;
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, now);
    osc.frequency.exponentialRampToValueAtTime(to, now + seconds);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
    osc.connect(gain);
    gain.connect(ctx.destination);
    this.play([osc], [osc, gain], seconds + 0.02);
  }

  private startAmbience(ctx: AudioContext): void {
    const bus = this.ambienceBus!;
    const now = ctx.currentTime;
    this.surfNoise ??= createSurfNoise(ctx);
    const voice: Voice = { sources: [], nodes: [] };

    for (const layer of WAVE_LAYERS) {
      const source = ctx.createBufferSource();
      source.buffer = this.surfNoise;
      source.loop = true;
      source.playbackRate.value = layer.rate;
      const filter = ctx.createBiquadFilter();
      filter.type = layer.filter;
      filter.frequency.value = layer.freq;
      filter.Q.value = layer.q;
      const gain = ctx.createGain();
      gain.gain.value = layer.level;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(bus);

      // One slow LFO sweeps the filter and swells the level, like waves rolling in.
      const lfo = ctx.createOscillator();
      lfo.frequency.value = layer.lfoHz;
      const sweep = ctx.createGain();
      sweep.gain.value = layer.sweep;
      const swell = ctx.createGain();
      swell.gain.value = layer.swell;
      lfo.connect(sweep);
      sweep.connect(filter.frequency);
      lfo.connect(swell);
      swell.connect(gain.gain);

      source.start(now, layer.offset);
      lfo.start(now);
      voice.sources.push(source, lfo);
      voice.nodes.push(source, filter, gain, lfo, sweep, swell);
    }

    // Fade in so the ambience blooms without a click.
    bus.gain.cancelScheduledValues(now);
    bus.gain.setValueAtTime(0.0001, now);
    bus.gain.linearRampToValueAtTime(1, now + 1.4);
    this.voices.add(voice);
    this.ambience = voice;
  }

  private scheduleGull(delayMs: number): void {
    this.later(delayMs, () => {
      const pan = (Math.random() * 2 - 1) * 0.65;
      const pitch = 1350 + Math.random() * 320;
      const volume = 0.013 + Math.random() * 0.008;
      this.gullCry(pitch, 0.42 + Math.random() * 0.12, volume, pan);
      // Sometimes a quieter, slightly lower second cry follows.
      if (Math.random() < 0.35) {
        const echoPitch = pitch * (0.9 + Math.random() * 0.05);
        const echoSeconds = 0.36 + Math.random() * 0.1;
        this.later(340 + Math.random() * 120, () => this.gullCry(echoPitch, echoSeconds, volume * 0.72, pan));
      }
      this.scheduleGull(16_000 + Math.random() * 20_000);
    });
  }

  private gullCry(pitch: number, seconds: number, peak: number, pan: number): void {
    const ctx = this.ctx;
    if (ctx?.state !== "running") return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(pitch * 0.96, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.14, now + seconds * 0.22);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.72, now + seconds);

    // A light throat vibrato keeps the cry airy and organic.
    const vibrato = ctx.createOscillator();
    vibrato.frequency.value = 16 + Math.random() * 5;
    const depth = ctx.createGain();
    depth.gain.value = 18;
    vibrato.connect(depth);
    depth.connect(osc.frequency);

    // Bandpass softens the harmonics as if heard across open harbour water.
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = pitch * 0.92;
    filter.Q.value = 1.5;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + seconds * 0.24);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(panner);
    panner.connect(this.ambienceBus!);
    this.play([osc, vibrato], [osc, vibrato, depth, filter, gain, panner], seconds + 0.03);
  }
}
