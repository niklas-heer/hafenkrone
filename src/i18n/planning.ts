import type { Site, SiteReason } from "../engine/sites.ts";
export const PLAN = {
  village: "Dorf",
  craft: "Gewerbe",
  goods: "Warenlager und Produktionsketten",
  dirt: "Feldweg · 4",
  stone: "Pflaster · 12",
  upgrade: "Pflastern",
  tilesNew: "Neu",
  tilesReused: "Vorhanden",
  tilesPaved: "Ausbau",
  suggestRoad: "Weg planen",
  suggestPaving: "Pflaster planen",
  noConnection: "Kein freier Weg zum Markt oder Kontor. Prüfe, ob ein Zugang blockiert ist.",
  changed: "Das Straßennetz hat sich geändert. Bitte plane den Weg erneut.",
  linked: "Der Weg zum Markt oder Kontor ist fertig.",
  paved: "Die Strecke ist jetzt durchgehend gepflastert.",
  connection: (name: string, bonus: number, upgrade: boolean) =>
    bonus
      ? `${name} · +${bonus} Zufriedenheit${upgrade ? " (insgesamt +10)" : ""}`
      : `${name} · Schnellere Fahrt für die Karren`,
  dirtLink: "Über Feldweg angebunden",
  stoneLink: "Durchgehend gepflastert",
  missingLink: "Ohne Straßenanschluss",
  start: "Start wählen",
  end: "Ziel wählen",
  stoneHint: "Ausbau für 8 Taler. Durchgehend zum Markt oder Kontor · +10 Zufriedenheit.",
  mix: (fresh: number, upgrades: number, gold: number) =>
    `${fresh ? fresh + " neu · " : ""}${upgrades} pflastern · ${gold} Taler`,
  single: "Ein Feld bauen",
  build: "Weg bauen",
  roadIntro: "Tippe Start und Ziel an. Durchgehend zum Markt oder Kontor · +5 Zufriedenheit.",
  roadEnd: "Tippe auf ein Feld oder Gebäude. Nur Neubau und Pflasterung kosten Taler.",
  route: (n: number, gold: number) => `${n === 1 ? "1 neues Feld" : n + " neue Felder"} · ${gold} Taler`,
  moveEnd: "Zum Markt oder Kontor · +5 Zufriedenheit auf Feldwegen, +10 auf durchgehendem Pflaster.",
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
    cuts_route: "Hier würdest du einen Lieferweg abschneiden.",
    service: "Zusätzlich versorgte Häuser",
    expansion: "Am Ortsrand gewinnst du besonders viel Baufläche.",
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
