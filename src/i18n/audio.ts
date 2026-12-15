import type { ThemeId } from "../audio/music.ts";

export const AUDIO = {
  title: "Musik & Ton",
  music: "Musik",
  effects: "Geräusche",
  instruments: "Laute, Flöte und Streicher",
  harbor: "Wellen, Möwen und Stadtleben",
  themes: {
    morgenhafen: "Morgen im Hafen",
    marktgassen: "Durch die Marktgassen",
    abendsegel: "Segel im Abendrot",
    leuchtfeuer: "Am Leuchtfeuer",
    fischerweise: "Die Weise der Fischer",
  } satisfies Record<ThemeId, string>,
  rest: "Zwischen den Stücken",
  off: "Aus",
  on: "An",
  next: "Nächstes Stück",
  sample: "Schiffsglocke",
  mute: "Alles stummschalten",
  restore: "Ton einschalten",
  volume: (name: string) => `Lautstärke für ${name}`,
  status: (music: boolean, effects: boolean) =>
    music ? (effects ? "Musik und Geräusche an" : "Nur Musik") : effects ? "Nur Geräusche" : "Stumm",
};
