import type { Gathering } from "../../engine/islandLife.ts";
import type { First } from "../../engine/story.ts";
import type { BuildingType } from "../../engine/types.ts";

type Exchange = readonly [string, string];

// The first voice is the person who stopped. A reply still makes sense if
// the player follows the other person halfway through the exchange.
const news: Record<First, Exchange> = {
  family: ["Wo ist die Kiste mit den Tellern?", "Unter dem Tisch. Sie hält ihn gerade."],
  chain: ["Das haben wir hier selbst gemacht?", "Ja. Siehst du den Abdruck von meinem Daumen?"],
  upgrade: ["Wie ist die Aussicht von oben?", "Ich kann bis in deinen Suppentopf sehen."],
  contract: ["Hat der Händler alles mitgenommen?", "Bis auf den Korb. Den brauch ich morgen."],
  light: ["Hast du das neue Licht gesehen?", "Der Strahl wandert über meine Zimmerdecke."],
  sailing: ["Wie lange hast du gewinkt?", "Bis das Segel kleiner war als mein Daumen."],
  festival: ["Wer hat auf dem Tisch getanzt?", "Schau mal, wessen Schuhe da oben stehen."],
};
const occasions: Record<Gathering, Exchange> = {
  market: ["Was hast du für die Äpfel bezahlt?", "Ein Lied. Für die Birnen soll ich lieber zahlen."],
  blossom: ["Du hast eine Blüte im Haar.", "Die bleibt da. Meine Tochter hat sie mir geschenkt."],
  music: ["Kennst du den Tanz?", "Den ersten Schritt. Danach folge ich dir."],
  harvest: ["Wo ist der dicke Kürbis geblieben?", "Wir haben die ganze Gasse zum Essen eingeladen."],
  lanterns: ["Welche Laterne ist deine?", "Die schiefe da. Mein Enkel trägt sie heute."],
};

const seasons: Exchange[][] = [
  [["Hörst du die erste Amsel?", "Schon seit fünf. Sie sitzt über meinem Bett."],
   ["Was hast du da in der Tasche?", "Erbsen für die Aussaat. Noch sechs."]],
  [["Barfuß bis zum Strand?", "Im Sand trägst du mich aber."],
   ["Wie kalt ist das Wasser?", "Bis zu den Knien ganz wunderbar."]],
  [["Hast du die Äpfel schon gepflückt?", "Nur die, die der Wind mir zuwirft."],
   ["Wofür sammelst du die Blätter?", "Für eine Krone. Bist du morgen König?"]],
  [["Wo ist dein zweiter Handschuh?", "Mein Bruder und ich teilen uns das Paar."],
   ["Du hast ja ganz rote Ohren.", "Dafür ist das Brot unter dem Mantel warm."]],
];

const street: Exchange[] = [
  ["Deine Schuhe quietschen.", "Nur der linke. Der rechte hört zu."],
  ["Hast du die Möwe mit dem Band gesehen?", "Die hat jetzt auch meinen Knopf."],
  ["Du hast noch Mehl auf der Nase.", "Das war mein letztes Stück Kuchen."],
  ["Heute ist die Luft ganz salzig.", "Ich hab schon die Wäsche reingeholt."],
  ["Wem gehört die graue Katze?", "Bis zum Mittagessen mir."],
  ["Kommst du nachher mit ans Wasser?", "Ich hol nur noch die Angel."],
  ["Dein Kleiner kann schon pfeifen!", "Jetzt übt er mit den Spatzen."],
  ["Du hast den Korb ja immer noch.", "Der Henkel ist schon der siebte."],
];
const places: Partial<Record<BuildingType, Exchange[]>> = {
  linden: [
    ["Ist neben dir noch Platz?", "Wenn du den Kater überredest."],
    ["Hier riecht es nach Honig.", "Mach die Augen zu. Hörst du sie?"],
  ],
  rose_garden: [
    ["Welche duftet am schönsten?", "Die kleine hinten am Bogen."],
    ["Ein Blütenblatt für dein Buch?", "Ja, für die Seite mit dem Kuss."],
  ],
  fountain: [
    ["Zählst du die Tropfen?", "Bis zwölf. Dann muss ich lachen."],
    ["Darf man hier die Füße kühlen?", "Meine Strümpfe trocknen schon."],
  ],
  market: [
    ["Was hast du denn eingetauscht?", "Drei Äpfel gegen ein altes Lied."],
    ["Wie finde ich deinen Stand?", "Immer der Nase nach!"],
  ],
  kontor: [
    ["Kannst du den Namen am Bug lesen?", "Nur die Hälfte. Die andere ist nass."],
    ["Wer hat die Taue so sauber gelegt?", "Der Neue. Der kann sogar Zöpfe."],
  ],
  tavern: [["Noch einen Becher?", "Nur wenn du die letzte Strophe singst."]],
  bakery: [["Das erste Brot ist schon weg!", "Die Kruste hat bis hierher geknackt."]],
  school: [["Was habt ihr heute gelernt?", "Wie man seinen Namen rückwärts sagt."]],
};
const nights: Exchange[] = [
  ["Leuchtest du mir bis zur Ecke?", "Ich geh ein Stück weiter mit."],
  ["Ist da ein Stern ins Meer gefallen?", "Das war meine Laterne im Wasser."],
  ["Dein Fenster leuchtet noch.", "Eine Seite noch. Vielleicht zwei."],
];
const friends: Exchange[] = [
  ["Ist Platz in deiner Garnrolle?", "Für deine Briefe immer, Jette."],
  ["Jette, hast du wieder Post?", "Ja. Diesmal hat er das Meer gemalt."],
  ["Hast du noch etwas für die Fahrt?", "Etwas aus deiner Küche, Alva."],
  ["Das Glas riecht immer noch nach Nelken.", "Dann weißt du ja, wo du zu Hause bist."],
  ["Welche Farbe hat die neue Glocke?", "Zeichne sie in Abendrot, Runa."],
  ["Findest du im Dunkeln nach Hause?", "Spiel die ersten drei Töne, Bent."],
];
const voices: Exchange[] = [
  ["Heute hat mir jemand geschrieben!", "Na endlich bist du auch mal dran."],
  ["Darf ich deinen Ärmel sehen?", "Nur wenn du ihn gleich flickst."],
  ["Rate mal, was im Topf ist.", "Mach den Deckel ein Stück auf!"],
  ["Morgen dreht der Wind.", "Du hörst das immer vor den Möwen."],
  ["Wie nennt ihr diesen Weg?", "Bei uns heißt er bloß Abkürzung."],
  ["Sing den Ton noch mal.", "Ich dachte, du hörst gar nicht hin."],
];

export function streetTalk(
  place: BuildingType | undefined,
  variant: number,
  night: boolean,
  speaker: number | undefined,
  reunited: boolean,
  season?: number,
  latest?: First,
  occasion?: Gathering,
): Exchange {
  if (speaker !== undefined && reunited) return friends[speaker]!;
  if (latest && variant % 5 === 1) return news[latest];
  if (occasion && variant % 3 === 1) return occasions[occasion];
  if (season !== undefined && variant % 5 === 2) return seasons[season]![variant % 2]!;
  if (speaker !== undefined && variant % 3 === 0) return voices[speaker]!;
  const local = place && places[place];
  const lines = local ?? (night ? nights : street);
  return lines[variant % lines.length]!;
}
