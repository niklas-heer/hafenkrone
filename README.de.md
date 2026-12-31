# [![Hafenkrone](docs/images/hafenkrone.jpg)](https://hafenkrone.heer.family/)

<p align="center">
  <strong>Wo heute ein Kontor steht, leuchtet morgen deine Stadt.</strong>
</p>

<p align="center">
  <a href="https://hafenkrone.heer.family/"><strong>Jetzt spielen</strong></a> ·
  <a href="README.md">English</a> ·
  <a href="HANDBUCH.md">Handbuch</a> ·
  <a href="SPIELTEST.md">Ein Abend auf der Insel</a>
</p>

Hafenkrone ist ein ruhiges Aufbauspiel. Du spielst direkt im Browser am Rechner oder auf dem iPad, auf Deutsch oder Englisch und auch ohne Konto.

[![Eine Hafenstadt in der Dämmerung. Das Licht des Leuchtturms fällt über das Wasser. Auf einem Knopf steht: Video ansehen, 56 Sekunden.](docs/images/video-de.jpg)](https://youtu.be/Ludw1V_wwV4)

Das Video ist auf Englisch. Anfang und Ende sind aus den Modellen des Spiels gerendert. Alles dazwischen ist das echte Spiel.

Der Händler hat angelegt und möchte Holz kaufen. Gibst du ihm die Ladung oder brauchst du das Holz für deine erste Mühle? Lass dir Zeit. Der Händler kommt wieder.

[![Die Hafenstadt Kapland mit 158 Einwohnern. Am Kai liegt der Händler, unten ist das Baumenü geöffnet.](docs/images/kapland.jpg)](docs/images/kapland.jpg)

## Vom Markt bis zur Haustür

Öffne die **Inselkarte** und tippe auf **Inselwege entdecken**. Begleite jemanden nach Feierabend zum Markt. Schau ins Wohnhaus, wenn der Einkauf ankommt. Unter **Einkauf heute** siehst du, wie viele Mahlzeiten noch im Vorrat liegen.

[![Die Kamera folgt einem Einkauf zwischen den Marktständen. Unten siehst du den Tagesweg mit den Uhrzeiten.](docs/images/inselwege.jpg)](docs/images/inselwege.jpg)

Mit **Mitfahren** wechselst du zu einem Karren. An einer vollen Kreuzung wartet der Fahrer oder sucht einen Umweg.

## Ein Spaziergang durch deine Stadt

Tippe auf ein Wohnhaus und wähle **Mitgehen**, wenn jemand unterwegs ist. Vielleicht triffst du die Briefträgerin Jette Mohn. Sie hat einen Brief ohne Hausnummer.

> „Für das Haus, vor dem man gern stehen bleibt“ steht auf diesem Umschlag. Sonst nichts. Ich dachte, vielleicht ist ja meins gemeint.

Was würdest du Jette empfehlen? Rosen vor der Tür oder eine Bank unter der Dorflinde?

<p align="center">
  <a href="docs/images/marktplatz.jpg"><img src="docs/images/marktplatz.jpg" width="49%" alt="Ein Fischer am Steg, ein Brunnen mit goldenem Delfin, zwei Windmühlen und eine Bäckerei in der gepflasterten Hafenstadt im Herbst"></a>
  <a href="docs/images/leuchtfeuer.jpg"><img src="docs/images/leuchtfeuer.jpg" width="49%" alt="Das Leuchtfeuer streift nachts das Kontor und ein vertäutes Segelschiff, während Laternen sich im Wasser spiegeln"></a>
  <a href="docs/images/winterhafen.jpg"><img src="docs/images/winterhafen.jpg" width="49%" alt="Schnee liegt auf Dächern und Kai, während die Wintersonne hinter dem Rathaus untergeht"></a>
  <a href="docs/images/ausstellung.jpg"><img src="docs/images/ausstellung.jpg" width="49%" alt="Eine schwimmende Festhalle mit grüner Kuppel liegt vor dem Hafen. Dahinter stehen Gewächshaus, Uhrturm und Signalstation an den Stegen."></a>
</p>

Für einen Abendspaziergang schalte unter **Menü → Beleuchtung** auf **Tag und Nacht**. Dann gehen die Leute mit Laternen nach Hause, und das Leuchtfeuer spiegelt sich in der Bucht. Unter **Musik & Ton** hörst du fünf Hafenstücke für Harfe, Oboe, Flöte und Cello sowie den Hafenmeister auf Deutsch oder Englisch.

## Wo fängst du an?

- In der **Einführung** baust du einen Holzfäller, eine Fischerhütte, dein erstes Wohnhaus und einen Garten. Danach kannst du auf derselben Insel weiterbauen.
- **Neues Spiel → Gemütlich** gibt dir reichlich Vorräte und senkt den Unterhalt deiner Betriebe. Für strengere Haushaltsplanung stehen **Klassisch** und **Herausfordernd** bereit.
- **[Die große Hafenreise](HANDBUCH.md#die-große-hafenreise)** bietet 100 Karten. Segle zum Beispiel mit der Bäckergilde nach Lindenwerder und baue dort eine schwimmende Festhalle.

Hafenkrone speichert deine Inseln automatisch im Browser. Mit einem [Kapitänskonto](HANDBUCH.md#mit-kapitänskonto-auf-mehreren-geräten-spielen) kannst du auf einem anderen Gerät weiterbauen. Sobald der Browser alle Spieldaten geladen hat, spielst du bis zu sieben Tage nach der letzten Online-Prüfung offline. Beide Sprachen und die Sprachausgabe funktionieren auch ohne Verbindung.

## Lokal starten

Du brauchst Node.js 24, pnpm und [mise](https://mise.jdx.dev/). Für den Produktionsbuild mit WebGPU brauchst du außerdem die [Rust-Werkzeuge](DEVELOPMENT.md#develop-hafenkrone-on-a-reproducible-island).

```sh
mise run setup
mise run dev
```

[Wie das Spiel aufgebaut ist](HANDBUCH.md#entwicklung) · [Testinseln und Messungen](DEVELOPMENT.md) · [Lizenz: alle Rechte vorbehalten](LICENSE)
