/** English copy for the Hafenkrone title screen. */
import { ACCOUNT } from "./account.ts";
import { AUDIO } from "./audio.ts";
import { DE, formatNumber } from "./de.ts";

export const TITLE = {
  heading: DE.appTitle,
  tagline: "A peaceful city builder: build your own harbour town. Free, no account needed.",
  navLabel: "Main menu",
  continue: "Keep building",
  freePlay: "Free play",
  resumeTutorial: "Resume tutorial",
  tutorial: "Tutorial",
  newGame: "New game",
  saves: "Saved games",
  guest: ACCOUNT.guest,
  audio: AUDIO.title,
  residents: (count: number) => `${formatNumber(count)} ${count === 1 ? "resident" : "residents"}`,
} as const;
