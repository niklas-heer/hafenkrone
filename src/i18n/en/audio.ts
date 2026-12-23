import type { ThemeId } from "../../audio/music.ts";

export const AUDIO = {
  title: "Music & sound",
  music: "Music",
  effects: "Sound effects",
  voice: "Harbour Master",
  instruments: "Fiddle, woodwinds, strings and harp",
  harbor: "Waves, gulls and town life",
  narrator: "The Harbour Master’s AI voice",
  themes: {
    morgenhafen: "Morning in the Harbour",
    marktgassen: "Through the Market Lanes",
    abendsegel: "Sails at Sunset",
    leuchtfeuer: "By the Lighthouse",
    fischerweise: "The Fishers’ Tune",
    hafenfest: "Harbour Fair",
    winterlicht: "Winter Light",
    nachtwache: "The Night Watch",
  } satisfies Record<ThemeId, string>,
  rest: "Between pieces",
  off: "Off",
  on: "On",
  next: "Next piece",
  sample: "Ship’s bell",
  preview: "Listen",
  mute: "Mute all",
  restore: "Turn sound on",
  volume: (name: string) => `${name} volume`,
  status: (music: boolean, effects: boolean, voice = false) => {
    const active = [music && "Music", effects && (music ? "sound effects" : "Sound effects"), voice && "Harbour Master"].filter(Boolean) as string[];
    if (!active.length) return "Muted";
    if (active.length === 1) return `${active[0]} only`;
    return `${active.slice(0, -1).join(", ")} and ${active.at(-1)} on`;
  },
};
