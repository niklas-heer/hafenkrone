# Hafenkrone

Ein friedliches, isometrisches Insel-Aufbauspiel für Browser und iPad — inspiriert vom Geist klassischer europäischer Aufbauspiele, vollständig neu und unter MIT-Lizenz entwickelt.

## Spielidee

- **Friedliches Bauen mit inneren Herausforderungen:** Holzfäller, Fischerhütten, Schaffarmen, Webereien, Marktplätze, Kapellen, Feuerwachen und Medici halten deine Siedlung am Laufen. Feuer, Krankheit, Trockenheit und knappe Lagerbestände sorgen für Spannung ohne Kriegszwang.
- **Drei Bevölkerungsstufen (Meilenstein 1):** Pioniere → Siedler → Bürger. Häuser steigen automatisch auf, sobald ihre Bedürfnisse gedeckt sind.
- **Sichtbare Warenkreisläufe:** Marktkarren holen Waren über Feldwege und Wiesen ab und bringen sie ins Kontor oder zum Marktplatz. Ein freier Händler legt regelmäßig am Hafen an.
- **iPad-first & offline-fähig:** Vollbild-PWA, Pinch-to-Zoom, flüssiges Verschieben mit einem Finger, Vorschau vor dem Bauen gegen Fehltipps und automatische Spielstand-Speicherung im Browser.

## Entwicklung

Voraussetzungen: Node.js 24+ und pnpm (oder [`mise`](https://mise.jdx.dev)).

```sh
mise run setup
mise run dev
```

Prüfungen vor dem Commit:

```sh
mise run check
```

## Projektstruktur

- `src/engine/` — Deterministische Spielsimulation ohne DOM- oder Canvas-Abhängigkeiten (Karte, Gebäude, Marktkarren, Steuern, Ereignisse, Spielstand-Serialisierung).
- `src/render/` — Isometrischer HTML5-Canvas-Renderer (HiDPI, Wasseranimation, Gebäude, Bäume, Karren, Handelsschiff, Reichweiten-Vorschau).
- `src/ui/` — Touch-freundliches deutsches HUD, Bauleiste, Gebäude-Inspektor, Händler- und Steuer-Dialog, Beratermeldungen.
- `src/audio/` — Synthetisierte Web-Audio-Klänge ohne externe Audiodateien.
- `src/i18n/` — Sprachdateien (aktuell Deutsch in `de.ts`, erweiterbar).
- `decisions/` — Architekturentscheidungen im [vrdx](https://github.com/niklas-heer/vrdx)-Format.

## Lizenz

MIT — siehe [LICENSE](LICENSE).
