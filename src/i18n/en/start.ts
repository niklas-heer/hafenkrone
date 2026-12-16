import { frontierSettings } from "../../engine/frontiers.ts";
import { missionIndex } from "../../engine/destinations.ts";
import { FRONTIER_DE } from "./frontier.ts";
import { islandName } from "./atlas.ts";
import { C } from "./campaign.ts";

export function gameIsland(seed: number): string {
  const frontier = frontierSettings(seed);
  const mission = missionIndex(seed);
  if (mission !== null) return C.name(mission);
  return frontier ? FRONTIER_DE.destination(frontier).replace(" × ", " × ") : islandName(seed);
}

export const saveDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

export const START = {
  title: "Start menu",
  updateReady: "An update is ready. Carry on playing for as long as you like, or return to the start menu.",
  saves: "Saved games",
  newGame: "New game",
  intro: "Tutorial",
  current: "Current game",
  copy: "Save copy",
  name: "Name of the copy",
  copies: "My copies",
  backup: "Automatic backup",
  load: "Load",
  remove: "Delete",
  restart: "Restart island",
  restartCopy: "Start over",
  cancel: "Cancel",
  local:
    "Your game is saved automatically. Copies contain all your islands and stay in this browser on this device.",
  empty: "No copies yet. You could keep one of your town before a major rebuild, for example.",
  busy: "Please wait …",
  saved: "Copy saved.",
  removed: "Copy deleted.",
  invalid: "Give your copy a name of up to 32 characters.",
  failed:
    "The browser couldn’t read or save the game. Check that there is enough free space and that the browser is allowed to store data. Your current game is safe.",
  cleanup: "The account has been deleted. The browser couldn’t delete the local copies.",
  conflict: "First choose which saved game to keep in your Captain’s Account.",
  loaded: "Saved game loaded.",
  restarted: "The island is ready for a fresh start.",
  begin: "Start game",
  withGuide: "Play with tutorial",
  choose: "Where would you like to settle?",
  large: "Wide Bays",
  small: "Heimatküste",
  largeText: "A new coast with plenty of room for your town.",
  smallText: "A small island where everything is close by.",
  keep: "You keep your medals and seals. We back up your current game and keep the last three backups. Your own copies stay as they are.",
  confirmNew: "You’ll start on a new island. You can find your previous game with all its islands under “Saved games”.",
  confirmLoad: "You’ll load all the islands in this copy. They replace your active game.",
  confirmBackup: "You’ll restore all the islands from the backup. They replace your active game.",
  confirmRestart: "You’ll start again on the same island with just the Trading Post. Your other islands will be kept.",
  confirmCopy:
    "You’ll load all the islands in the copy and start over on its active island. This replaces your current game.",
  confirmDelete: "This copy will be permanently deleted. Your current game will be kept.",
  summary: (towns: number, population: number) =>
    `${towns} ${towns === 1 ? "island" : "islands"} · ${population} ${population === 1 ? "resident" : "residents"}`,
  lesson: (n: number) => `Tutorial · ${n} of 4`,
  lessons: {
    woodcutter: [
      "Wood for the first houses",
      "The Woodcutter finds plenty of trees at the edge of the forest. Check the suggestion and tap “Build”.",
    ],
    fishery: [
      "Fresh fish",
      "The Fishing Hut needs a free stretch of coast. This is where your settlers’ food comes from.",
    ],
    house: ["The first neighbours", "Place the house beside a road. That gives its residents an easy route to the Trading Post."],
    rose_garden: [
      "A garden for the neighbourhood",
      "The flower above a roof shows you whose satisfaction the garden will improve.",
    ],
  },
  suggest: "Show a spot",
  skip: "End tutorial",
  building: "The builders are at work …",
  resume: "Start time",
  inspect: "View workplace",
  finish: "Your harbour is alive!",
  outcome: "Your first houses are standing. You’ll find the next step in the Harbour Book.",
  firstLetter: "Jette has a letter without a house number. The roses outside her own door might give her a clue.",
  meetPostwoman: "Jette has a letter without a house number. Any idea who it’s for?",
  helpJette: "Help Jette",
  rush: "Briefly at 3×",
  slow: (speed: number) => `Back to ${speed}×`,
  rushHint: "Play faster until the next step. Your own speed returns after 20 seconds at most.",
  rushing: "Time is briefly running at 3×. Then it returns to your own speed.",
  tour: "Aerial tour",
  play: "Keep building",
};
