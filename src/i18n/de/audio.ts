import type { ThemeId } from "../../audio/music.ts";

export const AUDIO = {
  title: "Musik & Ton",
  music: "Musik",
  effects: "Geräusche",
  voice: "Hafenmeister",
  instruments: "Fiedel, Holzbläser, Streicher und Harfe",
  harbor: "Wellen, Möwen und Stadtleben",
  narrator: "KI-Stimme des Hafenmeisters",
  themes: {
    morgenhafen: "Morgen im Hafen",
    marktgassen: "Durch die Marktgassen",
    abendsegel: "Segel im Abendrot",
    leuchtfeuer: "Am Leuchtfeuer",
    fischerweise: "Die Weise der Fischer",
    hafenfest: "Hafenfest",
    winterlicht: "Winterlicht",
    nachtwache: "Nachtwache",
  } satisfies Record<ThemeId, string>,
  rest: "Zwischen den Stücken",
  off: "Aus",
  on: "An",
  next: "Nächstes Stück",
  sample: "Schiffsglocke",
  preview: "Anhören",
  mute: "Alles stummschalten",
  restore: "Ton einschalten",
  volume: (name: string) => `Lautstärke für ${name}`,
  status: (music: boolean, effects: boolean, voice = false) => {
    const active = [music && "Musik", effects && "Geräusche", voice && "Hafenmeister"].filter(Boolean) as string[];
    if (!active.length) return "Stumm";
    if (active.length === 1) return `Nur ${active[0]}`;
    return `${active.slice(0, -1).join(", ")} und ${active.at(-1)} an`;
  },
};
