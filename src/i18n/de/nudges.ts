/** Short, optional suggestions for quiet moments. Each has a title and one line of context. */
export const NUDGES = {
  label: "Vorschlag",
  dismiss: "Vorschlag ausblenden",
  resume: "Willkommen zurück",
  post: (name: string) => [`${name} hat geschrieben`, "Dein Rat hat geholfen. Der Brief liegt bereit."],
  meet: (name: string) => [`${name} kennenlernen`, "In der Nachbarschaft sucht jemand deinen Rat."],
  /** One line per later resident, in album order. The title stays `meet(name)[0]`. */
  meetNext: [
    "Ein Brief ohne Hausnummer sucht sein Zuhause.",
    "Wie zeigt man dem kleinen Bruder den Wind?",
    "Im Rezeptbuch ist die Seite „Heimweh“ noch leer.",
    "Wie passt das Meer in einen Brief?",
    "Auf der Inselkarte fehlt die schönste Gasse.",
    "Wie klingt unsere Insel? Der Anfang fehlt noch.",
  ],
  market: {
    watch: ["Heute ist Wochenmarkt", "Schau bis 14 Uhr in der Stadt vorbei."],
    book: ["Heute ist Wochenmarkt", "Bis zwölf kannst du noch eigene Waren anbieten."],
  },
  stall: ["Ein Stand für deine Waren", "Wähle, was du am Wochenmarkt verkaufen möchtest."],
  dream: ["Der Leuchtturm brennt", "Wofür soll deine Insel bekannt werden?"],
  discoveries: ["Zeit für eine Entdeckung", "Deine Erkenntnisse reichen für die erste. Such dir eine aus."],
  shipping: ["Leinen los!", "Schick dein erstes eigenes Schiff mit übrigen Waren auf Fahrt."],
  campaign: ["Eine Gilde lädt dich ein", "Bau auf einer fernen Insel eine Festhalle. Deine Stadt hier bleibt gespeichert."],
  garden: ["Ein Garten fürs Viertel", "Solange die Arbeit läuft, ist Zeit für ein paar Rosen."],
  council: ["Die Nachbarn fragen dich", "Eine Entscheidung wartet auf dich. Sie hat Zeit."],
  walk: ["Wer ist gerade unterwegs?", "Öffne die Inselkarte und begleite jemanden."],
} as const;
