/** German copy for the maritime atlas, islands, ranks and achievements. */
import { ISLANDS } from "../../engine/voyages.ts";
import { formatNumber } from "./de.ts";

export interface IslandCopy {
  readonly name: string;
  readonly subtitle: string;
  readonly coords: string;
  readonly desc: string;
}

export interface AchievementCopy {
  readonly name: string;
  readonly desc: string;
}

export interface RankCopy {
  readonly name: string;
  readonly motto: string;
}

export const ATLAS_ISLANDS: Readonly<Record<string, IslandCopy>> = {
  heimat: {
    name: "Heimatküste",
    subtitle: "Geschützter Heimathafen",
    coords: "54° 18′ N · 10° 08′ O",
    desc: "Sanfte Wiesen, ruhiges Fahrwasser und ein sicherer Ankerplatz – hier beginnt deine Seefahrt.",
  },
  bucht: {
    name: "Silberbucht",
    subtitle: "Geschützte Hafenbucht",
    coords: "54° 32′ N · 11° 14′ O",
    desc: "Weite Wiesen umschließen eine ruhige Südbucht mit hellem Sandstrand und fischreichen Gründen.",
  },
  wald: {
    name: "Tanneneiland",
    subtitle: "Holzreiche Waldinsel",
    coords: "55° 04′ N · 12° 41′ O",
    desc: "Dichte Wälder bedecken die Anhöhen rund um sonnige Lichtungen – ein Paradies für Zimmerleute.",
  },
  riff: {
    name: "Bernsteinriff",
    subtitle: "Sandbank & Eilande",
    coords: "55° 46′ N · 13° 52′ O",
    desc: "Eine schmale Sandbank zwischen Riffen und kleinen Eilanden – reich an Küste, sparsam an Holz.",
  },
  krone: {
    name: "Kroneneiland",
    subtitle: "Juwel der offenen See",
    coords: "56° 22′ N · 15° 19′ O",
    desc: "Drei bewaldete Gipfel krönen das nördliche Ufer: Nur bewährte Kapitäne tragen das Licht bis hierher.",
  },
};

export const ATLAS_ACHIEVEMENTS: Readonly<Record<string, AchievementCopy>> = {
  timber: {
    name: "Erster Holzeinschlag",
    desc: "Nimm deinen ersten Holzfäller in Betrieb.",
  },
  fish: {
    name: "Frischer Fang",
    desc: "Betreibe eine Fischerhütte am Ufer.",
  },
  village: {
    name: "Wachsendes Dorf",
    desc: "Lass dein Dorf auf 12 Bewohner wachsen.",
  },
  cloth: {
    name: "Feines Tuch",
    desc: "Lagere deinen ersten Ballen Stoff im Kontor.",
  },
  citizens: {
    name: "Stolze Bürger",
    desc: "Führe ein Wohnhaus bis zur Bürgerstufe.",
  },
  order: {
    name: "Handschlag am Kai",
    desc: "Erfülle deinen ersten Lieferauftrag beim Händler.",
  },
  light: {
    name: "Erstes Leuchtfeuer",
    desc: "Entzünde den Leuchtturm einer Hafenstadt.",
  },
  city: {
    name: "Blühende Hafenstadt",
    desc: "Lass eine Siedlung auf 100 Bewohner anwachsen.",
  },
  trade: {
    name: "Meister des Handels",
    desc: "Erfülle 5 Lieferaufträge auf derselben Insel.",
  },
  carriers: {
    name: "Fleißige Träger",
    desc: "Lass deine Marktkarren 250 Lieferungen fahren.",
  },
  fleet: {
    name: "Zwei Feuer am Horizont",
    desc: "Entzünde den Leuchtturm auf 2 Inseln des Atlas.",
  },
  baker: { name:"Brot für die Stadt", desc:"Backe auf einer Insel 12 Laibe Brot aus heimischem oder gehandeltem Mehl." },
  forge: { name:"Meister der Esse", desc:"Schmiede auf einer Insel 10 Werkzeuge." },
  vintage: { name:"Goldener Herbst", desc:"Presse auf einer Insel 12 Fässer Most." },
  gardener: { name: "Gartenstadt", desc: "Versorge vier Wohnhäuser gleichzeitig mit Rosengarten, Dorflinde und Dorfbrunnen." },
  guild: { name:"Freie Hansestadt", desc:"Erreiche 75 Einwohner und betreibe ein Gildehaus und eine Taverne auf derselben Insel." },
  crown: {
    name: "Krone der Meere",
    desc: "Entzünde das Leuchtfeuer auf allen 5 Inseln des Atlas.",
  },
};

