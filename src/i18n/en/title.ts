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
  question: {
    title: "Why did you stop playing last time?",
    skip: "Don’t answer",
    answers: {
      time: "I ran out of time",
      lost: "I didn’t know what to do next",
      goal: "I had no new goal",
      slow: "The game ran too slowly",
      steps: "Something took too many steps",
    },
    note: "Optional and anonymous. We only count how often each answer is chosen.",
    thanks: "Thank you! That helps Niklas improve the game.",
  },
  residents: (count: number) => `${formatNumber(count)} ${count === 1 ? "resident" : "residents"}`,
} as const;
