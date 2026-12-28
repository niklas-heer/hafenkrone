import type { IconName } from "../../ui/icons.ts";

export interface Release {
  version: string;
  date?: string;
  title: string;
  art: string;
  changes: readonly (readonly [IconName, string, string])[];
}

// Newest first. The original package version predates dated release notes.
export const releases = [
  {
    version: "1.5.0",
    date: "2026-12-28",
    title: "Flüssiger spielen, weiter segeln",
    art: "trader_ship",
    changes: [
      ["island", "Auch auf langsamen Tablets im Takt", "Die Inseluhr blieb auf langsamen Geräten bisher zurück. Jetzt läuft sie auch bei wenigen Bildern pro Sekunde richtig. Ist dein Gerät zu langsam, lässt das Spiel zuerst aufwendige Effekte weg und zeichnet die Insel erst danach weicher. Schrift und Knöpfe bleiben scharf."],
      ["compass", "Nach dem Stadtrecht geht es weiter", "Die Zielkarte schlägt dir jetzt nacheinander deine erste Entdeckung, dein erstes Schiff und die große Hafenreise vor. Jeden Schritt kannst du überspringen. Danach nennt sie dir den nächsten Inseltraum."],
      ["market", "Schneller handeln", "Der Händler merkt sich deine Menge, auch wenn du das Spiel neu lädst. Nach einem Geschäft stehen größere Mengen mit ihrem Preis direkt daneben. Diese größeren Verkäufe lassen genug für Lieferungen und Stadtprojekte übrig."],
      ["road", "Wege an beiden Enden verschieben", "Start und Ziel eines geplanten Wegs kannst du ziehen oder antippen und neu setzen. Bisher musstest du abbrechen und neu beginnen. Taler kostet erst „Weg bauen“."],
      ["people", "Leichter zu finden, leichter zu verstehen", "Der Startbildschirm sagt neuen Spielern in einem Satz, worum es geht, und bietet ihnen ihre eigene Sprache an. Auf Englisch hat das Spiel jetzt die eigene Adresse hafenkrone.heer.family/en/. Geteilte Links zeigen ein Bild."],
      ["chart", "Eine freiwillige Frage", "Nach einem längeren Spiel fragt der Startbildschirm höchstens einmal pro Woche, warum du aufgehört hast. Antworten musst du nicht. Außerdem zählt das Spiel anonym, wie flüssig es läuft und ob jemand nach einem Tag oder einer Woche weiterspielt. Spielstände und Kosten bleiben gleich."],
    ],
  },
  {
    version: "1.4.1",
    date: "2026-12-28",
    title: "Gebaut und gleich nachgesehen",
    art: "woodcutter",
    changes: [
      ["house", "Gebäude direkt nach dem Bauen öffnen", "Nach dem Bauen bleibt das Gebäude für den nächsten Platz ausgewählt. Tippst du jetzt auf ein anderes Gebäude, öffnet es sich. Bisher kam nur der Hinweis, dass das Feld schon bebaut ist. Auf freiem Land baust du wie gewohnt weiter. Spielstände, Kosten und Zeiten bleiben gleich."],
    ],
  },
  {
    version: "1.4.0",
    date: "2026-12-28",
    title: "Zählen, was gut ankommt",
    art: "library",
    changes: [
      ["chart", "Mehr anonyme Tagessummen", "Das Spiel zählt jetzt genauer, wie es genutzt wird: als Gast oder mit Konto, ungefähr wie lange, welche Ziele erreicht und welche Spielteile benutzt werden. Dazu kommen Gerätetyp, Grafikmodus, Sprache und Fehler. So sehen wir, wo die Insel Spaß macht und wo sie hakt."],
      ["shield", "Weiterhin ohne Namen und Kennungen", "Gespeichert werden nur Summen pro Tag. Sie enthalten keine Namen, Kennungen oder Spielstände. Schaltet dein Browser „Do Not Track“ oder „Global Privacy Control“ ein, zählt das Spiel nichts. Der freiwillige Spieltest bleibt eine eigene Entscheidung. Spielstände, Kosten und Zeiten bleiben gleich."],
    ],
  },
  {
    version: "1.3.1",
    date: "2026-12-28",
    title: "Ganze Wolken am Horizont",
    art: "windmill",
    changes: [
      ["island", "Wolken ohne gerade Kante", "Am Horizont konnte eine Wolke bisher an einer senkrechten Kante enden, am deutlichsten an einem Winterabend. Jetzt sind alle Wolken ganz zu sehen und stehen dafür an neuen Stellen. Spielstände, Kosten und Zeiten bleiben gleich."],
    ],
  },
  {
    version: "1.3.0",
    date: "2026-12-23",
    title: "Musik für jede Stunde",
    art: "trader_ship",
    changes: [
      ["music", "Die Musik spielt jetzt auf echten Instrumenten", "Laute, Flöten, Streicher, Horn, Glocken und Trommeln sind Aufnahmen statt künstlicher Klänge. Drei Stücke sind neu: Hafenfest, Winterlicht und Nachtwache. Das Spiel wählt passend zu Tageszeit und Jahreszeit. Die Instrumente lädt es zusätzlich, zusammen knapp 3 MB."],
      ["gauge", "Flüssigeres Bild", "Dein Gerät hat pro Bild weniger zu rechnen. Auf Bildschirmen mit mehr als 100 Hz, etwa vielen Laptops und iPad Pro, zielt das Spiel jetzt auf 100 Bilder pro Sekunde. Reicht die Leistung nicht, zeichnet es die Insel vorübergehend etwas gröber."],
      ["house", "Neue Bilder im Baumenü", "Die Bilder zeigen jetzt genau die Gebäude, die auf deiner Insel stehen. Auch Händlerschiff, Handkarren und Bäume haben neue Bilder."],
    ],
  },
  {
    version: "1.2.0",
    date: "2026-12-23",
    title: "Die Insel in neuem Licht",
    art: "kontor",
    changes: [
      ["island", "Neu gemaltes Meer, Wiesen und Wälder", "Wellen brechen am Strand, Gras und Blumen bewegen sich im Wind, und die Ufer verlaufen in weichen Linien statt entlang der Felder. Tagsüber spiegeln die Fenster den Himmel. Abends beleuchten Laternen die Straßen."],
      ["people", "Neue Bewohner in Kleidung des 19. Jahrhunderts", "Die Menschen auf der Insel tragen Gehrock, Kleid, Schürze oder Arbeitskleidung und haben passende Namen. Spaziergänger und Handkarren biegen sauber um die Ecken und benutzen die Türen. Auch die Musiker und Verkäufer auf den Festen sind neu."],
      ["compass", "Neue Gebäude für Hafenrat, Festhalle und Erzgrube", "Der Hafengarten hat ein neues Gewächshaus. Auch das Werkhaus mit Turmuhr und das Seglerheim sind neu gebaut. Die schwimmende Festhalle zeigt jede ihrer fünf Etappen und sieht für jede der zehn Gilden anders aus. Die Erzgrube liegt jetzt in einer Felswand mit sichtbarer Erzader."],
      ["gauge", "Neuer Ladebildschirm und etwas mehr Arbeit fürs Gerät", "Während die Insel lädt, siehst du jetzt Leben im Hafen. Der erste Start nach dem Update kann ein paar Sekunden länger dauern. Die neue Grafik fordert dein Gerät etwas mehr als bisher. Spielstände, Kosten und Zeiten bleiben gleich."],
    ],
  },
  {
    version: "1.1.0",
    date: "2026-12-17",
    title: "Frischer Wind über dem Hafen",
    art: "kontor",
    changes: [
      ["island", "Neue Grafik-Engine und feinere Gebäude", "Hafenkrone zeichnet die Insel jetzt mit einer eigenen Rust-Engine über WebGPU oder WebGL. Dächer, Fachwerk, Kapelle, Gildehaus, Windmühle und Wälder zeigen deutlich mehr Details und laufen selbst in großen Städten flüssig."],
      ["people", "Lebendige Straßen bis ganz nah dran", "Spaziergänger und Handkarren stehen sauber auf Kopfsteinpflaster, Gehwegen und Gras, werfen weiche Schatten und tragen abends leuchtende Laternen. Buchten laufen weich in den Sand aus, und Jahreszeiten färben Wiesen und Bäume im laufenden Spiel."],
      ["road", "Straßen ziehen und entspannt handeln", "Im Straßenmodus ziehst du neue Wege auf dem Tablet jetzt direkt mit dem Finger über freie Felder und bestätigst vor dem Bauen. Der Händler merkt sich deine gewählte Handelsmenge zwischen seinen Besuchen."],
      ["gauge", "Leistungsanzeige und sichere Rückkehr", "Über den neuen Tacho-Knopf oben rechts oder mit F8 blendest du Bildrate und Grafikwerte direkt im Spiel ein. Nach dem App-Wechsel auf dem iPad oder einem WebGL-Neustart setzt die Insel ohne Neuladen fort."],
    ],
  },
  {
    version: "1.1.0-rust.11",
    date: "2026-12-17",
    title: "Feinschliff bis ins Detail",
    art: "kontor",
    changes: [
      ["people", "Fester Stand und weiche Schatten", "Bewohner und Handkarren stehen jetzt genau auf Kopfsteinpflaster, Gehwegen und Gras. Weiche Kontaktschatten und feinere Sonnenschatten bleiben auch ganz nah dran sauber."],
      ["island", "Saubere Gebäude, Ufer und Bewegungen", "Flackernde Türen, schwebende Stützen und sich schneidende Windmühlenflügel, Banner, Schafe und Bäume sind behoben. Schmiede und Holzfäller nutzen dunkles Eisen, Schornsteinrauch wirkt heller, und Buchten laufen weich in den Sand aus."],
      ["road", "Straßen direkt mit dem Finger ziehen", "Im Straßenmodus kannst du neue Wege jetzt direkt über freie Felder ziehen, ohne die Karte zu verschieben, und vor dem Bauen sauber bestätigen."],
      ["gauge", "Aufgeräumte Leistungsanzeige", "Die Leistenansicht überdeckt keinen Statusknopf mehr und leert veraltete Messwerte in der Pause."],
    ],
  },
  {
    version: "1.1.0-rust.10",
    date: "2026-12-16",
    title: "Heller Stein, bessere Bewohner, neue Anzeige",
    art: "kontor",
    changes: [
      ["people", "Feinere Bewohner und echte Laternen", "Spaziergänger und Karrenschieber haben weichere, plastische Figuren bekommen. Nachts leuchtet jetzt nur noch die Laterne in der Hand statt der ganzen Person."],
      ["road", "Sauberes Pflaster und hellerer Stein", "Die braunen Flecken auf dem Kopfsteinpflaster sind weg, und Mauerwerk an Gildehaus, Kapelle und Sockeln wirkt wieder hell und freundlich."],
      ["gauge", "Transparente Leistungsanzeige im Spiel", "Über den neuen Tacho-Knopf oben rechts schaltest du direkt im Spiel zwischen Aus, FPS, Leiste und Details um, inklusive Draw Calls, Dreiecken und Kurve."],
      ["ship", "Entspannter handeln und Straßen bauen", "Der Händler merkt sich deine gewählte Handelsmenge zwischen Besuchen, und Straßen rasten beim Antippen neben Gebäuden weicher ein."],
    ],
  },
  {
    version: "1.1.0-rust.9",
    date: "2026-12-16",
    title: "Handwerk bis ins Dachgebälk",
    art: "kontor",
    changes: [
      ["island", "Neue Modelle für die ganze Stadt", "Windmühle, Kapelle, Marktplatz, Taverne, Gildehaus und alle zwölf Hausformen wurden mit feinen Giebeln, Balkonen, Strebepfeilern und weichen Schattierungen neu geformt."],
      ["compass", "Scharfe Ziegel und lebendige Wälder", "Dächer, Fachwerk, Kopfsteinpflaster und Holzplanken nutzen unter WebGPU viermal schärfere Texturen. Baumkronen zeigen jetzt feines Blattwerk statt glatter Flächen."],
    ],
  },
  {
    version: "1.1.0-rust.8",
    date: "2026-12-16",
    title: "Volle Fahrt durch den Markt",
    art: "kontor",
    changes: [
      ["compass", "Schärferes Bild bei 60 FPS", "Die Rust-Engine spart jetzt bei Schatten, Spiegelungen und fernen Hausdetails massiv Arbeit. Auf Retina-Displays bleibt das Bild in großen Städten scharf und flüssig."],
      ["people", "Flüssige Menge", "Dorfbewohner, Rauch und Feste rechnen nur noch das, was im Blickfeld liegt. Das hält die Bildrate auch bei über 10.000 Einwohnern ruhig."],
    ],
  },
  {
    version: "1.1.0-rust.7",
    date: "2026-12-16",
    title: "Zurück auf der Insel",
    art: "kontor",
    changes: [
      ["island", "Nach einer Pause", "Wenn du aus einer anderen App zurückkehrst, wartet das Spiel, bis die Insel wieder zu sehen ist. Beim Drehen des Tablets gibt es den Speicher der vorherigen Ansicht frei."],
      ["people", "Gärten planen", "Probiere verschiedene Plätze für einen Garten aus. Die Blumen über den Häusern in der Nähe behalten auch nach vielen Versuchen ihre Farben."],
    ],
  },
  {
    version: "1.1.0-rust.6",
    date: "2026-12-16",
    title: "Die Bildrate im Blick",
    art: "kontor",
    changes: [
      ["chart", "Leistungsanzeige", "Wähle im Menü FPS oder Details. Die Grafik zeigt die letzten 120 Bilder. Mit F8 wechselst du zwischen den Ansichten."],
      ["road", "Freie Fahrt", "Wenn Karren ihren Platz an einer Kreuzung reservieren, berücksichtigen sie frisch gepflasterte Straßen jetzt sofort."],
      ["island", "Ansicht wiederherstellen", "Wenn WebGL die Insel nicht mehr zeichnet, kannst du die Ansicht wiederherstellen, ohne das Spiel neu zu laden."],
    ],
  },
  {
    version: "1.1.0-rust.5",
    date: "2026-12-16",
    title: "Rund um den Markt",
    art: "cart",
    changes: [
      ["road", "Weniger Ruckler beim Drehen", "Wenn du die Kamera in einer belebten Stadt drehst, kann WebGL jetzt mehr Straßen und Häuser außerhalb des Bildes überspringen. Auf dem Pflaster und den Dächern bleiben alle Details erhalten."],
    ],
  },
  {
    version: "1.1.0-rust.4",
    date: "2026-12-16",
    title: "Eine Insel, zwei Ansichten",
    art: "kontor",
    changes: [
      ["island", "Ein neuer Motor für die Insel", "Hafenkrone baut die Inselkulisse jetzt selbst auf. Dreh die Kamera und schau dir die Uhr am Kontor, die Mühlenflügel und die Dachziegel aus der Nähe an."],
      ["anchor", "Derselbe Hafen auf älteren Geräten", "Braucht dein Browser WebGL, zeichnet Rust dieselben Schiffe, Wellen und Spiegelungen wie mit WebGPU. Fürs Offline-Spiel lädt dein Gerät beide Varianten herunter."],
      ["compass", "Ansichten vergleichen", "Öffne in der Rust-Vorschau eine Testinsel und starte sie mit WebGL neu. So kannst du dieselbe Ansicht vergleichen. Deine gespeicherten Städte bleiben unberührt."],
    ],
  },
  {
    version: "1.1.0-rust.3",
    date: "2026-12-16",
    title: "Vom Schiff zum Markt",
    art: "cart",
    changes: [
      ["road", "Flüssiger Start am Markt", "Im Marktviertel sind die Gehwege jetzt von Anfang an da. Bisher zeichnete das Spiel alle Straßen neu, sobald die ersten Kunden losgingen."],
      ["people", "Einem Handkarren folgen", "Schau dir einen Karren auf dem Weg vom Hafen zum Markt aus der Nähe an. Rust bewegt jetzt die Räder und die Füße des Karrenschiebers, bis er an einer Kreuzung anhält."],
      ["anchor", "Die Insel antippen", "Tippe das Handelsschiff oder ein Wahrzeichen an. Dreh dann dein Tablet und setze ein Gebäude. Rust ermittelt jetzt im Hoch- und Querformat, wo du getippt hast."],
      ["ship", "Eine neue Küstenlinie", "Am Kai siehst du die Gischt dort, wo die Wellen auf die Mauer treffen. Rust berechnet jetzt den Abstand zum Strand und zur Kaimauer."],
    ],
  },
  {
    version: "1.1.0-rust.2",
    date: "2026-12-16",
    title: "Über die Bucht",
    art: "trader_ship",
    changes: [
      ["ship", "Wellen am Kai", "Schau vom Kai zum Strand, wo sich die Wellen brechen. In der Dämmerung spiegeln sich das Schiff und die Lichter der Häuser in der Bucht."],
      ["people", "Ein Gang durch die Stadt", "Zoome über einer belebten Straße heraus. Selbst aus der Ferne siehst du die Arme der Fußgänger beim Gehen schwingen. Windböen ziehen durch die Baumkronen."],
      ["anchor", "Mehr Bewegung am Hafen", "Die Bewegungen von Menschen und Karren gehen jetzt gemeinsam an den Grafikchip. Fällt WebGPU aus, übernimmt WebGL an derselben Stelle."],
      ["book", "Marktandrang testen", "Öffne in der Rust-Vorschau die Testinsel und vergleiche beide Grafikmodi auf einer 72 Sekunden langen Fahrt durch die Stadt. Deine Spielstände bleiben unverändert."],
    ],
  },
  {
    version: "1.1.0-rust.1",
    date: "2026-12-16",
    title: "Hafenkrone mit Rust ausprobieren",
    art: "kontor",
    changes: [
      ["anchor", "Abend am Kai", "Beobachte am Wasser die Spiegelungen von Karren, Menschen und Segeln. Im Menü siehst du, ob dein Gerät mit Rust und WebGPU oder mit WebGL zeichnet."],
      ["music", "Wenn die Schiffsglocke läutet", "Der Browser bereitet die Klänge im Hintergrund vor. So laufen die Animationen beim Fortsetzen und Anlegen ruhiger."],
      ["book", "Eigene Spielstände", "Die Rust-Vorschau hatte eigene Konten und Spielstände. Die Testinseln starteten bei jedem Aufruf von vorn."],
    ],
  },
  {
    version: "1.0.0",
    date: "2026-12-16",
    title: "Ein Tag im Hafen",
    art: "kontor",
    changes: [
      ["people", "Mit zum Markt", "Tippe auf ein bewohntes Haus und begleite jemanden beim Einkaufen. Das Essen kommt aus deinem Lager und versorgt die Familie, sobald es zu Hause ankommt."],
      ["handcart", "Betrieb an der Kreuzung", "Karren warten auf Fußgänger und nehmen Umwege. Lieferungen können länger dauern und dein erstes Stadtfest kann etwas später beginnen. Unter „Lager & Wirtschaft“ siehst du, wie viele Betriebe du brauchst."],
      ["compass", "Mit einem Daumen", "Halte auf dem Tablet die Drehpfeile oder die Tasten für Plus und Minus gedrückt. Schau abends am Kai vorbei, wenn sich die Laternen im Wasser spiegeln."],
      ["music", "Deine Insel in zwei Sprachen", "Wähle im Startmenü Deutsch oder Englisch und spiele mit deinem bisherigen Spielstand weiter. Der Hafenmeister spricht beide Sprachen auch offline. Alle fünf Musikstücke sind neu arrangiert."],
    ],
  },
  {
    version: "1.0.0-next.8",
    date: "2026-12-16",
    title: "Die Insel unter dem Daumen",
    art: "observatory",
    changes: [
      ["compass", "Mit einer Hand", "Auf dem Tablet findest du rechts neben der Insel Plus, Minus und zwei Drehpfeile. Tippe kurz oder halte eine Taste gedrückt. Unter dem Kompass kannst du die Kamera auch anheben und absenken."],
      ["anchor", "Den Kai im Blick", "Ziehe die Karte mit einem Finger. Beim Zoomen bleibt der Punkt zwischen deinen Fingern im Blick. Die Kamera dreht sich erst, wenn du die Finger bewusst drehst."],
    ],
  },
  {
    version: "1.0.0-next.7",
    date: "2026-12-16",
    title: "Unten am Kai",
    art: "kontor",
    changes: [
      ["anchor", "Rund ums Kontor", "Schwenke die Kamera über den neuen Anleger, den Kran und die Ladung. Die Steinkante am Kai flimmert beim Schwenken nicht mehr."],
      ["ship", "Anlegen am Kai", "Der Händler holt im Hafen die Segel ein und setzt sie beim Auslaufen wieder. Nach Abschluss der Hafenurkunde spiegeln sich nachts die Laternen und das Leuchtfeuer in der Bucht."],
      ["people", "Auf den zweiten Blick", "Begleite jemanden durch die Stadt und entdecke die bunten Säume, die Messingknöpfe und den Himmel, der sich in den Fenstern spiegelt."],
      ["music", "Ein kleines Hafenorchester", "Alle fünf Stücke sind neu arrangiert. Hör einmal hin, wie Cello und Oboe der Flöte antworten. Unter „Musik & Ton“ kannst du mit „Nächstes Stück“ weiterhören."],
    ],
  },
  {
    version: "1.0.0-next.6",
    date: "2026-12-16",
    title: "Vorräte für wachsende Städte",
    art: "woodcutter",
    changes: [
      ["fish", "Familien zuerst", "Vor dem Ausbau der Brot- oder Mostproduktion prüft der Ratgeber, ob noch Material für eine Fischerhütte, Schaffarm oder Weberei bleibt. Du entscheidest, was du baust."],
      ["wood", "Rechtzeitig für Nachschub sorgen", "Drohen Holz oder Werkzeug knapp zu werden, zeigt die Zielkarte, wie du für Nachschub sorgst. Sie zählt Baustellen mit und weist auf pausierte Betriebe hin, die du wieder starten kannst."],
    ],
  },
  {
    version: "1.0.0-next.5",
    date: "2026-12-16",
    title: "Vom Korn zum Brot",
    art: "windmill",
    changes: [
      ["bread", "Alle sechs Produktionsketten planen", "Unter „Lager & Wirtschaft“ siehst du, wie viele Betriebe du für jeden Schritt brauchst. Bei Brot und Most zählen die Stadtfeste mit. Tippe auf einen vorgeschlagenen Betrieb, um einen Bauplatz zu finden."],
      ["tools", "Baumaterial einplanen", "Du siehst, wie viel Holz und Werkzeug du für den laufenden Hausausbau und die vorgeschlagenen Betriebe brauchst. Sobald du einen Bauplatz bestätigst, fällt sein Material aus der Rechnung."],
    ],
  },
  {
    version: "1.0.0-next.4",
    date: "2026-12-16",
    title: "Von der Wolle zum Stoff",
    art: "sheep_farm",
    changes: [
      ["cloth", "Beide Betriebe im Blick", "Wird der Stoff knapp, zeigt die Zielkarte, wie viele Schaffarmen und Webereien noch fehlen. Tippe auf einen der Betriebe, um einen Bauplatz zu finden. Jede bestätigte Baustelle zählt sofort mit."],
      ["book", "Vorräte für einen Tag", "Unter „Lager & Wirtschaft“ siehst du, wie viel Stoff und Essen deine Einwohner täglich brauchen und wie viele Betriebe sie versorgen können."],
    ],
  },
  {
    version: "1.0.0-next.3",
    date: "2026-12-16",
    title: "Die Stadt bleibt in Bewegung",
    art: "house_2",
    changes: [
      ["people", "Neue Nachbarn", "Zieht eine Familie ein, gehen die Leute weiter und die Karren rollen, während die Stadt neue Wege plant. Bisher blieb bei den Ansagen des Hafenmeisters manchmal die ganze Insel kurz stehen."],
    ],
  },
  {
    version: "1.0.0-next.2",
    date: "2026-12-16",
    title: "Von Angesicht zu Angesicht",
    art: "house_3",
    changes: [
      ["people", "Mitten im Getümmel", "Öffne die Inselkarte und wähle „Inselwege entdecken“. Du kommst jetzt näher an die Leute heran. Schau auf die Gesichter, Federn am Barett und gefältelten Schürzen."],
      ["house", "Handwerk am Hafen", "An den Häusern findest du bemalte Fensterläden, Blumenkästen und geschnitzte Fächer. Auch am Kontor gibt es neue Verzierungen."],
      ["anchor", "Ruhiger Blick auf den Kai", "Die Kisten haben versenkte Deckel und Streben aus Holz. Beim Drehen der Kamera flimmern die Deckel nicht mehr. Auch die Schatten bleiben beim Gang durch die Stadt ruhiger."],
    ],
  },
  {
    version: "1.0.0-next.1",
    date: "2026-12-16",
    title: "Ein Hafen, zwei Sprachen",
    art: "trader_ship",
    changes: [
      ["book", "Deutsch oder Englisch", "Wähle die Sprache im Startmenü. Auch Briefe, Aufträge, Tipps und diese Neuigkeiten kannst du jetzt auf Englisch lesen."],
      ["anchor", "Der Hafenmeister spricht mit", "Begrüßungen und Meldungen hörst du in deiner Sprache, auch ohne Internet. Unter „Musik & Ton“ kannst du die Stimme probehören."],
      ["save", "Deine Insel bleibt", "Beim Sprachwechsel bleiben deine Spielstände erhalten. Die Sprache merkt sich jedes Gerät für sich."],
    ],
  },
  {
    version: "0.2.0-next.1",
    date: "2026-12-16",
    title: "Inselwege",
    art: "market",
    changes: [
      ["people", "Mit den Nachbarn unterwegs", "Öffne die Inselkarte und wähle „Inselwege entdecken“. Begleite jemanden zur Arbeit, zum Markt und wieder nach Hause."],
      ["house", "Was kommt heute auf den Tisch?", "Tippe auf ein Wohnhaus. Unter „Einkauf heute“ siehst du, was noch unterwegs ist und wie viele Mahlzeiten im Vorrat liegen."],
      ["handcart", "Eine eigene Spur für Karren", "Die Leute gehen am Straßenrand, die Karren fahren in der Mitte. Mit „Mitfahren“ siehst du, wo sich der Verkehr staut und welche Umwege die Fahrer finden."],
      ["clock", "Wenn Lieferungen länger dauern", "An vollen Kreuzungen müssen die Karren warten. Deshalb erreichst du das Leuchtfeuer oder dein erstes Fest manchmal etwas später."],
    ],
  },
  {
    version: "0.1.0",
    title: "Vom Kontor zur Hafenstadt",
    art: "kontor",
    changes: [
      ["island", "Deine erste Insel", "Baue am Kontor die ersten Häuser und Werkstätten. Das Hafenbuch zeigt dir den Weg zum Leuchtfeuer."],
      ["ship", "Handel über See", "Verkaufe Waren am Kai und schicke später eigene Schiffe zu anderen Häfen."],
      ["book", "Briefe aus der Nachbarschaft", "Lies die Briefe deiner Nachbarn und sieh im Familienalbum nach, was aus deinen Entscheidungen geworden ist."],
    ],
  },
] as const satisfies readonly Release[];

export const NEWS = {
  title: "Was ist neu?",
  current: "Deine Version",
  preview: "Vorschau",
  badge: "Neu",
  earlier: "Frühere Versionen",
  updates: "Wie kommen Updates auf meine Insel?",
  steps: [
    ["download", "Beim Öffnen und bei der Rückkehr ins Spiel sucht Hafenkrone online nach Updates. Während des Downloads kannst du weiterbauen."],
    ["save", "Kehre über „Menü“ ins Startmenü zurück. Lass nur ein Hafenkrone-Fenster offen. Sobald das Spiel speichern kann, lädt es die neue Version."],
    ["anchor", "Ohne Internet spielst du mit der Version weiter, die auf diesem Gerät liegt. Auch diese Liste bleibt verfügbar."],
  ],
} as const;
