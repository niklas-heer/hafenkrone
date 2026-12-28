/** The optional path after the Hafenbuch goals: a first discovery, a first ship and a guild voyage. */
import { formatNumber } from "./de.ts";

const insights = (n: number) => (n === 1 ? "eine Erkenntnis" : `${formatNumber(n)} Erkenntnisse`);

export const PATH = {
  step: (n: number, total: number) => `Freiwillig · ${n} von ${total}`,
  progress: (n: number, total: number) => `${n} von ${total}`,
  percent: (n: number) => `${n} %`,
  skip: "Überspringen",
  skipHint: "Diesen Schritt auslassen. Im Menü findest du ihn jederzeit wieder.",
  town: "Für deine Stadt",
  discoveries: {
    title: "Deine erste Entdeckung",
    text: (points: number, gold: number) =>
      `Deine Stadt hat ${insights(points)} verdient. Für eine davon und ${formatNumber(gold)} Taler machst du eine Entdeckung, die der Insel dauerhaft hilft.`,
    short: (gold: number) => `Dafür fehlen noch ${formatNumber(gold)} Taler.`,
    go: "Aussuchen",
  },
  shipping: {
    title: "Dein erstes Schiff",
    text: "Eine kleine Jolle bringt übrige Waren in einen fremden Hafen und kommt mit Talern zurück.",
    go: "Zur Werft",
    trip: "Die erste Fahrt",
    plan: (ship: string) => `Die ${ship} liegt am Kai. In der Reederei wartet ein Vorschlag für ihre erste Fahrt.`,
    planGo: "Fahrt ansehen",
    waiting: (ship: string, n: number, good: string) =>
      `Die ${ship} wartet auf Ladung. Im Lager fehlen noch ${formatNumber(n)} ${good}, dann legt sie ab.`,
    leaving: (ship: string) => `Die ${ship} ist beladen und legt gleich ab.`,
    sailing: (ship: string, port: string) => `Die ${ship} ist auf ihrer Fahrt nach ${port}.`,
    returning: (ship: string) => `Die ${ship} ist auf dem Heimweg.`,
    home: (time: string) => `Zurück in ${time}`,
    fleet: "Zur Reederei",
    returned: (ship: string, gold: number) => `Die ${ship} ist zurück und hat ${formatNumber(gold)} Taler verdient.`,
  },
  campaign: {
    title: "Die große Hafenreise",
    text: "Gründe auf einer fernen Insel eine zweite Stadt mit Festhalle für eine Gilde. Deine Insel bleibt gespeichert. Das Siegel der Gilde bringt dir Vorräte für spätere Reisen.",
    go: "Reise wählen",
    under: (town: string) => `Deine Reisestadt ${town} wartet auf dich. Diese Insel bleibt gespeichert, während du dort baust.`,
    resume: "Zur Reisestadt",
  },
  dreams: {
    text: "Diesem Titel ist deine Stadt am nächsten.",
    gold: "Taler für die Stiftung",
  },
} as const;
