/** German copy for the Hafenkrone title screen. */
import { ACCOUNT } from "./account.ts";
import { AUDIO } from "./audio.ts";
import { DE, formatNumber } from "./de.ts";

export const TITLE = {
  heading: DE.appTitle,
  tagline: "Ein ruhiges Aufbauspiel: Baue deine eigene Hafenstadt. Kostenlos und ohne Konto.",
  navLabel: "Hauptmenü",
  continue: "Weiterbauen",
  freePlay: "Freies Spiel",
  resumeTutorial: "Einführung fortsetzen",
  tutorial: "Einführung",
  newGame: "Neues Spiel",
  saves: "Spielstände",
  guest: ACCOUNT.guest,
  audio: AUDIO.title,
  question: {
    title: "Warum hast du beim letzten Mal aufgehört?",
    skip: "Nicht antworten",
    answers: {
      time: "Ich hatte keine Zeit mehr",
      lost: "Ich wusste nicht weiter",
      goal: "Mir fehlte ein neues Ziel",
      slow: "Das Spiel lief zu langsam",
      steps: "Etwas war zu umständlich",
    },
    note: "Freiwillig und anonym. Wir zählen nur, wie oft jede Antwort vorkommt.",
    thanks: "Danke! Das hilft Niklas beim Weiterbauen.",
  },
  residents: (count: number) => `${formatNumber(count)} ${DE.ui.population}`,
} as const;
