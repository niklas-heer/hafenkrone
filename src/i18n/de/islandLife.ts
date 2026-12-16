import type { Gathering } from "../../engine/islandLife.ts";
import { DAYS_PER_YEAR } from "../../engine/calendar.ts";

export const LIFE = {
  events: {
    market: "Wochenmarkt",
    blossom: "Blütenfest",
    music: "Sommermusik",
    harvest: "Erntedank",
    lanterns: "Laternenzug",
  } satisfies Record<Gathering, string>,
  outing: "Inselspaziergang",
  quay: "Möwen am Kai",
  home: "Vor der Haustür",
  keepsakes: [
    "Idas Posttasche",
    "Mats’ Drachen",
    "Nils’ Brotkorb",
    "Ennos Segelboot",
    "Livs Inselkarte",
    "Fennas Glocken",
  ],
  show: (item: string) => item + " ansehen",
  rain: "Regenschauer",
  bow: "Regenbogen",
  watch: "Zuschauen",
  hours: (from: number, to: number) => `${from}–${to} Uhr`,
  now: "Jetzt",
  paused: "Der Spaziergang startet mit einfachem Tempo.",
  date: (day: number, today: number) =>
    day === today
      ? "heute"
      : day === today + 1
        ? "morgen"
        : "Tag " +
          ((day % DAYS_PER_YEAR) + 1) +
          (Math.floor(day / DAYS_PER_YEAR) > Math.floor(today / DAYS_PER_YEAR) ? " im nächsten Jahr" : ""),
  shower: (hour: number) => "Schauer ab " + hour + " Uhr, danach ein Regenbogen",
  dry: "Heute bleibt es trocken.",
  after: "Der Schauer ist vorüber.",
  family: "Familienalbum",
  first: "Am nächsten Inseltag kommt ein Eintrag ins Familienalbum.",
  later: "Im nächsten Inseljahr geht die Geschichte weiter.",
  day: "Am Tag danach",
  years: (years: number) => (years === 1 ? "Ein Jahr später" : years + " Jahre später"),
};

export const FAMILIES = [
  [
    "Meine Nichte Ida ist mit einem Koffer voller leerer Umschläge eingezogen.",
    "Ida bringt die Morgenpost jetzt allein bis zur Ecke. Ich warte, bis sie mir zuwinkt.",
    "Heute hat Ida ihren ersten eigenen Brief geschrieben. Auf dem Umschlag steht „An die ganze Insel“.",
    "Ida kennt jeden Hund an der Strecke. Morgen darf ich zum ersten Mal ihre Tasche tragen.",
  ],
  [
    "Mein kleiner Bruder Mats schläft jetzt unterm Dach. Er hat gleich das Fenster für seinen Drachen ausgemessen.",
    "Mats hat den Drachen selbst geflickt. Die Naht ist schief und hält besser als meine.",
    "Auf dem Heimweg trug Mats ein Kind auf den Schultern, damit es die Schnur halten konnte.",
    "Jetzt kommen die Kleinen mit ihren kaputten Drachen zu Mats. Er nimmt einen Apfel für die Arbeit.",
  ],
  [
    "Meine Schwester ist mit dem kleinen Nils zurück. Vater hat ein drittes Brett in den Küchentisch gesetzt.",
    "Nils steht auf dem Mehlsack und dreht den Löffel. Vater hält nur noch den Topf fest.",
    "Nils misst mit Muscheln statt mit Löffeln. Sein erstes Rezept hängt über dem Herd.",
    "Heute früh hat uns Nils mit warmen Brötchen geweckt. Vater hat heimlich ein zweites eingesteckt.",
  ],
  [
    "Meine Schwester hat ihren Sohn Enno für den Sommer geschickt. Er hat noch nie ein Schiff gesehen.",
    "Enno ist wieder da. Diesmal hat er die Einfahrt schon von der Fähre aus erkannt.",
    "Enno übt Knoten am Küchentisch. Wir kriegen die Stühle nicht mehr auseinander.",
    "Heute durfte Enno die Leine annehmen. Ich habe vor Aufregung meinen Hut ins Wasser geworfen.",
  ],
  [
    "Meine kleine Schwester Liv teilt jetzt mein Zimmer. Sie hat ihr Bett gleich auf meiner Karte eingezeichnet.",
    "Liv zeichnet alle Pfützen ein. Bei Sonnenschein hat sie frei.",
    "Livs erste Karte ist fertig. Sie zeigt den kürzesten Weg von jeder Haustür zu einer Freundin.",
    "Wir haben unsere Karten an den Kanten zusammengenäht. Auf der Rückseite zeichnet Liv schon weiter.",
  ],
  [
    "Meine Tochter Fenna hat ihren Schemel neben meine Werkbank gerückt.",
    "Fenna erkennt am Klang, welche Glocke ich in der Hand halte. Sogar mit geschlossenen Augen.",
    "Heute hat Fenna ein Lied für zwei kleine Glocken erfunden. Ich spiele die Pausen.",
    "Beim Abendessen hat die ganze Familie Fennas Lied gesummt. Selbst der Kessel hat mitgepfiffen.",
  ],
] as const;
