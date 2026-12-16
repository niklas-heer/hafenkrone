import type { Project } from "../../engine/neighbors.ts";

export const PEOPLE = {
  title: "Aus der Nachbarschaft",
  trader: "Zum Händler",
  fleet: "Zur Flotte",
  study: "Zur Forschung",
  nearby: "Am Haus planen",
  noPlot: "Hier ist kein sicherer Platz frei. Du kannst das Haus versetzen oder eine andere Antwort wählen.",
  alarm: "Feuer",
  album: "Nachbarn kennenlernen",
  welcome: "Jette ist eingezogen. Tippe auf die Einwohnerzahl, um sie kennenzulernen.",
  intro: "Manche Briefe gehören zusammen. Lies beide und schau noch einmal vorbei.",
  empty: "Noch sind die Fenster dunkel. Sobald die erste Familie einzieht, kannst du sie hier besuchen.",
  moving: "Sucht ein Zuhause",
  move: "Sobald ein Wohnhaus frei wird, zieht die Familie wieder ein. Ihre Briefe bleiben hier.",
  fire: "Zuerst braucht das Haus Hilfe beim Löschen.",
  visit: "Zum Haus",
  walk: "Mitgehen",
  paused: "Beim Mitgehen läuft die Zeit mit 1× weiter.",
  read: "Brief öffnen",
  ready: "Post für dich",
  replied: "Beantwortet",
  chosen: "Deine Antwort",
  switch: "Antwort ändern",
  note: "Du kannst deine Antwort bis zum Öffnen des Briefs ändern. Kein Zeitdruck, keine Abgabe.",
  answer: "Was rätst du mir?",
  keepsake: "Andenken",
  letters: (n: number) => (n === 1 ? "1 Brief gelesen" : n + " Briefe gelesen"),
  letter: (name: string) => "Ein Brief von " + name,
  new: "Kennenlernen",
  invited: "Hat einen Plan",
  onWay: (building: string) => "Unterwegs · " + building,
  at: (building: string) => "Angekommen · " + building,
  say: (name: string, phrase: string) => name + " · " + phrase,
  more: "Im nächsten bewohnten Haus wartet eine neue Geschichte.",
  someone:
    "Sobald ein weiteres Haus bewohnt ist, lernst du dort jemanden kennen. Bis dahin darf dieser Brief noch ein wenig auf dem Tisch liegen.",
  onward: (name: string) => "Bei " + name + " vorbeischauen",
  onwardReady: (name: string) => "Bei " + name + " liegt ein Umschlag auf der Fensterbank. Dein Name steht schon drauf.",
  onwardNew: (name: string) => "Bei " + name + " steht die Haustür einen Spalt offen. Ihr kennt euch noch gar nicht.",
  onwardPlan: (name: string) => name + " hat sich deinen Rat gemerkt. Schau doch mal, was daraus wird.",
  met: "Das gibt es auf der Insel schon. Der Brief ist dann gleich für dich da.",
  metNearby: "Steht schon beim Haus. Der Brief ist dann gleich für dich da.",
  fulfilled: "Das gibt es schon. Der Brief liegt bereit.",
  unmet: "Noch offen",
  then: (step: string) => "Nächster Schritt: " + step,
  siteFire: "Dort brennt es gerade",
  siteBuilding: "Schon im Bau",
  sitePaused: "Macht gerade Pause",
  kin: [
    "Lene",
    "Arne",
    "Tjark",
    "Else",
    "Tammo",
    "Frieda",
    "Jan",
    "Mette",
    "Grete",
    "Henning",
    "Ida",
    "Fiete",
    "Hilda",
    "Ole",
    "Klaas",
    "Stine",
  ],
  meeting: (name: string, place: Project) => {
    const places: Partial<Record<Project, string>> = {
      rose_garden: "am Rosengarten", linden: "unter der Dorflinde",
      bakery: "vor der Bäckerei", cider_press: "an der Mosterei",
      school: "vor der Schule", library: "vor der Bibliothek",
    };
    return "Wenn wir Zeit haben, treffen " + name + " und ich uns zwischen 16 und 18 Uhr " + places[place] + ".";
  },
  visiting: (name: string) => "Zu Besuch bei " + name,
  greetings: [
    [
      "Ich bringe die Post heute persönlich vorbei.",
      "Ich erkenne den Weg schon am Duft.",
      "Unter der Linde muss ich kurz verschnaufen.",
    ],
    [
      "Der Wind kommt heute genau von der richtigen Seite.",
      "Ob noch ein Rest blauer Stoff übrig ist?",
      "Nur ein Büschel Wolle. Mehr brauche ich gar nicht.",
    ],
    [
      "Riechst du das auch? Ich glaube, gleich ist es so weit.",
      "Das erste Stück ist für Vater.",
      "Ich darf den Most nicht wieder verschütten.",
    ],
    [
      "Von hier sehe ich die Masten zuerst.",
      "Heute zähle ich die Segel.",
      "Vielleicht hat der Händler eine Muschel übrig.",
    ],
    [
      "Hier muss die Gasse irgendwo anfangen.",
      "Ich habe noch Tinte an den Fingern.",
      "Diese Ecke fehlt auf allen alten Plänen.",
    ],
    [
      "Eins, zwei, drei … Hörst du den vierten Schlag?",
      "Der kleine Hammer klingt eine Spur heller.",
      "Jetzt fehlt bloß noch der Spatz.",
    ],
  ],
  lantern: [
    "Die letzte Post geht mit Laterne.",
    "Im Dunkeln lässt sich schlecht einfädeln.",
    "Bei uns brennt noch Licht in der Küche.",
    "Das Licht am Kai sieht man bis draußen.",
    "Nachts zeichne ich die Lichter ein.",
    "Heute lasse ich die Glocken schlafen.",
  ],
  fest: [
    "Heute verteile ich Einladungen!",
    "Schau, wie die Wimpel tanzen!",
    "Für dich ist noch ein Platz am Tisch.",
    "Sogar die Leute vom Schiff sind da.",
    "Hier male ich einen Stern auf die Karte.",
    "Hörst du, wie alle im Takt klatschen?",
  ],
  people: [
    {
      name: "Jette Mohn",
      role: "Briefträgerin",
      title: "Der Brief ohne Nummer",
      onward:
        "Pelle hält seit heute früh einen nassen Finger aus dem Fenster. Magst du ihn fragen, was er da sucht?",
      opening:
        "„Für das Haus, vor dem man gern stehen bleibt“ steht auf diesem Umschlag. Sonst nichts. Ich dachte, vielleicht ist ja meins gemeint.",
      aside: "Heute kam ein Brief mit einer Feder darin. Ohne ein Wort.",
      sequel: "Pelle hat jetzt auch einen Briefkasten. Es ist eine ausgediente Garnrolle.",
    },
    {
      name: "Pelle Riek",
      role: "Schneiderlehrling",
      title: "Eine Handbreit Wind",
      onward:
        "Jette trägt den ganzen Tag Briefe für andere aus. Frag sie doch mal nach ihrem eigenen.",
      opening:
        "Mein kleiner Bruder würde so gern wissen, wie der Wind aussieht. Ich hab ihm versprochen, dass ich ihm ein Stück davon zeige.",
      aside: "Wenn ich gehe, klappert die Schere in der Tasche.",
      sequel:
        "Jette hat mir den ersten Brief meines Bruders gebracht. Darin lag ein Stück blauer Himmel, mit Buntstift gemalt.",
    },
    {
      name: "Alva Kruse",
      role: "Wirtstochter",
      title: "Vaters Rezeptbuch",
      onward:
        "Sönke hat bei uns am Fenster gesessen und aufs Wasser geschaut, bis der Tee kalt war. Vielleicht erzählt er dir, warum.",
      opening:
        "Vater hat jedes Rezept aufgeschrieben. Nur bei „Heimweh“ ist die Seite leer. Ich möchte etwas finden, das nach unserer Insel schmeckt.",
      aside: "Ich schreibe Rezepte auf die Rückseite alter Rechnungen.",
      sequel: "Sönke nimmt jetzt bei jeder Abfahrt ein Stück Heimat mit an Bord.",
    },
    {
      name: "Sönke Seehusen",
      role: "Hafenlotse",
      title: "Das Meer im Glas",
      onward:
        "Bei Alva riecht es bis auf die Straße nach Nelken. Frag sie mal nach der leeren Seite im Rezeptbuch.",
      opening:
        "Meine Schwester wohnt weit im Binnenland. Sie fragt, wie weit das Meer reicht. Auf eine Karte passt meine Antwort bestimmt nicht.",
      aside: "An der Farbe des Wassers erkenne ich die Sandbank.",
      sequel: "Alva hat mir ein leeres Gewürzglas geschenkt. Es riecht noch ein bisschen nach Nelken.",
    },
    {
      name: "Runa Feld",
      role: "Kartenzeichnerin",
      title: "Die fehlende Gasse",
      onward:
        "Bent summt an seiner Werkbank und hört immer an derselben Stelle auf. Hör ihm doch mal zu.",
      opening:
        "Ich habe die Insel dreimal gezeichnet. Dreimal hat jemand gesagt, die schönste Gasse fehlt. Und jedes Mal meinte er eine andere.",
      aside: "Für geschwungene Wege habe ich einen weichen Stift.",
      sequel: "Auf meiner Karte steht jetzt auch der Ort, an dem Bent zum ersten Mal seine Melodie gespielt hat.",
    },
    {
      name: "Bent Holm",
      role: "Glockengießer",
      title: "Der Klang der Insel",
      onward:
        "Runa hat schon wieder Tinte am Ärmel. Sie sucht eine Gasse, die auf keiner Karte steht.",
      opening:
        "Von See her höre ich unsere Insel lange, bevor ich sie sehe. Ich will das Stück für meine Tochter spielen. Aber wie fängt es an?",
      aside: "Hörst du, wie die Karren auf dem Pflaster den Takt halten?",
      sequel: "Runa zeichnet kleine Noten an den Rand ihrer Karte. Jetzt können wir die Insel im Dunkeln finden.",
    },
  ],
} as const;

