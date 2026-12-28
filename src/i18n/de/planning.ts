import type { PlacementError } from "../../engine/types.ts";
import type { Site, SiteReason } from "../../engine/sites.ts";
import { formatNumber } from "./de.ts";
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
  moveEnd: "Start und Ziel kannst du ziehen oder antippen und neu setzen.",
  pickedStart: "Tippe auf das neue Feld für den Start.",
  pickedEnd: "Tippe auf das neue Feld für das Ziel.",
  blocked: "Kein Weg möglich. Wähle ein anderes Ziel oder setze den Start neu.",
  badStart: "Wähle ein freies Feld, einen Weg oder ein zugängliches Gebäude in deinem Gebiet.",
  startIssue: {
    water: "Der Start liegt im Wasser.",
    territory: "Der Start liegt außerhalb deines Gebiets.",
    bounds: "Der Start liegt außerhalb der Karte.",
  },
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
  /** Concise corrective hints when a building placement is blocked or unaffordable. */
  placeHint: {
    occupied: (blocker?: string) =>
      blocker
        ? `Hier steht bereits „${blocker}“. Tippe auf eine freie Fläche oder nutze „Platz zeigen“.`
        : "Tippe auf eine freie Fläche oder nutze „Platz zeigen“.",
    occupiedRoad: "Hier liegt bereits ein Weg. Tippe daneben auf freies Land oder nutze „Platz zeigen“.",
    invalid_terrain: "Hier ist Wasser. Tippe auf grünes Land oder nutze „Platz zeigen“.",
    fisheryWater: "Tippe auf das grüne Ufer direkt neben dem Wasser, nicht ins Wasser.",
    needs_coast: "Tippe auf ein Landfeld direkt am Wasser oder nutze „Platz zeigen“.",
    outside_territory: "Tippe näher ans Kontor oder an einen Markt, oder baue erst einen Marktplatz.",
    out_of_bounds: "Tippe weiter ins Landesinnere auf deine Insel.",
    not_enough_gold: "Sammle erst Taler über Steuern oder Handel. Bauen ist solange gesperrt.",
    not_enough_wood: "Lass den Holzfäller arbeiten oder kaufe Holz beim Händler.",
    not_enough_tools: "Kaufe Werkzeug beim Händler oder schmiede es in der Schmiede.",
    research_required: "Öffne oben „Wissen“, um dieses Gebäude freizuschalten.",
    cannot_build_type: "Wähle ein anderes Gebäude aus dem Baumenü.",
  } satisfies Record<Exclude<PlacementError, "occupied">, string> & {
    occupied: (blocker?: string) => string;
    occupiedRoad: string;
    fisheryWater: string;
  },
  move: {
    pick: "Haus versetzen",
    ready: (name: string) => `${name} hierhin versetzen?`,
    sameSpot: "Das Haus steht schon hier. Tippe auf ein anderes Feld oder bestätige die Drehung.",
    noMarket: "Kein Markt in Reichweite. Bewohner ziehen hier nicht gern ein.",
    blockedOccupied: (blocker?: string) =>
      blocker
        ? `Hier steht bereits „${blocker}“. Tippe auf eine freie Fläche.`
        : "Tippe auf eine freie Fläche in deinem Gebiet.",
    blockedWater: "Hier ist Wasser. Tippe auf grünes Land.",
    blockedTerritory: "Außerhalb deines Gebiets. Bleibe im Bereich von Kontor oder Markt.",
    blockedBounds: "Tippe weiter ins Landesinnere auf deine Insel.",
    blockedUnavailable: "Dieses Haus kann gerade nicht versetzt werden (z. B. bei Brand oder im Bau).",
  },
  roadIssue: {
    waterTitle: "Ziel liegt im Wasser.",
    waterHint: "Tippe auf grünes Land, einen Weg oder ein Gebäude am Ufer.",
    territoryTitle: "Ziel liegt außerhalb deines Gebiets.",
    territoryHint: "Wähle ein Feld in Marktnähe oder baue zuerst einen Marktplatz.",
    boundsTitle: "Ziel liegt außerhalb der Karte.",
    boundsHint: "Tippe weiter ins Landesinnere auf deine Insel.",
    buildingBlockedTitle: (name: string) => `Kein freier Zugang zu „${name}“.`,
    buildingBlockedHint: "Lass mindestens ein Nachbarfeld frei oder wähle ein anderes Ziel.",
    corridorHint: "Gebäude oder Wasser versperren den Weg. Versetze Start oder Ziel.",
    alreadyCanPave: "Dieser Feldweg liegt schon. Tippe auf „Pflaster“, um ihn auszubauen, oder wähle ein anderes Ziel.",
    alreadyPaved: "Diese Strecke ist schon gepflastert. Versetze Start oder Ziel.",
    fundsShort: (missing: number, canUseDirt: boolean) =>
      canUseDirt
        ? `Es fehlen ${formatNumber(missing)} Taler. Wähle eine kürzere Strecke oder wechsle auf Feldweg.`
        : `Es fehlen ${formatNumber(missing)} Taler. Wähle ein näheres Ziel oder sammle erst Taler.`,
  },
  demolishHint: {
    empty: "Tippe direkt auf ein Gebäude oder einen Weg auf der Insel.",
    kontor: "Wähle ein anderes Gebäude oder tippe auf „Abbrechen“.",
    moveInstead: "Tipp: Ein Wohnhaus kannst du stattdessen im Inspektor kostenlos versetzen.",
  },
};
