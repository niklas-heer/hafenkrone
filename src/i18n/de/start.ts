import { frontierSettings } from "../../engine/frontiers.ts";
import { missionIndex } from "../../engine/destinations.ts";
import { FRONTIER_DE } from "./frontier.ts";
import { islandName } from "./atlas.ts";
import { C } from "./campaign.ts";

export function gameIsland(seed: number): string {
  const frontier = frontierSettings(seed);
  const mission = missionIndex(seed);
  if (mission !== null) return C.name(mission);
  return frontier ? FRONTIER_DE.destination(frontier).replace(" × ", "\u00a0×\u00a0") : islandName(seed);
}

export const saveDate = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short" });

export const START = {
  title: "Startmenü",
  updateReady: "Ein Update ist bereit. Spiel in Ruhe weiter oder kehre ins Startmenü zurück.",
  saves: "Spielstände",
  newGame: "Neues Spiel",
  intro: "Einführung",
  current: "Aktuelles Spiel",
  copy: "Kopie speichern",
  name: "Name der Kopie",
  copies: "Meine Kopien",
  backup: "Automatische Sicherung",
  load: "Laden",
  remove: "Löschen",
  restart: "Insel neu starten",
  restartCopy: "Von vorn",
  cancel: "Abbrechen",
  local:
    "Dein Spiel wird automatisch gespeichert. Kopien enthalten alle Inseln und bleiben in diesem Browser auf diesem Gerät.",
  empty: "Noch keine Kopien. Hebe zum Beispiel die Stadt vor einem großen Umbau auf.",
  busy: "Bitte warten …",
  saved: "Kopie gespeichert.",
  removed: "Kopie gelöscht.",
  invalid: "Gib deiner Kopie einen Namen mit bis zu 32 Zeichen.",
  failed:
    "Der Browser konnte den Spielstand nicht lesen oder speichern. Prüfe den freien Platz und ob der Browser Daten speichern darf. Dein aktuelles Spiel bleibt erhalten.",
  cleanup: "Das Konto ist gelöscht. Der Browser konnte die lokalen Kopien nicht löschen.",
  conflict: "Klär zuerst im Spielerkonto, welchen Spielstand du behalten möchtest.",
  loaded: "Spielstand geladen.",
  restarted: "Die Insel ist bereit für einen neuen Anfang.",
  begin: "Spiel beginnen",
  withGuide: "Mit Einführung spielen",
  choose: "Wo möchtest du siedeln?",
  large: "Weite Buchten",
  small: "Heimatküste",
  largeText: "Eine neue Küste mit viel Platz für deine Stadt.",
  smallText: "Eine kleine Insel mit kurzen Wegen.",
  keep: "Ehrenzeichen und Siegel bleiben erhalten. Wir sichern dein jetziges Spiel und behalten die letzten drei Sicherungen. Deine eigenen Kopien bleiben bestehen.",
  confirmNew: "Du startest auf einer neuen Insel. Dein bisheriges Spiel mit allen Inseln findest du unter „Spielstände“.",
  confirmLoad: "Du lädst alle Inseln dieser Kopie. Sie ersetzen dein aktives Spiel.",
  confirmBackup: "Du holst alle Inseln aus der Sicherung zurück. Sie ersetzen dein aktives Spiel.",
  confirmRestart: "Du beginnst auf derselben Insel wieder beim Kontor. Deine übrigen Inseln bleiben erhalten.",
  confirmCopy:
    "Du lädst alle Inseln der Kopie und beginnst auf ihrer aktiven Insel von vorn. Das ersetzt dein jetziges Spiel.",
  confirmDelete: "Diese Kopie wird endgültig gelöscht. Dein aktuelles Spiel bleibt erhalten.",
  summary: (towns: number, population: number) =>
    `${towns} ${towns === 1 ? "Insel" : "Inseln"} · ${population} Einwohner`,
  lesson: (n: number) => `Einführung · ${n} von 4`,
  lessons: {
    woodcutter: [
      "Holz für die ersten Häuser",
      "Am Waldrand findet der Holzfäller genug Bäume. Prüfe den Vorschlag und tippe auf „Bauen“.",
    ],
    fishery: [
      "Frischer Fisch",
      "Die Fischerhütte braucht eine freie Küste. Von hier kommt das Essen für deine Siedler.",
    ],
    house: ["Die ersten Nachbarn", "Setze das Haus an einen Weg. So kommen die Bewohner gut zum Kontor."],
    rose_garden: [
      "Ein Garten fürs Viertel",
      "Die Blume über dem Dach zeigt dir, wem der Garten mehr Zufriedenheit bringt.",
    ],
  },
  suggest: "Platz zeigen",
  skip: "Einführung beenden",
  building: "Die Handwerker bauen …",
  resume: "Zeit starten",
  inspect: "Betrieb ansehen",
  finish: "Dein Hafen lebt!",
  outcome: "Deine ersten Häuser stehen. Im Hafenbuch findest du den nächsten Schritt.",
  firstLetter: "Jette hat einen Brief ohne Hausnummer. Die Rosen vor ihrer Tür könnten ihr helfen.",
  meetPostwoman: "Jette hat einen Brief ohne Hausnummer. Hast du eine Idee, für wen er ist?",
  helpJette: "Jette helfen",
  rush: "Kurz auf 3×",
  slow: (speed: number) => `Zurück auf ${speed}×`,
  rushHint: "Bis zum nächsten Schritt schneller spielen. Nach spätestens 20 Sekunden gilt wieder dein Tempo.",
  rushing: "Die Zeit läuft kurz mit 3×. Danach geht es in deinem Tempo weiter.",
  tour: "Rundflug",
  play: "Weiterbauen",
};