// Reply, a concrete condition, an object to keep and a handwritten ending.
export const LETTERS: Record<Project, readonly [string, string, string, string]> = {
  rose_garden: [
    "Lass Rosen am Weg blühen.",
    "Ein Rosengarten in Reichweite dieses Hauses",
    "Gepresstes Rosenblatt",
    "Ich hab mich auf die Stufe gesetzt und gewartet. Erst blieb der Bäcker stehen, dann ein ganzer Karren. Der Brief war von meiner Mutter. Sie wollte wissen, ob ich angekommen bin. Jetzt weiß ich, was ich schreibe.",
  ],
  linden: [
    "Pflanz einen Schattenplatz.",
    "Eine Dorflinde in Reichweite dieses Hauses",
    "Blatt in Herzform",
    "Unter der Linde saß heute ein alter Mann. Er fragte, ob ich auch auf jemanden warte. Dann zog er einen zweiten Umschlag aus der Tasche. Mein Vater wollte mich überraschen!",
  ],
  weaver: [
    "Näh ihm einen Drachen.",
    "Eine Weberei in Betrieb",
    "Blaues Stoffdreieck",
    "Beim ersten Versuch saß der Drache im Schornstein. Beim zweiten stand mein Bruder ganz still, die Schnur zwischen zwei Fingern. „Jetzt hält er mich“, sagte er. Das Dreieck hier war die allererste Flügelspitze.",
  ],
  sheep_farm: [
    "Spinn einen langen Wollfaden.",
    "Eine Schaffarm in Betrieb",
    "Wollfaden mit Knoten",
    "Wir haben den Faden zwischen zwei Stangen gespannt und Flocken daran geknotet. Auf einmal lief eine Welle den ganzen Weg hinunter. Mein Bruder hat sie dreimal zurückgerufen.",
  ],
  bakery: [
    "Back ein Brot für den Heimweg.",
    "8 Brote auf der Insel gebacken",
    "Rezept mit Mehlfleck",
    "Die erste Kruste knackte so laut, dass Vater aus der Küche kam. Er brach das Brot in zwei Teile und gab mir den größeren. Auf der leeren Seite steht jetzt „Warm teilen.“",
  ],
  cider_press: [
    "Fang den Herbst in einer Flasche ein.",
    "6 Krüge Most auf der Insel gepresst",
    "Geschnitzter Korken",
    "Vater nahm einen Schluck und erinnerte sich an den Apfelbaum vor unserem alten Haus. Beim zweiten erzählte er vom Sturz von der Leiter. Ich kannte nur die erste Hälfte der Geschichte.",
  ],
  kontor: [
    "Sammle Wasser von drei Reisen.",
    "3 abgeschlossene Fahrten deiner Handelsflotte",
    "Kleines Seeglas",
    "Drei Kapitäne haben je einen Tropfen mitgebracht. Meine Schwester hat das Glas gegen das Licht gehalten. „Dein Meer passt ja in meine Hand“, schrieb sie. Den nächsten Tropfen holt sie selbst.",
  ],
  market: [
    "Frag den Händler nach zwei Küsten.",
    "2 erfüllte Aufträge des freien Händlers",
    "Zwei bemalte Muscheln",
    "Der Händler zeichnete auf jede Muschel eine Küste. Meine Schwester legte beide aneinander und malte einen Weg dazwischen. Am Ende steht unser Haus, mit Rauch aus dem Schornstein.",
  ],
  school: [
    "Lass die Schulkinder zeichnen.",
    "Eine Schule in Betrieb",
    "Karte mit Tintenklecks",
    "Alle Kinder zeichneten dieselbe Abkürzung quer über das Papier. Ich war mir sicher, dort steht eine Mauer. Es gibt eine kleine Tür. Ich musste mich bücken.",
  ],
  library: [
    "Sammle die Entdeckungen der Insel.",
    "4 Entdeckungen erforscht",
    "Gefalteter Stadtplan",
    "Ich habe die Pläne unserer Erfinder übereinander ans Fenster gehalten. Zwischen all den Strichen blieb eine schmale Gasse hell. Dort liegen jetzt vier kleine Pflastersteine auf meiner Fensterbank.",
  ],
  smithy: [
    "Lausch den Hämmern der Schmiede.",
    "25 Werkzeuge auf der Insel geschmiedet",
    "Kleiner Stimmhammer",
    "Zwei helle Schläge und einer tief. Ich hatte die ganze Nacht geübt. Als meine Tochter mit dem Löffel auf die Tasse schlug, hörte ich endlich den fehlenden vierten Ton.",
  ],
  fountain: [
    "Hör auf die Tropfen im Brunnen.",
    "Ein Brunnen in Reichweite dieses Hauses",
    "Noten auf Segeltuch",
    "Ein Spatz setzte sich in den Wasserstrahl. Plötzlich war da eine Pause in der Melodie. Meine Tochter bestand darauf, dass der Spatz auf dem Notenblatt steht. Du findest ihn im dritten Takt.",
  ],
};
