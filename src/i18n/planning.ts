import type { Site, SiteReason } from "../engine/sites.ts";
export const PLAN = {
  village: "Dorf",
  craft: "Gewerbe",
  goods: "Warenlager und Produktionsketten",
  start: "Feldweg · Start wählen",
  end: "Feldweg · Ziel wählen",
  single: "Ein Feld bauen",
  build: "Weg bauen",
  roadIntro: "Tippe zuerst auf den Start, dann auf das Ziel. Du kannst auch Gebäude verbinden.",
  roadEnd: "Tippe auf ein Feld oder Gebäude. Vorhandene Wege nutzt du kostenlos.",
  route: (n: number, gold: number) => `${n === 1 ? "1 neues Feld" : n + " neue Felder"} · ${gold} Taler`,
  moveEnd: "Tippe erneut auf die Karte, um das Ziel zu ändern.",
  blocked: "Kein Weg möglich. Wähle ein anderes Ziel oder setze den Start neu.",
  badStart: "Wähle ein freies Feld, einen Weg oder ein zugängliches Gebäude in deinem Gebiet.",
  already: "Dieser Weg besteht bereits.",
  funds: "Dafür fehlen Taler.",
  again: "Weg fertig. Wähle den nächsten Start.",
  grade: { prime: "Sehr gut", fair: "Geeignet", poor: "Ungünstig", blocked: "Gesperrt" },
  title: "Standort",
  suggest: "Platz zeigen",
  mapOn: "Karte ein",
  mapOff: "Karte aus",
  noSpace: "Kein freier Bauplatz im Gebiet.",
  reason: {
    trees: "Wald in Reichweite",
    access: "Kein kurzer Zugang für Karren",
    service: "Zusätzlich versorgte Häuser",
    expansion: "Ein Markt am Ortsrand erweitert dein Gebiet.",
    homes: "Markt, Kapelle, Feuerwache und Medicus",
    coast: "Ufer mit kurzem Transportweg",
    delivery: "Kurzer Weg zum Kontor oder Markt",
    supply: "Nähe zum Zulieferer und zum Lager",
    blocked: "Hier passt das Gebäude nicht hin.",
  } satisfies Record<SiteReason, string>,
  details: (s: Site) => {
    switch (s.reason) {
      case "trees":
        return `${s.value} % Holzertrag`;
      case "homes":
        return `${s.value} von 4 Diensten erreichbar`;
      case "service":
        return s.value === 1 ? "1 Haus neu versorgt" : `${s.value} Häuser neu versorgt`;
      case "coast":
      case "delivery":
        return s.grade === "prime"
          ? "Kurzer Weg zum Lager"
          : s.grade === "fair"
            ? "Mittlerer Weg zum Lager"
            : "Langer Weg zum Lager";
      case "supply":
        return `Zulieferer in ${s.value} Feldern Entfernung`;
      default:
        return PLAN.reason[s.reason];
    }
  },
};
