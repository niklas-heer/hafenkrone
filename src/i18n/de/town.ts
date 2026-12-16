export const TOWN = {
  watch: "Insel ansehen",
  back: "Zurück zum Spiel",
  watchHint: "Freier Blick auf die Insel",
  modes: { cozy: "Gemütlich", classic: "Klassisch", challenge: "Herausfordernd" },
  describe: {
    cozy: "Viel Holz und Werkzeug, 30 % weniger Unterhalt. Bau in Ruhe und probiere aus.",
    classic: "Der Unterhalt läuft mit. Plane deine Betriebe und verkaufe Überschüsse über See.",
    challenge: "Kleinere Vorräte, 20 % mehr Unterhalt. Kurze Wege und gute Handelspartner zählen.",
  },
  selectMode: "Ändern über „Neues Spiel“",
  choose: "Wie möchtest du bauen?",
  ledger:
    "Ein Teil des Überschusses bleibt bei den Familien. Je größer die Stadt, desto mehr behalten sie. Ausfuhrerlöse gehen ganz an die Stadt. Gefragte Waren bringen in Übersee 25 % mehr.",
  start: (gold: number, wood: number, tools: number) => `${gold} Taler · ${wood} Holz · ${tools} Werkzeug`,
};
