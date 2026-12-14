/**
 * Synthesized maritime & wooden UI sound effects via Web Audio API.
 * Requires zero external audio assets and cleanly unlocks on first iPad touch.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  public enabled = true;

  public unlock(): void {
    if (!this.enabled) return;
    if (!this.ctx && typeof window !== "undefined") {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
  }

  public toggle(): boolean {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this.unlock();
      this.playTap();
    }
    return this.enabled;
  }

  public playTap(): void {
    this.tone(420, 0.045, "triangle", 0.05, 320);
  }

  public playBuild(): void {
    // Warm wooden hammer tap (two quick pulses)
    this.tone(185, 0.09, "triangle", 0.14, 95);
    setTimeout(() => {
      this.tone(260, 0.07, "sine", 0.09, 140);
    }, 55);
  }

  public playDemolish(): void {
    this.tone(150, 0.14, "sawtooth", 0.06, 65);
  }

  public playCoin(): void {
    this.tone(880, 0.08, "sine", 0.08, 1020);
    setTimeout(() => {
      this.tone(1320, 0.12, "sine", 0.07, 1320);
    }, 60);
  }

  public playUpgrade(): void {
    // Warm cheerful 3-note chime
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      setTimeout(() => {
        this.tone(freq, 0.24, "triangle", 0.09, freq);
      }, i * 90);
    });
  }

  public playAlert(isDanger: boolean): void {
    if (isDanger) {
      this.tone(587.33, 0.18, "triangle", 0.11, 520);
      setTimeout(() => this.tone(440, 0.24, "triangle", 0.1, 415), 140);
    } else {
      this.tone(659.25, 0.18, "sine", 0.07, 659.25);
    }
  }

  private tone(
    startFreq: number,
    durationSec: number,
    type: OscillatorType,
    volume: number,
    endFreq: number,
  ): void {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + durationSec);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }
}
