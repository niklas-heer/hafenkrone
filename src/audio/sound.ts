/**
 * Hafenkrone's sound: original synthesized music, layered tactile sound effects and a
 * quiet coastal ambience (lapping waves, distant gulls) via Web Audio. Music and effects are
 * synthesized locally. The harbor master's recorded lines ship with the game.
 * Starts after a gesture and stops while muted or while the page is hidden.
 */

import { HarborVoice, type Greeting } from "./harborVoice.ts";
import type { WarmRequest } from "./warm.worker.ts";
import { renderCoast, type Coast } from "./coast.ts";
import { Rng } from "./dsp.ts";
import { INSTRUMENTS, INSTRUMENT_MIX, noteShape, sampleFor, type InstrumentName, type RenderedSample } from "./instruments.ts";
import { composePiece, nextTheme, THEME_IDS, type NoteEvent, type Piece, type ThemeId } from "./music.ts";
import { SFX_NAMES, SFX_SAMPLE_RATE, renderSfx, selectSfxFor, speedSfxFor, type GameSpeed, type SfxName } from "./sfx.ts";

export const SOUND_STORAGE_KEY = "hafenkrone.sound.enabled.v1";
export const MUSIC_STORAGE_KEY = "hafenkrone.music.enabled.v1";

export const EFFECTS_STORAGE_KEY = "hafenkrone.effects.enabled.v1";
export const VOICE_STORAGE_KEY = "hafenkrone.voice.enabled.v1";
export type AudioChannel = "music" | "effects" | "voice";
export interface AudioMix {
  music: number;
  effects: number;
  voice: number;
  theme: ThemeId | null;
}

const volumeKey = (channel: AudioChannel) => `hafenkrone.${channel}.volume.v1`;
function readLevel(channel: AudioChannel): number {
  try {
    const n = Number(localStorage.getItem(volumeKey(channel)));
    if (Number.isInteger(n) && n > 0 && n <= 100) return n;
  } catch { /* Session-only settings. */ }
  return channel === "effects" ? 65 : 75;
}

// Gentle low end for headphone listening, with unity at 75%.
const gainFor = (level: number) => (level / 75) ** 1.5;

/** Waves set the mood first; the music joins a few seconds later. */
export const FIRST_MUSIC_DELAY_MS = 4_000;
const RESUME_MUSIC_DELAY_MS = 2_500;
const MUSIC_TOGGLE_DELAY_MS = 80;
const MUSIC_TICK_MS = 200;
const MUSIC_LOOKAHEAD = 0.8;
/** Silence between pieces, so the score breathes and never becomes wallpaper. */
const REST_MIN_MS = 24_000;
const REST_MAX_MS = 60_000;

const MASTER_LEVEL = 0.9;
// Match the loudest 100 ms of the harbor bell to the full ensemble at the default mix.
export const MUSIC_LEVEL = 0.64;
const SFX_LEVEL = 0.68;
/** Frequent effects cycle through a few renders; rare, long ones keep one (tuning still varies). */
function sfxVariants(name: SfxName): number {
  if (name === "tap" || name === "build" || name === "road" || name === "coin" || name === "demolish" || name === "rotate") return 3;
  return name.startsWith("select_") ? 2 : 1;
}
/** How quickly a speed cue that is still ringing gives way to the next one. */
const SPEED_CUE_CHOKE_S = 0.04;
/** Pause between background renders, so preparing sounds never stalls a frame for long. */
const WARM_STEP_MS = 120;
/** Everyday effects render first; the music's instruments follow in the order the score needs them. */
const WARM_FIRST: SfxName[] = [
  "tap",
  "build",
  "road",
  "coin",
  "demolish",
  "upgrade",
  "ship",
  "alert",
  "danger",
  "speed_01",
  "speed_10",
  "speed_12",
  "speed_21",
  "speed_23",
  "speed_32",
];

/** Nodes that play together and are stopped and disconnected together. */
interface Voice {
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
  music: boolean;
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

interface MusicState {
  piece: Piece;
  /** Context time at which the piece's time zero falls. */
  start: number;
  index: number;
}

// A slow rolling surf and a softer lapping layer on coprime cycles (~9.5 s and ~5.8 s).
const WAVE_LAYERS: WaveLayer[] = [
  { rate: 0.92, filter: "lowpass", freq: 300, q: 0.65, level: 0.036, lfoHz: 0.105, sweep: 135, swell: 0.018, offset: 0 },
  { rate: 1.08, filter: "bandpass", freq: 680, q: 1.15, level: 0.012, lfoHz: 0.173, sweep: 175, swell: 0.007, offset: 1.75 },
];

function readFlag(key: string, fallback = true): boolean {
  try {
    const value = localStorage.getItem(key);
    return value == null ? fallback : value !== "false";
  } catch {
    return fallback; // Storage can be blocked (private browsing); default to on.
  }
}

function writeSetting(key: string, value: boolean | number): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Storage can be blocked or full; the preference then lasts only for this session.
  }
}