export const ATLAS_RANKS: readonly RankCopy[] = [
  { name: "Küstensegler", motto: "Erste Fahrten in vertrauten Gewässern" },
  { name: "Hafenmeister", motto: "Kundiger Bauherr geschützter Häfen" },
  { name: "Seekapitän", motto: "Erfahrener Navigator bekannter Handelsrouten" },
  { name: "Handelsadmiral", motto: "Hüter blühender Inseln und voller Kontore" },
  { name: "Kronenadmiral", motto: "Bewahrer der großen Seewege" },
];

export const ATLAS_DE = {
  nauticalMiles: (miles: number) => `${miles} sm`,
  fileName: "hafenkrone-inselatlas.json",
  title: "Seeatlas",
  subtitle: "Seekarten & Ehrenzeichen",
  tabs: {
    maps: "Seekarten",
    medals: "Ehrenzeichen",
  },
  rankLabel: "Seefahrer-Rang",
  xpValue: (xp: number) => `${formatNumber(xp)} Ruhm`,
  xpReward: (xp: number) => `+${formatNumber(xp)} Ruhm`,
  nextRank: (nextTitle: string, missing: number) =>
    `Noch ${formatNumber(missing)} Ruhm bis ${nextTitle}`,
  maxRank: "Höchster Rang der Seefahrt erreicht",
  statLighthouses: "Leuchtfeuer",
  statMedals: "Ehrenzeichen",
  mapsIntro:
    "Wähle eine Seekarte, um neue Ufer zu besiedeln oder auf deinen gespeicherten Inseln weiterzubauen.",
  medalsIntro:
    "Jedes Ehrenzeichen mehrt deinen Ruhm und öffnet fernere Seekarten im Atlas.",
  statusCurrent: "Hier vor Anker",
  statusLit: "Leuchtfeuer brennt",
  statusSaved: "Gespeichert",
  statusLocked: (xp: number) => `Ab ${formatNumber(xp)} Ruhm`,
  actionCurrent: "Aktuelle Insel",
  actionResume: "Weiterbauen",
  actionSail: "Segel setzen",
  actionLocked: (missing: number) => `Noch ${formatNumber(missing)} Ruhm`,
  medalEarned: "Errungen",
  medalProgress: (current: number, target: number) =>
    `${formatNumber(current)} / ${formatNumber(target)}`,
  chartAlt: (name: string) => `Seekarte der Insel ${name}`,
  footerNote: (lit: number, total: number) =>
    `${lit} von ${total} Leuchtfeuern entzündet`,
  unknownIsland: (seed: number) => `Freie Insel #${seed}`,
  unknownIslandSubtitle: "Unbekannte Küste",
  unknownIslandCoords: "Offene See",
  unknownIslandDesc: "Eine frei entdeckte Insel jenseits der verzeichneten Seekarten.",
};

/** German display name for an island seed (used by Atlas cards and voyage toasts). */
export function islandName(seed: number): string {
  const island = ISLANDS.find((entry) => entry.seed === seed);
  if (island) {
    return ATLAS_ISLANDS[island.id]?.name ?? ATLAS_DE.unknownIsland(seed);
  }
  return ATLAS_DE.unknownIsland(seed);
}

/** German display name for an achievement id (used by Atlas medals and toasts). */
export function achievementName(id: string): string {
  return ATLAS_ACHIEVEMENTS[id]?.name ?? id;
}

/** German rank title for a zero-based rank index (used by Atlas banner and toasts). */
export function rankName(index: number): string {
  const clamped = Math.max(0, Math.min(ATLAS_RANKS.length - 1, Math.floor(index)));
  return ATLAS_RANKS[clamped]?.name ?? ATLAS_RANKS[0]?.name ?? "";
}

/** Full rank metadata for a zero-based rank index. */
export function rankCopy(index: number): RankCopy {
  const clamped = Math.max(0, Math.min(ATLAS_RANKS.length - 1, Math.floor(index)));
  return ATLAS_RANKS[clamped] ?? { name: "", motto: "" };
}

/** Full island metadata for an island id and seed. */
export function islandCopy(id: string, seed: number): IslandCopy {
  return (
    ATLAS_ISLANDS[id] ?? {
      name: ATLAS_DE.unknownIsland(seed),
      subtitle: ATLAS_DE.unknownIslandSubtitle,
      coords: ATLAS_DE.unknownIslandCoords,
      desc: ATLAS_DE.unknownIslandDesc,
    }
  );
}

/** Full achievement metadata for an achievement id. */
export function achievementCopy(id: string): AchievementCopy {
  return ATLAS_ACHIEVEMENTS[id] ?? { name: id, desc: "" };
}
