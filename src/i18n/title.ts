/** German copy for the Hafenkrone title screen. */
import { ACCOUNT } from "./account.ts";
import { AUDIO } from "./audio.ts";
import { DE, formatNumber } from "./de.ts";

export const TITLE = {
  heading: DE.appTitle,
  navLabel: "Hauptmenü",
  continue: "Weiterbauen",
  freePlay: "Freies Spiel",
  resumeTutorial: "Einführung fortsetzen",
  tutorial: "Einführung",
  newGame: "Neues Spiel",
  saves: "Spielstände",
  guest: ACCOUNT.guest,
  audio: AUDIO.title,
  residents: (count: number) => `${formatNumber(count)} ${DE.ui.population}`,
} as const;