type CachedNote = Pick<RenderedSample, "loopStart" | "loopEnd"> & { buffer: AudioBuffer };

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private ambienceBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private readonly faders: Partial<Record<AudioChannel, GainNode>> = {};
  private readonly levels = { music: readLevel("music"), effects: readLevel("effects"), voice: readLevel("voice") };
  private readonly remembered = { ...this.levels };
  private fadingUntil = 0;
  private gullTimer: ReturnType<typeof setTimeout> | null = null;
  private duck: GainNode | null = null;
  private readonly channels = new Map<InstrumentName, AudioNode>();
  private reverb: ConvolverNode | null = null;
  private surfNoise: AudioBuffer | null = null;
  private ambience: Voice | null = null;
  private readonly voices = new Set<Voice>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  private readonly samples = new Map<string, CachedNote>();
  private readonly sfxBuffers = new Map<string, AudioBuffer>();
  private readonly sfxCounts = new Map<SfxName, number>();

  private _enabled = readFlag(SOUND_STORAGE_KEY);
  private _effectsEnabled = readFlag(EFFECTS_STORAGE_KEY);
  private _musicEnabled = readFlag(MUSIC_STORAGE_KEY);
  // Respect music-only and silent installs on the first update with a narrator.
  private _voiceEnabled = readFlag(VOICE_STORAGE_KEY, this._effectsEnabled);
  private narrator?: HarborVoice;
  private greeting: Greeting | null = null;
  private unlocked = false;
  private disposed = false;
  private broken = false;

  private music: MusicState | null = null;
  private musicTimer: ReturnType<typeof setTimeout> | null = null;
  private musicPlayedOnce = false;
  private intensity = 0.5;
  private night = false;
  private lastTheme: ThemeId | null = null;
  private readonly musicRng = new Rng(Math.floor(Math.random() * 2 ** 31));
  private nextRoadAt = 0;
  private speedCue: { voice: Voice; gain: GainNode } | null = null;
  private speedCueToken = 0;
  private readonly warmNotes = (Object.keys(INSTRUMENTS) as InstrumentName[]).flatMap((name) =>
    INSTRUMENTS[name].roots.map((root) => `${name}:${root}`),
  );
  private readonly warmEffects = [...WARM_FIRST, ...SFX_NAMES.filter((name) => !WARM_FIRST.includes(name))];
  private readonly urgentEffects: Array<{
    name: SfxName;
    variant: number;
    key: string;
    callbacks: Array<(buffer: AudioBuffer) => void>;
  }> = [];
  private warmer?: Worker;
  private workerBusy = false;
  private workerFailed = false;
  private warmTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) this.halt();
    else this.resume();
  };

  private readonly onPageHide = (): void => this.halt();

  constructor(private readonly persistSettings = true) {
    if (this.persistSettings) writeSetting(VOICE_STORAGE_KEY, this._voiceEnabled);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    window.addEventListener("pagehide", this.onPageHide);
  }

  /** Master switch for music, effects, ambience and narration. */
  public get enabled(): boolean {
    return this._enabled;
  }

  public set enabled(value: boolean) {
    this._enabled = value;
    if (this.persistSettings) writeSetting(SOUND_STORAGE_KEY, value);
    if (value) this.resume(MUSIC_TOGGLE_DELAY_MS);
    else this.halt();
  }

  /** Music only; it plays when both this and the master switch are on. */
  public get musicEnabled(): boolean {
    return this._musicEnabled;
  }

  public set musicEnabled(value: boolean) {
    if (value === this._musicEnabled) return;
    this._musicEnabled = value;
    if (this.persistSettings) writeSetting(MUSIC_STORAGE_KEY, value);
    if (!value) this.stopMusic(true);
    this.syncChannels();
  }

  /** Zero means silent. A mute never overwrites the last audible level. */
  public get mix(): AudioMix {
    return {
      music: this.enabled && this._musicEnabled ? this.levels.music : 0,
      effects: this.enabled && this._effectsEnabled ? this.levels.effects : 0,
      voice: this.enabled && this._voiceEnabled ? this.levels.voice : 0,
      theme: this.music?.piece.themeId ?? null,
    };
  }

  private syncChannels(): void {
    if (!this.canPlay()) return this.halt();
    this.resume(MUSIC_TOGGLE_DELAY_MS);
  }

  private setEffects(active: boolean): void {
    if (this._effectsEnabled === active) return;
    this._effectsEnabled = active;
    if (this.persistSettings) writeSetting(EFFECTS_STORAGE_KEY, active);
    if (!active) {
      this.speedCueToken++;
      for (const effect of this.urgentEffects) effect.callbacks.length = 0;
      this.cancel(this.gullTimer);
      if (this.duck && this.ctx) {
        const g = this.duck.gain;
        const now = this.ctx.currentTime;
        g.cancelScheduledValues(now);
        g.setValueAtTime(g.value, now);
        g.linearRampToValueAtTime(1, now + 0.08);
      }
      this.ambience = null;
      this.nextRoadAt = 0;
      for (const voice of this.voices) if (!voice.music) this.release(voice);
    }
    this.syncChannels();
  }

  private setVoice(active: boolean): void {
    if (this._voiceEnabled === active) return;
    this._voiceEnabled = active;
    if (this.persistSettings) writeSetting(VOICE_STORAGE_KEY, active);
    if (!active) {
      this.greeting = null;
      this.narrator?.stop();
    }
    this.syncChannels();
  }

  public enterIsland(greeting: Greeting | null): void {
    this.narrator?.reset();
    this.greeting = this.enabled && this._voiceEnabled ? greeting : null;
  }

  public narrate(codes: readonly string[]): void {
    if (this._voiceEnabled && this.canPlay()) this.narrator?.offer(codes, performance.now());
  }

  public updateNarration(now: number): void {
    if (!this._voiceEnabled || !this.canPlay() || !this.narrator || this.ctx?.state !== "running") return;
    if (this.greeting) {
      this.narrator.offer([this.greeting], now);
      this.greeting = null;
    }
    this.narrator.update(now);
  }

  public previewVoice(): void {
    this.unlock();
    if (this._voiceEnabled && this.canPlay()) {
      this.greeting = null;
      this.narrator?.preview();
    }
  }

  public setVolume(channel: AudioChannel, percent: number, commit = true): void {
    if (!Number.isFinite(percent)) return;
    const level = Math.min(100, Math.max(0, Math.round(percent)));
    // During a drag use the live gain, but only save the final nonzero value.
    // Dragging to silence and tapping "on" restores the setting before the drag.
    if (commit && level && level !== this.remembered[channel]) {
      this.remembered[channel] = level;
      if (this.persistSettings) writeSetting(volumeKey(channel), level);
    }
    if (level && level !== this.levels[channel]) {
      this.levels[channel] = level;
      const gain = this.faders[channel]?.gain;
      if (gain && this.ctx) {
        const now = this.ctx.currentTime;
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(gain.value, now);
        gain.linearRampToValueAtTime(gainFor(level), now + 0.035);
      }
    }
    // Moving one fader out of master mute should bring up only that channel.
    if (!this.enabled && level) {
      if (channel !== "music") this.musicEnabled = false;
      if (channel !== "effects") this.setEffects(false);
      if (channel !== "voice") this.setVoice(false);
    }
    if (channel === "music") this.musicEnabled = level > 0;
    else if (channel === "effects") this.setEffects(level > 0);
    else this.setVoice(level > 0);
    if (level) {
      if (!this.enabled) this.enabled = true;
      this.unlockFromGesture();
    }
  }

  public toggleChannel(channel: AudioChannel): void {
    this.setVolume(channel, this.mix[channel] ? 0 : this.remembered[channel]);
  }

  public nextPiece(): void {
    if (!this.mix.music) return;
    this.unlockFromGesture();
    this.stopMusic(true);
    this.startMusicSoon(0, true);
  }

  /** Call from a user gesture; browsers only allow audio to start there. */
  public unlock(): void {
    this.unlocked = !this.disposed;
    this.resume();
  }

  public toggle(): boolean {
    if (!this._musicEnabled && !this._effectsEnabled && !this._voiceEnabled) {
      this.setVolume("music", this.remembered.music);
      this.setVolume("effects", this.remembered.effects);
      this.setVolume("voice", this.remembered.voice);
    } else this.enabled = !this._enabled;
    if (this._enabled) {
      this.unlock();
      this.playTap();
    }
    return this._enabled;
  }

  public toggleMusic(): boolean {
    this.unlockFromGesture();
    this.musicEnabled = !this._musicEnabled;
    return this._musicEnabled;
  }

  /**
   * How lively the island is, from 0 (a quiet start) to 1 (a bustling town). Shapes
   * the arrangement of the next piece: fuller accompaniment, drums, a wider dynamic arc.
   */
  public setMusicIntensity(level: number): void {
    this.intensity = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0.5;
  }

  /** Waves continue through the night. Gulls return on the next daytime call. */
  public setNight(night: boolean): void {
    this.night = night;
  }

  public playTap(): void {
    this.unlockFromGesture();
    this.sfx("tap");
  }

  public playBuskers(): void {
    this.unlockFromGesture();
    this.sfx("buskers", { rate: 1 });
  }

  public playRotate(): void {
    this.unlockFromGesture();
    this.sfx("rotate");
  }

  public playBuild(): void {
    this.unlockFromGesture();
    this.sfx("build");
  }

  /**
   * Cobblestones settling. Rapid calls (dragging out a road) queue as a short
   * cascade of stones instead of piling up on top of each other.
   */
  public playRoad(): void {
    this.unlockFromGesture();
    const ctx = this._effectsEnabled && this.canPlay() ? this.context() : null;
    if (!ctx) return;
    const now = ctx.currentTime;
    const at = Math.max(now, this.nextRoadAt);
    if (at - now > 0.3) return;
    this.nextRoadAt = at + 0.065;
    this.sfx("road", { at, gain: at > now ? 0.75 : 1 });
  }

  public playDemolish(): void {
    this.unlockFromGesture();
    this.sfx("demolish");
  }

  public playCoin(): void {
    this.unlockFromGesture();
    this.sfx("coin");
  }

  /** A merchant ship docking: ship's bell, the hull against the quay, ropes taking the strain. */
  public playShip(): void {
    this.sfx("ship");
  }

  /** Setting sail on a voyage: canvas filling, rigging, and a rising lute and flute. */
  public playSail(): void {
    this.unlockFromGesture();
    this.sfx("sail");
    this.duckMusic(2.2);
  }

  /** A short contextual sound for a selected building type, e.g. "smithy" or "fishery". */
  public playSelect(type: string): void {
    this.unlockFromGesture();
    this.sfx(selectSfxFor(type));
  }

  /**
   * A short musical cue for a deliberate speed change by the player: a falling motif
   * for pause, its rising mirror for resume, and stepped strikes between 1×, 2× and 3×
   * that end on the destination's own note. Identical speeds play nothing. A new cue
   * quickly fades out one still ringing, so rapid taps never pile up. Sound itself
   * always runs in real time: music and waves ignore the game speed.
   */
  public playSpeedChange(from: GameSpeed, to: GameSpeed): void {
    const name = speedSfxFor(from, to);
    if (!name) return;
    this.unlockFromGesture();
    const ctx = this._effectsEnabled && this.canPlay() ? this.context() : null;
    if (!ctx) return;
    const token = ++this.speedCueToken;
    this.chokeSpeedCue(ctx.currentTime);
    // Exact tuning: the cue's pitch tells the speed, and it sits in key with the music.
    this.sfx(name, {
      rate: 1,
      shouldPlay: () => token === this.speedCueToken,
      onPlay: (cue) => {
        this.speedCue = cue;
      },
    });
  }

  // Upgrade and alert sounds come from simulation notices, never from a gesture,
  // so they play only once audio is already unlocked.
  public playUpgrade(): void {
    this.sfx("upgrade");
    this.duckMusic(2);
  }

  public playAlert(isDanger: boolean): void {
    this.sfx(isDanger ? "danger" : "alert");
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
    this.samples.clear();
    this.sfxBuffers.clear();
    this.channels.clear();
  }

  private canPlay(): boolean {
    return this._enabled && (this._effectsEnabled || this._musicEnabled || this._voiceEnabled) && this.unlocked && !document.hidden;
  }

  private musicAllowed(): boolean {
    return this._musicEnabled && this.canPlay();
  }

  private unlockFromGesture(): void {
    if ((!this.unlocked || this.ctx?.state !== "running") && navigator.userActivation?.isActive) this.unlock();
  }

  /** Returns the audio context, creating it and the mixing graph on first use; null if the browser refuses. */
  private context(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (this.broken) return null;
    let ctx: AudioContext;
    try {
      ctx = new window.AudioContext();
    } catch {
      this.broken = true;
      return null; // Audio is optional; the game keeps running silently.
    }
    try {
      this.buildGraph(ctx);
    } catch {
      this.broken = true;
      void ctx.close().catch(() => {});
      return null;
    }
    this.ctx = ctx;
    return ctx;
  }

  /**
   * master -> gentle compressor -> speakers. Ambience, effects and music (through a
   * ducking stage) feed the master; music and effects also share a warm hall reverb.
   */
  private buildGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = MASTER_LEVEL;
    if (typeof ctx.createDynamicsCompressor === "function") {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 12;
      comp.ratio.value = 3;
      comp.attack.value = 0.01;
      comp.release.value = 0.25;
      master.connect(comp);
      comp.connect(ctx.destination);
    } else {
      master.connect(ctx.destination);
    }

    const background = ctx.createGain();
    background.connect(master);
    const speech = ctx.createGain();
    speech.gain.value = gainFor(this.levels.voice);
    speech.connect(master);
    this.faders.voice = speech;
    this.narrator = new HarborVoice(ctx, speech, background);

    const effectsLevel = ctx.createGain();
    this.faders.effects = effectsLevel;
    effectsLevel.gain.value = gainFor(this.levels.effects);
    effectsLevel.connect(background);
    const musicLevel = ctx.createGain();
    this.faders.music = musicLevel;
    musicLevel.gain.value = gainFor(this.levels.music);
    const ambience = ctx.createGain();
    ambience.connect(effectsLevel);
    const sfx = ctx.createGain();
    sfx.gain.value = SFX_LEVEL;
    sfx.connect(effectsLevel);
    const duck = ctx.createGain();
    duck.connect(background);
    const music = ctx.createGain();
    music.gain.value = 0;
    music.connect(musicLevel);
    musicLevel.connect(duck);

    if (typeof ctx.createConvolver === "function") {
      const reverb = ctx.createConvolver();
      this.reverb = reverb;
      const wet = ctx.createGain();
      wet.gain.value = 0.55;
      reverb.connect(wet);
      wet.connect(background);
      const musicSend = ctx.createGain();
      musicSend.gain.value = 0.55;
      musicLevel.connect(musicSend);
      musicSend.connect(reverb);
      const sfxSend = ctx.createGain();
      sfxSend.gain.value = 0.14;
      effectsLevel.connect(sfxSend);
      sfxSend.connect(reverb);
    }

    for (const [name, channel] of Object.entries(INSTRUMENT_MIX) as [InstrumentName, (typeof INSTRUMENT_MIX)[InstrumentName]][]) {
      const gain = ctx.createGain();
      gain.gain.value = channel.level;
      if (typeof ctx.createStereoPanner === "function") {
        const pan = ctx.createStereoPanner();
        pan.pan.value = channel.pan;
        gain.connect(pan);
        pan.connect(music);
      } else {
        gain.connect(music);
      }
      this.channels.set(name, gain);
    }

    this.ambienceBus = ambience;
    this.sfxBus = sfx;
    this.musicBus = music;
    this.duck = duck;
  }

  private installCoast(ctx: AudioContext, { left, right, surf }: Coast): void {
    this.surfNoise = this.toBuffer(ctx, surf, ctx.sampleRate);
    if (this.reverb) {
      const ir = ctx.createBuffer(2, left.length, ctx.sampleRate);
      ir.getChannelData(0).set(left);
      ir.getChannelData(1).set(right);
      this.reverb.buffer = ir;
    }
    if (this.canPlay() && this._effectsEnabled && !this.ambience) this.startAmbience(ctx);
  }

  /** Resumes playback and starts the coastal ambience and music if sound is allowed right now. */
  private resume(delay = this.musicPlayedOnce ? RESUME_MUSIC_DELAY_MS : FIRST_MUSIC_DELAY_MS): void {
    const ctx = this.canPlay() ? this.context() : null;
    if (!ctx) return;
    // A previous suspend may still be queued even when the reported state is running.
    void ctx.resume().catch(() => {});
    if (this.surfNoise && this._effectsEnabled && !this.ambience) this.startAmbience(ctx);
    this.startMusicSoon(delay);
    this.warm();
  }

  /** Stops every sound and pending timer and suspends the context. */
  private halt(): void {
    this.narrator?.stop();
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
    this.gullTimer = null;
    this.nextRoadAt = 0;
    this.speedCueToken += 1;
    this.urgentEffects.length = 0;
    for (const voice of this.voices) this.release(voice);
    this.ambience = null;
    this.music = null;
    this.fadingUntil = 0;
    this.musicTimer = null;
    this.warmTimer = null;
    this.stopWarmer();
    if (this.ctx?.state === "running") void this.ctx.suspend().catch(() => {});
  }

  private later(delayMs: number, fn: () => void): ReturnType<typeof setTimeout> | null {
    if (!this.canPlay()) return null;
    const id = setTimeout(() => {
      this.timers.delete(id);
      if (this.canPlay()) fn();
    }, delayMs);
    this.timers.add(id);
    return id;
  }

  private cancel(id: ReturnType<typeof setTimeout> | null): void {
    if (id === null) return;
    clearTimeout(id);
    this.timers.delete(id);
  }

  private play(sources: AudioScheduledSourceNode[], nodes: AudioNode[], startAt: number, stopAt: number, music = false, offset = 0): Voice {
    const voice: Voice = { sources, nodes, music };
    this.voices.add(voice);
    for (const source of sources) {
      if (offset > 0) (source as AudioBufferSourceNode).start(startAt, offset);
      else source.start(startAt);
      source.stop(stopAt);
    }
    sources[0]!.onended = () => this.release(voice);
    return voice;
  }

  private release(voice: Voice): void {
    if (!this.voices.delete(voice)) return;
    if (this.speedCue?.voice === voice) this.speedCue = null;
    for (const source of voice.sources) {
      try {
        source.stop();
      } catch {
        // Older Safari throws when a source is stopped twice; it is silent either way.
      }
    }
    for (const node of voice.nodes) node.disconnect();
  }

  private toBuffer(ctx: AudioContext, data: Float32Array, sampleRate: number): AudioBuffer {
    const buffer = ctx.createBuffer(1, data.length, sampleRate);
    buffer.getChannelData(0).set(data);
    return buffer;
  }

  // ----- Sound effects -----------------------------------------------------------

  private sfxVariant(ctx: AudioContext, name: SfxName, variant: number): AudioBuffer {
    const key = `${name}:${variant}`;
    let buffer = this.sfxBuffers.get(key);
    if (!buffer) {
      buffer = this.toBuffer(ctx, renderSfx(name, SFX_SAMPLE_RATE, variant + 1), SFX_SAMPLE_RATE);
      this.sfxBuffers.set(key, buffer);
    }
    return buffer;
  }

  private stopWarmer() {
    this.warmer?.terminate();
    this.warmer = undefined;
    this.workerBusy = false;
  }

  private canUseWorker(): boolean {
    return !this.workerFailed && typeof Worker !== "undefined";
  }

  private hasWarmWork(): boolean {
    return (
      (this._effectsEnabled && (this.urgentEffects.length > 0 || this.warmEffects.length > 0)) ||
      (this._musicEnabled && this.warmNotes.length > 0)
    );
  }

  private pumpWorker(): void {
    const worker = this.warmer;
    const ctx = this.ctx;
    if (!worker || this.workerBusy) return;
    if (!ctx || !this.canPlay() || !this.hasWarmWork()) return this.stopWarmer();

    if (!this.surfNoise) {
      this.workerBusy = true;
      worker.onmessage = ({ data }: MessageEvent<Coast>) => {
        if (worker !== this.warmer) return;
        this.workerBusy = false;
        this.installCoast(ctx, data);
        this.pumpWorker();
      };
      worker.postMessage({ coast: ctx.sampleRate } satisfies WarmRequest);
      return;
    }

    const urgent = this._effectsEnabled ? this.urgentEffects[0] : undefined;
    const effect = !urgent && this._effectsEnabled ? this.warmEffects[0] : undefined;
    const job: WarmRequest = urgent
      ? urgent.variant > 0
        ? { effect: urgent.name, variant: urgent.variant }
        : { effect: urgent.name }
      : effect && (WARM_FIRST.includes(effect) || !this._musicEnabled || !this.warmNotes.length)
        ? { effect }
        : { note: this.warmNotes[0]! };

    this.workerBusy = true;
    worker.onmessage = ({ data: sample }: MessageEvent<RenderedSample>) => {
      if (worker !== this.warmer) return;
      this.workerBusy = false;
      if (urgent) {
        const idx = this.urgentEffects.indexOf(urgent);
        if (idx !== -1) this.urgentEffects.splice(idx, 1);
        let buffer = this.sfxBuffers.get(urgent.key);
        if (!buffer) {
          buffer = this.toBuffer(ctx, sample.data, sample.sampleRate);
          this.sfxBuffers.set(urgent.key, buffer);
        }
        if (urgent.variant === 0) {
          const warmIdx = this.warmEffects.indexOf(urgent.name);
          if (warmIdx !== -1) this.warmEffects.splice(warmIdx, 1);
        }
        for (const cb of urgent.callbacks) cb(buffer);
      } else if ("effect" in job) {
        this.warmEffects.shift();
        const key = job.effect + ":0";
        if (!this.sfxBuffers.has(key)) this.sfxBuffers.set(key, this.toBuffer(ctx, sample.data, sample.sampleRate));
      } else {
        this.warmNotes.shift();
        if (!this.samples.has(job.note)) {
          this.samples.set(job.note, this.cacheNote(ctx, sample));
        }
      }
      this.pumpWorker();
    };
    worker.postMessage(job);
  }

  private queueEffectRender(name: SfxName, variant: number, onReady?: (buffer: AudioBuffer) => void): void {
    const key = `${name}:${variant}`;
    let entry = this.urgentEffects.find((item) => item.key === key);
    if (!entry) {
      entry = { name, variant, key, callbacks: [] };
      this.urgentEffects.push(entry);
    }
    if (onReady) entry.callbacks.push(onReady);
    this.warm();
    this.pumpWorker();
  }

  /** Only one synthesis job can be outstanding. Keep its place in the
   * queue until delivery so suspension or a worker failure loses no notes. */
  private warm(): void {
    if (this.warmTimer !== null || this.warmer) return;
    if (!this.hasWarmWork()) return;

    const step = (): void => {
      this.warmTimer = null;
      const ctx = this.ctx;
      if (!ctx || !this.canPlay() || !this.hasWarmWork()) return this.stopWarmer();
      const urgent = this._effectsEnabled ? this.urgentEffects.shift() : undefined;
      if (urgent) {
        const buffer = this.sfxVariant(ctx, urgent.name, urgent.variant);
        for (const cb of urgent.callbacks) cb(buffer);
      } else {
        const effect = this._effectsEnabled && this.warmEffects[0];
        if (effect && (WARM_FIRST.includes(effect) || !this._musicEnabled || !this.warmNotes.length)) {
          this.sfxVariant(ctx, this.warmEffects.shift()!, 0);
        } else {
          this.sampleByKey(ctx, this.warmNotes.shift()!);
        }
      }
      if (this.hasWarmWork()) this.warmTimer = this.later(WARM_STEP_MS, step);
    };

    if (this.canUseWorker()) {
      try {
        const worker = new Worker(new URL("./warm.worker.ts", import.meta.url), { type: "module" });
        this.warmer = worker;
        worker.onerror = (event) => {
          event.preventDefault();
          if (worker !== this.warmer) return;
          this.workerFailed = true;
          this.stopWarmer();
          this.warm();
        };
        this.pumpWorker();
        return;
      } catch {
        this.stopWarmer();
        this.workerFailed = true;
      }
    }
    if (!this.surfNoise && this.ctx) this.installCoast(this.ctx, renderCoast(this.ctx.sampleRate));
    this.warmTimer = this.later(WARM_STEP_MS, step);
  }

  private sfx(
    name: SfxName,
    opts: {
      at?: number;
      gain?: number;
      rate?: number;
      shouldPlay?: () => boolean;
      onPlay?: (cue: { voice: Voice; gain: GainNode }) => void;
    } = {},
  ): { voice: Voice; gain: GainNode } | null {
    const ctx = this.canPlay() ? this.context() : null;
    if (!ctx || !this._effectsEnabled || !this.sfxBus) return null;
    const playBuffer = (buffer: AudioBuffer) => {
      if (opts.shouldPlay && !opts.shouldPlay()) return null;
      const start = Math.max(ctx.currentTime, opts.at ?? 0);
      // A slight random tuning keeps repeated effects from sounding mechanical.
      const rate = opts.rate ?? 1 + (Math.random() * 2 - 1) * 0.025;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      const gain = ctx.createGain();
      gain.gain.value = opts.gain ?? 1;
      source.connect(gain);
      gain.connect(this.sfxBus!);
      const cue = { voice: this.play([source], [source, gain], start, start + buffer.duration / rate + 0.05), gain };
      opts.onPlay?.(cue);
      return cue;
    };

    const count = this.sfxCounts.get(name) ?? 0;
    this.sfxCounts.set(name, count + 1);
    const variant = count % sfxVariants(name);
    const key = `${name}:${variant}`;
    const cached = this.sfxBuffers.get(key);
    if (cached) return playBuffer(cached);

    if (this.canUseWorker()) {
      if (variant > 0) {
        const fallback = this.sfxBuffers.get(`${name}:0`);
        if (fallback) {
          this.queueEffectRender(name, variant);
          return playBuffer(fallback);
        }
      }
      this.queueEffectRender(name, variant, (buffer) => {
        if (this.ctx === ctx && this._effectsEnabled && this.sfxBus && this.canPlay()) playBuffer(buffer);
      });
      return null;
    }

    return playBuffer(this.sfxVariant(ctx, name, variant));
  }

  /** Fades out a speed cue that is still ringing, without a click. */
  private chokeSpeedCue(now: number): void {
    const cue = this.speedCue;
    this.speedCue = null;
    if (!cue || !this.voices.has(cue.voice)) return;
    const g = cue.gain.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + SPEED_CUE_CHOKE_S);
    for (const source of cue.voice.sources) {
      try {
        source.stop(now + SPEED_CUE_CHOKE_S + 0.01);
      } catch {
        this.release(cue.voice);
      }
    }
  }

  /** Lowers the music briefly so a celebration sound can be heard clearly. */
  private duckMusic(seconds: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.duck || !this._effectsEnabled || !this.musicAllowed()) return;
    const now = ctx.currentTime;
    const g = this.duck.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    const level = 1 - 0.55 * Math.min(1, gainFor(this.levels.effects));
    g.linearRampToValueAtTime(level, now + 0.12);
    g.setValueAtTime(level, now + seconds * 0.6);
    g.linearRampToValueAtTime(1, now + seconds + 0.8);
  }

  // ----- Music -------------------------------------------------------------------

  private startMusicSoon(delayMs: number, manual = false): void {
    if (!this.musicAllowed() || this.music || this.musicTimer !== null) return;
    const remainingFade = (this.fadingUntil - (this.ctx?.currentTime ?? 0)) * 1000;
    this.musicTimer = this.later(Math.max(delayMs, remainingFade), () => {
      this.musicTimer = null;
      this.beginPiece(manual);
    });
  }

  private stopMusic(fade: boolean): void {
    this.cancel(this.musicTimer);
    this.musicTimer = null;
    if (!this.music) return;
    this.music = null;
    const ctx = this.ctx;
    const bus = this.musicBus;
    const stopAt = ctx ? ctx.currentTime + (fade ? 0.4 : 0) : 0;
    this.fadingUntil = stopAt;
    if (ctx && bus && fade) {
      bus.gain.cancelScheduledValues(ctx.currentTime);
      bus.gain.setValueAtTime(bus.gain.value, ctx.currentTime);
      bus.gain.linearRampToValueAtTime(0, stopAt);
    }
    for (const voice of this.voices) {
      if (!voice.music) continue;
      if (!fade || !ctx) {
        this.release(voice);
        continue;
      }
      for (const source of voice.sources) {
        try {
          source.stop(stopAt);
        } catch {
          this.release(voice);
        }
      }
    }
  }

  private beginPiece(manual: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus || !this.musicAllowed() || this.music) return;
    const theme = !this.lastTheme ? (this.night ? "abendsegel" : "morgenhafen")
      : manual ? THEME_IDS[(THEME_IDS.indexOf(this.lastTheme) + 1) % THEME_IDS.length]!
      : nextTheme(this.lastTheme, this.musicRng);
    this.lastTheme = theme;
    const piece = composePiece(theme, Math.floor(this.musicRng.next() * 2 ** 31), this.night ? this.intensity * 0.35 : this.intensity);
    // Render what the opening needs now if background warming has not reached it yet.
    for (const e of piece.events) {
      if (e.time > 3) break;
      this.sample(ctx, e);
    }
    const now = ctx.currentTime;
    this.music = { piece, start: now + 0.3, index: 0 };
    this.musicPlayedOnce = true;
    const g = this.musicBus.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(0.0001, now);
    g.linearRampToValueAtTime(MUSIC_LEVEL, now + 1.2);
    this.musicTick();
  }

  private musicTick(): void {
    this.musicTimer = null;
    const ctx = this.ctx;
    const state = this.music;
    if (!ctx || !state || !this.musicAllowed()) return;
    if (ctx.state === "running") {
      const now = ctx.currentTime;
      const events = state.piece.events;
      while (state.index < events.length && state.start + events[state.index]!.time < now + MUSIC_LOOKAHEAD) {
        const event = events[state.index]!;
        const when = state.start + event.time;
        if (when >= now - 0.03) this.playNote(ctx, event, Math.max(when, now));
        state.index++;
      }
      if (state.index >= events.length && now >= state.start + state.piece.duration) {
        this.music = null;
        this.startMusicSoon(REST_MIN_MS + this.musicRng.next() * (REST_MAX_MS - REST_MIN_MS));
        return;
      }
    }
    this.musicTimer = this.later(MUSIC_TICK_MS, () => this.musicTick());
  }

  private sampleKey(event: NoteEvent): string {
    return `${event.instrument}:${sampleFor(event.instrument, event.midi).root}`;
  }

  // The AudioBuffer owns the PCM after upload. Retain the loop markers
  // without keeping another entire orchestra of Float32Arrays on iPad.
  private cacheNote(ctx: AudioContext, { data, sampleRate, loopStart, loopEnd }: RenderedSample): CachedNote {
    return { buffer: this.toBuffer(ctx, data, sampleRate), loopStart, loopEnd };
  }

  private sampleByKey(ctx: AudioContext, key: string): CachedNote {
    let entry = this.samples.get(key);
    if (!entry) {
      const [instrument, root] = key.split(":") as [InstrumentName, string];
      const spec = INSTRUMENTS[instrument];
      const sample = spec.render(Number(root), spec.sampleRate, 1);
      entry = this.cacheNote(ctx, sample);
      this.samples.set(key, entry);
    }
    return entry;
  }

  private sample(ctx: AudioContext, event: NoteEvent): CachedNote {
    return this.sampleByKey(ctx, this.sampleKey(event));
  }

  private playNote(ctx: AudioContext, event: NoteEvent, when: number): void {
    const channel = this.channels.get(event.instrument);
    if (!channel) return;
    const { rate } = sampleFor(event.instrument, event.midi);
    const { loopStart, loopEnd, buffer } = this.sample(ctx, event);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    if (loopStart !== undefined && loopEnd !== undefined) {
      source.loop = true;
      source.loopStart = loopStart;
      source.loopEnd = loopEnd;
    }

    const { offset, points, end } = noteShape(event, source.loop ? Infinity : buffer.duration / rate);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, when);
    for (const [time, level] of points.slice(1)) gain.gain.linearRampToValueAtTime(level, when + time);
    source.connect(gain);
    gain.connect(channel);
    this.play([source], [source, gain], when, when + end + 0.02, true, offset);
  }

  // ----- Ambience ----------------------------------------------------------------

  private startAmbience(ctx: AudioContext): void {
    const bus = this.ambienceBus!;
    const now = ctx.currentTime;
    if (!this.surfNoise) return;
    this.scheduleGull(8_000 + Math.random() * 7_000);
    const voice: Voice = { sources: [], nodes: [], music: false };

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
    this.gullTimer = this.later(delayMs, () => {
      const pan = (Math.random() * 2 - 1) * 0.65;
      const pitch = 1350 + Math.random() * 320;
      const volume = 0.013 + Math.random() * 0.008;
      this.gullCry(pitch, 0.42 + Math.random() * 0.12, volume, pan);
      // Sometimes a quieter, slightly lower second cry follows.
      if (Math.random() < 0.35) {
        const echoPitch = pitch * (0.9 + Math.random() * 0.05);
        const echoSeconds = 0.36 + Math.random() * 0.1;
        const waves = this.ambience;
        this.later(340 + Math.random() * 120, () => {
          if (waves === this.ambience) this.gullCry(echoPitch, echoSeconds, volume * 0.72, pan);
        });
      }
      this.scheduleGull(16_000 + Math.random() * 20_000);
    });
  }

  private gullCry(pitch: number, seconds: number, peak: number, pan: number): void {
    if (this.night || !this._effectsEnabled) return;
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
    this.play([osc, vibrato], [osc, vibrato, depth, filter, gain, panner], now, now + seconds + 0.03);
  }
}
