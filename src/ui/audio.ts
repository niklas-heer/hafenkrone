import type { AudioChannel, AudioMix } from "../audio/sound.ts";
import { DE } from "../i18n/de.ts";
import { AUDIO } from "../i18n/audio.ts";
import { icon, type IconName } from "./icons.ts";

export type MixerAction = AudioChannel | "master" | "sample" | "next" | "preview";

const CHANNELS: readonly AudioChannel[] = ["music", "effects", "voice"];

const STRIPS: Record<
  AudioChannel,
  { icon: IconName; subtitle: string; action: MixerAction; actionIcon: IconName; actionLabel: string }
> = {
  music: { icon: "music", subtitle: "", action: "next", actionIcon: "skip", actionLabel: AUDIO.next },
  effects: { icon: "soundOn", subtitle: AUDIO.harbor, action: "sample", actionIcon: "play", actionLabel: AUDIO.sample },
  voice: { icon: "voice", subtitle: AUDIO.narrator, action: "preview", actionIcon: "play", actionLabel: AUDIO.preview },
};

function strip(channel: AudioChannel): string {
  const label = AUDIO[channel];
  const cfg = STRIPS[channel];
  return `<section class="mix-strip" data-strip="${channel}">
    <div class="mix-row">
      <strong>${icon(cfg.icon)}${label}</strong>
      <button class="mix-switch" data-action="mix" data-id="${channel}" aria-label="${label}" aria-pressed="false"></button>
    </div>
    <div class="mix-row">
      <input type="range" id="mix-${channel}" data-volume="${channel}" min="0" max="100" step="1" aria-label="${AUDIO.volume(label)}">
      <span class="mix-percent" aria-hidden="true"></span>
    </div>
    <div class="mix-row mix-preview">
      <span>${cfg.subtitle}</span>
      <button class="btn btn-ghost" data-action="mix" data-id="${cfg.action}">
        ${icon(cfg.actionIcon)}${cfg.actionLabel}
      </button>
    </div>
  </section>`;
}

export function renderMixer(): string {
  return `${CHANNELS.map(strip).join("")}
    <button class="btn btn-teal mix-master" data-action="mix" data-id="master"></button>`;
}

// Retain the native sliders, pointer capture and focus while settings or the song change.
export function syncMixer(root: HTMLElement, mix: AudioMix): void {
  for (const channel of CHANNELS) {
    const row = root.querySelector<HTMLElement>(`[data-strip="${channel}"]`)!;
    const level = mix[channel];
    const slider = row.querySelector("input")!;
    if (slider.valueAsNumber !== level) slider.valueAsNumber = level;
    const value = DE.percent(level);
    const percent = row.querySelector(".mix-percent")!;
    if (percent.textContent !== value) {
      percent.textContent = value;
      slider.setAttribute("aria-valuetext", value);
      slider.style.setProperty("--volume", `${level}%`);
      const button = row.querySelector(".mix-switch")!;
      button.setAttribute("aria-pressed", String(level > 0));
      button.textContent = level ? AUDIO.on : AUDIO.off;
      row.querySelector<HTMLButtonElement>(".mix-preview button")!.disabled = !level;
    }
  }
  const track = root.querySelector('[data-strip="music"] .mix-preview span')!;
  const title = !mix.music ? AUDIO.instruments : mix.theme ? AUDIO.themes[mix.theme] : AUDIO.rest;
  if (track.textContent !== title) track.textContent = title;
  const master = root.querySelector(".mix-master")!;
  const audible = Boolean(mix.music || mix.effects || mix.voice);
  const text = audible ? AUDIO.mute : AUDIO.restore;
  if (master.textContent !== text) master.innerHTML = icon(audible ? "soundOff" : "soundOn") + text;
}
