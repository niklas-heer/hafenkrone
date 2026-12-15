export const SQUARE = {
  title: "Dein Stand am Wochenmarkt",
  show: "Wochenmarkt",
  empty: "Mit einem Marktplatz kannst du jede Woche eigene Waren anbieten.",
  terms:
    "Jeden Markttag um zwölf verkaufen wir 8 Stück. Mindestens 12 bleiben im Lager. Ist es zu knapp, setzen wir ohne Kosten aus.",
  next: "Nächster Verkauf",
  stop: "Stand abbestellen",
  pick: "Stand wählen",
  season: "Ernte der Saison",
  missed: "Letztes Mal blieb der Stand geschlossen. Prüfe den Marktplatz und die Vorräte.",
  receipt: (name: string, amount: number) => `Zuletzt verkauft · 8 ${name} für ${amount} Taler`,
  memories: "Das weiß ich noch",
  upstairs:
    "Auf der Treppe muss ich jetzt zweimal um die Ecke. Dafür sehe ich vom neuen Fenster bis über die Dächer.",
  friend: (name: string) =>
    `${name} und ich verabreden uns jetzt immer da, wo die Musik spielt. Am Stand ist es zu voll zum Reden.`,
  calling: [
    "Als der Garten bei uns angelegt wurde, habe ich ein Blatt in den alten Umschlag gelegt. Es ist immer noch grün.",
    "Ein Ballen von unserem Markt ging heute als Sonnensegel mit. Mein Bruder hat sich daruntergelegt und dem Wind zugeschaut.",
    "Nach unserem ersten Fest hab ich Vaters Buch aufgeschlagen. Unter „Heimweh“ steht jetzt die Kruste vom noch warmen Brot.",
    "Drei Reisen! Ich zeichne meiner Schwester die Küste jetzt von der anderen Seite. So sieht es aus, wenn wir heimkommen.",
    "Vier Entdeckungen, und ich zeichne immer noch dieselbe Insel. Diesmal dürfen die Kinder den schönsten Weg eintragen.",
    "Heute hat meine Tochter am Brunnen den Takt gehalten. Die Pfeifer haben langsamer gespielt, bis sie mitkam.",
  ],
  year: [
    "Ein Jahr hier. Beim Ausräumen fand ich den Umschlag wieder. Inzwischen kenne ich an fast jeder Tür den Namen.",
    "Mein Bruder kann jetzt selbst nähen. Zum Jahrestag hat er mir eine winzige Windhose geschenkt.",
    "Vor einem Jahr fehlte uns am Tisch noch ein Stuhl. Inzwischen klopfen die Nachbarn gar nicht mehr an.",
    "Heute vor einem Jahr habe ich ausgepackt. Die Seekiste steht noch da. Auf ihrem Deckel frühstücken wir.",
    "Auf meiner ersten Karte ist heute eine Falte genau da, wo wir wohnen. Man sieht, wie oft wir nach Hause gesucht haben.",
    "Meine Tochter spielt mir die Melodie vom Einzug vor. Ein Jahr später kann ich endlich die zweite Stimme.",
  ],
};
